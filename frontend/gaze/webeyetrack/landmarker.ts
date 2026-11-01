import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

export async function createFaceLandmarker(baseUrl: string): Promise<FaceLandmarker> {
  const files = await FilesetResolver.forVisionTasks(`${baseUrl}/wasm`);
  // MediaPipe 0.10.18's loader calls importScripts/document, which are absent
  // in module workers. The build-time ESM wrapper preserves its factory and
  // wasm while recognizing WorkerGlobalScope; no eval or external CDN needed.
  const { default: factory } = await import(/* @vite-ignore */ `${files.wasmLoaderPath}.mjs`);
  (globalThis as typeof globalThis & { ModuleFactory?: unknown }).ModuleFactory = factory;
  return FaceLandmarker.createFromOptions({ ...files, wasmLoaderPath: '' }, {
    baseOptions: { modelAssetPath: `${baseUrl}/face_landmarker.task`, delegate: 'CPU' },
    outputFacialTransformationMatrixes: true, runningMode: 'IMAGE', numFaces: 1,
  });
}
