# Literature review (draft for the final report)

Bibliographic details below were checked against the publisher or an index (DOI, PubMed Central, dblp, RePEc) on 2026-11-30.

## 1. Public career-exploration tools

**CareerOneStop and mySkills myFuture.** CareerOneStop is the U.S. Department of Labor's (Employment and Training Administration) career site; mySkills myFuture is its transferable-skills tool. A user enters a current or previous job title and receives occupations that "rely on similar skills", ranked by a match built on O*NET data, with a side-by-side "compare skills" view for a chosen target [1, 2]. CareerOneStop's separate Skills Matcher asks users to rate themselves on a subset of 40 O*NET knowledge, skills and abilities [3].

These tools answer *which* occupations are similar, but leave three things to the user: (a) the match is a single score, so the user cannot see *why* a career is recommended or which skill gap dominates; (b) similarity is symmetric, although moving A → B can require very different learning than B → A; and (c) they do not show *how to get there* when the jump is large, for example through an intermediate job. Career Bridges keeps their starting point (a job title, O*NET data) and makes these three things visible: a directed per-skill gap, the biggest single jump of each move, and stepping-stone routes.

## 2. Research on skill-based job transitions

- **Dawson, Williams & Rizoiu (2021)** measure distances between occupations' skill sets from more than 8 million Australian job ads and build a job-transition recommender. They report that transitions are **asymmetric**: some moves are easier in one direction than the other [4]. Our directed gap, `max(0, next − current)`, follows the same idea with O*NET levels, and finding 3 on the findings page quantifies the asymmetry (79.3% of pairs differ by three or more skills depending on direction).
- **del Rio-Chanona et al. (2021)** model the labour market as an occupational mobility network built from observed transitions and show that the network structure itself constrains reallocation, raising unemployment by about 29% compared with unrestricted mobility [5]. This supports treating moves as paths on a network rather than as free jumps, and motivates our restriction of stepping-stones to O*NET Related Occupations.
- **Nesta, *Mapping Career Causeways* (Kanders, Djumalieva, Sleeman & Orlik, 2020)** compares more than 1,600 occupations on skills and work activities to recommend "viable" and "desirable" transitions for workers at risk of automation, with open code and data [6].
- **World Economic Forum & BCG, *Towards a Reskilling Revolution* (2018)** maps job-transition pathways for at-risk U.S. workers from about 50 million job postings, and reports that without reskilling only 2% of the most at-risk workers would have an optimal transition, while with reskilling 95% could find higher-wage work in growing job families [7].
- **Alabdulkareem et al. (2018)** cluster O*NET skills into social-cognitive and sensory-physical groups, tied to high- and low-wage occupations respectively, and argue that this is why moving from low- to high-wage work is hard [8]. Our finding 1 ("easy moves usually mean lower pay") is consistent with this.
- **Gathmann & Schönberg (2010)** show with task data that workers tend to move to occupations with similar task requirements, and that task-specific human capital explains a large share of wage growth [9]. This is the economic reason a skill-distance view of career moves is meaningful.

These studies work at the population level and output recommendations or statistics. Career Bridges uses the same kind of skill-distance reasoning, but for **one person's decision**: it shows the per-skill structure of a move, a route through a stepping-stone job, and which orderings of careers hold whatever the person's priorities are.

## 3. Visualization foundations

- **Shneiderman (1996)**, the visual information-seeking mantra "overview first, zoom and filter, then details-on-demand" [10]. The page follows it: career table, learning heatmap and rank-by-measure chart (overview) → selected career (zoom) → routes and per-skill plot with level examples (details on demand).
- **Rao & Card (1994), the Table Lens**, which merges symbolic and graphical representations in one table [11]. Our career and stepping-stone tables draw each column as a small graphic with the value written underneath.
- **Gratzl et al. (2013), LineUp**, which shows that a rank is only a summary of a multi-attribute relationship, and uses bars and slope graphs to compare alternative rankings [12]. We take the point one step further: since any weighting of pay, growth and openings would be our own choice, the page shows no ranking at all. Instead it ranks the careers on each measure separately and joins each career's ranks with a line, as in LineUp's slope graphs; where lines cross, the order depends on the user's own priorities.

## References

[1] U.S. Department of Labor, Employment and Training Administration. *mySkills myFuture*. CareerOneStop. https://www.myskillsmyfuture.org/ (methodology: https://www.myskillsmyfuture.org/skillstransferability/myskillsmyfuturemethodology.aspx)

[2] U.S. Department of Labor, Employment and Training Administration. *CareerOneStop*. https://www.careeronestop.org/

[3] CareerOneStop. *Skills Matcher: help*. https://www.careeronestop.org/Toolkit/Skills/skills-matcher-help.aspx

[4] Dawson, N., Williams, M.-A., & Rizoiu, M.-A. (2021). Skill-driven recommendations for job transition pathways. *PLOS ONE*, 16(8), e0254722. https://doi.org/10.1371/journal.pone.0254722

[5] del Rio-Chanona, R. M., Mealy, P., Beguerisse-Díaz, M., Lafond, F., & Farmer, J. D. (2021). Occupational mobility and automation: a data-driven network model. *Journal of the Royal Society Interface*, 18(174), 20200898. https://doi.org/10.1098/rsif.2020.0898

[6] Kanders, K., Djumalieva, J., Sleeman, C., & Orlik, J. (2020). *Mapping Career Causeways: Supporting workers at risk*. London: Nesta. https://www.nesta.org.uk/report/mapping-career-causeways-supporting-workers-risk/

[7] World Economic Forum & Boston Consulting Group (2018). *Towards a Reskilling Revolution: A Future of Jobs for All*. Geneva: World Economic Forum. https://www3.weforum.org/docs/WEF_Towards_a_Reskilling_Revolution.pdf

[8] Alabdulkareem, A., Frank, M. R., Sun, L., AlShebli, B., Hidalgo, C., & Rahwan, I. (2018). Unpacking the polarization of workplace skills. *Science Advances*, 4(7), eaao6030. https://doi.org/10.1126/sciadv.aao6030

[9] Gathmann, C., & Schönberg, U. (2010). How general is human capital? A task-based approach. *Journal of Labor Economics*, 28(1), 1–49. https://doi.org/10.1086/649786

[10] Shneiderman, B. (1996). The eyes have it: a task by data type taxonomy for information visualizations. In *Proceedings of the IEEE Symposium on Visual Languages*, 336–343. https://doi.org/10.1109/VL.1996.545307

[11] Rao, R., & Card, S. K. (1994). The Table Lens: merging graphical and symbolic representations in an interactive focus+context visualization for tabular information. In *Proceedings of CHI '94*, 318–322. https://doi.org/10.1145/191666.191776

[12] Gratzl, S., Lex, A., Gehlenborg, N., Pfister, H., & Streit, M. (2013). LineUp: Visual analysis of multi-attribute rankings. *IEEE Transactions on Visualization and Computer Graphics*, 19(12), 2277–2286. https://doi.org/10.1109/TVCG.2013.173

Data sources (cite in the data section): O*NET 31.0 Database, U.S. Department of Labor/Employment and Training Administration, CC BY 4.0; U.S. Bureau of Labor Statistics, Employment Projections 2025–35.
