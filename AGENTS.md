# Repository Guidelines

## Guidelines Entry Point

This file is the central entry point for contribution and collaboration guidelines. **This is a multi-contributor project. Follow Feature Branch + Rebase; pull requests are optional.**

- After establishing the initial project baseline, develop on a dedicated feature branch. Rebase onto current `origin/main`, resolve conflicts, and validate before integrating into `main` with a fast-forward merge.
- Every commit must include a specific subject and a detailed body covering motivation, changes, validation commands and results, impact, and limitations.
- Preserve teammates' uncommitted changes, stage only files belonging to the current task, and never rewrite shared main-branch history.

See [README.md](README.md) for workflow commands and a commit-message template. Keep this file and README.md synchronized when changing collaboration rules.

## Project Structure & Module Organization

GazeCraft is a React 19 + TypeScript attention-research prototype with a Chinese UI. Campus `event`/`course` pages support pilot capture; three internal cases (`exhibition`, `clinic`, `pickup`) drive one A/B/C optimization cycle for members M1–M3.

- `frontend/pages/`: token-driven stimulus templates (`StimulusPage.tsx`, `ServiceCase.tsx`), home, results.
- `frontend/study/`: `controller.ts` owns the consent → calibration → validation → tasks → feedback flow and session state; `Study.tsx` only renders it.
- `frontend/gaze/`: `adapter.ts` defines the engine interface and singletons. `webeyetrack/` is the default engine (BlazeGaze, pinned in `configs/gaze.ts`); `debug/` is the isolated live-debug module; WebGazer 3.5.3 remains a comparison engine.
- `frontend/data/`: session contracts, metrics, AOI capture, heatmaps, import/export. `frontend/optimizer/`: diagnosis, constrained token candidates, constraints, scoring, bundle I/O, workbench.
- `frontend/experiment/`: host console and the internal A/B/C protocol (manifest, frozen versions, receipts).
- `configs/`: page/task/answer/token definitions plus capture, analysis, optimizer, gaze, and saliency-model settings.
- `backend/`: offline optimizer and experiment tooling only (Playwright measurement, tiled saliency, rehearse/report). There is no backend service and nothing is uploaded.
- `tests/` (Vitest/jsdom) and `tests/e2e/` (Playwright). `scripts/` host Vite-based CLIs; `public/vendor/` and `optimizer-runs/` are generated and git-ignored.
- `docs/`: proposal, design contract, WebEyeTrack notes, internal experiment manual, verification log.

## Build, Test, and Development Commands

Use Node.js 22.12+ or 24 LTS and npm.

- `npm ci`: install locked dependencies; `postinstall` runs `scripts/sync-vendor.mjs`, which fetches pinned WebEyeTrack assets, copies MediaPipe WASM from `node_modules`, verifies hashes, and writes the ignored `public/vendor/`.
- `npm run model:setup`: download and SHA-256 verify the optimizer ONNX model into ignored `optimizer-runs/models/`.
- `npm run dev`: serve at `http://localhost:5173`; camera access requires localhost or HTTPS, and deployments must support SPA history fallback.
- `npm run typecheck` / `npm run lint`: check strict TypeScript and ESLint rules.
- `npm test` / `npm run test:watch`: run Vitest once or interactively.
- `npm run test:e2e`: run Playwright with installed Google Chrome (starts Vite automatically; 1366×768, 3 workers).
- `npm run build` / `npm run preview`: `tsc --noEmit` plus Vite build. `prebuild` re-syncs vendor assets and fails offline without WebEyeTrack.
- `npm run optimize -- --page <id> --sessions <files> --out <dir>`: generate constrained layout candidates offline; add `--allow-test-only` for synthetic checks; review them at `/optimizer`.
- `npm run optimize:fixtures`: write synthetic `TEST_ONLY_` sessions to `optimizer-runs/input/`.
- `npm run experiment:rehearse` / `npm run experiment:report -- <manifest>`: software rehearsal and post-experiment reporting.

For proxied environments, set `NO_PROXY=localhost,127.0.0.1,::1` when running browser tests.

## Architecture Boundaries

- Keep camera lifecycle, timers, and generation guards inside `frontend/gaze/*` adapters and `StudyController`; React components subscribe to snapshots and must not start or own media streams.
- Use `getGazeAdapter(engine)` instead of instantiating engines per component. Debug routes reuse the singleton but must not create sessions, export samples, or change study defaults.
- Keep `frontend/data/` and `frontend/optimizer/` as pure/shared modules so the offline CLI and `/optimizer` compute identical results.
- The optimizer always recomputes analysis from raw session JSON and never accepts analysis JSON as input. Test doubles are excluded unless `--allow-test-only`, and outputs then carry `TEST_ONLY_` prefixes.
- `/render/:pageId` exists only for Playwright measurement and preview; it must not write sessions. `/study/:pageId` is the participant flow; `/experiment` is the host console. Freeze B/C only after review so `version_sha256` stays stable.
- `vite.config.ts` derives `GAZECRAFT_RENDER_REVISION` from renderer sources plus `package-lock.json`; changing those files invalidates baseline/protocol hashes and frozen-version checks.
- The test-double adapter is injected only through `window.__GAZECRAFT_TEST_ADAPTER__` in dev builds; do not add a production path for it.

## Coding Style & Naming Conventions

Use two-space indentation for new TypeScript blocks, single-quoted strings, semicolons, and explicit boundary types. Preserve surrounding formatting; no formatter is configured. Strict TypeScript also rejects unused locals and parameters. Name React components in PascalCase and functions/variables in camelCase.

UI copy is Chinese; keep it consistent when editing. Reuse the tokens and layout rules in `docs/Design_Contract.md` (CSS variables, 1180px shell, 44px primary actions) and stable `data-attention-id` attributes for AOIs. Tailwind 4 is available, but existing screens mostly use CSS variables and project classes. Avoid new dependencies, gradients, and animation in study screens.

## Testing Guidelines

Use Vitest, Testing Library, and jsdom for `tests/**/*.test.ts(x)`; use Playwright for `tests/e2e/*.spec.ts`. No numeric coverage threshold is configured. Test changed behavior, especially cancellation, camera cleanup, invalid samples, calibration isolation, imports, and exports. Check UI changes at 390, 768, and 1366px, including keyboard interaction. Synthetic-camera and test-double runs do not establish human gaze accuracy; label them `TEST_ONLY`/`source=test-double`. Put generated fixtures under `optimizer-runs/`, not `test-results/`, which Playwright clears each run.

## Collaboration & Commit Guidelines

This is a multi-contributor project. Follow **Feature Branch + Rebase**; **pull requests are optional**. After the initial project baseline on `main`, perform development on focused branches such as `feature/gaze-debug`, `fix/camera-cleanup`, or `docs/study-protocol`.

Start from current `main` using `git pull --ff-only origin main`. Before integration, run `git fetch origin` and `git rebase origin/main` on the feature branch, resolve conflicts, and rerun relevant checks. Integrate with `git merge --ff-only <branch>` on updated `main`, then push. If `main` advances, rebase the feature again before integration. Never rewrite shared `main`; use `--force-with-lease` only for a personal, unshared feature branch when necessary. Inspect the working tree and preserve teammates' changes; stage only files belonging to the current task.

Every commit requires a detailed message: a specific `type(scope): imperative summary`, a blank line, and a body explaining **motivation**, **changes**, **validation commands/results**, and **limitations or compatibility impact**. For example: `feat(gaze): add live prediction debug panel`. State when checks were not run; avoid messages such as `update` or `fix bugs` without explanation. Link issues when applicable. PRs, if used, should include behavior, checks, and UI screenshots. Exclude generated assets, reports, credentials, and participant data. See `README.md` for commands and a message template.

## Privacy & Research Integrity

Require consent before camera access; stop media tracks on exit. Keep gaze coordinates in viewport CSS pixels and timestamps monotonic. Preserve failed attempts and invalid-sample markers. Keep debug data separate from experiments and label test doubles (`TEST_ONLY_` filenames, `source=test-double`). Keep model predictions and real gaze separately labeled; never use evaluation sessions as optimizer input. Preserve pinned engine revisions (WebGazer 3.5.3, WebEyeTrack commit, ONNX model hash) and the notices in `docs/THIRD_PARTY_NOTICES.md`.

## Documentation to Read First

- `experiments/README.md`: session, analysis, and optimizer data contracts.
- `docs/WebEyeTrack.md`: default engine policy, pinned upstream, privacy limits.
- `docs/Internal_ABC_Experiment.md`: A/B/C schedule, commands, freezing, reporting.
- `docs/Verification.md`: what was actually verified and which checks remain manual.
- `docs/Design_Contract.md` / `docs/Heatmap_to_CSS_Design.md`: UI and optimizer design constraints.
- `backend/README.md`: offline pipeline modules and input rules.
