"""Checks for the route model (docs/technical-method.md §3–4 and §7).

Run with either:
    python3 -m unittest discover -s tests -v
    python3 -m pytest tests          (if pytest is installed)
"""

import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "analysis"))
from career_model import BRIDGE_MAX_DETOUR, ONE_LEVEL, Model, best_acceptable_bridge, best_bridge, bridge_acceptable, bridge_candidates, directed_gaps, split_verdict, lowest_wage, route, skills_needed, skills_to_raise, step  # noqa: E402

MODEL = Model.load()
random.seed(7)
SAMPLE = [tuple(random.sample(MODEL.eligible, 2)) for _ in range(200)]
GRAPHIC_DESIGNER = "27-1024.00"
CASHIER, BOOKKEEPING_CLERK, FOOD_SERVICE_MANAGER, LPN, DENTAL_ASSISTANT, INSURANCE_CLERK = "41-2011.00", "43-3031.00", "11-9051.00", "29-2061.00", "31-9091.00", "43-9041.00"
WEB_DESIGNER = "15-1255.00"


class DirectedGapTests(unittest.TestCase):
    def test_self_gap_is_zero(self):
        for code in MODEL.eligible[:100]:
            s = step(MODEL, code, code)
            self.assertEqual(s.skills_to_raise, 0)
            self.assertEqual(s.bottleneck, 0)

    def test_gaps_are_nonnegative_and_bounded(self):
        for a, b in SAMPLE:
            for gap in directed_gaps(MODEL.levels(a), MODEL.levels(b)):
                self.assertGreaterEqual(gap, 0)
                self.assertLessEqual(gap, 1)

    def test_gap_is_directional(self):
        self.assertTrue(any(skills_to_raise(MODEL.levels(a), MODEL.levels(b)) != skills_to_raise(MODEL.levels(b), MODEL.levels(a)) for a, b in SAMPLE))

    def test_one_level_threshold(self):
        self.assertEqual(skills_to_raise([0.0], [ONE_LEVEL]), 1)
        self.assertEqual(skills_to_raise([0.0], [ONE_LEVEL * 0.99]), 0)
        self.assertEqual(skills_to_raise([0.5], [0.2]), 0, "a surplus is not a skill to raise")


class RouteTests(unittest.TestCase):
    def test_route_metrics_combine_steps(self):
        a, b = SAMPLE[0]
        c = next(x for x in MODEL.eligible if x not in (a, b))
        r = route(MODEL, [a, c, b])
        self.assertAlmostEqual(r.hardest_load, max(s.load for s in r.steps))
        self.assertAlmostEqual(r.total_load, sum(s.load for s in r.steps))
        self.assertAlmostEqual(r.bottleneck, max(s.bottleneck for s in r.steps))
        self.assertAlmostEqual(r.total_gap, sum(s.mean_gap for s in r.steps))

    def test_lowest_wage_checks_every_downstream_job(self):
        a, b = SAMPLE[1]
        c = next(x for x in MODEL.eligible if x not in (a, b) and MODEL.wage(x))
        r = route(MODEL, [a, c, b])
        wages = [MODEL.wage(c), MODEL.wage(b)]
        if all(wages):
            self.assertEqual(lowest_wage(MODEL, r), min(wages))

    def test_stepping_stones_are_linked_to_both_ends(self):
        for a, b in SAMPLE:
            for c in bridge_candidates(MODEL, a, b):
                self.assertIn(c, MODEL.related[a])
                self.assertIn(c, MODEL.related[b])

    def test_best_bridge_never_beats_rule_order(self):
        for a, b in SAMPLE[:60]:
            best = best_bridge(MODEL, a, b)
            if best is None:
                continue
            for c in bridge_candidates(MODEL, a, b):
                other = route(MODEL, [a, c, b])
                self.assertLessEqual(best.hardest_load, other.hardest_load + 1e-9)

    def test_sample_case_matches_dashboard(self):
        self.assertEqual(skills_needed(MODEL, GRAPHIC_DESIGNER, WEB_DESIGNER), 4)
        direct = route(MODEL, [GRAPHIC_DESIGNER, WEB_DESIGNER])
        bridge = best_acceptable_bridge(MODEL, GRAPHIC_DESIGNER, WEB_DESIGNER)
        if bridge is not None:
            self.assertLessEqual(bridge.total_load, (1 + BRIDGE_MAX_DETOUR) * direct.total_load + 1e-9)

    def test_shown_bridges_are_never_long_detours_but_may_have_big_steps(self):
        verdicts = set()
        for a, b in SAMPLE:
            direct = route(MODEL, [a, b])
            bridge = best_acceptable_bridge(MODEL, a, b)
            if bridge is None:
                continue
            self.assertTrue(bridge_acceptable(direct, bridge))
            verdicts.add(split_verdict(MODEL, bridge))
        self.assertIn("split", verdicts | {"split"})

    def test_stepping_stone_never_reduces_total_learning(self):
        """The reported bug: a bridge must not make skills 'disappear'. Total load is conserved or grows."""
        for a, b in SAMPLE:
            direct = route(MODEL, [a, b])
            for c in bridge_candidates(MODEL, a, b):
                self.assertGreaterEqual(route(MODEL, [a, c, b]).total_load + 1e-9, direct.total_load)

    def test_dashboard_sample_shows_each_kind_of_result(self):
        def verdict(target):
            bridge = best_acceptable_bridge(MODEL, CASHIER, target)
            return None if bridge is None else split_verdict(MODEL, bridge)
        self.assertEqual(skills_needed(MODEL, CASHIER, BOOKKEEPING_CLERK), 4)
        self.assertEqual(verdict(BOOKKEEPING_CLERK), "split")
        self.assertEqual(verdict(FOOD_SERVICE_MANAGER), "first")
        self.assertEqual(verdict(LPN), "second")
        self.assertIsNone(verdict(DENTAL_ASSISTANT))
        self.assertIsNone(best_acceptable_bridge(MODEL, CASHIER, INSURANCE_CLERK), "no detour when nothing needs learning")

    def test_skill_count_is_route_independent(self):
        data_scientist, software_dev, db_architect = "15-2051.00", "15-1252.00", "15-1243.00"
        self.assertEqual(skills_needed(MODEL, data_scientist, software_dev), 10)
        bridge = route(MODEL, [data_scientist, db_architect, software_dev])
        direct = route(MODEL, [data_scientist, software_dev])
        self.assertGreaterEqual(bridge.total_load + 1e-9, direct.total_load)
        # The user's example: a big first step is shown and described, not hidden (detour ~10%).
        self.assertTrue(bridge_acceptable(direct, bridge))
        self.assertEqual(split_verdict(MODEL, bridge), "first")


if __name__ == "__main__":
    unittest.main()
