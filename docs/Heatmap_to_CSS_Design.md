# 注意力热图 → 候选 CSS：核心功能设计

## Context

GazeCraft 已实现采集 → 清洗 → 时间加权热图 → AOI 指标（`frontend/data/analysis.ts`、`heatmap.ts`，输出 `SessionAnalysis` / `HeatmapGrid` / `AoiMetrics`），但提案 §3.2-4/5、§4.3 的闭环后半段 **“诊断 → 受限 token 修改 → 模型评分 + 约束筛选 → Top-3 人工审核 → 冻结 B/C”** 尚无代码（`backend/README.md` 明确“只有实现真实功能时才创建模块”）。本设计给出该段的技术栈、模块边界、数据契约与代码框架，保持现有约束：真实眼动与模型预测分开标记、test-double 排除、仅用 development 队列、CSS px 坐标、不让 LLM 改写 HTML。

## 实施状态（2026-11-01，分支 feature/css-optimizer）

已按本设计实现，与原计划的差异如下（原因：开发环境无法访问 npm registry，不新增依赖）：

- **不引入 tsx / sharp / @axe-core/playwright**：CLI 由 `scripts/optimize.mjs` 通过 Vite `ssrLoadModule` 执行；分块裁切与 320×240 重采样在 Playwright 浏览器的 canvas 中完成（`imageSmoothingQuality='high'`，非 lanczos3）；对比度为项目内置 WCAG AA 检查 `gazecraft-wcag-aa-v1`，背景图/半透明背景记为“无法判定”软约束，覆盖面小于 axe。
- **onnxruntime-node 为可选依赖**：动态加载，未安装或不传 `--model` 时使用启发式基线并标注 `baseline`。模型下载脚本未实现，需手动获取 ONNX 并由 CLI 记录 SHA-256。FP16 导出若要求 float16 输入，需另行适配。
- **不扩展 `DesignTokens`**：新增 `LayoutTokens extends DesignTokens`，保持 SessionRecord 1.0 与导入校验不变；`factsPlacement` 改为 `default | raised`，只在同一栏目内前移，保证阅读与焦点顺序一致。
- **约束调整**：语义 AOI 允许嵌套（hero 包含 title），只拒绝部分重叠；“DOM 顺序不变”改为“标题顺序 + 焦点顺序不变”；新增横向溢出、fixed/sticky 元素检查。
- **评分**：AOI 质量按最小面积独占归属（与凝视分析一致），D 使用 hero 的独占部分；`rankTopK` 位于 `scoring.ts`。
- **CLI 输入**：`--sessions` 只接受原始完整会话 JSON 并重算分析，不接受分析 JSON；当前只支持从 A 生成（采集端尚不支持 B）。
- **渲染路由**：复刻研究任务画面（研究页头 + 任务栏 + stimulus），使预测坐标与真实凝视的文档坐标一致。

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
- 显著性：**onnxruntime-node** + Foveacast 3s（主）/1s（首屏）FP16 模型；**sharp** 把整页长截图裁成严格 4:3 的块并缩放为 320×240 RGB，逐块预测后合并回文档坐标（见“长截图预处理”）。模型不入库，`scripts/fetch-saliency-model.mjs` 下载到被忽略的 `models/` 并校验 SHA-256。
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
                 render /render/:pageId?tokens=…  →  整页长截图 + AOI 盒子 + 文本裁切/焦点/DOM 顺序 + axe
                                            ▼
                    checkConstraints() 硬约束（失败保留原因，不删除）
                                            ▼
     planTiles() → 4:3 裁切/补边 → predict()×N → mergeTiles()（羽化 + 纵深先验）→ SaliencyGrid
                                            ▼
                         scoreCandidate(): A_t, A_t/面积, D, R, J
                                            ▼
                      rankTopK(多样性) ──▶ CandidateBundle JSON (+PNG)
                                            ▼   [浏览器 /optimizer]
                 审核：采纳/拒绝/撤销 + 理由 ──▶ DecisionLog + 冻结 tokens (B_tokens.json)
```

## 目录与关键文件

```text
configs/
  optimizer.ts            # 诊断阈值、操作取值域、权重 w_t/λ1/λ2、viewport、tiling（overlap/max_tiles/depth_prior）、method_version（pilot 后冻结）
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
  saliency/image.ts       # 唯一导入 sharp 的文件：按 Tile 裁切、底部补背景色、缩放到 320×240 RGB
  saliency/tiling.ts      # 纯函数：planTiles / featherWeight / depthPrior / mergeTiles
  saliency/pipeline.ts    # RGB→NCHW 张量；predictRegion 串联 image → model → tiling，输出 SaliencyGrid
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
  full_page_screenshot_path: string;   // DPR=1，fullPage: true，animations: 'disabled'
  background: string;                  // body 计算背景色，用于 4:3 补边
}
export interface ConstraintResult { id: string; hard: boolean; passed: boolean; detail: string; }

export interface SaliencyGrid {
  source: 'model' | 'baseline'; model: ModelProvenance | null;
  region: 'viewport' | 'full-page';   // 统计范围：首屏或整页
  tile_plan: TilePlan;                // 完整记录裁切方案，便于复算与审计
  depth_prior: DepthPrior;
  columns: number; rows: number; step_px: number; values: number[];   // sum-one，文档 CSS px，step 与 analysisConfig.grid_step_px 对齐
}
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
export async function predictRegion(model: SaliencyModel, m: Measurement, region: 'viewport' | 'full-page', cfg = optimizerConfig.tiling): Promise<SaliencyGrid> {
  const plan = planTiles(m.document[0], region === 'viewport' ? Math.min(m.viewport[1], m.document[1]) : m.document[1], cfg);
  const outputs: Float32Array[] = [];
  for (const tile of plan.tiles) outputs.push(await model.predict(await cropTile(m.full_page_screenshot_path, tile, m.background)));  // 串行，控制内存
  return mergeTiles(plan, outputs, m, cfg);
}
```

### 长截图预处理：4:3 分块预测与合并（`backend/saliency/tiling.ts`）

模型输入固定 320×240（4:3），而网页是宽度固定、高度不定的长图：1366 宽桌面首屏为 16:9，整页往往 2000px 以上；390 宽手机页更是窄长。直接整图缩放会严重形变（文字被压扁、元素比例失真），因此不拉伸，而是**按 4:3 裁块 → 逐块预测 → 羽化合并**。首屏与整页使用同一算法，只是统计区域高度不同。

**1. 分块方案 `planTiles(width, regionHeight, cfg)`**

- 块宽 = 页面宽 `W`（不横向切分，保留一行内的完整上下文）；块高 `T = round(W·3/4)`，缩放到 320×240 时仅有取整误差 `|T/W − 0.75| ≤ 0.5/W`，记为 `aspect_error`。
- `regionHeight ≤ T`：单块，底部用页面背景色补到 `T`，补边部分记 `content_height < height`，预测后掩码清零。例：1366×768 首屏 → 1 块（1366×1025，下方 257px 补边）。
- `regionHeight > T`：步长 `S = round(T·(1 − overlap))`，默认 `overlap = 0.25`；块起点 `y_i = min(i·S, regionHeight − T)`，**最后一块贴底对齐**，因此不需要补边，也不丢底部内容。块数 `n = ceil((regionHeight − T)/S) + 1`。
  - 例：1366×2400 整页，T=1025，S=769 → y = 0 / 769 / 1375，共 3 块。
  - 例：390×3000 手机整页，T=293，S=220 → 14 块。
- 块数超过 `max_tiles`（默认 16）时先把 overlap 逐步降到 `min_overlap`（默认 0.1）；仍超出则报错终止该候选并写入原因，**不静默跳过页面区域**。

```ts
export interface TilingConfig { overlap: number; min_overlap: number; max_tiles: number; depth_prior: DepthPrior; }
export type DepthPrior = { kind: 'none' } | { kind: 'exponential'; tau_viewports: number };   // 默认 exponential，τ 需在 pilot 后冻结
export interface Tile { index: number; y: number; width: number; height: number; content_height: number; }
export interface TilePlan { region_height: number; tile_width: number; tile_height: number; stride: number; overlap: number; aspect_error: number; tiles: Tile[]; }
export function planTiles(width: number, regionHeight: number, cfg: TilingConfig): TilePlan;
```

**2. 裁切与推理（`image.ts` + `model.ts`）**

`sharp(fullPage).extract({ left: 0, top: y, width: W, height: content_height })`，需要时 `extend({ bottom: T − content_height, background })`，再以 `lanczos3` 缩放到 320×240、`removeAlpha().raw()` 得到 HWC uint8 → `toNchw`。截图由 Playwright `fullPage: true`、DPR=1、禁用动画生成；`/render` 路由不得包含 fixed/sticky 元素（否则长截图只出现一次，与真实滚动不一致），由 e2e 检查。

**3. 合并 `mergeTiles(plan, outputs, m, cfg)`**

模型对每张输入输出的是 [0,1] 相对显著性，不同块之间的绝对值不可比。因此：

1. **逐块归一**：每块输出双线性上采样回块的 CSS px，补边区域置零，再在内容区内归一为总质量 1，得到 `S̃_i`。
2. **羽化融合**：`f_i(y)` 在块内部为 1，在与相邻块重叠的上/下边带内从 0 线性升到 1（文档顶端、底端不羽化）。融合图 `M(x,y) = Σ_i f_i(y)·S̃_i(x,y) / Σ_i f_i(y)`。由于重叠带中两块权重之和恒为 1，常数输入合并后仍是常数，没有拼接接缝。
3. **纵深先验**：每块都是“从这里开始看”的预测，等于假设各屏同样受关注；而真实用户先看首屏、随滚动衰减。整页模式乘以 `d(y) = exp(−y / (τ·V))`（V 为视口高），`kind: 'none'` 可关闭；首屏模式等价于 `y ≥ V` 处 `d = 0`。
4. **网格化与归一**：在 `step_px = analysisConfig.grid_step_px`（8px）的文档网格上按单元中心采样，再整体归一为 sum-one，与真实热图 `HeatmapGrid` 网格对齐，后续可直接计算 CC/NSS/KLD。

**4. 评分使用**

- `J(v)` 使用整页 + 纵深先验的 3s 模型网格；首屏 1s 模型网格的 `A_t` 作为“第一眼”辅助指标一起报告，不进入 J。
- Bundle 记录 `tile_plan`、`depth_prior`、`aspect_error`；Workbench 可切换显示分块边界（虚线）与重叠带，供审查拼接是否异常。

**已知局限**：每块都会继承模型对图像中心与顶部的偏置，在长页中被重复引入，羽化与纵深先验只能减轻；中间块缺少页头上下文；τ 和 overlap 是需要用开发队列真实热图校准的超参，不能依据正式实验结果调整。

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
  const predicted = feasible ? await predictRegion(model, ms[0], 'full-page') : null;   // 首屏 1s 网格另行计算并报告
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
3. `backend/capture/measure.ts` + axe；`backend/saliency`（先写纯函数 `tiling.ts` 及测试，再 baseline，最后接 sharp/ONNX）；`cli.ts`；`npm run optimize`、`npm run fetch-model`。`tsconfig.json` 的 `include` 需加入 `backend`，否则 typecheck 不覆盖后端。
4. Workbench + controller。
5. 文档：`backend/README.md`、`experiments/README.md`（Bundle 契约）、`docs/THIRD_PARTY_NOTICES.md`（Foveacast MIT / UEyes CC BY 4.0 / onnxruntime MIT / axe MPL-2.0）。

新依赖：`onnxruntime-node`、`sharp`、`@axe-core/playwright`、`tsx`（均 dev 或 CLI 用，不进浏览器包）。

## 验证

- `npm run typecheck && npm run lint && npm test`：诊断阈值边界、无证据不出 Finding、test-double/不合格尝试被排除且记录原因；生成确定性与去重、取值域不越界；约束（构造重叠/裁切/顺序变化的 Measurement）；`massInBox` 与 sum-one 守恒、面积校正；toNchw 形状与通道顺序；bundle 解析拒绝 schema 不符。
- 分块专项（`tests/saliencyTiling.test.ts`）：`planTiles` 覆盖 `[0, regionHeight)` 全部行且最后一块贴底；短页单块补边；块宽高比误差 ≤ 0.5/W；超过 `max_tiles` 时先降 overlap 再报错。`mergeTiles` 常数输入 → 常数输出（无接缝）；补边区域质量为 0；输出 sum-one；单块且无补边时等于直接上采样；`depth_prior` 为指数时质量随 y 单调下降，为 `none` 时各块等权。
- `npm run test:e2e`：`/render/event` 默认 tokens 与 `/pages/event` AOI 盒子一致；扩展 token 渲染无文本裁切；Workbench 在 390/768/1366 键盘完成导入→采纳→冻结→下载。
- 端到端：`npm run optimize -- --page event --analyses <开发会话>.json --out $TMPDIR/opt`，检查 bundle 含 20–40 候选、拒绝原因、Top-3、模型出处与“模型预测”标签；无模型时 `source:'baseline'`。
- 局限需写入文档：模型为自由浏览显著性而非任务驱动搜索；240×320 分辨率；分块重复引入中心偏置、纵深先验为假设；合成摄像头/开发数据不代表人类精度；J 权重需在 pilot 后冻结、正式 evaluation 数据不回流。
