import { analysisConfig } from '../../configs/analysis';
import type { AnalysisConfig, AoiMetrics, AttemptAnalysis, CleaningReason, GazeInterval, SessionAnalysis, TimeRange, WindowMetric } from './analysisTypes';
import type { AoiSnapshot, CasePage, SessionRecord, TaskRecord } from './types';

const finite = Number.isFinite;
const sumDuration = (ranges: TimeRange[]): number => ranges.reduce((sum, r) => sum + r.end_ms - r.start_ms, 0);

/** Preserve event order. Never invent the position of a historical pause. */
function activeRanges(session: SessionRecord, task: TaskRecord): TimeRange[] | null {
  if (!finite(task.started_at_ms) || !finite(task.ended_at_ms) || task.ended_at_ms < task.started_at_ms || !finite(task.paused_ms) || task.paused_ms < 0) return null;
  const events = session.events.filter(e => e.attempt_id === task.attempt_id && (e.type === 'pause' || e.type === 'resume'));
  if (task.paused_ms > 0 && !events.length) return null;
  let cursor = task.started_at_ms;
  let lastTime = cursor;
  let paused = false;
  const ranges: TimeRange[] = [];
  for (const event of events) {
    if (event.task_id !== task.task_id || !finite(event.t_ms) || event.t_ms < lastTime || event.t_ms < task.started_at_ms || event.t_ms > task.ended_at_ms) return null;
    lastTime = event.t_ms;
    if (event.type === 'pause') {
      if (paused) return null;
      ranges.push({ start_ms: cursor, end_ms: event.t_ms }); paused = true;
    } else {
      if (!paused) return null;
      cursor = event.t_ms; paused = false;
    }
  }
  if (!paused) ranges.push({ start_ms: cursor, end_ms: task.ended_at_ms });
  const active = sumDuration(ranges);
  // Controller clocks are read separately around an event: allow 5 ms bookkeeping drift.
  if (Math.abs(task.ended_at_ms - task.started_at_ms - active - task.paused_ms) > 5 || !finite(task.completion_time_ms) || Math.abs(active - task.completion_time_ms) > 5) return null;
  return ranges.filter(r => r.end_ms > r.start_ms);
}

function usableSnapshot(snapshot: AoiSnapshot, task: TaskRecord): boolean {
  return snapshot.task_id === task.task_id && finite(snapshot.t_ms) && snapshot.t_ms >= task.started_at_ms && snapshot.t_ms <= task.ended_at_ms &&
    finite(snapshot.scroll_x) && finite(snapshot.scroll_y) && snapshot.viewport[0] === task.viewport[0] && snapshot.viewport[1] === task.viewport[1] &&
    new Set(snapshot.elements.map(e => e.id)).size === snapshot.elements.length && snapshot.elements.every(e => e.id.length > 0 && [e.x, e.y, e.width, e.height].every(finite) && e.width >= 0 && e.height >= 0);
}

function locateAoi(x: number, y: number, snapshot: AoiSnapshot): string | null {
  const hits = snapshot.elements.filter(e => {
    const left = e.x + snapshot.scroll_x; const top = e.y + snapshot.scroll_y;
    return x >= left && x < left + e.width && y >= top && y < top + e.height;
  });
  hits.sort((a, b) => a.width * a.height - b.width * b.height || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return hits[0]?.id ?? null;
}

function afterSnapshot(snapshots: { snapshot: AoiSnapshot }[], time: number): number {
  let low = 0; let high = snapshots.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (snapshots[mid].snapshot.t_ms <= time) low = mid + 1;
    else high = mid;
  }
  return low;
}

function windowMetric(intervals: GazeInterval[], duration: number, limit: number, id: string): WindowMetric {
  const windowDuration = Math.min(duration, limit);
  let observed = 0; let dwell = 0;
  for (const interval of intervals) {
    const weight = Math.max(0, Math.min(interval.end_ms - interval.start_ms, windowDuration - interval.active_start_ms));
    observed += weight;
    if (interval.aoi_id === id) dwell += weight;
  }
  return { duration_ms: windowDuration, observed_ms: observed, coverage: windowDuration > 0 ? observed / windowDuration : null, dwell_ms: dwell, share: observed > 0 ? dwell / observed : null };
}

export function validateAnalysisConfig(config: AnalysisConfig): void {
  if (config.method_version !== 'gaze-time-v1' || ![config.max_gap_ms, config.sigma_px, config.kernel_radius_sigma, config.grid_step_px, config.max_grid_cells, config.color_max_density].every(v => finite(v) && v > 0) || !Number.isInteger(config.max_grid_cells) || !Number.isInteger(config.max_grid_dimension) || config.max_grid_dimension < 1 || config.max_grid_dimension > 8192 || !finite(config.min_time_coverage) || config.min_time_coverage < 0 || config.min_time_coverage > 1) throw new Error('分析参数无效');
}

export function analyzeAttempt(session: SessionRecord, task: TaskRecord, config: AnalysisConfig = analysisConfig): AttemptAnalysis {
  validateAnalysisConfig(config);
  const active = activeRanges(session, task);
  const duration = active ? sumDuration(active) : null;
  const samples = session.samples.flatMap((sample, raw_index) => sample.phase === 'task' && sample.attempt_id === task.attempt_id ? [{ sample, raw_index }] : []);
  // Invalid geometry still invalidates the previous layout until a usable snapshot arrives.
  const timeline = session.aoi_snapshots.flatMap((snapshot, raw_index) => snapshot.attempt_id === task.attempt_id && finite(snapshot.t_ms) && snapshot.t_ms >= task.started_at_ms && snapshot.t_ms <= task.ended_at_ms ? [{ snapshot, raw_index, usable: usableSnapshot(snapshot, task) }] : []).sort((a, b) => a.snapshot.t_ms - b.snapshot.t_ms || a.raw_index - b.raw_index);
  const snapshots = timeline.filter(s => s.usable).map(({ snapshot, raw_index }) => ({ snapshot, raw_index }));
  let highTime = -Infinity;
  const audit = samples.map(({ sample, raw_index }) => {
    const reasons: CleaningReason[] = [];
    if (sample.task_id !== task.task_id) reasons.push('task-mismatch');
    if (!sample.valid || sample.invalid_reason !== null) reasons.push('invalid-flag');
    if (sample.x === null || sample.y === null || !finite(sample.x) || !finite(sample.y)) reasons.push('non-finite');
    else if (sample.x < 0 || sample.y < 0 || sample.x >= task.viewport[0] || sample.y >= task.viewport[1]) reasons.push('out-of-bounds');
    if (![sample.scroll_x, sample.scroll_y].every(v => finite(v) && Math.abs(v) <= 10_000_000) || (sample.x !== null && (!finite(sample.x + sample.scroll_x) || sample.x + sample.scroll_x < 0)) || (sample.y !== null && (!finite(sample.y + sample.scroll_y) || sample.y + sample.scroll_y < 0))) reasons.push('invalid-scroll');
    if (!finite(sample.t_ms) || sample.t_ms < task.started_at_ms || sample.t_ms > task.ended_at_ms) reasons.push('outside-task');
    if (finite(sample.t_ms)) {
      if (sample.t_ms <= highTime) reasons.push('non-increasing-time');
      highTime = Math.max(highTime, sample.t_ms);
    }
    if (active && !active.some(r => sample.t_ms >= r.start_ms && (sample.t_ms < r.end_ms || (sample.t_ms === r.end_ms && r.end_ms === task.ended_at_ms)))) reasons.push('paused');
    return { raw_index, accepted: reasons.length === 0, reasons };
  });
  const intervals: GazeInterval[] = [];
  let longGap = 0;
  let activeBefore = 0;
  const reliableTime = (index: number): boolean => !audit[index].reasons.some(reason => reason === 'non-increasing-time' || reason === 'outside-task' || reason === 'task-mismatch');
  for (const range of active ?? []) {
    for (let i = 0; i + 1 < samples.length; i++) {
      const { sample: a, raw_index } = samples[i]; const { sample: b, raw_index: nextIndex } = samples[i + 1];
      const gap = b.t_ms - a.t_ms;
      if (reliableTime(i) && reliableTime(i + 1) && finite(gap) && gap > config.max_gap_ms && a.t_ms >= range.start_ms && b.t_ms <= range.end_ms) longGap += gap;
      // A sample at the active range end may terminate an interval, but cannot start one.
      const bReasons = audit[i + 1].reasons.filter(reason => reason !== 'paused');
      if (!audit[i].accepted || bReasons.length || gap <= 0 || gap > config.max_gap_ms || a.t_ms < range.start_ms || b.t_ms > range.end_ms) continue;
      const nextSnapshot = afterSnapshot(timeline, a.t_ms);
      const cuts = [a.t_ms];
      for (let s = nextSnapshot; s < timeline.length && timeline[s].snapshot.t_ms < b.t_ms; s++) cuts.push(timeline[s].snapshot.t_ms);
      cuts.push(b.t_ms);
      const initialPage = timeline[nextSnapshot - 1]?.snapshot.case_page;
      for (let j = 0; j + 1 < cuts.length; j++) {
        if (cuts[j + 1] <= cuts[j]) continue;
        const candidate = timeline[afterSnapshot(timeline, cuts[j]) - 1];
        // A gaze point from the previous page cannot support time on the next page.
        if (candidate?.snapshot.case_page && candidate.snapshot.case_page !== initialPage) break;
        const latest = candidate?.usable ? candidate : undefined;
        const x = a.x! + a.scroll_x; const y = a.y! + a.scroll_y;
        intervals.push({ raw_index, next_raw_index: nextIndex, start_ms: cuts[j], end_ms: cuts[j + 1], active_start_ms: activeBefore + cuts[j] - range.start_ms,
          x, y, aoi_id: latest ? locateAoi(x, y, latest.snapshot) : null, snapshot_index: latest?.raw_index ?? null });
      }
    }
    activeBefore += range.end_ms - range.start_ms;
  }
  const observed = sumDuration(intervals);
  const coverage = duration !== null && duration > 0 ? observed / duration : null;
  const validation = session.validations.filter(v => finite(v.ended_at_ms) && v.ended_at_ms <= task.started_at_ms).sort((a, b) => a.ended_at_ms - b.ended_at_ms).at(-1) ?? null;
  const unmapped = sumDuration(intervals.filter(i => i.snapshot_index === null));
  const unassigned = sumDuration(intervals.filter(i => i.snapshot_index !== null && i.aoi_id === null));
  const reasons: string[] = [];
  if (session.source === 'test-double') reasons.push('test-only');
  if (!active) reasons.push('unreconstructable-active-time');
  if (!validation?.passed) reasons.push('missing-or-failed-validation');
  if (coverage === null || coverage < config.min_time_coverage) reasons.push('low-time-coverage');
  if (!snapshots.length || unmapped > 0) reasons.push('missing-aoi-snapshot');
  const usedSnapshots = new Set(intervals.flatMap(i => i.snapshot_index === null ? [] : [i.snapshot_index]));
  if (snapshots.some(s => usedSnapshots.has(s.raw_index) && (!s.snapshot.case_page || s.snapshot.case_page === 'details') && !s.snapshot.elements.some(e => e.id === task.target_aoi && e.width > 0 && e.height > 0))) reasons.push('missing-target-aoi');
  const ids = [...new Set([task.target_aoi, ...snapshots.flatMap(s => s.snapshot.elements.map(e => e.id))])].sort();
  const metrics: AoiMetrics[] = ids.map(id => {
    const hits = intervals.filter(i => i.aoi_id === id);
    const dwell = sumDuration(hits);
    return { aoi_id: id, is_target: id === task.target_aoi, first_hit_ms: hits[0]?.active_start_ms ?? null, dwell_ms: dwell, share: observed > 0 ? dwell / observed : null,
      first_1s: windowMetric(intervals, duration ?? 0, 1000, id), first_3s: windowMetric(intervals, duration ?? 0, 3000, id) };
  });
  const heights = [task.viewport[1], ...snapshots.flatMap(s => [s.snapshot.scroll_y + s.snapshot.viewport[1], ...s.snapshot.elements.map(e => e.y + s.snapshot.scroll_y + e.height)]), ...samples.filter((_, i) => audit[i].accepted).map(s => s.sample.scroll_y + task.viewport[1])];
  const widths = [task.viewport[0], ...snapshots.flatMap(s => [s.snapshot.scroll_x + s.snapshot.viewport[0], ...s.snapshot.elements.map(e => e.x + s.snapshot.scroll_x + e.width)]), ...samples.filter((_, i) => audit[i].accepted).map(s => s.sample.scroll_x + task.viewport[0])];
  return { task: { ...task, viewport: [...task.viewport] }, audit, active_ranges: active ?? [], intervals,
    snapshots: structuredClone(snapshots), aoi_metrics: metrics, bounds: { width: widths.reduce((a, b) => Math.max(a, b), 0), height: heights.reduce((a, b) => Math.max(a, b), 0) },
    quality: { sample_count: samples.length, accepted_count: audit.filter(a => a.accepted).length,
      raw_valid_ratio: samples.length ? samples.filter(s => s.sample.valid).length / samples.length : null,
      cleaned_valid_ratio: samples.length ? audit.filter(a => a.accepted).length / samples.length : null,
      temporal_available: active !== null, active_duration_ms: duration, observed_ms: observed, time_coverage: coverage,
      unobserved_ms: duration === null ? null : Math.max(0, duration - observed), long_gap_ms: longGap, unmapped_ms: unmapped, unassigned_ms: unassigned,
      validation: validation ? structuredClone(validation) : null, eligible_for_comparison: reasons.length === 0, reasons } };
}

export function casePagePath(attempt: AttemptAnalysis): CasePage[] {
  const path: CasePage[] = [];
  for (const { snapshot } of attempt.snapshots) {
    if (snapshot.case_page && snapshot.case_page !== path.at(-1)) path.push(snapshot.case_page);
  }
  return path;
}

export function analyzeSession(session: SessionRecord, config: AnalysisConfig = analysisConfig): SessionAnalysis {
  validateAnalysisConfig(config);
  return { analysis_schema_version: '1.0', input_schema_version: session.schema_version, source: session.source, session_id: session.session_id, participant_id: session.participant_id,
    cohort: session.cohort, page_id: session.page_id, version: session.version, design_tokens: { ...session.design_tokens }, config: { ...config },
    attempts: session.tasks.map(task => analyzeAttempt(session, task, config)) };
}

export function intervalWeight(interval: GazeInterval, window: 'all' | '1s' | '3s'): number {
  return Math.max(0, Math.min(interval.end_ms - interval.start_ms, (window === 'all' ? Infinity : window === '1s' ? 1000 : 3000) - interval.active_start_ms));
}
