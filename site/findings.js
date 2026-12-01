// Findings page: renders analysis/insights.py output (site/insights.json).
const NS = "http://www.w3.org/2000/svg";
const BLUE = "#2a6f97";
const ORANGE = "#b85f24";
const GREY = "#91a2ad";
const $ = (s) => document.querySelector(s);

function el(name, attrs = {}, text = null) {
  const node = document.createElementNS(NS, name);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (text !== null) node.textContent = text;
  return node;
}

function chart(container, label, height, minWidth = 420) {
  const width = Math.max(minWidth, container.clientWidth || 600);
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": label });
  svg.append(el("title", {}, label));
  container.innerHTML = "";
  container.append(svg);
  return { svg, width, height };
}

const lin = (v, d0, d1, r0, r1) => (d0 === d1 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));
const fmtPct = (v) => `${v > 0 ? "+" : ""}${v}%`;

function stats(d) {
  const s = d.stepping_stones;
  const row = $("#stat-row");
  [
    [`${d.difficulty.median_skills_to_raise}`, "skills to raise in the median direct move"],
    [`${d.difficulty.share_by_bucket["8+"]}%`, "of moves need 8 or more skills raised"],
    [`${d.asymmetry.share_differing_by_3_or_more}%`, "of occupation pairs differ by 3+ skills depending on direction"],
    [`${s.share_with_two_smaller_steps}%`, "of 3+-skill moves have an O*NET-related stepping-stone that splits the climb into two smaller steps"],
  ].forEach(([value, label]) => {
    const div = document.createElement("div");
    div.className = "stat";
    const strong = document.createElement("strong");
    strong.textContent = value;
    const span = document.createElement("span");
    span.textContent = label;
    div.append(strong, span);
    row.append(div);
  });
}

function payChart(d) {
  const rows = d.pay_vs_difficulty;
  const { svg, width, height } = chart($("#pay-chart"), "Median pay change of the target occupation by number of skills to raise", 300);
  const m = { top: 16, right: 16, bottom: 46, left: 52 };
  const w = width - m.left - m.right;
  const h = height - m.top - m.bottom;
  const values = rows.map((r) => r.median_pay_change);
  const lo = Math.min(-40, ...values);
  const hi = Math.max(20, ...values);
  const y = (v) => lin(v, lo, hi, m.top + h, m.top);
  const band = w / rows.length;
  [lo, -20, 0, hi > 40 ? 50 : 20, hi].filter((v, i, a) => a.indexOf(v) === i).forEach((t) => {
    svg.append(el("line", { x1: m.left, x2: m.left + w, y1: y(t), y2: y(t), class: t === 0 ? "axis-line" : "grid-line" }));
    svg.append(el("text", { x: m.left - 8, y: y(t) + 4, "text-anchor": "end", class: "tick-label" }, fmtPct(Math.round(t))));
  });
  rows.forEach((r, i) => {
    const x = m.left + i * band + band * 0.15;
    const bw = band * 0.7;
    const v = r.median_pay_change;
    svg.append(el("rect", { x, y: Math.min(y(0), y(v)), width: bw, height: Math.abs(y(v) - y(0)), fill: v < 0 ? ORANGE : BLUE }, null));
    svg.lastChild.append(el("title", {}, `${r.skills_to_raise} skills to raise: median pay change ${fmtPct(v)} (${r.pairs.toLocaleString()} moves)`));
    svg.append(el("text", { x: x + bw / 2, y: m.top + h + 16, "text-anchor": "middle", class: "tick-label" }, String(r.skills_to_raise)));
  });
  svg.append(el("text", { x: m.left + w / 2, y: height - 6, "text-anchor": "middle", class: "axis-label" }, "Skills to raise in a direct move →"));
  svg.append(el("text", { x: 12, y: m.top + h / 2, transform: `rotate(-90 12 ${m.top + h / 2})`, "text-anchor": "middle", class: "axis-label" }, "Median pay change"));
  const first = rows[0];
  const last = rows.at(-1);
  $("#pay-text").innerHTML = `<p>Moves that need <strong>no new skills</strong> lead to a job paying a median <strong>${Math.abs(first.median_pay_change)}% less</strong>. Pay only turns positive once a move asks for many new skills: <strong>${fmtPct(last.median_pay_change)}</strong> for ${last.skills_to_raise}.</p><p>This is the core trade-off the dashboard puts side by side: the careers that are easiest to reach are usually the ones that pay less. Orange bars = pay goes down.</p>`;
}

function skillsChart(d) {
  const rows = d.bottleneck_skills.slice(0, 12);
  const rowH = 24;
  const { svg, width } = chart($("#skills-chart"), "Share of all moves that require raising each skill", 30 + rows.length * rowH + 30);
  const m = { top: 20, right: 60, left: 190 };
  const w = width - m.left - m.right;
  const max = Math.max(...rows.map((r) => r.share_of_moves_needing_it));
  const x = (v) => lin(v, 0, max, m.left, m.left + w);
  svg.append(el("text", { x: m.left, y: 12, class: "tick-label" }, "Share of all moves that need this skill raised by 1+ level"));
  rows.forEach((r, i) => {
    const y = m.top + i * rowH;
    svg.append(el("text", { x: m.left - 10, y: y + 15, "text-anchor": "end", class: "bar-label" }, r.skill));
    svg.append(el("rect", { x: m.left, y: y + 5, width: x(r.share_of_moves_needing_it) - m.left, height: 13, fill: BLUE }));
    svg.lastChild.append(el("title", {}, `${r.skill}: needed in ${r.share_of_moves_needing_it}% of moves; largest jump in ${r.share_of_moves_where_it_is_the_largest_jump}%`));
    svg.append(el("text", { x: x(r.share_of_moves_needing_it) + 6, y: y + 15, class: "bar-value" }, `${r.share_of_moves_needing_it}%`));
  });
  const biggest = [...d.bottleneck_skills].sort((a, b) => b.share_of_moves_where_it_is_the_largest_jump - a.share_of_moves_where_it_is_the_largest_jump).slice(0, 3);
  $("#skills-text").innerHTML = `<p>Of the 35 O*NET skills, a small set of technical and operational skills recurs: <strong>${rows.slice(0, 3).map((r) => r.skill).join(", ")}</strong> each need raising in nearly 3 of every 10 moves.</p><p>The skills most often the <em>single largest</em> jump are <strong>${biggest.map((r) => `${r.skill} (${r.share_of_moves_where_it_is_the_largest_jump}%)`).join(", ")}</strong>. These are the skills the dashboard's skill view will most often put at the top.</p>`;
}

function heatChart(d) {
  const g = d.group_matrix;
  const n = g.groups.length;
  const cell = 19;
  const m = { top: 130, left: 170, right: 10, bottom: 10 };
  const size = n * cell;
  const { svg } = chart($("#heat-chart"), "Mean skills to raise when moving from one occupation group (row) to another (column)", m.top + size + m.bottom, m.left + size + m.right);
  const values = g.mean_skills_to_raise.flat().filter((v) => v !== null);
  const max = Math.max(...values);
  const shade = (v) => {
    const t = Math.min(1, v / max);
    const a = [244, 247, 248];
    const b = [26, 67, 91];
    return `rgb(${a.map((c, i) => Math.round(c + (b[i] - c) * t)).join(",")})`;
  };
  g.groups.forEach((grp, i) => {
    svg.append(el("text", { x: m.left - 6, y: m.top + i * cell + 13, "text-anchor": "end", class: "heat-label" }, grp.name));
    const cx = m.left + i * cell + 13;
    svg.append(el("text", { x: cx, y: m.top - 6, transform: `rotate(-50 ${cx} ${m.top - 6})`, class: "heat-label" }, grp.name));
  });
  g.mean_skills_to_raise.forEach((row, i) => row.forEach((v, j) => {
    if (v === null) return;
    const rect = el("rect", { x: m.left + j * cell, y: m.top + i * cell, width: cell - 1, height: cell - 1, fill: shade(v) });
    rect.append(el("title", {}, `${g.groups[i].name} → ${g.groups[j].name}: ${v} skills to raise on average`));
    svg.append(rect);
  }));
  svg.append(el("text", { x: 4, y: m.top - 8, class: "tick-label" }, "From ↓   To →"));
  const ex = d.asymmetry.examples_among_related_occupations[0];
  let hardest = { v: -1 };
  let easiest = { v: Infinity };
  g.mean_skills_to_raise.forEach((row, i) => row.forEach((v, j) => {
    if (v === null || i === j) return;
    if (v > hardest.v) hardest = { v, i, j };
    if (v < easiest.v) easiest = { v, i, j };
  }));
  $("#heat-text").innerHTML = `<p>Each cell is the average number of skills to raise when moving from the row's occupation group to the column's. Darker = harder. The matrix is not symmetric: reading across a row and down a column gives different numbers.</p><ul><li>${d.asymmetry.share_differing_by_3_or_more}% of individual occupation pairs differ by 3+ skills depending on direction.</li><li>Hardest group move: <strong>${g.groups[hardest.i].name} → ${g.groups[hardest.j].name}</strong> (${hardest.v}); easiest: <strong>${g.groups[easiest.i].name} → ${g.groups[easiest.j].name}</strong> (${easiest.v}).</li>${ex ? `<li>Among O*NET-related occupations: ${ex.easy_direction} needs ${ex.easy_skills} skills; the reverse needs ${ex.hard_skills}.</li>` : ""}</ul><p>This is why the dashboard measures <em>directed</em> gaps instead of a single similarity score.</p>`;
}

function stoneChart(d) {
  const s = d.stepping_stones;
  const rows = [
    ["Two smaller steps via any job (no plausibility rule)", s.unrestricted_share_with_two_smaller_steps, GREY],
    ["An O*NET-related stepping-stone exists", s.share_with_an_onet_related_stepping_stone, BLUE],
    ["…that is not a long detour (shown)", s.share_with_a_shown_stepping_stone, BLUE],
    ["…that splits the climb into two smaller steps", s.share_with_two_smaller_steps, BLUE],
  ];
  const { svg, width } = chart($("#stone-chart"), "Share of moves needing 3+ skills with a stepping-stone job", 190);
  const m = { left: 300, right: 60, top: 18 };
  const w = width - m.left - m.right;
  rows.forEach(([label, v, color], i) => {
    const y = m.top + i * 40;
    svg.append(el("text", { x: m.left - 10, y: y + 15, "text-anchor": "end", class: "bar-label" }, label));
    svg.append(el("rect", { x: m.left, y: y + 3, width: (w * v) / 100, height: 18, fill: color }));
    svg.append(el("text", { x: m.left + (w * v) / 100 + 6, y: y + 16, class: "bar-value" }, `${v}%`));
  });
  svg.append(el("text", { x: m.left, y: 180, class: "tick-label" }, `Base: ${s.moves_needing_3_or_more_skills.toLocaleString()} directed moves that need 3+ skills raised`));
  const v = s.shown_verdicts;
  $("#stone-text").innerHTML = `<p>A stepping-stone job never reduces the total learning — required-level increases add up across steps — so at best it <strong>splits</strong> the climb, usually with some detour. Without a plausibility rule, two smaller steps (neither covering more than 70% of the needed climb) can be found for <strong>${s.unrestricted_share_with_two_smaller_steps}%</strong> of moves: a geometric certainty, not evidence.</p><p>With an O*NET link to <em>both</em> ends and at most 25% extra learning, a stepping-stone is shown for <strong>${s.share_with_a_shown_stepping_stone}%</strong> of moves. Of those, <strong>${v.two_smaller_steps}%</strong> split the climb into two smaller steps, <strong>${v.first_step_is_most_of_the_climb}%</strong> make getting the stepping-stone job itself most of the climb, and <strong>${v.most_of_the_climb_comes_after}%</strong> leave most of it for afterwards.</p><p>The detour adds a median <strong>${s.median_extra_learning_from_the_detour}%</strong> extra learning, and <strong>${s.share_of_shown_stepping_stones_paying_less_than_start}%</strong> of shown stepping-stones pay less than where the person starts.</p><p>Stepping-stones that most often split the climb: ${s.hub_stepping_stones.slice(0, 5).map((h) => h.title).join("; ")}.</p><p>So the dashboard shows the stepping-stone with its verdict instead of hiding big steps: whether it really splits the climb is the user's key information.</p>`;
}

fetch("insights.json")
  .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
  .then((d) => { stats(d); payChart(d); skillsChart(d); heatChart(d); stoneChart(d); })
  .catch((error) => {
    $("#stat-row").textContent = "Findings could not be loaded. Run python3 analysis/insights.py, then serve the project folder over HTTP.";
    console.error(error);
  });
