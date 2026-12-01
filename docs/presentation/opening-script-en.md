# GazeCraft：前六页英文口播稿

当前朗读版 · 2026-12-02 · Yuxuan Ouyang

按合并版PDF的实际第1–6页翻页，只朗读每页英文正文。已保留完整项目名称和确认后的Motivation，并精简封面、相关工作及流程页的重复介绍。

正文 **331词**。120词/分钟约 **2:46**，130词/分钟约 **2:33**，140词/分钟约 **2:22**；均不含停顿和翻页。

---

## Slide 1 — Cover

Hi, I'm Yuxuan Ouyang. My teammates are Junhang Su and Chenhui Liu. Our project is GazeCraft: A Human-in-the-Loop Framework for Attention-Aware Web Interface Optimization.

## Slide 2 — Agenda

I'll begin with how the system works. Then Junhang will show how we change page layouts and share three cases. Chenhui will close with what we learned and a short summary.

## Slide 3 — Motivation

When users look for information on a webpage, layout matters. A good layout gives clear visual guidance and draws their attention to what they need. Without that guidance, users have to scan back and forth and check things one by one, and they may miss what they're looking for even after going through the whole page.

To make more targeted layout improvements and help users find information more easily, we built GazeCraft. It combines eye tracking with attention prediction to identify what makes information hard to find and guide layout changes.

## Slide 4 — Related Work

Several projects are close to ours. GRIDS searches for layouts under design constraints, considering how elements are aligned, grouped, and placed. EyeFormer predicts where a person looks and for how long. GazeCraft draws on these ideas, with observed gaze and human review guiding the changes.

## Slide 5 — System Workflow

Here's roughly how our workflow goes. We give a participant an information-finding task and record their gaze, clicks, and answer. From that, the system diagnoses what made the page hard. It then proposes candidate edits, checks that the page still works under our constraints, and a model estimates where each version would draw attention. The reviewer picks one, and we save it for the next round. The original is version A; the update is version B.

## Slide 6 — Gaze Capture

We record gaze with the camera built into the top of a laptop screen. We calibrate with nine points, then check accuracy with five more. We time two stages separately: how long it takes the user to reach the right page, and then, once they are there, how long before they first look at the answer. Now Junhang will show how we change layouts.

---

## 时间参考（不用念）

| PDF页码 | 内容 | 英文词数 | 120词/分钟 | 130词/分钟 | 140词/分钟 |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | 封面 | 24 | 0:12 | 0:11 | 0:10 |
| 2 | 目录 | 31 | 0:16 | 0:14 | 0:13 |
| 3 | 为什么做 | 91 | 0:46 | 0:42 | 0:39 |
| 4 | 相关工作 | 45 | 0:23 | 0:21 | 0:19 |
| 5 | 系统流程 | 76 | 0:38 | 0:35 | 0:33 |
| 6 | 怎么测眼动 | 64 | 0:32 | 0:30 | 0:27 |
| 合计 | 六页正文 | **331** | **2:46** | **2:33** | **2:22** |

缩写与连字符连接的词各计一个词；不计页标题。每页用时独立四舍五入，合计按总词数计算。
