import type { ModelProvenance } from '../../frontend/optimizer/types';
import { MODEL_HEIGHT, MODEL_WIDTH } from './tiling';

export interface RgbImage { width: number; height: number; /** HWC, 0–255 */ data: Uint8Array; }
export interface SaliencyModel { provenance: ModelProvenance; close?(): Promise<void>; predict(image: RgbImage): Promise<Float32Array>; }

function boxBlur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) { row += source[y * width + x]; integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + row; }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const x0 = Math.max(0, x - radius); const x1 = Math.min(width, x + radius + 1); const y0 = Math.max(0, y - radius); const y1 = Math.min(height, y + radius + 1);
    const sum = integral[y1 * (width + 1) + x1] - integral[y0 * (width + 1) + x1] - integral[y1 * (width + 1) + x0] + integral[y0 * (width + 1) + x0];
    out[y * width + x] = sum / ((x1 - x0) * (y1 - y0));
  }
  return out;
}

/**
 * HotGaze-style fast heuristic, not a learned model: smoothed local luminance contrast mixed with a
 * Gaussian centre bias. Used when no ONNX model is available; outputs are labelled `baseline`.
 */
export function heuristicSaliency(image: RgbImage, contrastWeight = 0.7): Float32Array {
  if (image.width !== MODEL_WIDTH || image.height !== MODEL_HEIGHT || image.data.length !== MODEL_WIDTH * MODEL_HEIGHT * 3) throw new Error('基线输入必须是 320×240 RGB');
  const n = MODEL_WIDTH * MODEL_HEIGHT;
  const luminance = new Float32Array(n);
  for (let i = 0; i < n; i++) luminance[i] = (0.2126 * image.data[i * 3] + 0.7152 * image.data[i * 3 + 1] + 0.0722 * image.data[i * 3 + 2]) / 255;
  const mean = boxBlur(luminance, MODEL_WIDTH, MODEL_HEIGHT, 8);
  const contrast = new Float32Array(n);
  for (let i = 0; i < n; i++) contrast[i] = Math.abs(luminance[i] - mean[i]);
  const smooth = boxBlur(boxBlur(contrast, MODEL_WIDTH, MODEL_HEIGHT, 6), MODEL_WIDTH, MODEL_HEIGHT, 6);
  const max = smooth.reduce((a, b) => Math.max(a, b), 0);
  const out = new Float32Array(n);
  for (let y = 0; y < MODEL_HEIGHT; y++) for (let x = 0; x < MODEL_WIDTH; x++) {
    const dx = (x + 0.5) / MODEL_WIDTH - 0.5; const dy = (y + 0.5) / MODEL_HEIGHT - 0.5;
    const centre = Math.exp(-(dx * dx + dy * dy) / (2 * 0.3 * 0.3));
    out[y * MODEL_WIDTH + x] = contrastWeight * (max > 0 ? smooth[y * MODEL_WIDTH + x] / max : 0) + (1 - contrastWeight) * centre;
  }
  return out;
}

export const baselineModel: SaliencyModel = {
  provenance: { name: 'gazecraft-heuristic-contrast-centre', variant: 'heuristic', precision: 'fp32', sha256: null, license: 'project source' },
  predict: async image => heuristicSaliency(image),
};

/** HWC uint8 → CHW float32, keeping the 0–255 range expected by the Foveacast export. */
export function toNchw(image: RgbImage): Float32Array {
  const plane = image.width * image.height;
  const out = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) for (let c = 0; c < 3; c++) out[c * plane + i] = image.data[i * 3 + c];
  return out;
}
