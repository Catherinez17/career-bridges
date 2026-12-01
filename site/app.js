const DEFAULTS = {
  current: null,
  targets: [],
  selectedTarget: null,
  selectedRoute: null,
  profileOccupation: null,
  currentSalary: null,
  minSalary: null,
  sortKey: "skills",
};

// Sample: a cashier weighing five realistic moves. Together they show every kind of result:
// a stepping-stone that splits the climb (bookkeeping clerk, accountant), one whose first step is
// most of the climb (food service manager via retail supervisor), one that leaves most of it for
// afterwards (licensed practical nurse via pharmacy aide), and none at all (dental assistant).
const SAMPLE = {
  current: "41-2011.00",
  targets: ["43-3031.00", "13-2011.00", "11-9051.00", "29-2061.00", "31-9091.00"],
  selectedTarget: "43-3031.00",
  selectedRoute: null,
  profileOccupation: "41-2011.00",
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

function renderOccupationProfile() {
  const container = $("#occupation-profile");
  // Shown only for occupations without a skill profile; everything else appears in the views.
  const occupation = [OCC.get(state.profileOccupation), OCC.get(state.current)].find((d) => d && !d.route_calculation_available);
  container.innerHTML = "";
  if (!occupation) {
    container.hidden = true;
    return;
  }
  container.hidden = false;

  const heading = htmlEl("div", "profile-heading");
  heading.append(htmlEl("p", "eyebrow", occupation.onet_soc === state.current ? "CURRENT OCCUPATION" : "OCCUPATION INFORMATION"));
  heading.append(htmlEl("h3", "", occupation.title));
  heading.append(htmlEl("p", "profile-code", `O*NET ${occupation.onet_soc}`));
  const badges = htmlEl("div", "profile-badges");
  profileBadges(occupation).forEach(([label, type]) => badges.append(htmlEl("span", `badge ${type}`, label)));
  if (!badges.children.length) badges.append(htmlEl("span", "badge", "Market and skill data"));
  heading.append(badges);

  const body = htmlEl("div", "profile-body");
  const metrics = htmlEl("dl", "profile-metrics");
  [
    ["2025 median wage", fmtMoney(occupation.median_annual_wage_2025)],
    ["2025–35 employment change", fmtBlsPercent(occupation.employment_change_percent_2025_35)],
    ["Annual openings", fmtOpenings(occupation.annual_openings_2025_35_thousands)],
    ["Typical entry education", occupation.typical_education || "Data not provided"],
    ["Related work experience", fmtExperience(occupation.related_work_experience)],
    ["On-the-job training", fmtTraining(occupation.on_the_job_training)],
  ].forEach(([label, value]) => {
    const item = htmlEl("div", "profile-metric");
    item.append(htmlEl("dt", "", label), htmlEl("dd", "", value));
    metrics.append(item);
  });
  body.append(metrics);
  const notes = htmlEl("div", "profile-notes");
  if (occupation.wage_data_status === "not_provided") notes.append(htmlEl("p", "", "BLS did not provide a national annual median wage. This occupation is omitted only from wage-dependent comparisons."));
  notes.append(htmlEl("p", "", "Education, experience, and training are the typical BLS entry path, not legal requirements. BLS records one level, not a field of study: some careers also need a specific degree or a state license, which this dashboard does not cover."));
  if (occupation.bls_scope_note) notes.append(htmlEl("p", "", occupation.bls_scope_note));
  if (occupation.data_availability_note) notes.append(htmlEl("p", "", occupation.data_availability_note));
  if (!notes.children.length) notes.append(htmlEl("p", "", "Market and skill information are available for this occupation."));
  body.append(notes);
  container.append(heading, body);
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
      renderOccupationProfile();
      return;
    }
    if (selected) {
      removeTarget(occupation.onet_soc);
    } else if (state.targets.length >= 5) {
      setMessage("Choose no more than five occupations to compare.");
      return;
    } else {
      state.targets.push(occupation.onet_soc);
      state.selectedTarget = occupation.onet_soc;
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
  if (!state.targets.includes(state.selectedTarget)) state.selectedTarget = state.targets[0] || null;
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
  if (!state.targets.includes(state.selectedTarget)) state.selectedTarget = state.targets[0] || null;
}

function suggestionReason(occupation, direct) {
  if (occupation.onet_soc.slice(0, 5) === state.current.slice(0, 5)) return "Related occupation family";
  if (direct.skillsToRaise <= 2) return "Very similar skill profile";
  if (isNumber(state.currentSalary) && isNumber(occupation.median_annual_wage_2025) && occupation.median_annual_wage_2025 > state.currentSalary * 1.1) return "Higher typical pay";
  if (isNumber(occupation.employment_change_percent_2025_35) && occupation.employment_change_percent_2025_35 >= 7) return "Strong projected growth";
  return "Uses related skills";
}

function suggestedOccupations() {
  if (!analysisAvailable()) return [];
  const currentSalary = state.currentSalary;
  const candidates = routeEligible.filter((occupation) =>
    occupation.onet_soc !== state.current
    && !state.targets.includes(occupation.onet_soc)
  );
  const growthValues = candidates.map((d) => d.employment_change_percent_2025_35).filter(isNumber);
  const openingValues = candidates.map((d) => d.annual_openings_2025_35_thousands).filter(isNumber);
  const maxGrowth = Math.max(1, ...growthValues);
  const maxOpenings = Math.max(1, ...openingValues);
  return candidates.map((occupation) => {
    const direct = stepGap(state.current, occupation.onet_soc);
    const skillScore = clamp(1 - direct.bottleneck, 0, 1);
    const familyScore = occupation.onet_soc.slice(0, 5) === state.current.slice(0, 5) ? 1 : 0;
    const majorGroupScore = occupation.onet_soc.slice(0, 2) === state.current.slice(0, 2) ? 1 : 0;
    const wageScore = isNumber(currentSalary) && currentSalary > 0 && isNumber(occupation.median_annual_wage_2025)
      ? clamp(occupation.median_annual_wage_2025 / currentSalary - 0.7, 0, 1)
      : 0.35;
    const growthScore = isNumber(occupation.employment_change_percent_2025_35) ? clamp(occupation.employment_change_percent_2025_35 / maxGrowth, 0, 1) : 0;
    const openingsScore = isNumber(occupation.annual_openings_2025_35_thousands) ? clamp(occupation.annual_openings_2025_35_thousands / maxOpenings, 0, 1) : 0;
    return { occupation, direct, score: 0.45 * skillScore + 0.30 * familyScore + 0.05 * majorGroupScore + 0.10 * wageScore + 0.06 * growthScore + 0.04 * openingsScore };
  }).sort((a, b) => b.score - a.score).slice(0, 4);
}

function renderSuggestions() {
  const container = $("#suggested-targets");
  container.innerHTML = "";
  if (!analysisAvailable()) {
    container.append(htmlEl("p", "field-note", state.current ? "Suggestions require a complete skill profile." : "Choose your current occupation to see suggestions."));
    return;
  }
  suggestedOccupations().forEach(({ occupation, direct }) => {
    const button = htmlEl("button", "suggestion-card");
    button.type = "button";
    const text = htmlEl("span");
    text.append(htmlEl("strong", "", occupation.title), htmlEl("small", "", `${suggestionReason(occupation, direct)} · ${fmtSkillCount(direct.skillsToRaise)}`));
    button.append(text, htmlEl("span", "result-action", "Add"));
    button.addEventListener("click", () => {
      if (state.targets.length >= 5) {
        setMessage("Choose no more than five occupations to compare.");
        return;
      }
      setMessage();
      state.targets.push(occupation.onet_soc);
      state.selectedTarget = occupation.onet_soc;
      state.selectedRoute = null;
      renderAll();
    });
    container.append(button);
  });
}

function analysisAvailable() {
  return Boolean(OCC.get(state.current)?.route_calculation_available);
}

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

function statusOrder(route) {
  return route.floorStatus === "meets" ? 0 : route.floorStatus === "unknown" ? 1 : 2;
}

function routeSort(a, b) {
  return statusOrder(a) - statusOrder(b) || a.hardestShare - b.hardestShare || a.totalLoad - b.totalLoad;
}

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

function bestRoute(targetId) {
  return [...allRoutes(targetId)].sort(routeSort)[0];
}

function detourShare(route) {
  return route.directLoad > 0 ? route.totalLoad / route.directLoad - 1 : 0;
}

function bridgeAcceptable(bridge) {
  // Total learning never shrinks with a detour; we only drop stepping-stones that add too much of it.
  return Boolean(bridge) && bridge.directLoad > 0 && detourShare(bridge) <= BRIDGE_MAX_DETOUR + 1e-9;
}

function splitVerdict(route) {
  const [first, second] = route.stepShares;
  if (first >= STEP_MOST_SHARE) return { key: "first", text: "Getting the stepping-stone job is itself most of the climb" };
  if (second >= STEP_MOST_SHARE) return { key: "second", text: "Most of the climb is still left after the stepping-stone job" };
  return { key: "split", text: "Splits the climb into two smaller steps" };
}

// ---------------------------------------------------------------------------
// Views. Reading order: ① compare careers → ② routes for the selected career
// → ③ skills for the selected route. One accent colour; names identify careers.
// ---------------------------------------------------------------------------

const ACCENT = "#2a6f97";
const WARN = "#b85f24";
let showMinorSkills = false;

function routeName(route) {
  return route.bridgeId ? "Take a stepping-stone job first" : "Go directly";
}

function createChartSvg(container, label, height = 320, minWidth = 390) {
  const width = Math.max(minWidth, container.clientWidth || 470);
  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": label });
  svg.append(svgEl("title", {}, label));
  container.innerHTML = "";
  container.append(svg);
  return { svg, width, height };
}

function selectTarget(id) {
  state.selectedTarget = id;
  stoneView.showRejected = false;
  state.selectedRoute = null;
  renderAnalysis();
  renderExplorer();
}

// Best stepping-stone among the acceptable ones (bridges are already sorted: salary floor, then smaller
// bigger-step, then less total learning).
function usefulBridge(targetId) {
  const routes = allRoutes(targetId);
  if (!routes[0].skillsNeeded) return null; // nothing to learn: no reason for a detour
  return routes.slice(1).find(bridgeAcceptable) || null;
}

function belowFloor(occupation) {
  return isNumber(state.minSalary) && isNumber(occupation.median_annual_wage_2025) && occupation.median_annual_wage_2025 < state.minSalary;
}

// ---------- ① Compare careers ----------
// A visual table: one row per career, every column drawn on a scale shared across rows, with the
// number written underneath. No composite score: the user sorts by whichever column matters to them.

// O*NET's six skill categories, read from the skill's content-model ID.
const SKILL_KINDS = [
  { prefix: "2.A", short: "Basic", name: "Basic skills (reading, writing, math, learning)" },
  { prefix: "2.B.1", short: "Social", name: "Social skills" },
  { prefix: "2.B.2", short: "Problem", name: "Complex problem solving" },
  { prefix: "2.B.3", short: "Tech", name: "Technical skills" },
  { prefix: "2.B.4", short: "Systems", name: "Systems skills (judgment, analysis)" },
  { prefix: "2.B.5", short: "Manage", name: "Resource management (money, people, time)" },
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

function comparisonRows() {
  const sort = SORTS[state.sortKey] || SORTS.skills;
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
      return (sort.ascending ? va - vb : vb - va) || a.direct.skillsNeeded - b.direct.skillsNeeded;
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
    you.title = `Your salary: ${fmtMoney(state.currentSalary)}`;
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
    avg.title = `Average across all occupations: ${fmtBlsPercent(averageGrowth)}`;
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
  pips.title = "Steps: high school · postsecondary award · associate's · bachelor's · master's · doctoral";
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

// States the trade-off in plain facts: the easiest move and the best-paid one, with what each costs.
function comparisonHeadline(rows) {
  if (rows.length === 1) {
    const row = rows[0];
    return `${row.occ.title}: ${skillPhrase(row.direct.skillsNeeded)}${isNumber(row.wageChange) ? `, ${fmtWageChange(row.wageChange)} pay vs. your salary` : ""}.`;
  }
  const fewest = [...rows].sort((a, b) => a.direct.skillsNeeded - b.direct.skillsNeeded || (b.wageChange ?? -9) - (a.wageChange ?? -9))[0];
  const paid = rows.filter((d) => isNumber(d.wageChange)).sort((a, b) => b.wageChange - a.wageChange)[0];
  const easy = `Easiest move: ${fewest.occ.title} (${skillPhrase(fewest.direct.skillsNeeded)}${isNumber(fewest.wageChange) ? `, ${fmtWageChange(fewest.wageChange)} pay` : ""})`;
  if (!paid || paid.id === fewest.id) return `${easy}${paid ? ", and it also pays the most" : ""}.`;
  const exp = paid.occ.related_work_experience && paid.occ.related_work_experience !== "None" ? `, ${fmtExperience(paid.occ.related_work_experience).toLowerCase()}` : "";
  return `${easy}. Best paid: ${paid.occ.title} (${fmtWageChange(paid.wageChange)}, ${skillPhrase(paid.direct.skillsNeeded)}${exp}).`;
}

function headerCell(key, label, hint, extra = null) {
  const th = htmlEl("th");
  th.scope = "col";
  const body = key ? htmlEl("button", `sort-header ${state.sortKey === key ? "active" : ""}`) : htmlEl("div");
  const active = state.sortKey === key;
  body.append(htmlEl("span", "col-label", key ? `${label} ${active ? (SORTS[key].ascending ? "↑" : "↓") : "↕"}` : label), htmlEl("span", "col-hint", hint));
  if (extra) body.append(extra);
  if (key) {
    body.type = "button";
    body.title = SORTS[key].ascending ? "Sort: fewest first" : "Sort: highest first";
    th.setAttribute("aria-sort", active ? (SORTS[key].ascending ? "ascending" : "descending") : "none");
    body.addEventListener("click", () => { state.sortKey = key; renderComparison(); });
  }
  th.append(body);
  return th;
}

function renderComparison() {
  const container = $("#comparison-table");
  container.innerHTML = "";
  const rows = comparisonRows();
  $("#comparison-title").textContent = comparisonHeadline(rows);
  const maxSkills = Math.max(1, ...rows.map((d) => d.direct.skillsNeeded));
  const maxPay = Math.max(1, ...rows.map((d) => d.occ.median_annual_wage_2025).filter(isNumber), state.currentSalary || 0) * 1.08;
  const growthSpan = Math.max(10, ...rows.map((d) => Math.abs(d.occ.employment_change_percent_2025_35)).filter(isNumber), Math.abs(averageGrowth || 0)) * 1.1;
  const maxOpenings = Math.max(0.001, ...rows.map((d) => d.occ.annual_openings_2025_35_thousands).filter(isNumber));

  const table = htmlEl("table", "comparison");
  table.append(htmlEl("caption", "visually-hidden", "Selected careers compared"));
  const thead = document.createElement("thead");
  const head = document.createElement("tr");
  head.append(
    headerCell(null, "Career", "Click a row to see how to get there"),
    headerCell("skills", "New skills to learn", "Raised by at least one level"),
    headerCell("pay", "Typical pay", "● median salary · | your salary"),
    headerCell("growth", "Job growth to 2035", isNumber(averageGrowth) ? `| = all-jobs average (${fmtBlsPercent(averageGrowth)})` : "Expected change in jobs"),
    headerCell("openings", "Job openings", "Expected each year, nationwide"),
    headerCell(null, "Usually needed to start", "Education level (BLS), experience, training"),
  );
  thead.append(head);
  const tbody = document.createElement("tbody");
  rows.forEach((row) => {
    const tr = htmlEl("tr", row.id === state.selectedTarget ? "selected" : "");
    tr.addEventListener("click", () => selectTarget(row.id));
    const nameCell = htmlEl("th", "career-cell");
    nameCell.scope = "row";
    const nameButton = htmlEl("button", "career-button");
    nameButton.type = "button";
    nameButton.setAttribute("aria-pressed", row.id === state.selectedTarget ? "true" : "false");
    nameButton.append(htmlEl("span", "career-name", row.occ.title));
    nameButton.addEventListener("click", (event) => { event.stopPropagation(); selectTarget(row.id); });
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
    cells.forEach((content) => { const td = htmlEl("td"); td.append(content); tr.append(td); });
    tbody.append(tr);
  });
  table.append(thead, tbody);
  container.append(table);
  renderLearnChart(rows);
  renderSensitivity();
}

// ---------- What would you have to learn? One row per career (same order as the table above),
// one column per O*NET skill category; each cell counts the skills in that category that must rise 1+ level.

function renderLearnChart(rows) {
  const container = $("#learn-chart");
  container.innerHTML = "";
  const table = htmlEl("table", "learn-grid");
  table.append(htmlEl("caption", "visually-hidden", "Skills to raise by O*NET category, per career"));
  const thead = document.createElement("thead");
  const head = document.createElement("tr");
  head.append(htmlEl("th", "learn-career", ""));
  SKILL_KINDS.forEach((kind) => {
    const th = htmlEl("th", "learn-kind", kind.short);
    th.title = kind.name;
    th.scope = "col";
    head.append(th);
  });
  head.append(htmlEl("th", "learn-jump", "Biggest single jump"));
  thead.append(head);
  const tbody = document.createElement("tbody");
  rows.forEach((row) => {
    const tr = htmlEl("tr", row.id === state.selectedTarget ? "selected" : "");
    tr.addEventListener("click", () => selectTarget(row.id));
    const name = htmlEl("th", "learn-career", row.occ.title);
    name.scope = "row";
    tr.append(name);
    const counts = SKILL_KINDS.map(() => []);
    neededSkills(row.direct).forEach((d) => { const k = skillKind(d.skill_id); if (k >= 0) counts[k].push(d.skill_name); });
    counts.forEach((names, k) => {
      const n = names.length;
      const td = htmlEl("td", `learn-cell level-${Math.min(n, 4)}`, n ? String(n) : "");
      td.title = n ? `${SKILL_KINDS[k].name}: ${names.join(", ")}` : `${SKILL_KINDS[k].name}: nothing to raise`;
      tr.append(td);
    });
    const jump = row.direct.skillsNeeded ? biggestJump(row.direct.steps[0]) : null;
    tr.append(htmlEl("td", "learn-jump", jump ? `${jump.name} +${jump.levels.toFixed(1)} levels` : "None"));
    tbody.append(tr);
  });
  table.append(thead, tbody);
  container.append(table);
}

// ---------- Rank sensitivity: how much the order depends on what you care about ----------
// The only ranking on the page. Weights are stated in the interface, not hidden.
const OPPORTUNITY_WEIGHTS = { wage: 0.45, growth: 0.30, openings: 0.25 };
const SENSITIVITY_STEPS = Array.from({ length: 21 }, (_, i) => i / 20);

function rankableTargets() {
  return state.targets.filter((id) => {
    const occ = OCC.get(id);
    return isNumber(occ.median_annual_wage_2025) && isNumber(occ.employment_change_percent_2025_35) && isNumber(occ.annual_openings_2025_35_thousands);
  });
}

// weight = 1: rank only by fewest new skills; weight = 0: only by pay, growth and openings.
function rankingsAt(weight, ids) {
  const minMax = (values) => [Math.min(...values), Math.max(...values)];
  const scale = (v, [lo, hi]) => (hi === lo ? 0.5 : (v - lo) / (hi - lo));
  const get = {
    wage: (id) => OCC.get(id).median_annual_wage_2025,
    growth: (id) => OCC.get(id).employment_change_percent_2025_35,
    openings: (id) => OCC.get(id).annual_openings_2025_35_thousands,
    skills: (id) => allRoutes(id)[0].skillsNeeded,
  };
  const ranges = Object.fromEntries(Object.keys(get).map((k) => [k, minMax(ids.map(get[k]))]));
  return ids
    .map((id) => {
      const opportunity = Object.entries(OPPORTUNITY_WEIGHTS).reduce((sum, [k, w]) => sum + w * scale(get[k](id), ranges[k]), 0);
      const skillFit = 1 - scale(get.skills(id), ranges.skills);
      return { id, score: weight * skillFit + (1 - weight) * opportunity };
    })
    .sort((a, b) => b.score - a.score || get.skills(a.id) - get.skills(b.id) || a.id.localeCompare(b.id))
    .map((d, index) => ({ ...d, rank: index + 1 }));
}

function renderSensitivity() {
  const block = $("#sensitivity-block");
  const container = $("#sensitivity-chart");
  const ids = rankableTargets();
  block.hidden = ids.length < 2;
  if (block.hidden) { container.innerHTML = ""; return; }
  const histories = SENSITIVITY_STEPS.map((w) => new Map(rankingsAt(w, ids).map((d) => [d.id, d.rank])));
  const rowGap = 34;
  const top = 14;
  const height = top + (ids.length - 1) * rowGap + 46;
  const { svg, width } = createChartSvg(container, "Rank of each career as the weight moves from pay and job demand to fewer new skills", height, 640);
  const left = 230;
  const right = 230;
  const x = (w) => linear(w, 0, 1, left, width - right);
  const y = (rank) => top + (rank - 1) * rowGap;
  for (let rank = 1; rank <= ids.length; rank += 1) {
    svg.append(svgEl("line", { x1: x(0), x2: x(1), y1: y(rank), y2: y(rank), class: "grid-line" }));
  }
  [[0, "Only pay & job demand", "start"], [0.5, "Equal weight", "middle"], [1, "Only fewer new skills", "end"]].forEach(([w, label, anchor]) => {
    svg.append(svgEl("line", { x1: x(w), x2: x(w), y1: top - 6, y2: y(ids.length) + 6, class: "grid-line" }));
    svg.append(svgEl("text", { x: x(w), y: height - 10, "text-anchor": anchor, class: "tick-label" }, label));
  });
  const fit = (text) => (text.length > 34 ? `${text.slice(0, 33)}…` : text);
  // Unselected lines first so the selected career is drawn on top.
  [...ids].sort((a, b) => (a === state.selectedTarget) - (b === state.selectedTarget)).forEach((id) => {
    const selected = id === state.selectedTarget;
    const points = SENSITIVITY_STEPS.map((w, i) => `${x(w)},${y(histories[i].get(id))}`).join(" ");
    const g = svgEl("g", { class: `sens-line ${selected ? "selected" : ""}`, tabindex: 0, role: "button" });
    g.append(svgEl("polyline", { points, fill: "none", class: "sens-hit" }));
    g.append(svgEl("polyline", { points, fill: "none", stroke: selected ? ACCENT : "#a9b6be", "stroke-width": selected ? 3.5 : 2 }));
    const name = fit(shortTitle(OCC.get(id).title));
    const first = histories[0].get(id);
    const last = histories.at(-1).get(id);
    g.append(svgEl("text", { x: x(0) - 10, y: y(first) + 4, "text-anchor": "end", class: `sens-label ${selected ? "selected" : ""}` }, `${name}  #${first}`));
    g.append(svgEl("text", { x: x(1) + 10, y: y(last) + 4, class: `sens-label ${selected ? "selected" : ""}` }, `#${last}  ${name}`));
    g.append(svgEl("title", {}, `${OCC.get(id).title}\n#${first} if you care only about pay and job demand, #${histories[10].get(id)} with equal weight, #${last} if you care only about fewer new skills.`));
    g.addEventListener("click", () => selectTarget(id));
    g.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectTarget(id); } });
    svg.append(g);
  });
  const changes = histories.slice(1).filter((h, i) => ids.some((id) => h.get(id) !== histories[i].get(id))).length;
  const missing = state.targets.length - ids.length;
  $("#sensitivity-note").textContent = `${changes ? `The order changes ${changes} time${changes === 1 ? "" : "s"} as the weight moves, so your priority matters here.` : "The order is the same whatever the weight, so your priority does not change the answer here."}${missing ? ` ${missing} career${missing === 1 ? " is" : "s are"} left out because BLS does not publish its pay, growth or openings.` : ""}`;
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
  $("#route-title").textContent = `How could you get to ${target.title}?`;
  const routes = routeChoices();
  if (!routes.some((d) => d.key === state.selectedRoute)) state.selectedRoute = routes[0].key;
  const route = routes.find((d) => d.key === state.selectedRoute);

  // One sentence about the route currently selected. It describes; it does not pick for the user.
  const summary = $("#route-summary");
  summary.innerHTML = "";
  const candidates = allRoutes(state.selectedTarget).slice(1);
  const acceptable = candidates.filter(bridgeAcceptable);
  if (!route.skillsNeeded) {
    summary.append(document.createTextNode("Your current skills already cover this move: no skill needs to rise by a full level."));
  } else if (!route.bridgeId) {
    summary.append(htmlEl("strong", "", "Go directly: "), document.createTextNode(`all ${route.skillsNeeded} new skill${route.skillsNeeded === 1 ? "" : "s"} in one move.`));
    if (acceptable.length) summary.append(document.createTextNode(` ${acceptable.length} stepping-stone job${acceptable.length === 1 ? "" : "s"} could spread the learning over two steps; compare them below and click one to draw its route.`));
  } else {
    const stone = OCC.get(route.bridgeId);
    const verdict = splitVerdict(route);
    const extra = detourShare(route);
    summary.append(htmlEl("strong", `verdict ${verdict.key}`, `${verdict.text}. `));
    summary.append(document.createTextNode(`Via ${stone.title}: ${fmtShare(route.stepShares[0])} of the learning before it, ${fmtShare(route.stepShares[1])} after${extra >= 0.005 ? `, plus ${fmtShare(extra)} extra for skills only it needs` : ""}. It ${payVersusNow(stone)}${belowFloor(stone) ? ", below your minimum" : ""}.`));
  }

  const note = $("#route-note");
  note.textContent = !route.skillsNeeded ? ""
    : !candidates.length ? "No stepping-stone job: O*NET does not list any job as related to both your current job and this one."
    : !acceptable.length ? `No stepping-stone job makes this easier: each of the ${candidates.length} jobs O*NET relates to both ends would add at least ${fmtShare(Math.min(...candidates.map(detourShare)))} extra learning. They are listed below as long detours.`
    : "";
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

// Stepping-stone plot. One row per skill the move requires; marks show the
// level now (○), at the stepping-stone job (◆) and at the target (●). For a
// bridge route, each row says in words whether the stepping-stone job moves
// you toward the target on that skill.
const STONE_STATUS = {
  most: { label: "most of the way", tone: "good" },
  part: { label: "part of the way", tone: "good" },
  none: { label: "little or no help", tone: "bad" },
  extra: { label: "extra, only for the stepping-stone", tone: "bad" },
};

function stoneStatus(now, stone, target) {
  // Levels on the 0–7 scale. Judged by the SHARE of the climb covered, not by a threshold,
  // so it agrees with the step shares shown in the route view.
  if (target - now < 1 - 1e-9) return "extra";
  const covered = (Math.min(Math.max(stone, now), target) - now) / (target - now);
  if (covered >= 2 / 3) return "most";
  if (covered >= 1 / 3) return "part";
  return "none";
}

function renderSkillLadder() {
  const route = selectedRoute();
  const container = $("#skill-ladder");
  const occs = route.ids.map((id) => OCC.get(id));
  const hasStone = Boolean(route.bridgeId);
  $("#ladder-title").textContent = hasStone
    ? `Does ${shortTitle(occs[1].title)} move you toward ${shortTitle(occs.at(-1).title)}?`
    : `Which skills would you need to raise for ${shortTitle(occs.at(-1).title)}?`;
  const rows = DATA.skills.map((skill) => {
    const levels = occs.map((occ) => occ.skills[skill.skill_id] * 7);
    const now = levels[0];
    const target = levels.at(-1);
    const stone = hasStone ? levels[1] : null;
    const needed = target - now;
    const lowPrecision = route.steps.some((s) => s.gaps.find((d) => d.skill_id === skill.skill_id).lowPrecision);
    const targetNotRelevant = route.steps.at(-1).gaps.find((d) => d.skill_id === skill.skill_id).toStatus === "not_relevant";
    const status = hasStone ? stoneStatus(now, stone, target) : null;
    const major = needed >= 1 - 1e-9 || (hasStone && stone - now >= 1 - 1e-9);
    return { skill, levels, now, target, stone, needed, lowPrecision, targetNotRelevant, status, major };
  }).filter((d) => !d.targetNotRelevant && (d.needed > 0.05 || (hasStone && d.stone - d.now >= 1 - 1e-9)));
  const order = { most: 0, part: 1, none: 2, extra: 3 };
  rows.sort((a, b) => b.major - a.major || (hasStone ? order[a.status] - order[b.status] : 0) || b.needed - a.needed);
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
  const rowH = 32;
  const headH = 24;
  const items = [];
  SKILL_KINDS.forEach((kind, k) => {
    const group = major.filter((d) => skillKind(d.skill.skill_id) === k);
    if (!group.length) return;
    items.push({ head: `${kind.name} · ${group.length}` });
    group.forEach((row) => items.push({ row }));
  });
  if (showMinorSkills && minor.length) {
    items.push({ head: "Smaller increases (under one level, not counted)" });
    minor.slice(0, 10).forEach((row) => items.push({ row }));
  }
  const margin = { top: 40, right: hasStone ? 190 : 64, bottom: 36, left: 236 };
  const height = margin.top + margin.bottom + items.reduce((sum, it) => sum + (it.head ? headH : rowH), 0);
  const { svg, width } = createChartSvg(container, hasStone ? "Skill levels now, at the stepping-stone job, and at the target" : "Skill levels now and at the target", height, 460);
  const plotW = width - margin.left - margin.right;
  const x = (level) => linear(level, 0, 7, margin.left, margin.left + plotW);
  [[0, "0 · none"], [1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"], [6, "6"], [7, "7 · expert"]].forEach(([level, label]) => {
    svg.append(svgEl("line", { x1: x(level), x2: x(level), y1: margin.top - 6, y2: height - margin.bottom + 2, class: "grid-line" }));
    svg.append(svgEl("text", { x: x(level), y: height - margin.bottom + 16, "text-anchor": level === 7 ? "end" : level === 0 ? "start" : "middle", class: "tick-label" }, label));
  });
  svg.append(svgEl("text", { x: margin.left + plotW / 2, y: height - 4, "text-anchor": "middle", class: "axis-label" }, "Skill level used on the job (O*NET 0–7 scale; what the levels mean is shown below)"));
  // Legend
  let lx = margin.left;
  [["now", "Your current job"], ...(hasStone ? [["stone", "Stepping-stone job"]] : []), ["target", "Target"]].forEach(([kind, label]) => {
    drawLadderMark(svg, kind, lx + 6, 16);
    svg.append(svgEl("text", { x: lx + 16, y: 20, class: "tick-label" }, label));
    lx += label.length * 6.2 + 34;
  });
  if (hasStone) svg.append(svgEl("text", { x: width - margin.right + 12, y: margin.top - 12, class: "tick-label" }, "The stepping-stone gets you…"));

  let cursor = margin.top;
  items.forEach((item) => {
    if (item.head) {
      svg.append(svgEl("text", { x: 8, y: cursor + headH - 7, class: "ladder-group" }, item.head));
      cursor += headH;
      return;
    }
    const row = item.row;
    const cy = cursor + rowH / 2;
    cursor += rowH;
    const g = svgEl("g", { class: `ladder-row ${row.major ? "counted" : "minor"}`, tabindex: 0 });
    g.addEventListener("pointerenter", () => renderSkillExplain(row, occs));
    g.addEventListener("focus", () => renderSkillExplain(row, occs));
    const goal = nearestAnchor(row.skill, row.target);
    const start = nearestAnchor(row.skill, row.now);
    const examples = start && goal && start.level !== goal.level ? `\nAround level ${start.level}: ${start.text}\nAround level ${goal.level}: ${goal.text}` : goal ? `\nAround level ${goal.level}: ${goal.text}` : "";
    const stoneText = hasStone ? ` → ${row.stone.toFixed(1)} at the stepping-stone` : "";
    g.append(svgEl("title", {}, `${row.skill.skill_name}: ${row.now.toFixed(1)} now${stoneText} → ${row.target.toFixed(1)} at the target${row.lowPrecision ? "\n† less reliable O*NET estimate" : ""}${examples}`));
    g.append(svgEl("rect", { x: 0, y: cy - rowH / 2, width, height: rowH, class: "ladder-hit" }));
    g.append(svgEl("text", { x: margin.left - 12, y: cy + 4, "text-anchor": "end", class: `ladder-label ${row.major ? "counted" : ""}` }, `${row.skill.skill_name}${row.lowPrecision ? " †" : ""}`));
    const x0 = x(row.now);
    const x1 = x(row.target);
    // The required climb: now → target.
    g.append(svgEl("line", { x1: Math.min(x0, x1), x2: Math.max(x0, x1), y1: cy, y2: cy, stroke: row.major ? ACCENT : "#a9b6be", "stroke-width": 3, "stroke-opacity": row.major ? 0.4 : 0.8 }));
    if (hasStone) {
      // How far the stepping-stone carries you along that climb.
      const xs = x(row.stone);
      const tone = STONE_STATUS[row.status].tone;
      if (row.status === "most" || row.status === "part") {
        g.append(svgEl("line", { x1: x0, x2: Math.min(xs, x1), y1: cy, y2: cy, stroke: ACCENT, "stroke-width": 3 }));
      }
      if (row.status === "extra") g.append(svgEl("line", { x1: Math.min(x0, xs), x2: Math.max(x0, xs), y1: cy, y2: cy, stroke: WARN, "stroke-width": 1.5, "stroke-dasharray": "3 3" }));
      drawLadderMark(g, row.major ? "target" : "target-minor", x1, cy);
      drawLadderMark(g, "now", x0, cy);
      drawLadderMark(g, tone === "good" ? "stone" : "stone-bad", xs, cy);
      g.append(svgEl("text", { x: width - margin.right + 12, y: cy + 4, class: `stone-status ${tone}` }, STONE_STATUS[row.status].label));
    } else {
      drawLadderMark(g, "now", x0, cy);
      drawLadderMark(g, row.major ? "target" : "target-minor", x1, cy);
      g.append(svgEl("text", { x: width - margin.right + 10, y: cy + 4, class: `ladder-gap ${row.major ? "counted" : ""}` }, `+${row.needed.toFixed(1)}`));
    }
    svg.append(g);
  });

  // By default, explain the biggest jump.
  renderSkillExplain([...major].sort((a, b) => b.needed - a.needed)[0] || shown[0], occs);
  const detail = $("#ladder-detail");
  const dagger = shown.some((d) => d.lowPrecision);
  $("#ladder-dagger").hidden = !dagger;
  if (hasStone) {
    const needed = major.filter((d) => d.status !== "extra");
    const tally = (status) => needed.filter((d) => d.status === status).length;
    const extras = major.filter((d) => d.status === "extra").length;
    const verdict = `${splitVerdict(route).text}.`;
    detail.textContent = `${verdict} Of the ${needed.length} skill${needed.length === 1 ? "" : "s"} the target needs at least one level higher, ${shortTitle(occs[1].title)} takes you most of the way (2/3 or more) on ${tally("most")}, part of the way on ${tally("part")}, and gives little or no help on ${tally("none")}.${extras ? ` It also asks for ${extras} skill${extras === 1 ? "" : "s"} the target does not need.` : ""} Hover a skill to see what its levels mean in practice.`;
  } else if (major[0]) {
    const top = major[0];
    detail.textContent = `Biggest jump: ${top.skill.skill_name}, up ${top.needed.toFixed(1)} levels. Hover a skill to see what its levels mean in practice.`;
  } else {
    detail.textContent = "";
  }
}

function drawLadderMark(parent, kind, cx, cy) {
  if (kind === "now") parent.append(svgEl("circle", { cx, cy, r: 5.5, fill: "#ffffff", stroke: "#172733", "stroke-width": 2 }));
  else if (kind === "stone" || kind === "stone-bad") {
    parent.append(svgEl("rect", { x: cx - 5, y: cy - 5, width: 10, height: 10, transform: `rotate(45 ${cx} ${cy})`, fill: kind === "stone" ? ACCENT : "#ffffff", stroke: kind === "stone" ? "#ffffff" : WARN, "stroke-width": kind === "stone" ? 1.5 : 2 }));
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
  box.append(htmlEl("p", "explain-foot", "These are O*NET's own example tasks for each level of this skill. They show how demanding a level is, not tasks of these particular jobs."));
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
  if (explorer.trail[0] !== state.current) { explorer.trail = [state.current]; explorer.focus = null; }
  $("#explore-count").textContent = `${similarCareers(state.current).length} careers similar to yours`;
  if (!details.open) return;

  const center = explorer.trail[explorer.trail.length - 1];
  const ids = similarCareers(center);

  // Breadcrumb trail.
  const trail = $("#explore-trail");
  trail.innerHTML = "";
  trail.append(htmlEl("span", "explore-trail-label", "Careers similar to"));
  explorer.trail.forEach((id, index) => {
    if (index) trail.append(htmlEl("span", "explore-trail-sep", "›"));
    const last = index === explorer.trail.length - 1;
    const crumb = htmlEl(last ? "strong" : "button", last ? "explore-crumb current" : "explore-crumb", index === 0 ? `${OCC.get(id).title} (your job)` : OCC.get(id).title);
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
    state.selectedTarget = id;
    state.selectedRoute = null;
  }
  renderAll();
}

// ---------- ② Routes: two route lines (go directly vs. one stepping-stone) + a table of every stepping-stone ----------

// key: table sort; showRejected: also list stepping-stones that are long detours (> 25% extra learning).
const stoneView = { key: "even", showRejected: false };

const STONE_SORTS = {
  even: { value: (r) => r.hardestShare, ascending: true },
  extra: { value: (r) => detourShare(r), ascending: true },
  pay: { value: (r) => OCC.get(r.bridgeId).median_annual_wage_2025 },
};

function sortedStones(list) {
  const sort = STONE_SORTS[stoneView.key];
  return [...list].sort((a, b) => {
    const va = sort.value(a);
    const vb = sort.value(b);
    if (!isNumber(va) || !isNumber(vb)) return isNumber(va) ? -1 : isNumber(vb) ? 1 : 0;
    return (sort.ascending ? va - vb : vb - va) || a.totalLoad - b.totalLoad;
  });
}

// The stepping-stone drawn next to "go directly": the one the user clicked, else the first row of the table.
function drawnBridge() {
  const routes = allRoutes(state.selectedTarget);
  const picked = routes.slice(1).find((d) => d.key === state.selectedRoute);
  if (picked) return picked;
  const acceptable = routes.slice(1).filter(bridgeAcceptable);
  return routes[0].skillsNeeded && acceptable.length ? sortedStones(acceptable)[0] : null;
}

function chooseRoute(key) {
  state.selectedRoute = key;
  renderRoutes();
  renderStoneChart();
  renderSkillLadder();
}

function renderStoneChart() {
  const container = $("#stone-chart");
  const direct = allRoutes(state.selectedTarget)[0];
  const bridge = drawnBridge();
  container.hidden = !direct.skillsNeeded || !bridge;
  if (container.hidden) container.innerHTML = "";
  else drawRouteLines(container, [direct, bridge]);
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
    g.append(svgEl("title", {}, isDirect ? `Go directly: ${route.skillsNeeded} new skills in one move. Click to see them.` : `Via ${OCC.get(route.bridgeId).title}\n${splitVerdict(route).text}. Click to see the skills.`));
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
function stoneHeader(key, label, hint) {
  const th = htmlEl("th");
  th.scope = "col";
  const active = stoneView.key === key;
  const body = key ? htmlEl("button", `sort-header ${active ? "active" : ""}`) : htmlEl("div");
  body.append(htmlEl("span", "col-label", key ? `${label} ${active ? (STONE_SORTS[key].ascending ? "↑" : "↓") : "↕"}` : label), htmlEl("span", "col-hint", hint));
  if (key) {
    body.type = "button";
    th.setAttribute("aria-sort", active ? (STONE_SORTS[key].ascending ? "ascending" : "descending") : "none");
    body.addEventListener("click", () => { stoneView.key = key; renderStoneChart(); });
  }
  th.append(body);
  return th;
}

function renderStoneTable() {
  const wrap = $("#stone-table");
  wrap.innerHTML = "";
  const routes = allRoutes(state.selectedTarget);
  const candidates = routes.slice(1);
  wrap.hidden = !routes[0].skillsNeeded || !candidates.length;
  if (wrap.hidden) return;
  const acceptable = sortedStones(candidates.filter(bridgeAcceptable));
  const long = sortedStones(candidates.filter((d) => !bridgeAcceptable(d)));
  const showLong = stoneView.showRejected || !acceptable.length;
  const shown = [...acceptable, ...(showLong ? long : [])];
  const drawnKey = drawnBridge()?.key;
  const pays = shown.map((r) => OCC.get(r.bridgeId).median_annual_wage_2025).filter(isNumber);
  const maxPay = Math.max(1, ...pays, state.currentSalary || 0) * 1.08;
  const maxExtra = Math.max(BRIDGE_MAX_DETOUR, ...shown.map(detourShare));

  wrap.append(htmlEl("h3", "stone-table-title", acceptable.length
    ? `All stepping-stone jobs (${acceptable.length}${long.length ? `, plus ${long.length} long detour${long.length === 1 ? "" : "s"}` : ""})`
    : `Stepping-stone jobs O*NET lists (${long.length}, all long detours)`));
  const table = htmlEl("table", "comparison stone-table");
  const thead = document.createElement("thead");
  const head = document.createElement("tr");
  head.append(
    stoneHeader(null, "Stepping-stone job", "Click a row to draw its route above"),
    stoneHeader("even", "Where it sits on the way", "You ├──◆──┤ target · share learned before it"),
    stoneHeader("extra", "Extra learning", "Skills only the stepping-stone needs"),
    stoneHeader("pay", "Pay at the stepping-stone", "● median salary · | your salary"),
    stoneHeader(null, "Biggest single jump", "Largest skill increase in either step"),
    stoneHeader(null, "Usually needed to start", "Education level (BLS), experience"),
  );
  thead.append(head);
  const tbody = document.createElement("tbody");
  const addRow = (route) => {
    const occ = OCC.get(route.bridgeId);
    const tooLong = !bridgeAcceptable(route);
    const tr = htmlEl("tr", `${route.key === drawnKey ? "selected" : ""} ${tooLong ? "too-long" : ""}`);
    tr.addEventListener("click", () => chooseRoute(route.key));
    const name = htmlEl("th", "career-cell");
    name.scope = "row";
    const button = htmlEl("button", "career-button");
    button.type = "button";
    button.append(htmlEl("span", "career-name", occ.title));
    button.addEventListener("click", (event) => { event.stopPropagation(); chooseRoute(route.key); });
    name.append(button);
    // Position of the stepping-stone along the way: 0 = at your job, 100% = at the target.
    const [s1, s2] = route.stepShares;
    const posWrap = htmlEl("div", "bar-cell");
    const track = htmlEl("div", "way-track");
    track.append(htmlEl("span", "way-end start"), htmlEl("span", "way-end end"));
    const fill = htmlEl("span", "way-fill");
    fill.style.width = `${s1 * 100}%`;
    const mark = htmlEl("span", "way-stone");
    mark.style.left = `${s1 * 100}%`;
    track.append(fill, mark);
    posWrap.append(track);
    cellText(posWrap, `${fmtShare(s1)} before · ${fmtShare(s2)} after`, { split: "Two smaller steps", first: "The job itself is most of the climb", second: "Most of the climb comes after" }[splitVerdict(route).key]);
    const extra = detourShare(route);
    const extraWrap = htmlEl("div", "bar-cell");
    const extraTrack = htmlEl("div", "bar-track");
    const extraBar = htmlEl("div", "bar hatch");
    extraBar.style.width = pct(extra, maxExtra);
    extraTrack.append(extraBar);
    if (maxExtra > BRIDGE_MAX_DETOUR) {
      const limit = htmlEl("span", "limit-tick");
      limit.style.left = pct(BRIDGE_MAX_DETOUR, maxExtra);
      limit.title = "25%: beyond this a stepping-stone counts as a long detour";
      extraTrack.append(limit);
    }
    extraWrap.append(extraTrack);
    cellText(extraWrap, extra >= 0.005 ? `+${fmtShare(extra)}` : "None", tooLong ? "Long detour" : "");
    const wageChange = isNumber(occ.median_annual_wage_2025) && isNumber(state.currentSalary) && state.currentSalary > 0 ? (occ.median_annual_wage_2025 - state.currentSalary) / state.currentSalary : null;
    const jumps = route.steps.map(biggestJump);
    const worst = jumps[0] && (!jumps[1] || jumps[0].levels >= jumps[1].levels) ? 0 : 1;
    const jumpCell = cellText(htmlEl("div", "bar-cell"), jumps[worst] ? fmtJump(jumps[worst]) : "None", jumps[worst] ? (worst === 0 ? "in step 1 (to get the stepping-stone job)" : "in step 2 (to reach the target)") : "");
    const cells = [posWrap, extraWrap, payCell({ occ, wageChange }, maxPay), jumpCell, educationCell(occ)];
    tr.append(name);
    cells.forEach((content) => { const td = htmlEl("td"); td.append(content); tr.append(td); });
    tbody.append(tr);
  };
  acceptable.forEach(addRow);
  if (long.length && !acceptable.length) long.forEach(addRow);
  if (long.length && acceptable.length) {
    const tr = htmlEl("tr", "divider-row");
    const td = htmlEl("td");
    td.colSpan = 6;
    const toggle = htmlEl("button", "text-button inline", stoneView.showRejected
      ? `Hide the ${long.length} long detour${long.length === 1 ? "" : "s"}`
      : `Show ${long.length} more that ${long.length === 1 ? "is a long detour" : "are long detours"} (over 25% extra learning)`);
    toggle.type = "button";
    toggle.addEventListener("click", (event) => { event.stopPropagation(); stoneView.showRejected = !stoneView.showRejected; renderStoneChart(); });
    td.append(toggle);
    tr.append(td);
    tbody.append(tr);
    if (stoneView.showRejected) long.forEach(addRow);
  }
  table.append(thead, tbody);
  const scroller = htmlEl("div", "comparison-wrap");
  scroller.append(table);
  wrap.append(scroller);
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
  clearAnalysis("Start with your current occupation", "Nothing to compare yet", "Choose your current occupation above, or try the Cashier sample.");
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
  if (!state.targets.includes(state.selectedTarget)) state.selectedTarget = state.targets[0];
  $("#detail-grid").hidden = false;
  $("#detail-title").textContent = OCC.get(state.selectedTarget).title;
  renderComparison();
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

function renderAll() {
  routeCache.clear();
  renderTargetOptions();
  renderSuggestions();
  renderOccupationProfile();
  toggleAnalysisControls();
  renderExplorer();
  if (!state.current) renderStartState();
  else if (analysisAvailable()) renderAnalysis();
  else renderUnavailableAnalysis();
}

function bindControls() {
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
    syncInputs();
    bindControls();
    renderAll();
  } catch (error) {
    $("#comparison-title").textContent = "The dashboard data could not be loaded. Run it through a local web server and confirm that site/data.json is present.";
    console.error(error);
  }
}

start();
