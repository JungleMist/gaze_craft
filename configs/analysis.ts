import type { AnalysisConfig } from '../frontend/data/analysisTypes';

// Development defaults; freeze and validate with human pilot data before evaluation.
export const analysisConfig: AnalysisConfig = {
  method_version: 'gaze-time-v1',
  max_gap_ms: 250,
  min_time_coverage: 0.7,
  sigma_px: 60,
  kernel_radius_sigma: 3,
  grid_step_px: 8,
  max_grid_cells: 1_000_000,
  max_grid_dimension: 8192,
  color_max_density: 0.00005,
};
