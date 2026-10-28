# 后端扩展边界（本轮未实现）

当前应用不运行后端，不上传坐标、答案或摄像头画面。

gaze 清洗、时间加权热图和 AOI 指标现已在 `frontend/data/` 实现，结果页可本地导入完整 JSON 重算；该能力不依赖后端。派生契约及研究边界见 `experiments/README.md`，原始 SessionRecord 1.0 不变。

未来模块按提案分为 capture（Playwright 截图和 DOM AOI）、gaze（清洗与热图）、saliency（ONNX 推理）、diagnosis（证据归纳）、optimizer（受限 token 搜索）和 api（整合接口）。只有实现真实功能时才创建对应模块。

接口衔接以 `frontend/data/types.ts` 中的 `SessionRecord` 为 v1 输入。分析输出必须保留 schema_version、source、page_id、version、设计 token 快照及输入会话 ID；拒绝把 `source=test-double` 当作真实参与者数据。viewport/AOI/gaze 全部为 CSS 像素，只有渲染截图时才使用 DPR 转换。

未来优化器输入：页面及冻结版本、任务语义 AOI、开发队列诊断与设计 token。输出：候选 token、修改理由、硬约束检查、模型评分及模型出处。真实眼动与模型预测必须分开标记；正式 evaluation 数据不回流优化器。本轮没有这些 API 的占位响应。
