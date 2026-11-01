# Repository Guidelines

## Guidelines Entry Point

This file is the central entry point for contribution and collaboration guidelines. **This is a multi-contributor project. Follow Feature Branch + Rebase; pull requests are optional.**

- After establishing the initial project baseline, develop on a dedicated feature branch. Rebase onto current `origin/main`, resolve conflicts, and validate before integrating into `main` with a fast-forward merge.
- Every commit must include a specific subject and a detailed body covering motivation, changes, validation commands and results, impact, and limitations.
- Preserve teammates' uncommitted changes, stage only files belonging to the current task, and never rewrite shared main-branch history.

See [README.md](README.md) for workflow commands and a commit-message template. Keep this file and README.md synchronized when changing collaboration rules.

## Project Structure & Module Organization

GazeCraft is a React/TypeScript frontend for attention research. `frontend/pages/` contains campus templates and results; `frontend/study/` owns experiment flow; `frontend/gaze/` wraps WebGazer, including the isolated `debug/` module. Shared contracts, metrics, AOI capture, and exports live in `frontend/data/`; `frontend/optimizer/` holds diagnosis, constrained token candidates, scoring, and the review workbench. `configs/` defines tasks, answers, design tokens, calibration, analysis, and optimizer settings.

Tests live in `tests/`, with browser scenarios in `tests/e2e/`. `public/` contains static assets; `scripts/sync-webgazer.mjs` generates ignored `public/vendor/` resources from installed dependencies. `backend/` contains the offline optimizer CLI (Playwright measurement, tiled saliency); no backend service exists. `experiments/` documents data contracts. Consult `docs/` for the proposal, design contract, and verification boundaries.

## Build, Test, and Development Commands

Use Node.js 22.12+ or 24 LTS and npm.

- `npm ci`: install locked dependencies and copy WebGazer assets.
- `npm run dev`: serve at `http://localhost:5173`.
- `npm run typecheck` / `npm run lint`: check strict TypeScript and ESLint rules.
- `npm test` / `npm run test:watch`: run Vitest once or interactively.
- `npm run test:e2e`: run Playwright with installed Google Chrome; starts Vite automatically.
- `npm run build` / `npm run preview`: produce and preview `dist/`.
- `npm run optimize -- --page <id> --sessions <files> --out <dir>`: generate constrained layout candidates offline; review them at `/optimizer`.

For proxied environments, set `NO_PROXY=localhost,127.0.0.1,::1` when running browser tests.

## Coding Style & Naming Conventions

Use two-space indentation for new TypeScript blocks, single-quoted strings, semicolons, and explicit boundary types. Preserve surrounding formatting; no formatter is configured. Name React components in PascalCase and functions/variables in camelCase. Reuse CSS variables and stable `data-attention-id` attributes. Keep camera lifecycle logic outside components and experiment state in its controller.

## Testing Guidelines

Use Vitest, Testing Library, and jsdom for `tests/**/*.test.ts(x)`; use Playwright for `tests/e2e/*.spec.ts`. No numeric coverage threshold is configured. Test changed behavior, especially cancellation, camera cleanup, invalid samples, calibration isolation, and exports. Check UI changes at 390, 768, and 1366px, including keyboard interaction. Synthetic-camera tests do not establish human gaze accuracy.

## Collaboration & Commit Guidelines

This is a multi-contributor project. Follow **Feature Branch + Rebase**; **pull requests are optional**. After the initial project baseline on `main`, perform development on focused branches such as `feature/gaze-debug`, `fix/camera-cleanup`, or `docs/study-protocol`.

Start from current `main` using `git pull --ff-only origin main`. Before integration, run `git fetch origin` and `git rebase origin/main` on the feature branch, resolve conflicts, and rerun relevant checks. Integrate with `git merge --ff-only <branch>` on updated `main`, then push. If `main` advances, rebase the feature again before integration. Never rewrite shared `main`; use `--force-with-lease` only for a personal, unshared feature branch when necessary. Inspect the working tree and preserve teammates' changes; stage only files belonging to the current task.

Every commit requires a detailed message: a specific `type(scope): imperative summary`, a blank line, and a body explaining **motivation**, **changes**, **validation commands/results**, and **limitations or compatibility impact**. For example: `feat(gaze): add live prediction debug panel`. State when checks were not run; avoid messages such as `update` or `fix bugs` without explanation. Link issues when applicable. PRs, if used, should include behavior, checks, and UI screenshots. Exclude generated assets, reports, credentials, and participant data. See `README.md` for commands and a message template.

## Privacy & Research Integrity

Require consent before camera access; stop media tracks on exit. Keep gaze coordinates in viewport CSS pixels and timestamps monotonic. Preserve failed attempts and invalid-sample markers. Keep debug data separate from experiments and label test doubles. Preserve WebGazer's pinned version and license notices.
