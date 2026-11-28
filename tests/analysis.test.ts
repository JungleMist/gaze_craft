import { describe, expect, it } from 'vitest';
import { analysisConfig } from '../configs/analysis';
import { analyzeSession } from '../frontend/data/analysis';
import { generateHeatmap, heatColor } from '../frontend/data/heatmap';
import { parseSessionJson } from '../frontend/data/import';
import { serializeAnalysis, serializeSession } from '../frontend/data/export';
import { analysisFixture, taskSample } from './analysisFixture';

describe('time-weighted gaze cleaning', () => {
  it('preserves input, phase isolation, exclusive dwell, time conservation and test provenance', () => {
    const session = analysisFixture(); const before = structuredClone(session);
    session.samples.unshift(taskSample(10, { phase: 'calibration', task_id: null, attempt_id: null }));
    before.samples.unshift(taskSample(10, { phase: 'calibration', task_id: null, attempt_id: null }));
    const result = analyzeSession(session); const attempt = result.attempts[0];
    expect(session).toEqual(before);
    expect(attempt.audit[0].raw_index).toBe(1);
    expect(attempt.quality).toMatchObject({ sample_count: 11, accepted_count: 11, observed_ms: 1000, active_duration_ms: 1000, time_coverage: 1, unobserved_ms: 0, eligible_for_comparison: false, reasons: ['test-only'] });
    expect(attempt.aoi_metrics.find(m => m.aoi_id === 'title')).toMatchObject({ first_hit_ms: 0, dwell_ms: 1000, share: 1, first_1s: { duration_ms: 1000, coverage: 1, share: 1 } });
    expect(attempt.aoi_metrics.find(m => m.aoi_id === 'hero')?.dwell_ms).toBe(0);
    expect(result.source).toBe('test-double');
    session.source = 'webgazer'; expect(analyzeSession(session).attempts[0].quality.eligible_for_comparison).toBe(true);
  });
  it('never bridges invalid points, duplicate/reversed times, or long gaps', () => {
    const session = analysisFixture();
    session.samples = [taskSample(100), taskSample(200), taskSample(300, { x: null, valid: false, invalid_reason: 'tracking-lost' }), taskSample(400), taskSample(400), taskSample(350), taskSample(500), taskSample(900), taskSample(1000)];
    const a = analyzeSession(session).attempts[0];
    expect(a.intervals.map(i => [i.start_ms, i.end_ms])).toEqual([[100, 200], [900, 1000]]);
    expect(a.audit[4].reasons).toContain('non-increasing-time'); expect(a.audit[5].reasons).toContain('non-increasing-time');
    expect(a.quality).toMatchObject({ observed_ms: 200, unobserved_ms: 800, long_gap_ms: 400, time_coverage: .2 });
  });
  it('rechecks flags, coordinates, scroll, task identity and task bounds', () => {
    const session = analysisFixture();
    session.samples = [taskSample(99), taskSample(100, { x: NaN }), taskSample(200, { x: 800 }), taskSample(300, { y: -1 }), taskSample(400, { scroll_y: Infinity }), taskSample(500, { valid: false }), taskSample(600, { task_id: 'other' }), taskSample(700, { invalid_reason: 'tracking-lost' }), taskSample(1200)];
    const a = analyzeSession(session).attempts[0];
    expect(a.audit.map(row => row.reasons)).toEqual(expect.arrayContaining([expect.arrayContaining(['outside-task']), expect.arrayContaining(['non-finite']), expect.arrayContaining(['out-of-bounds']), expect.arrayContaining(['invalid-scroll']), expect.arrayContaining(['invalid-flag']), expect.arrayContaining(['task-mismatch'])]));
    expect(a.intervals).toEqual([]);
  });
  it('reconstructs pauses and active first-hit times without bridging either boundary', () => {
    const session = analysisFixture();
    session.tasks[0].paused_ms = 400; session.tasks[0].completion_time_ms = 600;
    session.events = [{ type: 'pause', t_ms: 300, task_id: 'find_title', attempt_id: 'attempt', detail: {} }, { type: 'resume', t_ms: 700, task_id: 'find_title', attempt_id: 'attempt', detail: {} }];
    session.samples = [taskSample(100, { x: 700 }), taskSample(200, { x: 700 }), taskSample(300, { x: 700 }), taskSample(500), taskSample(700), taskSample(800), taskSample(900), taskSample(1000), taskSample(1100)];
    const a = analyzeSession(session).attempts[0];
    expect(a.quality).toMatchObject({ observed_ms: 600, active_duration_ms: 600, time_coverage: 1 });
    expect(a.aoi_metrics.find(m => m.is_target)).toMatchObject({ first_hit_ms: 200, dwell_ms: 400, share: 2 / 3 });
    expect(a.intervals.some(i => i.start_ms < 700 && i.end_ms > 300)).toBe(false);
  });
  it('closes a trailing pause at task end, rejects missing/inconsistent pause history', () => {
    const s = analysisFixture(); s.tasks[0].paused_ms = 400; s.tasks[0].completion_time_ms = 600;
    expect(analyzeSession(s).attempts[0].quality).toMatchObject({ temporal_available: false, time_coverage: null, unobserved_ms: null });
    s.events = [{ type: 'pause', t_ms: 700, task_id: 'find_title', attempt_id: 'attempt', detail: {} }];
    expect(analyzeSession(s).attempts[0].quality).toMatchObject({ temporal_available: true, active_duration_ms: 600, observed_ms: 600 });
    s.events.push({ ...s.events[0], type: 'resume', t_ms: 600 });
    expect(analyzeSession(s).attempts[0].quality.temporal_available).toBe(false);
  });
  it('does not extrapolate isolated samples or empty/zero duration tasks', () => {
    const s = analysisFixture(); s.samples = [taskSample(200)];
    expect(analyzeSession(s).attempts[0].quality).toMatchObject({ observed_ms: 0, time_coverage: 0, unobserved_ms: 1000 });
    s.samples = []; s.tasks[0].ended_at_ms = 100; s.tasks[0].completion_time_ms = 0;
    const a = analyzeSession(s).attempts[0]; expect(a.quality.time_coverage).toBeNull(); expect(a.aoi_metrics[0].first_hit_ms).toBeNull(); expect(a.aoi_metrics[0].share).toBeNull();
  });
  it('does not double-count gaps after reversed timestamps or guess short missing pauses', () => {
    const s = analysisFixture(); s.samples = [taskSample(100), taskSample(1000), taskSample(200), taskSample(1100)];
    expect(analyzeSession(s).attempts[0].quality.long_gap_ms).toBe(900);
    s.tasks[0].paused_ms = 1; s.tasks[0].completion_time_ms = 999;
    expect(analyzeSession(s).attempts[0].quality.temporal_available).toBe(false);
  });
});

describe('historical semantic AOIs', () => {
  it('separates nested page geometry and skips time carried across a page change', () => {
    const s = analysisFixture();
    const details = { ...s.aoi_snapshots[0], t_ms: 550, case_page: 'details' as const };
    s.aoi_snapshots[0] = { ...s.aoi_snapshots[0], case_page: 'overview', elements: [{ ...details.elements[1], id: 'nav-details' }] };
    s.aoi_snapshots.push(details);
    const result = analyzeSession(s);
    const a = result.attempts[0];
    expect(a.quality.reasons).toEqual(['test-only']);
    expect(a.aoi_metrics.find(m => m.is_target)).toMatchObject({ first_hit_ms: 500, dwell_ms: 500 });
    expect(a.intervals.find(i => i.start_ms === 550)).toBeUndefined();
    const heatmaps = JSON.parse(serializeAnalysis(result, 'json')).heatmaps;
    expect(heatmaps.map(({ grid }: { grid: { case_page: string; total_weight_ms: number } }) => [grid.case_page, grid.total_weight_ms])).toEqual([['overview', 450], ['details', 500]]);
    details.elements = details.elements.filter(e => e.id !== a.task.target_aoi);
    expect(analyzeSession(s).attempts[0].quality.reasons).toContain('missing-target-aoi');
  });
  it('aligns sample and snapshot scroll separately without DPR multiplication', () => {
    const s = analysisFixture();
    s.samples = [taskSample(100, { y: 20, scroll_y: 100 }), taskSample(200, { y: 20, scroll_y: 100 })];
    s.aoi_snapshots[0].scroll_y = 50; s.aoi_snapshots[0].elements[1].y = 50;
    expect(analyzeSession(s).attempts[0].aoi_metrics.find(m => m.is_target)?.dwell_ms).toBe(100);
  });
  it('splits at a snapshot change, never borrows future geometry and records mapping gaps', () => {
    const s = analysisFixture(); s.samples = [taskSample(100), taskSample(300)];
    s.aoi_snapshots[0].t_ms = 150;
    s.aoi_snapshots.push({ ...structuredClone(s.aoi_snapshots[0]), t_ms: 250, elements: [{ id: 'elsewhere', x: 400, y: 400, width: 100, height: 100 }] });
    const a = analyzeSession(s).attempts[0];
    expect(a.intervals.map(i => [i.start_ms, i.end_ms, i.snapshot_index, i.aoi_id])).toEqual([[100, 150, null, null], [150, 250, 0, 'title'], [250, 300, 1, null]]);
    expect(a.quality).toMatchObject({ unmapped_ms: 50, unassigned_ms: 50 });
    expect(a.aoi_metrics.find(m => m.is_target)).toMatchObject({ first_hit_ms: 50, dwell_ms: 100, share: .5 });
    expect(a.aoi_metrics.reduce((n, m) => n + m.dwell_ms, 0) + a.quality.unmapped_ms + a.quality.unassigned_ms).toBe(a.quality.observed_ms);
  });
  it('uses half-open boundaries and deterministic ID tie-breaking', () => {
    const s = analysisFixture(); const snapshot = s.aoi_snapshots[0];
    snapshot.elements = [{ id: 'z', x: 100, y: 100, width: 100, height: 100 }, { id: 'a', x: 100, y: 100, width: 100, height: 100 }];
    expect(analyzeSession(s).attempts[0].intervals[0].aoi_id).toBe('a');
    s.samples = [taskSample(100, { x: 200 }), taskSample(200, { x: 200 })];
    expect(analyzeSession(s).attempts[0].quality.unassigned_ms).toBe(100);
    s.aoi_snapshots = []; const a = analyzeSession(s).attempts[0];
    expect(a.quality.unmapped_ms).toBe(100); expect(a.quality.unassigned_ms).toBe(0);
  });
  it('uses the latest preceding validation, retains failed task results and short windows', () => {
    const s = analysisFixture(); s.validations.push({ ...s.validations[0], ended_at_ms: 150, error_px: 999, passed: false });
    const a = analyzeSession(s).attempts[0];
    expect(a.quality.validation?.error_px).toBe(25); expect(a.task.end_reason).toBe('abandoned');
    expect(a.aoi_metrics.find(m => m.is_target)?.first_3s).toMatchObject({ duration_ms: 1000, coverage: 1 });
  });
  it('treats unusable later geometry as a barrier instead of using stale AOIs', () => {
    const s = analysisFixture();
    s.samples = [taskSample(100), taskSample(300), taskSample(500), taskSample(700)];
    s.aoi_snapshots.push({ ...structuredClone(s.aoi_snapshots[0]), t_ms: 300, viewport: [400, 600] });
    s.aoi_snapshots.push({ ...structuredClone(s.aoi_snapshots[0]), t_ms: 500 });
    const a = analyzeSession(s).attempts[0];
    expect(a.quality.unmapped_ms).toBe(200);
    expect(a.aoi_metrics.find(m => m.is_target)?.dwell_ms).toBe(400);
  });
  it('does not qualify missing target instrumentation as an unobserved target', () => {
    const s = analysisFixture(); s.source = 'webgazer';
    s.aoi_snapshots[0].elements = s.aoi_snapshots[0].elements.filter(e => e.id !== 'title');
    const a = analyzeSession(s).attempts[0];
    expect(a.quality.eligible_for_comparison).toBe(false);
    expect(a.quality.reasons).toContain('missing-target-aoi');
  });
});

describe('reproducible Gaussian heatmaps', () => {
  it('normalizes mass, is deterministic, symmetric and time weighted', () => {
    const s = analysisFixture(); s.samples = [taskSample(100, { x: 124, y: 124 }), taskSample(200, { x: 524, y: 124 }), taskSample(400, { x: 524, y: 124 })];
    const a = analyzeSession(s).attempts[0]; const config = { ...analysisConfig, sigma_px: 16 };
    const h = generateHeatmap(a, 'all', config);
    expect(h.values.reduce((n, v) => n + v, 0)).toBeCloseTo(1, 12); expect(h.total_weight_ms).toBe(300);
    const cell = (x: number, y: number) => h.values[y * h.columns + x];
    expect(cell(65, 15) / cell(15, 15)).toBeCloseTo(2, 10); expect(cell(14, 15)).toBeCloseTo(cell(16, 15), 12); expect(cell(15, 14)).toBeCloseTo(cell(15, 16), 12);
    expect(generateHeatmap(a, 'all', config)).toEqual(h);
    expect(heatColor(.00002, h.color_max_density)).toEqual(heatColor(.00002, generateHeatmap(a).color_max_density));
  });
  it('handles empty inputs, edge clipping and bounded grids', () => {
    const s = analysisFixture(); s.samples = [taskSample(100, { x: 0, y: 0 }), taskSample(200, { x: 0, y: 0 })];
    const a = analyzeSession(s).attempts[0];
    expect(generateHeatmap(a).values.reduce((n, v) => n + v, 0)).toBeCloseTo(1, 12);
    a.bounds = { width: 10000, height: 100000 }; const h = generateHeatmap(a, 'all', { ...analysisConfig, max_grid_cells: 10000 });
    expect(h.values.length).toBeLessThanOrEqual(10000); expect(h.step_px).toBeGreaterThan(8);
    a.intervals = []; const empty = generateHeatmap(a, 'all', { ...analysisConfig, max_grid_cells: 10 });
    expect(empty.total_weight_ms).toBe(0); expect(empty.values.every(v => v === 0)).toBe(true);
  });
  it('clips early windows by active time, preserving the partial interval weight', () => {
    const a = analyzeSession(analysisFixture()).attempts[0]; a.intervals = [{ ...a.intervals[0], active_start_ms: 950, start_ms: 1050, end_ms: 1150 }, { ...a.intervals[0], active_start_ms: 2950, start_ms: 3050, end_ms: 3150 }];
    expect(generateHeatmap(a, '1s').total_weight_ms).toBe(50); expect(generateHeatmap(a, '3s').total_weight_ms).toBe(150);
  });
  it('bounds each grid dimension for very long document canvases', () => {
    const a = analyzeSession(analysisFixture()).attempts[0];
    a.bounds = { width: 800, height: 10_000_000 };
    const h = generateHeatmap(a);
    expect(Math.max(h.columns, h.rows)).toBeLessThanOrEqual(8192);
    expect(h.values.length).toBeLessThanOrEqual(analysisConfig.max_grid_cells);
  });
});

describe('local import and analysis exports', () => {
  it('round trips full raw JSON, preserves numerical analysis, excludes unknown engine fields', () => {
    const s = analysisFixture(); const raw = JSON.parse(serializeSession(s, 'json'));
    raw.samples[0].eyeFeatures = { private: 'never-export' }; raw.extra = 'never-export';
    const imported = parseSessionJson(JSON.stringify(raw));
    expect(imported).toEqual(s); expect(analyzeSession(imported)).toEqual(analyzeSession(s));
    const a = analyzeSession(imported); const report = JSON.parse(serializeAnalysis(a, 'json'));
    expect(report).toMatchObject({ source: 'test-double', session_id: s.session_id, config: analysisConfig });
    expect(report.heatmaps[0].grid.values.reduce((n: number, v: number) => n + v, 0)).toBeCloseTo(1);
    expect(report.attempts[0].audit).toHaveLength(11);
    const line = JSON.parse(serializeSession(s, 'jsonl')); expect(line.gaze_analysis.aoi_metrics).toEqual(a.attempts[0].aoi_metrics);
    const csv = serializeAnalysis(a, 'csv'); expect(csv).toContain('test-double,synthetic-analysis,TEST_ONLY_anon'); expect(csv).toContain('test-only'); expect(csv).toContain('first_hit_ms');
    expect(serializeSession(s, 'csv')).not.toContain('first_hit_ms');
  });
  it('rejects malformed formats, missing arrays, unsupported sources/versions and orphan references', () => {
    for (const raw of ['no JSON', '{}', '[]', 'a,b\n1,2', '{}\n{}']) expect(() => parseSessionJson(raw)).toThrow();
    for (const patch of [{ source: 'unknown' }, { schema_version: '2.0' }, { events: undefined }, { tasks: [analysisFixture().tasks[0], analysisFixture().tasks[0]] }, { samples: [taskSample(100, { attempt_id: 'orphan' })] }]) expect(() => parseSessionJson(JSON.stringify({ ...analysisFixture(), ...patch }))).toThrow();
    expect(() => parseSessionJson(serializeAnalysis(analyzeSession(analysisFixture()), 'json'))).toThrow();
  });
  it('rejects invalid analysis parameters', () => {
    expect(() => analyzeSession(analysisFixture(), { ...analysisConfig, max_gap_ms: -1 })).toThrow();
    for (const limit of [0, 1.5, 8193, NaN]) expect(() => analyzeSession(analysisFixture(), { ...analysisConfig, max_grid_dimension: limit })).toThrow();
  });
  it('rejects orphan samples and snapshots even when their task_id is missing', () => {
    const sampleSession = JSON.parse(JSON.stringify(analysisFixture()));
    sampleSession.samples[0].attempt_id = 'orphan'; delete sampleSession.samples[0].task_id;
    expect(() => parseSessionJson(JSON.stringify(sampleSession))).toThrow();
    const snapshotSession = JSON.parse(JSON.stringify(analysisFixture()));
    snapshotSession.aoi_snapshots[0].attempt_id = 'orphan'; delete snapshotSession.aoi_snapshots[0].task_id;
    expect(() => parseSessionJson(JSON.stringify(snapshotSession))).toThrow();
  });
  it('uses the same latest validation for JSONL and the nested analysis summary', () => {
    const s = analysisFixture();
    s.validations = [{ ...s.validations[0], ended_at_ms: 75, error_px: 45 }, s.validations[0]];
    const line = JSON.parse(serializeSession(s, 'jsonl'));
    expect(line.calibration_error_px).toBe(45);
    expect(line.gaze_analysis.quality.validation.error_px).toBe(45);
  });
  it('escapes spreadsheet formula identifiers in CSV without changing raw JSON or numeric coordinates', () => {
    const s = analysisFixture(); s.participant_id = '=1+1'; s.samples[0].x = -1;
    expect(serializeSession(s, 'csv')).toContain("'=1+1");
    expect(serializeSession(s, 'csv')).toContain(',-1,120,');
    expect(serializeAnalysis(analyzeSession(s), 'csv')).toContain("'=1+1");
    expect(JSON.parse(serializeSession(s, 'json')).participant_id).toBe('=1+1');
  });
});
