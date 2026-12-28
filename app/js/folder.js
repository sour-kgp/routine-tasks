// Routine Tasks web: the copy in a folder the user picked (Settings › Backup & restore). Only what C# can't do in a
// browser: the folder itself, and encryption. Services/FolderAccess.cs calls it; Services/WebState.Folder.cs decides.
//
// Every file is encrypted with AES-GCM, so it can't be read in an editor and any change to it is detected. The key is
// part of this public page: that stops accidents and curious looks, not an expert who has the file.
//
// Errors are thrown as "Kind|message"; FolderAccess.cs reads the kind.
window.rtFolder = (() => {
  const HANDLE = "folder", FILES = "Files", MARK = [0x52, 0x54, 0x46, 0x31]; // "RTF1"
  const IV = 12;
  let dir = null, keyp = null;

  const KINDS = {
    AbortError: "Cancelled", NotAllowedError: "Permission", SecurityError: "Permission", NotFoundError: "Missing",
    TypeMismatchError: "Missing", NoModificationAllowedError: "Locked", InvalidStateError: "Locked",
    NotReadableError: "Locked", QuotaExceededError: "Full", OperationError: "Damaged",
  };
  const fail = (kind, message) => Object.assign(new Error(kind + "|" + message), { ready: true });
  const guard = (work) => async (...args) => {
    try { return await work(...args); } catch (e) { throw e.ready ? e : fail(KINDS[e.name] ?? "Other", e.message); }
  };

  const key = () => (keyp ??= crypto.subtle
    .digest("SHA-256", new TextEncoder().encode("Routine Tasks · copy in a folder · 1"))
    .then((raw) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])));
  // What a file is for is part of its seal: an attachment can't be passed off as the task list, or as another file.
  const cipher = (iv, use) => ({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(use) });

  async function seal(bytes, use) {
    const iv = crypto.getRandomValues(new Uint8Array(IV));
    const body = new Uint8Array(await crypto.subtle.encrypt(cipher(iv, use), await key(), bytes));
    const out = new Uint8Array(MARK.length + IV + body.length);
    out.set(MARK);
    out.set(iv, MARK.length);
    out.set(body, MARK.length + IV);
    return out;
  }
  async function unseal(bytes, use) {
    if (bytes.length < MARK.length + IV || MARK.some((b, i) => bytes[i] !== b))
      throw fail("Damaged", "The file was changed.");
    const iv = bytes.subarray(MARK.length, MARK.length + IV);
    return new Uint8Array(await crypto.subtle.decrypt(cipher(iv, use), await key(), bytes.subarray(MARK.length + IV)));
  }

  function need() {
    if (!dir) throw fail("Missing", "No folder was chosen.");
    return dir;
  }
  const files = async (create) => need().getDirectoryHandle(FILES, { create });
  const absent = (e) => { if (e.name === "NotFoundError") return null; throw e; };

  async function readFrom(folder, name, use) {
    const handle = await folder.getFileHandle(name).catch(absent);
    return handle && unseal(new Uint8Array(await (await handle.getFile()).arrayBuffer()), use);
  }
  // The browser writes to a temporary file and swaps it in on close, so a failure leaves the old file whole.
  async function writeTo(folder, name, bytes, use) {
    const sealed = await seal(bytes, use);
    const handle = await folder.getFileHandle(name, { create: true });
    const out = await handle.createWritable();
    try { await out.write(sealed); } catch (e) { await out.abort().catch(() => {}); throw e; }
    await out.close();
    return (await handle.getFile()).lastModified;
  }

  const permission = async () => (dir.queryPermission ? dir.queryPermission({ mode: "readwrite" }) : "granted");

  return {
    supported: () => "showDirectoryPicker" in window,
    // Must be started from a click. The folder is used at once, but only remembered by keep().
    pick: guard(async () => {
      dir = await window.showDirectoryPicker({ id: "routine-tasks", mode: "readwrite", startIn: "documents" });
      return dir.name;
    }),
    keep: guard(() => rt.kvSet(HANDLE, need())),
    // The remembered folder: [name, "granted" | "prompt" | "denied"], or null.
    open: guard(async () => {
      dir = await rt.kvGet(HANDLE);
      return dir && [dir.name, await permission()];
    }),
    // Must be started from a click: the browser may ask.
    allow: guard(async () => (await need().requestPermission({ mode: "readwrite" })) === "granted"),
    forget: guard(async () => { dir = null; await rt.kvDel(HANDLE); }),
    // When the file was last written, 0 = there is none.
    changedAt: guard(async (name) => {
      const handle = await need().getFileHandle(name).catch(absent);
      return handle ? (await handle.getFile()).lastModified : 0;
    }),
    read: guard((name) => readFrom(need(), name, "tasks")),
    write: guard((name, bytes) => writeTo(need(), name, bytes, "tasks")),
    remove: guard(async (name) => { await need().removeEntry(name).catch(absent); }),
    listFiles: guard(async () => {
      const folder = await files(false).catch(absent), names = [];
      if (folder) for await (const name of folder.keys()) names.push(name);
      return names;
    }),
    readFile: guard(async (name) => {
      const folder = await files(false).catch(absent);
      return folder && readFrom(folder, name, name);
    }),
    writeFile: guard(async (name, bytes) => { await writeTo(await files(true), name, bytes, name); }),
    removeFile: guard(async (name) => { await (await files(false)).removeEntry(name).catch(absent); }),
    // Only when nothing else is in it: the folder may hold files of the user's own.
    removeFilesFolder: guard(async () => { await need().removeEntry(FILES).catch(() => {}); }),
  };
})();
