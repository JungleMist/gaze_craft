import { cp, mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const revision = '75fbd2f5f784f2eb3a39675a8dcbf1b01c697f1c';
const destination = new URL('../public/vendor/webeyetrack/', import.meta.url);
const assets = [
  ['model.json', 'js/examples/minimal-example/public/web/model.json', '7963db6c21ef15c8d1ede988503b420960981d25'],
  ['group1-shard1of1.bin', 'js/examples/minimal-example/public/web/group1-shard1of1.bin', '4934aeb0740d32a2b02d952d2d6ce8f229ba36b6'],
  ['face_landmarker.task', 'python/webeyetrack/model_weights/face_landmarker_v2_with_blendshapes.task', 'c50c845d113e02ac6e3627b8121db7fb9a35bb4b'],
];
const blobHash = buffer => createHash('sha1').update(`blob ${buffer.length}\0`).update(buffer).digest('hex');
await mkdir(destination, { recursive: true });
for (const [name, source, expected] of assets) {
  const file = new URL(name, destination);
  try { if (blobHash(await readFile(file)) === expected) continue; } catch { /* Download missing assets. */ }
  let buffer;
  try {
    const response = await fetch(`https://raw.githubusercontent.com/RedForestAI/WebEyeTrack/${revision}/${source}`, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    buffer = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    // Install and dev must work offline (WebGazer needs no download); a production
    // build must not ship without the model, so prebuild still fails.
    const message = `WebEyeTrack asset ${name} could not be downloaded (${error instanceof Error ? error.message : error}).`;
    if (process.env.npm_lifecycle_event === 'prebuild') throw new Error(message);
    console.warn(`${message} WebEyeTrack will be unavailable until this script succeeds.`);
    continue;
  }
  if (blobHash(buffer) !== expected) throw new Error(`WebEyeTrack asset integrity mismatch: ${name}`);
  const temporary = new URL(`${name}.tmp`, destination);
  try { await writeFile(temporary, buffer); await rename(temporary, file); }
  finally { await rm(temporary, { force: true }); }
}
await cp(new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url), new URL('wasm/', destination), { recursive: true });
for (const name of ['vision_wasm_internal.js', 'vision_wasm_nosimd_internal.js']) {
  const source = await readFile(new URL(`wasm/${name}`, destination), 'utf8');
  const original = 'var ENVIRONMENT_IS_WORKER=typeof importScripts=="function";';
  if (!source.includes(original)) throw new Error('MediaPipe loader changed; review the pinned module-worker compatibility patch.');
  const moduleSource = source.replace(original, 'var ENVIRONMENT_IS_WORKER=typeof WorkerGlobalScope!=="undefined"&&self instanceof WorkerGlobalScope;');
  // ESM uses strict mode: the upstream block-scoped custom_dbg fallback
  // otherwise relies on classic-script Annex B function hoisting.
  await writeFile(new URL(`wasm/${name}.mjs`, destination), `const custom_dbg = (...args) => console.warn(...args);\n${moduleSource}\nexport default ModuleFactory;\n`);
}
await cp(new URL('../frontend/gaze/webeyetrack/vendor/LICENSE', import.meta.url), new URL('LICENSE', destination));
await cp(new URL('../frontend/gaze/webeyetrack/vendor/MEDIAPIPE-LICENSE', import.meta.url), new URL('APACHE-2.0.txt', destination));
await cp(new URL('../node_modules/ml-matrix/LICENSE', import.meta.url), new URL('ML-MATRIX-LICENSE.txt', destination));
