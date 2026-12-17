#!/usr/bin/env python3
"""Build the Career Bridges pilot dataset from local official source files.

Legacy: this produced the 10-occupation prototype. The current data comes from
the three notebooks plus scripts/enrich_dashboard_data.py (see README).
Warning: running this script overwrites site/data.json with the pilot data.
"""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"
ONET = RAW / "onet_31_0" / "db_31_0_excel"


def clean_crosswalk(path: Path) -> pd.DataFrame:
    crosswalk = pd.read_excel(path, header=3, dtype=str)
    crosswalk = crosswalk.iloc[:, :4].copy()
    crosswalk.columns = ["onet_soc", "onet_title", "soc_code", "soc_title"]
    crosswalk = crosswalk.dropna(subset=["onet_soc", "soc_code"])
    return crosswalk.drop_duplicates("onet_soc")


def load_skill_levels(path: Path, family: str) -> pd.DataFrame:
    use = [
        "O*NET-SOC Code",
        "Title",
        "Element ID",
        "Element Name",
        "Scale ID",
        "Data Value",
        "Recommend Suppress",
        "Not Relevant",
    ]
    skills = pd.read_excel(path, usecols=use)
    skills = skills.loc[skills["Scale ID"].eq("LV")].copy()
    skills = skills.rename(
        columns={
            "O*NET-SOC Code": "onet_soc",
            "Title": "title",
            "Element ID": "skill_id",
            "Element Name": "skill_name",
            "Data Value": "level_raw",
            "Recommend Suppress": "recommend_suppress",
            "Not Relevant": "not_relevant",
        }
    )
    skills["family"] = family
    skills["level"] = (pd.to_numeric(skills["level_raw"], errors="coerce") / 7.0).clip(0, 1)
    return skills[
        [
            "onet_soc",
            "title",
            "skill_id",
            "skill_name",
            "family",
            "level_raw",
            "level",
            "recommend_suppress",
            "not_relevant",
        ]
    ]


def build() -> dict:
    PROCESSED.mkdir(parents=True, exist_ok=True)

    bls = pd.read_csv(RAW / "bls_2025_2035_selected_occupations.csv", dtype={"soc_code": str})
    crosswalk = clean_crosswalk(RAW / "onet_2019_to_soc_2018_crosswalk.xlsx")
    occupations = pd.read_excel(ONET / "Occupation Data.xlsx").rename(
        columns={"O*NET-SOC Code": "onet_soc", "Title": "onet_title", "Description": "description"}
    )
    zones = pd.read_excel(ONET / "Job Zones.xlsx")[["O*NET-SOC Code", "Job Zone"]].rename(
        columns={"O*NET-SOC Code": "onet_soc", "Job Zone": "job_zone"}
    )
    essential = load_skill_levels(ONET / "Essential Skills.xlsx", "Essential")
    transferable = load_skill_levels(ONET / "Transferable Skills.xlsx", "Transferable")
    skills = pd.concat([essential, transferable], ignore_index=True)

    selected = (
        crosswalk.drop(columns=["onet_title", "soc_title"]).merge(
            bls, on="soc_code", how="inner", validate="many_to_one"
        )
        .merge(occupations, on="onet_soc", how="left", validate="one_to_one")
        .merge(zones, on="onet_soc", how="left", validate="one_to_one")
    )
    selected = selected.loc[selected["onet_soc"].str.endswith(".00")].copy()
    selected = selected.sort_values("soc_code").drop_duplicates("soc_code")

    selected_skills = skills.loc[skills["onet_soc"].isin(selected["onet_soc"])].copy()
    duplicate_skill_rows = int(selected_skills.duplicated(["onet_soc", "skill_id"]).sum())
    selected_skills = selected_skills.drop_duplicates(["onet_soc", "skill_id"])
    skill_counts = selected_skills.groupby("onet_soc")["skill_id"].nunique()
    incomplete = skill_counts.loc[skill_counts.ne(35)]
    if not incomplete.empty:
        raise ValueError(f"Expected 35 skill dimensions per occupation; found {incomplete.to_dict()}")

    selected["education_rank"] = selected["typical_education"].map(
        {
            "No formal educational credential": 0,
            "High school diploma or equivalent": 1,
            "Some college, no degree": 2,
            "Postsecondary nondegree award": 2,
            "Associate's degree": 3,
            "Bachelor's degree": 4,
            "Master's degree": 5,
            "Doctoral or professional degree": 6,
        }
    )
    keep = [
        "onet_soc",
        "soc_code",
        "onet_title",
        "description",
        "job_zone",
        "education_rank",
        "typical_education",
        "median_annual_wage",
        "growth_pct",
        "annual_openings_thousands",
        "employment_2025_thousands",
        "employment_2035_thousands",
    ]
    selected = selected[keep].rename(columns={"onet_title": "title"})

    selected.to_csv(PROCESSED / "occupations.csv", index=False)
    selected_skills.to_csv(PROCESSED / "skills_long.csv", index=False)

    skill_order = (
        selected_skills[["skill_id", "skill_name", "family"]]
        .drop_duplicates()
        .sort_values(["family", "skill_id"])
    )
    occ_records = []
    for row in selected.to_dict(orient="records"):
        occ_skill = selected_skills.loc[selected_skills["onet_soc"].eq(row["onet_soc"])]
        row["skills"] = {
            r.skill_id: round(float(r.level), 4)
            for r in occ_skill.sort_values("skill_id").itertuples()
        }
        for key, value in list(row.items()):
            if pd.isna(value):
                row[key] = None
        occ_records.append(row)

    payload = {
        "metadata": {
            "title": "Career Bridges pilot dataset",
            "scope": "10 occupations selected for the initial interactive prototype",
            "onet_version": "31.0 (August 2026)",
            "bls_projection": "2025–2035",
            "skill_dimensions": 35,
            "skill_scale": "O*NET level divided by 7",
            "generated_from_local_raw_files": True,
            "sources": [
                {
                    "label": "O*NET 31.0 Database",
                    "url": "https://www.onetcenter.org/database.html",
                    "license": "CC BY 4.0",
                },
                {
                    "label": "BLS Occupational Projections and Worker Characteristics, 2025–35",
                    "url": "https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm",
                    "license": "U.S. government public data",
                },
            ],
        },
        "skills": skill_order.to_dict(orient="records"),
        "occupations": occ_records,
    }
    dashboard_json = json.dumps(payload, indent=2, ensure_ascii=False)
    (PROCESSED / "dashboard.json").write_text(dashboard_json, encoding="utf-8")
    (ROOT / "site" / "data.json").write_text(dashboard_json, encoding="utf-8")

    audit = {
        "raw": {
            "onet_occupations": int(len(occupations)),
            "onet_essential_level_rows": int(len(essential)),
            "onet_transferable_level_rows": int(len(transferable)),
            "crosswalk_rows": int(len(crosswalk)),
            "bls_pilot_rows": int(len(bls)),
        },
        "cleaning": {
            "selected_occupations": int(len(selected)),
            "skill_dimensions_per_occupation": 35,
            "selected_skill_rows": int(len(selected_skills)),
            "duplicate_selected_skill_rows_removed": duplicate_skill_rows,
            "suppressed_skill_estimates_retained_and_flagged": int(
                selected_skills["recommend_suppress"].fillna("N").eq("Y").sum()
            ),
            "not_relevant_skill_estimates_retained_and_flagged": int(
                selected_skills["not_relevant"].fillna("N").eq("Y").sum()
            ),
            "missing_job_zone": int(selected["job_zone"].isna().sum()),
            "missing_wage": int(selected["median_annual_wage"].isna().sum()),
            "missing_growth": int(selected["growth_pct"].isna().sum()),
            "missing_openings": int(selected["annual_openings_thousands"].isna().sum()),
            "crosswalk_coverage_pct": round(100 * len(selected) / len(bls), 1),
        },
    }
    (PROCESSED / "audit.json").write_text(json.dumps(audit, indent=2), encoding="utf-8")
    return audit


if __name__ == "__main__":
    print(json.dumps(build(), indent=2))
