"""Population-level findings across every directed pair of occupations.

The dashboard answers one person's question. This script asks what the same
model shows across all ~827,000 directed transitions among the 910 occupations
with complete skill profiles. Results feed the report and analysis/insights_summary.md.

Run from the project root:
    python3 analysis/insights.py

Outputs:
    analysis/insights.json        all numbers
    site/insights.json            copy kept for the old findings page (Step 0 now reads site/findings_dashboard.json)
    analysis/insights_summary.md  findings written out in prose

Standard library only. Takes about a minute.
"""

from __future__ import annotations

import json
import random
import statistics as st
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from career_model import BRIDGE_MAX_DETOUR, EPS, ONE_LEVEL, STEP_MOST_SHARE, Model  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SOC_MAJOR_GROUPS = {
    "11": "Management", "13": "Business & financial", "15": "Computer & math", "17": "Architecture & engineering",
    "19": "Science", "21": "Community & social service", "23": "Legal", "25": "Education", "27": "Arts, design & media",
    "29": "Healthcare practitioners", "31": "Healthcare support", "33": "Protective service", "35": "Food service",
    "37": "Building & grounds", "39": "Personal care", "41": "Sales", "43": "Office & admin support",
    "45": "Farming & fishing", "47": "Construction", "49": "Installation & repair", "51": "Production",
    "53": "Transportation",
}
THRESHOLD = ONE_LEVEL - EPS


def pct(x: float) -> float:
    return round(100 * x, 1)


def main() -> None:
    model = Model.load()
    codes = model.eligible
    n = len(codes)
    levels = [model.levels(c) for c in codes]
    wages = [model.wage(c) for c in codes]
    index = {c: i for i, c in enumerate(codes)}
    k = len(model.skill_ids)
    print(f"{n} occupations, {n * (n - 1):,} directed pairs; computing…", flush=True)

    count = [[0] * n for _ in range(n)]
    bottleneck = [[0.0] * n for _ in range(n)]
    load = [[0.0] * n for _ in range(n)]
    skill_needed = [0] * k
    skill_largest = [0] * k
    groups = sorted(SOC_MAJOR_GROUPS)
    group_of = [c[:2] for c in codes]
    group_sum = {(g, h): 0 for g in groups for h in groups}
    group_n = {(g, h): 0 for g in groups for h in groups}
    buckets = Counter()
    pay_by_count: dict[int, list[float]] = {}

    for i in range(n):
        li = levels[i]
        for j in range(n):
            if i == j:
                continue
            lj = levels[j]
            c = 0
            total = 0.0
            best, best_s = 0.0, 0
            for s in range(k):
                gap = lj[s] - li[s]
                if gap > 0:
                    total += gap
                if gap >= THRESHOLD:
                    c += 1
                    skill_needed[s] += 1
                if gap > best:
                    best, best_s = gap, s
            count[i][j] = c
            bottleneck[i][j] = best
            load[i][j] = total * 7
            if best >= THRESHOLD:
                skill_largest[best_s] += 1
            key = (group_of[i], group_of[j])
            if key in group_sum:
                group_sum[key] += c
                group_n[key] += 1
            buckets["0" if c == 0 else "1–3" if c <= 3 else "4–7" if c <= 7 else "8+"] += 1
            if wages[i] and wages[j]:
                pay_by_count.setdefault(min(c, 12), []).append(wages[j] / wages[i] - 1)
    pairs = n * (n - 1)
    all_counts = [count[i][j] for i in range(n) for j in range(n) if i != j]

    # 1. How hard are direct moves?
    difficulty = {
        "pairs": pairs,
        "median_skills_to_raise": st.median(all_counts),
        "quartiles": st.quantiles(all_counts, n=4),
        "share_by_bucket": {b: pct(buckets[b] / pairs) for b in ["0", "1–3", "4–7", "8+"]},
    }

    # 2. Which skills block transitions most often?
    skills = sorted(
        (
            {
                "skill": model.skill_names[sid],
                "share_of_moves_needing_it": pct(skill_needed[s] / pairs),
                "share_of_moves_where_it_is_the_largest_jump": pct(skill_largest[s] / pairs),
            }
            for s, sid in enumerate(model.skill_ids)
        ),
        key=lambda d: -d["share_of_moves_needing_it"],
    )

    # 3. Direction matters: A->B vs B->A.
    diffs = []
    related_examples = []
    for i in range(n):
        for j in range(i + 1, n):
            d = count[i][j] - count[j][i]
            diffs.append(abs(d))
            if codes[j] in model.related[codes[i]] and abs(d) >= 6:
                a, b = (i, j) if d < 0 else (j, i)
                related_examples.append((abs(d), codes[a], codes[b], count[a][b], count[b][a]))
    related_examples.sort(reverse=True)
    asymmetry = {
        "unordered_pairs": len(diffs),
        "share_differing_by_3_or_more": pct(sum(d >= 3 for d in diffs) / len(diffs)),
        "share_differing_by_6_or_more": pct(sum(d >= 6 for d in diffs) / len(diffs)),
        "examples_among_related_occupations": [
            {
                "easy_direction": f"{model.occupations[a]['title']} → {model.occupations[b]['title']}",
                "easy_skills": easy,
                "hard_direction": f"{model.occupations[b]['title']} → {model.occupations[a]['title']}",
                "hard_skills": hard,
            }
            for _, a, b, easy, hard in related_examples[:5]
        ],
    }

    # 4. Difficulty between major occupation groups (heatmap).
    present = [g for g in groups if any(group_n[(g, h)] for h in groups)]
    group_matrix = {
        "groups": [{"code": g, "name": SOC_MAJOR_GROUPS[g]} for g in present],
        "mean_skills_to_raise": [
            [round(group_sum[(g, h)] / group_n[(g, h)], 2) if group_n[(g, h)] else None for h in present] for g in present
        ],
    }

    # 5. Do harder moves pay more?
    pay = [
        {"skills_to_raise": c if c < 12 else "12+", "median_pay_change": pct(st.median(v)), "pairs": len(v)}
        for c, v in sorted(pay_by_count.items())
    ]

    # 6. Stepping-stone jobs. Total learning is additive and never shrinks with a detour.
    # A stepping-stone is shown unless it adds more than BRIDGE_MAX_DETOUR extra learning;
    # among acceptable ones the dashboard picks the one with the smallest bigger step.
    def first_share(i, j, c):
        # Share of the needed climb (skills rising 1+ level from i to j) already covered at c.
        li, lc, lj = levels[i], levels[c], levels[j]
        first = total = 0.0
        for s_ in range(k):
            climb = lj[s_] - li[s_]
            if climb < THRESHOLD:
                continue
            first += min(max(lc[s_], li[s_]), lj[s_]) - li[s_]
            total += climb
        return first / total if total > 0 else 1.0

    def best_acceptable(i, j, candidates):
        limit = (1 + BRIDGE_MAX_DETOUR) * load[i][j] + 1e-9
        best = None
        for c in candidates:
            total = load[i][c] + load[c][j]
            if total > limit:
                continue
            f = first_share(i, j, c)
            key = (max(f, 1 - f), total)
            if best is None or key < best[0]:
                best = (key, c, f)
        return best

    def verdict(f):
        return "first" if f >= STEP_MOST_SHARE else "second" if 1 - f >= STEP_MOST_SHARE else "split"

    random.seed(20261129)
    sample = []
    while len(sample) < 400:
        i, j = random.randrange(n), random.randrange(n)
        if i != j and count[i][j] >= 3:
            sample.append((i, j))
    unrestricted = Counter()
    for i, j in sample:
        best = best_acceptable(i, j, (c for c in range(n) if c not in (i, j)))
        unrestricted[verdict(best[2]) if best else "none"] += 1

    with_candidate = shown = dips = 0
    verdicts, extras, hubs = Counter(), [], Counter()
    eligible_pairs = 0
    for i in range(n):
        ni = model.related[codes[i]]
        for j in range(n):
            if i == j or count[i][j] < 3:
                continue
            eligible_pairs += 1
            cands = [index[c] for c in ni & model.related[codes[j]] if c in index and index[c] not in (i, j)]
            if not cands:
                continue
            with_candidate += 1
            best = best_acceptable(i, j, cands)
            if best is None:
                continue
            (_, total), c, f = best
            shown += 1
            v = verdict(f)
            verdicts[v] += 1
            extras.append(total / load[i][j] - 1)
            if v == "split":
                hubs[codes[c]] += 1
            if wages[i] and wages[c] and wages[c] < wages[i]:
                dips += 1
    bridges = {
        "rule": f"shown if O*NET-related to both ends and adding at most {int(BRIDGE_MAX_DETOUR * 100)}% extra learning; a step with >= {int(STEP_MOST_SHARE * 100)}% of the direct climb is 'most of the climb'",
        "moves_needing_3_or_more_skills": eligible_pairs,
        "unrestricted_sample_size": len(sample),
        "unrestricted_share_with_two_smaller_steps": pct(unrestricted["split"] / len(sample)),
        "share_with_an_onet_related_stepping_stone": pct(with_candidate / eligible_pairs),
        "share_with_a_shown_stepping_stone": pct(shown / eligible_pairs),
        "pairs_with_a_shown_stepping_stone": shown,
        "shown_verdicts": {
            "two_smaller_steps": pct(verdicts["split"] / shown) if shown else None,
            "first_step_is_most_of_the_climb": pct(verdicts["first"] / shown) if shown else None,
            "most_of_the_climb_comes_after": pct(verdicts["second"] / shown) if shown else None,
        },
        "share_with_two_smaller_steps": pct(verdicts["split"] / eligible_pairs),
        "median_extra_learning_from_the_detour": pct(st.median(extras)) if extras else None,
        "share_of_shown_stepping_stones_paying_less_than_start": pct(dips / shown) if shown else None,
        "hub_stepping_stones": [
            {"title": model.occupations[c]["title"], "times_best": t} for c, t in hubs.most_common(10)
        ],
    }

    result = {
        "definitions": {
            "skill_to_raise": "required O*NET level rises by at least one level (0–7 scale)",
            "occupations": n,
            "stepping_stone_rule": "linked to both ends in O*NET Related Occupations",
        },
        "difficulty": difficulty,
        "bottleneck_skills": skills,
        "asymmetry": asymmetry,
        "group_matrix": group_matrix,
        "pay_vs_difficulty": pay,
        "stepping_stones": bridges,
    }
    for path in [ROOT / "analysis" / "insights.json", ROOT / "site" / "insights.json"]:
        path.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    write_summary(result)
    print("Wrote analysis/insights.json, site/insights.json, analysis/insights_summary.md")


def write_summary(r: dict) -> None:
    d, b, a = r["difficulty"], r["stepping_stones"], r["asymmetry"]
    top = r["bottleneck_skills"][:5]
    pay = {row["skills_to_raise"]: row["median_pay_change"] for row in r["pay_vs_difficulty"]}
    ex = a["examples_among_related_occupations"][0] if a["examples_among_related_occupations"] else None
    lines = [
        "# Career Bridges — population-level findings",
        "",
        f"Computed by `analysis/insights.py` over {d['pairs']:,} directed transitions among {r['definitions']['occupations']} occupations.",
        "A *skill to raise* is a skill whose required O*NET level rises by at least one level.",
        "",
        "## 1. Most direct moves require several new skills",
        f"- Median: {d['median_skills_to_raise']} skills to raise (quartiles {d['quartiles']}).",
        f"- Share of moves needing 0 / 1–3 / 4–7 / 8+ skills: {', '.join(f'{v}%' for v in d['share_by_bucket'].values())}.",
        "",
        "## 2. A handful of skills block most transitions",
        *[f"- {s['skill']}: needed in {s['share_of_moves_needing_it']}% of moves; the largest jump in {s['share_of_moves_where_it_is_the_largest_jump']}%." for s in top],
        "",
        "## 3. Direction matters",
        f"- {a['share_differing_by_3_or_more']}% of occupation pairs differ by 3+ skills depending on direction ({a['share_differing_by_6_or_more']}% by 6+).",
        *([f"- Example among O*NET-related occupations: {ex['easy_direction']} needs {ex['easy_skills']} skills; {ex['hard_direction']} needs {ex['hard_skills']}."] if ex else []),
        "",
        "## 4. Harder moves tend to pay more",
        f"- Median pay change of the target vs. the origin: {pay.get(0)}% for 0 skills to raise, {pay.get(4)}% for 4, {pay.get(8)}% for 8, {pay.get('12+')}% for 12+.",
        "",
        "## 5. Stepping-stone jobs: arithmetic vs. plausibility",
        "- A stepping-stone never reduces the total learning (summed level increases add up across steps); it can only split the climb, usually with some detour.",
        f"- Without any plausibility rule, some occupation splits the climb into two smaller steps (neither step covering more than 70% of the needed climb) for {b['unrestricted_share_with_two_smaller_steps']}% of sampled moves needing 3+ skills — a property of the geometry, not evidence.",
        f"- Requiring an O*NET Related Occupations link to both ends, {b['share_with_an_onet_related_stepping_stone']}% of such moves have any candidate; {b['share_with_a_shown_stepping_stone']}% ({b['pairs_with_a_shown_stepping_stone']:,} moves) have one that is not a long detour (at most 25% extra learning) and is shown.",
        f"- Of the stepping-stones shown: {b['shown_verdicts']['two_smaller_steps']}% split the climb into two smaller steps, {b['shown_verdicts']['first_step_is_most_of_the_climb']}% make the first step most of the climb, and {b['shown_verdicts']['most_of_the_climb_comes_after']}% leave most of it for afterwards. Only {b['share_with_two_smaller_steps']}% of all 3+-skill moves get a genuine two-smaller-steps route.",
        f"- Median extra learning from the detour: {b['median_extra_learning_from_the_detour']}%. {b['share_of_shown_stepping_stones_paying_less_than_start']}% of shown stepping-stones pay less than the starting occupation.",
        f"- Most frequent stepping-stones that genuinely split the climb: {', '.join(h['title'] for h in b['hub_stepping_stones'][:5])}.",
        "",
        "Implication for the design: a stepping-stone is a claim to check, not a shortcut. The dashboard shows one when O*NET links it to both ends and it is not a long detour, keeps the number of skills to learn unchanged, and says plainly whether it splits the climb or front-loads it.",
    ]
    (ROOT / "analysis" / "insights_summary.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
