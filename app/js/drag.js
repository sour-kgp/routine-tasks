// Routine Tasks web: drag a task to another place in the list, or onto a list in the sidebar.
// Mouse/pen: press and move; on the task's name that selects its text instead, like the Windows app.
// Touch: press and hold, then move (a plain swipe still scrolls); lifting without moving opens the task's menu.
// Only shows where the task will land; the C# side (MainView.Drag.cs) saves it and redraws the list.
window.rtDrag = (() => {
  const HOLD_MS = 350, MOVE_PX = 6, EDGE_PX = 48, DRAWER_PX = 28;
  let net = null;   // MainView, while it is on screen
  let press = null; // pointer is down on a row, not dragging yet
  let drag = null;  // dragging

  const list = () => document.getElementById("main-scroll");
  const cards = () => [...list().querySelectorAll(".card[data-task]")];
  const isControl = (e) => e.closest("button, a, input, select, textarea, label");

  function down(e) {
    if (!net || drag || e.button !== 0 || !e.isPrimary) return;
    const row = e.target.closest?.(".card-row");
    const card = row?.closest(".card[data-task]");
    if (!card || isControl(e.target)) return;
    if (e.pointerType !== "touch" && e.target.closest(".card-name")) return; // selecting the name
    press = { id: e.pointerId, touch: e.pointerType === "touch", x: e.clientX, y: e.clientY, card, row };
    if (press.touch) press.timer = setTimeout(() => start(press.x, press.y), HOLD_MS);
  }

  function move(e) {
    if (press && e.pointerId === press.id) {
      const far = Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX;
      if (far && press.touch) return cancelPress(); // a swipe: let it scroll
      if (far) start(e.clientX, e.clientY);
    }
    if (drag && e.pointerId === drag.id) {
      // A finger never lies quite still: until it really moves this is a press for the menu, not a drag.
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) <= MOVE_PX) return;
      drag.moved = true;
      drag.x = e.clientX; drag.y = e.clientY; update();
    }
  }

  function cancelPress() {
    clearTimeout(press?.timer);
    press = null;
  }

  function start(x, y) {
    const { id, touch, card, row } = press;
    const box = row.getBoundingClientRect();
    const ghost = row.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.style.width = box.width + "px";
    const line = Object.assign(document.createElement("div"), { className: "drag-line" });
    document.body.append(ghost, line);
    document.body.classList.add("dragging");
    drag = { id, touch, task: card.dataset.task, dx: press.x - box.left, dy: press.y - box.top, x, y, x0: x, y0: y, moved: !touch, ghost, line, drop: null };
    cancelPress();
    getSelection()?.removeAllRanges();
    if (touch) navigator.vibrate?.(15);
    update();
    drag.frame = requestAnimationFrame(autoScroll);
  }

  // Near the top or bottom of the list: scroll, so far-away places can be reached.
  function autoScroll() {
    if (!drag) return;
    const l = list();
    if (l && !drag.over) {
      const r = l.getBoundingClientRect();
      const step = drag.y < r.top + EDGE_PX ? -9 : drag.y > r.bottom - EDGE_PX ? 9 : 0;
      const before = l.scrollTop;
      if (step && drag.x >= r.left) l.scrollTop += step;
      if (l.scrollTop !== before) update();
    }
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function mark(el) {
    if (drag.over === el) return;
    drag.over?.classList.remove("drop-on");
    el?.classList.add("drop-on");
    drag.over = el;
  }

  function update() {
    const { x, y, ghost, line, task } = drag;
    ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px)`;
    drag.drop = null;
    line.style.display = "none";
    document.querySelector(`.card[data-task="${CSS.escape(task)}"]`)?.classList.add("drag-source");

    // Phones: the lists are in a drawer; touching the left edge opens it.
    if (drag.moved && x < DRAWER_PX && !drag.drawer && matchMedia("(max-width: 820px)").matches) {
      drag.drawer = true;
      net.invokeMethodAsync("OnDragToDrawer");
    }

    const under = document.elementFromPoint(x, y);
    const target = under?.closest("[data-drop]") ?? null;
    mark(target);
    if (target) { drag.drop = { list: target.dataset.drop }; return; }

    const l = list();
    if (!l || !under?.closest(".main")) return;
    const all = cards();
    const from = all.findIndex((c) => c.dataset.task === task);
    const others = all.filter((c) => c.dataset.task !== task);
    if (from < 0 || others.length === 0) return;
    let at = others.findIndex((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (at < 0) at = others.length;
    if (at === from) return; // where it already is
    const before = others[at - 1], after = others[at];
    const near = (after ?? before).getBoundingClientRect(), box = l.getBoundingClientRect();
    const top = after ? near.top - 2 : near.bottom + 1;
    Object.assign(line.style, { display: "", left: near.left + "px", width: near.width + "px",
      top: Math.min(Math.max(top, box.top), box.bottom - 3) + "px" });
    drag.drop = { before: before?.dataset.task ?? null, after: after?.dataset.task ?? null };
  }

  function end(save, eatMs = 50) {
    if (!drag) return;
    const { task, drop, ghost, line, frame } = drag;
    cancelAnimationFrame(frame);
    mark(null);
    ghost.remove();
    line.remove();
    document.querySelectorAll(".drag-source").forEach((c) => c.classList.remove("drag-source"));
    document.body.classList.remove("dragging");
    drag = null;
    // The browser sends a click after the drop; it must not open a task or a list.
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", eat, { capture: true }), eatMs);
    net?.invokeMethodAsync("OnTaskDropped", task, save ? drop?.list ?? null : null,
      save ? drop?.before ?? null : null, save ? drop?.after ?? null : null);
  }

  function up(e) {
    if (press?.id === e.pointerId) cancelPress();
    if (drag?.id !== e.pointerId) return;
    const { task, moved, x0, y0 } = drag, lifted = e.type === "pointerup";
    end(lifted && moved, moved ? 50 : 300); // a late click must not close the menu or open the task
    if (lifted && !moved) menu(task, x0, y0);
  }

  const menu = (task, x, y) => net?.invokeMethodAsync("OnTaskMenu", task, x, y);

  // Right-click on a task: its menu. Selected text in the name keeps the browser's own menu (Copy).
  function context(e) {
    if (drag?.touch || press?.touch) return e.preventDefault();
    const row = e.target.closest?.(".card-row"), card = row?.closest(".card[data-task]");
    const s = getSelection();
    if (!net || drag || !card || (s && !s.isCollapsed && row.contains(s.anchorNode))) return;
    e.preventDefault();
    menu(card.dataset.task, e.clientX, e.clientY);
  }

  // Releasing the mouse after selecting a name must not open or close the task.
  window.addEventListener("click", (e) => {
    const name = e.target.closest?.(".card-name"), s = getSelection();
    if (name && s && !s.isCollapsed && name.contains(s.anchorNode)) e.stopPropagation();
  }, true);

  document.addEventListener("pointerdown", down);
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
  document.addEventListener("touchmove", (e) => { if (drag) e.preventDefault(); }, { passive: false });
  document.addEventListener("contextmenu", context);
  window.addEventListener("keydown", (e) => { if (drag && e.key === "Escape") { e.stopPropagation(); end(false); } }, true);
  window.addEventListener("blur", () => { cancelPress(); end(false); });

  return { attach: (ref) => { net = ref; }, detach: () => { cancelPress(); end(false); net = null; } };
})();
