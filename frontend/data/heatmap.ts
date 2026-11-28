import { analysisConfig } from '../../configs/analysis';
import { intervalWeight, validateAnalysisConfig } from './analysis';
import type { AnalysisConfig, AnalysisWindow, AttemptAnalysis, HeatmapGrid } from './analysisTypes';
import type { CasePage } from './types';

/** Weighted histogram followed by a separable, truncated Gaussian convolution. */
export function generateHeatmap(attempt: AttemptAnalysis, window: AnalysisWindow = 'all', config: AnalysisConfig = analysisConfig, casePage = attempt.snapshots.find(s => s.snapshot.case_page)?.snapshot.case_page): HeatmapGrid {
  validateAnalysisConfig(config);
  const pageSnapshots = casePage ? new Set(attempt.snapshots.filter(s => s.snapshot.case_page === casePage).map(s => s.raw_index)) : null;
  const { width, height } = casePage ? measureCasePage(attempt, casePage) : attempt.bounds;
  if (![width, height].every(v => Number.isFinite(v) && v > 0)) throw new Error('热图坐标范围无效');
  let step = Math.max(config.grid_step_px, Math.sqrt(width * height / config.max_grid_cells), width / config.max_grid_dimension, height / config.max_grid_dimension);
  while (Math.ceil(width / step) * Math.ceil(height / step) > config.max_grid_cells || Math.ceil(width / step) > config.max_grid_dimension || Math.ceil(height / step) > config.max_grid_dimension) step *= 1.01;
  const columns = Math.ceil(width / step); const rows = Math.ceil(height / step);
  const histogram = new Float64Array(columns * rows);
  let totalWeight = 0;
  for (const interval of attempt.intervals) {
    if (pageSnapshots && (interval.snapshot_index === null || !pageSnapshots.has(interval.snapshot_index))) continue;
    const weight = intervalWeight(interval, window);
    if (weight <= 0 || interval.x < 0 || interval.y < 0 || interval.x >= width || interval.y >= height) continue;
    histogram[Math.floor(interval.y / step) * columns + Math.floor(interval.x / step)] += weight;
    totalWeight += weight;
  }
  const grid: HeatmapGrid = { window, ...(casePage ? { case_page: casePage } : {}), bounds: { width, height }, columns, rows, step_px: step, sigma_px: config.sigma_px,
    kernel_radius_sigma: config.kernel_radius_sigma, normalization: 'sum-one', color_max_density: config.color_max_density, total_weight_ms: totalWeight, values: [] };
  if (!totalWeight) return { ...grid, values: Array.from(histogram) };
  const radius = Math.min(Math.floor(config.sigma_px * config.kernel_radius_sigma / step), Math.max(columns, rows) - 1);
  const kernel = Array.from({ length: radius + 1 }, (_, d) => Math.exp(-0.5 * (d * step / config.sigma_px) ** 2));
  const horizontal = new Float64Array(histogram.length);
  const output = new Float64Array(histogram.length);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const value = histogram[y * columns + x];
    if (!value) continue;
    for (let dx = -Math.min(radius, x); dx <= Math.min(radius, columns - x - 1); dx++) horizontal[y * columns + x + dx] += value * kernel[Math.abs(dx)];
  }
  let mass = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    let value = 0;
    for (let dy = -Math.min(radius, y); dy <= Math.min(radius, rows - y - 1); dy++) value += horizontal[(y + dy) * columns + x] * kernel[Math.abs(dy)];
    output[y * columns + x] = value; mass += value;
  }
  grid.values = Array.from(output, v => mass > 0 ? v / mass : 0);
  return grid;
}

function measureCasePage(attempt: AttemptAnalysis, casePage: CasePage): AttemptAnalysis['bounds'] {
  let [width, height] = attempt.task.viewport;
  for (const { snapshot } of attempt.snapshots) {
    if (snapshot.case_page !== casePage) continue;
    width = Math.max(width, snapshot.scroll_x + snapshot.viewport[0]);
    height = Math.max(height, snapshot.scroll_y + snapshot.viewport[1]);
    for (const element of snapshot.elements) {
      width = Math.max(width, element.x + snapshot.scroll_x + element.width);
      height = Math.max(height, element.y + snapshot.scroll_y + element.height);
    }
  }
  return { width, height };
}

/** Fixed CSS-pixel density scale; never stretch to an individual heatmap maximum. */
export function heatColor(density: number, maximum: number): [number, number, number, number] {
  const t = Math.max(0, Math.min(1, density / maximum));
  if (!t) return [0, 0, 0, 0];
  const stops = [[18, 92, 89], [85, 169, 142], [219, 234, 125], [230, 140, 60], [163, 41, 54]];
  const index = Math.min(3, Math.floor(t * 4)); const fraction = t * 4 - index;
  const rgb = stops[index].map((v, channel) => Math.round(v + (stops[index + 1][channel] - v) * fraction));
  return [rgb[0], rgb[1], rgb[2], Math.round(Math.min(0.85, t * 3) * 255)];
}
