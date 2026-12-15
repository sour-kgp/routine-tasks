// Routine Tasks web: paste files or a picture as attachments.
// A [data-paste] area holds one or more file inputs; pasted files are handed to its first input as if they
// had been chosen there, so they take the same upload path as "Attach files".
window.rtPaste = (() => {
  let last = null; // the area last clicked

  const inputOf = (area) => area?.querySelector("input[type=file][multiple]");
  const areaOf = (el) => el?.closest?.("[data-paste]");

  document.addEventListener("pointerdown", (e) => { last = areaOf(e.target); }, true);

  function give(input, files) {
    const t = new DataTransfer();
    files.forEach((f) => t.items.add(named(f)));
    input.files = t.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /** Screenshots arrive as "image.png": give them a name that says when. */
  function named(f) {
    if (f.name && !/^image\.\w+$/i.test(f.name)) return f;
    const d = new Date(), two = (n) => String(n).padStart(2, "0");
    const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
    const time = two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
    const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg").replace(/\W.*$/, "");
    return new File([f], `Screenshot ${day} ${time}.${ext}`, { type: f.type });
  }

  // Ctrl+V: into the area being used, else the editor's or opened task's main files.
  document.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length === 0 || document.querySelector(".modal-back")) return;
    const typing = e.target.closest?.("input, textarea");
    if (typing && e.clipboardData.getData("text/plain")) return; // copied cells or text: paste the text
    const used = areaOf(e.target) ?? (last?.isConnected ? last : null);
    const scope = document.querySelector(".editor") ?? document.querySelector(".card.open");
    const area = used && scope?.contains(used) ? used : scope?.querySelector("[data-paste=main]");
    const input = inputOf(area);
    if (!input) return;
    e.preventDefault();
    give(input, files);
  });

  /** The Paste button: "ok", "empty" (no picture copied) or "blocked". Browsers only hand over pictures here. */
  async function into(id) {
    const input = document.getElementById(id);
    if (!input || !navigator.clipboard?.read) return "blocked";
    let items;
    try { items = await navigator.clipboard.read(); } catch { return "blocked"; }
    const files = [];
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type) files.push(new File([await item.getType(type)], "", { type }));
    }
    if (files.length === 0) return "empty";
    give(input, files);
    return "ok";
  }

  return { into };
})();
