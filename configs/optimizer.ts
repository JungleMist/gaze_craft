import { analysisConfig } from './analysis';
import type { OptimizerConfig } from '../frontend/optimizer/types';

// Development defaults; freeze thresholds, weights and tiling after pilot data, before evaluation.
export const optimizerConfig: OptimizerConfig = {
  method_version: 'token-search-v1',
  diagnosis: { min_attempts: 3, slow_first_hit_ms: 2000, min_target_share_3s: 0.15, max_competitor_share_3s: 0.35, min_accuracy: 0.8, min_feedback_mentions: 2 },
  domain: {
    titleSize: [40, 48, 56, 64],
    gap: [16, 20, 24, 28, 32],
    heroHeight: [200, 240, 280, 320, 350],
    informationLayout: ['columns', 'stack'],
    factsPlacement: ['default', 'raised'],
    factEmphasis: [0, 1, 2],
    heroArtScale: [0.6, 0.8, 1],
  },
  search: { max_ops_per_candidate: 2, max_candidates: 40 },
  weights: { task: {}, lambda_distraction: 0.5, lambda_edit: 0.02, distractor_aois: ['hero'] },
  constraints: { min_cta_px: 44, max_target_area_ratio: 1.6, min_contrast_normal: 4.5, min_contrast_large: 3 },
  viewports: [[1366, 768], [390, 844]],
  tiling: { overlap: 0.25, min_overlap: 0.1, max_tiles: 16, depth_prior: { kind: 'exponential', tau_viewports: 1.5 } },
  grid_step_px: analysisConfig.grid_step_px,
  top_k: 3,
};
