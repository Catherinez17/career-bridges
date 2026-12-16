// Step 0 of the dashboard: four linked views over every directed move between occupations.
// Selection = up to three starting fields (SOC major groups), shared by all four views.
(() => {
  const NS = "http://www.w3.org/2000/svg";
  // Comparison colours: hues no view already uses for something else (blues = pay / exits,
  // the five V2 group colours; bright amber is the dashboard's "selected" colour). All ≥ 4.5:1 on white.
  const HUES = ["#c2185b", "#9a7816", "#5e35b1"];
  const FADE = "#d5dde2";
  const ALL_HUE = "#2a6f97"; // dashboard --blue: "all occupations" is the main series, as in the dashboard
  const MAX_SEL = 3;
  const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const pct = (v) => `${v >= 0 ? "+" : "-"}${Math.abs(Math.round(v))}%`;
  const xLab = (i) => (i === 12 ? "12+" : String(i));
  // tooltip helpers, formatted as on the main dashboard (app.js fmtWageChange / fmtBlsPercent / fmtMoney)
  const signed = (v) => `${v >= 0 ? "+" : "-"}${Math.abs(Math.round(v))}%`;
  const blsPct = (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}% by 2035`;
  const nSkills = (n) => `${typeof n === "number" && n % 1 ? fmt1(n) : n} skill${n === 1 ? "" : "s"}`;
  // long O*NET titles: cut at a comma or after ~34 characters so list lines fit the panel
  const short = (t) => { const c = t.split(",")[0]; return c.length > 34 ? `${c.slice(0, 32).trim()}…` : c; };
  const num = (n) => Number(n).toLocaleString();
  const usd = (w) => `$${Math.round(w).toLocaleString("en-US")}`;

  let D = null;
  const params = new URLSearchParams(location.search);
  let selected = (params.get("sel") || "").split(",").filter(Boolean);

  function el(tag, attrs = {}, parent) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
  }
  function text(parent, x, y, str, attrs = {}) {
    const t = el("text", { x, y, ...attrs }, parent);
    t.textContent = str;
    return t;
  }
  function svg(host, w, h, label) {
    host.innerHTML = "";
    return el("svg", { viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": label }, host);
  }
  const groupName = (code) => (code === "all" ? "All occupations" : D.groups.find((g) => g.code === code).name);
  const hueOf = (code) => (code === "all" ? ALL_HUE : HUES[selected.indexOf(code)]);
  const focus = () => (selected.length ? selected[selected.length - 1] : "all");

  // Add or remove a field. When the comparison is full, a new field is not added: the user removes
  // one first (nothing is dropped behind their back).
  const full = () => selected.length >= MAX_SEL;
  function toggle(code) {
    const i = selected.indexOf(code);
    if (i >= 0) selected.splice(i, 1);
    else if (full()) { flashFull(); return; }
    else selected.push(code);
    render();
  }
  function flashFull() {
    const n = document.getElementById("fd-count");
    n.classList.remove("fd-flash");
    void n.offsetWidth; // restart the highlight
    n.classList.add("fd-flash");
  }
  // Clickable marks: add/remove on click; shown as not clickable while the comparison is full.
  function pickable(node, code) {
    node.dataset.fdCode = code;
    node.addEventListener("click", () => toggle(code));
  }
  function markPickable() {
    document.querySelectorAll("[data-fd-code]").forEach((n) => {
      n.style.cursor = full() && !selected.includes(n.dataset.fdCode) ? "not-allowed" : "";
    });
  }

  // ---------- header ----------
  function renderHeader() {
    document.getElementById("fd-summary").textContent =
      `${D.totals.moves.toLocaleString()} moves between ${D.totals.occupations} jobs, using O*NET skills and BLS pay and growth.`;
    document.getElementById("fd-count").textContent = full()
      ? `Comparing ${MAX_SEL} fields (the most) · remove one to add another:`
      : selected.length
      ? `Comparing ${selected.length} of ${D.groups.length} starting fields:`
      : `Showing all ${D.groups.length} fields · pick up to ${MAX_SEL} to compare:`;
    const pick = document.getElementById("fd-pick");
    pick.disabled = full();
    pick.innerHTML = full() ? `<option value="">Up to ${MAX_SEL} fields</option>` : `<option value="">+ Compare a field…</option>` +
      D.groups.filter((g) => !selected.includes(g.code)).map((g) => `<option value="${g.code}">${g.name}</option>`).join("");
    pick.onchange = () => { if (pick.value) toggle(pick.value); };
    const chips = document.getElementById("fd-chips");
    chips.innerHTML = "";
    selected.forEach((code) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "fd-chip";
      b.innerHTML = `<span class="dot" style="background:${hueOf(code)}"></span>${groupName(code)} ✕`;
      b.setAttribute("aria-label", `Remove ${groupName(code)}`);
      b.addEventListener("click", () => toggle(code));
      chips.appendChild(b);
    });
  }

  // BLS's five broad occupation groups, used to colour the fields in V2.
  const CATS = [
    { key: "P", name: "Management & professional", short: "Management", soc: [11, 29] },
    { key: "S", name: "Service", short: "Service", soc: [31, 39] },
    { key: "O", name: "Sales & office", short: "Sales & office", soc: [41, 43] },
    { key: "C", name: "Farming, construction & repair", short: "Construction", soc: [45, 49] },
    { key: "T", name: "Production & transport", short: "Production", soc: [51, 53] },
  ];
  const catOf = (code) => CATS.find((c) => Number(code) >= c.soc[0] && Number(code) <= c.soc[1]);
  // One mid-lightness family told apart by hue: blue, pink, teal, khaki, terracotta (OKLCH L 0.56–0.68,
  // hues 35–345° spread out so no two are both "blue" or both "green").
  // Hue is not the only cue: each group also has its own point shape (GROUP_SHAPE), so groups can be told
  // apart in greyscale or with colour-vision deficiency. Hues near the comparison colours (magenta, dark
  // gold, violet) and the selection/warning oranges are left out.
  const BAND_INK = { P: "#4d78b7", S: "#a85e89", O: "#3baca6", C: "#9c963e", T: "#ab5a46" };
  // circle, square, triangle, diamond, plus: one per BLS group, centred on (x, y) with "radius" r
  const GROUP_SHAPE = {
    P: (x, y, r) => `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`,
    S: (x, y, r) => { const a = r * 0.88; return `M${x - a},${y - a}h${2 * a}v${2 * a}h${-2 * a}Z`; },
    O: (x, y, r) => { const a = r * 1.2; return `M${x},${y - a}L${x + a * 0.95},${y + a * 0.7}L${x - a * 0.95},${y + a * 0.7}Z`; },
    C: (x, y, r) => { const a = r * 1.2; return `M${x},${y - a}L${x + a},${y}L${x},${y + a}L${x - a},${y}Z`; },
    T: (x, y, r) => { const a = r * 1.05, b = r * 0.38; return `M${x - b},${y - a}h${2 * b}v${a - b}h${a - b}v${2 * b}h${b - a}v${a - b}h${-2 * b}v${b - a}h${b - a}v${-2 * b}h${a - b}Z`; },
  };

  // ---------- V2: how hard is each field to get into, and to leave? ----------
  function fieldMargins() {
    const G = D.groups;
    const avg = (cells) => {
      let num = 0, den = 0;
      cells.forEach(([i, j]) => {
        const wgt = G[i].occupations * (G[j].occupations - (i === j ? 1 : 0));
        num += D.matrix[i][j] * wgt; den += wgt;
      });
      return num / den;
    };
    return {
      enter: G.map((_, j) => avg(G.map((__, i) => [i, j]))),
      leave: G.map((_, i) => avg(G.map((__, j) => [i, j]))),
    };
  }
  function renderFields() {
    const G = D.groups;
    const { enter, leave } = fieldMargins();
    document.getElementById("view-fields-title").innerHTML = "The harder a field is to get into, the <strong>easier</strong> it is to leave";
    const W = 640, H = 360, l = 46, r = 16, t = 34, b = 46;
    const w = W - l - r, h = H - t - b;
    const maxV = 14;
    const x = (v) => l + (v / maxV) * w;
    const y = (v) => t + h - (v / maxV) * h;
    const s = svg(document.getElementById("view-fields"), W, H, "How hard each field is to get into versus to leave");
    // Hovering or focusing a group (legend item or point) dims the other groups, so a group can be
    // picked out without telling the hues apart. Off while a field is selected.
    const anySel = selected.length > 0;
    const isolate = (key) => { if (!anySel) s.querySelectorAll("[data-cat]").forEach((n) => n.classList.toggle("fd-dim", !!key && n.dataset.cat !== key)); };
    const hoverCat = (node, key) => {
      node.addEventListener("mouseenter", () => isolate(key));
      node.addEventListener("mouseleave", () => isolate(null));
      node.addEventListener("focus", () => isolate(key));
      node.addEventListener("blur", () => isolate(null));
    };
    let gx = l;
    CATS.forEach((c) => {
      const item = el("g", { "data-cat": c.key, class: "fd-legend-item", tabindex: anySel ? null : 0, role: "img", "aria-label": `${c.name}: highlight its fields` }, s);
      el("rect", { x: gx - 2, y: 1, width: c.short.length * 6.2 + 20, height: 18, fill: "transparent" }, item);
      el("path", { d: GROUP_SHAPE[c.key](gx + 5, 10, 5), fill: BAND_INK[c.key] }, item);
      text(item, gx + 13, 14, c.short, { class: "fd-legend-text" });
      hoverCat(item, c.key);
      gx += c.short.length * 6.2 + 30;
    });
    // grid + axes
    for (let v = 0; v <= maxV; v += 2) {
      el("line", { x1: x(v), x2: x(v), y1: t, y2: t + h, class: "fd-grid-line" }, s);
      el("line", { x1: l, x2: l + w, y1: y(v), y2: y(v), class: "fd-grid-line" }, s);
      text(s, x(v), t + h + 15, String(v), { class: "fd-tick", "text-anchor": "middle" });
      text(s, l - 6, y(v) + 4, String(v), { class: "fd-tick", "text-anchor": "end" });
    }
    text(s, l + w / 2, H - 8, "avg skills to raise to get INTO the field →", { class: "fd-axis-label", "text-anchor": "middle", "font-weight": 700 });
    text(s, 0, 0, "avg skills to raise to LEAVE the field →", { class: "fd-axis-label", "text-anchor": "middle", "font-weight": 700, transform: `translate(12,${t + h / 2}) rotate(-90)` });
    // corner labels
    const corner = (cx, cy, str, anchor) => text(s, cx, cy, str, { "font-size": 12, "font-weight": 800, fill: "#91a2ad", "text-anchor": anchor, "letter-spacing": ".02em" });
    corner(x(4.2), t + 14, "easy to get into, hard to leave", "start");
    corner(l + w - 8, t + h - 10, "hard to get into, easy to leave", "end");
    // least-squares trend line
    const n = G.length, mx = enter.reduce((a, v) => a + v, 0) / n, my = leave.reduce((a, v) => a + v, 0) / n;
    const slope = enter.reduce((a, v, i) => a + (v - mx) * (leave[i] - my), 0) / enter.reduce((a, v) => a + (v - mx) ** 2, 0);
    const x0 = 1.5, x1 = 13;
    el("line", { x1: x(x0), y1: y(my + slope * (x0 - mx)), x2: x(x1), y2: y(my + slope * (x1 - mx)), stroke: "#2a6f97", "stroke-width": 1.5, "stroke-dasharray": "5 4", opacity: 0.7 }, s);
    // dots, then labels placed greedily to avoid overlaps
    const placed = [];
    const overlaps = (bx) => placed.some((p) => bx.x < p.x + p.w && bx.x + bx.w > p.x && bx.y < p.y + p.h && bx.y + bx.h > p.y);
    // comparing: the group colours step back so only the compared fields carry colour
    if (anySel) s.querySelectorAll(".fd-legend-item").forEach((c) => c.setAttribute("opacity", 0.35));
    const pts = G.map((g, i) => ({ g, i, px: x(enter[i]), py: y(leave[i]) }));
    pts.forEach((p) => placed.push({ x: p.px - 6, y: p.py - 6, w: 12, h: 12 }));
    [...pts].sort((p, q) => selected.includes(p.g.code) - selected.includes(q.g.code)).forEach(({ g, i, px, py }) => {
      const sel = selected.includes(g.code);
      const cat = catOf(g.code);
      const c = el("path", { d: GROUP_SHAPE[cat.key](px, py, sel ? 7 : 5.5), fill: sel ? hueOf(g.code) : anySel ? FADE : BAND_INK[cat.key], stroke: "#ffffff", "stroke-width": 1.5, class: "fd-cell", "data-cat": cat.key }, s);
      hoverCat(c, catOf(g.code).key);
      const rng = (q) => `${fmt1(q[0])}–${fmt1(q[2])}`;
      c.setAttribute("data-tip", [
        `${g.name} · ${g.occupations} occupations`,
        `Group\t${cat.name}`,
        `To get into (avg)\t${nSkills(enter[i])} to raise`,
        `To leave (avg)\t${nSkills(leave[i])} to raise`,
        `Middle half of its jobs\tin ${rng(g.enter_q)} · out ${rng(g.leave_q)}`,
      ].join("\n"));
      pickable(c, g.code);
    });
    // label the extreme points first so they always get the best spot
    const order = [...pts].sort((a, b2) => Math.abs(enter[b2.i] - leave[b2.i]) - Math.abs(enter[a.i] - leave[a.i]));
    order.forEach(({ g, i, px, py }) => {
      const sel = selected.includes(g.code);
      const label = g.name;
      const tw = label.length * (sel ? 6.4 : 5.7), th = 12;
      const cands = [];
      [10, 22, 36].forEach((d) => [-6, -16, 4, -26, 14].forEach((dy) => { cands.push([d, dy, "start"], [-d, dy, "end"]); }));
      cands.push([-tw / 2, -22, "start"], [-tw / 2, 10, "start"]);
      for (const [dx, dy, anchor] of cands) {
        const bx = { x: anchor === "end" ? px + dx - tw : px + dx, y: py + dy, w: tw, h: th };
        if (bx.x < l || bx.x + bx.w > l + w || bx.y < t || bx.y + bx.h > t + h) continue;
        if (overlaps(bx)) continue;
        placed.push(bx);
        if (Math.abs(dx) > 12 || dy < -8 || dy > 6) {
          const ex = anchor === "end" ? bx.x + bx.w : bx.x;
          el("line", { x1: px, y1: py, x2: ex, y2: bx.y + th / 2, stroke: "#91a2ad", "stroke-width": 0.8, "pointer-events": "none", "data-cat": catOf(g.code).key }, s);
        }
        text(s, px + dx, py + dy + 10, label, {
          "text-anchor": anchor, "font-size": sel ? 11.5 : 10.5, "font-weight": sel ? 800 : 500,
          fill: sel ? hueOf(g.code) : anySel ? "#91a2ad" : "#3d4c56", "pointer-events": "none", "data-cat": catOf(g.code).key,
        });
        break;
      }
    });
  }

  // ---------- V3: does a harder move pay more? ----------
  // Only moves between jobs O*NET lists as related. Line = share whose target has a higher BLS 2025
  // median wage; the number of moves is printed under each skill count. Selected fields get their
  // own line: under 10 moves = not drawn, 10–49 = hollow point, 50+ = solid point.
  function payTip(name, G, i) {
    const need = i === 0 ? "no new skills" : i === 12 ? "12 or more new skills" : `${i} new skill${i === 1 ? "" : "s"}`;
    const n = G.pay_n_related[i], up = G.pay_up_related[i];
    return [
      `${name}: related jobs needing ${need}`,
      `${num(up)} of ${num(n)} pay more (${Math.round((100 * up) / n)}%)`,
      `Median pay change: ${signed(G.pay_change_related[i])}`,
    ].join("\n");
  }
  function renderPay() {
    // one extra row of move counts under the axis for each compared field, plus a key line
    const W = 640, l = 58, r = 12, t = 20, b = 70 + (selected.length ? 14 * selected.length + 16 : 0);
    const H = 260 + b;
    const w = W - l - r, h = H - t - b;
    const band = w / 13;
    const x = (i) => l + band * i + band / 2;
    const y = (v) => t + h - (v / 100) * h;
    const s = svg(document.getElementById("view-pay"), W, H, "Share of related-job moves that pay more, by skills to raise");
    const A = D.by_group.all;
    const share = (up, n, min) => up.map((u, i) => (n[i] >= min ? (100 * u) / n[i] : null));
    const rel = share(A.pay_up_related, A.pay_n_related, 1);
    document.getElementById("view-pay-title").innerHTML =
      `Related jobs that need more new skills are more likely to pay more: <strong>${Math.round(rel[0])}%</strong> → <strong>${Math.round(rel[12])}%</strong>`;
    [0, 25, 50, 75, 100].forEach((v) => {
      el("line", { x1: l, x2: l + w, y1: y(v), y2: y(v), class: v === 50 ? "fd-zero" : "fd-grid-line" }, s);
      text(s, l - 6, y(v) + 4, `${v}%`, { class: "fd-tick", "text-anchor": "end" });
    });
    // y-axis title, rotated along the axis
    text(s, 0, 0, "share of related moves that pay more", { class: "fd-axis-label", "text-anchor": "middle", transform: `translate(11,${t + h / 2}) rotate(-90)` });
    // break the line where a bin has too few moves, instead of bridging the gap
    const path = (vals) => vals.map((v, i) => (v === null ? "" : `${i && vals[i - 1] !== null ? "L" : "M"}${x(i)},${y(v)}`)).join("");
    const anySel = selected.length > 0;
    // all related moves: one line, points labelled with the share
    el("path", { d: path(rel), fill: "none", stroke: anySel ? "#9ecae1" : ALL_HUE, "stroke-width": 2.5 }, s);
    rel.forEach((v, i) => {
      const c = el("circle", { cx: x(i), cy: y(v), r: 4, fill: anySel ? "#9ecae1" : ALL_HUE, stroke: "#ffffff", "stroke-width": 1.5 }, s);
      c.setAttribute("data-tip", payTip("All occupations", A, i));
      text(s, x(i), y(v) + (anySel ? 16 : -9), `${Math.round(v)}%`, { "text-anchor": "middle", "font-size": 11, "font-weight": 800, fill: anySel ? "#5d6c76" : "#172733", stroke: "#ffffff", "stroke-width": 3, "paint-order": "stroke" });
      text(s, x(i), t + h + 15, xLab(i), { class: "fd-tick", "text-anchor": "middle", "font-weight": 700 });
      text(s, x(i), t + h + 30, A.pay_n_related[i].toLocaleString(), { "text-anchor": "middle", "font-size": 9.5, fill: "#5d6c76" });
    });
    text(s, l - 6, t + h + 15, "skills", { class: "fd-tick", "text-anchor": "end" });
    text(s, l - 6, t + h + 30, "moves", { "font-size": 9.5, fill: "#5d6c76", "text-anchor": "end" });
    text(s, l + w / 2, H - 6, "skills to raise · moves at each count", { class: "fd-axis-label", "text-anchor": "middle" });
    // selected fields as their own lines: skill counts with fewer than 10 moves are left out (their count
    // is faded), and 10–49 moves are drawn hollow with a dashed link, so a thin point is not over-read
    const FEW = 10, THIN = 50;
    selected.forEach((g, k) => {
      const G = D.by_group[g];
      const vals = share(G.pay_up_related, G.pay_n_related, FEW);
      const thin = (i) => G.pay_n_related[i] < THIN;
      vals.forEach((v, i) => {
        if (!i || v === null || vals[i - 1] === null) return;
        el("line", { x1: x(i - 1), y1: y(vals[i - 1]), x2: x(i), y2: y(v), stroke: hueOf(g), "stroke-width": 2.2, "stroke-dasharray": thin(i) || thin(i - 1) ? "4 3" : null }, s);
      });
      vals.forEach((v, i) => {
        if (v === null) return;
        const c = el("circle", { cx: x(i), cy: y(v), r: 3.8, fill: thin(i) ? "#ffffff" : hueOf(g), stroke: thin(i) ? hueOf(g) : "#ffffff", "stroke-width": thin(i) ? 1.8 : 1.5 }, s);
        c.setAttribute("data-tip", payTip(groupName(g), G, i));
      });
      // this field's own number of moves at each skill count
      const ny = t + h + 30 + 14 * (k + 1);
      el("circle", { cx: l - 10, cy: ny - 3.5, r: 4, fill: hueOf(g) }, s);
      G.pay_n_related.forEach((n, i) => text(s, x(i), ny, n.toLocaleString(), { "text-anchor": "middle", "font-size": 9.5, "font-weight": 700, fill: hueOf(g), opacity: n < FEW ? 0.55 : 1 }));
      const last = vals.reduce((a, v, i) => (v === null ? a : i), -1);
      if (last >= 0 && last < 12) text(s, x(last) + 6, y(vals[last]) + 4, groupName(g), { "font-size": 10.5, "font-weight": 800, fill: hueOf(g), stroke: "#ffffff", "stroke-width": 3, "paint-order": "stroke" });
    });
    if (selected.length) {
      text(s, l + w / 2, t + h + 30 + 14 * selected.length + 16, "Compared fields: faded number = under 10 moves, not drawn · hollow point = 10–49 moves", { "font-size": 10, fill: "#5d6c76", "text-anchor": "middle" });
    }
    // (what the 12+ group is made of is in the V3 info note)
  }

  // ---------- V1: how many ways out do I have? ----------
  // Beeswarm, one dot per occupation, two rows on one shared axis: jobs reachable by raising 3 or
  // fewer skills (top) and, of those, the ones projected to grow that pay at least as much (bottom).
  // Dot shade = pay band of the starting job, so the reversal for well-paid jobs shows on its own.
  const PAY_BANDS = [
    { label: "lower-paid third", fill: "#9ecae1" },
    { label: "middle third", fill: "#4a90c2" },
    { label: "best-paid third", fill: "#08306b" },
  ];
  function swarm(values, x, r) {
    // stack dots in bins two radii wide, alternating above and below the row's centre line
    const bins = new Map();
    return values.map((v) => {
      const b = Math.round(x(v.value) / (2 * r));
      const k = bins.get(b) || 0;
      bins.set(b, k + 1);
      const side = k % 2 ? 1 : -1;
      return { ...v, cx: b * 2 * r, dy: k === 0 ? 0 : side * Math.ceil(k / 2) * 2 * r };
    });
  }
  function renderWaysOut() {
    const O = D.options;
    const wages = O.map((o) => o.wage).sort((a, b) => a - b);
    const cut1 = wages[Math.floor(wages.length / 3)], cut2 = wages[Math.floor((2 * wages.length) / 3)];
    const bandOf = (w) => (w < cut1 ? 0 : w < cut2 ? 1 : 2);
    const med = (arr) => { const v = [...arr].sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
    const quart = (arr) => { const v = [...arr].sort((a, b) => a - b); const q = (f) => v[Math.min(v.length - 1, Math.round(f * (v.length - 1)))]; return [q(0.25), q(0.75)]; };
    const W = 640, l = 10, r = 14, R = 1.6;
    const w = W - l - r;
    const maxV = Math.max(...O.map((o) => o.reach));
    const x = (v) => (v / maxV) * w;
    const rows = [
      { key: "reach", label: "Jobs I could move to (3 or fewer skills to raise)" },
      { key: "worth", label: "…of which growing and not a pay cut" },
    ];
    // fixed pseudo-random order, so shades mix by real density instead of forming rings
    const jitter = (code) => [...code].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 9973, 7);
    const sorted = [...O].sort((a, b) => jitter(a.code) - jitter(b.code));
    const laid = rows.map((row) => swarm(sorted.map((o) => ({ o, value: o[row.key] })), x, R));
    const spread = laid.map((pts) => Math.max(...pts.map((p) => Math.abs(p.dy))) + R + 2);
    const t = 22;
    const rowTop = [t + 16, 0];
    const extra = selected.length * 13;
    rowTop[1] = rowTop[0] + 2 * spread[0] + 46 + extra;
    const H = rowTop[1] + 2 * spread[1] + 46 + extra + 30;
    const s = svg(document.getElementById("view-ways"), W, H, "Number of reachable and worthwhile jobs per occupation");
    const mReach = med(O.map((o) => o.reach)), mWorth = med(O.map((o) => o.worth));
    document.getElementById("view-ways-title").innerHTML =
      `A typical job can reach <strong>${mReach}</strong> others, but only <strong>${mWorth}</strong> are worth it`;
    // legend: dot colour = the job's own pay, split into thirds of all jobs
    const k$ = (w) => `$${Math.round(w / 1000)}k`;
    const bandText = [`under ${k$(cut1)}`, `${k$(cut1)}–${k$(cut2)}`, `over ${k$(cut2)}`];
    text(s, 0, 14, "Job's median pay:", { class: "fd-legend-text", "font-weight": 700 });
    let lx = 112;
    PAY_BANDS.forEach((b, i) => {
      el("circle", { cx: lx + 5, cy: 10, r: 4.5, fill: b.fill }, s);
      text(s, lx + 14, 14, bandText[i], { class: "fd-legend-text" });
      lx += bandText[i].length * 6.4 + 34;
    });
    const anySel = selected.length > 0;
    rows.forEach((row, ri) => {
      const cy = rowTop[ri] + spread[ri] + 14;
      text(s, l, rowTop[ri] + 8, row.label, { "font-size": 12, "font-weight": 800, fill: "#172733" });
      el("line", { x1: l, x2: l + w, y1: cy, y2: cy, class: "fd-grid-line" }, s);
      // layout ignores the selection; selected fields are only drawn last so they sit on top
      [...laid[ri]].sort((p, q) => selected.includes(p.o.group) - selected.includes(q.o.group)).forEach((p) => {
        const sel = selected.includes(p.o.group);
        const c = el("circle", {
          cx: l + p.cx, cy: cy + p.dy, r: sel ? R + 0.6 : R,
          fill: sel ? hueOf(p.o.group) : anySel ? "#d7e6f2" : PAY_BANDS[bandOf(p.o.wage)].fill,
          class: "fd-cell",
        }, s);
        c.setAttribute("data-tip", [
          `${p.o.title}`,
          `${groupName(p.o.group)}`,
          `Median pay\t${usd(p.o.wage)}`,
          `Jobs within 3 skills\t${num(p.o.reach)}`,
          `…growing, no pay cut\t${num(p.o.worth)}`,
        ].join("\n"));
        pickable(c, p.o.group);
      });
      // median markers: all occupations, plus each selected field
      const marks = [["all", med(O.map((o) => o[row.key]))], ...selected.map((g) => [g, med(O.filter((o) => o.group === g).map((o) => o[row.key]))])];
      marks.forEach(([g, v], mi) => {
        if (v === undefined) return;
        const mx = l + x(v);
        const col = g === "all" ? "#172733" : hueOf(g);
        el("line", { x1: mx, x2: mx, y1: cy - spread[ri] + 2, y2: cy + spread[ri] + 4 + mi * 13, stroke: col, "stroke-width": 2 }, s);
        // invisible, wider hit line: hovering the median gives the middle half of the same jobs
        const [q1, q3] = quart((g === "all" ? O : O.filter((o) => o.group === g)).map((o) => o[row.key]));
        el("line", { x1: mx, x2: mx, y1: cy - spread[ri] + 2, y2: cy + spread[ri] + 4 + mi * 13, stroke: "transparent", "stroke-width": 10, "pointer-events": "stroke", tabindex: 0,
          "data-tip": `${g === "all" ? "Median, all jobs" : `Median, ${groupName(g)}`}: ${v} · middle half ${q1}–${q3}` }, s);
        text(s, mx + 4, cy + spread[ri] + 14 + mi * 13, `${g === "all" ? "median, all jobs" : `median, ${groupName(g)}`}: ${v}`, { "font-size": 10.5, "font-weight": 800, fill: col, stroke: "#ffffff", "stroke-width": 3, "paint-order": "stroke" });
      });
    });
    // (the best-paid third's reversal, most doors but fewest worth it, is stated in the V1 info note)
    // shared axis under the bottom row
    const ay = H - 24;
    for (let v = 0; v <= maxV; v += 100) text(s, l + x(v), ay, String(v), { class: "fd-tick", "text-anchor": "middle" });
    text(s, l + w / 2, H - 6, "number of jobs (both rows share this axis)", { class: "fd-axis-label", "text-anchor": "middle" });
  }

  // ---------- V4: is there a way out of a shrinking job? ----------
  // One bar per field = its occupations that BLS projects to shrink, split by how many
  // "good exits" each has (≤3 skills, growing, no pay cut). No exit = grey with diagonal hatching
  // (no hue, so it never reads as "selected" amber or the gold comparison colour); blues = more exits.
  const EXIT_BANDS = [
    { lo: 0, hi: 0, label: "no exit", fill: "url(#fd-hatch)", ink: "#172733" },
    { lo: 1, hi: 9, label: "1–9", fill: "#c6dbef", ink: "#172733" },
    { lo: 10, hi: 49, label: "10–49", fill: "#6baed6", ink: "#172733" },
    { lo: 50, hi: Infinity, label: "50+", fill: "#2a6f97", ink: "#ffffff" },
  ];
  function renderShrinking() {
    const dec = D.declining;
    const maxK = D.exit_max_skills;
    const withExit = dec.filter((d) => d.exits > 0).length;
    const median = [...dec.map((d) => d.exits)].sort((a, b) => a - b)[Math.floor(dec.length / 2)];
    document.getElementById("view-shrink-title").innerHTML =
      `<strong>${Math.round((100 * withExit) / dec.length)}%</strong> of shrinking jobs have at least one good way out`;
    const rows = D.groups
      .map((g) => ({ g, occ: dec.filter((d) => d.group === g.code) }))
      .filter((r) => r.occ.length)
      .sort((a, b) => b.occ.length - a.occ.length);
    const W = 640, l = 168, r = 40, t = 30, rowH = 13.5;
    const w = W - l - r;
    const maxN = Math.max(...rows.map((r2) => r2.occ.length));
    const x = (n) => (n / maxN) * w;
    const k = focus();
    const noExit = dec.filter((d) => d.exits === 0);
    const H = t + rows.length * rowH + (k === "all" ? 44 : 8);
    const s = svg(document.getElementById("view-shrink"), W, H, "Shrinking occupations by number of good exits");
    const pat = el("pattern", { id: "fd-hatch", width: 5, height: 5, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, el("defs", {}, s));
    el("rect", { width: 5, height: 5, fill: "#cfd6db" }, pat);
    el("line", { x1: 0, y1: 0, x2: 0, y2: 5, stroke: "#4b5963", "stroke-width": 2 }, pat);
    // headline + legend
    let lx = l;
    text(s, l - 8, 20, "good exits per job", { class: "fd-legend-text", "text-anchor": "end" });
    EXIT_BANDS.forEach((b) => {
      el("rect", { x: lx, y: 10, width: 12, height: 12, fill: b.fill }, s);
      text(s, lx + 16, 20, b.label, { class: "fd-legend-text" });
      lx += b.label.length * 6.5 + 34;
    });
    const anySel = selected.length > 0;
    rows.forEach((row, i) => {
      const y = t + i * rowH;
      const code = row.g.code;
      const sel = selected.includes(code);
      // comparing: other fields fade back instead of outlining the compared ones in colour
      const dim = anySel && !sel ? 0.3 : 1;
      const hit = el("rect", { x: 0, y, width: W, height: rowH, class: "fd-row-hit", tabindex: 0, role: "button", "aria-pressed": sel, "aria-label": `${sel ? "Remove" : "Add"} ${row.g.name}` }, s);
      pickable(hit, code);
      hit.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(code); } });
      if (sel) el("circle", { cx: 7, cy: y + rowH / 2, r: 4.5, fill: hueOf(code) }, s);
      const lab = text(s, l - 8, y + rowH / 2 + 4, row.g.name, { class: `fd-row-label${sel ? " selected" : ""}`, "text-anchor": "end", "pointer-events": "none", opacity: anySel && !sel ? 0.55 : 1 });
      if (sel) lab.setAttribute("fill", hueOf(code));
      let x0 = l;
      EXIT_BANDS.forEach((b) => {
        const items = row.occ.filter((d) => d.exits >= b.lo && d.exits <= b.hi);
        if (!items.length) return;
        const bw = x(items.length);
        const rect = el("rect", { x: x0, y: y + 2, width: Math.max(1, bw - 1), height: rowH - 4, fill: b.fill, opacity: dim, class: "fd-cell" }, s);
        // one tooltip per field, the same on every segment
        rect.setAttribute("data-tip", [
          row.g.name,
          `Total shrinking jobs in this category\t${row.occ.length}`,
          ...EXIT_BANDS.map((bb) => [bb, row.occ.filter((d) => d.exits >= bb.lo && d.exits <= bb.hi).length])
            .filter(([, n]) => n)
            .map(([bb, n]) => `Shrinking jobs with ${bb.lo === 0 ? "no good exit" : `${bb.label} good exits each`}\t${n} of ${row.occ.length}`),
        ].join("\n"));
        pickable(rect, code);
        x0 += bw;
      });
      text(s, x0 + 5, y + rowH / 2 + 4, String(row.occ.length), { class: "fd-val", "pointer-events": "none", opacity: anySel && !sel ? 0.55 : 1 });
    });
    // no field picked: point at the hatched slivers; a field picked: look up one of its shrinking jobs
    if (k === "all") {
      const y = t + rows.length * rowH + 22;
      text(s, 0, y, `${noExit.length} have no good exit (hatched)`, { class: "fd-note", fill: "#3d4c56" });
    }
    renderJobLookup(k);
  }

  // V4 lookup: pick one shrinking job in the focus field and see its way out.
  let jobPick = null;
  function renderJobLookup(k) {
    const host = document.getElementById("view-shrink");
    let box = document.getElementById("view-shrink-job");
    if (!box) { box = document.createElement("div"); box.id = "view-shrink-job"; box.className = "fd-job"; host.after(box); }
    box.replaceChildren();
    const h = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt !== undefined) n.textContent = txt; return n; };
    if (k === "all") {
      box.append(h("p", "fd-job-hint", "Click a field's bar to look up one of its shrinking jobs."));
      return;
    }
    const jobs = D.declining.filter((d) => d.group === k).sort((a, b) => a.title.localeCompare(b.title));
    if (!jobs.length) { box.append(h("p", "fd-job-hint", `No ${groupName(k)} occupation is projected to shrink.`)); return; }
    if (!jobs.some((d) => d.code === jobPick)) jobPick = null;
    const label = h("label", "fd-job-pick");
    const name = h("strong", "", groupName(k));
    name.style.color = hueOf(k);
    label.append(`Look up a shrinking job in `, name, ` (${jobs.length}): `);
    const sel = h("select");
    sel.append(new Option("Choose a job…", ""));
    jobs.forEach((d) => sel.append(new Option(`${d.title} (${blsPct(d.growth).replace(" by 2035", "")})`, d.code, false, d.code === jobPick)));
    sel.addEventListener("change", () => { jobPick = sel.value || null; renderJobLookup(k); });
    label.append(sel);
    box.append(label);
    const d = jobs.find((j) => j.code === jobPick);
    if (!d) return;
    const card = h("div", "fd-job-card");
    const head = h("p", "fd-job-head");
    head.append(h("strong", "", d.title), ` · jobs ${blsPct(d.growth)} · `,
      h("strong", d.exits ? "" : "fd-job-none", d.exits ? `${d.exits} good exit${d.exits === 1 ? "" : "s"}` : "no good exit"));
    card.append(head);
    if (d.top_exits.length) {
      const table = h("table", "fd-job-table");
      const tr0 = h("tr");
      ["Easiest good exits", "Skills to raise", "Pay", "Its jobs by 2035"].forEach((c) => tr0.append(h("th", "", c)));
      table.append(tr0);
      d.top_exits.forEach((e) => {
        const tr = h("tr");
        tr.append(h("td", "", `${e.title}${e.related ? " ·  related" : ""}`), h("td", "", String(e.skills)), h("td", "", signed(e.pay_change)), h("td", "", blsPct(e.growth).replace(" by 2035", "")));
        table.append(tr);
      });
      card.append(table);
    } else {
      card.append(h("p", "fd-job-note", `No growing job without a pay cut is within ${D.exit_max_skills} skills; Step 1 still shows every route.`));
    }
    const go = h("button", "fd-job-go", "Plan a move from this job →");
    go.type = "button";
    go.addEventListener("click", () => window.dispatchEvent(new CustomEvent("findings:open-job", { detail: { code: d.code } })));
    card.append(go);
    box.append(card);
  }

  function render() {
    renderHeader();
    renderFields();
    renderPay();
    renderWaysOut();
    renderShrinking();
    markPickable();
  }

  // Step 1 calls this with the field of the user's job (null once the job is cleared). That field
  // is added to the comparison and the previous one taken out; fields picked here by hand stay, and
  // if they already fill the comparison the job's field is not added.
  let jobField = null;
  let jobCode = null;
  window.findingsSetJobField = (code) => {
    if (code === jobCode) return;
    jobCode = code;
    if (jobField) selected = selected.filter((c) => c !== jobField);
    jobField = null;
    if (code && !selected.includes(code) && !full()) {
      selected.push(code);
      jobField = code;
    }
    if (D) { selected = selected.filter((c) => D.groups.some((g) => g.code === c)); render(); }
  };
  document.getElementById("fd-reset").addEventListener("click", () => { selected = []; render(); });
  fetch("findings_dashboard.json?v=7")
    .then((r) => r.json())
    .then((data) => {
      D = data;
      selected = selected.filter((c) => D.groups.some((g) => g.code === c)).slice(0, MAX_SEL);
      render();
    })
    .catch(() => { document.getElementById("fd-summary").textContent = "Could not load findings_dashboard.json. Serve the project root with python3 -m http.server."; });
})();
