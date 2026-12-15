"""Career Bridges route model (Python reference implementation).

The same rules run in the browser (site/app.js). This module is used for the
population-level analysis (analysis/insights.py) and the tests (tests/).

Definitions
-----------
- Skill level: O*NET Level (0–7), stored in data.json divided by 7.
- Directed gap for skill s from occupation a to b: max(0, level_b,s - level_a,s).
- Skill to learn: a skill whose required level rises by at least one O*NET level
  over the whole move (now -> target). The count does not depend on the route.
- Step load: total required-level increase in one step, in O*NET levels
  (sum of directed gaps x 7). Loads add up across steps, and by the triangle
  inequality a two-step route never needs less total learning than going directly.
- Hardest step: the step with the largest load.
- A stepping-stone is shown unless it is a long detour: its total load may exceed
  the direct load by at most 25% (BRIDGE_MAX_DETOUR). Big steps are not filtered;
  they are described by split_verdict: the needed climb is split between the
  steps, and a step covering >= 70% of it is "most of the climb".
- Stepping-stone (bridge) job c for a -> b: c is linked to a AND to b in O*NET's
  Related Occupations list (links treated as undirected).
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

ONE_LEVEL = 1 / 7
BRIDGE_MAX_DETOUR = 0.25
STEP_MOST_SHARE = 0.7
EPS = 1e-9
DATA_PATH = Path(__file__).resolve().parents[1] / "site" / "data.json"


@dataclass
class Model:
    skill_ids: list[str]
    skill_names: dict[str, str]
    occupations: dict[str, dict]
    eligible: list[str]
    related: dict[str, set[str]] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Path = DATA_PATH) -> "Model":
        data = json.loads(Path(path).read_text())
        occupations = {o["onet_soc"]: o for o in data["occupations"]}
        eligible = [o["onet_soc"] for o in data["occupations"] if o["route_calculation_available"]]
        model = cls(
            skill_ids=[s["skill_id"] for s in data["skills"]],
            skill_names={s["skill_id"]: s["skill_name"] for s in data["skills"]},
            occupations=occupations,
            eligible=eligible,
        )
        model.related = build_related_graph(occupations, set(eligible))
        return model

    def levels(self, code: str) -> list[float]:
        skills = self.occupations[code]["skills"]
        return [skills[s] for s in self.skill_ids]

    def wage(self, code: str) -> float | None:
        return self.occupations[code].get("median_annual_wage_2025")


def build_related_graph(occupations: dict[str, dict], allowed: set[str]) -> dict[str, set[str]]:
    """Undirected graph of O*NET related-occupation links among route-eligible occupations."""
    graph: dict[str, set[str]] = {code: set() for code in allowed}
    for code, occupation in occupations.items():
        if code not in allowed:
            continue
        for other in occupation.get("related", []):
            if other in allowed and other != code:
                graph[code].add(other)
                graph[other].add(code)
    return graph


def directed_gaps(from_levels: list[float], to_levels: list[float]) -> list[float]:
    """How far each skill must rise (0 where the current job is already at or above the target)."""
    return [max(0.0, b - a) for a, b in zip(from_levels, to_levels)]


def skills_to_raise(from_levels: list[float], to_levels: list[float]) -> int:
    """Number of skills that must rise by at least one level."""
    return sum(1 for g in directed_gaps(from_levels, to_levels) if g >= ONE_LEVEL - EPS)


@dataclass
class Step:
    skills_to_raise: int
    bottleneck: float
    mean_gap: float
    load: float


def step(model: Model, a: str, b: str) -> Step:
    """Skill gap summary for one move a -> b."""
    gaps = directed_gaps(model.levels(a), model.levels(b))
    return Step(
        skills_to_raise=sum(1 for g in gaps if g >= ONE_LEVEL - EPS),
        bottleneck=max(gaps),
        mean_gap=sum(gaps) / len(gaps),
        load=sum(gaps) * 7,
    )


@dataclass
class Route:
    ids: list[str]
    steps: list[Step]

    @property
    def hardest_load(self) -> float:
        return max(s.load for s in self.steps)

    @property
    def total_load(self) -> float:
        return sum(s.load for s in self.steps)

    @property
    def bottleneck(self) -> float:
        return max(s.bottleneck for s in self.steps)

    @property
    def total_gap(self) -> float:
        return sum(s.mean_gap for s in self.steps)


def route(model: Model, ids: list[str]) -> Route:
    return Route(ids=ids, steps=[step(model, a, b) for a, b in zip(ids, ids[1:])])


def skills_needed(model: Model, current: str, target: str) -> int:
    """Skills to learn for the whole move; identical for every route."""
    return skills_to_raise(model.levels(current), model.levels(target))


def lowest_wage(model: Model, r: Route) -> float | None:
    wages = [model.wage(code) for code in r.ids[1:]]
    return None if any(w is None for w in wages) else min(wages)


def bridge_candidates(model: Model, current: str, target: str) -> list[str]:
    """Stepping-stone jobs linked to both ends in O*NET Related Occupations."""
    return sorted((model.related.get(current, set()) & model.related.get(target, set())) - {current, target})


def best_bridge(model: Model, current: str, target: str, min_salary: float | None = None) -> Route | None:
    """Best stepping-stone route, using the dashboard's ordering:
    salary floor first, then hardest-step load, then total load."""
    routes = [route(model, [current, c, target]) for c in bridge_candidates(model, current, target)]
    if not routes:
        return None

    def key(r: Route):
        low = lowest_wage(model, r)
        floor = 1 if low is None or min_salary is None else (0 if low >= min_salary else 2)
        return (floor if min_salary is not None else 0, r.hardest_load, r.total_load, r.ids[1])

    return min(routes, key=key)


def bridge_acceptable(direct: Route, bridge: Route | None) -> bool:
    """Not a long detour: total learning at most (1 + BRIDGE_MAX_DETOUR) x the direct climb."""
    return bridge is not None and direct.total_load > 0 and bridge.total_load <= (1 + BRIDGE_MAX_DETOUR) * direct.total_load + 1e-9


def best_acceptable_bridge(model: Model, current: str, target: str, min_salary: float | None = None) -> Route | None:
    """The stepping-stone the dashboard shows: best by best_bridge's ordering among acceptable ones."""
    direct = route(model, [current, target])
    if skills_needed(model, current, target) == 0:
        return None  # nothing to learn: no reason for a detour
    routes = [route(model, [current, c, target]) for c in bridge_candidates(model, current, target)]
    routes = [r for r in routes if bridge_acceptable(direct, r)]
    if not routes:
        return None

    def key(r: Route):
        low = lowest_wage(model, r)
        floor = 0 if min_salary is None else (1 if low is None else (0 if low >= min_salary else 2))
        return (floor, max(needed_split(model, *r.ids)), r.total_load, r.ids[1])

    return min(routes, key=key)


def needed_split(model: Model, current: str, stone: str, target: str) -> tuple[float, float]:
    """Share of the NEEDED climb (skills the target needs 1+ level higher) covered before and after the
    stepping-stone job. Shares add up to 1. Same rule as the dashboard."""
    a, c, b = model.levels(current), model.levels(stone), model.levels(target)
    first = total = 0.0
    for x, y, z in zip(a, c, b):
        climb = z - x
        if climb < ONE_LEVEL - EPS:
            continue
        first += min(max(y, x), z) - x
        total += climb
    return (first / total, 1 - first / total) if total > 0 else (1.0, 0.0)


def split_verdict(model: Model, bridge: Route) -> str:
    first, second = needed_split(model, *bridge.ids)
    if first >= STEP_MOST_SHARE:
        return "first"   # getting the stepping-stone job is itself most of the climb
    if second >= STEP_MOST_SHARE:
        return "second"  # most of the climb is still left afterwards
    return "split"       # two smaller steps
