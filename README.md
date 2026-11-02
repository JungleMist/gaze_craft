# GazeCraft · 视觉注意力实验室

依据 [项目提案](docs/Attention_Aware_UI_Optimization_Proposal.md) 实现的前端开发原型：两个可控校园网页、WebEyeTrack 摄像头采集（保留 WebGazer 对照）、gaze 清洗、时间加权热图与 AOI 指标。只有 A 版；没有显著性预测评分或优化结果。

## 多人协作与 Git 工作流

**本项目为多人协作项目，开发必须遵循 Feature Branch + Rebase 工作流，不强制要求 Pull Request。** 统一规范入口与完整贡献指南见 [AGENTS.md](AGENTS.md)。

`main` 用于集成可运行的代码。首次建库可以在 `main` 创建项目基线提交；此后每项功能、修复或文档任务分别建立特性分支，例如 `feature/gaze-debug`、`fix/camera-cleanup`、`docs/study-protocol`。开始操作前检查 `git status`，保留其他成员的修改，仅暂存当前任务相关文件。

以下命令适用于已建立初始提交、已配置 `origin` 且远端存在 `main` 的仓库；当前仓库初始化本身不自动配置远端或推送。

```bash
# 从最新主分支开始，创建本次任务的分支
git switch main
git pull --ff-only origin main
git switch -c feature/gaze-debug

# 开发后仅暂存当前任务文件，并在编辑器中填写完整提交说明
git add <本次修改的文件>
git commit

# 在特性分支上同步主分支，解决冲突后重新运行相关检查
git fetch origin
git rebase origin/main
# 有冲突时：修改冲突文件，git add <已解决的文件>，git rebase --continue

# 无需 PR：检查通过后，快进合入主分支并推送
git switch main
git pull --ff-only origin main
git merge --ff-only feature/gaze-debug
git push origin main
```

如果主分支再次推进导致无法快进合入，回到特性分支重新 `rebase origin/main` 并验证。不要通过普通 merge commit 绕过该流程，不要重写共享 `main` 或其他成员的分支历史；确需更新已推送且由本人独占的特性分支时，使用 `git push --force-with-lease origin <分支名>`。PR 可以用于讨论和评审，但不是合入前置条件。

### Commit comment 要求

**每次提交必须包含具体标题与详细正文**。标题建议使用 `type(scope): action`，如 `feat(gaze): add live prediction debug panel`；正文必须说明修改动机、主要改动、验证命令及结果，以及影响范围、兼容性或已知限制。没有执行的检查应明确写出，不能只写 `update`、`fix bugs` 或空泛的“已测试”。中英文均可，有关联 issue 时附上引用。

提交说明示例（验证项必须按实际执行情况填写）：

```text
feat(gaze): add live prediction debug panel

Motivation:
- Make gaze-coordinate alignment observable during local debugging.

Changes:
- Add a prediction-point overlay and tracking-status controls.
- Keep debug samples separate from participant experiment records.

Validation:
- Record each executed command, its result, and any checks not run.

Impact / limitations:
- Keep prediction points disabled in formal study tasks.
- Synthetic-camera checks do not establish human gaze accuracy.
```

## 技术栈

| 层级 | 实现 |
| --- | --- |
| UI | React 19、TypeScript 5、Vite 7、React Router 7 |
| 样式 | Tailwind CSS 4（Vite 插件）+ CSS Variables |
| 眼动 | 默认 WebEyeTrack / BlazeGaze，保留官方 WebGazer.js **3.5.3** 对照；同意后加载 |
| 模型 | 固定版本的 BlazeGaze、MediaPipe / WASM，同源静态资源；优化器可选 Foveacast MSI-Net ONNX（用户自备，不入库），默认启发式基线 |
| 数据 | 浏览器内存、JSON / JSONL / CSV Blob 下载 |
| 优化器 | 离线 CLI（Vite 模块加载 + Playwright 渲染测量），4:3 分块显著性预测，`/optimizer` 人工审核 |
| 测试 | Vitest、Testing Library、Playwright（桌面 Chrome） |
| 质量 | ESLint、TypeScript strict、npm lockfile |

## 启动

建议 Node.js 22.12+ 或 24 LTS、npm；本次构建环境 Node 24.17.0。不要直接双击 index.html。

```bash
cd /Users/jsu/gaze_craft
npm ci
npm run dev
```

打开 **http://localhost:5173** 进行摄像头采集。WebGazer 上游对非 localhost 的 HTTP 地址会弹出 HTTPS 提示；局域网/远程部署必须使用 HTTPS。本地构建与预览：

```bash
npm run build
npm run preview
```

Vite 服务要支持 SPA history fallback（/study/event 等路由回退 index.html）。npm ci 的 postinstall 及 dev/build 前置脚本同步模型至 public/vendor，该生成目录不入版本管理。首次安装需联网下载固定 commit 的 WebEyeTrack 模型并校验哈希；已缓存文件可离线复用。构建产物 dist 包含两种引擎的全部资源，运行时只加载选择的引擎，无需第三方 CDN。摄像头采集需要 WASM 支持，WebEyeTrack 优先使用 WebGL，无法启用时回退 CPU。

## 使用

- `/`：选择活动/课程场景。
- `/pages/event`：活动海报、日程、报名截止日期和地点，无摄像头预览。
- `/pages/course`：课程说明、学习路径、上课时间和地点，无摄像头预览。
- `/study/event`、`/study/course`：明确同意 → 初始化摄像头 → 九点校准（每点五次点击）→ 五点独立验证 → 随机顺序的两项任务 → 四道量表和开放反馈 → 结果。
- `/results`：当前会话或历史完整 JSON 的本地分析、时间加权热图、AOI 指标、原始数据及分析下载、清空当前会话。
- `/optimizer`：载入优化器候选文件，查看诊断证据、Top-3、约束、模型预测叠加，采纳/拒绝/撤销并冻结为 B。
- `/render/:pageId?tokens=…`：无摄像头的任务画面复刻，仅供优化器测量与预览，不写入任何会话。
- `/debug/webeyetrack`：默认引擎的独立实时调试、九点个人校准；不写入实验会话。`/debug/webgazer` 保留对照。

采集同意页可选择 WebEyeTrack 或 WebGazer。WebEyeTrack 要求每点先注视至少 500ms，并使用五个不同的有效画面；重复、闭眼、丢脸或过期画面不计入点击进度。九点完成后等待个人模型适配，再做独立验证。验证与任务点击不会训练模型。实现、依赖许可、导出字段及验证边界见 [WebEyeTrack 接入说明](docs/WebEyeTrack.md)。

页面均为**虚构课程演示**；加入活动/选课清单按钮只切换当前页面的演示状态，不发出报名请求。

校准时注视圆点后点击或按空格；独立验证只看圆点，每点 2 秒，前 500ms 不计分。默认平均误差 ≤150 CSS px、有效回调比例 ≥70%、每点至少五个有效样本。门槛位于 configs/capture.ts，是未经正式实验验证的 pilot 初值。未通过只能重校准或退出；不会训练独立验证和任务中的数据。

任务开始前不展示目标页面。点击开始后计时，输入答案或主动放弃，不限时。切换标签页暂停并隐藏页面，返回后需明确继续；窗口尺寸改变则中止当前尝试，保留失败原因，要求重校准再重做当前任务。两项任务完成即停止摄像头，然后填写问卷。退出或路由离开会停止摄像头，并保留已有记录供导出。

## 代码与接口

```text
frontend/
  pages/       # 首页、两个 token 驱动模板、结果
  study/       # 单一流程控制器、参与者界面
  gaze/        # WebGazer 延迟加载、生命周期、错误处理
  data/        # 类型、坐标、质量、AOI、序列化
  components/  # 共用界面
  optimizer/   # 诊断、受限 token 候选、约束、评分、候选文件、审核控制器与界面
configs/       # 页面/任务/答案/token、采集、分析和优化器设置
backend/       # 离线优化器：capture（Playwright 测量）、saliency（分块预测）、optimizer（CLI），无网络服务
experiments/   # 数据字典与分析边界
tests/         # 数值/流程/界面与真实浏览器检查
```

主接口：SessionRecord / GazeSample / AoiSnapshot / TaskRecord / FeedbackRecord（frontend/data/types.ts）。任务关联、时钟、坐标、质量分母与字段语义见 [数据说明](experiments/README.md)。后续模块接口见 [后端说明](backend/README.md)。页面 token 保存在 configs/pages.ts，导出时保存快照；B/C 应在开发反馈后生成并冻结，不能把手工示例当作优化结果。

## 隐私、质量和限制

应用不录制或上传视频/人脸，也不保存匿名会话到 localStorage/IndexedDB；WebGazer 跨会话模型保存关闭并在重置/退出时清除。数据只在当前页面内存，刷新/关闭会丢失；请先下载。新采集替换上一会话前必须勾选确认；清空不删除已经下载的文件。不要在反馈中填写个人身份信息。

所有当前会话为 development，未实现正式实验随机分组。普通摄像头结果仅适合较大 AOI 的探索分析，不用于微型 saccade 或精细 fixation 的可信结论。有效回调比例不衡量完全无回调的时段；跟踪连续 2 秒无有效预测时会提示，原样保留失效标记。任务结果保留错误、主动放弃及中止记录。

尚未实现：fixation 检测及 fixation TTFF、A→B→C 真实反馈迭代（采集端仍只支持版本 A）、后端服务与正式统计。候选优化器已实现，但尚无真人开发数据输入，也未内置显著性模型权重。下载后的 JSONL 每行是任务尝试，不能将多条任务当成独立参与者。

## Gaze 本地分析

完成或中止任务后，在 `/results` 选择任务尝试，即可查看质量、凝视分布和语义 AOI 表。也可在空结果页导入下载的**完整会话 JSON**（schema 1.0，≤50 MiB）。不支持用任务 JSONL、样本 CSV 或分析报告 JSON 替代原始会话。导入仅在本页内存，不覆盖当前采集记录、不启动摄像头；移除导入数据与清空当前会话互不影响。

- 清洗保留原始数据，逐点记录原始索引和原因；失效点、非递增时间、暂停及 >250ms 的回调间隔阻断连续性。仅相邻有效点支持的时间计入停留，不插值、不外推。
- 质量同时报告有效回调比例与有效时间覆盖率，后者能暴露无回调时段。默认比较门槛为任务前独立验证通过、时间覆盖 ≥70%、AOI 映射完整且目标区域有有效坐标。测试数据始终不具备比较资格；通过开发门槛也不证明真人精度。
- AOI 使用各时刻历史快照与文档 CSS 坐标，重叠按最小面积独占。指标为首次有效凝视命中、停留时间/份额、首 1/3 秒份额及覆盖率，**不是 fixation TTFF**。未命中与缺少快照单列，低质量、错误、放弃和中止记录不删除。
- 热图是凝视时间分布，提供全程/首 1 秒/首 3 秒窗口与 AOI 轮廓快照选择。默认高斯 σ=60 CSS px、半径 3σ、网格 8px，每图总和归一化为 1，固定密度色阶 0–0.00005 / CSS px²；不按每图峰值拉伸。最大 100 万格、单边最多 8192 格，超出自动提高网格步长并记录实际值，避免长文档产生过长中间画布。不同布局按语义 AOI 比较；归一化热图不能替代绝对停留时间。
- 原始 JSON/CSV 结构保持不变；任务 JSONL 新增 `gaze_analysis` 摘要。分析 JSON 包含清洗审计、加权区间、质量、AOI、参数与全程热图网格；AOI CSV 每行一个尝试的一个 AOI；当前窗口 PNG 包含来源、任务、尝试、轮廓时间与图例。测试导出保留 `TEST_ONLY_` 前缀。

方法与 pilot 参数集中在 `configs/analysis.ts`；纯函数入口为 `analyzeSession`、`analyzeAttempt`、`generateHeatmap`。完整定义见 [数据字典](experiments/README.md)。现有日志不含页面截图，底图展示记录到的 AOI 几何与文档覆盖范围，不回放当前模板冒充历史页面。

## 候选 CSS 优化器

从开发队列的完整会话 JSON 出发：重算分析 → 按阈值诊断（证据不足不出结论）→ 在 `configs/optimizer.ts` 的有限 token 取值域内组合 1–2 项操作，生成 ≤40 个候选 → 在 `/render` 路由用 Playwright 以 1366×768 与 390×844、DPR 1 测量 → 硬约束（语义区域完整、无部分重叠、无横向溢出/文字裁切、标题与焦点顺序不变、WCAG AA 文字对比度、主要操作 ≥44px、目标面积预算、无固定定位元素）→ 整页长截图按 4:3 分块预测、羽化合并并乘纵深先验 → `J = Σ A_t − λ1·D − λ2·R` → 多样化 Top-3。

```bash
npm run optimize -- --page event --sessions <开发会话>.json ... --out <输出目录>
# 可选：--model <foveacast-3s.onnx> --model-1s <foveacast-1s.onnx> --feedback <编码反馈>.json
# 仅软件检查：--allow-test-only（接受测试替身，所有输出带 TEST_ONLY_ 前缀）
```

无真人数据时，可先生成合成测试会话检查流程（写入被忽略的 `optimizer-runs/input/`；不要放在 `test-results/`，Playwright 每次运行会清空它）：

```bash
npm run optimize:fixtures
npm run optimize -- --page event --sessions optimizer-runs/input/TEST_ONLY_event_*.json --out optimizer-runs/out --allow-test-only
```

命令会自行启动 Vite（默认 5174 起的空闲端口）并使用已安装的 Google Chrome。未传 `--model` 时使用启发式基线（对比度 + 中心偏置），结果标为 `baseline`，只能检查流程。使用 Foveacast 模型需自行 `npm i -D onnxruntime-node`，并从 [foveacast-training](https://github.com/khawkins98/foveacast-training) 获取 ONNX 文件；仓库不包含权重，CLI 会记录模型 SHA-256。输出候选 JSON 与基线/Top-3 整页截图，在 `/optimizer` 载入审核；冻结时下载 `<page>_B_tokens.json`，含采纳候选、全部决定日志和候选文件 SHA-256。

模型预测与真实眼动始终分开标注；正式 evaluation 数据不得作为输入。诊断阈值、权重、分块重叠和纵深先验 τ 为开发初值，须在 pilot 后冻结。契约见 [数据说明](experiments/README.md)，设计与实施差异见 [设计文档](docs/Heatmap_to_CSS_Design.md)。

## 验证

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

Playwright 默认使用已安装的 Google Chrome；若只安装 Chromium，可将 playwright.config.ts 中 channel: 'chrome' 去掉并运行 `npx playwright install chromium`。配置启动 localhost 服务；代理环境应设置 NO_PROXY=localhost,127.0.0.1,::1。

浏览器测试通过仅 dev 环境允许的测试替身覆盖完整流程；替身数据在界面标为 TEST ONLY、每条导出带 source=test-double、文件名带 TEST_ONLY_，生产构建不启用该注入入口。另有使用**真实 WebEyeTrack / 官方 WebGazer 和浏览器合成摄像头**的资源/摄像头释放冒烟测试，以及生产构建 WebEyeTrack 冒烟检查，不能据此宣称真人定位精度已验证。

正式试采集前仍需人工检查：真实摄像头授权、面部检测、九点校准、独立误差、头部/照明影响、浏览器相机指示灯退出后关闭，以及不同真实设备的结果。测试报告与截图位于 playwright-report/、test-results/（均不入版本管理）。

WebGazer 使用 GPL-3.0-or-later，原文及依赖说明见 [第三方声明](docs/THIRD_PARTY_NOTICES.md)。设计约定见 [设计文档](docs/Design_Contract.md)。

本轮具体测试结果及真人摄像头验证边界见 [验证记录](docs/Verification.md)。

## WebGazer 实时调试

从顶部导航进入 **WebGazer 调试**，或打开 `/debug/webgazer`。勾选本地摄像头调试同意项后，点击“启动摄像头” → “九点校准”（每点五次点击）→ 注视画布或切换到活动/课程场景。

- 洋红色圆点显示 WebGazer 最新有效预测坐标，使用 viewport CSS 像素；不会跟随鼠标，不增加额外平滑，不拦截点击。无效/越界/超过 500ms 未更新时隐藏，避免旧坐标留在屏幕上。
- 面板显示坐标、最近一秒回调 Hz、有效/总回调数与跟踪状态；这些值不等同于定位准确率。九点校准完成仅标记训练完成，尚未独立验证误差。
- 可独立切换预测点和摄像头预览，暂停/继续或停止。校准期间隐藏预测点，结束后恢复用户的显示设置。
- 切换标签页自动暂停，回来后明确点击继续；改变窗口大小也会暂停并使校准状态失效。离开路由、关闭页面或点击停止会释放媒体轨道。
- 调试模块复用已有单例适配器，但不创建/修改研究会话、不导出或保存样本，也不改变正式 study 流程默认关闭预测点的行为。

实现位于 `frontend/gaze/debug/`，无需新增 npm 依赖。浏览器测试替身会显示 TEST ONLY；真实摄像头精度仍需手动验证。
