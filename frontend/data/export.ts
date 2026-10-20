import { validRatio } from './metrics';
import type { SessionRecord } from './types';
function csvCell(value: unknown) { const text = value === null || value === undefined ? '' : String(value); return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; }
export function serializeSession(session: SessionRecord, format: 'json' | 'jsonl' | 'csv') {
  if (format === 'json') return JSON.stringify(session, null, 2);
  if (format === 'jsonl') return session.tasks.map(task => {
    const gaze = session.samples.filter(s => s.phase === 'task' && s.attempt_id === task.attempt_id);
    // Latest validation preceding this attempt, not a later recalibration.
    const validation = session.validations.filter(v => v.ended_at_ms <= task.started_at_ms).at(-1);
    return JSON.stringify({ schema_version: session.schema_version, source: session.source, session_id: session.session_id, participant_id: session.participant_id,
      cohort: session.cohort, page_id: session.page_id, version: session.version,
      calibration_error_px: validation?.error_px ?? null, valid_gaze_ratio: validRatio(gaze),
      ...task, feedback_text: session.feedback?.text ?? '', feedback: session.feedback });
  }).join('\n') + (session.tasks.length ? '\n' : '');
  const columns = ['source', 'session_id', 'participant_id', 'page_id', 'version', 'phase', 'task_id', 'attempt_id', 't_ms', 'engine_elapsed_ms', 'x', 'y', 'scroll_x', 'scroll_y', 'valid', 'invalid_reason', 'validation_point'] as const;
  return [columns.join(','), ...session.samples.map(sample => columns.map(key => csvCell(key in sample ? sample[key as keyof typeof sample] : session[key as keyof SessionRecord])).join(','))].join('\r\n');
}
export function downloadSession(session: SessionRecord, format: 'json' | 'jsonl' | 'csv') {
  const mime = format === 'csv' ? 'text/csv' : format === 'jsonl' ? 'application/x-ndjson' : 'application/json';
  const url = URL.createObjectURL(new Blob([serializeSession(session, format)], { type: `${mime};charset=utf-8` }));
  const link = document.createElement('a'); link.href = url;
  link.download = `${session.source === 'test-double' ? 'TEST_ONLY_' : ''}${session.session_id}.${format}`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
