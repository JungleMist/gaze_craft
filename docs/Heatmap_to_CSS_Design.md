# 注意力热图 → 候选 CSS：核心功能设计

## Context

GazeCraft 已实现采集 → 清洗 → 时间加权热图 → AOI 指标（`frontend/data/analysis.ts`、`heatmap.ts`，输出 `SessionAnalysis` / `HeatmapGrid` / `AoiMetrics`），但提案 §3.2-4/5、§4.3 的闭环后半段 **“诊断 → 受限 token 修改 → 模型评分 + 约束筛选 → Top-3 人工审核 → 冻结 B/C”** 尚无代码（`backend/README.md` 明确“只有实现真实功能时才创建模块”）。本设计给出该段的技术栈、模块边界、数据契约与代码框架，保持现有约束：真实眼动与模型预测分开标记、test-double 排除、仅用 development 队列、CSS px 坐标、不让 LLM 改写 HTML。

## 借鉴来源（联网调研）

| 来源 | 借鉴点 |
|---|---|
| [foveacast-training](https://github.com/khawkins98/foveacast-training) | UEyes 微调 MSI-Net ONNX：输入 `input (1,3,240,320)` RGB float32 0–255 NCHW，输出 `output (1,1,240,320)` ∈[0,1]；1s/3s/7s 三个变体；FP16 ≈57MB；MIT 代码 + CC BY 4.0 权重（须引用 Jiang et al. 2023） |
| [Foveacast](https://github.com/khawkins98/Foveacast) | 分层 model → pipeline(纯函数) → render → ui；**只有 model/ 导入 onnxruntime**，便于换后端 |
| [HotGaze](https://github.com/suryakosaraju/hotgaze) | 按命名区域输出 share / peak / rank，A/B 对同一区域给 delta；fast 模式（谱残差+对比度+中心偏置+F 型先验）作为无模型基线；版本化、确定性 JSON |
| [EyeFormer (UIST'24)](https://arxiv.org/pdf/2404.10163)、[GRIDS (CHI'20)](https://arxiv.org/abs/2001.02921) | 先满足硬约束再按目标元素预测注意力最大化选布局；本项目用有限 token 网格枚举替代 MILP（空间小，无需 Gurobi） |
| [@axe-core/playwright](https://npmjs.com/package/@axe-core/playwright) | `new AxeBuilder({page}).withRules(['color-contrast',...]).analyze()`；`incomplete` 也需人工审查 |
| [UEyes](https://github.com/YueJiang-nj/UEyes-CHI2023) | 模型训练数据来源与局限（多为西文 UI、自由浏览非任务驱动） |

## 技术栈（推荐）

- **全 TypeScript**，不引入 Python 服务：纯逻辑放 `frontend/optimizer/`（浏览器与 Node 共用、Vitest 覆盖），需要真实浏览器/模型的部分为 **Node 离线 CLI** 放 `backend/`（与提案目录一致）。
- 渲染与测量：**Playwright**（已有）——固定 viewport 1366×768 与 390×844、DPR=1 截图 + DOM 盒子；**@axe-core/playwright** 做对比度/可访问性检查。
- 显著性：**onnxruntime-node** + Foveacast 3s（主）/1s（首屏）FP16 模型；**sharp** 做截图缩放为 320×240 原始 RGB。模型不入库，`scripts/fetch-saliency-model.mjs` 下载到被忽略的 `models/` 并校验 SHA-256。
- 基线评分：自实现 HotGaze 式启发（中心偏置 + 局部对比度），无模型时也可跑测试。
- CLI 运行：新增 devDependency **tsx**（现有导入无 `.ts` 后缀，Node 原生 strip-types 无法解析）。
- 审核工作台：React 路由 `/optimizer`，实时渲染 `StimulusPage` 候选（不是看截图），复用 `heatColor` / 画布叠加；状态放控制器。

## 数据流

```text
SessionRecord[] ─analyzeSession()─▶ SessionAnalysis[] (已有)
        │                                   │ 仅 cohort=development, source≠test-double, eligible_for_comparison
        ▼                                   ▼
FeedbackRecord(研究者编码标签)  ──▶ diagnose() ──▶ Finding[] (带证据、阈值)
                                            ▼
                         generateCandidates(base tokens, findings, ops) ──▶ Candidate[] (20–40, 去重)
                                            ▼   [Node CLI / Playwright]
                 render /render/:pageId?tokens=…  →  截图 + AOI 盒子 + 文本裁切/焦点/DOM 顺序 + axe
                                            ▼
                    checkConstraints() 硬约束（失败保留原因，不删除）
                                            ▼
             saliency.predict() → toGrid() → scoreCandidate(): A_t, A_t/面积, D, R, J
                                            ▼
                      rankTopK(多样性) ──▶ CandidateBundle JSON (+PNG)
                                            ▼   [浏览器 /optimizer]
                 审核：采纳/拒绝/撤销 + 理由 ──▶ DecisionLog + 冻结 tokens (B_tokens.json)
```

## 目录与关键文件

```text
configs/
  optimizer.ts            # 诊断阈值、操作取值域、权重 w_t/λ1/λ2、viewport、method_version（pilot 后冻结）
frontend/
  data/types.ts           # 扩展 DesignTokens（见下），version 后续扩为 'A'|'B'|'C'
  pages/StimulusPage.tsx  # 新增可选 tokens prop + 新 CSS 变量；data-version 取自 props
  optimizer/              # 纯函数，无 DOM/ORT 依赖
    types.ts              # Finding / Operation / Candidate / Measurement / Score / Bundle / Decision
    diagnosis.ts          # SessionAnalysis[] → Finding[]
    operations.ts         # 有限操作集 + 取值域 + 理由模板
    generate.ts           # 组合枚举、去重、编辑代价
    constraints.ts        # Measurement → ConstraintResult[]
    scoring.ts            # SaliencyGrid × AOI → A_t, D, R, J
    rank.ts               # 硬约束过滤 + J 排序 + 多样性 Top-K
    bundle.ts             # 序列化/解析/校验（schema 1.0）
    controller.ts         # 审核状态机（采纳/拒绝/撤销/冻结），供 Workbench 使用
    Workbench.tsx         # /optimizer 审核界面
    RenderRoute.tsx       # /render/:pageId?tokens= 无壳渲染（仅给 Playwright 与预览 iframe）
backend/
  capture/measure.ts      # Playwright：打开渲染路由，截图 + 测量 + axe
  saliency/model.ts       # 唯一导入 onnxruntime-node 的文件
  saliency/pipeline.ts    # RGB→NCHW 张量；输出 240×320→CSS px 网格、sum-one 归一化
  saliency/baseline.ts    # 中心偏置+对比度基线
  optimizer/cli.ts        # npm run optimize -- --page event --analyses a.json b.json --out out/
scripts/fetch-saliency-model.mjs
tests/optimizer.*.test.ts, tests/e2e/optimizer.spec.ts
```

## 设计 token 扩展（操作只能改这些）

现有 `DesignTokens { titleSize; gap; heroHeight; informationLayout }` 扩展为受限枚举/离散值：

```ts
export interface DesignTokens {
  titleSize: number;                       // 40|48|56|64
  gap: number;                             // 16|20|24|28|32
  heroHeight: number;                      // 200..350 step 40
  informationLayout: 'columns' | 'stack';
  factsPlacement: 'after-hero' | 'in-hero' | 'aside-top';   // 新：信息块位置
  targetEmphasis: 0 | 1 | 2;               // 新：目标字号/字重/强调底色等级（底色取 Design_Contract 的 #dbea7d）
  heroArtScale: 0.6 | 0.8 | 1;             // 新：装饰海报图比例（干扰源）
}
```

`StimulusPage` 以 CSS 变量 / class 呈现，**不改文案与 DOM 语义顺序**（`factsPlacement` 通过 grid `order` 以外的结构插槽实现，避免焦点顺序与视觉顺序不一致——由约束检查兜底）。

## 代码框架

### `frontend/optimizer/types.ts`
```ts
import type { DesignTokens, PageId } from '../data/types';

export type FindingKind = 'target-slow-discovery' | 'target-missed-early' | 'distractor-early-capture' | 'task-error' | 'feedback-location-hard';
export interface Evidence { metric: string; value: number | null; threshold: number; n_attempts: number; session_ids: string[]; }
export interface Finding { kind: FindingKind; task_id: string; target_aoi: string; competitor_aoi: string | null; evidence: Evidence[]; }

export type OperationId = 'reduce-hero' | 'shrink-hero-art' | 'emphasize-target' | 'move-facts-up' | 'increase-gap' | 'reduce-title' | 'switch-layout';
export interface Operation {
  id: OperationId;
  addresses: FindingKind[];
  apply(tokens: DesignTokens, f: Finding): DesignTokens[];   // 返回取值域内的 1..n 个变体
  rationale(f: Finding): string;
}
export interface Candidate { id: string; page_id: PageId; tokens: DesignTokens; operations: OperationId[]; finding_refs: number[]; edit_cost: number; rationale: string[]; }

export interface Box { id: string; x: number; y: number; width: number; height: number; }
export interface Measurement {
  candidate_id: string; viewport: [number, number]; document: [number, number];
  aois: Box[]; clipped_ids: string[]; tab_order: string[]; dom_order: string[];
  axe: { violations: { id: string; targets: string[] }[]; incomplete: { id: string; targets: string[] }[] };
  screenshot_path: string;
}
export interface ConstraintResult { id: string; hard: boolean; passed: boolean; detail: string; }

export interface SaliencyGrid { source: 'model' | 'baseline'; model: ModelProvenance | null; columns: number; rows: number; step_px: number; values: number[]; /* sum-one, CSS px 文档坐标 */ }
export interface ModelProvenance { name: 'foveacast-msi-net-ueyes'; variant: '1s' | '3s' | '7s'; precision: 'fp16' | 'fp32' | 'int8'; sha256: string; license: string; }
export interface TaskScore { task_id: string; target_aoi: string; attention: number; area_fraction: number; area_normalized: number; }
export interface CandidateScore { tasks: TaskScore[]; distraction: number; edit_cost: number; objective: number; }

export interface EvaluatedCandidate extends Candidate { measurements: Measurement[]; constraints: ConstraintResult[]; feasible: boolean; score: CandidateScore | null; predicted: SaliencyGrid | null; }
export interface CandidateBundle {
  bundle_schema_version: '1.0'; method_version: 'token-search-v1'; created_at: string;
  page_id: PageId; base_version: 'A' | 'B'; base_tokens: DesignTokens;
  inputs: { session_ids: string[]; analysis_method_version: string; excluded: { session_id: string; reason: string }[] };
  config: OptimizerConfig; findings: Finding[]; candidates: EvaluatedCandidate[]; top: string[];
  labels: { predicted: '模型预测注意力（非真实眼动）'; observed: '开发队列真实眼动' };
}
export interface Decision { candidate_id: string; action: 'accept' | 'reject' | 'undo'; reason: string; at: string; }
```

### `diagnosis.ts`（证据不足就不出 Finding）
```ts
export function diagnose(analyses: SessionAnalysis[], page: PageDefinition, cfg = optimizerConfig.diagnosis): { findings: Finding[]; excluded: Excluded[] } {
  const { usable, excluded } = selectAttempts(analyses);          // development、非 test-double、eligible_for_comparison
  return { excluded, findings: page.tasks.flatMap(task => {
    const attempts = usable.filter(a => a.task.task_id === task.id);
    if (attempts.length < cfg.min_attempts) return [];
    const target = (a: AttemptAnalysis) => a.aoi_metrics.find(m => m.aoi_id === task.targetAoi)!;
    const out: Finding[] = [];
    const firstHit = median(attempts.map(a => target(a).first_hit_ms));
    if (firstHit !== null && firstHit > cfg.slow_first_hit_ms) out.push(finding('target-slow-discovery', task, null, [ev('median_first_hit_ms', firstHit, cfg.slow_first_hit_ms, attempts)]));
    const share3 = median(attempts.map(a => target(a).first_3s.share));
    if (share3 !== null && share3 < cfg.min_target_share_3s) out.push(finding('target-missed-early', task, null, [ev('median_target_share_3s', share3, cfg.min_target_share_3s, attempts)]));
    const competitor = topCompetitor(attempts, task.targetAoi);   // 首 3s 非目标 share 中位数最高者
    if (competitor && competitor.share > cfg.max_competitor_share_3s) out.push(finding('distractor-early-capture', task, competitor.id, [ev(`median_${competitor.id}_share_3s`, competitor.share, cfg.max_competitor_share_3s, attempts)]));
    // task-error: 正确率；feedback-location-hard: 来自研究者人工编码标签（不做自动 NLP）
    return out;
  }) };
}
```

### `operations.ts` / `generate.ts`
```ts
export const operations: Operation[] = [
  { id: 'reduce-hero', addresses: ['distractor-early-capture', 'target-slow-discovery'],
    apply: t => stepDown(t, 'heroHeight', optimizerConfig.domain.heroHeight), rationale: f => `${f.competitor_aoi ?? 'hero'} 首 3 秒占比高，降低首屏高度使 ${f.target_aoi} 上移` },
  { id: 'emphasize-target', addresses: ['target-missed-early', 'target-slow-discovery'],
    apply: t => stepUp(t, 'targetEmphasis', [0, 1, 2]), rationale: f => `提高 ${f.target_aoi} 的字重/底色等级` },
  // shrink-hero-art, move-facts-up, increase-gap, reduce-title, switch-layout …
];

export function generateCandidates(base: DesignTokens, findings: Finding[], cfg = optimizerConfig.search): Candidate[] {
  const applicable = findings.flatMap((f, i) => operations.filter(op => op.addresses.includes(f.kind)).map(op => ({ op, f, i })));
  const seen = new Map<string, Candidate>();
  for (const combo of combinations(applicable, 1, cfg.max_ops_per_candidate)) {   // 确定性顺序，k≤2
    for (const tokens of applyAll(base, combo)) {
      const key = stableKey(tokens);
      if (key === stableKey(base) || seen.has(key)) continue;
      seen.set(key, { id: `cand-${hash(key)}`, page_id: …, tokens, operations: combo.map(c => c.op.id), finding_refs: combo.map(c => c.i),
        edit_cost: editCost(base, tokens, cfg.domain), rationale: combo.map(c => c.op.rationale(c.f)) });
    }
  }
  return [...seen.values()].slice(0, cfg.max_candidates);   // 20–40
}
```

### `constraints.ts`（硬约束 ≥3，提案 DoD-4）
```ts
export function checkConstraints(m: Measurement, base: Measurement, page: PageDefinition): ConstraintResult[] {
  return [
    within('aoi-in-document', m),                         // AOI 非零尺寸且在文档范围内
    noOverlap('aoi-no-overlap', m.aois),                   // 语义 AOI 两两不相交
    { id: 'no-text-clipping', hard: true, passed: m.clipped_ids.length === 0, detail: m.clipped_ids.join(',') },
    sameOrder('dom-order-preserved', m.dom_order, base.dom_order),
    sameOrder('tab-order-preserved', m.tab_order, base.tab_order),
    { id: 'axe-contrast', hard: true, passed: !m.axe.violations.some(v => v.id === 'color-contrast'), detail: … },
    minSize('cta-44px', m.aois, 'cta', 44),
    targetAboveFold('targets-above-fold', m, page.tasks),  // 软约束：仅报告
    sizeBudget('target-area-budget', m, base),             // 抑制“把目标做大刷分”的面积偏差
  ];
}
```

### `scoring.ts`（提案 §4.3 公式）
```ts
// J(v) = Σ_t w_t·A_t(v) − λ1·D(v) − λ2·R(v)，P_v 为 sum-one 网格，盒子用文档 CSS px
export function scoreCandidate(grid: SaliencyGrid, m: Measurement, page: PageDefinition, editCost: number, w = optimizerConfig.weights): CandidateScore {
  const total = m.document[0] * m.document[1];
  const tasks = page.tasks.map(t => { const box = m.aois.find(a => a.id === t.targetAoi)!; const attention = massInBox(grid, box);
    const area_fraction = (box.width * box.height) / total; return { task_id: t.id, target_aoi: t.targetAoi, attention, area_fraction, area_normalized: attention / area_fraction }; });
  const taskIds = new Set(page.tasks.map(t => t.targetAoi));
  const distraction = Math.max(0, ...m.aois.filter(a => !taskIds.has(a.id) && w.distractor_ids.includes(a.id)).map(a => massInBox(grid, a)));
  const objective = tasks.reduce((s, t) => s + (w.task[t.task_id] ?? 1) * t.attention, 0) - w.lambda_distraction * distraction - w.lambda_edit * editCost;
  return { tasks, distraction, edit_cost: editCost, objective };
}
```
`massInBox` 采用左/上含、右/下不含，与 `analysis.ts` 的 AOI 规则一致。

### `backend/saliency/model.ts` 与 `pipeline.ts`
```ts
// model.ts — 唯一导入 onnxruntime-node 的文件
export interface SaliencyModel { provenance: ModelProvenance; predict(rgb: RgbImage): Promise<Float32Array /* 240*320, [0,1] */>; }
export async function loadFoveacast(path: string, variant: '1s' | '3s'): Promise<SaliencyModel> {
  const session = await ort.InferenceSession.create(path);
  return { provenance: { …, sha256: await sha256File(path) }, async predict(rgb) {
    const out = await session.run({ input: new ort.Tensor('float32', toNchw(rgb), [1, 3, 240, 320]) });
    return out.output.data as Float32Array; } };
}
// pipeline.ts — 纯函数
export function toNchw(rgb: RgbImage): Float32Array;                       // HWC uint8 → CHW float32，保持 0–255
export function toDocumentGrid(map: Float32Array, viewport: [number, number], stepPx: number): SaliencyGrid; // 双线性上采样 + sum-one
```
截图 16:9 直接缩放到 4:3 与模型训练预处理一致，但会形变——在 bundle 中记录 `resize: 'stretch'`，作为已知限制。模型只预测**首屏视口**；整页以视口截图评分，不外推未滚动区域。

### `backend/optimizer/cli.ts`
```ts
const analyses = files.map(f => analyzeSession(parseSessionJson(read(f))));   // 复用已有导入+分析
const { findings, excluded } = diagnose(analyses, pages[pageId]);
const candidates = generateCandidates(base, findings);
const browser = await chromium.launch({ channel: 'chrome' });                  // 与 playwright.config 一致
const baseM = await measure(browser, pageId, base, viewports);
const model = await loadSaliency(cfg);                                         // 无模型 → baseline，并在 bundle 标注
const evaluated = [];
for (const c of candidates) {
  const ms = await measure(browser, pageId, c.tokens, viewports);
  const constraints = ms.flatMap((m, i) => checkConstraints(m, baseM[i], pages[pageId]));
  const feasible = constraints.every(r => !r.hard || r.passed);
  const predicted = feasible ? toDocumentGrid(await model.predict(await loadRgb(ms[0].screenshot_path)), ms[0].viewport, step) : null;
  evaluated.push({ ...c, measurements: ms, constraints, feasible, predicted, score: predicted && scoreCandidate(predicted, ms[0], pages[pageId], c.edit_cost) });
}
writeBundle(out, { …, findings, candidates: evaluated, top: rankTopK(evaluated, 3) });   // 不可行候选也保留
```
`rankTopK`：先按 J 排序，再要求 Top-3 主操作互不相同（多样性），并始终附带 base A 的分数作对照。

### `/optimizer` 工作台
- 导入 `CandidateBundle` + 同批 analysis JSON；左侧 Findings（证据数值、n、阈值），右侧 Top-3 卡片：live `StimulusPage tokens={…}`（在固定 1366px 宽缩放容器中）、预测热图叠加（与真实热图使用**不同标题与图例**“模型预测”）、各约束状态、A_t/面积校正/D/R/J、相对 A 的 delta 表（HotGaze 风格）。
- 操作：采纳 / 拒绝（必填理由）/ 撤销；采纳一项后可“冻结为 B”→ 下载 `B_tokens.json` + `decision_log.json`（含 bundle 哈希）。状态在 `controller.ts`，组件只订阅。
- 遵守 Design_Contract：原生表单、44px 操作、可见焦点、390/768/1366 自适应、无动画。

## 实施顺序

1. token 扩展 + `StimulusPage` 接收 tokens + `/render/:pageId` 路由（e2e 验证 A 渲染像素不变）。
2. `frontend/optimizer` 纯函数：types → diagnosis → operations/generate → constraints → scoring → rank → bundle（Vitest，用 `tests/analysisFixture.ts` 构造分析）。
3. `backend/capture/measure.ts` + axe；`backend/saliency`（baseline 先行，再接 ONNX）；`cli.ts`；`npm run optimize`、`npm run fetch-model`。
4. Workbench + controller。
5. 文档：`backend/README.md`、`experiments/README.md`（Bundle 契约）、`docs/THIRD_PARTY_NOTICES.md`（Foveacast MIT / UEyes CC BY 4.0 / onnxruntime MIT / axe MPL-2.0）。

新依赖：`onnxruntime-node`、`sharp`、`@axe-core/playwright`、`tsx`（均 dev 或 CLI 用，不进浏览器包）。

## 验证

- `npm run typecheck && npm run lint && npm test`：诊断阈值边界、无证据不出 Finding、test-double/不合格尝试被排除且记录原因；生成确定性与去重、取值域不越界；约束（构造重叠/裁切/顺序变化的 Measurement）；`massInBox` 与 sum-one 守恒、面积校正；toNchw 形状与通道顺序；bundle 解析拒绝 schema 不符。
- `npm run test:e2e`：`/render/event` 默认 tokens 与 `/pages/event` AOI 盒子一致；扩展 token 渲染无文本裁切；Workbench 在 390/768/1366 键盘完成导入→采纳→冻结→下载。
- 端到端：`npm run optimize -- --page event --analyses <开发会话>.json --out $TMPDIR/opt`，检查 bundle 含 20–40 候选、拒绝原因、Top-3、模型出处与“模型预测”标签；无模型时 `source:'baseline'`。
- 局限需写入文档：模型为自由浏览显著性而非任务驱动搜索；240×320 分辨率与拉伸；合成摄像头/开发数据不代表人类精度；J 权重需在 pilot 后冻结、正式 evaluation 数据不回流。
