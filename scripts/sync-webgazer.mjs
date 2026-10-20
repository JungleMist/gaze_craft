import { cp, mkdir } from 'node:fs/promises';
// The pinned official package ships its own face mesh WASM/model files. Serve
// them from our origin: never resolve relative to /study/:pageId or a CDN.
await mkdir(new URL('../public/vendor/', import.meta.url), { recursive: true });
await cp(new URL('../node_modules/webgazer/dist/mediapipe/', import.meta.url), new URL('../public/vendor/mediapipe/', import.meta.url), { recursive: true });
await cp(new URL('../node_modules/webgazer/LICENSE.md', import.meta.url), new URL('../public/vendor/WEBGAZER-LICENSE.md', import.meta.url));
console.log('WebGazer face mesh assets and license synced to public/vendor.');
