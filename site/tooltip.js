// One custom tooltip for the whole site, replacing the browser's `title` tooltips (slow, unstyled,
// unavailable on touch). Any element (HTML or SVG) with a `data-tip` attribute gets it:
// it appears at once on hover and follows the pointer, opens on keyboard focus, and opens on tap
// (tap elsewhere to close). It lives in <body>, so tables and scroll areas never clip it.
(() => {
  const box = document.createElement("div");
  box.className = "tip";
  box.setAttribute("role", "tooltip");
  box.hidden = true;
  const attach = () => document.body.append(box);
  if (document.body) attach(); else document.addEventListener("DOMContentLoaded", attach);

  let owner = null;
  const textOf = (el) => el.getAttribute("data-tip");

  function place(x, y) {
    const gap = 14;
    const { innerWidth: vw, innerHeight: vh } = window;
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let left = x + gap;
    let top = y + gap;
    if (left + w > vw - 8) left = Math.max(8, x - gap - w);
    if (top + h > vh - 8) top = Math.max(8, y - gap - h);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  }

  // Line 1 is the title when there are more lines; "label<TAB>value" lines become aligned rows.
  function fill(text) {
    box.textContent = "";
    const lines = text.split("\n");
    lines.forEach((line, i) => {
      const div = document.createElement("div");
      if (line.includes("\t")) {
        const [label, value] = line.split("\t");
        div.className = "tip-row";
        const a = document.createElement("span");
        const b = document.createElement("span");
        a.textContent = label;
        b.textContent = value;
        div.append(a, b);
      } else {
        div.className = i === 0 && lines.length > 1 ? "tip-title" : "tip-line";
        div.textContent = line;
      }
      box.append(div);
    });
  }

  function show(el, x, y) {
    const text = textOf(el);
    if (!text) return;
    owner = el;
    fill(text);
    box.hidden = false;
    if (x === undefined) {
      const r = el.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.bottom;
    }
    place(x, y);
  }

  function hide() {
    owner = null;
    box.hidden = true;
  }

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const el = event.target.closest?.("[data-tip]");
    if (el && el !== owner) show(el, event.clientX, event.clientY);
    else if (!el && owner) hide();
  });
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "touch" && owner && !box.hidden) place(event.clientX, event.clientY);
  });
  document.addEventListener("pointerout", (event) => {
    if (event.pointerType === "touch" || !owner) return;
    const to = event.relatedTarget;
    if (!to || !owner.contains(to)) hide();
  });
  // Touch: a tap opens the tip (the tap still does what it normally does); tapping elsewhere closes it.
  document.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch") return;
    const el = event.target.closest?.("[data-tip]");
    if (el) show(el); else hide();
  });
  document.addEventListener("focusin", (event) => {
    const el = event.target.closest?.("[data-tip]");
    if (el) show(el);
  });
  document.addEventListener("focusout", () => hide());
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") hide(); });
  window.addEventListener("scroll", () => { if (owner && document.activeElement !== owner) hide(); }, { passive: true });
})();
