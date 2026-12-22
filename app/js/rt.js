// Routine Tasks web: the few things only the browser can do. Everything else is C# (Blazor).
// - kv*: a small key/value store in IndexedDB (this browser's copy of the tasks)
// - token: Google Identity Services token client (Drive appDataFolder scope only); kept in memory only
// - notifications, file download
// Never run inside another site's frame (GitHub Pages can't send a header that forbids it): a page that
// framed this app could trick clicks on its buttons. Show a link to open it directly instead.
if (window.top !== window.self) {
  document.addEventListener("DOMContentLoaded", () => {
    const p = document.createElement("p");
    p.style.cssText = "font:16px system-ui;padding:24px";
    p.append("Routine Tasks can only be used in its own tab. ");
    const a = Object.assign(document.createElement("a"), { href: location.href, target: "_blank", rel: "noopener", textContent: "Open it" });
    p.append(a);
    document.body.replaceChildren(p);
  });
  throw new Error("Routine Tasks: shown inside another page's frame; stopped.");
}

// Offline support and "Add to Home Screen" (the published worker caches the app's files).
if ("serviceWorker" in navigator) navigator.serviceWorker.register("service-worker.js", { updateViaCache: "none" }).catch(() => {});

window.rt = (() => {
  // ── IndexedDB key/value ───────────────────────────────────────────────
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open("routine-tasks", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction("kv", mode);
      const req = fn(t.objectStore("kv"));
      // A saved value the browser can no longer read fails here with the reason on the request, not on t.
      const fail = () => reject(req?.error ?? t.error ?? new Error("The browser's storage didn't answer."));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = t.onabort = fail;
    });
  }
  const kvGet = (k) => tx("readonly", (s) => s.get(k)).then((v) => (v === undefined ? null : v));
  const kvSet = (k, v) => tx("readwrite", (s) => s.put(v, k));
  const kvDel = (k) => tx("readwrite", (s) => s.delete(k));
  // Deletes the whole store, for when the browser can't write to it any more; the next use makes a new one.
  async function kvReset() {
    try { (await db()).close(); } catch { /* it never opened */ }
    dbp = null;
    await new Promise((resolve, reject) => {
      const r = indexedDB.deleteDatabase("routine-tasks");
      r.onsuccess = resolve;
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error("Routine Tasks is open in another tab."));
    });
  }
  const kvKeys = (prefix) => tx("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff")));
  const persist = async () => { try { await navigator.storage?.persist?.(); } catch { /* the browser decides */ } };
  const reload = () => location.reload();
  const kvClear = () => tx("readwrite", (s) => s.clear());

  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  // ── Google sign-in (token model). The access token is kept in memory only. ──
  let gisReady = null;
  function loadGis() {
    if (!gisReady) gisReady = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { gisReady = null; reject(new Error("Couldn't load Google sign-in. Check the internet connection.")); };
      document.head.appendChild(s);
    });
    return gisReady;
  }
  // Must be started from a click (Google opens a small window). prompt: "" (no screen when already allowed),
  // "select_account" (choose an account), "consent".
  async function token(clientId, scope, hint, prompt) {
    await loadGis();
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope, login_hint: hint || undefined, prompt: prompt ?? "",
        callback: (r) => (r.error ? reject(new Error(r.error_description || r.error)) : resolve({ token: r.access_token, expiresIn: Number(r.expires_in || 3600) })),
        error_callback: (e) => reject(new Error(e && e.type === "popup_closed" ? "The Google window was closed." : (e && e.message) || "Google sign-in failed.")),
      });
      client.requestAccessToken();
    });
  }

  // ── Files and notifications ───────────────────────────────────────────
  function saveFile(name, mime, b64data) {
    const blob = new Blob([unb64(b64data)], { type: mime || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function openFile(name, mime, b64data) {
    const blob = new Blob([unb64(b64data)], { type: mime || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const w = window.open(url, "_blank");
    if (!w) saveFile(name, mime, b64data);
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }
  async function notifyPermission() {
    if (!("Notification" in window)) return "unsupported";
    if (Notification.permission === "default") return await Notification.requestPermission();
    return Notification.permission;
  }
  // Chrome on Android refuses "new Notification" and only shows them through the service worker.
  // false = it couldn't be shown; the app then shows the reminder inside the page.
  async function notify(title, body, tag) {
    if (!("Notification" in window) || Notification.permission !== "granted") return false;
    const options = { body, tag, icon: "icon-192.png" };
    try { new Notification(title, options); return true; } catch { /* try the service worker */ }
    try {
      const worker = await navigator.serviceWorker?.getRegistration();
      if (!worker?.active) return false;
      await worker.showNotification(title, options);
      return true;
    } catch { return false; }
  }
  function theme(vars, dark) {
    const r = document.documentElement;
    for (const [k, v] of Object.entries(vars)) r.style.setProperty(k, v);
    r.style.colorScheme = dark ? "dark" : "light";
    const m = document.querySelector('meta[name="theme-color"]');
    if (m && vars["--header"]) m.setAttribute("content", vars["--header"]);
  }
  // Shown in Settings › About. Every browser also names others, so the most specific names come first.
  function browserName() {
    const ua = navigator.userAgent;
    const find = (list) => list.map(([pattern, name]) => [ua.match(pattern), name]).find(([m]) => m);
    const [app, name] = find([[/Edg\w*\/(\d+)/, "Microsoft Edge"], [/OPR\/(\d+)/, "Opera"],
      [/SamsungBrowser\/(\d+)/, "Samsung Internet"], [/(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
      [/(?:Chrome|CriOS)\/(\d+)/, "Chrome"], [/Version\/(\d+).*Safari/, "Safari"]]) ?? [null, "Unknown browser"];
    const system = find([[/Android/, "Android"], [/iPhone|iPad/, "iPhone or iPad"], [/Windows/, "Windows"],
      [/Mac OS X/, "Mac"], [/Linux/, "Linux"]])?.[1];
    return name + (app ? ` ${app[1]}` : "") + (system ? `, ${system}` : "");
  }
  const prefersDark = () => window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const scrollIntoView = (id) => document.getElementById(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  const topOf = (id) => { const e = document.getElementById(id); return e ? e.getBoundingClientRect().top : null; };
  const scrollBy = (id, dy) => { const e = document.getElementById(id); if (e) e.scrollTop += dy; };
  const focus = (id) => document.getElementById(id)?.focus();

  // ── Clipboard ──
  // The async clipboard can be refused (embedded browsers, some permission settings): fall back to a selection copy.
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* try the fallback below */ }
    const t = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.append(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    if (!ok) throw new Error("This browser blocked copying to the clipboard.");
  }

  return { kvGet, kvSet, kvDel, kvClear, kvReset, kvKeys, persist, reload, token, saveFile, openFile,
    notifyPermission, notify, theme, browserName, prefersDark, scrollIntoView, topOf, scrollBy, focus, copyText };
})();
