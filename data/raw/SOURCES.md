# Raw data sources

All source data are stored locally. The build process treats this directory as read-only and writes derived files to `../processed/`.

## O*NET 31.0

- Official landing page: https://www.onetcenter.org/database.html
- Download: https://www.onetcenter.org/dl_files/database/db_31_0_excel.zip
- Local file: `onet_31_0_excel.zip`
- Release: August 2026
- License: CC BY 4.0
- Extracted workbooks used by the pilot: Occupation Data, Essential Skills, Transferable Skills, Job Zones, Related Occupations, Content Model Reference.

## O*NET-SOC 2019 to 2018 SOC crosswalk

- Official page: https://www.onetcenter.org/taxonomy/2019/soc.html
- Local file: `onet_2019_to_soc_2018_crosswalk.xlsx`
- Purpose: join O*NET occupation identifiers to BLS 2018 SOC identifiers without fuzzy title matching.

## BLS Occupational Projections and Worker Characteristics

- Official table: https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm
- Official full workbook: https://www.bls.gov/emp/ind-occ-matrix/occupation.xlsx
- Projection period: 2025–2035
- Released: August 27, 2026
- Local full workbook: `bls_2025_2035_occupation.xlsx`
- Accessed: November 28, 2026

The workbook contains the complete BLS occupational tables. Table 1.2 contains 831 line-item occupations plus summary rows. The earlier file `bls_2025_2035_selected_occupations.csv` is retained only as a pilot artifact and must not be used for the full release.

## BLS O*NET-SOC to National Employment Matrix crosswalk

- Official page: https://www.bls.gov/emp/data/occupational-data.htm
- Official download: https://www.bls.gov/emp/classifications-crosswalks/nem-onet-to-soc-crosswalk.xlsx
- Local file: `bls_nem_onet_to_soc_crosswalk.xlsx`
- Release date shown in workbook: August 27, 2026
- Accessed: November 28, 2026
- Purpose: map O*NET-SOC occupations to the BLS National Employment Matrix codes used by Table 1.2.
