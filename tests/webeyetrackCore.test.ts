// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as tf from '@tensorflow/tfjs';
import { WebEyeTrackCore } from '../frontend/gaze/webeyetrack/core';

const detection = vi.hoisted(() => ({ visible: true, open: true, close: vi.fn() }));
vi.mock('../frontend/gaze/webeyetrack/landmarker', () => ({
  createFaceLandmarker: async () => ({
    detect: () => ({ faceLandmarks: detection.visible ? [Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }))] : [], facialTransformationMatrixes: [{}] }),
    close: detection.close,
  }),
}));
// Preprocessing is a labelled test double. The encoder, trained weights,
// regression head, fitting, reset and tensor disposal below are real TF.js.
vi.mock('../frontend/gaze/webeyetrack/vendor/mathUtils', () => ({
  computeEAR: () => detection.open ? 0.3 : 0.1,
  translateMatrix: () => ({}), estimateFaceWidth: () => 15,
  faceReconstruction: () => [{}, []], createPerspectiveMatrix: () => ({}), createIntrinsicsMatrix: () => ({}),
  getHeadVector: () => [0, 0, -1], computeFaceOrigin3D: () => [0, 0, 60],
  obtainEyePatch: () => ({ width: 512, height: 128, data: new Uint8Array(512 * 128 * 4).fill(127) }),
}));
vi.mock('@tensorflow/tfjs', async importOriginal => {
  const actual = await importOriginal<typeof import('@tensorflow/tfjs')>();
  const { readFileSync } = await import('node:fs');
  const model = JSON.parse(readFileSync(new URL('../public/vendor/webeyetrack/model.json', import.meta.url), 'utf8'));
  const weights = readFileSync(new URL('../public/vendor/webeyetrack/group1-shard1of1.bin', import.meta.url));
  return { ...actual, loadLayersModel: () => actual.loadLayersModel(actual.io.fromMemory({
    modelTopology: model.modelTopology, weightSpecs: model.weightsManifest[0].weights, weightData: Uint8Array.from(weights).buffer,
  })) };
});

let core: WebEyeTrackCore | undefined;
afterEach(() => { core?.dispose(); core = undefined; detection.visible = true; detection.open = true; });
describe('real pretrained BlazeGaze model lifecycle with synthetic preprocessing', () => {
  it('fits only explicit samples, clears the personal mapping, and releases tensors', async () => {
    const initialCount = tf.memory().numTensors;
    core = new WebEyeTrackCore(); await core.initialize('local-test-assets');
    const frame = { width: 640, height: 480, data: new Uint8ClampedArray(640 * 480 * 4) } as ImageData;
    const baseline = core.step(frame, 1, 100);
    expect(baseline.status).toBe('open'); expect(baseline.normPog!.every(Number.isFinite)).toBe(true);
    detection.open = false;
    expect(core.step(frame, 2, 200)).toEqual({ status: 'closed', frameId: 2, capturedAt: 200 });
    expect(() => core!.calibrate(1, [0, 0])).toThrow();
    detection.open = true;
    let id = 10;
    for (const y of [-0.35, 0, 0.35]) for (const x of [-0.4, 0, 0.4]) {
      core.step(frame, ++id, id * 10); core.calibrate(id, [x, y]);
      expect(() => core!.calibrate(id, [x, y])).toThrow('等待新的有效画面');
    }
    core.fit([1366, 768]);
    expect(core.step(frame, 30, 300).normPog!.every(Number.isFinite)).toBe(true);
    core.reset();
    const reset = core.step(frame, 31, 310);
    expect(reset.normPog![0]).toBeCloseTo(baseline.normPog![0], 5);
    expect(reset.normPog![1]).toBeCloseTo(baseline.normPog![1], 5);
    detection.visible = false;
    expect(core.step(frame, 32, 320)).toEqual({ status: 'no-face', frameId: 32, capturedAt: 320 });
    core.dispose(); core = undefined;
    expect(tf.memory().numTensors).toBe(initialCount);
  }, 30000);
});
