"""Summarize stepping-stone candidates written by threshold_sensitivity.cjs (technical-method §4).

Prints the distributions of extra learning (detour share) and first-step share, their correlation,
and the share of pairs that would show at least one stepping-stone under other thresholds.
"""
import collections
import csv
import math
import statistics
import sys

rows = [(float(r["detour"]), float(r["first"]), r["cur"], r["tgt"]) for r in csv.DictReader(open(sys.argv[1]))]
print(f"candidates: {len(rows):,}")


def hist(values, edges, label):
    print(label)
    for lo, hi in zip(edges, edges[1:]):
        k = sum(1 for v in values if lo <= v < hi)
        print(f"  {lo:.2f}-{hi:.2f}: {k / len(values) * 100:5.1f}%")


hist([r[0] for r in rows], [0, .05, .1, .15, .2, .25, .3, .35, .4, .5, .6, .8, 1, 1.5, 99], "extra learning (share of direct load)")
hist([r[1] for r in rows], [0, .05, .1, .15, .2, .25, .3, .35, .4, .5, .6, .7, .8, .9, 1.01], "first-step share")
d = [r[0] for r in rows]
f = [r[1] for r in rows]
md, mf = statistics.mean(d), statistics.mean(f)
corr = sum((a - md) * (b - mf) for a, b in zip(d, f)) / math.sqrt(sum((a - md) ** 2 for a in d) * sum((b - mf) ** 2 for b in f))
print(f"correlation(extra, first step): {corr:.3f}")

pairs = collections.defaultdict(list)
for r in rows:
    pairs[(r[2], r[3])].append(r)
print(f"pairs with at least one candidate: {len(pairs):,}")
floors = [0, .1, .15, .2, .25, .3]
print("share of those pairs showing >= 1 stepping-stone; rows = extra-learning cap, columns = first-step floor", floors)
for cap in [.1, .15, .2, .25, .3, .4, .5]:
    cells = []
    for floor in floors:
        k = sum(1 for v in pairs.values() if any(r[0] <= cap + 1e-9 and r[1] >= .05 and round(r[1] * 100) >= floor * 100 for r in v))
        cells.append(f"{k / len(pairs) * 100:5.1f}")
    print(f"  {cap:.2f}", " ".join(cells))
shown = collections.Counter((r[2], r[3]) for r in rows if r[0] <= .25 + 1e-9 and round(r[1] * 100) >= 25)
counts = sorted(shown.values())
print(f"current rule: {len(counts):,} pairs show a stepping-stone; median {statistics.median(counts)} rows, 90th percentile {counts[int(.9 * len(counts))]}, max {counts[-1]}")
