# Third-party notices

WebGazer.js 3.5.3, Copyright (C) 2016–2026 Brown WebGazer Team, is licensed under GPL-3.0-or-later. Source: https://github.com/brownhci/WebGazer. The official npm distribution is pinned in package-lock.json; no third-party fork is substituted.

The unmodified WebGazer bundle is emitted as a lazy-loaded asset. `scripts/sync-webgazer.mjs` copies the bundled MediaPipe face mesh WASM/model resources and the original WebGazer license to `public/vendor/`; the production build includes these files. License text is available in `node_modules/webgazer/LICENSE.md` and served at `/vendor/WEBGAZER-LICENSE.md`. MediaPipe Face Mesh is provided by Google under Apache-2.0; preserve the copyright/license headers embedded in the distributed JavaScript. Bundled transitive dependencies retain their upstream license terms.

This project has no separate project-wide license grant at this stage. Distribution incorporating GPL software must respect that dependency's license. Do not describe WebGazer as MIT licensed.

## WebEyeTrack / BlazeGaze

WebEyeTrack source/model commit `75fbd2f5f784f2eb3a39675a8dcbf1b01c697f1c`, Copyright (c) 2025 Eduardo Davalos, Yike Zhang, Amanda Goodwin, Gautam Biswas, is MIT licensed. Source: https://github.com/RedForestAI/WebEyeTrack. Selected preprocessing helpers and a copy of the MIT license are retained in `frontend/gaze/webeyetrack/vendor/`. The model topology/weights and MediaPipe face task are fetched from that fixed commit with Git blob integrity verification; generated public assets are ignored. The MIT license is served at `/vendor/webeyetrack/LICENSE`.

The application reuses the upstream pretrained CNN/MLP and metric preprocessing, with its own worker, camera lifecycle, personal calibration, error handling and export policy. Differences are documented in `docs/WebEyeTrack.md`; this is not an unmodified upstream distribution or a reproduction claim.

MediaPipe Tasks Vision 0.10.18 and TensorFlow.js 4.22.0 are Apache-2.0; ml-matrix 6.12.1 is MIT. The pinned MediaPipe loader receives a generated ESM/WorkerGlobalScope compatibility wrapper and strict-mode debug fallback; original JavaScript/WASM assets and notices remain present. The MediaPipe license is retained in `frontend/gaze/webeyetrack/vendor/MEDIAPIPE-LICENSE`. Dependency and model licenses remain applicable separately; adding MIT-licensed WebEyeTrack does not remove WebGazer's GPL obligations.

## 优化器显著性模型（离线推理）

`npm run optimize --model` 可加载 Foveacast（https://github.com/khawkins98/foveacast-training）导出的 UEyes 微调 MSI-Net ONNX：代码与架构 MIT，训练权重来自 UEyes 数据集（CC BY 4.0），使用时须引用 Jiang et al., "UEyes: Understanding Visual Saliency across User Interface Types", CHI 2023。onnxruntime-node 1.31.1（MIT）通过 npm 锁定安装。model:setup 从 v0.2.0 release 下载并校验 3s FP16 权重，缓存于忽略目录。显式 --heuristic 使用项目自有的启发式基线。HotGaze、EyeFormer、GRIDS 仅作为方法参考，未复制其代码。
