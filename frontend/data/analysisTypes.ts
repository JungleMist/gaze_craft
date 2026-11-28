import type { AoiSnapshot, CasePage, DataSource, DesignTokens, PageId, TaskRecord, SessionRecord, ValidationResult } from './types';

export interface AnalysisConfig {
  method_version: 'gaze-time-v1';
  max_gap_ms: number;
  min_time_coverage: number;
  sigma_px: number;
  kernel_radius_sigma: number;
  grid_step_px: number;
  max_grid_cells: number;
  max_grid_dimension: number;
  color_max_density: number;
}
export type AnalysisWindow = 'all' | '1s' | '3s';
export type CleaningReason = 'invalid-flag' | 'non-finite' | 'out-of-bounds' | 'invalid-scroll' | 'outside-task' | 'non-increasing-time' | 'paused' | 'task-mismatch';
export interface SampleAudit {
  raw_index: number;
  accepted: boolean;
  reasons: CleaningReason[];
}
export interface TimeRange { start_ms: number; end_ms: number; }
export interface GazeInterval extends TimeRange {
  raw_index: number;
  next_raw_index: number;
  active_start_ms: number;
  x: number;
  y: number;
  aoi_id: string | null;
  snapshot_index: number | null;
}
export interface WindowMetric {
  duration_ms: number;
  observed_ms: number;
  coverage: number | null;
  dwell_ms: number;
  share: number | null;
}
export interface AoiMetrics {
  aoi_id: string;
  is_target: boolean;
  first_hit_ms: number | null;
  dwell_ms: number;
  share: number | null;
  first_1s: WindowMetric;
  first_3s: WindowMetric;
}
export interface AttemptQuality {
  sample_count: number;
  accepted_count: number;
  raw_valid_ratio: number | null;
  cleaned_valid_ratio: number | null;
  temporal_available: boolean;
  active_duration_ms: number | null;
  observed_ms: number;
  time_coverage: number | null;
  unobserved_ms: number | null;
  long_gap_ms: number;
  unmapped_ms: number;
  unassigned_ms: number;
  validation: ValidationResult | null;
  eligible_for_comparison: boolean;
  reasons: string[];
}
export interface AttemptAnalysis {
  task: TaskRecord;
  quality: AttemptQuality;
  audit: SampleAudit[];
  active_ranges: TimeRange[];
  intervals: GazeInterval[];
  snapshots: { raw_index: number; snapshot: AoiSnapshot }[];
  aoi_metrics: AoiMetrics[];
  bounds: { width: number; height: number };
}
export interface SessionAnalysis {
  analysis_schema_version: '1.0';
  input_schema_version: SessionRecord['schema_version'];
  source: DataSource;
  session_id: string;
  participant_id: string;
  cohort: SessionRecord['cohort'];
  page_id: PageId;
  version: SessionRecord['version'];
  design_tokens: DesignTokens;
  config: AnalysisConfig;
  attempts: AttemptAnalysis[];
}
export interface HeatmapGrid {
  window: AnalysisWindow;
  case_page?: CasePage;
  bounds: { width: number; height: number };
  columns: number;
  rows: number;
  step_px: number;
  sigma_px: number;
  kernel_radius_sigma: number;
  normalization: 'sum-one';
  color_max_density: number;
  total_weight_ms: number;
  values: number[];
}
