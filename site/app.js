// Career Bridges dashboard (Steps 1–3; Step 0 is drawn by findings.js).
// Loads site/data.json, keeps the user's choices in `state` (mirrored in the URL hash), and redraws
// every view from that state. The route model below mirrors analysis/career_model.py and
// docs/technical-method.md §3–4: skill levels are stored as O*NET level / 7.
//
// Sections, in file order: state and formatting helpers → search and suggestions → route model
// (stepGap, makeRoute, allRoutes) → Step 2 views (comparison table, heatmap, rank chart) →
// Step 3 views (route table, skill chart) → stepper and URL hash → event binding and start-up.

// Initial (empty) state; `state` is a deep copy of it and is the single source of truth for rendering.
const DEFAULTS = {
  current: null,
  targets: [],
  selectedTarget: null,
  selectedRoute: null,
  profileOccupation: null,
  currentSalary: null,
  minSalary: null,
  sortKey: "skills",
  sortAsc: null, // null = the column's natural direction; clicking the active header flips it
};

// Sample: an IT help-desk worker (computer user support) weighing five computer careers. Together they
// show every kind of result: a stepping-stone that splits the learning evenly (systems analyst), one that
// covers most of it (IT project manager via IT manager), one that leaves most for afterwards (IT manager
// via security analyst), no good stepping-stone at all (software developer), and nothing new to learn
// (information security analyst).
const SAMPLE = {
  current: "15-1232.00",
  targets: ["15-1211.00", "15-1252.00", "11-3021.00", "15-1299.09", "15-1212.00"],
  selectedTarget: null,  // picked by the user in Step 2
  selectedRoute: null,
  profileOccupation: "15-1232.00",
};

const state = structuredClone(DEFAULTS);
let DATA;
let OCC;
let routeEligible = [];
// Undirected O*NET related-occupation links among route-eligible occupations.
let RELATED = new Map();
const gapCache = new Map();
const routeCache = new Map();
const $ = (selector) => document.querySelector(selector);
const svgNS = "http://www.w3.org/2000/svg";

const isNumber = (value) => Number.isFinite(value);
const fmtMoney = (value) => isNumber(value) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value) : "Data not provided";
const fmtWageChange = (value, digits = 0) => isNumber(value) ? `${value >= 0 ? "+" : ""}${(value * 100).toFixed(digits)}%` : "Data not provided";
const fmtBlsPercent = (value) => isNumber(value) ? `${value > 0 ? "+" : ""}${value.toFixed(1)}%` : "Data not provided";
const fmtOpenings = (value) => isNumber(value) ? `${value.toFixed(1)}k / year` : "Data not provided";
// One O*NET level on the 0–7 scale. A skill whose required level rises by at least this much counts as a "skill to raise".
const ONE_LEVEL = 1 / 7;
// A stepping-stone is shown unless it is a long detour: its total learning may exceed the direct climb by
// at most this share. Big steps are NOT hidden; they are described (see splitVerdict).
const BRIDGE_MAX_DETOUR = 0.25;
// A step carrying at least this share of the direct climb is described as "most of the climb".
const STEP_MOST_SHARE = 0.7;
const fmtShare = (value) => `${Math.round(value * 100)}%`;
const fmtLevels = (value) => isNumber(value) ? `+${(value * 7).toFixed(1)}` : "Data not provided";
const fmtSkillCount = (count) => `${count} skill${count === 1 ? "" : "s"} to raise`;
const EDUCATION_SCALE = ["No formal credential", "High school", "Postsecondary award / some college", "Associate's", "Bachelor's", "Master's", "Doctoral / professional"];
const EXPERIENCE_TEXT = {
  "None": "None typically needed",
  "Less than 5 years": "Under 5 years in a related job",
  "5 years or more": "5+ years in a related job",
};
const TRAINING_TEXT = {
  "None": "None typically needed",
  "Short-term on-the-job training": "Short-term (1 month or less)",
  "Moderate-term on-the-job training": "Moderate-term (1–12 months)",
  "Long-term on-the-job training": "Long-term (over 12 months)",
  "Apprenticeship": "Apprenticeship",
  "Internship/residency": "Internship or residency",
};
const fmtEducation = (occupation) => isNumber(occupation.education_rank) ? EDUCATION_SCALE[occupation.education_rank] : (occupation.typical_education || "Data not provided");
// BLS related work experience as an order, so a stepping-stone can be compared with the target.
const EXPERIENCE_RANK = { "None": 0, "Less than 5 years": 1, "5 years or more": 2 };
const fmtExperience = (value) => value ? (EXPERIENCE_TEXT[value] || value) : "Data not provided";
const fmtTraining = (value) => value ? (TRAINING_TEXT[value] || value) : "Data not provided";

function shortTitle(title) {
  return title
    .replace(/ and marketing specialists/i, "")
    .replace("Web and Digital Interface Designers", "Web & Digital Interface Designers")
    .replace("Operations Research Analysts", "Operations Research")
    .replace("Computer Systems Analysts", "Systems Analysts");
}

function svgEl(name, attrs = {}, text = null) {
  const node = document.createElementNS(svgNS, name);
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
  if (text !== null) node.textContent = text;
  return node;
}

function htmlEl(name, className = "", text = null) {
  const node = document.createElement(name);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

function clamp(value, low, high) { return Math.min(high, Math.max(low, value)); }
function linear(value, d0, d1, r0, r1) {
  if (d0 === d1) return (r0 + r1) / 2;
  return r0 + ((value - d0) / (d1 - d0)) * (r1 - r0);
}

function setMessage(text = "") {
  const node = $("#control-message");
  node.textContent = text;
  node.hidden = !text;
}

function setSalaryDefaults(occupation) {
  const wage = occupation?.median_annual_wage_2025;
  state.currentSalary = isNumber(wage) ? Math.round(wage / 1000) * 1000 : null;
  state.minSalary = isNumber(state.currentSalary) ? Math.round((state.currentSalary * 0.85) / 1000) * 1000 : null;
}



function emptyState(container, title, detail) {
  container.innerHTML = "";
  const wrap = htmlEl("div", "empty-state");
  wrap.append(htmlEl("strong", "", title), htmlEl("span", "", detail));
  container.append(wrap);
}

function profileBadges(occupation) {
  const badges = [];
  if (!occupation.route_calculation_available) badges.push(["Market data only", "market-only"]);
  if (occupation.bls_estimate_scope === "shared_group") badges.push(["Shared BLS group estimate", "shared"]);
  if (occupation.low_precision_skill_count > 0) badges.push(["Low-precision skill estimate", "warning"]);
  return badges;
}


function normalizedSearch(value) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, " ");
}

function searchOccupations(query, excludeCurrent = false) {
  const q = normalizedSearch(query);
  return DATA.occupations
    .filter((d) => !excludeCurrent || d.onet_soc !== state.current)
    .map((d) => {
      const title = normalizedSearch(d.title);
      const code = d.onet_soc.toLowerCase();
      let score = 0;
      if (!q) score = d.onet_soc === state.current ? 100 : 1;
      else if (code === q || title === q) score = 100;
      else if (title.startsWith(q) || code.startsWith(q)) score = 60;
      else if (title.includes(q) || code.includes(q)) score = 30;
      return { occupation: d, score };
    })
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score || a.occupation.title.localeCompare(b.occupation.title))
    .map((d) => d.occupation);
}

function searchResult(occupation, mode) {
  const button = htmlEl("button", "search-result");
  button.type = "button";
  button.role = "option";
  const text = htmlEl("span");
  text.append(htmlEl("span", "search-result-title", occupation.title));
  const availability = occupation.route_calculation_available ? "Skill comparison available" : "Market data only · skill comparison unavailable";
  text.append(htmlEl("span", "search-result-meta", `${occupation.onet_soc} · ${availability}`));
  const selected = state.targets.includes(occupation.onet_soc);
  const action = mode === "current" ? "Choose" : (!occupation.route_calculation_available ? "View info" : selected ? "Remove" : "Add");
  button.append(text, htmlEl("span", "result-action", action));
  button.addEventListener("click", () => {
    setMessage();
    state.profileOccupation = occupation.onet_soc;
    if (mode === "current") {
      state.current = occupation.onet_soc;
      normalizeTargetsAfterCurrentChange();
      setSalaryDefaults(occupation);
      state.selectedRoute = null;
      syncInputs();
      hideSearchResults("current");
      renderAll();
      return;
    }
    if (!occupation.route_calculation_available) {
      setMessage("Market information is available for this occupation, but its skill profile is incomplete, so it cannot be added to a transition route.");
      hideSearchResults("target");
      return;
    }
    if (selected) {
      removeTarget(occupation.onet_soc);
    } else if (state.targets.length >= 5) {
      setMessage("Choose no more than five occupations to compare.");
      return;
    } else {
      state.targets.push(occupation.onet_soc);
      state.selectedRoute = null;
    }
    $("#target-search").value = "";
    hideSearchResults("target");
    renderAll();
  });
  return button;
}

function renderSearchResults(mode) {
  const input = $(`#${mode}-search`);
  const container = $(`#${mode}-results`);
  const matches = searchOccupations(input.value, mode === "target");
  container.innerHTML = "";
  if (!matches.length) container.append(htmlEl("div", "empty-state", "No matching occupation"));
  else matches.forEach((occupation) => container.append(searchResult(occupation, mode)));
  container.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

function hideSearchResults(mode) {
  $(`#${mode}-results`).hidden = true;
  $(`#${mode}-search`).setAttribute("aria-expanded", "false");
}

function removeTarget(id) {
  state.targets = state.targets.filter((targetId) => targetId !== id);
  if (!state.targets.includes(state.selectedTarget)) state.selectedTarget = null;
  state.selectedRoute = null;
}

function renderTargetOptions() {
  const wrapper = $("#target-options");
  wrapper.innerHTML = "";
  state.targets.forEach((id) => {
    const occupation = OCC.get(id);
    const chip = htmlEl("span", "target-chip");
    chip.append(htmlEl("span", "", shortTitle(occupation.title)));
    const remove = htmlEl("button", "", "×");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${occupation.title}`);
    remove.addEventListener("click", () => {
      setMessage();
      removeTarget(id);
      renderAll();
    });
    chip.append(remove);
    wrapper.append(chip);
  });
  $("#target-count").textContent = state.targets.length ? `${state.targets.length} selected · up to 5` : "Add up to 5";
}

function normalizeTargetsAfterCurrentChange() {
  state.targets = state.targets.filter((id) => id !== state.current && OCC.get(id)?.route_calculation_available);
  if (!state.targets.includes(state.selectedTarget)) state.selectedTarget = null;
}

// Suggestions follow where the user is: before any career is picked, careers close to the current job;
// once careers are picked, careers similar to those picks. Both come straight from O*NET's Related
// Occupations (in O*NET's own order), with no hidden scoring; the reason is written on each card.
let suggestMode = "auto"; // "auto" | "near" | "picks"

function activeSuggestMode() {
  if (suggestMode === "picks" && !state.targets.length) return "near";
  if (suggestMode !== "auto") return suggestMode;
  return state.targets.length ? "picks" : "near";
}

function suggestedOccupations() {
  if (!analysisAvailable()) return [];
  const taken = new Set([state.current, ...state.targets]);
  if (activeSuggestMode() === "near") {
    return similarCareers(state.current).filter((id) => !taken.has(id)).slice(0, 4)
      .map((id) => ({ id, reason: `Related to your job (${shortTitle(OCC.get(state.current).title)})` }));
  }
  // Similar to the picks: careers related to more of the picks first, then by how high O*NET lists them.
  const found = new Map();
  state.targets.forEach((target) => {
    similarCareers(target).forEach((id, rank) => {
      if (taken.has(id)) return;
      const entry = found.get(id) || { id, picks: [], best: 99 };
      entry.picks.push(target);
      entry.best = Math.min(entry.best, rank);
      found.set(id, entry);
    });
  });
  const names = (ids) => {
    const short = ids.map((id) => shortTitle(OCC.get(id).title));
    return short.length <= 2 ? short.join(" and ") : `${short.slice(0, 2).join(", ")} and ${short.length - 2} more`;
  };
  return [...found.values()]
    .sort((a, b) => b.picks.length - a.picks.length || a.best - b.best || OCC.get(a.id).title.localeCompare(OCC.get(b.id).title))
    .slice(0, 4)
    .map((d) => ({ id: d.id, reason: d.picks.length > 1 ? `Related to ${d.picks.length} of your picks` : `Related to ${names(d.picks)}`, detail: `Related to ${names(d.picks)}` }));
}

function renderSuggestions() {
  const container = $("#suggested-targets");
  container.innerHTML = "";
  const mode = activeSuggestMode();
  document.querySelectorAll(".suggest-mode").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    button.disabled = button.dataset.mode === "picks" && !state.targets.length;
  });
  if (!analysisAvailable()) {
    container.append(htmlEl("p", "field-note", state.current ? "Suggestions require a complete skill profile." : "Choose your current occupation to see suggestions."));
    return;
  }
  const items = suggestedOccupations();
  if (!items.length) {
    container.append(htmlEl("p", "field-note", mode === "near" ? "You have already added every career O*NET relates to your job." : "No more careers related to your picks; try \"Near your job\" or browse below."));
    return;
  }
  items.forEach(({ id, reason, detail }) => {
    const occupation = OCC.get(id);
    const button = htmlEl("button", "suggestion-card");
    button.type = "button";
    if (detail) button.dataset.tip = detail;
    const text = htmlEl("span");
    text.append(htmlEl("strong", "", occupation.title), htmlEl("small", "", `${reason} · ${fmtSkillCount(stepGap(state.current, id).skillsToRaise)}`));
    // pay against the user's salary, so a 0-skill card that means a pay cut says so
    const wage = occupation.median_annual_wage_2025;
    if (isNumber(wage) && isNumber(state.currentSalary) && state.currentSalary > 0) {
      const change = (wage - state.currentSalary) / state.currentSalary;
      const below = isNumber(state.minSalary) && wage < state.minSalary;
      text.append(htmlEl("small", "card-pay", `Pay ${fmtWageChange(change)} vs. yours${below ? " · ↓ below your minimum" : ""}`));
    }
    button.append(text, htmlEl("span", "result-action", "Add"));
    button.addEventListener("click", () => {
      if (state.targets.length >= 5) {
        setMessage("Choose no more than five occupations to compare.");
        return;
      }
      setMessage();
      state.targets.push(id);
      state.selectedRoute = null;
      renderAll();
    });
    container.append(button);
  });
}

function analysisAvailable() {
  return Boolean(OCC.get(state.current)?.route_calculation_available);
}

// ---------------------------------------------------------------------------
// Route model (technical-method §3–4). Results are cached per pair / per input set.
// ---------------------------------------------------------------------------

// Directed skill gap for one move: per skill, max(0, required level at `toId` − level at `fromId`),
// sorted largest first, plus summary numbers (skills to raise, largest gap, total load in O*NET levels).
function stepGap(fromId, toId) {
  const key = `${fromId}|${toId}`;
  if (gapCache.has(key)) return gapCache.get(key);
  const from = OCC.get(fromId);
  const to = OCC.get(toId);
  const gaps = DATA.skills.map((skill) => {
    const fromStatus = from.skill_statuses?.[skill.skill_id] || "available";
    const toStatus = to.skill_statuses?.[skill.skill_id] || "available";
    const value = Math.max(0, to.skills[skill.skill_id] - from.skills[skill.skill_id]);
    return { ...skill, value, fromStatus, toStatus, lowPrecision: fromStatus === "low_precision" || toStatus === "low_precision" };
  }).sort((a, b) => b.value - a.value);
  const result = {
    fromId,
    toId,
    gaps,
    bottleneck: gaps[0].value,
    worstSkill: gaps[0].skill_name,
    skillsToRaise: gaps.filter((d) => d.value >= ONE_LEVEL - 1e-9).length,
    // Learning load of the step: total required-level increase, in O*NET levels. Additive across steps.
    load: gaps.reduce((sum, d) => sum + d.value, 0) * 7,
    meanGap: gaps.reduce((sum, d) => sum + d.value, 0) / gaps.length,
  };
  gapCache.set(key, result);
  return result;
}

// One route from the current job to `targetId`: direct, or via the stepping-stone `bridgeId`.
// Returns the steps, how the needed learning splits between them, pay checks against the salary
// floor (which only marks a route, never removes it) and the rise in typical entry education.
function makeRoute(targetId, bridgeId = null) {
  const ids = bridgeId ? [state.current, bridgeId, targetId] : [state.current, targetId];
  const steps = ids.slice(0, -1).map((id, index) => stepGap(id, ids[index + 1]));
  const downstream = ids.slice(1).map((id) => OCC.get(id));
  const salaryPreferenceAvailable = isNumber(state.currentSalary) && state.currentSalary > 0 && isNumber(state.minSalary);
  const downstreamWagesAvailable = downstream.every((d) => isNumber(d.median_annual_wage_2025));
  const lowestWage = downstreamWagesAvailable ? Math.min(...downstream.map((d) => d.median_annual_wage_2025)) : null;
  const lowestWageChange = downstreamWagesAvailable && isNumber(state.currentSalary) && state.currentSalary > 0
    ? (lowestWage - state.currentSalary) / state.currentSalary
    : null;
  // The salary floor is the only user-set limit. It marks routes; it never removes them.
  let floorStatus = "unknown";
  if (salaryPreferenceAvailable && downstreamWagesAvailable) floorStatus = lowestWage >= state.minSalary ? "meets" : "below";
  const belowFloorIds = floorStatus === "below" ? downstream.filter((d) => d.median_annual_wage_2025 < state.minSalary).map((d) => d.onet_soc) : [];
  const hardestStep = steps.reduce((worst, step) => (step.load > worst.load ? step : worst), steps[0]);
  // Skills to learn are counted over the whole move (now → target), so the count does not depend on the route.
  const direct = bridgeId ? stepGap(state.current, targetId) : steps[0];
  const neededIds = direct.gaps.filter((d) => d.value >= ONE_LEVEL - 1e-9).map((d) => d.skill_id);
  // Split the NEEDED climb (skills the target needs 1+ level higher) between the steps. For each needed
  // skill, step 1 covers the part of now → target that the stepping-stone job already reaches.
  // Shares add up to 100%; each skill is attributed to the step covering most of its climb.
  const skillsPerStep = steps.map(() => 0);
  const neededParts = steps.map(() => 0);
  const progress = {};
  if (bridgeId) {
    const [from, stone, to] = ids.map((id) => OCC.get(id).skills);
    neededIds.forEach((sid) => {
      const climb = to[sid] - from[sid];
      const first = Math.min(Math.max(stone[sid], from[sid]), to[sid]) - from[sid];
      progress[sid] = climb > 0 ? first / climb : 1;
      neededParts[0] += first;
      neededParts[1] += climb - first;
      skillsPerStep[progress[sid] >= 0.5 ? 0 : 1] += 1;
    });
  } else {
    skillsPerStep[0] = neededIds.length;
    neededParts[0] = 1;
  }
  const neededTotal = neededParts.reduce((a, b) => a + b, 0);
  const educationRanks = ids.map((id) => OCC.get(id).education_rank);
  const educationRise = educationRanks.every(isNumber) ? Math.max(...educationRanks) - educationRanks[0] : null;
  return {
    key: `${targetId}|${bridgeId || "direct"}`,
    targetId,
    bridgeId,
    ids,
    steps,
    hardestStep,
    skillsNeeded: neededIds.length,
    skillsPerStep,
    directLoad: direct.load,
    // Share of the needed climb covered by each step (adds up to 100%).
    stepShares: neededParts.map((d) => (neededTotal > 0 ? d / neededTotal : 0)),
    hardestShare: neededTotal > 0 ? Math.max(...neededParts) / neededTotal : 1,
    progress,
    hardestLoad: hardestStep.load,
    totalLoad: steps.reduce((sum, d) => sum + d.load, 0),
    bottleneck: Math.max(...steps.map((d) => d.bottleneck)),
    totalGap: steps.reduce((sum, d) => sum + d.meanGap, 0),
    lowestWage,
    lowestWageChange,
    floorStatus,
    belowFloorIds,
    educationRise,
  };
}

// Sort key for the salary floor: routes that meet it first, then unknown, then below it.
function statusOrder(route) {
  return route.floorStatus === "meets" ? 0 : route.floorStatus === "unknown" ? 1 : 2;
}

// Route order: salary floor status, then the most even split (smallest largest step), then least total learning.
function routeSort(a, b) {
  return statusOrder(a) - statusOrder(b) || a.hardestShare - b.hardestShare || a.totalLoad - b.totalLoad;
}

// The direct route followed by every O*NET-linked stepping-stone route to `targetId`, sorted by routeSort.
function allRoutes(targetId) {
  const key = [state.current, targetId, state.currentSalary, state.minSalary].join("|");
  if (routeCache.has(key)) return routeCache.get(key);
  const direct = makeRoute(targetId);
  // A stepping-stone job must be linked to BOTH ends in O*NET's Related Occupations list.
  const fromCurrent = RELATED.get(state.current) || new Set();
  const toTarget = RELATED.get(targetId) || new Set();
  const bridges = [...fromCurrent]
    .filter((id) => toTarget.has(id) && id !== state.current && id !== targetId)
    .map((id) => makeRoute(targetId, id))
    .sort(routeSort);
  const result = [direct, ...bridges];
  routeCache.set(key, result);
  return result;
}

// A stepping-stone that asks for clearly more related work experience than the target (5+ years where the
// target asks for none) is harder to get into than the goal, so it is not a realistic step on the way.
// A one-tier difference is left alone: across sampled routes it is usually a realistic step (e.g. a
// repairer job on the way to Electricians). Compared with the goal only. Such a stepping-stone stays
// listed (experience is shown, not used as a limit), just last and never suggested by default.
function needsMoreExperience(route) {
  if (!route.bridgeId) return false;
  const stone = EXPERIENCE_RANK[OCC.get(route.bridgeId).related_work_experience];
  const goal = EXPERIENCE_RANK[OCC.get(route.targetId ?? state.selectedTarget)?.related_work_experience];
  return isNumber(stone) && isNumber(goal) && stone - goal >= 2;
}

// The first route in routeSort order (the direct route can win).
function bestRoute(targetId) {
  return [...allRoutes(targetId)].sort(routeSort)[0];
}

// Extra learning of a route compared with going straight there (0 = none, 0.25 = 25% more).
function detourShare(route) {
  return route.directLoad > 0 ? route.totalLoad / route.directLoad - 1 : 0;
}

function bridgeAcceptable(bridge) {
  // Total learning never shrinks with a detour; we only drop stepping-stones that add too much of it.
  return Boolean(bridge) && bridge.directLoad > 0 && detourShare(bridge) <= BRIDGE_MAX_DETOUR + 1e-9;
}

// Plain-language label for how a stepping-stone route splits the learning (see STEP_MOST_SHARE).
function splitVerdict(route) {
  const [first, second] = route.stepShares;
  if (first >= STEP_MOST_SHARE) return { key: "first", text: "The job in between covers most of the learning" };
  if (second >= STEP_MOST_SHARE) return { key: "second", text: "Most of the learning comes after the job in between" };
  return { key: "split", text: "Splits the learning into two smaller steps" };
}

// ---------------------------------------------------------------------------
// Views. Reading order: ① compare careers → ② routes for the selected career
// → ③ skills for the selected route. One accent colour; names identify careers.
// ---------------------------------------------------------------------------

const ACCENT = "#2a6f97";
const WARN = "#b85f24";
let showMinorSkills = false;

function routeName(route) {
  return route.bridgeId ? "Take a stepping-stone job first" : "Go straight there";
}

function createChartSvg(container, label, height = 320, minWidth = 390) {
  const width = Math.max(minWidth, container.clientWidth || 470);
  container.dataset.drawnWidth = String(container.clientWidth || 0);
  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": label });
  container.innerHTML = "";
  container.append(svg);
  return { svg, width, height };
}

function selectTarget(id) {
  state.selectedTarget = id;
  stoneView.showLittle = false;
  stoneView.showLong = false;
  state.selectedRoute = null;
  renderAnalysis();
  renderExplorer();
  renderStepper();
  writeHash();
  renderFindingsHooks();
}

// Step 2: clicking the selected career again (or pressing Esc) clears the selection.
function toggleSelected(id) {
  selectTarget(state.selectedTarget === id ? null : id);
}
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && currentStep === "compare" && state.selectedTarget && !event.target.closest?.("input, select, textarea")) selectTarget(null);
});

// Step 0 (the big picture) follows the user's job: once a job is picked, its field is selected in
// the four views, and Step 1 shows one line on how many ways out that job has, with a link to Step 0.
// The findings data is loaded by findings.js; this reads the same file for the per-job numbers.
let FINDINGS = null;
let findingsLoading = false;
let findingsField = null;
function renderFindingsHooks() {
  const hook = $("#findings-hook");
  if (!hook) return;
  const field = state.current ? state.current.slice(0, 2) : null;
  if (field !== findingsField && typeof window.findingsSetJobField === "function") {
    findingsField = field;
    window.findingsSetJobField(field);
  }
  if (!state.current) { hook.hidden = true; return; }
  if (!FINDINGS) {
    if (!findingsLoading) {
      findingsLoading = true;
      fetch("findings_dashboard.json?v=7").then((r) => (r.ok ? r.json() : null)).then((d) => {
        if (!d) return;
        const med = (key) => { const v = d.options.map((o) => o[key]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
        FINDINGS = { byCode: new Map(d.options.map((o) => [o.code, o])), groups: new Map(d.groups.map((g) => [g.code, g.name])), reach: med("reach"), worth: med("worth") };
        renderFindingsHooks();
        renderStepper();
      }).catch(() => {});
    }
    return;
  }
  const mine = FINDINGS.byCode.get(state.current);
  hook.hidden = !mine;
  if (!mine) return;
  hook.replaceChildren();
  const p = htmlEl("span");
  p.append("Your job can reach ", htmlEl("strong", "", mine.reach.toLocaleString("en-US")), " others by raising 3 or fewer skills; ",
    htmlEl("strong", "", mine.worth.toLocaleString("en-US")), " of them are growing and pay at least as much. ",
    htmlEl("span", "findings-hook-typical", `A typical job: ${FINDINGS.reach} and ${FINDINGS.worth}.`));
  const a = htmlEl("button", "text-button inline findings-hook-link", `How does ${FINDINGS.groups.get(field) || "your field"} compare? See Step 0 →`);
  a.type = "button";
  a.addEventListener("click", () => goStep("overview"));
  hook.append(p, " ", a);
}

// Best stepping-stone among the acceptable ones (bridges are already sorted: salary floor, then smaller
// bigger-step, then less total learning).
function usefulBridge(targetId) {
  const routes = allRoutes(targetId);
  if (!routes[0].skillsNeeded) return null; // nothing to learn: no reason for a detour
  return routes.slice(1).find((r) => bridgeAcceptable(r) && helpsEarly(r) && !needsMoreExperience(r)) || null;
}

function belowFloor(occupation) {
  return isNumber(state.minSalary) && isNumber(occupation.median_annual_wage_2025) && occupation.median_annual_wage_2025 < state.minSalary;
}

// ---------- ① Compare careers ----------
// A visual table: one row per career, every column drawn on a scale shared across rows, with the
// number written underneath. No composite score: the user sorts by whichever column matters to them.

// O*NET's six skill categories, read from the skill's content-model ID.
const SKILL_KINDS = [
  { prefix: "2.A", short: "Basic", plain: "Reading, writing & math", name: "Basic skills (reading, writing, math, learning)" },
  { prefix: "2.B.1", short: "Social", plain: "Working with people", name: "Social skills" },
  { prefix: "2.B.2", short: "Problem", plain: "Problem solving", name: "Complex problem solving" },
  { prefix: "2.B.3", short: "Tech", plain: "Technical & equipment", name: "Technical skills" },
  { prefix: "2.B.4", short: "Systems", plain: "Judgment & analysis", name: "Systems skills (judgment, analysis)" },
  { prefix: "2.B.5", short: "Manage", plain: "Managing resources", name: "Resource management (money, people, time)" },
];
const skillKind = (skillId) => SKILL_KINDS.findIndex((k) => skillId.startsWith(`${k.prefix}.`));
// Employment-weighted projected growth across all occupations in the data (set in start()).
let averageGrowth = null;

const SORTS = {
  skills: { value: (row) => row.direct.skillsNeeded, ascending: true },
  pay: { value: (row) => row.occ.median_annual_wage_2025 },
  growth: { value: (row) => row.occ.employment_change_percent_2025_35 },
  openings: { value: (row) => row.occ.annual_openings_2025_35_thousands },
};

function neededSkills(route) {
  const direct = route.bridgeId ? stepGap(state.current, route.targetId) : route.steps[0];
  return direct.gaps.filter((d) => d.value >= ONE_LEVEL - 1e-9);
}

// Clicking a header sorts by it in its natural direction; clicking it again reverses the order.
const comparisonAsc = () => state.sortAsc ?? (SORTS[state.sortKey] || SORTS.skills).ascending;
const stoneAsc = () => stoneView.asc ?? STONE_SORTS[stoneView.key].ascending;

function comparisonRows() {
  const sort = SORTS[state.sortKey] || SORTS.skills;
  const asc = comparisonAsc();
  return state.targets
    .map((id) => {
      const occ = OCC.get(id);
      const direct = allRoutes(id)[0];
      const wageChange = isNumber(occ.median_annual_wage_2025) && isNumber(state.currentSalary) && state.currentSalary > 0
        ? (occ.median_annual_wage_2025 - state.currentSalary) / state.currentSalary
        : null;
      return { id, occ, direct, bridge: usefulBridge(id), wageChange };
    })
    .sort((a, b) => {
      const va = sort.value(a);
      const vb = sort.value(b);
      if (!isNumber(va) || !isNumber(vb)) return isNumber(va) ? -1 : isNumber(vb) ? 1 : 0;
      return (asc ? va - vb : vb - va) || a.direct.skillsNeeded - b.direct.skillsNeeded;
    });
}

const pct = (value, max) => `${clamp(max > 0 ? value / max : 0, 0, 1) * 100}%`;

// The largest single-skill increase of a step (in O*NET levels): the step's bottleneck.
function biggestJump(step) {
  const top = step.gaps[0];
  return top && top.value > 0.005 ? { name: top.skill_name, levels: top.value * 7 } : null;
}
const fmtJump = (jump) => `${jump.name} +${jump.levels.toFixed(1)}`;

function cellText(wrap, main, sub, warn = false) {
  const text = htmlEl("div", "bar-text");
  text.append(htmlEl("strong", warn ? "warn" : "", main));
  [].concat(sub || []).filter(Boolean).forEach((line) => text.append(htmlEl("span", warn ? "warn" : "", line)));
  wrap.append(text);
  return wrap;
}

function barCell(value, max, valueText, detailText) {
  const wrap = htmlEl("div", "bar-cell");
  const track = htmlEl("div", "bar-track");
  const bar = htmlEl("div", "bar");
  bar.style.width = isNumber(value) ? pct(value, max) : "0";
  track.append(bar);
  wrap.append(track);
  return cellText(wrap, valueText, detailText);
}


// Dot on a shared pay axis, with a tick for the user's salary. Orange when below the user's minimum.
function payCell(row, max) {
  const pay = row.occ.median_annual_wage_2025;
  const below = belowFloor(row.occ);
  const wrap = htmlEl("div", "bar-cell");
  const track = htmlEl("div", "dot-track");
  if (isNumber(state.currentSalary)) {
    const you = htmlEl("span", "you-tick");
    you.style.left = pct(state.currentSalary, max);
    you.dataset.tip = `Your salary: ${fmtMoney(state.currentSalary)}`;
    track.append(you);
  }
  if (isNumber(pay)) {
    const dot = htmlEl("span", `pay-dot ${below ? "warn" : ""}`);
    dot.style.left = pct(pay, max);
    track.append(dot);
  }
  wrap.append(track);
  const detail = [isNumber(row.wageChange) ? `${fmtWageChange(row.wageChange)} vs. your salary` : "", below ? `below your minimum (${fmtMoney(state.minSalary)})` : ""].filter(Boolean).join(" · ");
  return cellText(wrap, fmtMoney(pay), detail, below);
}

// Bar growing left (shrinking) or right (growing) from zero, with a tick at the all-jobs average.
function growthCell(growth, span) {
  const wrap = htmlEl("div", "bar-cell");
  const track = htmlEl("div", "diverge-track");
  track.append(htmlEl("span", "zero-line"));
  if (isNumber(averageGrowth)) {
    const avg = htmlEl("span", "avg-tick");
    avg.style.left = `${50 + (averageGrowth / span) * 50}%`;
    avg.dataset.tip = `Average across all occupations: ${fmtBlsPercent(averageGrowth)}`;
    track.append(avg);
  }
  if (isNumber(growth)) {
    const bar = htmlEl("span", `diverge-bar ${growth < 0 ? "neg" : ""}`);
    const w = (Math.abs(growth) / span) * 50;
    bar.style.width = `${w}%`;
    bar.style.left = growth < 0 ? `${50 - w}%` : "50%";
    track.append(bar);
  }
  wrap.append(track);
  const word = !isNumber(growth) ? "" : !isNumber(averageGrowth) ? "" : growth >= averageGrowth + 2 ? "Faster than average" : growth >= averageGrowth - 2 ? "About average" : growth >= 0 ? "Slower than average" : "Shrinking";
  return cellText(wrap, fmtBlsPercent(growth), word);
}

// Six steps from high school to doctoral; filled up to the typical entry level.
function educationCell(occ) {
  const wrap = htmlEl("div", "bar-cell");
  const pips = htmlEl("div", "edu-pips");
  pips.dataset.tip = "Entry education, left to right\nHigh school\nPostsecondary award\nAssociate's\nBachelor's\nMaster's\nDoctoral";
  const rank = occ.education_rank;
  for (let i = 1; i <= 6; i += 1) pips.append(htmlEl("span", `edu-pip ${isNumber(rank) && i <= rank ? "on" : ""}`));
  wrap.append(pips);
  const experience = occ.related_work_experience && occ.related_work_experience !== "None" ? fmtExperience(occ.related_work_experience) : "";
  const training = occ.on_the_job_training && occ.on_the_job_training !== "None" ? `${fmtTraining(occ.on_the_job_training)} training` : "";
  return cellText(wrap, occ.typical_education || "Data not provided", [experience, training].filter(Boolean).join(" · "));
}

function skillPhrase(count) {
  return count === 0 ? "no new skills" : `${count} new skill${count === 1 ? "" : "s"}`;
}


function infoIcon(text) {
  const icon = htmlEl("span", "info", "i");
  icon.tabIndex = 0;
  icon.setAttribute("role", "note");
  icon.setAttribute("aria-label", text.replace(/\t/g, " ").replace(/\n/g, ". "));
  icon.dataset.tip = text;
  icon.addEventListener("click", (event) => { event.stopPropagation(); icon.focus(); });
  return icon;
}

function headerCell(key, label, hint, extra = null, info = null) {
  const th = htmlEl("th");
  th.scope = "col";
  const body = key ? htmlEl("button", `sort-header ${state.sortKey === key ? "active" : ""}`) : htmlEl("div");
  const active = state.sortKey === key;
  body.append(htmlEl("span", "col-label", key ? `${label} ${active ? (comparisonAsc() ? "↑" : "↓") : "↕"}` : label));
  if (extra) body.append(extra);
  if (key) {
    body.type = "button";
    const nextAsc = active ? !comparisonAsc() : SORTS[key].ascending;
    body.dataset.tip = active ? "Click to reverse the order" : "Click to sort by this column";
    th.setAttribute("aria-sort", active ? (comparisonAsc() ? "ascending" : "descending") : "none");
    body.addEventListener("click", () => { state.sortAsc = nextAsc; state.sortKey = key; renderComparison(); });
  }
  const top = htmlEl("div", "col-top");
  top.append(body);
  if (info) top.append(infoIcon(info));
  th.append(top);
  if (hint) th.append(htmlEl("span", "col-hint", hint));
  return th;
}

function renderComparison() {
  const container = $("#comparison-table");
  container.innerHTML = "";
  const rows = comparisonRows();
  $("#comparison-title").textContent = "Goal careers compared";
  const maxSkills = Math.max(1, ...rows.map((d) => d.direct.skillsNeeded));
  const maxPay = Math.max(1, ...rows.map((d) => d.occ.median_annual_wage_2025).filter(isNumber), state.currentSalary || 0) * 1.08;
  const growthSpan = Math.max(10, ...rows.map((d) => Math.abs(d.occ.employment_change_percent_2025_35)).filter(isNumber), Math.abs(averageGrowth || 0)) * 1.1;
  const maxOpenings = Math.max(0.001, ...rows.map((d) => d.occ.annual_openings_2025_35_thousands).filter(isNumber));

  const table = htmlEl("table", "comparison");
  table.append(htmlEl("caption", "visually-hidden", "Selected careers compared"));
  const thead = document.createElement("thead");
  const head = document.createElement("tr");
  head.append(
    headerCell(null, "Career", ""),
    headerCell("skills", "New skills", "each up 1+ level", null, "New skills\nSkills whose O*NET level (0–7) rises by 1 or more"),
    headerCell("pay", "Typical pay", "● median  | yours", null, "Typical pay\nBLS 2025 national median\nOrange: below your minimum"),
    headerCell("growth", "Job growth", isNumber(averageGrowth) ? `to 2035  | avg ${fmtBlsPercent(averageGrowth)}` : "to 2035", null, "Job growth\nBLS projected change in jobs, 2025–35\nTick: average of all jobs"),
    headerCell("openings", "Job openings", "per year", null, "Job openings\nBLS projection per year, 2025–35\nIncludes replacing people who leave"),
    headerCell(null, "Education & experience", "typical entry", null, "Education & experience\nBLS typical entry path\nNot a hard requirement"),
  );
  thead.append(head);
  const tbody = document.createElement("tbody");
  rows.forEach((row) => {
    const tr = htmlEl("tr", row.id === state.selectedTarget ? "selected" : "");
    tr.addEventListener("click", () => toggleSelected(row.id));
    const nameCell = htmlEl("th", "career-cell");
    nameCell.scope = "row";
    const nameButton = htmlEl("button", "career-button");
    nameButton.type = "button";
    nameButton.setAttribute("aria-pressed", row.id === state.selectedTarget ? "true" : "false");
    nameButton.append(htmlEl("span", "career-name", row.occ.title));
    nameButton.addEventListener("click", (event) => { event.stopPropagation(); toggleSelected(row.id); });
    // Selecting only highlights; moving on to the details is the explicit button under the step
    // ("Plan your move to … →"). Double-clicking a row is a shortcut to it.
    tr.addEventListener("dblclick", () => openRoute(row.id));
    nameCell.append(nameButton);

    const skills = row.direct.skillsNeeded;
    const openings = row.occ.annual_openings_2025_35_thousands;
    const cells = [
      barCell(skills, maxSkills, skills === 0 ? "None" : `${skills} skill${skills === 1 ? "" : "s"}`,
        skills === 0 ? "Your current skills already cover it" : ""),
      payCell(row, maxPay),
      growthCell(row.occ.employment_change_percent_2025_35, growthSpan),
      barCell(openings, maxOpenings, isNumber(openings) ? `${Math.round(openings * 1000).toLocaleString("en-US")} / year` : "Data not provided"),
      educationCell(row.occ),
    ];
    tr.append(nameCell);
    const labels = ["New skills", "Typical pay", "Job growth", "Job openings", "Education & experience"];
    cells.forEach((content, i) => { const td = htmlEl("td"); td.dataset.label = labels[i]; td.append(content); tr.append(td); });
    tbody.append(tr);
  });
  table.append(thead, tbody);
  container.append(table);
  renderLearnChart(rows);
  renderSensitivity();
}

// ---------- How big is each skill gap? A heatmap of the gaps themselves. One row per skill that any
// picked career needs raised by 1+ level, sorted by its largest gap; one column per career (same order as
// the table above, including careers with nothing to learn). Cell colour = the gap (target level − your
// level, O*NET 0–7) in five sequential light-to-dark blue classes, and the exact value is printed in the cell.
// Rises under one level are not counted and stay blank.
// Five classes, light → dark (ColorBrewer Blues). Each class carries the text colour that passes WCAG AA
// on it (ink on the three light classes, white on the two dark ones; every pair ≥ 4.5:1).
const HEAT_BINS = [
  { min: 1, label: "1–1.5", fill: "#deebf7", text: "on-light" },
  { min: 1.5, label: "1.5–2", fill: "#9ecae1", text: "on-light" },
  { min: 2, label: "2–2.5", fill: "#6baed6", text: "on-light" },
  { min: 2.5, label: "2.5–3", fill: "#2171b5", text: "on-dark" },
  { min: 3, label: "3+", fill: "#08306b", text: "on-dark" },
];
const heatBin = (gap) => [...HEAT_BINS].reverse().find((b) => gap >= b.min - 1e-9) || HEAT_BINS[0];

function renderLearnChart(rows) {
  const container = $("#learn-chart");
  container.innerHTML = "";
  const lvl = (id, skill) => OCC.get(id).skills[skill] * 7;
  const bySkill = new Map();
  rows.forEach((row) => {
    neededSkills(row.direct).forEach((d) => {
      if (!bySkill.has(d.skill_id)) bySkill.set(d.skill_id, { id: d.skill_id, name: d.skill_name, gaps: new Map() });
      bySkill.get(d.skill_id).gaps.set(row.id, d.value * 7);
    });
  });
  const skills = [...bySkill.values()];
  skills.forEach((s) => { s.max = Math.max(...s.gaps.values()); s.count = s.gaps.size; });
  skills.sort((a, b) => b.max - a.max || b.count - a.count || a.name.localeCompare(b.name));
  if (!skills.length) {
    emptyState(container, "Nothing new to learn", "Your current job already uses every skill these careers need at the required level.");
    return;
  }
  const table = htmlEl("table", "heat-grid");
  table.append(htmlEl("caption", "visually-hidden", "Levels to raise per skill (rows) for each career (columns); darker = bigger gap"));
  const thead = document.createElement("thead");
  const head = document.createElement("tr");
  head.append(htmlEl("th", "heat-skill-head", "Skill · biggest gap first"));
  rows.forEach((row) => {
    const th = htmlEl("th", `heat-career ${row.id === state.selectedTarget ? "selected" : ""}`);
    th.scope = "col";
    const button = htmlEl("button", "heat-career-button");
    button.type = "button";
    button.setAttribute("aria-pressed", row.id === state.selectedTarget ? "true" : "false");
    button.append(htmlEl("span", "heat-career-name", shortTitle(row.occ.title)));
    const n = row.direct.skillsNeeded;
    button.append(htmlEl("span", "heat-career-sub", n ? `${n} skill${n === 1 ? "" : "s"} to raise` : "✓ nothing to raise"));
    button.dataset.tip = row.occ.title;
    button.addEventListener("click", () => toggleSelected(row.id));
    th.append(button);
    head.append(th);
  });
  thead.append(head);
  const tbody = document.createElement("tbody");
  skills.forEach((s) => {
    const tr = document.createElement("tr");
    const name = htmlEl("th", "heat-skill", s.name);
    name.scope = "row";
    tr.append(name);
    rows.forEach((row) => {
      const td = htmlEl("td", `heat-cell ${row.id === state.selectedTarget ? "selected" : ""}`);
      const gap = s.gaps.get(row.id);
      const now = lvl(state.current, s.id);
      const need = lvl(row.id, s.id);
      if (gap !== undefined) {
        const bin = heatBin(gap);
        td.style.background = bin.fill;
        td.classList.add(bin.text);
        td.textContent = `+${gap.toFixed(1)}`;
      }
      const diff = need - now;
      td.dataset.tip = `${s.name} · ${row.occ.title}\nYour job\t${now.toFixed(1)}\nThis career\t${need.toFixed(1)}\n${diff > 0.05 ? `To raise\t+${diff.toFixed(1)} levels${gap === undefined ? " (under one level, not counted)" : ""}` : "Your job already uses this skill at this level"}`;
      td.setAttribute("aria-label", gap === undefined ? `${row.occ.title}: no rise of a full level` : `${row.occ.title}: raise by ${gap.toFixed(1)} levels`);
      td.addEventListener("click", () => toggleSelected(row.id));
      tr.append(td);
    });
    tbody.append(tr);
  });
  table.append(thead, tbody);
  container.append(table);
  // Legend: the colour ramp with its level values.
  const legend = htmlEl("div", "heat-legend");
  legend.append(htmlEl("span", "heat-legend-label", "Levels to raise (O*NET 0–7)"));
  HEAT_BINS.forEach((bin) => {
    const sw = htmlEl("span", `heat-swatch ${bin.text}`, `+${bin.label}`);
    sw.style.background = bin.fill;
    legend.append(sw);
  });
  legend.append(htmlEl("span", "heat-legend-note", "Blank = under one level."));
  container.append(legend);
}

// ---------- Does the order depend on what you care about? No weights: each career's rank among the
// picks on each measure separately, one line per career. Crossing lines = the order depends on priorities.
// Each career has its own colour and is named at both ends, and every point carries its value, so a line
// can be followed through the middle column. Equal values share a rank, shown as "=2".
// The selected career is drawn thicker, its nodes ringed and its name boxed in the selection amber used
// across the page, and the other lines fade back.
const RANK_MEASURES = [
  { label: "Fewer new skills", value: (id) => allRoutes(id)[0].skillsNeeded, lowFirst: true, fmt: (v) => fmtSkillCount(v), short: (v) => `${v} skill${v === 1 ? "" : "s"}` },
  { label: "Higher pay", value: (id) => OCC.get(id).median_annual_wage_2025, fmt: (v) => fmtMoney(v), short: (v) => fmtMoney(v) },
  // BLS openings = new jobs from growth + replacements, so growth is already inside this measure.
  { label: "More job openings", value: (id) => OCC.get(id).annual_openings_2025_35_thousands, fmt: (v) => `${Math.round(v * 1000).toLocaleString("en-US")} / year`, short: (v) => `${Math.round(v * 1000).toLocaleString("en-US")}/yr` },
];
// One colour per career in this chart (dashboard tokens; amber stays reserved for "selected" elsewhere).
const BUMP_COLORS = ["#2a6f97", "#23877b", "#6f5b8f", "#a94f66", "#172733"];

function rankableTargets() {
  return state.targets.filter((id) => RANK_MEASURES.every((m) => isNumber(m.value(id))));
}

// slot = row on the chart (1..n, ties ordered by name); rank = shared rank for equal values.
function measureRanks(measure, ids) {
  const better = (a, b) => (measure.lowFirst ? measure.value(a) - measure.value(b) : measure.value(b) - measure.value(a));
  const sorted = [...ids].sort((a, b) => better(a, b) || a.localeCompare(b));
  const out = new Map();
  sorted.forEach((id, i) => {
    const rank = 1 + sorted.filter((o) => better(o, id) < 0).length;
    const tied = sorted.filter((o) => o !== id && better(o, id) === 0).length > 0;
    out.set(id, { slot: i + 1, rank, tied });
  });
  return out;
}

function renderSensitivity() {
  const block = $("#sensitivity-block");
  const container = $("#sensitivity-chart");
  const ids = rankableTargets();
  block.hidden = ids.length < 2;
  if (block.hidden) { container.innerHTML = ""; return; }
  const ranks = RANK_MEASURES.map((m) => measureRanks(m, ids));
  const rowGap = 56;
  const top = 50;
  const height = top + (ids.length - 1) * rowGap + 44;
  const { svg, width } = createChartSvg(container, "Rank of each career on each measure, one line per career", height, 300);
  const narrow = width < 640;
  const letter = (id) => String.fromCharCode(65 + ids.indexOf(id));
  const color = (id) => BUMP_COLORS[ids.indexOf(id) % BUMP_COLORS.length];
  const rankText = (info) => `${info.tied ? "=" : "#"}${info.rank}`;
  const left = narrow ? 44 : Math.min(340, width * 0.25);
  const right = narrow ? 44 : Math.min(340, width * 0.25);
  const x = (i) => linear(i, 0, RANK_MEASURES.length - 1, left, width - right);
  const y = (slot) => top + (slot - 1) * rowGap;
  const last = RANK_MEASURES.length - 1;
  for (let slot = 1; slot <= ids.length; slot += 1) {
    svg.append(svgEl("line", { x1: x(0), x2: x(RANK_MEASURES.length - 1), y1: y(slot), y2: y(slot), class: "grid-line" }));
  }
  RANK_MEASURES.forEach((m, i) => {
    svg.append(svgEl("line", { x1: x(i), x2: x(i), y1: top - 12, y2: y(ids.length) + 12, class: "bump-axis" }));
    svg.append(svgEl("text", { x: x(i), y: 16, "text-anchor": "middle", class: "bump-head" }, m.label));
  });
  const maxChars = Math.max(12, Math.floor((left - 40) / 6.6));
  const fit = (text) => (text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text);
  // Other careers first, the selected career last so it is drawn on top.
  [...ids].sort((a, b) => (a === state.selectedTarget) - (b === state.selectedTarget)).forEach((id) => {
    const selected = id === state.selectedTarget;
    const col = color(id);
    const points = RANK_MEASURES.map((_, i) => `${x(i)},${y(ranks[i].get(id).slot)}`).join(" ");
    const g = svgEl("g", { class: `bump-line ${selected ? "selected" : ""}`, tabindex: 0, role: "button", style: `--bump:${col}` });
    g.append(svgEl("polyline", { points, fill: "none", class: "bump-hit" }));
    g.append(svgEl("polyline", { points, fill: "none", class: "bump-path" }));
    RANK_MEASURES.forEach((m, i) => {
      const info = ranks[i].get(id);
      const cy = y(info.slot);
      if (selected) g.append(svgEl("circle", { cx: x(i), cy, r: 17, class: "bump-ring" }));
      g.append(svgEl("circle", { cx: x(i), cy, r: selected ? 13 : 11, class: "bump-node" }));
      g.append(svgEl("text", { x: x(i), y: cy + 4, "text-anchor": "middle", class: "bump-rank" }, rankText(info)));
      if (narrow) g.append(svgEl("text", { x: x(i), y: cy - 16, "text-anchor": "middle", class: "bump-letter" }, letter(id)));
      g.append(svgEl("text", { x: x(i), y: cy + (selected ? 28 : 26), "text-anchor": "middle", class: "bump-value" }, m.short(m.value(id))));
    });
    if (!narrow) {
      const name = fit(shortTitle(OCC.get(id).title));
      [[x(0) - 26, y(ranks[0].get(id).slot), "end"], [x(last) + 26, y(ranks[last].get(id).slot), "start"]].forEach(([lx, ly, anchor]) => {
        if (selected) {
          const w = name.length * 7.4 + 16;
          g.append(svgEl("rect", { x: anchor === "end" ? lx - w + 8 : lx - 8, y: ly - 12, width: w, height: 24, rx: 3, class: "bump-label-bg" }));
        }
        g.append(svgEl("text", { x: lx, y: ly + 4, "text-anchor": anchor, class: "bump-label" }, name));
      });
    }
    const growth = OCC.get(id).employment_change_percent_2025_35;
    g.setAttribute("data-tip", [OCC.get(id).title, ...RANK_MEASURES.map((m, i) => { const r = ranks[i].get(id); return `${m.label}\t#${r.rank}${r.tied ? " (tie)" : ""} · ${m.fmt(m.value(id))}`; }), ...(isNumber(growth) ? [`Job growth\t${fmtBlsPercent(growth)} by 2035`] : [])].join("\n"));
    g.addEventListener("click", () => toggleSelected(id));
    g.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleSelected(id); } });
    svg.append(g);
  });
  if (narrow) {
    const key = htmlEl("ul", "bump-key");
    ids.forEach((id) => {
      const li = htmlEl("li", id === state.selectedTarget ? "selected" : "");
      const button = htmlEl("button", "", "");
      button.type = "button";
      const badge = htmlEl("span", "bump-key-letter", letter(id));
      badge.style.borderColor = color(id);
      badge.style.color = color(id);
      button.append(badge, document.createTextNode(OCC.get(id).title));
      button.addEventListener("click", () => toggleSelected(id));
      li.append(button);
      key.append(li);
    });
    container.append(key);
  }
  const missing = state.targets.length - ids.length;
  $("#sensitivity-note").textContent = missing ? `${missing} career${missing === 1 ? "" : "s"} without BLS pay or openings not shown.` : "";
}

// ---------- ② Routes ----------
// One chart: each row is a way to get there. Bar length = learning (100% = what a direct move needs);
// the dark part is learned before the stepping-stone job, the light part after, hatched = extra.

function routeChoices() {
  const routes = allRoutes(state.selectedTarget);
  // A stepping-stone the user picked in the chart takes precedence over the suggested one.
  const bridge = drawnBridge();
  return bridge ? [routes[0], bridge] : [routes[0]];
}

function payVersusNow(occ) {
  const pay = occ.median_annual_wage_2025;
  if (!isNumber(pay)) return "pay not published";
  const change = isNumber(state.currentSalary) && state.currentSalary > 0 ? (pay - state.currentSalary) / state.currentSalary : null;
  const diff = !isNumber(change) ? "" : Math.abs(change) < 0.005 ? " (same as now)" : ` (${change > 0 ? "↑" : "↓"} ${fmtShare(Math.abs(change))} vs. now)`;
  return `pays ${fmtMoney(pay)}${diff}`;
}

function renderRoutes() {
  const target = OCC.get(state.selectedTarget);
  $("#route-title").textContent = `From your job to ${target.title}`;
  const routes = routeChoices();
  if (!routes.some((d) => d.key === state.selectedRoute)) state.selectedRoute = routes[0].key;
}

// ---------- ③ Skills ----------

function selectedRoute() {
  const routes = routeChoices();
  return routes.find((d) => d.key === state.selectedRoute) || routes[0];
}

function nearestAnchor(skill, level) {
  if (!skill.anchors?.length) return null;
  return skill.anchors.reduce((best, d) => (Math.abs(d.level - level) < Math.abs(best.level - level) ? d : best), skill.anchors[0]);
}

// Stepping-stone plot. One row per skill the move requires; marks show the level now (○), at the
// stepping-stone job (◆) and at the target (●). For a stepping-stone route, each row states as a fact
// how much of that skill's climb the stepping-stone job already covers. No good/bad wording or colour.
function stoneCoverage(now, stone, target) {
  // Levels on the 0–7 scale. null = the target needs no increase: the skill is only for the stepping-stone.
  if (target - now <= 0.05) return null;
  return clamp((Math.min(Math.max(stone, now), target) - now) / (target - now), 0, 1);
}

function renderSkillLadder() {
  const route = selectedRoute();
  const container = $("#skill-ladder");
  const occs = route.ids.map((id) => OCC.get(id));
  const hasStone = Boolean(route.bridgeId);
  $("#ladder-title").textContent = hasStone
    ? `Skills to raise: your job → ${shortTitle(occs[1].title)} → ${shortTitle(occs.at(-1).title)}`
    : `Skills to raise for ${shortTitle(occs.at(-1).title)}`;
  const rows = DATA.skills.map((skill) => {
    const levels = occs.map((occ) => occ.skills[skill.skill_id] * 7);
    const now = levels[0];
    const target = levels.at(-1);
    const stone = hasStone ? levels[1] : null;
    const needed = target - now;
    const lowPrecision = route.steps.some((s) => s.gaps.find((d) => d.skill_id === skill.skill_id).lowPrecision);
    const targetNotRelevant = route.steps.at(-1).gaps.find((d) => d.skill_id === skill.skill_id).toStatus === "not_relevant";
    const coverage = hasStone ? stoneCoverage(now, stone, target) : null;
    const major = needed >= 1 - 1e-9 || (hasStone && stone - now >= 1 - 1e-9);
    return { skill, levels, now, target, stone, needed, lowPrecision, targetNotRelevant, coverage, major };
  }).filter((d) => !d.targetNotRelevant && (d.needed > 0.05 || (hasStone && d.stone - d.now >= 1 - 1e-9)));
  const coverageKey = (d) => (d.coverage === null ? -1 : d.coverage);
  rows.sort((a, b) => b.major - a.major || (hasStone ? coverageKey(b) - coverageKey(a) : 0) || b.needed - a.needed);
  const major = rows.filter((d) => d.major);
  const minor = rows.filter((d) => !d.major);
  const shown = showMinorSkills ? [...major, ...minor.slice(0, 10)] : major;
  const toggle = $("#ladder-toggle");
  toggle.hidden = !minor.length;
  toggle.textContent = showMinorSkills ? "Hide smaller increases" : `Show ${Math.min(minor.length, 10)} smaller increase${minor.length === 1 ? "" : "s"} (under one level)`;
  if (!shown.length) {
    emptyState(container, "No skill needs to rise by a full level", minor.length ? "Only small increases are needed; show them below." : "Your current occupation already uses every skill at the required level.");
    $("#ladder-detail").textContent = "";
    renderSkillExplain(null);
    return;
  }
  // Rows grouped by O*NET skill category (same categories as the comparison table).
  // Narrow screens: the skill name sits above its line, so the whole width is left for the 0–7 scale.
  const narrow = (container.clientWidth || 470) < 560;
  const rowH = narrow ? 44 : 32;
  const headH = 34;
  const items = [];
  SKILL_KINDS.forEach((kind, k) => {
    const group = major.filter((d) => skillKind(d.skill.skill_id) === k);
    if (!group.length) return;
    items.push({ head: `${kind.plain} · ${group.length}` });
    group.forEach((row) => items.push({ row }));
  });
  if (showMinorSkills && minor.length) {
    items.push({ head: "Smaller increases (under one level, not counted)" });
    minor.slice(0, 10).forEach((row) => items.push({ row }));
  }
  const margin = narrow ? { top: 58, right: hasStone ? 16 : 44, bottom: 36, left: 16 } : { top: 58, right: hasStone ? 190 : 64, bottom: 36, left: 236 };
  const height = margin.top + margin.bottom + items.reduce((sum, it) => sum + (it.head ? headH : rowH), 0);
  const { svg, width } = createChartSvg(container, hasStone ? "Skill levels now, at the stepping-stone job, and at the target" : "Skill levels now and at the target", height, 300);
  const plotW = width - margin.left - margin.right;
  const x = (level) => linear(level, 0, 7, margin.left, margin.left + plotW);
  const shortTicks = plotW < 560;
  [[0, shortTicks ? "0" : "0 · none"], [1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"], [6, "6"], [7, shortTicks ? "7" : "7 · expert"]].forEach(([level, label]) => {
    const anchor = level === 7 ? "end" : level === 0 ? "start" : "middle";
    svg.append(svgEl("line", { x1: x(level), x2: x(level), y1: margin.top - 4, y2: height - margin.bottom + 2, class: "grid-line" }));
    svg.append(svgEl("text", { x: x(level), y: margin.top - 10, "text-anchor": anchor, class: "tick-label" }, label));
    svg.append(svgEl("text", { x: x(level), y: height - margin.bottom + 16, "text-anchor": anchor, class: "tick-label" }, label));
  });
  svg.append(svgEl("text", { x: margin.left + plotW / 2, y: height - 4, "text-anchor": "middle", class: "axis-label" }, "Skill level used on the job (O*NET 0–7)"));
  // Legend
  let lx = margin.left;
  [["now", "Your current job"], ...(hasStone ? [["stone", "Stepping-stone job"]] : []), ["target", "Target"]].forEach(([kind, label]) => {
    drawLadderMark(svg, kind, lx + 6, 16);
    svg.append(svgEl("text", { x: lx + 16, y: 20, class: "tick-label" }, label));
    lx += label.length * 6.2 + 34;
  });
  if (hasStone && !narrow) svg.append(svgEl("text", { x: width - margin.right + 12, y: margin.top - 12, class: "tick-label" }, "How much of the gap it covers"));

  let cursor = margin.top;
  const ladderGroups = [];
  items.forEach((item) => {
    if (item.head) {
      // Category: bold heading with a dark rule under it (no fill, so it never looks like a highlighted row).
      svg.append(svgEl("text", { x: 8, y: cursor + headH - 9, class: "ladder-group" }, item.head));
      svg.append(svgEl("line", { x1: 8, x2: width - 8, y1: cursor + headH - 2, y2: cursor + headH - 2, class: "ladder-group-rule" }));
      cursor += headH;
      return;
    }
    const row = item.row;
    const cy = cursor + rowH / 2 + (narrow ? 8 : 0);
    cursor += rowH;
    const g = svgEl("g", { class: `ladder-row ${row.major ? "counted" : "minor"}`, tabindex: 0 });
    g.dataset.skill = row.skill.skill_id;
    ladderGroups.push(g);
    const explain = () => { renderSkillExplain(row, occs); markExplained(ladderGroups, row.skill.skill_id); };
    // Hover previews a skill in the panel above; a click pins it (click again to unpin).
    const pin = () => {
      ladderPin = ladderPin === pinKey(row) ? null : pinKey(row);
      markPinned(ladderGroups);
      explain();
    };
    g.addEventListener("pointerenter", explain);
    g.addEventListener("focus", explain);
    g.addEventListener("click", pin);
    g.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pin(); } });
    g.setAttribute("role", "button");
    g.setAttribute("aria-label", `${row.skill.skill_name}: show its levels above (click to keep it shown)`);
    g.append(svgEl("rect", { x: 0, y: cy - rowH / 2 - (narrow ? 8 : 0), width, height: rowH, class: "ladder-hit" }));
    const coverText = hasStone ? (row.coverage === null ? "only the stepping-stone needs this" : `covers ${fmtShare(row.coverage)}`) : "";
    const name = `${row.skill.skill_name}${row.lowPrecision ? " †" : ""}`;
    if (narrow) g.append(svgEl("text", { x: margin.left - 8, y: cy - 12, class: `ladder-label ${row.major ? "counted" : ""}` }, hasStone ? `${name} · ${coverText}` : name));
    else g.append(svgEl("text", { x: margin.left - 12, y: cy + 4, "text-anchor": "end", class: `ladder-label ${row.major ? "counted" : ""}` }, name));
    const x0 = x(row.now);
    const x1 = x(row.target);
    // The required climb: now → target.
    g.append(svgEl("line", { x1: Math.min(x0, x1), x2: Math.max(x0, x1), y1: cy, y2: cy, stroke: row.major ? ACCENT : "#a9b6be", "stroke-width": 3, "stroke-opacity": row.major ? 0.4 : 0.8 }));
    if (hasStone) {
      // How far the stepping-stone carries you along that climb.
      const xs = x(row.stone);
      const onlyStone = row.coverage === null;
      if (!onlyStone && row.coverage > 0) {
        g.append(svgEl("line", { x1: x0, x2: Math.min(xs, x1), y1: cy, y2: cy, stroke: ACCENT, "stroke-width": 3 }));
      }
      if (onlyStone) g.append(svgEl("line", { x1: Math.min(x0, xs), x2: Math.max(x0, xs), y1: cy, y2: cy, stroke: "#91a2ad", "stroke-width": 1.5, "stroke-dasharray": "3 3" }));
      drawLadderMark(g, row.major ? "target" : "target-minor", x1, cy);
      drawLadderMark(g, "now", x0, cy);
      drawLadderMark(g, onlyStone ? "stone-extra" : "stone", xs, cy);
      if (!narrow) g.append(svgEl("text", { x: width - margin.right + 12, y: cy + 4, class: `stone-status ${onlyStone ? "extra" : ""}` }, coverText));
    } else {
      drawLadderMark(g, "now", x0, cy);
      drawLadderMark(g, row.major ? "target" : "target-minor", x1, cy);
      g.append(svgEl("text", { x: width - margin.right + 10, y: cy + 4, class: `ladder-gap ${row.major ? "counted" : ""}` }, `+${row.needed.toFixed(1)}`));
    }
    svg.append(g);
  });

  // The pinned skill if it is still in the chart, else the biggest jump. Leaving the chart returns to it.
  const pinned = shown.find((d) => pinKey(d) === ladderPin);
  if (!pinned) ladderPin = null;
  const first = pinned || [...major].sort((a, b) => b.needed - a.needed)[0] || shown[0];
  const rest = () => { renderSkillExplain(first, occs); markExplained(ladderGroups, first.skill.skill_id); };
  const restPinned = () => {
    const row = shown.find((d) => pinKey(d) === ladderPin) || [...major].sort((a, b) => b.needed - a.needed)[0] || shown[0];
    renderSkillExplain(row, occs);
    markExplained(ladderGroups, row.skill.skill_id);
  };
  svg.addEventListener("pointerleave", restPinned);
  markPinned(ladderGroups);
  rest();
  const detail = $("#ladder-detail");
  const dagger = shown.some((d) => d.lowPrecision);
  $("#ladder-dagger").hidden = !dagger;
  detail.textContent = "";
}

// Pinned skill in the Step 3 skill chart, per target so it resets when the goal changes.
let ladderPin = null;
const pinKey = (row) => `${state.selectedTarget}|${row.skill.skill_id}`;
function markPinned(groups) {
  groups.forEach((g) => g.classList.toggle("pinned", `${state.selectedTarget}|${g.dataset.skill}` === ladderPin));
}

function markExplained(groups, skillId) {
  groups.forEach((g) => g.classList.toggle("explained", g.dataset.skill === skillId));
}

function drawLadderMark(parent, kind, cx, cy) {
  if (kind === "now") parent.append(svgEl("circle", { cx, cy, r: 5.5, fill: "#ffffff", stroke: "#172733", "stroke-width": 2 }));
  else if (kind === "stone" || kind === "stone-extra") {
    parent.append(svgEl("rect", { x: cx - 5, y: cy - 5, width: 10, height: 10, transform: `rotate(45 ${cx} ${cy})`, fill: kind === "stone" ? ACCENT : "#91a2ad", stroke: "#ffffff", "stroke-width": 1.5 }));
  } else parent.append(svgEl("circle", { cx, cy, r: 6, fill: kind === "target" ? "#172733" : "#a9b6be" }));
}

// What a skill level means in practice: O*NET's three example tasks for the skill (levels 2, 4, 6),
// each marked against where you are now and where the target is.
function renderSkillExplain(row, occs) {
  const box = $("#skill-explain");
  box.innerHTML = "";
  if (!row) { box.hidden = true; return; }
  box.hidden = false;
  const hasStone = isNumber(row.stone);
  const head = htmlEl("p", "explain-head");
  head.append(htmlEl("strong", "", row.skill.skill_name), document.createTextNode(` — level ${row.now.toFixed(1)} in your job${hasStone ? `, ${row.stone.toFixed(1)} at ${shortTitle(occs[1].title)}` : ""}, ${row.target.toFixed(1)} for ${shortTitle(occs.at(-1).title)} (${row.needed >= 0 ? "+" : ""}${row.needed.toFixed(1)} levels).`));
  box.append(head);
  // A 0–7 ruler with the example levels and the three positions.
  const ruler = htmlEl("div", "explain-ruler");
  const at = (level) => `${clamp(level / 7, 0, 1) * 100}%`;
  const climb = htmlEl("span", "explain-climb");
  climb.style.left = at(Math.min(row.now, row.target));
  climb.style.width = `${(Math.abs(row.target - row.now) / 7) * 100}%`;
  ruler.append(climb);
  (row.skill.anchors || []).forEach((a) => {
    const tick = htmlEl("span", "explain-tick", String(a.level));
    tick.style.left = at(a.level);
    ruler.append(tick);
  });
  [["now", row.now], ...(hasStone ? [["stone", row.stone]] : []), ["target", row.target]].forEach(([kind, level]) => {
    const mark = htmlEl("span", `explain-mark ${kind}`);
    mark.style.left = at(level);
    ruler.append(mark);
  });
  box.append(ruler);
  const list = htmlEl("ul", "explain-list");
  (row.skill.anchors || []).forEach((a) => {
    const state_ = a.level <= row.now + 0.25 ? ["have", "your current job already works at this level"]
      : a.level <= row.target + 0.25 ? ["need", "needed for the target"]
      : a.level - row.target <= 1 ? ["near", `a little above the target level (${row.target.toFixed(1)})`]
      : ["beyond", "beyond what the target needs"];
    const li = htmlEl("li", `explain-item ${state_[0]}`);
    li.append(htmlEl("span", "explain-level", `Level ${a.level}`), htmlEl("span", "explain-text", `“${a.text}”`), htmlEl("span", "explain-tag", state_[1]));
    list.append(li);
  });
  box.append(list);
  head.append(document.createTextNode(" "), infoIcon("Level examples\nO*NET sample tasks for levels 2, 4, 6\nThey show how hard a level is,\nnot tasks of these particular jobs"));
}

// ---------- Browse similar careers: discovery only ("these careers exist"); judging them happens below ----------

const SOC_GROUPS = {
  "11": "Management", "13": "Business & financial", "15": "Computer & math", "17": "Architecture & engineering",
  "19": "Science", "21": "Community & social service", "23": "Legal", "25": "Education", "27": "Arts, design & media",
  "29": "Healthcare practitioners", "31": "Healthcare support", "33": "Protective service", "35": "Food service",
  "37": "Building & grounds", "39": "Personal care", "41": "Sales", "43": "Office & admin support",
  "45": "Farming & fishing", "47": "Construction", "49": "Installation & repair", "51": "Production", "53": "Transportation",
};
// trail: the careers the user has explored from, starting at their own job. focus: the career whose card is open.
const explorer = { trail: [], focus: null };

// Careers similar to `id`: O*NET's own Related Occupations list for it (up to 20, most similar first),
// keeping those with complete skill data. Careers that merely list `id` are left out: they are less similar.
function similarCareers(id) {
  return (OCC.get(id)?.related || []).filter((other) => RELATED.get(id)?.has(other) && other !== state.current);
}

function exploreFrom(id) {
  const at = explorer.trail.indexOf(id);
  explorer.trail = at >= 0 ? explorer.trail.slice(0, at + 1) : [...explorer.trail, id];
  explorer.focus = null;
  renderExplorer();
}

function renderExplorer() {
  const details = $("#explore-details");
  details.hidden = !analysisAvailable();
  if (details.hidden) return;
  if (explorer.trail[0] !== state.current && !state.targets.includes(explorer.trail[0])) { explorer.trail = [state.current]; explorer.focus = null; }
  $("#explore-count").textContent = `${similarCareers(state.current).length} careers similar to yours`;
  if (!details.open) return;

  const center = explorer.trail[explorer.trail.length - 1];
  const ids = similarCareers(center);

  // Starting points: your job, or any career you picked.
  const starts = $("#explore-starts");
  starts.innerHTML = "";
  starts.append(htmlEl("span", "explore-trail-label", "Start from"));
  [state.current, ...state.targets].forEach((id) => {
    const chip = htmlEl("button", "explore-start", id === state.current ? `${shortTitle(OCC.get(id).title)} (your job)` : shortTitle(OCC.get(id).title));
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(explorer.trail[0] === id));
    chip.addEventListener("click", () => { explorer.trail = [id]; explorer.focus = null; renderExplorer(); });
    starts.append(chip);
  });
  starts.append(infoIcon("Related careers\nO*NET's related list, most similar first\nGrouped by field · click one for details"));

  // Breadcrumb trail.
  const trail = $("#explore-trail");
  trail.innerHTML = "";
  trail.append(htmlEl("span", "explore-trail-label", "Careers similar to"));
  explorer.trail.forEach((id, index) => {
    if (index) trail.append(htmlEl("span", "explore-trail-sep", "›"));
    const last = index === explorer.trail.length - 1;
    const crumb = htmlEl(last ? "strong" : "button", last ? "explore-crumb current" : "explore-crumb", index === 0 && id === state.current ? `${OCC.get(id).title} (your job)` : OCC.get(id).title);
    if (!last) { crumb.type = "button"; crumb.addEventListener("click", () => exploreFrom(id)); }
    trail.append(crumb);
  });

  // Groups by occupation field, in order of the most similar career in each.
  const groups = new Map();
  ids.forEach((id) => {
    const code = id.slice(0, 2);
    if (!groups.has(code)) groups.set(code, []);
    groups.get(code).push(id);
  });
  const list = $("#explore-groups");
  list.innerHTML = "";
  groups.forEach((members, code) => {
    const group = htmlEl("div", "explore-group");
    group.append(htmlEl("p", "explore-group-name", `${SOC_GROUPS[code] || "Other"} · ${members.length}`));
    const chips = htmlEl("div", "explore-chips");
    members.forEach((id) => {
      const picked = state.targets.includes(id);
      const chip = htmlEl("button", `explore-chip${picked ? " picked" : ""}${explorer.focus === id ? " focused" : ""}`, `${picked ? "✓ " : ""}${OCC.get(id).title}`);
      chip.type = "button";
      chip.setAttribute("aria-pressed", String(explorer.focus === id));
      chip.addEventListener("click", () => { explorer.focus = explorer.focus === id ? null : id; renderExplorer(); });
      chips.append(chip);
    });
    group.append(chips);
    // The description card opens directly under the field that holds the clicked career.
    if (members.includes(explorer.focus)) group.append(exploreCard(OCC.get(explorer.focus)));
    list.append(group);
  });
  if (!ids.length) list.append(htmlEl("p", "field-note", "O*NET lists no similar careers with complete skill data here."));
}

function exploreCard(occ) {
  const card = htmlEl("div", "explore-card");
  card.setAttribute("aria-live", "polite");
  const picked = state.targets.includes(occ.onet_soc);
  card.append(htmlEl("strong", "explore-card-title", occ.title));
  card.append(htmlEl("p", "explore-card-text", occ.description || "No O*NET description available."));
  const actions = htmlEl("div", "explore-card-actions");
  const add = htmlEl("button", picked ? "explore-action secondary" : "explore-action", picked ? "✓ In your comparison · remove" : "+ Add to comparison");
  add.type = "button";
  add.addEventListener("click", () => toggleTarget(occ.onet_soc));
  const more = htmlEl("button", "explore-action secondary", "Careers similar to this →");
  more.type = "button";
  more.addEventListener("click", () => exploreFrom(occ.onet_soc));
  actions.append(add, more);
  if (occ.ooh_url) {
    const link = htmlEl("a", "explore-card-link", "BLS Occupational Outlook ↗");
    link.href = occ.ooh_url;
    link.target = "_blank";
    link.rel = "noopener";
    actions.append(link);
  }
  card.append(actions);
  return card;
}

function toggleTarget(id) {
  setMessage();
  if (state.targets.includes(id)) {
    removeTarget(id);
  } else if (state.targets.length >= 5) {
    setMessage("Choose no more than five occupations to compare. Remove one first.");
    return;
  } else {
    state.targets.push(id);
    state.selectedRoute = null;
  }
  renderAll();
}

// ---------- ② Routes: two route lines (go directly vs. one stepping-stone) + a table of every stepping-stone ----------

// key: table sort; showLittle / showLong: open the two folded groups.
const stoneView = { key: "even", asc: null, showLittle: false, showLong: false };

const STONE_SORTS = {
  even: { value: (r) => r.hardestShare, ascending: true },
  extra: { value: (r) => detourShare(r), ascending: true },
  pay: { value: (r) => OCC.get(r.bridgeId).median_annual_wage_2025 },
};

function sortedStones(list) {
  const sort = STONE_SORTS[stoneView.key];
  const asc = stoneAsc();
  return [...list].sort((a, b) => {
    const hard = needsMoreExperience(a) - needsMoreExperience(b);
    if (hard) return hard; // stepping-stones harder to enter than the goal always go last
    const va = sort.value(a);
    const vb = sort.value(b);
    if (!isNumber(va) || !isNumber(vb)) return isNumber(va) ? -1 : isNumber(vb) ? 1 : 0;
    return (asc ? va - vb : vb - va) || a.totalLoad - b.totalLoad;
  });
}

// The stepping-stone drawn next to "go directly": the one the user clicked, else the first row of the table.
function drawnBridge() {
  const routes = allRoutes(state.selectedTarget);
  const picked = routes.slice(1).find((d) => d.key === state.selectedRoute);
  if (picked) return picked;
  const acceptable = routes.slice(1).filter((r) => bridgeAcceptable(r) && helpsEarly(r) && !needsMoreExperience(r));
  return routes[0].skillsNeeded && acceptable.length ? sortedStones(acceptable)[0] : null;
}

function chooseRoute(key) {
  state.selectedRoute = key;
  renderRoutes();
  renderStoneChart();
  renderSkillLadder();
}

// Routes are shown as one table, "go directly" first, each row with its route drawn in small.
function renderStoneChart() {
  renderStoneTable();
}

// Each route is a line of stations: you → (stepping-stone job) → target. Distance along the line is
// learning, with 100% = what a direct move needs; a line ending past 100% is a detour.
function drawRouteLines(container, lines) {
  const rowH = 72;
  const top = 24;
  const height = top + lines.length * rowH + 4;
  const { svg, width } = createChartSvg(container, "Routes drawn as lines from your job to the target; the diamond is the stepping-stone job, distance is learning", height, 520);
  const left = 18;
  const right = 96;
  const maxExtra = Math.max(BRIDGE_MAX_DETOUR, ...lines.map(detourShare));
  const scaleMax = 1 + Math.min(maxExtra, 1);
  const x = (v) => left + (Math.min(v, scaleMax) / scaleMax) * (width - left - right);
  const x100 = x(1);
  svg.append(svgEl("line", { x1: x100, x2: x100, y1: top - 4, y2: height - 4, stroke: "#172733", "stroke-dasharray": "2 3", opacity: 0.55 }));
  svg.append(svgEl("text", { x: x100, y: top - 10, "text-anchor": "middle", class: "tick-label" }, "100% = learning for a direct move"));
  const target = OCC.get(state.selectedTarget);
  const you = OCC.get(state.current);
  const selectedKey = selectedRoute().key;
  const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
  const centred = (g, cx, y, text, cls, chars = text.length) => {
    const half = chars * 3.1;
    g.append(svgEl("text", { x: clamp(cx, left + half, width - 4 - half), y, "text-anchor": "middle", class: cls }, text));
  };
  lines.forEach((route, index) => {
    const y0 = top + index * rowH;
    const isDirect = !route.bridgeId;
    const detour = isDirect ? 0 : detourShare(route);
    const total = 1 + detour;
    const ly = y0 + 36;
    const g = svgEl("g", { class: `route-line ${route.key === selectedKey ? "selected" : ""} ${!isDirect && !bridgeAcceptable(route) ? "too-long" : ""}`, tabindex: 0, role: "button" });
    g.append(svgEl("rect", { x: 0, y: y0, width, height: rowH - 4, class: "route-hit" }));
    g.append(svgEl("text", { x: left, y: y0 + 14, class: `route-name ${route.key === selectedKey ? "selected" : ""}` }, isDirect ? "GO DIRECTLY" : fit(`VIA ${OCC.get(route.bridgeId).title.toUpperCase()}`, 70)));
    const x0 = x(0);
    const xEnd = x(total);
    if (isDirect) {
      g.append(svgEl("line", { x1: x0, x2: xEnd, y1: ly, y2: ly, class: "route-seg first" }));
      centred(g, (x0 + xEnd) / 2, ly - 9, `learn ${route.skillsNeeded} new skill${route.skillsNeeded === 1 ? "" : "s"}`, "route-seg-label");
      g.append(svgEl("text", { x: x0, y: ly + 22, class: "station-name" }, `You: ${fit(shortTitle(you.title), 34)}`));
      g.append(svgEl("text", { x: xEnd, y: ly + 22, "text-anchor": "end", class: "station-name" }, fit(shortTitle(target.title), 34)));
      drawStation(g, x0, ly, "start");
      drawStation(g, xEnd, ly, "end");
    } else {
      const stone = OCC.get(route.bridgeId);
      const [s1, s2] = route.stepShares;
      const xs = x(s1 * total);
      g.append(svgEl("line", { x1: x0, x2: xs, y1: ly, y2: ly, class: "route-seg first" }));
      g.append(svgEl("line", { x1: xs, x2: xEnd, y1: ly, y2: ly, class: "route-seg second" }));
      if (xs - x0 > 70) centred(g, (x0 + xs) / 2, ly - 9, `${fmtShare(s1)} of the learning`, "route-seg-label");
      if (xEnd - xs > 70) centred(g, (xs + xEnd) / 2, ly - 9, `${fmtShare(s2)}`, "route-seg-label");
      centred(g, xs, ly + 22, fit(shortTitle(stone.title), 44), "station-name");
      g.append(svgEl("text", { x: xEnd + 9, y: ly + 4, class: "route-extra" }, detour >= 0.005 ? `+${fmtShare(detour)} extra` : "no extra"));
      drawStation(g, x0, ly, "start");
      drawStation(g, xs, ly, "stone");
      drawStation(g, xEnd, ly, "end");
    }
    g.setAttribute("data-tip", isDirect ? `Go directly: ${route.skillsNeeded} new skills in one move` : `Via ${OCC.get(route.bridgeId).title}\n${splitVerdict(route).text}`);
    g.addEventListener("click", () => chooseRoute(route.key));
    g.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); chooseRoute(route.key); } });
    svg.append(g);
  });
}

function drawStation(parent, cx, cy, kind) {
  if (kind === "start") parent.append(svgEl("circle", { cx, cy, r: 6, fill: "#ffffff", stroke: "#172733", "stroke-width": 2.5 }));
  else if (kind === "stone") parent.append(svgEl("rect", { x: cx - 6, y: cy - 6, width: 12, height: 12, transform: `rotate(45 ${cx} ${cy})`, fill: "#ffffff", stroke: ACCENT, "stroke-width": 2.5 }));
  else parent.append(svgEl("circle", { cx, cy, r: 6.5, fill: "#172733" }));
}

// Every stepping-stone, one compact row each, drawn like the career table so they can be compared at a glance.
function stoneHeader(key, label, hint, info = null) {
  const th = htmlEl("th");
  th.scope = "col";
  const active = stoneView.key === key;
  const body = key ? htmlEl("button", `sort-header ${active ? "active" : ""}`) : htmlEl("div");
  body.append(htmlEl("span", "col-label", key ? `${label} ${active ? (stoneAsc() ? "↑" : "↓") : "↕"}` : label));
  if (key) {
    body.type = "button";
    const nextAsc = active ? !stoneAsc() : STONE_SORTS[key].ascending;
    body.dataset.tip = active ? "Click to reverse the order" : "Click to sort by this column";
    th.setAttribute("aria-sort", active ? (stoneAsc() ? "ascending" : "descending") : "none");
    body.addEventListener("click", () => { stoneView.asc = nextAsc; stoneView.key = key; renderStoneChart(); });
  }
  const top = htmlEl("div", "col-top");
  top.append(body);
  if (info) top.append(infoIcon(info));
  th.append(top);
  if (hint) th.append(htmlEl("span", "col-hint", hint));
  return th;
}

// A stepping-stone that more than doubles the learning, or covers under 5% of the climb before you
// reach it, is not a stepping-stone in any useful sense: it is left out (and counted), not listed.
const STONE_EXCLUDE_DETOUR = 1.0;
const STONE_EXCLUDE_HELP = 0.05;
// Two folded groups, each opened on its own: stepping-stones that cover under 25% of the climb before you
// reach them (the job barely moves you toward the target), and long detours (25–100% extra learning).
// A large first step (e.g. 80% before · 20% after) is not folded: that job is itself close to the target.
const STONE_FOLD_HELP = 0.25;
// Judged on the percentage the table shows, so a row reading "25% before" is never folded.
const helpsEarly = (r) => Math.round(r.stepShares[0] * 100) >= STONE_FOLD_HELP * 100;

function stoneTiers(targetId) {
  const candidates = allRoutes(targetId).slice(1);
  const excludedRoute = (r) => detourShare(r) > STONE_EXCLUDE_DETOUR || r.stepShares[0] < STONE_EXCLUDE_HELP;
  const kept = candidates.filter((r) => !excludedRoute(r));
  return {
    candidates,
    acceptable: sortedStones(kept.filter((r) => bridgeAcceptable(r) && helpsEarly(r))),
    little: sortedStones(kept.filter((r) => bridgeAcceptable(r) && !helpsEarly(r))),
    long: sortedStones(kept.filter((r) => !bridgeAcceptable(r))),
    excluded: candidates.filter(excludedRoute),
  };
}
const EXCLUDED_REASON = "they would more than double the learning, or barely move you toward the target before you reach them";

function renderStoneTable() {
  const wrap = $("#stone-table");
  wrap.innerHTML = "";
  const routes = allRoutes(state.selectedTarget);
  const direct = routes[0];
  const { acceptable, little, long } = stoneTiers(state.selectedTarget);
  const candidates = routes.slice(1);
  wrap.hidden = false;
  if (!direct.skillsNeeded) {
    wrap.append(htmlEl("p", "route-note stone-facts", "No skill needs to rise by a full level: nothing to plan."));
    return;
  }
  const shown = [...acceptable, ...(stoneView.showLittle ? little : []), ...(stoneView.showLong ? long : [])];
  const selectedKey = selectedRoute().key;
  const pays = shown.map((r) => OCC.get(r.bridgeId).median_annual_wage_2025).filter(isNumber);
  const maxPay = Math.max(1, ...pays, state.currentSalary || 0) * 1.08;
  // One learning scale for every row: 100% = a direct move; room on the right for the longest detour shown.
  const scaleMax = 1 + Math.min(1, Math.max(BRIDGE_MAX_DETOUR, ...shown.map(detourShare)));
  const at = (v) => `${(Math.min(v, scaleMax) / scaleMax) * 100}%`;

  // Only what the table shows; folded groups are counted on their own toggles below the table.
  const facts = htmlEl("p", "route-note stone-facts");
  if (!candidates.length) facts.append(document.createTextNode("No job is related to both ends in O*NET, so there is no stepping-stone route."));
  else facts.append(document.createTextNode(`${acceptable.length || "No"} stepping-stone job${acceptable.length === 1 ? "" : "s"} shown`));
  wrap.append(facts);
  const table = htmlEl("table", "comparison stone-table");
  const thead = document.createElement("thead");
  const head = document.createElement("tr");
  head.append(
    stoneHeader(null, "Route", ""),
    stoneHeader("even", "How the learning splits", "○ you  ◆ stepping-stone  ● target · indicative", "How the learning splits (indicative)\nShare of the summed skill-level gap (O*NET 0–7)\nAssumes each level of each skill counts the same\nA rough guide, not hours or effort\nLine length = learning needed\nPast the dashed tick = more than going straight there"),
    stoneHeader("extra", "Extra learning", "only the stepping-stone needs · indicative", "Extra learning (indicative)\nLevels the stepping-stone needs but the target doesn't\nShare of going straight there · over 25% = long detour\nSame summed-level estimate as the split"),
    stoneHeader("pay", "Stepping-stone pay", "● median  | yours", "Stepping-stone pay\nBLS 2025 median\nOrange: below your salary or minimum"),
    stoneHeader(null, "Biggest jump", "one skill", "Biggest jump\nLargest single-skill increase on the route\nStep 1: before the stepping-stone · step 2: after"),
    stoneHeader(null, "Education & experience", "for the stepping-stone", "Education & experience\nBLS typical entry path of the stepping-stone job\nNot a hard requirement"),
  );
  thead.append(head);
  const tbody = document.createElement("tbody");

  // The route drawn in small: a line from you to the target, the stepping-stone job as a diamond.
  const routeGlyph = (route) => {
    const isDirect = !route.bridgeId;
    const total = 1 + (isDirect ? 0 : detourShare(route));
    const s1 = isDirect ? 1 : route.stepShares[0];
    const track = htmlEl("div", "route-track");
    const full = htmlEl("span", "rt-100");
    full.style.left = at(1);
    const seg1 = htmlEl("span", "rt-seg first");
    seg1.style.width = at(s1 * total);
    track.append(full, seg1);
    if (!isDirect) {
      const seg2 = htmlEl("span", "rt-seg second");
      seg2.style.left = at(s1 * total);
      seg2.style.width = `calc(${at(total)} - ${at(s1 * total)})`;
      const stone = htmlEl("span", "rt-stone");
      stone.style.left = at(s1 * total);
      track.append(seg2, stone);
    }
    const end = htmlEl("span", "rt-end");
    end.style.left = at(total);
    track.append(htmlEl("span", "rt-start"), end);
    return track;
  };

  const addRow = (route) => {
    const isDirect = !route.bridgeId;
    const occ = isDirect ? null : OCC.get(route.bridgeId);
    const tooLong = !isDirect && !bridgeAcceptable(route);
    const folded = tooLong || (!isDirect && !helpsEarly(route));
    const tr = htmlEl("tr", `${route.key === selectedKey ? "selected" : ""} ${folded ? "too-long" : ""} ${isDirect ? "direct-row" : ""}`);
    tr.addEventListener("click", () => chooseRoute(route.key));
    const name = htmlEl("th", "career-cell");
    name.scope = "row";
    const button = htmlEl("button", "career-button");
    button.type = "button";
    const label = htmlEl("span", "career-name");
    label.append(htmlEl("small", "route-first", isDirect ? "Go straight to" : "First work as"), document.createTextNode(isDirect ? OCC.get(state.selectedTarget).title : occ.title));

    button.append(label);
    button.addEventListener("click", (event) => { event.stopPropagation(); chooseRoute(route.key); });
    name.append(button);

    const routeWrap = htmlEl("div", "bar-cell route-cell");
    routeWrap.append(routeGlyph(route));
    if (isDirect) cellText(routeWrap, route.skillsNeeded === 1 ? "1 new skill, all at once" : `All ${route.skillsNeeded} new skills at once`, "");
    else cellText(routeWrap, `≈${fmtShare(route.stepShares[0])} of the gap there · ${fmtShare(route.stepShares[1])} after`, folded ? "" : { split: "Two smaller steps", first: "That job covers most of it", second: "Most of it comes after" }[splitVerdict(route).key]);
    const extra = isDirect ? 0 : detourShare(route);
    const extraCell = cellText(htmlEl("div", "bar-cell"), extra >= 0.005 ? `+${fmtShare(extra)}` : "None", "");
    const jumps = route.steps.map(biggestJump);
    const worst = jumps.length > 1 && jumps[1] && (!jumps[0] || jumps[1].levels > jumps[0].levels) ? 1 : 0;
    const jumpCell = cellText(htmlEl("div", "bar-cell"), jumps[worst] ? fmtJump(jumps[worst]) : "None",
      isDirect || !jumps[worst] ? "" : worst === 0 ? "step 1" : "step 2");
    let payContent;
    let entryContent;
    if (isDirect) {
      payContent = cellText(htmlEl("div", "bar-cell"), "—", "No stepping-stone job");
      entryContent = cellText(htmlEl("div", "bar-cell"), "—", "");
    } else {
      const wageChange = isNumber(occ.median_annual_wage_2025) && isNumber(state.currentSalary) && state.currentSalary > 0 ? (occ.median_annual_wage_2025 - state.currentSalary) / state.currentSalary : null;
      payContent = payCell({ occ, wageChange }, maxPay);
      entryContent = educationCell(occ);
      if (needsMoreExperience(route)) {
        const goal = OCC.get(state.selectedTarget);
        entryContent.dataset.tip = `Related experience\n${shortTitle(occ.title)}\t${fmtExperience(occ.related_work_experience)}\n${shortTitle(goal.title)}\t${fmtExperience(goal.related_work_experience)}\nAsks for much more than your goal, so listed last`;
      }
    }
    tr.append(name);
    const labels = ["How the learning splits", "Extra learning", "Stepping-stone pay", "Biggest jump", "Education & experience"];
    [routeWrap, extraCell, payContent, jumpCell, entryContent].forEach((content, i) => {
      const td = htmlEl("td", isDirect && (i === 2 || i === 4) ? "not-applicable" : "");
      td.dataset.label = labels[i];
      td.append(content);
      tr.append(td);
    });
    tbody.append(tr);
  };

  addRow(direct);
  acceptable.forEach(addRow);
  // Less ideal stepping-stones are folded into two groups, each with its own switch; the switch row
  // stays above its rows when open, so it also labels why those rows are dimmed.
  if (little.length || long.length) {
    const tr = htmlEl("tr", "divider-row fold-head");
    const td = htmlEl("td", "", "Less ideal stepping-stone jobs");
    td.colSpan = 6;
    tr.append(td);
    tbody.append(tr);
  }
  const foldGroup = (routes, flag, text, tip) => {
    if (!routes.length) return;
    const tr = htmlEl("tr", "divider-row fold-row");
    const td = htmlEl("td");
    td.colSpan = 6;
    const toggle = htmlEl("button", "text-button inline", `${stoneView[flag] ? "▾" : "▸"} ${text}`);
    toggle.type = "button";
    toggle.dataset.tip = tip;
    toggle.setAttribute("aria-expanded", String(stoneView[flag]));
    toggle.addEventListener("click", (event) => { event.stopPropagation(); stoneView[flag] = !stoneView[flag]; renderStoneChart(); });
    td.append(toggle);
    tr.append(td);
    tbody.append(tr);
    if (stoneView[flag]) routes.forEach(addRow);
  };
  const jobs = (n) => (n === 1 ? "1 job that" : `${n} jobs that`);
  foldGroup(little, "showLittle", `${jobs(little.length)} ${little.length === 1 ? "helps" : "help"} little toward your goal`, "Under 25% of your learning happens there");
  foldGroup(long, "showLong", `${jobs(long.length)} ${long.length === 1 ? "needs" : "need"} too much extra learning`, "25–100% more to learn just to get that job");
  table.append(thead, tbody);
  const scroller = htmlEl("div", "comparison-wrap");
  scroller.append(table);
  wrap.append(scroller);
}

// ---------- Steps: ① your situation → ② compare careers → ③ plan your move ----------
// One page, three steps. The step and the user's choices live in the URL hash, so the back button,
// refresh and shared links all work, e.g. #route?cur=15-1232.00&t=15-1211.00,15-1252.00&sel=15-1211.00&sal=62000&min=55000

// Step 0 (the big picture, drawn by findings.js) is optional, but the page opens on it.
const STEPS = ["overview", "setup", "compare", "route"];
let currentStep = "overview";

function stepAvailable(step) {
  if (step === "overview" || step === "setup") return true;
  const ready = Boolean(state.current) && analysisAvailable() && state.targets.length > 0;
  return step === "route" ? ready && state.targets.includes(state.selectedTarget) : ready;
}

// URL hash for a step plus the current choices, e.g. #compare?cur=…&t=…&sal=…, so links can be shared.
function hashFor(step) {
  const params = new URLSearchParams();
  if (state.current) params.set("cur", state.current);
  if (state.targets.length) params.set("t", state.targets.join(","));
  if (state.selectedTarget) params.set("sel", state.selectedTarget);
  if (isNumber(state.currentSalary)) params.set("sal", String(state.currentSalary));
  if (isNumber(state.minSalary)) params.set("min", String(state.minSalary));
  const query = params.toString().replaceAll("%2C", ",");
  return `#${step}${query ? `?${query}` : ""}`;
}

// Writes the hash for the current step; push = true adds a history entry (Back returns to the previous step).
function writeHash(push = false) {
  if (typeof history === "undefined" || typeof location === "undefined") return;
  const hash = hashFor(currentStep);
  if (location.hash === hash) return;
  if (push) history.pushState(null, "", hash);
  else history.replaceState(null, "", hash);
}

// Reads the step and choices from the hash. Returns the step, or null when the hash is empty.
function readHash() {
  if (typeof location === "undefined" || !location.hash) return null;
  const [stepPart, query = ""] = location.hash.slice(1).split("?");
  const params = new URLSearchParams(query);
  if (params.get("cur") && OCC.has(params.get("cur"))) state.current = params.get("cur");
  if (params.has("t")) state.targets = params.get("t").split(",").filter((id) => OCC.has(id));
  if (params.get("sel")) state.selectedTarget = params.get("sel");
  state.selectedRoute = null;
  normalizeState();
  setSalaryDefaults(OCC.get(state.current));
  if (params.has("sal") && isNumber(Number(params.get("sal")))) state.currentSalary = Number(params.get("sal"));
  if (params.has("min") && isNumber(Number(params.get("min")))) state.minSalary = Number(params.get("min"));
  return STEPS.includes(stepPart) ? stepPart : "overview";
}

function renderStepper() {
  const fieldName = state.current && FINDINGS ? FINDINGS.groups.get(state.current.slice(0, 2)) : null;
  const subs = {
    overview: fieldName ? `Patterns across all jobs, with ${fieldName}` : "Patterns across all jobs",
    setup: state.current ? OCC.get(state.current).title : "Start here",
    compare: state.targets.length ? `Explore ${state.targets.length} career${state.targets.length === 1 ? "" : "s"} you're interested in` : "Pick at least one career first",
    route: state.targets.includes(state.selectedTarget) ? shortTitle(OCC.get(state.selectedTarget).title) : state.targets.length ? "Click a career in Step 2 first" : "Pick at least one career first",
  };
  document.querySelectorAll(".step-tab").forEach((tab) => {
    const step = tab.dataset.step;
    tab.disabled = !stepAvailable(step);
    tab.setAttribute("aria-current", step === currentStep ? "step" : "false");
    // Steps before the current one show a check mark (visited), the rest their number.
    const done = step !== "overview" && STEPS.indexOf(step) < STEPS.indexOf(currentStep);
    tab.classList.toggle("done", done);
    tab.querySelector(".step-num").textContent = done ? "✓" : String(STEPS.indexOf(step));
    tab.querySelector(".step-sub").textContent = subs[step];
  });
  const toRoute = $("#to-route");
  toRoute.disabled = !stepAvailable("route");
  toRoute.textContent = state.selectedTarget && state.targets.includes(state.selectedTarget)
    ? `Plan your move to ${shortTitle(OCC.get(state.selectedTarget).title)} →` : "Click a career above to plan your move";
  const next = $("#to-compare");
  next.disabled = !stepAvailable("compare");
  $("#to-compare-hint").textContent = !state.current ? "Choose your current occupation first."
    : !analysisAvailable() ? "This occupation has no complete skill profile, so careers cannot be compared from it."
    : !state.targets.length ? "Add at least one career you're considering."
    : "";
}

function renderCareerTabs() {
  const tabs = $("#career-tabs");
  tabs.innerHTML = "";
  state.targets.forEach((id) => {
    const tab = htmlEl("button", "career-tab", shortTitle(OCC.get(id).title));
    tab.type = "button";
    tab.setAttribute("aria-pressed", String(id === state.selectedTarget));
    tab.addEventListener("click", () => selectTarget(id));
    tabs.append(tab);
  });
}

function openRoute(id) {
  state.selectedTarget = id;
  state.selectedRoute = null;
  stoneView.showLittle = false;
  stoneView.showLong = false;
  goStep("route");
}

function goStep(step, push = true) {
  if (!stepAvailable(step)) step = "setup";
  currentStep = step;
  document.querySelectorAll(".step").forEach((el) => { el.hidden = el.dataset.step !== step; });
  // Charts size themselves to their container, so draw them once their step is visible.
  if (step !== "setup" && analysisAvailable() && state.targets.length) renderAnalysis();
  renderStepper();
  writeHash(push);
  if (push && typeof window !== "undefined" && window.scrollTo) window.scrollTo({ top: 0 });
}

// ---------- Empty states & orchestration ----------

function clearAnalysis(headline, mainTitle, mainDetail) {
  $("#comparison-title").textContent = headline;
  emptyState($("#comparison-table"), mainTitle, mainDetail);
  $("#detail-grid").hidden = true;
}

function renderUnavailableAnalysis() {
  clearAnalysis(`${OCC.get(state.current).title}: market information only`, "Comparison unavailable", "This occupation's complete skill profile is unavailable, so routes are disabled rather than estimated from missing values.");
}

function renderStartState() {
  clearAnalysis("Start with your current occupation", "Nothing to compare yet", "Choose your current occupation above, or try the sample.");
}

function renderNoTargetsAnalysis() {
  clearAnalysis("Choose a career to explore", "Add a career to compare", "Pick a suggested career or search the occupation library above.");
}

function renderAnalysis() {
  routeCache.clear();
  if (!state.targets.length) {
    renderNoTargetsAnalysis();
    return;
  }
  // Step 3 plans the career picked in Step 2; nothing is preselected.
  if (!state.targets.includes(state.selectedTarget)) state.selectedTarget = null;
  renderComparison();
  if (!state.selectedTarget) { $("#detail-grid").hidden = true; return; }
  $("#detail-grid").hidden = false;
  $("#detail-title").textContent = OCC.get(state.selectedTarget).title;
  renderCareerTabs();
  renderRoutes();
  renderStoneChart();
  renderSkillLadder();
}

function toggleAnalysisControls() {
  const disabled = !analysisAvailable();
  ["#current-salary", "#min-salary"].forEach((selector) => {
    document.querySelectorAll(selector).forEach((node) => { node.disabled = disabled; });
  });
  const targetSearch = $("#target-search");
  targetSearch.disabled = !state.current;
  targetSearch.placeholder = state.current ? "Search and add an occupation" : "Choose your current occupation first";
}

// Redraws every view from `state`. Called after any change to the inputs.
function renderAll() {
  routeCache.clear();
  renderTargetOptions();
  renderSuggestions();
  toggleAnalysisControls();
  renderExplorer();
  if (!state.current) renderStartState();
  else if (analysisAvailable()) renderAnalysis();
  else renderUnavailableAnalysis();
  if (!stepAvailable(currentStep)) goStep("setup", false);
  renderStepper();
  writeHash();
  renderFindingsHooks();
}

// Charts are drawn to their container's width, so redraw them when a chart container's width changes
// (window resize, phone rotation, or a late layout).
let resizeTimer = null;
function watchChartWidths() {
  if (typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver((entries) => {
    const changed = entries.some((entry) => Math.abs(entry.target.clientWidth - Number(entry.target.dataset.drawnWidth || 0)) > 4);
    if (!changed) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (currentStep !== "setup" && analysisAvailable() && state.targets.length) renderAnalysis(); }, 120);
  });
  ["#sensitivity-chart", "#skill-ladder"].forEach((selector) => observer.observe($(selector)));
}

// Attaches all input, button and keyboard listeners once, at start-up.
function bindControls() {
  watchChartWidths();
  ["current", "target"].forEach((mode) => {
    const input = $(`#${mode}-search`);
    input.addEventListener("focus", () => {
      if (mode === "current") input.select();
      renderSearchResults(mode);
    });
    input.addEventListener("input", () => renderSearchResults(mode));
    input.addEventListener("keydown", (event) => { if (event.key === "Escape") hideSearchResults(mode); });
  });
  document.addEventListener("click", (event) => {
    ["current", "target"].forEach((mode) => {
      if (!event.target.closest(`#${mode}-search`) && !event.target.closest(`#${mode}-results`)) {
        hideSearchResults(mode);
        if (mode === "current") $("#current-search").value = OCC.get(state.current)?.title || "";
      }
    });
  });

  ["#current-salary", "#min-salary"].forEach((selector) => {
    const input = $(selector);
    input.addEventListener("input", () => {
      const value = input.value === "" ? null : Number(input.value);
      if (selector === "#current-salary") state.currentSalary = value;
      else state.minSalary = value;
    });
    input.addEventListener("change", () => {
      state.selectedRoute = null;
      renderAll();
    });
  });
  $("#explore-details").addEventListener("toggle", () => renderExplorer());
  document.querySelectorAll(".suggest-mode").forEach((button) => button.addEventListener("click", () => { suggestMode = button.dataset.mode; renderSuggestions(); }));
  document.querySelectorAll(".step-tab").forEach((tab) => tab.addEventListener("click", () => goStep(tab.dataset.step)));
  $("#to-compare").addEventListener("click", () => goStep("compare"));
  $("#to-route").addEventListener("click", () => goStep("route"));
  // Step 0's shrinking-job lookup opens that job as the current job in Step 1.
  window.addEventListener("findings:open-job", (event) => {
    const occupation = OCC.get(event.detail?.code);
    if (!occupation) return;
    state.current = occupation.onet_soc;
    state.profileOccupation = occupation.onet_soc;
    normalizeTargetsAfterCurrentChange();
    setSalaryDefaults(occupation);
    state.selectedRoute = null;
    syncInputs();
    renderAll();
    goStep("setup");
  });
  document.querySelectorAll("[data-go]").forEach((link) => link.addEventListener("click", () => goStep(link.dataset.go)));
  $("#ladder-toggle").addEventListener("click", () => {
    showMinorSkills = !showMinorSkills;
    renderSkillLadder();
  });
  $("#reset-button").addEventListener("click", () => {
    Object.assign(state, structuredClone(DEFAULTS));
    normalizeState();
    setSalaryDefaults(OCC.get(state.current));
    syncInputs();
    setMessage();
    renderAll();
  });
  $("#sample-button").addEventListener("click", () => {
    Object.assign(state, structuredClone(DEFAULTS), structuredClone(SAMPLE));
    normalizeState();
    setSalaryDefaults(OCC.get(state.current));
    syncInputs();
    setMessage();
    renderAll();
  });
}

function normalizeState() {
  if (state.current && !OCC.has(state.current)) state.current = null;
  state.targets = state.targets.filter((id) => OCC.has(id) && OCC.get(id).route_calculation_available && id !== state.current);
  normalizeTargetsAfterCurrentChange();
  if (!state.profileOccupation || !OCC.has(state.profileOccupation)) state.profileOccupation = state.current;
}

function syncInputs() {
  $("#current-search").value = OCC.get(state.current)?.title || "";
  $("#target-search").value = "";
  $("#current-salary").value = isNumber(state.currentSalary) ? String(state.currentSalary) : "";
  $("#min-salary").value = isNumber(state.minSalary) ? String(state.minSalary) : "";
}

// Makes O*NET Related Occupations symmetric (A lists B or B lists A) among route-eligible occupations.
function buildRelatedGraph() {
  RELATED = new Map(routeEligible.map((d) => [d.onet_soc, new Set()]));
  routeEligible.forEach((occupation) => {
    (occupation.related || []).forEach((other) => {
      if (!RELATED.has(other) || other === occupation.onet_soc) return;
      RELATED.get(occupation.onet_soc).add(other);
      RELATED.get(other).add(occupation.onet_soc);
    });
  });
}

// Start-up: load data.json, index occupations, restore choices from the URL hash, draw, and open a step.
async function start() {
  try {
    const response = await fetch("data.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    DATA = await response.json();
    OCC = new Map(DATA.occupations.map((d) => [d.onet_soc, d]));
    routeEligible = DATA.occupations.filter((d) => d.route_calculation_available);
    buildRelatedGraph();
    const weighted = DATA.occupations.filter((d) => isNumber(d.employment_2025_thousands) && isNumber(d.employment_2035_thousands));
    const base = weighted.reduce((sum, d) => sum + d.employment_2025_thousands, 0);
    averageGrowth = base > 0 ? (weighted.reduce((sum, d) => sum + d.employment_2035_thousands, 0) / base - 1) * 100 : null;
    normalizeState();
    setSalaryDefaults(OCC.get(state.current));
    const initialStep = readHash();
    syncInputs();
    bindControls();
    renderAll();
    goStep(initialStep || "overview", false);
    window.addEventListener("popstate", () => {
      const step = readHash() || "overview";
      syncInputs();
      renderAll();
      goStep(step, false);
    });
  } catch (error) {
    $("#comparison-title").textContent = "The dashboard data could not be loaded. Run it through a local web server and confirm that site/data.json is present.";
    console.error(error);
  }
}

start();
