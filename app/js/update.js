// Routine Tasks web: switch to a newly published version without needing a second reload.
// The service worker caches the new version in the background and then takes over this page.
// Nothing touched yet: reload straight away. Otherwise ask, so nothing being typed is lost.
(() => {
  if (!("serviceWorker" in navigator)) return;
  const CHECK_MS = 30 * 60 * 1000;
  const updating = !!navigator.serviceWorker.controller; // false on the very first visit
  let used = false, done = false, checked = Date.now();

  for (const type of ["pointerdown", "keydown"])
    window.addEventListener(type, () => { used = true; }, { capture: true, once: true });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!updating || done) return;
    done = true;
    if (!used) return location.reload();
    const bar = Object.assign(document.createElement("div"), { className: "update-bar" });
    const now = Object.assign(document.createElement("button"), { className: "btn small primary", textContent: "Reload" });
    const later = Object.assign(document.createElement("button"), { className: "btn small", textContent: "Later" });
    now.onclick = () => location.reload();
    later.onclick = () => bar.remove();
    bar.setAttribute("role", "status");
    bar.append("A new version is ready. ", now, later);
    document.body.append(bar);
  });

  // A page left open for days also looks for a new version when you come back to it.
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden || Date.now() - checked < CHECK_MS) return;
    checked = Date.now();
    try { await (await navigator.serviceWorker.getRegistration())?.update(); } catch { /* offline */ }
  });
})();
