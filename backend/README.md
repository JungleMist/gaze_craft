# 后端离线工具

当前应用不运行后端服务，不上传坐标、答案或摄像头画面。`backend/` 只包含研究者在本机运行的离线优化器，入口 `npm run optimize`（见根目录 README）。

gaze 清洗、时间加权热图和 AOI 指标在 `frontend/data/` 实现；诊断、候选生成、约束、评分、候选文件和审核控制器在 `frontend/optimizer/`，均为纯函数或浏览器代码，可被 CLI 与 `/optimizer` 共用。

| 模块 | 职责 |
| --- | --- |
| `capture/measure.ts` | Playwright 打开 `/render/:pageId`（DPR 1、减少动画），测量文档尺寸、语义 AOI、横向溢出、文字裁切、标题与焦点顺序、WCAG AA 文字对比度（项目内置检查，非 axe）及 fixed/sticky 元素 |
| `saliency/tiling.ts` | 纯函数：整页 4:3 分块方案、羽化权重、纵深先验、分块合并为 8px sum-one 网格 |
| `saliency/pipeline.ts` | 在浏览器中截取每块真实内容、底部补背景色、canvas 重采样到 320×240 RGB，逐块预测并合并 |
| `saliency/baseline.ts` | 启发式基线（局部亮度对比 + 中心偏置）与 HWC→CHW 张量转换 |
| `saliency/model.ts` | 唯一接触 onnxruntime 的文件；Node 端锁定依赖；默认加载摘要校验过的 3 秒模型 |
| `optimizer/cli.ts` | 读取完整会话 JSON → 重算分析 → 诊断 → 生成 → 测量/约束 → 预测/评分 → Top-K → 写候选文件与截图 |

`scripts/optimize.mjs` 启动 Vite 开发服务器（提供渲染路由），并用同一服务器的模块加载器执行 TypeScript CLI，因此不需要额外的 TS 运行器。

接口衔接以 `frontend/data/types.ts` 的 `SessionRecord` 1.0 为输入，CLI 总是从原始会话重算分析，不接受分析 JSON 代替。`source=test-double` 默认排除；`--allow-test-only` 仅供软件检查，输出标记 `test_only` 并带 `TEST_ONLY_` 前缀。viewport/AOI/预测网格均为 CSS 像素；渲染截图固定 DPR 1。

内部实验原始会话使用 1.1，原有 1.0 开发会话仍可读。CLI 对 B0 会话核对父版文件、实际布局和输入来源。离线报告命令通过清单定位原始文件并逐个校验摘要；操作说明见[中文实验手册](../docs/Internal_ABC_Experiment.md)。
