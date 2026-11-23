import type { DataSource, LayoutTokens, PageId } from '../data/types';

export type TokenKey = keyof LayoutTokens;
export type TokenDomain = { [K in TokenKey]: readonly LayoutTokens[K][] };

export interface DiagnosisConfig {
  min_attempts: number;
  slow_first_hit_ms: number;
  min_target_share_3s: number;
  max_competitor_share_3s: number;
  min_accuracy: number;
  min_feedback_mentions: number;
}
export interface TilingConfig { overlap: number; min_overlap: number; max_tiles: number; depth_prior: DepthPrior; }
export type DepthPrior = { kind: 'none' } | { kind: 'exponential'; tau_viewports: number };
export interface OptimizerConfig {
  method_version: 'token-search-v1';
  diagnosis: DiagnosisConfig;
  domain: TokenDomain;
  search: { max_ops_per_candidate: number; max_candidates: number };
  weights: { task: Record<string, number>; lambda_distraction: number; lambda_edit: number; distractor_aois: string[] };
  constraints: { min_cta_px: number; max_target_area_ratio: number; min_contrast_normal: number; min_contrast_large: number };
  viewports: [number, number][];
  tiling: TilingConfig;
  grid_step_px: number;
  top_k: number;
}

export type FindingKind = 'target-slow-discovery' | 'target-missed-early' | 'distractor-early-capture' | 'task-error' | 'feedback-location-hard';
export interface Evidence { metric: string; value: number | null; threshold: number; comparison: '>' | '<' | '>='; n_attempts: number; session_ids: string[]; note?: string; }
export interface Finding { kind: FindingKind; task_id: string; target_aoi: string; competitor_aoi: string | null; evidence: Evidence[]; }
export type FeedbackCode = 'location-hard' | 'distracting';
/** Researcher-coded open feedback; the optimizer does no automatic text interpretation. */
export interface CodedFeedback { session_id: string; task_id: string | null; code: FeedbackCode; }
export interface AttemptRef { session_id: string; attempt_id: string; task_id: string; }
export interface ExcludedAttempt extends AttemptRef { reasons: string[]; }
export interface Diagnosis { findings: Finding[]; used: AttemptRef[]; excluded: ExcludedAttempt[]; test_only: boolean; }

export type OperationId = 'reduce-hero' | 'shrink-hero-art' | 'reduce-title' | 'emphasize-facts' | 'raise-facts' | 'increase-gap' | 'switch-layout';
export interface Operation {
  id: OperationId;
  tokens: TokenKey[];
  addresses: FindingKind[];
  when?: (finding: Finding) => boolean;
  apply(tokens: LayoutTokens, domain: TokenDomain): LayoutTokens[];
  rationale(finding: Finding): string;
}
export interface Candidate { id: string; page_id: PageId; tokens: LayoutTokens; operations: OperationId[]; finding_refs: number[]; edit_cost: number; rationale: string[]; }

export interface Box { id: string; x: number; y: number; width: number; height: number; }
export interface ContrastIssue { text: string; ratio: number; required: number; }
/** All geometry in document CSS px of the /render route at DPR 1. */
export interface Measurement {
  viewport: [number, number];
  document: [number, number];
  aois: Box[];
  horizontal_overflow: boolean;
  clipped: string[];
  headings: string[];
  focus_order: string[];
  contrast: { checker: 'gazecraft-wcag-aa-v1'; failures: ContrastIssue[]; incomplete: number };
  fixed_elements: number;
  background: string;
  screenshot: string | null;
}
export interface ConstraintResult { id: string; viewport: [number, number]; hard: boolean; passed: boolean; detail: string; }

export interface ModelProvenance { name: string; variant: '1s' | '3s' | '7s' | 'heuristic'; precision: string; sha256: string | null; license: string; }
export interface Tile { index: number; y: number; width: number; height: number; content_height: number; }
export interface TilePlan { region_height: number; tile_width: number; tile_height: number; stride: number; overlap: number; aspect_error: number; tiles: Tile[]; }
export interface SaliencyGrid {
  source: 'model' | 'baseline';
  model: ModelProvenance;
  region: 'viewport' | 'full-page';
  tile_plan: TilePlan;
  depth_prior: DepthPrior;
  columns: number; rows: number; step_px: number;
  /** Row-major, sum-one over the region, document CSS px from (0,0). */
  values: number[];
}
export interface TaskScore { task_id: string; target_aoi: string; attention: number; area_fraction: number; area_normalized: number | null; }
export interface CandidateScore { tasks: TaskScore[]; distraction: number; edit_cost: number; objective: number; first_glance: TaskScore[] | null; }

export interface EvaluatedCandidate extends Candidate {
  measurements: Measurement[];
  constraints: ConstraintResult[];
  feasible: boolean;
  score: CandidateScore | null;
  error: string | null;
  predicted: SaliencyGrid | null;
}
export interface CandidateBundle {
  bundle_schema_version: '1.0';
  method_version: 'token-search-v1';
  created_at: string;
  test_only: boolean;
  page_id: PageId;
  base_version: 'A' | 'B';
  base_tokens: LayoutTokens;
  parent_sha256?: string;
  ready_to_freeze?: boolean;
  history?: { finding: Finding; previous?: Finding; status: '持续' | '新增' | '缓解' | '待核实' }[];
  inputs: { session_hashes?: Record<string,string>; sources: DataSource[]; session_ids: string[]; analysis_method_version: string | null; used: AttemptRef[]; excluded: ExcludedAttempt[]; feedback_codes: number };
  config: OptimizerConfig;
  saliency: ModelProvenance;
  findings: Finding[];
  base: EvaluatedCandidate;
  candidates: EvaluatedCandidate[];
  top: string[];
  labels: { predicted: '模型预测注意力（非真实眼动）'; observed: '开发队列真实眼动' | 'TEST ONLY 合成眼动' };
}

export type DecisionAction = 'accept' | 'reject' | 'undo';
export interface Decision { candidate_id: string; action: DecisionAction; reason: string; at: string; }
export interface FrozenVersion {
  frozen_schema_version: '1.0';
  test_only: boolean;
  page_id: PageId;
  version: 'B' | 'C';
  derived_from: 'A' | 'B';
  tokens: LayoutTokens;
  candidate_id: string;
  bundle_sha256: string;
  decisions: Decision[];
  frozen_at: string;
  parent_sha256?: string;
  version_sha256?: string;
  findings?: Finding[];
  session_ids?: string[];
  session_hashes?: Record<string,string>;
  prediction?: { model: ModelProvenance; parent: CandidateScore | null; selected: CandidateScore | null };
}
