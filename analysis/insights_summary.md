# Career Bridges — population-level findings

Computed by `analysis/insights.py` over 827,190 directed transitions among 910 occupations.
A *skill to raise* is a skill whose required O*NET level rises by at least one level.

## 1. Most direct moves require several new skills
- Median: 5.0 skills to raise (quartiles [1.0, 5.0, 9.0]).
- Share of moves needing 0 / 1–3 / 4–7 / 8+ skills: 17.3%, 23.5%, 24.8%, 34.5%.

## 2. A handful of skills block most transitions
- Operation and Control: needed in 29.7% of moves; the largest jump in 10.7%.
- Science: needed in 29.3% of moves; the largest jump in 14.2%.
- Troubleshooting: needed in 28.6% of moves; the largest jump in 2.0%.
- Operations Analysis: needed in 27.7% of moves; the largest jump in 6.5%.
- Equipment Maintenance: needed in 27.0% of moves; the largest jump in 6.1%.

## 3. Direction matters
- 79.3% of occupation pairs differ by 3+ skills depending on direction (58.5% by 6+).
- Example among O*NET-related occupations: Chefs and Head Cooks → Waiters and Waitresses needs 0 skills; Waiters and Waitresses → Chefs and Head Cooks needs 31.

## 4. Harder moves tend to pay more
- Median pay change of the target vs. the origin: -33.0% for 0 skills to raise, -9.2% for 4, -1.9% for 8, 95.7% for 12+.

## 5. Stepping-stone jobs: arithmetic vs. plausibility
- A stepping-stone never reduces the total learning (summed level increases add up across steps); it can only split the climb, usually with some detour.
- Without any plausibility rule, some occupation splits the climb into two smaller steps (neither step covering more than 70% of the needed climb) for 86.8% of sampled moves needing 3+ skills — a property of the geometry, not evidence.
- Requiring an O*NET Related Occupations link to both ends, 17.0% of such moves have any candidate; 8.4% (45,950 moves) have one that is not a long detour (at most 25% extra learning) and is shown.
- Of the stepping-stones shown: 70.7% split the climb into two smaller steps, 14.2% make the first step most of the climb, and 15.1% leave most of it for afterwards. Only 5.9% of all 3+-skill moves get a genuine two-smaller-steps route.
- Median extra learning from the detour: 15.3%. 31.8% of shown stepping-stones pay less than the starting occupation.
- Most frequent stepping-stones that genuinely split the climb: Management Analysts, Industrial Engineers, Aircraft Structure, Surfaces, Rigging, and Systems Assemblers, Molders, Shapers, and Casters, Except Metal and Plastic, Industrial Engineering Technologists and Technicians.

Implication for the design: a stepping-stone is a claim to check, not a shortcut. The dashboard shows one when O*NET links it to both ends and it is not a long detour, keeps the number of skills to learn unchanged, and says plainly whether it splits the climb or front-loads it.
