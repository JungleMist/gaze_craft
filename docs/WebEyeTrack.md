# WebEyeTrack integration

The default engine is WebEyeTrack / BlazeGaze. WebGazer 3.5.3 remains available as an explicitly selected comparison engine. This implementation is not an independent reproduction of the paper's accuracy results.

## Run and compare

```bash
npm ci
npm run dev
```

Open `/debug/webeyetrack` to inspect the live prediction. Explicitly consent, start the camera, then run nine-point calibration. Look at each target, allow at least 500 ms to settle, and click five times while waiting for new frames. Repeated frames, blinks, missing faces, and stale results are rejected without advancing progress. After the last accepted sample, wait for personal fitting. Debug calibration alone does not establish accuracy; use `/study/event` or `/study/course` for independent five-point validation.

The study consent page selects WebEyeTrack by default and offers WebGazer as a comparison. `/debug/webgazer` keeps the original engine available. Both debug routes keep their data separate from study sessions. Camera access requires localhost or HTTPS; desktop Chrome / Edge is the supported pilot environment.

## Pinned upstream and modifications

- Source and model: [RedForestAI/WebEyeTrack](https://github.com/RedForestAI/WebEyeTrack/tree/75fbd2f5f784f2eb3a39675a8dcbf1b01c697f1c), commit `75fbd2f5f784f2eb3a39675a8dcbf1b01c697f1c`, MIT.
- Preprocessing: upstream `js/src/utils/mathUtils.ts` and `safeSVD.ts` in `frontend/gaze/webeyetrack/vendor/`; only the Point type import path, provenance header and trailing whitespace are changed. The original helper formatting and algorithms are retained and excluded from project linting. The upstream math helper uses `@ts-nocheck`; application glue remains under strict TypeScript.
- Network: upstream minimal-example TF.js BlazeGaze model and weight shard, without changing their topology or weights before personal calibration.
- Runtime: exact dependencies `@tensorflow/tfjs@4.22.0`, `@mediapipe/tasks-vision@0.10.18`, `ml-matrix@6.12.1`.
- The upstream Webpack proxy and camera client are replaced by a Vite module Worker, explicit request/reply lifecycle, backpressure (at most one inference frame in flight), cancellation, and an application-owned camera adapter.
- MediaPipe's pinned classic-script WASM loader needs an ESM compatibility wrapper: the sync script exports its factory, recognizes WorkerGlobalScope, and supplies its strict-mode debug fallback. The original loader/WASM files remain alongside the generated wrapper. No eval, importScripts shim, external CDN, or remote inference is used at runtime.

This is an adapted WebEyeTrack pipeline, not the unmodified npm proxy. In particular, calibration, smoothing, clipping and lifecycle differ from upstream. Do not compare it to a published number without matching protocols.

## Calibration and prediction policy

MediaPipe detects one face; WebEyeTrack's eye crop, iris-based face scale, metric face reconstruction and head vector feed the original frozen CNN encoder and gaze MLP. A closed eye or missing/insufficient face landmarks produces an invalid sample, never a `(0,0)` center placeholder.

Only explicit calibration clicks may add samples. Each target gets a 500 ms settling interval; frames must be fresh and unique. There is no window click listener or task-time online learning. Forty-five accepted samples cover all nine target positions. The worker retains only encoder embeddings, base-model predictions and targets for fitting.

`blazegaze-spatial-cv-ridge-v2` freezes both pretrained networks. It compares a centered ridge mapping of the two base-model outputs with a centered ridge mapping of the eye embeddings. Each of the nine calibration positions is withheld in turn with all its clicks. The mapping with lower total held-out Euclidean error in viewport CSS pixels is refitted on all calibration clicks. Five-point validation and task data never enter this selection. Historical `blazegaze-mlp5-affine-v1` sessions used personal MLP fine-tuning followed by a 2D affine mapping.

The worker does not apply Kalman smoothing or clip coordinates. Out-of-viewport predictions reach the existing classifier and remain in exports with invalid markers. Do not interpret a visually smoother cursor as more accurate. Reset clears person-specific geometry, calibration features and the fitted mapping. Stop terminates the worker and stops every owned media track, including a camera stream returned after a cancelled start.

Pause suppresses callbacks and drops late results. Interrupted fitting cannot advance the study or mark debug calibration complete. Resize invalidates calibration before continuing the study. Worker faults and timeouts stop capture and report an error; they are not converted into plausible gaze points.

## Data and privacy

Version 1.0 full-session JSON remains backward compatible with historical WebGazer files. Additive fields are:

| Field | Meaning |
| --- | --- |
| `source=webeyetrack` | Real engine provenance; injected development test doubles still use `test-double` |
| `gaze_engine.model_revision` | Pinned upstream source/model commit |
| `gaze_engine.calibration_method` | Application calibration policy identifier |
| `gaze_engine.smoothing`, `clipping` | `none`, `false` |
| sample `x`, `y` | Unsmoothed, unclipped personalized prediction, viewport CSS pixels |
| sample `model_x`, `model_y` | Base MLP output before personal mapping (v1 used a fine-tuned MLP), in the same CSS coordinate system |
| sample `captured_at_ms` | Canvas-read time relative to study session origin; also available for invalid tracking callbacks in v2 |

For WebEyeTrack, the study uses canvas-read time to exclude frames captured before the current target settled, including late invalid callbacks. WebGazer uses callback time. `t_ms` remains callback reception time. `captured_at_ms` is an application sampling timestamp, not a hardware exposure timestamp; its difference from `t_ms` does not establish full sensor-to-screen latency. Coordinate conversion uses viewport width/height and center-origin normalized PoG; it does not multiply by DPR or scroll offsets. The displayed video preview is mirrored; model input is not.

Full JSON preserves metadata and the MLP coordinates before the personal mapping. Task JSONL includes engine metadata. Sample CSV appends the new columns after the original columns. The local full-session importer whitelists the optional metadata/coordinates and rejects malformed values; it does not import facial landmarks, images, embeddings or model weights. No images, face landmarks or personal model parameters are exported or persisted to localStorage/IndexedDB.

## Assets and deployment

`scripts/sync-vendor.mjs` runs during install/dev/build. `sync-webeyetrack.mjs` downloads the two BlazeGaze files and the upstream face-landmarker task from the fixed commit, verifies their Git blob hashes, and caches them in ignored `public/vendor/webeyetrack/`. It also copies the pinned package's WASM runtime and licenses. Cached assets are verified before reuse; initial setup requires network access. A failed download or hash mismatch stops setup instead of falling back to an unpinned CDN. Deploy all of `dist/`, including `vendor/`, and provide SPA history fallback.

The application only creates the worker and loads runtime models after consent. The alternate WebGazer dependency and license notices remain intact. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Verification boundary

Unit tests exercise CSS conversion, invalid states, explicit calibration, cancellation, late callbacks/streams, worker errors/timeouts, metadata round trips, and asynchronous controller transitions. A real pretrained-model test uses synthetic preprocessing, then runs the original CNN/MLP, fits the personal mapping, resets it, and checks tensor disposal. The synthetic preprocessing is a test double, not a participant measurement.

Chrome synthetic-camera tests exercise actual local MediaPipe/WASM and BlazeGaze model loading, worker startup, invalid-frame rejection and media cleanup. Full workflow tests use labelled test-double predictions. Neither establishes human gaze accuracy, AOI validity, drift robustness or performance on real devices. These require a consented human pilot using independent target positions, actual webpage AOIs, lighting/head-motion conditions and extended sessions.
