export const caseIds = ['exhibition', 'clinic', 'pickup'] as const;
export type CaseId = typeof caseIds[number];
export const casePageLabels = { overview: '案例首页', details: '业务信息', guide: '到访指引', policies: '规则与安排' } as const;
export type CasePage = keyof typeof casePageLabels;
export const isCasePage = (value: unknown): value is CasePage => typeof value === 'string' && Object.hasOwn(casePageLabels, value);
export type PageId = 'event' | 'course' | CaseId;
export type Version = 'A' | 'B' | 'C';
export type Member = 'M1' | 'M2' | 'M3';
export type Round = 'A0' | 'B0' | 'retest';
export interface Assignment {
  page_id: CaseId; participant_id: Member; round: Round; version: Version;
  version_sha256: string; tokens: LayoutTokens; test_only: boolean;
}
export type DataSource = 'webeyetrack' | 'webgazer' | 'test-double';
export type Phase = 'calibration' | 'validation' | 'task';
export interface DesignTokens { titleSize: number; gap: number; heroHeight: number; informationLayout: 'columns' | 'stack'; }
/** Optimizer-editable layout. Extends, never replaces, the SessionRecord 1.0 token snapshot. */
export interface LayoutTokens extends DesignTokens { factsPlacement: 'default' | 'raised'; factEmphasis: 0 | 1 | 2; heroArtScale: 0.6 | 0.8 | 1; }
export interface TaskDefinition { id: string; prompt: string; targetAoi: string; acceptedAnswers: string[]; }
export interface PageDefinition { id: PageId; name: string; eyebrow: string; title: string; description: string; facts: { id: string; label: string; value: string }[]; tasks: TaskDefinition[]; tokens: DesignTokens; }
export interface CaptureConfig { calibrationClicks: number; validationDurationMs: number; validationSettleMs: number; maxErrorPx: number; minValidRatio: number; minValidationSamplesPerPoint: number; }
export interface GazeSample {
  phase: Phase; task_id: string | null; attempt_id: string | null; t_ms: number; engine_elapsed_ms: number | null;
  x: number | null; y: number | null; scroll_x: number; scroll_y: number;
  valid: boolean; invalid_reason: 'tracking-lost' | 'non-finite' | 'out-of-bounds' | null;
  validation_point: number | null;
  model_x?: number | null; model_y?: number | null; captured_at_ms?: number | null;
}
export interface AoiSnapshot { task_id: string; attempt_id: string; t_ms: number; scroll_x: number; scroll_y: number; viewport: [number, number]; case_page?: CasePage; elements: { id: string; x: number; y: number; width: number; height: number }[]; }
export interface TaskRecord {
  attempt_id: string; task_id: string; target_aoi: string; order: number; answer: string;
  viewport: [number, number]; dpr: number; started_at_ms: number; ended_at_ms: number; paused_ms: number; completion_time_ms: number;
  completed: boolean; correct: boolean; end_reason: 'submitted' | 'abandoned' | 'viewport-changed' | 'exited' | 'navigation';
}
export interface BehaviorEvent { type: 'click' | 'scroll' | 'visibility' | 'pause' | 'resume' | 'resize' | 'case-page'; task_id: string | null; attempt_id: string | null; t_ms: number; detail: Record<string, string | number | boolean | null>; }
export interface ValidationPoint { x: number; y: number; sample_count: number; valid_count: number; error_px: number | null; }
export interface ValidationResult { started_at_ms: number; ended_at_ms: number; error_px: number | null; valid_ratio: number; passed: boolean; points: ValidationPoint[]; }
export interface FeedbackRecord { ease: number; clarity: number; distraction: number; satisfaction: number; text: string; }
export interface SessionRecord {
  schema_version: '1.0' | '1.1'; session_id: string; participant_id: string; source: DataSource;
  cohort: 'development' | 'internal-retest'; page_id: PageId; version: Version;
  round?: Round; version_sha256?: string; task_order?: string[]; created_at: string;
  clock: 'performance.now relative to session start; milliseconds'; viewport: [number, number]; dpr: number;
  design_tokens: DesignTokens; capture_config: CaptureConfig; consent_at: string;
  calibration_attempts: number; validations: ValidationResult[];
  gaze_engine?: { model_revision: string; calibration_method: string; smoothing: 'none'; clipping: false };
  samples: GazeSample[]; tasks: TaskRecord[]; aoi_snapshots: AoiSnapshot[]; events: BehaviorEvent[];
  feedback: FeedbackRecord | null; status: 'in-progress' | 'completed' | 'exited';
}
