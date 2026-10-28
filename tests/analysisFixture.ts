import { captureConfig } from '../configs/capture';
import { pages } from '../configs/pages';
import type { GazeSample, SessionRecord } from '../frontend/data/types';

export function taskSample(t_ms: number, patch: Partial<GazeSample> = {}): GazeSample {
  return { phase: 'task', task_id: 'find_title', attempt_id: 'attempt', t_ms, engine_elapsed_ms: t_ms, x: 120, y: 120, scroll_x: 0, scroll_y: 0, valid: true, invalid_reason: null, validation_point: null, ...patch };
}
/** Explicitly synthetic; never a participant observation. */
export function analysisFixture(): SessionRecord {
  return {
    schema_version: '1.0', source: 'test-double', session_id: 'synthetic-analysis', participant_id: 'TEST_ONLY_anon', cohort: 'development', page_id: 'event', version: 'A',
    created_at: '2026-10-21T00:00:00Z', consent_at: '2026-10-21T00:00:00Z', clock: 'performance.now relative to session start; milliseconds', viewport: [800, 600], dpr: 2,
    design_tokens: { ...pages.event.tokens }, capture_config: { ...captureConfig }, calibration_attempts: 1,
    validations: [{ started_at_ms: 0, ended_at_ms: 50, error_px: 25, valid_ratio: 1, passed: true, points: Array.from({ length: 5 }, () => ({ x: 120, y: 120, sample_count: 5, valid_count: 5, error_px: 25 })) }],
    tasks: [{ attempt_id: 'attempt', task_id: 'find_title', target_aoi: 'title', order: 1, answer: 'fixture', viewport: [800, 600], dpr: 2, started_at_ms: 100, ended_at_ms: 1100, paused_ms: 0, completion_time_ms: 1000, completed: false, correct: false, end_reason: 'abandoned' }],
    samples: Array.from({ length: 11 }, (_, i) => taskSample(100 + i * 100)),
    aoi_snapshots: [{ task_id: 'find_title', attempt_id: 'attempt', t_ms: 100, scroll_x: 0, scroll_y: 0, viewport: [800, 600], elements: [{ id: 'hero', x: 20, y: 50, width: 600, height: 300 }, { id: 'title', x: 100, y: 100, width: 100, height: 80 }] }],
    events: [], feedback: null, status: 'exited',
  };
}
