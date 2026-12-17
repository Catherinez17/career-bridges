# Career Bridges

An interactive dashboard for people thinking about a career change. Pick your current job and a few careers you are curious about; Career Bridges shows which skills you would need to raise for each one, and whether taking a job in between (a stepping-stone job) splits the learning into smaller steps.

Live site: <https://catherinez17.github.io/career-bridges/>

Final project for NYU CS-GY 6313 Information Visualization.

## What it does

The page has four steps, with a stepper at the top. It opens on step 0 (the big picture); step 0 is optional, and you can go straight to step 1. The state is kept in the URL, so back, refresh and shared links all work.

0. **The big picture.** Four linked views over all 827,190 directed moves between the 910 occupations with complete skill profiles: how many jobs are within 3 skills and how many of those are worth it, which fields are hard to get into and to leave, how often a move to a related job pays more as the skill gap grows, and whether shrinking jobs have a good way out (with a lookup for one job). Up to three fields can be compared; once a job is picked in step 1, its field is added.
1. **Set your job and goals.** Search your current occupation, enter your salary and the lowest salary you could accept, and pick up to five careers. Suggestions come from O\*NET Related Occupations ("Near your job", or "Like your picks" once careers are chosen), and a browse panel lets you explore similar careers by field.
2. **Compare careers.**
   - A sortable comparison table drawn as small charts (bars from zero on shared scales, a dot for pay against your salary): number of skills to raise, typical pay against yours, projected job growth, job openings, and typical entry education.
   - A skill-gap heatmap: one row per skill to raise (sorted by the largest gap), one column per career; cell colour = levels to raise (five sequential classes) with the exact value printed in the cell.
   - A rank chart that ranks the careers on each measure separately, with no weights; the selected career is highlighted and the others stay as context.
3. **Plan your move.**
   - For one career, a table of routes: going straight there, or first working as a stepping-stone job. The table shows how the learning splits, the extra learning, the pay at the stepping-stone, the biggest single jump and the entry path.
   - A skill-by-skill chart, with O\*NET level examples that explain what each level means.

A stepping-stone job is only proposed when O\*NET lists it as related to both your current job and the target. Less ideal stepping-stone jobs are folded but can be opened: those that help little toward the goal (under 25% of the learning happens there) and those that need too much extra learning (25–100% more). The page gives information, not advice.

Try the built-in sample ("Try a sample: IT help desk"): a computer user support specialist comparing five computer careers. It shows every kind of result: an even two-step split, a stepping-stone that covers most of the learning, one that leaves most of it for afterwards, no good stepping-stone, and nothing new to learn.

## Data

- O\*NET 31.0: occupations, 35 skills (level scale), level anchors, related occupations, Job Zones.
- BLS Employment Projections 2025–2035 (Table 1.2): median wage, employment change, annual openings, typical entry education, related work experience and on-the-job training.
- The official BLS O\*NET-SOC to NEM crosswalk joins the two by code, never by fuzzy title matching.

996 O\*NET occupations match BLS and can be searched; 910 of them have a complete skill profile and can be used for route calculations. The other 86 are marked `Market data only`. Missing values are shown as `Data not provided`, never treated as 0, and left out of any ranking that depends on them. When several O\*NET occupations share one BLS estimate, the occupation card says which larger group the figures cover.

Sources are listed in [`data/raw/SOURCES.md`](data/raw/SOURCES.md).

## Repository layout

```text
career-bridges-final/
├── data/raw/          Official source files and their provenance
├── data/processed/    Generated CSV / JSON / audit files
├── notebooks/         Data inventory, cleaning and skill-profile walkthrough
├── scripts/           Build scripts (enrich_dashboard_data.py adds O*NET level anchors and related occupations; build_data.py is the legacy 10-occupation pilot builder and overwrites site/data.json)
├── analysis/          Python reference model and population analysis (career_model.py, insights.py, findings_dashboard.py, threshold_sensitivity.*)
├── tests/             Model tests (unittest; pytest also works)
├── site/              The dashboard: index.html, app.js (steps 1–3 and the route model), findings.js (step 0), tooltip.js, styles.css; findings.html only redirects old links to step 0
├── docs/              Technical method and literature review
└── qa/                Screenshot script and screenshots
```

## Running locally

The site, the analysis and the tests need only the Python 3.10+ standard library. Serve the project root and open the site:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000/site/`. Opening `site/index.html` directly from disk does not work, because browsers block local pages from reading `data.json`.

Run the tests:

```bash
python3 -m unittest discover -s tests -v
```

### Rebuilding the data

Only the notebooks need extra packages:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
jupyter lab notebooks/01_full_data_inventory.ipynb
jupyter lab notebooks/02_clean_and_join.ipynb
jupyter lab notebooks/03_skill_profiles.ipynb
```

After the notebooks, add the O\*NET anchors and related occupations, then regenerate the findings:

```bash
python3 scripts/enrich_dashboard_data.py
python3 analysis/insights.py
python3 analysis/findings_dashboard.py
```

The threshold sensitivity check (technical method §4) also needs Node.js:

```bash
OUT=/tmp/cands.csv node analysis/threshold_sensitivity.cjs site && python3 analysis/threshold_sensitivity.py /tmp/cands.csv
```

## Design principles

The inputs ask only for facts the dashboard cannot look up; trade-offs are shown in the views instead of being set as limits in advance. There are four inputs:

1. Current occupation.
2. Careers to consider (suggestions available).
3. Current annual salary (prefilled with the BLS national median).
4. The lowest salary you could accept, including while holding a stepping-stone job. This is the only user-set limit, and it marks routes instead of removing them.

Inputs that were removed, and where that information went instead:

- **Skill thresholds:** replaced by a fixed, stated rule. A skill counts as one to raise when its required level rises by at least one level on O\*NET's 0–7 scale.
- **Education limits and Job Zone filters:** replaced by showing each career's typical entry education, related experience and on-the-job training.
- **Whether to accept a stepping-stone job:** going straight there and stepping-stone routes are always compared side by side.
- **Weights for skills against market opportunity:** no composite score. Each measure is ranked on its own, and the comparison table sorts by any column.

The dashboard does not ask for the user's education. BLS records only the level of education, not the field, so a claim such as "you meet the education requirement" could mislead.

In BLS experience and training fields, "None" is a valid category, not missing data, and the cleaning notebook keeps it.

Formulas, thresholds and design decisions are documented in [`docs/technical-method.md`](docs/technical-method.md).

## Data credit

O\*NET 31.0 by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), used under the [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) license. O\*NET® is a trademark of USDOL/ETA. BLS 2025–35 projections. Both were modified by this project, which is not endorsed by USDOL/ETA or BLS.
