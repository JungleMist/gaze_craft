## 内部 A/B/C 数据契约

嵌套案例的 `aoi_snapshots` 带可选 `case_page`，取值为 `overview`、`guide`、`policies` 或 `details`；`case-page` 事件记录切换的 `from` 和 `to`。AOI 按当时页面映射，切换边界后等待该页的新样本；目标只应出现在 `details`。分析 JSON 按栏目导出独立热图，`grid.case_page` 标识栏目；实验报告 JSON 在每次尝试中记录 `case_page_path`。未带该字段的旧会话沿用单页分析。

内部主持台使用会话 1.1。新增 round（A0、B0、retest）、version_sha256、完整布局 token 与 task_order。复测 cohort 为 internal-retest。M1–M3 是跨轮固定匿名代号。清单记录会话文件名、SHA-256、状态和冻结证据；原始 JSON 与清单一同保存。冻结后的复测输入会被优化器拒绝。TEST ONLY 单独建清单。源码版本和排程见[中文实验手册](../docs/Internal_ABC_Experiment.md)。

下文的 1.0 字段与 A 版例子描述历史开发数据。两轮搜索分别以 A 和冻结 B 为基线；每轮按成员和任务选取最早可用的眼动尝试，任务正确率另按最早提交或放弃计算。模型默认加载已校验的 Foveacast 3s；显式 --heuristic 使用基线。

# 实验数据接口

当前所有会话标记为 `cohort=development`，布局 `version=A`。没有正式分组、B/C 版或研究效果数据。

- 完整 JSON：`SessionRecord`，含样本、行为、AOI、所有验证尝试、任务和问卷。
- JSONL：每行一次任务**尝试**，包含中止/放弃记录；`task_id` 是语义任务名，`attempt_id` 是独立尝试 ID。
- CSV：每行一次预测回调，包含 calibration/validation/task 阶段、有效性和原因；其中 `task_id` 是语义任务名，`attempt_id` 用于精确关联重试；AOI 与行为事件使用相同关联字段。
- 共同包含 `source`、`participant_id`、`session_id`、`page_id`、`version`。测试替身文件带 `TEST_ONLY_` 前缀及 `source=test-double`，分析时必须排除。

时间以会话开始时的 performance.now 为零点，单位 ms；created_at/consent_at 为 ISO 墙钟。任务 completion_time_ms 排除标签页暂停时间，ended_at_ms-started_at_ms 保留总墙钟时长。JSONL 的校准误差取该次任务开始前最近一次验证。

坐标是 viewport CSS 像素：文档坐标 = (x+scroll_x, y+scroll_y)，不得再乘 DPR。AOI 的 x/y 也使用 viewport CSS 像素，并有独立时间及滚动快照；task 记录含该次尝试的 viewport 和 DPR。凝视停留和热图采用下述版本化分析；不计算 fixation TTFF。

无效样本不静默删除：null 记 tracking-lost，非有限分量转 null 并记 non-finite，越界坐标保留原值并记 out-of-bounds。valid_gaze_ratio 的分母是预测回调数，不是预期帧数；无回调的停顿不会进入分母。独立验证每点舍弃前 500ms，剩余 1500ms 使用所有有效点的欧氏距离均值，整体误差按有效样本数加权；每点至少五个有效样本才能通过。中止的验证不作为已完成验证追加，但相关样本与事件仍留在完整 JSON。

主观题：ease/clarity/satisfaction 越高越正向；distraction 越高表示干扰越大，不能不经反向处理就与其他题直接相加。开放反馈选填，最长 3000 字。

数据留存/删除：本页内存，不使用应用级 localStorage/IndexedDB 保存会话；下载后的文件由参与者/研究者自行保管，页面清空无法删除已下载文件。WebGazer 的跨会话模型保存被关闭，启动/重校准/退出时清除其模型数据。

## 派生分析契约（analysis_schema_version=1.0）

输入仍为原始 `SessionRecord` 1.0，原始 JSON/CSV 不加派生字段。只分析 `tasks` 中已有结束记录的尝试，使用 `phase=task` 与相同 `attempt_id` 关联样本。方法版本 `gaze-time-v1` 与完整参数记录在每份分析中。分析 JSON 独立保存来源、会话/参与者、页面/版本、设计 token、每次尝试、清洗审计、全程热图网格。任务 JSONL 追加 `gaze_analysis={method_version, config, quality, aoi_metrics}`，原有任务字段保持。

### 清洗与时间

`audit` 每条记录包含 `raw_index`（原始 `samples` 下标）、`accepted` 与所有 `reasons`：失效标记、坐标非有限/越界、无效滚动、任务关联不一致、任务时间外、非递增时间或暂停。保持输入顺序，重复/倒序点作为断点。完全无回调时段没有伪造的失效样本。

从 pause/resume 事件重建 `active_ranges`；末尾未恢复的暂停在任务结束处闭合。事件顺序、任务范围或暂停总量不一致时 `temporal_available=false`，时间指标不可用。控制器记录事件前后独立读时钟，因此允许总量核对有 5ms 记账误差；已知暂停却缺事件时不重建。不会按暂停总量猜测其位置。

只有相邻两点均有效、间隔 `0<Δt≤250ms`、处在同一活动区间时生成 `intervals`。采用前一点文档坐标的零阶保持；不插值，不向首个样本之前或最后样本之后外推。每段记录起止、活动起点、原始及下一样本索引、AOI 和原始快照下标；在快照时间切段。

| 字段 | 定义 |
| --- | --- |
| `raw_valid_ratio` | 原始 valid=true 回调数 / 任务回调数；无样本为 null |
| `cleaned_valid_ratio` | 清洗后有效点数 / 任务回调数；无样本为 null |
| `observed_ms` | 有相邻有效样本支持的区间时长之和 |
| `time_coverage` | observed_ms / 重建的活动时长；零时长或无法重建为 null |
| `unobserved_ms` | 活动时长减 observed_ms，含失效、断档和不支持的首尾；无法重建为 null |
| `long_gap_ms` | 同一活动区间内，时间顺序可靠的相邻回调间隔超过阈值的总时长，是未覆盖时间的一部分 |
| `unmapped_ms` | 有效区间中缺少可用历史 AOI 快照的时间 |
| `unassigned_ms` | 有快照但未命中任何区域的有效时间 |
| `validation` | 任务开始前最近一次已结束的独立验证，不使用后来重新校准的结果 |

`eligible_for_comparison` 要求真实 WebGazer 来源、时间可重建、任务前验证通过、时间覆盖 ≥70%、AOI 映射完整且所用快照均包含非零尺寸目标 AOI。所有未合格原因保存于 `reasons`，数值仍保留。合格是开发分析门槛，不是定位准确性或研究效度保证。测试替身只能用于软件检查，始终以 test-only 排除。

### AOI

按各自 scroll 将凝视与快照转为文档坐标，选择同一次尝试中不晚于当前区间的最新快照，不借用未来快照。已记录但不可用的新快照会阻断旧几何的使用，直至下一个可用快照；该时段计为未映射。矩形左/上边界包含，右/下边界排除。重叠时按最小面积独占；等面积按 ID 字符顺序打破平局。

`aoi_metrics`：`aoi_id`、`is_target`、`first_hit_ms`、`dwell_ms`、`share`、`first_1s`、`first_3s`。first_hit 是排除暂停后首次有正时长区间支持的命中时间，未命中为 null；不将单个孤立点称为 fixation。share 分母为所有 observed_ms，包含未命中和未映射时间，零分母为 null。每个早期窗口包含实际 `duration_ms`（任务不足窗口时取较短活动时长）、`observed_ms`、`coverage`、`dwell_ms` 和 `share`。

守恒：各 AOI dwell 之和 + unassigned_ms + unmapped_ms = observed_ms。任务完成/正确性和 end_reason 与每次尝试一起保存；任务失败不会自动抹去其探索性凝视记录。

### 热图与导出

`HeatmapGrid` 使用时间加权直方图和可分离高斯卷积：σ=60 CSS px、截断半径 3σ、基础步长 8px。边界截断后对整图总质量归一化为 1；没有有效权重时全零。它展示相对时间分布，不表示毫秒数。边缘核会被截断；不同文档范围、覆盖时间和布局的图不能仅凭色块做效果判断。

网格输出 `bounds`、行列数、实际 `step_px`、核参数、`total_weight_ms`、固定 `color_max_density` 和按行展开的 `values`。原点为文档 (0,0)，范围覆盖已记录视口/AOI；未滚动到的页面范围不能推断。超过 100 万单元或单边 8192 单元时提高步长，σ 保持 CSS px 大小不变，实际步长和单边预算随配置导出。图中颜色使用质量 / step_px² 的密度，固定上限 0.00005 / CSS px²，不逐图拉伸。跨 JS 运行时的数学函数可能存在浮点末位差异，比较网格应采用数值容差。

AOI 轮廓表示所选快照；布局变化时不把单个快照冒充全程布局。首 1/3 秒窗口按活动时间切分并截取跨窗口的区间权重。分析 JSON 保存全程网格及可重算其他窗口的 intervals；当前 PNG 保存所选窗口、轮廓时间、来源、会话、任务和尝试及图例。AOI CSV 每行一个尝试的一个语义 AOI，包含来源、任务结果、质量与完整参数。所有测试文件保留 TEST_ONLY_ 前缀。CSV 对以公式操作符开头的文本标识加前导单引号，防止表格软件解释为公式；数值坐标（包括负值）与原始 JSON 不受影响。

当前不做 fixation 检测、跨参与者汇总或分组推断。显著性模型评分只用于下文的候选排序，不进入眼动分析。σ、250ms 和 70% 均为需要真人 pilot 校验并在正式评价前冻结的初值。

## 候选优化契约（bundle_schema_version=1.0）

优化器输入为开发队列的原始 `SessionRecord` 1.0（可附研究者人工编码的反馈 `[{session_id, task_id|null, code: 'location-hard'|'distracting'}]`），方法版本 `token-search-v1`，参数全部来自 `configs/optimizer.ts` 并完整写入输出。

- **尝试筛选**：同页面、`cohort=development`、`version=A`、已知任务且 `eligible_for_comparison`。被排除的尝试连同全部原因写入 `inputs.excluded`。`test-double` 只有在 `--allow-test-only` 时才被接受，此时 `test_only=true`。
- **诊断**：每个任务至少 3 次可用尝试才判断。规则与阈值：目标首次有效命中中位数 >2000ms（未命中按最慢计入并注明次数）；目标首 3 秒份额中位数 <0.15；非目标 AOI 首 3 秒份额中位数最高者 >0.35；含放弃在内的正确率 <0.8；编码为 location-hard 的会话数 ≥2。等于阈值不触发。每条 `Finding` 带指标名、数值、阈值、比较方向、尝试数和会话 ID。
- **候选**：`LayoutTokens` 在 `DesignTokens` 上增加 `factsPlacement`（default/raised，保持在原栏目内）、`factEmphasis`（0–2）、`heroArtScale`（0.6/0.8/1）。原始 `SessionRecord.design_tokens` 结构不变。操作集为 reduce-hero、shrink-hero-art、reduce-title、emphasize-facts、raise-facts、increase-gap、switch-layout；每个候选组合 1–2 项、互不触及同一 token，确定性排序后最多 40 个。编辑代价 R 为各 token 在取值域内的索引距离 / 跨度，类别变化计 1。
- **约束**：每个视口（1366×768、390×844）分别检查，结果逐条保存，包括失败候选。硬约束任一失败即不评分，不删除记录。基线 A 也执行同样检查。
- **预测**：整页按宽 W、高 round(3W/4) 的 4:3 块、25% 重叠（超过 16 块时降到不低于 10%，仍超出则该候选记错误）分块，最后一块贴底；单块短页底部补背景色并在合并时屏蔽。每块归一后羽化合并，乘 `exp(−y/(1.5·视口高))`，在 8px 网格上归一为 1。首屏另以无纵深先验的单独网格报告“第一眼”份额，不计入 J。
- **评分**：网格单元按中心点独占归属最小 AOI（与凝视分析一致）。`A_t` 为任务目标 AOI 的预测质量，`area_normalized = A_t / 面积占比`；`D` 为 `distractor_aois`（默认 hero 的独占部分）质量；`J = Σ w_t·A_t − 0.5·D − 0.02·R`。Top-3 先按 J，再要求首个操作互不相同。仅基线与 Top-3 保存预测网格。
- **冻结**：`frozen_schema_version=1.0`，含页面、版本（A→B）、tokens、候选 ID、候选文件 SHA-256、完整追加式决定日志（采纳/拒绝必填理由，撤销保留为独立记录）。

预测网格是**模型预测注意力**，与真实凝视热图共用色阶但必须分开标注；未提供 ONNX 模型时来源为启发式 `baseline`。J 的提升不代表任务表现改善，候选必须经人工审核并在独立参与者上评估。
