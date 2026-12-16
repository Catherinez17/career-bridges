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

**Why 25% (both thresholds).** Neither 25% comes from a break in the data; both are round-number conventions, checked for sensitivity with `analysis/threshold_sensitivity.cjs` (runs the site's own route code over all 827,190 moves) and `analysis/threshold_sensitivity.py`. Of those moves, 136,894 have at least one O*NET-linked candidate stepping-stone (537,573 candidates in all); the shares below are of those 136,894.

- *Extra learning ≤ 25%.* The distribution is flat around the cut: from 10% to 40% extra, each 5-point band holds about 5% of candidates, so there is no natural gap to place it in. The cut matters a lot for how often a stepping-stone appears:

  | Extra-learning cap | Moves showing ≥ 1 stepping-stone |
  |---|---|
  | 20% | 25.3% |
  | **25% (used)** | **31.8%** |
  | 30% | 37.6% |
  | 40% | 47.3% |

  (with the first-step floor at 25%). Under the rule used, a move shows a median of 1 stepping-stone row and at most 4 for 90% of moves, so the table stays short. A looser cap would show more rows with no evidence that they are better; nothing is lost either way, because the 25–100% group stays one click away.
- *First step ≥ 25%.* The first-step share piles up at both ends (12.9% of candidates under 5%, already excluded; 14.7% at 90–100%), and the 5–25% band is thin (about 15%). The floor therefore has little effect: without it 35.0% of moves would show a stepping-stone, with it 31.8%; 20% or 30% move this by 1–2 points. It mostly folds a few rows rather than leaving moves without any stepping-stone.
- *Two separate reasons.* Extra learning and first-step share are uncorrelated across candidates (r = 0.006), so "helps little" and "too much extra learning" are independent reasons, which is why they are two separate folded groups.

Input principle: the dashboard asks only for facts it cannot look up. Trade-offs are shown in the views instead of being set as limits in advance.

The only user-set limit is the salary floor (the lowest annual pay the user can accept, including any stepping-stone job). A route stays above the floor when every downstream occupation's median wage is at or above it. Routes below the floor are marked and sorted later, never removed.

Routes sort by salary-floor status (above, salary data missing, below), then hardest-step load, then total load.

## 5. Views

The views follow the order of the decision and are split into steps on one page, with a stepper at the top. An optional **step 0, The big picture**, shows four linked views over all moves (`site/findings.js`, data from `analysis/findings_dashboard.py`); the page opens on step 0, and the field of the chosen job is added to step 0's comparison. The decision itself has three steps: **① Set your job and goals** (current job, salaries, careers to consider, the discovery panel), **② Compare careers** (career table, skill-gap heatmap, rank lines) and **③ Plan your move** (route lines, stepping-stone table, skill plot and level examples, with tabs to switch between the selected careers). This follows Shneiderman's overview → filter → details-on-demand: step ① filters, ② is the overview, ③ the details. In step ② nothing is preselected; clicking a career (table row, heatmap column or rank line) selects and highlights it in all three views and enables step ③; moving to step ③ is always an explicit button ("Plan your move to … →" under the step, or double-clicking a row), so the page never jumps away while the user is still comparing. The step and the user's choices are kept in the URL hash (e.g. `#route?cur=41-2011.00&t=…&sel=…&sal=…&min=…`), so the back button, refresh and shared links work. Steps ② and ③ are disabled until a current occupation with a complete skill profile and at least one career are chosen. Selecting in one view sets what the next one shows. The page uses one accent colour; careers are identified by name, not hue.

0. **Suggestion cards follow the user.** Before any career is picked they show careers "Near your job" (O*NET's Related Occupations list for the current occupation, in O*NET's order); once careers are picked they switch to "Like your picks" (careers related to the picks, those related to more picks first, then by O*NET's order). Two buttons let the user switch by hand. Each card states its basis ("Related to your job (Cashiers)", "Related to 2 of your picks"), the number of skills to raise, and the pay against the user's salary ("Pay -45% vs. yours", with "↓ below your minimum" added in words, not colour, when it is), all as information only. Pay was added after a peer noted that a 0-skill suggestion such as Bookkeeping Clerks for an accountant gave no sign of the pay cut. An earlier version ranked suggestions by a hidden composite score (skill similarity, occupation family, wage, growth, openings); it was replaced because the weights were invisible and the cards ignored what the user had already picked. The browse panel below can likewise start from the user's job or from any picked career ("Start from" buttons).
0. **Choosing careers: "Browse careers similar to yours" (discovery).** Below the four suggestion cards, a collapsible panel lists the occupations in O*NET's own Related Occupations list for the current one (up to 20, most similar first; route-eligible only; occupations that merely list it are left out as less similar), grouped by SOC major group in order of the most similar member. It shows names only: judging pay and learning is left to the comparison and route views, so this panel answers "which careers exist near mine?" and nothing else. Clicking a name opens its O*NET description directly under that field with two actions: add it to the comparison, or explore the careers similar to it. Exploring re-centres the panel and extends a breadcrumb trail (e.g. Cashier › Customer Service Representatives) that can be walked back. Two earlier versions were dropped: a scatter of all 909 occupations (unlabeled dots, stacked integer columns, a dominant below-minimum region) and a labeled pay-by-skills scatter of the related careers (labels detached from dots, crowding at zero skills, and it duplicated the comparison table).
1. **Compare careers (main view): a visual table.** One row per selected career; every column is drawn on a scale shared across rows, with the value written underneath (in the spirit of Table Lens / LineUp):
   - *New skills*: bar from zero (skills that must rise by at least one level over the whole move; the same for every route), with a note when a stepping-stone route is available;
   - (*What kind of skills* and the biggest jump were first squeezed into this table; they answer a different question, so they now have their own chart, below.)
   - *Typical pay*: a dot on a shared salary axis with a tick at the user's salary; orange when below the user's minimum;
   - *Job growth to 2035*: a bar left (shrinking) or right (growing) of zero, with a tick at the employment-weighted average of all occupations in the data (+4.2%); the word says faster / about / slower than average;
   - *Job openings*: bar from zero;
   - *Education & experience* (renamed from "Usually needed to start"): six steps from high school to doctoral, filled to the typical entry level, with experience and training written underneath.
   Sorting is by column header. Below the table, **"Does the order depend on what you care about?"** is answered without any weights. An earlier rank-sensitivity chart ranked careers by a weighted mix (0.45 pay + 0.30 growth + 0.25 openings, min-max scaled, blended with skill count over 21 steps); the 45/30/25 split was our own invention, so the chart's left end showed our weights rather than the data, and ranks hid how big the gaps were. It was replaced by a weight-free rank chart: three columns (fewer new skills, pay, job openings; growth is not a separate column because BLS openings already include the new jobs from growth, plus replacements, so it would be counted twice; growth is shown in the hover), each career's rank among the user's picks on each measure separately (1 = best), joined by one line per career. No column reordering or hiding: with three columns it adds interaction without adding information. A line that stays high is strong on every measure; lines that cross mean the order depends on which measure the user cares about. Hovering a line fades the others and lists its ranks and values. (A trade-off scatter of new skills against one selectable measure was tried in between; testing found it hard to read, since it showed one pair of measures at a time and asked the user to interpret "up and to the left".)
   *Final revision (reviewer feedback, Reviewer 2 point 2).* The weight-free rank chart was kept, because its question ("does the order depend on what you care about?") is not answered by the table, and the crossings are the answer: where lines cross, no career is best on everything. To control the clutter of five crossing lines, only the selected career is drawn strongly (a thick amber line, its rank and actual value at every column, and its name on a light amber label at both ends); the other careers are thin grey context lines with their names at both ends in a larger font, and hovering brings any line forward. *Peer feedback:* with nothing selected all lines were grey and the middle column had no labels, so crossings were hard to follow, and equal values were shown as different ranks. Each career now has its own colour (in this chart only), every node shows its rank and value, and equal values share a rank ("=2"); the selected career is the thicker line with its name underlined. Alternatives tried and rejected: one dot plot per measure (it repeated three table columns and lost the sensitivity question), a rank-share chart over all weightings, and a weight triangle (both asked users to reason about weights, which the design deliberately avoids). The per-row "Plan this move" buttons were removed: a row click selects, and the single button under the step (or a double-click) opens step ③.
   **What would you have to learn?** A small heatmap under the table, same careers in the same order: one column per O*NET skill category (basic, social, complex problem solving, technical, systems, resource management, read from the skill's content-model ID), each cell the number of skills in that category that must rise by one level or more (shade repeats the number; hovering lists the skills), and a last column naming the move's **biggest single jump**, its bottleneck. It was split out of the table because the table answers "is it worth it?" and this answers "what kind of learning is it?"; together in one table they made every row three lines tall.
   *Final revision (reviewer feedback, Reviewer 2 point 1).* The first heatmap coloured cells by the *number* of skills per O*NET group and printed skill names inside the cells, so it read as a coloured table and the shading added little. It was rebuilt as a heatmap of the gaps themselves: one row for every skill that any picked career needs raised by 1+ level, sorted by its largest gap; one column per career, including careers with nothing to learn ("✓ nothing to raise"). Cell colour encodes the gap (target level − your level, O*NET 0–7) in five sequential ColorBrewer Blues classes (1–1.5, 1.5–2, 2–2.5, 2.5–3, 3+), and the exact value is printed in the cell, so the colour gives the overview and the number the detail. Skill names appear only as row labels. Text colour is set per class (ink on the three light classes, white on the two dark ones), all pairs ≥ 4.5:1 (WCAG AA); a continuous ramp was rejected because mid-blue tones pass with neither ink nor white text. Rises under one level are not counted and stay blank. The selected career's column header is highlighted in amber. Alternatives tried and rejected in review: bars in each cell (the page became all bars), per-cell dot-ranges (too busy at this size), circle area (a weak magnitude channel) and one panel per career (skills not aligned across careers).
2. **Routes (for the selected career).** Routes and skills sit stacked inside one frame titled with the selected career, so it is clear both describe the row picked in the table above. The design principle is to show every option and let the user choose, not to pick one:
   - *Route table* (read top to bottom): the first row is "go directly", then every usable stepping-stone (≤ 25% extra learning and at least 25% of the needed climb covered before you reach it), one row each, sortable by its headers. Each row draws its route in small on one shared learning scale — a line from "you" (○) to the target (●), the stepping-stone job as a diamond (◆), the dashed tick at 100% = what a direct move needs — so the routes' shapes can be compared down the column: a diamond in the middle means two smaller steps, near the end means the job itself is most of the climb, and a line ending past the tick is a detour. The other columns give extra learning, pay at the stepping-stone (dot plus a tick for the user's salary; orange below the minimum), the biggest single jump and the stepping-stone's usual entry path. Clicking a row selects that route and switches the skill view below. Candidates fall into three tiers: usable (≤ 25% extra and first step ≥ 25%), two folded groups under the label "Less ideal stepping-stone jobs", each behind its own switch ("▸ N jobs that help little toward your goal", "▸ N jobs that need too much extra learning"; the exact limits are in the hover tip) and dimmed when open, without the split description under the line: stepping-stones whose first step is under 25% of the climb (the job barely moves you toward the target; judged on the rounded percentage shown, so "25% before" is never folded) and long detours (25–100% extra). A large first step such as 80% before · 20% after is not folded, because that stepping-stone is itself a paid job close to the target (a version that folded any step under 25% was tried and reverted); and excluded (more than double the learning, or under 5% of the needed climb covered before the stepping-stone job is reached), which are not shown. The table is always shown when the move needs any skill (at least the "go straight to" row). Above it, one line states only what the table shows ("3 stepping-stone jobs shown"); an earlier version also counted the folded and left-out groups there, which repeated the switches and confused readers; the page gives no advice such as "going directly is shortest", and an earlier summary box that restated the selected route was removed as duplicate and leading. An earlier version drew large transit-map lines above the table; they showed one pre-selected route before the user had seen the options, which broke the top-to-bottom reading order, and drawing all of them repeated the table. *Peer feedback:* some suggested stepping-stones were harder to get into than the goal (for Accountants → Financial Examiners, Financial Managers needs 5+ years of related experience while the goal needs none). In a random sample of 6,000 of the ~185,000 job pairs with a possible stepping-stone, 1,396 showed at least one; 9% of the stepping-stones shown asked for more BLS related experience than the target, but 79% of those by one tier only (none → under 5 years, usually a realistic step), and folding them would have left 6.2% of routes with no stepping-stone. So only a two-tier gap (none → 5+ years, 3.4% of routes) counts: such a stepping-stone is listed after the others under any sort and never chosen as the default suggestion, with no extra marker (hovering its experience cell compares the two requirements). It is kept rather than removed, because experience is otherwise shown, not used as a limit.
   Earlier versions drew all candidates as full route lines (eleven near-identical lines that could not be compared) and, before that, as stacked bars that read as proportions rather than paths.
3. **Skills (for the selected route): stepping-stone plot.** Rows are grouped under the same six O*NET skill categories as the table. For a stepping-stone route, every row is a skill the target needs at least one level higher, with the level now (○), at the stepping-stone job (◆) and at the target (●). A solid segment shows how far the stepping-stone carries the person along that climb, and the label states it as a fact: "covers 19%" (the share of that skill's climb, now → target, already reached at the stepping-stone job). Rows are sorted by that share. A skill the target does not need raised but the stepping-stone does is drawn in grey, "only the stepping-stone needs this". An earlier version used threshold categories (most of the way ≥ 2/3, part ≥ 1/3, "little or no help") in green and red; it was replaced because the thresholds were a hidden judgment, "little or no help" lumped a partial step together with none, and the red read as "this choice is bad". A sentence totals these. For a direct route the same plot shows now → target and names the biggest jump.

   Smaller increases are hidden behind "Show smaller increases". † marks estimates O*NET flags as low precision, explained under the chart when present. **What a level means** is shown in a box under the plot (default: the biggest jump; hovering a skill switches it): a 0–7 ruler with the current, stepping-stone and target levels, and O*NET's three example tasks for that skill (levels 2, 4, 6, from the Level Scale Anchors, `scripts/enrich_dashboard_data.py`), each tagged "your current job already works at this level", "needed for the target", "a little above the target level" or "beyond what the target needs". Showing the examples on both sides of the climb answers the instructor's request to explain what a gap of a given size means in practice; a single example out of context had read oddly.

## 6. Visual design decisions

- Overview first, then details on demand: careers → routes → skills, linked by selection.
- Show a number as text unless the comparison needs a chart; bars appear only for skills to learn and pay, both from zero on shared scales.
- One accent colour and one warning colour (orange = below your minimum salary). No colour carries career identity, except in the rank-line chart, where each line needs its own colour to be followed.
- *Final revision.* Selection now uses a second hue, amber (`--select`), which stays distinct from the blue data marks under red-green colour-vision deficiency, and is shown the same way in every step ② view: a light amber fill and an amber frame around the selected row or column, plus bold text and a ▸ marker (in the heatmap only the selected career's column header is highlighted, so the amber never mixes with the blue gap classes). The comparison table uses six equal-width columns. Text colours were checked against WCAG AA (all ≥ 4.5:1 on their backgrounds); amber is used only for marks and borders (≥ 3:1).
- *Step 0 comparison colours (peer feedback).* The compared fields first used orange, teal and purple, which already meant the Service and Sales & office groups in V2 and "no exit" in V4. They now use magenta, dark gold and violet, which no view uses for anything else; "no exit" in V4 is grey with diagonal hatching, so orange is left to mean "selected", and while fields are compared the other points in V2 turn grey and the other bars in V4 fade. In V3 each compared field shows its own number of moves under the axis; skill counts with 10–49 moves are hollow with a dashed link, and those under 10 are not drawn and their count is faded (the cut-off was 20 at first and was lowered to 10 so more of each field's line shows).
- *Spread and fit in V1 and V2 (lecture 12, "show uncertainty").* A median or a field average alone hides how much jobs vary, so the ranges are given as text, not drawn (on-chart quartile bars and crosses were tried and dropped as cluttered). Hovering a V1 median line (all jobs, or a compared field; an invisible 10 px hit line) gives the middle half of the same jobs (quartiles), e.g. "Median, all jobs: 350 · middle half 223–500" (worth it: 62, 26–107). Each V2 tooltip gives the middle half of the field's own occupations, to get in and to leave (quartiles of each occupation's average; `enter_q` and `leave_q` in `findings_dashboard.json`), and the V2 ⓘ note states the dashed line's fit across the 22 fields, r = −0.93.
- *V3 wording (user feedback).* "12+ skills → 93%" was read as the chance of a raise after learning 12 skills. The chart is unchanged, but the title now says that related jobs needing more new skills are more likely to pay more, the y-axis is labelled "share of related moves that pay more", and the info note adds the reverse view: related jobs that pay more need a median of 2 skills to raise, against 1 for those that do not. Two alternatives were tried and dropped as harder to read: cumulative shares of moves needing N skills or fewer, and grouped bars of move counts with per-field panels.
- *V2 group colours (peer feedback).* The five BLS group colours first included dark blue next to purple and brown next to olive, which a peer could not tell apart. They are now one mid-lightness family separated by hue (blue, pink, teal, khaki, terracotta; no two blues or greens), with hues near the comparison colours and the oranges avoided. Because equal lightness alone is weak under colour-vision deficiency, each group also has its own point shape (circle, square, triangle, diamond, plus), shown in the legend; the tooltip names the group, and hovering or focusing a legend item or a point dims every other group.
- *Indicative numbers.* The split percentages and extra learning sum O*NET level increases across skills, i.e. they assume every level of every skill takes the same effort. The route table labels both as indicative, the split reads "≈47% of the gap there", and the model note says they are not hours or courses.
- Column headers and labels use plain language; the model terms (weight, normalized gap) stay in this document.
- Skill change is shown as levels on the 0–7 scale with both endpoints visible.
- Earlier iterations used a trade-off scatterplot, a skill-gap matrix, colour-coded careers, and a pay-height route chart. User testing found them hard to read at first glance (overplotting with integer counts, rotated labels, too many simultaneous encodings), so their information was moved into the table, the route boxes, and the skill ladder.

**Small screens.** A peer test on a phone showed only the first column of the route table. Content is never dropped on small screens; only its arrangement changes.

- *Tablets and small laptops (≤ 1100 px).* Wide tables scroll sideways with the career column fixed, and a fade on the right edge shows there is more to see.
- *Phones (≤ 640 px).*
  - *Comparison and route tables.* Each row becomes a card with one labeled line per column, and the sort headers become a row of "Sort by" buttons.
  - *Heatmap.* Each career lists only the skill groups it needs.
  - *Gap heatmap.* It scrolls sideways with the skill column fixed.
  - *Rank lines.* Names move out of the margins: context nodes carry a letter and a key under the chart names each letter.
  - *Skill chart.* Each skill's name is placed above its line, so the full width is left for the 0–7 scale.
  - *Level-example box.* It is no longer pinned.
- *Redrawing.* Charts are redrawn whenever their container's width changes.
- *Touch.* A tap opens a tooltip; tapping elsewhere closes it.

## 7. Reproducibility and limitations

- `notebooks/01_full_data_inventory.ipynb` audits the official raw workbooks and crosswalk coverage.
- `notebooks/02_clean_and_join.ipynb` builds the 996-row occupation market table and applies the confirmed missing-data rules.
- `notebooks/03_skill_profiles.ipynb` prepares skill levels, quality flags, and the dashboard-ready data package.
- `scripts/enrich_dashboard_data.py` adds O*NET Level Scale Anchors and Related Occupations to the data package.
- `analysis/career_model.py` is a Python reference implementation of the route model; `tests/test_career_model.py` checks self-gap = 0, non-negative and directional gaps, the one-level threshold, route aggregation, lowest-wage checks, the stepping-stone rule, and the sample case.
- `analysis/insights.py` computes the population-level findings written out in `analysis/insights_summary.md`.
- `analysis/findings_dashboard.py` scores every directed move and writes `site/findings_dashboard.json` for step 0.
- O*NET Related Occupations is a curated list, not observed worker flows. A stepping-stone it allows is plausible, not proven; validating against real transitions (e.g. CPS occupational mobility) is future work.
- Processed audit JSON files record row counts, missingness, quality flags, and crosswalk coverage.
- O*NET occupation-level ratings describe occupations, not an individual worker's actual skills.
- A small skill count does not measure licensing, field-of-study requirements, geography, portfolio quality, discrimination, or personal circumstances.
- The skill count cannot be converted into hours, courses, or months, and the interface does not claim to.
- The comparison is a decision aid. It is not a prediction of an individual's outcome.

## 8. Text budget

After a peer test ("not sure what this is for", "what do these cells mean", "what do routes mean"), wording was made plain without adding much text: one intro line on step ①; the heatmap cells now list the skill names (columns in plain words such as "Reading, writing & math") instead of only counts, and a career needing nothing new says so; the route table gets a one-sentence definition of a stepping-stone, rows read "Go straight there" / "First work as …", splits read "43% learned there · 57% after", and "climb" was replaced by plain words throughout.

Column headers in both tables follow one pattern: a short label on one line (sort arrow and ⓘ on the same line), and at most one short legend line under it (e.g. "● median  | yours"); definitions live in the ⓘ. Headers are top-aligned so the labels form one row, and the two tables use the same names for the same things ("Education & experience" in both).

After user feedback that the page carried too much text, every text block was classified as *needed to read a chart* (kept, shortened to a few words), *restating the chart* (removed — e.g. a sentence under the skill plot that counted its own row labels, a "biggest jump" sentence the level-examples box already shows, a headline summarising the comparison table), or *method/background* (moved into a "How the model works" section folded closed at the bottom of every step). The current-occupation information card on step ① was removed: users did not notice it and the comparison needs only their salary.

*Reviewer 3.* A selected career could not be cleared, and "+3.0" in the gap heatmap was not understood. In step ② a second click on the selected career (row, heatmap column or rank line), or Esc, now clears the selection, and the heatmap's one-line note reads "+3.0 = this career uses the skill 3 levels higher than your job (O*NET 0–7 scale); darker = bigger gap. Click a column to select it, again to clear."

After a later reviewer noted information overload, Step 0 and Step 2 were cut again (about 290 to 100 visible words). The definitions under each Step 0 headline were shortened, chart annotations that restated the data (V1 "most doors, fewest worth it", V3 "12+ moves are career ladders") and the "skills to raise" definition moved into the ⓘ notes, and the V4 list of no-exit jobs was dropped. The Step 2 heatmap and rank-chart notes were cut to one line each, the "#1 = best · =2 = tie" subtitles were removed, and Step 2 gained a one-line instruction ("Compare your picks, then click one to plan the move."). Steps 1 and 3 were left as they were.
