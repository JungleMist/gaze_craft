# Third-party notices

WebGazer.js 3.5.3, Copyright (C) 2016–2026 Brown WebGazer Team, is licensed under GPL-3.0-or-later. Source: https://github.com/brownhci/WebGazer. The official npm distribution is pinned in package-lock.json; no third-party fork is substituted.

The unmodified WebGazer bundle is emitted as a lazy-loaded asset. `scripts/sync-webgazer.mjs` copies the bundled MediaPipe face mesh WASM/model resources and the original WebGazer license to `public/vendor/`; the production build includes these files. License text is available in `node_modules/webgazer/LICENSE.md` and served at `/vendor/WEBGAZER-LICENSE.md`. MediaPipe Face Mesh is provided by Google under Apache-2.0; preserve the copyright/license headers embedded in the distributed JavaScript. Bundled transitive dependencies retain their upstream license terms.

This project has no separate project-wide license grant at this stage. Distribution incorporating GPL software must respect that dependency's license. Do not describe WebGazer as MIT licensed.
