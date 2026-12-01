"""Add two O*NET reference tables to the dashboard data.

1. Level-scale anchors: O*NET's example tasks for points on each skill's 0–7
   Level scale (e.g. Programming level 2 = "Write a program to sort objects in a
   database"). The skill view uses them to describe a level in words.
2. Related occupations: O*NET's curated list of 20 related occupations for each
   occupation. A stepping-stone (bridge) job is only proposed when it is linked
   to both the current and the target occupation in this list, so every bridge
   rests on an expert-curated relationship, not on arithmetic alone.

Run from the project root after the notebooks have produced the data:
    python3 scripts/enrich_dashboard_data.py

Standard library only; no notebook environment is needed.
"""

import io
import json
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ONET_ZIP = ROOT / "data" / "raw" / "onet_31_0_excel.zip"
TARGETS = [ROOT / "site" / "data.json", ROOT / "data" / "processed" / "dashboard_full.json"]
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def read_sheet(member: str) -> list[dict]:
    """Read the first worksheet of an .xlsx inside the O*NET zip as a list of dicts."""
    book = zipfile.ZipFile(io.BytesIO(zipfile.ZipFile(ONET_ZIP).read(member)))
    shared = ["".join(si.itertext()) for si in ET.fromstring(book.read("xl/sharedStrings.xml")).findall(f"{NS}si")]
    rows = []
    for row in ET.fromstring(book.read("xl/worksheets/sheet1.xml")).iter(f"{NS}row"):
        values = []
        for cell in row.findall(f"{NS}c"):
            node = cell.find(f"{NS}v")
            value = node.text if node is not None else ""
            values.append(shared[int(value)] if cell.get("t") == "s" else value)
        rows.append(values)
    header = rows[0]
    return [dict(zip(header, r)) for r in rows[1:] if len(r) == len(header)]


def load_anchors() -> dict[str, list[dict]]:
    anchors: dict[str, list[dict]] = {}
    for row in read_sheet("db_31_0_excel/Level Scale Anchors.xlsx"):
        if row["Scale ID"] != "LV":
            continue
        anchors.setdefault(row["Element ID"], []).append(
            {"level": float(row["Anchor Value"]), "text": row["Anchor Description"].strip()}
        )
    for values in anchors.values():
        values.sort(key=lambda d: d["level"])
    return anchors


def load_related() -> dict[str, list[dict]]:
    related: dict[str, list[dict]] = {}
    for row in read_sheet("db_31_0_excel/Related Occupations.xlsx"):
        related.setdefault(row["O*NET-SOC Code"], []).append(
            {"code": row["Related O*NET-SOC Code"], "tier": row["Relatedness Tier"], "index": int(row["Index"])}
        )
    return related


def main() -> None:
    anchors = load_anchors()
    related = load_related()
    for path in TARGETS:
        if not path.exists():
            continue
        data = json.loads(path.read_text())
        codes = {o["onet_soc"] for o in data["occupations"]}
        for skill in data["skills"]:
            skill["anchors"] = anchors.get(skill["skill_id"], [])
        linked = 0
        for occupation in data["occupations"]:
            # Keep only links to occupations that exist in the dashboard, in O*NET's order.
            occupation["related"] = [
                d["code"] for d in sorted(related.get(occupation["onet_soc"], []), key=lambda d: d["index"]) if d["code"] in codes
            ]
            linked += bool(occupation["related"])
        data["metadata"]["skill_anchor_source"] = "O*NET 31.0 Level Scale Anchors (LV scale)"
        data["metadata"]["related_occupation_source"] = "O*NET 31.0 Related Occupations (all tiers); used to restrict stepping-stone jobs"
        compact = path.parent.name == "site"
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) if compact else json.dumps(data, ensure_ascii=False, indent=2))
        with_anchors = sum(bool(s["anchors"]) for s in data["skills"])
        print(f"{path.relative_to(ROOT)}: anchors for {with_anchors}/{len(data['skills'])} skills; related links for {linked}/{len(data['occupations'])} occupations")


if __name__ == "__main__":
    main()
