"""Data for Step 0 of the dashboard: four linked views over every career move.

Every directed move between the 910 occupations with complete skill profiles is
scored with the dashboard's model, then summarised by the origin occupation's
SOC major group, so each view can be filtered to the fields the user picks.

Run from the project root:
    python3 analysis/findings_dashboard.py

Output: site/findings_dashboard.json. Standard library only (under a minute).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from career_model import EPS, ONE_LEVEL, Model  # noqa: E402
from insights import SOC_MAJOR_GROUPS  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
THRESHOLD = ONE_LEVEL - EPS
MAX_BIN = 12          # skills-to-raise bins 0..11 and "12+"
REACH_MAX_SKILLS = 3  # V1: a job is "within reach" when at most this many skills must be raised
EXIT_MAX_SKILLS = 3   # V4: a "good exit" from a shrinking job needs at most this many skills


def main() -> None:
    model = Model.load()
    data = json.loads((ROOT / "site" / "data.json").read_text())
    occ = data["occupations"] if isinstance(data["occupations"], dict) else {o["onet_soc"]: o for o in data["occupations"]}
    codes = model.eligible
    levels = {c: model.levels(c) for c in codes}
    wage = {c: model.wage(c) for c in codes}
    growth = {c: occ[c].get("employment_change_percent_2025_35") for c in codes}
    group_of = {c: c[:2] for c in codes}
    groups = [g for g in SOC_MAJOR_GROUPS if any(group_of[c] == g for c in codes)]
    k = len(model.skill_ids)
    keys = ["all", *groups]

    # V2: average skills to raise between fields, and per occupation into it / out of it
    matrix_sum = {(a, b): 0 for a in groups for b in groups}
    matrix_n = {(a, b): 0 for a in groups for b in groups}
    enter_sum = {c: 0 for c in codes}
    leave_sum = {c: 0 for c in codes}
    # V3: moves between O*NET-related jobs, per skill bin: how many, how many pay more, and
    # (pay change, from, to) for the typical move shown in the tooltip
    n_rel = {g: [0] * (MAX_BIN + 1) for g in keys}
    up_rel = {g: [0] * (MAX_BIN + 1) for g in keys}
    rel_moves = {g: [[] for _ in range(MAX_BIN + 1)] for g in keys}
    # V1: jobs within reach, those worth it (growing, no pay cut), and one related example
    reach = {c: 0 for c in codes}
    worth = {c: 0 for c in codes}
    best_worth = {c: None for c in codes}

    for a in codes:
        la, wa, ga = levels[a], wage[a], group_of[a]
        related = model.related.get(a, set())
        for b in codes:
            if a == b:
                continue
            lb, wb = levels[b], wage[b]
            n = sum(1 for j in range(k) if lb[j] - la[j] >= THRESHOLD)
            bin_ = min(n, MAX_BIN)
            enter_sum[b] += n
            leave_sum[a] += n
            matrix_sum[(ga, group_of[b])] += n
            matrix_n[(ga, group_of[b])] += 1
            if n <= REACH_MAX_SKILLS:
                reach[a] += 1
                if wa and wb and wb >= wa and (growth[b] or 0) > 0:
                    worth[a] += 1
                    # example: a related job, fewest skills first, then the smallest pay step
                    if b in related:
                        cand = (-n, -wb, b)
                        if best_worth[a] is None or cand > best_worth[a]:
                            best_worth[a] = cand
            if wa and wb and b in related:
                change = (wb - wa) / wa * 100
                for g in ("all", ga):
                    n_rel[g][bin_] += 1
                    up_rel[g][bin_] += wb > wa
                    rel_moves[g][bin_].append((change, a, b))

    # V4: do shrinking occupations have a way out? A "good exit" needs at most 3 skills raised,
    # leads to an occupation BLS projects to grow, and does not pay less.
    declining = []
    for a in codes:
        if growth[a] is None or growth[a] >= 0:
            continue
        la, wa = levels[a], wage[a]
        exits = []
        for b in codes:
            if b == a or growth[b] is None or growth[b] <= 0 or not wa or not wage[b] or wage[b] < wa:
                continue
            n = sum(1 for j in range(k) if levels[b][j] - la[j] >= THRESHOLD)
            if n <= EXIT_MAX_SKILLS:
                # order: jobs O*NET lists as related first, then fewest skills, then fastest growth
                exits.append((b not in model.related.get(a, set()), n, -growth[b], b))
        exits.sort()
        top = [{"code": e[3], "title": occ[e[3]]["title"], "skills": e[1], "growth": growth[e[3]],
                "pay_change": round((wage[e[3]] - wa) / wa * 100), "related": not e[0]} for e in exits[:3]]
        declining.append({
            "code": a,
            "title": occ[a]["title"],
            "group": group_of[a],
            "growth": growth[a],
            "exits": len(exits),
            "top_exits": top,
            "example": top[0] if top else None,
        })
    declining.sort(key=lambda d: d["growth"])

    def typical(moves):
        # median pay change, and the move closest to it as a concrete example
        if not moves:
            return None, None
        moves = sorted(moves)
        mid = moves[len(moves) // 2]
        return round(mid[0]), {"from": occ[mid[1]]["title"], "to": occ[mid[2]]["title"], "pay_change": round(mid[0])}

    m = len(codes) - 1
    occ_avg = {c: (round(enter_sum[c] / m, 1), round(leave_sum[c] / m, 1)) for c in codes}

    def quartiles(values):
        # lower quartile, median, upper quartile (the middle half of a field's occupations)
        v = sorted(values)
        q = lambda f: v[min(len(v) - 1, int(f * (len(v) - 1) + 0.5))]  # noqa: E731
        return [q(0.25), q(0.5), q(0.75)]

    def field_spread(g):
        mine = [c for c in codes if group_of[c] == g]
        return {"enter_q": quartiles([occ_avg[c][0] for c in mine]), "leave_q": quartiles([occ_avg[c][1] for c in mine])}

    def field_extremes(g):
        mine = [c for c in codes if group_of[c] == g]
        pick = lambda i, f: f(mine, key=lambda c: (occ_avg[c][i], c))  # noqa: E731
        e_lo, e_hi, l_lo, l_hi = pick(0, min), pick(0, max), pick(1, min), pick(1, max)
        t = lambda c, i: {"title": occ[c]["title"], "skills": occ_avg[c][i]}  # noqa: E731
        return {"enter_easiest": t(e_lo, 0), "enter_hardest": t(e_hi, 0), "leave_easiest": t(l_lo, 1), "leave_hardest": t(l_hi, 1)}

    out = {
        "totals": {"occupations": len(codes), "moves": len(codes) * (len(codes) - 1)},
        "groups": [{"code": g, "name": SOC_MAJOR_GROUPS[g], "occupations": sum(1 for c in codes if group_of[c] == g), **field_spread(g)} for g in groups],
        "matrix": [[round(matrix_sum[(a, b)] / matrix_n[(a, b)], 1) if matrix_n[(a, b)] else None for b in groups] for a in groups],
        "by_group": {
            g: {
                "pay_n_related": n_rel[g],
                "pay_up_related": up_rel[g],
                "pay_change_related": [typical(v)[0] for v in rel_moves[g]],
                "example_related": [typical(v)[1] for v in rel_moves[g]],
                "extremes": field_extremes(g) if g != "all" else None,
            }
            for g in keys
        },
        "declining": declining,
        "options": [
            {"code": c, "title": occ[c]["title"], "group": group_of[c], "wage": wage[c], "reach": reach[c], "worth": worth[c],
             "best": None if not best_worth[c] else {"title": occ[best_worth[c][2]]["title"], "skills": -best_worth[c][0],
                                                     "pay_change": round((-best_worth[c][1] - wage[c]) / wage[c] * 100)}}
            for c in codes if wage[c]
        ],
        "exit_max_skills": EXIT_MAX_SKILLS,
    }
    path = ROOT / "site" / "findings_dashboard.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
