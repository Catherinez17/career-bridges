# Career Bridges — technical method

## 1. Purpose and scope

Career Bridges helps a worker compare several target occupations and understand why a direct or one-bridge transition is recommended. It intentionally avoids collapsing the decision into one unexplained match score.

The full data foundation contains the 996 O*NET 31.0 occupations covered by the official BLS O*NET-SOC to National Employment Matrix crosswalk. The 20 O*NET occupations not covered by that crosswalk are outside the dashboard's stated coverage and are not shown.

## 2. Data model

### O*NET 31.0

- 10 Essential Skills and 25 Transferable Skills, for 35 dimensions total.
- Only the Level (`LV`) scale is used.
- Raw level values are divided by 7, producing a common 0–1 scale.
- O*NET provides complete 35-dimensional profiles for 910 of the 996 covered occupations. The remaining 86 occupations remain searchable as `Market data only`, but cannot be used as a route start, target, or bridge.
- `Not Relevant` is shown to users as a status rather than a numeric level. For directed-gap calculation it is treated as zero required level for that occupation.
- `Recommend Suppress` is O*NET's low-precision indicator. The estimate is retained for route calculation with a visible low-precision warning; it is never presented as an unqualified value.
- Job Zone remains in the data but is not used: it combines education, experience, and training into one level. The interface shows those three components separately.

### BLS 2025–2035

- National median annual wage for 2025, projected employment growth, annual openings, typical entry education, related work experience, and typical on-the-job training are used.
- Entry education, experience, and training are shown for every occupation on a route as the typical BLS entry path. They are not filters: BLS records one typical path, and it does not record field of study or licensing.
- BLS uses the literal category `None` for experience and training. pandas reads `None` as missing by default; the cleaning notebooks restore it.
- BLS occupation codes are National Employment Matrix codes.
- The official BLS O*NET-SOC to National Employment Matrix crosswalk is the only join path. No fuzzy title join is used.
- When several detailed O*NET occupations share one BLS estimate, the data retain the broader BLS group name, the number of O*NET occupations covered, and an explanatory note for the interface.

### Missing-data behavior

- All 996 covered occupations remain searchable even when an individual field is missing.
- A missing value is displayed as `Data not provided`; it is never converted to zero.
- A missing value excludes the occupation only from the sort, filter, or calculation that depends on that field. Other available information remains visible.
- Occupations without a complete 35-skill profile are labeled `Market data only`. Wage and employment information remains visible, while skill comparison and route calculation are unavailable.

## 3. Directed skill gap

For occupations `a` and `b`, and normalized skill level `s` for skill `j`:

```text
g_j(a, b) = max(0, s_b,j - s_a,j)
```

This is directional. A skill surplus in one dimension cannot cancel a deficit in another.

The interface reports a step mainly as a count:

```text
skills_to_raise(a, b) = #{ j : g_j(a, b) ≥ 1/7 }
```

that is, the number of skills whose required level rises by at least one level on O*NET's 0–7 scale. Matrix cells are shown in levels (`g × 7`). The bottleneck (largest single increase) is still shown, as the "largest" skill on each step.

For one transition step:

```text
step_bottleneck(a, b) = max_j g_j(a, b)
step_mean_gap(a, b)   = mean_j g_j(a, b)
```

For a route with one or two steps:

```text
hardest_step_skills = max(step skills_to_raise)
route_bottleneck    = max(step bottlenecks)
route_total_gap     = sum(step mean gaps)
```

These per-step quantities are kept for reference. The interface uses the route-independent skill count and the additive step load defined in §4.

## 4. Route generation

For each selected route-eligible target, the dashboard generates:

1. one direct route: current → target;
2. one-bridge routes current → bridge → target, where the bridge (stepping-stone job) is listed in O*NET 31.0 Related Occupations as related to **both** the current occupation and the target (links treated as undirected; all three relatedness tiers);
3. the direct route, plus the best stepping-stone route unless every candidate is a long detour (see below).

**Learning is conserved.** An earlier version counted "skills to raise" separately in each step with the one-level threshold. That made skills disappear: a skill rising 1.0 level overall could rise 0.4 then 0.6, and count in neither step (a user found Data Scientist → Software Developer showing 10 skills directly but 4 + 1 via Database Architects). The model now separates two quantities:

```text
skills_to_learn(a, b) = #{ j : level_b,j − level_a,j ≥ 1 }          # whole move; the same for every route
load(x, y)            = Σ_j max(0, level_y,j − level_x,j)   (levels) # one step; additive
```

Because `max(0, c − a) ≤ max(0, b − a) + max(0, c − b)`, a route through a stepping-stone never needs less total load than going directly.

**Which stepping-stones are shown.** Big steps are not a reason to hide a stepping-stone; only long detours are. A stepping-stone is shown when it is linked to both ends in O*NET Related Occupations and its total load is at most 25% above the direct load (`BRIDGE_MAX_DETOUR`). Among those, the one that splits the needed climb most evenly is shown.

**How the split is described.** Only the *needed* climb is divided: for each skill the target needs at least one level higher, step 1 covers the part of now → target that the stepping-stone job already reaches (`min(max(stone, now), target) − now`), step 2 the rest. The two shares add up to 100%. A step covering ≥ 70% is described as "most of the climb" (front-loaded or back-loaded); otherwise "two smaller steps". Each skill is attributed to the step covering most of its climb (per-step counts add up to the total) and labeled by the share covered at the stepping-stone: most of the way (≥ 2/3), part of the way (≥ 1/3), little or no help. Learning the target does not need is reported separately as extra learning. All labels use shares, not the one-level threshold, so they agree with each other.

**Why the plausibility rule.** Across all occupations, if any job may serve as a stepping-stone, one giving two smaller steps exists for 86.8% of moves needing 3+ skills (`analysis/insights.py`) — a property of the geometry, not evidence of a real path. Requiring an O*NET-curated link to both ends and at most 25% extra learning, a stepping-stone is shown for 8.4% of such moves: 70.7% of those split the climb into two smaller steps, 14.2% are front-loaded and 15.1% back-loaded.

Input principle: the dashboard asks only for facts it cannot look up. Trade-offs are shown in the views instead of being set as limits in advance.

The only user-set limit is the salary floor (the lowest annual pay the user can accept, including any stepping-stone job). A route stays above the floor when every downstream occupation's median wage is at or above it. Routes below the floor are marked and sorted later, never removed.

Routes sort by salary-floor status (above, salary data missing, below), then hardest-step load, then total load.

## 5. Views

The views follow the order of the decision. Selecting in one view sets what the next one shows. The page uses one accent colour; careers are identified by name, not hue.

0. **Choosing careers: "Browse careers similar to yours" (discovery).** Below the four suggestion cards, a collapsible panel lists the occupations in O*NET's own Related Occupations list for the current one (up to 20, most similar first; route-eligible only; occupations that merely list it are left out as less similar), grouped by SOC major group in order of the most similar member. It shows names only: judging pay and learning is left to the comparison and route views, so this panel answers "which careers exist near mine?" and nothing else. Clicking a name opens its O*NET description directly under that field with two actions: add it to the comparison, or explore the careers similar to it. Exploring re-centres the panel and extends a breadcrumb trail (e.g. Cashier › Customer Service Representatives) that can be walked back. Two earlier versions were dropped: a scatter of all 909 occupations (unlabeled dots, stacked integer columns, a dominant below-minimum region) and a labeled pay-by-skills scatter of the related careers (labels detached from dots, crowding at zero skills, and it duplicated the comparison table).
1. **Compare careers (main view): a visual table.** One row per selected career; every column is drawn on a scale shared across rows, with the value written underneath (in the spirit of Table Lens / LineUp):
   - *New skills to learn*: bar from zero (skills that must rise by at least one level over the whole move; the same for every route), with a note when a stepping-stone route is available;
   - (*What kind of skills* and the biggest jump were first squeezed into this table; they answer a different question, so they now have their own chart, below.)
   - *Typical pay*: a dot on a shared salary axis with a tick at the user's salary; orange when below the user's minimum;
   - *Job growth to 2035*: a bar left (shrinking) or right (growing) of zero, with a tick at the employment-weighted average of all occupations in the data (+4.2%); the word says faster / about / slower than average;
   - *Job openings*: bar from zero;
   - *Usually needed to start*: six steps from high school to doctoral, filled to the typical entry level, with experience and training written underneath.
   Sorting is by column header. Below the table, the **rank-sensitivity chart** is the only ranking on the page: one line per career (with complete BLS data) showing its rank as the weight moves from "only pay & job demand" (0.45 wage + 0.30 growth + 0.25 openings, each min-max scaled across the selected careers) to "only fewer new skills" (min-max scaled skill count), in 21 steps. Both ends are labeled with the career name and rank; the weights are written above the chart; a sentence says how many times the order changes. It shows how much the answer depends on the user's priorities instead of picking one. (An interim version removed it along with the priority buttons and a rank column, which repeated the same ranking three times; instructor feedback on the abstract singled the chart out as the right way to show this, so it was restored as the single ranking view.)
   **What would you have to learn?** A small heatmap under the table, same careers in the same order: one column per O*NET skill category (basic, social, complex problem solving, technical, systems, resource management, read from the skill's content-model ID), each cell the number of skills in that category that must rise by one level or more (shade repeats the number; hovering lists the skills), and a last column naming the move's **biggest single jump**, its bottleneck. It was split out of the table because the table answers "is it worth it?" and this answers "what kind of learning is it?"; together in one table they made every row three lines tall.
2. **Routes (for the selected career).** Routes and skills sit stacked inside one frame titled with the selected career, so it is clear both describe the row picked in the table above. The design principle is to show every option and let the user choose, not to pick one:
   - *Route lines*: two lines drawn like a transit map; they show only the shape of each route — stations, the split, the detour — while pay and bottlenecks are read from the table directly below, whose matching row is highlighted — "go directly" and one stepping-stone route. Every line starts at "You" (○); the stepping-stone route stops at the stepping-stone job (◆, with its name and pay versus now) and both end at the target (●). Distance along a line is learning, with 100% (dashed) = what a direct move needs; the station's position is the share of the needed learning done on reaching it, and a line ending past 100% says "+N% extra". The stepping-stone line is whichever the user clicked in the table, or the table's first row under the current sort.
   - *Stepping-stone table*: every job O*NET relates to both ends, one compact row each, encoded like the career table and sortable by its headers: where it sits on the way (a small You→target track with the stepping-stone marked; the word says two smaller steps / the job itself is most of the climb / most of the climb comes after), extra learning (hatched bar, with a dashed tick at the 25% long-detour limit when needed), pay at the stepping-stone (dot plus a tick for the user's salary; orange below the minimum), the biggest single jump in either step, and the usual entry path. Long detours (> 25% extra) are listed greyed after a divider, collapsed when usable ones exist and shown directly when none do. Clicking a row draws it as the second route line and switches the skill view.
   Earlier versions drew all candidates as full route lines (eleven near-identical lines that could not be compared) and, before that, as stacked bars that read as proportions rather than paths.
3. **Skills (for the selected route): stepping-stone plot.** Rows are grouped under the same six O*NET skill categories as the table. For a stepping-stone route, every row is a skill the target needs at least one level higher, with the level now (○), at the stepping-stone job (◆) and at the target (●). A solid segment shows how far the stepping-stone carries the person along that climb, and a word label classifies it: *most of the way* (two-thirds or more of the climb), *part of the way* (one-third or more), *little or no help*, or *extra, only for the stepping-stone*. A sentence totals these. For a direct route the same plot shows now → target and names the biggest jump.

   Smaller increases are hidden behind "Show smaller increases". † marks estimates O*NET flags as low precision, explained under the chart when present. **What a level means** is shown in a box under the plot (default: the biggest jump; hovering a skill switches it): a 0–7 ruler with the current, stepping-stone and target levels, and O*NET's three example tasks for that skill (levels 2, 4, 6, from the Level Scale Anchors, `scripts/enrich_dashboard_data.py`), each tagged "your current job already works at this level", "needed for the target", "a little above the target level" or "beyond what the target needs". Showing the examples on both sides of the climb answers the instructor's request to explain what a gap of a given size means in practice; a single example out of context had read oddly.

## 6. Visual design decisions

- Overview first, then details on demand: careers → routes → skills, linked by selection.
- Show a number as text unless the comparison needs a chart; bars appear only for skills to learn and pay, both from zero on shared scales.
- One accent colour and one warning colour (orange = below your minimum salary). No colour carries career identity.
- Column headers and labels use plain language; the model terms (weight, normalized gap) stay in this document.
- Skill change is shown as levels on the 0–7 scale with both endpoints visible.
- Earlier iterations used a trade-off scatterplot, a skill-gap matrix, colour-coded careers, and a pay-height route chart. User testing found them hard to read at first glance (overplotting with integer counts, rotated labels, too many simultaneous encodings), so their information was moved into the table, the route boxes, and the skill ladder.

## 7. Reproducibility and limitations

- `notebooks/01_full_data_inventory.ipynb` audits the official raw workbooks and crosswalk coverage.
- `notebooks/02_clean_and_join.ipynb` builds the 996-row occupation market table and applies the confirmed missing-data rules.
- `notebooks/03_skill_profiles.ipynb` prepares skill levels, quality flags, and the dashboard-ready data package.
- `scripts/enrich_dashboard_data.py` adds O*NET Level Scale Anchors and Related Occupations to the data package.
- `analysis/career_model.py` is a Python reference implementation of the route model; `tests/test_career_model.py` checks self-gap = 0, non-negative and directional gaps, the one-level threshold, route aggregation, lowest-wage checks, the stepping-stone rule, and the sample case.
- `analysis/insights.py` computes the population-level findings shown on `site/findings.html` and written out in `analysis/insights_summary.md`.
- O*NET Related Occupations is a curated list, not observed worker flows. A stepping-stone it allows is plausible, not proven; validating against real transitions (e.g. CPS occupational mobility) is future work.
- Processed audit JSON files record row counts, missingness, quality flags, and crosswalk coverage.
- O*NET occupation-level ratings describe occupations, not an individual worker's actual skills.
- A small skill count does not measure licensing, field-of-study requirements, geography, portfolio quality, discrimination, or personal circumstances.
- The skill count cannot be converted into hours, courses, or months, and the interface does not claim to.
- The comparison is a decision aid. It is not a prediction of an individual's outcome.
