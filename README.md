# Career Bridges — final project prototype

这是根据 final project abstract 完成的本地初版。核心交付包括：

- 页面分三步（顶部步骤条，状态保存在网址里，可后退、刷新、分享）：① 你的情况与要考虑的职业 → ② 比较职业 → ③ 路线与技能。
- 推荐卡片随阶段切换：还没选职业时推荐“与你现在职业相关的”，选了以后推荐“与你所选职业相似的”（都来自 O*NET 相关职业，写明依据，可手动切换）；浏览面板可从你的职业或任一已选职业出发。
- 选职业时可展开"浏览相似职业"（O*NET 相关职业按行业分组，只列名字；点开看职业描述，可加入比较或"以它为起点"继续探索，顶部面包屑可回退）→ 三层联动视图：① 可视化对比表（技能数、工资相对你、增长相对平均、岗位数、学历阶梯；点列标题排序）→ “要学什么”热力图（各职业 × 6 类 O*NET 技能，外加最大单项提升）→ 排名敏感度图（权重写明）→ ② 路线（两条地铁线路式路线：直接转 vs 一个过渡工作；下方是全部过渡工作的可视化对比表：在路上的位置、多学多少、中途工资、入行需要，可排序，点一行即画出它的路线）→ ③ 踏脚石图（逐项技能，按 O*NET 技能类别分组；下方说明框用 O*NET 等级例句解释差距的实际含义）；
- 过渡工作只从 O*NET Related Occupations 中同时与起点和目标相关的职业里选取；大步不隐藏，只排除绕路多学超过 25% 的；路线视图说明学习量如何在两步间分配；
- 样例（Try a sample: IT help desk，Computer User Support Specialists）覆盖五种结果：两小步、第一步占大部分、大部分在第二步、没有好的过渡路线、不用学新技能；
- `site/findings.html`：对 910 个职业之间全部 827,190 个有向转换的整体分析与发现（`analysis/insights.py`）；
- Python 参考模型与测试（`analysis/career_model.py`、`tests/`），只用标准库；
- O*NET 31.0、官方 SOC crosswalk 与 BLS 2025–2035 全国职业数据；
- 可搜索的完整 dashboard 职业库和明确的缺失数据状态；
- 分步骤展示数据盘点、清理合并和技能质量处理的 Jupyter notebooks；
- 技术方法、公式、设计原则和限制说明。

## 目录

```text
career-bridges-final/
├── data/raw/          官方原始文件与来源说明
├── data/processed/    构建生成的 CSV / JSON / audit
├── notebooks/         数据清理 walkthrough
├── scripts/           可重复构建脚本（enrich_dashboard_data.py：加入 O*NET 等级锚点和相关职业）
├── analysis/          Python 参考模型与整体分析（career_model.py、insights.py → insights.json / insights_summary.md）
├── tests/             模型测试（unittest，可用 pytest 运行）
├── site/              本地交互式项目（index.html 主工具，findings.html 整体发现）
├── docs/              技术方法
└── qa/                QA 截图与检查结果
```

## 本地运行

只运行网页、分析和测试不需要安装任何依赖（Python 3.10+ 标准库即可）。重新运行数据清理 notebook 时才需要安装依赖：

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

依次打开或运行数据 notebooks，可查看完整的数据处理过程：

```bash
jupyter lab notebooks/01_full_data_inventory.ipynb
jupyter lab notebooks/02_clean_and_join.ipynb
jupyter lab notebooks/03_skill_profiles.ipynb
```

notebook 生成数据后，补充 O*NET 锚点与相关职业，再生成整体分析：

```bash
python3 scripts/enrich_dashboard_data.py
python3 analysis/insights.py          # 约 2 秒
python3 -m unittest discover -s tests -v
```

启动项目：

```bash
python -m http.server 8000
```

然后访问 `http://localhost:8000/site/`（主工具）和 `http://localhost:8000/site/findings.html`（整体发现）。不要直接双击 `site/index.html`，因为浏览器通常会阻止本地页面读取 `data.json`。

## 当前数据规则

界面使用已经通过 QA 的 O*NET–BLS 职业库。所有库内职业都可以搜索和查看已有市场信息；缺失值显示为 `Data not provided`，不会被当作 0，也不会进入依赖该字段的排名。技能画像完整的职业可以参与直接路径和桥接路径计算；技能画像不完整的职业标记为 `Market data only`，保留市场信息但不估算转职路径。多个 O*NET 职业共享同一项 BLS 统计时，职业信息卡会说明统计数据实际覆盖的较大职业组。

## 输入设计原则

输入区只收集系统查不到、只有用户知道的事实；凡是取舍，都交给下方视图呈现，不让用户先填一个模糊的数值，再据此删除选项。

因此输入只有四项：

1. 当前职业；
2. 考虑的职业（可从系统建议中选择）；
3. 当前年薪（用 BLS 全国中位数预填）；
4. 最低可接受年薪，包括过渡工作期间。这是唯一由用户设定的底线，只用于标注路线，不会删除路线。

已删除的输入及去向：

- 技能学习程度、技能阈值：改为在路线、散点图和矩阵中显示“需要提升几项技能”（所需等级至少提高 1 个 O*NET 等级的技能数）；
- 教育上限、Job Zone：改为在每个职业节点上显示 BLS 典型入职学历、相关工作经验和在职培训；
- 是否接受过渡工作：直接路线和桥接路线始终并排比较；
- 技能匹配与市场机会的权重：不再设综合评分，用户点击对比表的列标题，按自己最在乎的一项排序。

不询问用户学历。原因是 BLS 只记录学历层级、不记录专业，系统据此判断“你已满足学历要求”可能误导；用户看到职业的典型学历即可自行比较。

BLS 的工作经验和在职培训字段中，“None” 是有效类别（通常不需要）。清理 notebook 会保留它，不把它当作缺失值。

详细公式与设计依据见 [`docs/technical-method.md`](docs/technical-method.md)，原始数据来源见 [`data/raw/SOURCES.md`](data/raw/SOURCES.md)。
