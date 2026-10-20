# 实验数据接口

当前所有会话标记为 `cohort=development`，布局 `version=A`。没有正式分组、B/C 版或研究效果数据。

- 完整 JSON：`SessionRecord`，含样本、行为、AOI、所有验证尝试、任务和问卷。
- JSONL：每行一次任务**尝试**，包含中止/放弃记录；`task_id` 是语义任务名，`attempt_id` 是独立尝试 ID。
- CSV：每行一次预测回调，包含 calibration/validation/task 阶段、有效性和原因；其中 `task_id` 是语义任务名，`attempt_id` 用于精确关联重试；AOI 与行为事件使用相同关联字段。
- 共同包含 `source`、`participant_id`、`session_id`、`page_id`、`version`。测试替身文件带 `TEST_ONLY_` 前缀及 `source=test-double`，分析时必须排除。

时间以会话开始时的 performance.now 为零点，单位 ms；created_at/consent_at 为 ISO 墙钟。任务 completion_time_ms 排除标签页暂停时间，ended_at_ms-started_at_ms 保留总墙钟时长。JSONL 的校准误差取该次任务开始前最近一次验证。

坐标是 viewport CSS 像素：文档坐标 = (x+scroll_x, y+scroll_y)，不得再乘 DPR。AOI 的 x/y 也使用 viewport CSS 像素，并有独立时间及滚动快照；task 记录含该次尝试的 viewport 和 DPR。TTFF/停留时间/热图尚未计算。

无效样本不静默删除：null 记 tracking-lost，非有限分量转 null 并记 non-finite，越界坐标保留原值并记 out-of-bounds。valid_gaze_ratio 的分母是预测回调数，不是预期帧数；无回调的停顿不会进入分母。独立验证每点舍弃前 500ms，剩余 1500ms 使用所有有效点的欧氏距离均值，整体误差按有效样本数加权；每点至少五个有效样本才能通过。中止的验证不作为已完成验证追加，但相关样本与事件仍留在完整 JSON。

主观题：ease/clarity/satisfaction 越高越正向；distraction 越高表示干扰越大，不能不经反向处理就与其他题直接相加。开放反馈选填，最长 3000 字。

数据留存/删除：本页内存，不使用应用级 localStorage/IndexedDB 保存会话；下载后的文件由参与者/研究者自行保管，页面清空无法删除已下载文件。WebGazer 的跨会话模型保存被关闭，启动/重校准/退出时清除其模型数据。
