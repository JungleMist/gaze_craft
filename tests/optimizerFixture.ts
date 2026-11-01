import { captureConfig } from '../configs/capture';
import { pages } from '../configs/pages';
import type { GazeSample, PageId, SessionRecord } from '../frontend/data/types';

/**
 * Explicitly synthetic (source=test-double). Gaze rests on the hero for `heroMs`, then on the
 * target, so the optimizer's diagnosis rules fire. Never a participant observation.
 */
export function optimizerSession(pageId: PageId, index: number, heroMs = 2600, durationMs = 4000): SessionRecord {
  const task = pages[pageId].tasks[0];
  const start = 100; const attempt = `attempt-${index}`;
  const elements = [{ id: 'hero', x: 100, y: 230, width: 820, height: 350 }, { id: 'title', x: 140, y: 290, width: 600, height: 80 },
    { id: task.targetAoi, x: 100, y: 600, width: 270, height: 80 }, { id: 'location', x: 390, y: 600, width: 270, height: 80 }, { id: 'cta', x: 960, y: 520, width: 240, height: 48 }]
    .filter((e, i, all) => all.findIndex(o => o.id === e.id) === i);
  const samples: GazeSample[] = Array.from({ length: durationMs / 50 + 1 }, (_, i) => {
    const t = start + i * 50; const onHero = t - start < heroMs + index * 100;
    return { phase: 'task', task_id: task.id, attempt_id: attempt, t_ms: t, engine_elapsed_ms: t, x: onHero ? 700 : 200, y: onHero ? 480 : 640, scroll_x: 0, scroll_y: 0, valid: true, invalid_reason: null, validation_point: null };
  });
  return {
    schema_version: '1.0', source: 'test-double', session_id: `TEST_ONLY_optimizer_${pageId}_${index}`, participant_id: `TEST_ONLY_anon_${index}`, cohort: 'development', page_id: pageId, version: 'A',
    created_at: '2026-11-01T00:00:00Z', consent_at: '2026-11-01T00:00:00Z', clock: 'performance.now relative to session start; milliseconds', viewport: [1366, 768], dpr: 1,
    design_tokens: { ...pages[pageId].tokens }, capture_config: { ...captureConfig }, calibration_attempts: 1,
    validations: [{ started_at_ms: 0, ended_at_ms: 50, error_px: 40, valid_ratio: 1, passed: true, points: Array.from({ length: 5 }, () => ({ x: 100, y: 100, sample_count: 5, valid_count: 5, error_px: 40 })) }],
    tasks: [{ attempt_id: attempt, task_id: task.id, target_aoi: task.targetAoi, order: 1, answer: 'fixture', viewport: [1366, 768], dpr: 1, started_at_ms: start, ended_at_ms: start + durationMs, paused_ms: 0, completion_time_ms: durationMs, completed: true, correct: index !== 0, end_reason: 'submitted' }],
    samples, aoi_snapshots: [{ task_id: task.id, attempt_id: attempt, t_ms: start, scroll_x: 0, scroll_y: 0, viewport: [1366, 768], elements }],
    events: [], feedback: null, status: 'completed',
  };
}
