import { isPageId, pages } from '../../configs/pages';
import { optimizerConfig } from '../../configs/optimizer';
import { parseLayoutTokens } from './layout';
import { isCase, validHash, members } from '../experiment/protocol';
import { isCasePage, type Member, type SessionRecord } from './types';

type Obj = Record<string, unknown>;
const object = (value: unknown): value is Obj => !!value && typeof value === 'object' && !Array.isArray(value);
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const text = (value: unknown): value is string => typeof value === 'string';
const nullableNumber = (value: unknown): boolean => value === null || number(value);
const nullableText = (value: unknown): boolean => value === null || text(value);
const boolean = (value: unknown): boolean => typeof value === 'boolean';
const oneOf = (value: unknown, choices: unknown[]): boolean => choices.includes(value);
const arrayOf = (value: unknown, check: (value: Obj) => boolean): value is Obj[] => Array.isArray(value) && value.every(item => object(item) && check(item));
const viewport = (value: unknown): boolean => Array.isArray(value) && value.length === 2 && value.every(v => number(v) && v > 0 && v <= 100_000);
const boundedCoordinate = (value: unknown): boolean => number(value) && Math.abs(value) <= 10_000_000;
const fail = (message: string): never => { throw new Error(message); };

/** Only full, versioned raw sessions are accepted. No camera/store side effects. */
export function parseSessionJson(contents: string): SessionRecord {
  let input: unknown;
  try { input = JSON.parse(contents); } catch { return fail('无法读取 JSON。请选择下载的完整会话 JSON，不支持 JSONL 或 CSV。'); }
  if (!object(input) || !oneOf(input.schema_version, ['1.0', '1.1'])) return fail('仅支持 schema_version=1.0/1.1 的完整会话 JSON。');
  if (!oneOf(input.source, ['webeyetrack', 'webgazer', 'test-double'])) return fail('会话缺少有效的数据来源标记。');
  if (input.gaze_engine !== undefined && (!object(input.gaze_engine) || !text(input.gaze_engine.model_revision) || !text(input.gaze_engine.calibration_method) || input.gaze_engine.smoothing !== 'none' || input.gaze_engine.clipping !== false)) return fail('眼动引擎配置无效。');
  if (!text(input.session_id) || !input.session_id || !text(input.participant_id) || !input.participant_id || !isPageId(input.page_id) || !oneOf(input.status, ['in-progress', 'completed', 'exited'])) return fail('会话标识、页面版本或队列不受支持。');
  if (!viewport(input.viewport) || !number(input.dpr) || input.dpr <= 0 || !number(input.calibration_attempts) || input.calibration_attempts < 0 || !text(input.created_at) || !text(input.consent_at) || input.clock !== 'performance.now relative to session start; milliseconds') return fail('会话视口、时间或采集元信息不完整。');
  const tokens = input.design_tokens;
  if (!object(tokens) || ![tokens.titleSize, tokens.gap, tokens.heroHeight].every(number) || !oneOf(tokens.informationLayout, ['columns', 'stack'])) return fail('缺少有效的设计 token 快照。');
  const internal = input.schema_version === '1.1';
  if (internal) {
    const round = input.round;
    if (!isCase(input.page_id) || !members.includes(input.participant_id as Member) || !validHash(input.version_sha256) || !oneOf(input.version, ['A','B','C']) || !oneOf(round, ['A0','B0','retest']) || input.cohort !== (round === 'retest' ? 'internal-retest' : 'development') || (round === 'A0' && input.version !== 'A') || (round === 'B0' && input.version !== 'B')) return fail('内部实验轮次或版本无效');
    const ids = pages[input.page_id].tasks.map(t => t.id);
    if (!Array.isArray(input.task_order) || input.task_order.length !== ids.length || ids.some(id => !(input.task_order as unknown[]).includes(id))) return fail('题序无效');
  } else if (input.version !== 'A' || input.cohort !== 'development') return fail('历史会话只支持开发 A 版');
  const config = input.capture_config;
  if (!object(config) || !['calibrationClicks', 'validationDurationMs', 'validationSettleMs', 'maxErrorPx', 'minValidRatio', 'minValidationSamplesPerPoint'].every(key => number(config[key]) && (config[key] as number) >= 0)) return fail('缺少完整采集配置。');
  if (!arrayOf(input.tasks, t => text(t.attempt_id) && !!t.attempt_id && text(t.task_id) && !!t.task_id && text(t.target_aoi) && !!t.target_aoi && number(t.order) && text(t.answer) && viewport(t.viewport) && number(t.dpr) && t.dpr > 0 && [t.started_at_ms, t.ended_at_ms, t.paused_ms, t.completion_time_ms].every(number) && (t.ended_at_ms as number) >= (t.started_at_ms as number) && (t.paused_ms as number) >= 0 && (t.completion_time_ms as number) >= 0 && boolean(t.completed) && boolean(t.correct) && oneOf(t.end_reason, ['submitted', 'abandoned', 'viewport-changed', 'exited', 'navigation']))) return fail('任务尝试记录不完整。');
  if (internal) {
    const expected = pages[input.page_id].tasks;
    const order = input.task_order as string[];
    if (input.tasks.some(t => order[(t.order as number) - 1] !== t.task_id || !expected.some(d => d.id === t.task_id && d.targetAoi === t.target_aoi))) return fail('任务记录与冻结题序或目标 AOI 不匹配');
  }
  const tasks = new Map(input.tasks.map(t => [t.attempt_id, t.task_id]));
  if (tasks.size !== input.tasks.length) return fail('任务 attempt_id 重复，无法可靠关联样本。');
  const associated = (value: Obj): boolean => text(value.attempt_id) && text(value.task_id) && tasks.has(value.attempt_id) && tasks.get(value.attempt_id) === value.task_id;
  if (!arrayOf(input.samples, s => oneOf(s.phase, ['calibration', 'validation', 'task']) && number(s.t_ms) && nullableNumber(s.engine_elapsed_ms) && nullableNumber(s.x) && nullableNumber(s.y) && ['model_x', 'model_y', 'captured_at_ms'].every(key => s[key] === undefined || nullableNumber(s[key])) && number(s.scroll_x) && number(s.scroll_y) && boolean(s.valid) && oneOf(s.invalid_reason, [null, 'tracking-lost', 'non-finite', 'out-of-bounds']) && nullableNumber(s.validation_point) && (s.phase === 'task' ? associated(s) : s.task_id === null && s.attempt_id === null))) return fail('眼动样本结构或任务关联无效；请导出已结束任务的完整 JSON。');
  if (!arrayOf(input.aoi_snapshots, s => associated(s) && number(s.t_ms) && boundedCoordinate(s.scroll_x) && boundedCoordinate(s.scroll_y) && viewport(s.viewport) && (s.case_page === undefined || (internal && isCasePage(s.case_page))) && arrayOf(s.elements, e => text(e.id) && !!e.id && [e.x, e.y, e.width, e.height].every(boundedCoordinate) && (e.width as number) >= 0 && (e.height as number) >= 0))) return fail('AOI 快照结构或任务关联无效。');
  if (!arrayOf(input.events, e => oneOf(e.type, ['click', 'scroll', 'visibility', 'pause', 'resume', 'resize', 'case-page']) && number(e.t_ms) && nullableText(e.task_id) && nullableText(e.attempt_id) && (e.attempt_id === null ? e.task_id === null : associated(e)) && object(e.detail) && (e.type === 'case-page' ? internal && associated(e) && (e.detail.from === null || isCasePage(e.detail.from)) && isCasePage(e.detail.to) : Object.values(e.detail).every(v => v === null || text(v) || number(v) || boolean(v))))) return fail('行为事件结构或任务关联无效。');
  if (!arrayOf(input.validations, v => number(v.started_at_ms) && number(v.ended_at_ms) && nullableNumber(v.error_px) && number(v.valid_ratio) && v.valid_ratio >= 0 && v.valid_ratio <= 1 && boolean(v.passed) && arrayOf(v.points, p => [p.x, p.y, p.sample_count, p.valid_count].every(number) && nullableNumber(p.error_px)))) return fail('独立验证记录不完整。');
  if (input.feedback !== null && (!object(input.feedback) || !['ease', 'clarity', 'distraction', 'satisfaction'].every(key => number((input.feedback as Obj)[key]) && ((input.feedback as Obj)[key] as number) >= 1 && ((input.feedback as Obj)[key] as number) <= 7) || !text(input.feedback.text))) return fail('问卷记录无效。');
  // Project only declared fields. Imported engine payloads/unknown fields never enter exports.
  const project = (record: Obj, keys: string[]): Obj => Object.fromEntries(keys.map(key => [key, record[key]]));
  const result = project(input, ['schema_version', 'session_id', 'participant_id', 'source', 'cohort', 'page_id', 'version', 'created_at', 'clock', 'viewport', 'dpr', 'consent_at', 'calibration_attempts', 'status']);
  if (object(input.gaze_engine)) result.gaze_engine = project(input.gaze_engine, ['model_revision', 'calibration_method', 'smoothing', 'clipping']);
  if (internal) Object.assign(result, { round: input.round, version_sha256: input.version_sha256, task_order: input.task_order });
  result.design_tokens = internal ? parseLayoutTokens(tokens, optimizerConfig.domain) : project(tokens, ['titleSize', 'gap', 'heroHeight', 'informationLayout']);
  result.capture_config = project(config, ['calibrationClicks', 'validationDurationMs', 'validationSettleMs', 'maxErrorPx', 'minValidRatio', 'minValidationSamplesPerPoint']);
  result.tasks = input.tasks.map(t => project(t, ['attempt_id', 'task_id', 'target_aoi', 'order', 'answer', 'viewport', 'dpr', 'started_at_ms', 'ended_at_ms', 'paused_ms', 'completion_time_ms', 'completed', 'correct', 'end_reason']));
  result.samples = input.samples.map(s => project(s, ['phase', 'task_id', 'attempt_id', 't_ms', 'engine_elapsed_ms', 'x', 'y', 'scroll_x', 'scroll_y', 'valid', 'invalid_reason', 'validation_point', ...['model_x', 'model_y', 'captured_at_ms'].filter(key => key in s)]));
  result.events = input.events.map(e => ({ ...project(e, ['type', 'task_id', 'attempt_id', 't_ms', 'detail']), ...(e.type === 'case-page' ? { detail: project(e.detail as Obj, ['from', 'to']) } : {}) }));
  result.aoi_snapshots = input.aoi_snapshots.map(s => ({ ...project(s, ['task_id', 'attempt_id', 't_ms', 'scroll_x', 'scroll_y', 'viewport']), ...(s.case_page !== undefined ? { case_page: s.case_page } : {}), elements: (s.elements as Obj[]).map(e => project(e, ['id', 'x', 'y', 'width', 'height'])) }));
  result.validations = input.validations.map(v => ({ ...project(v, ['started_at_ms', 'ended_at_ms', 'error_px', 'valid_ratio', 'passed']), points: (v.points as Obj[]).map(p => project(p, ['x', 'y', 'sample_count', 'valid_count', 'error_px'])) }));
  result.feedback = input.feedback === null ? null : project(input.feedback as Obj, ['ease', 'clarity', 'distraction', 'satisfaction', 'text']);
  return result as unknown as SessionRecord;
}
