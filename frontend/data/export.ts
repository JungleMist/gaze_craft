import { validRatio } from './metrics';
import { analyzeSession, casePagePath } from './analysis';
import { generateHeatmap } from './heatmap';
import type { SessionAnalysis } from './analysisTypes';
import type { SessionRecord } from './types';
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  // Imported identifiers are untrusted text. Keep numeric coordinates numeric.
  if (typeof value === 'string' && /^[=+@-]/.test(text.trimStart())) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
export function serializeSession(session: SessionRecord, format: 'json' | 'jsonl' | 'csv') {
  if (format === 'json') return JSON.stringify(session, null, 2);
  if (format === 'jsonl') {
    const analysis = analyzeSession(session);
    return session.tasks.map((task, index) => {
      const gaze = session.samples.filter(s => s.phase === 'task' && s.attempt_id === task.attempt_id);
      // Share the same preceding validation with the nested analysis summary.
      const validation = analysis.attempts[index].quality.validation;
      return JSON.stringify({ schema_version: session.schema_version, source: session.source, session_id: session.session_id, participant_id: session.participant_id,
        cohort: session.cohort, page_id: session.page_id, version: session.version, round: session.round, version_sha256: session.version_sha256, gaze_engine: session.gaze_engine,
        calibration_error_px: validation?.error_px ?? null, valid_gaze_ratio: validRatio(gaze),
        ...task, feedback_text: session.feedback?.text ?? '', feedback: session.feedback,
        gaze_analysis: { method_version: analysis.config.method_version, config: analysis.config, quality: analysis.attempts[index].quality, aoi_metrics: analysis.attempts[index].aoi_metrics } });
    }).join('\n') + (session.tasks.length ? '\n' : '');
  }
  const columns = ['source', 'session_id', 'participant_id', 'page_id', 'version', 'phase', 'task_id', 'attempt_id', 't_ms', 'engine_elapsed_ms', 'x', 'y', 'scroll_x', 'scroll_y', 'valid', 'invalid_reason', 'validation_point', 'captured_at_ms', 'model_x', 'model_y', 'model_revision', 'calibration_method', 'smoothing', 'clipping'];
  return [columns.join(','), ...session.samples.map(sample => {
    const record: Record<string, unknown> = { ...session, ...session.gaze_engine, ...sample };
    return columns.map(key => csvCell(record[key])).join(',');
  })].join('\r\n');
}
export function downloadSession(session: SessionRecord, format: 'json' | 'jsonl' | 'csv') {
  const mime = format === 'csv' ? 'text/csv' : format === 'jsonl' ? 'application/x-ndjson' : 'application/json';
  downloadBlob(new Blob([serializeSession(session, format)], { type: `${mime};charset=utf-8` }), `${session.source === 'test-double' ? 'TEST_ONLY_' : ''}${session.session_id}.${format}`);
}
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url;
  link.download = Array.from(filename, char => char === '/' || char === '\\' || char.charCodeAt(0) < 32 ? '_' : char).join('');
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function serializeAnalysis(analysis: SessionAnalysis, format: 'json' | 'csv'): string {
  if (format === 'json') return JSON.stringify({ ...analysis, heatmaps: analysis.attempts.flatMap(attempt => {
    const pages = [...new Set(casePagePath(attempt))];
    return (pages.length ? pages : [undefined]).map(page => ({ attempt_id: attempt.task.attempt_id, grid: generateHeatmap(attempt, 'all', analysis.config, page) }));
  }) }, null, 2);
  const columns = ['source', 'session_id', 'participant_id', 'cohort', 'page_id', 'version', 'analysis_schema_version', 'method_version', 'analysis_config', 'attempt_id', 'task_id', 'completed', 'correct', 'end_reason', 'calibration_error_px', 'eligible_for_comparison', 'quality_reasons', 'raw_valid_ratio', 'cleaned_valid_ratio', 'time_coverage', 'observed_ms', 'unobserved_ms', 'long_gap_ms', 'unmapped_ms', 'unassigned_ms', 'aoi_id', 'is_target', 'first_hit_ms', 'dwell_ms', 'share', 'first_1s_duration_ms', 'first_1s_share', 'first_1s_coverage', 'first_3s_duration_ms', 'first_3s_share', 'first_3s_coverage'];
  const rows = analysis.attempts.flatMap(attempt => attempt.aoi_metrics.map(aoi => {
    const record: Record<string, unknown> = { ...analysis, ...attempt.task, ...attempt.quality, ...aoi, method_version: analysis.config.method_version, analysis_config: JSON.stringify(analysis.config),
      calibration_error_px: attempt.quality.validation?.error_px ?? null, quality_reasons: attempt.quality.reasons.join('|'),
      first_1s_duration_ms: aoi.first_1s.duration_ms, first_1s_share: aoi.first_1s.share, first_1s_coverage: aoi.first_1s.coverage,
      first_3s_duration_ms: aoi.first_3s.duration_ms, first_3s_share: aoi.first_3s.share, first_3s_coverage: aoi.first_3s.coverage };
    return columns.map(key => csvCell(record[key])).join(',');
  }));
  return [columns.join(','), ...rows].join('\r\n');
}

export function downloadAnalysis(analysis: SessionAnalysis, format: 'json' | 'csv'): void {
  downloadBlob(new Blob([serializeAnalysis(analysis, format)], { type: `${format === 'json' ? 'application/json' : 'text/csv'};charset=utf-8` }), `${analysis.source === 'test-double' ? 'TEST_ONLY_' : ''}${analysis.session_id}_analysis.${format}`);
}
