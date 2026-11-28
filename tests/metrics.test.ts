import { describe, expect, it } from 'vitest';
import { captureConfig } from '../configs/capture';
import { pages } from '../configs/pages';
import { activeDuration, classifyGaze, evaluateValidation, isCorrect, toDocumentPoint, validationPoint, validRatio } from '../frontend/data/metrics';
import { serializeSession } from '../frontend/data/export';
import { caseIds, type GazeSample, type SessionRecord } from '../frontend/data/types';
import { analysisFixture } from './analysisFixture';
const sample = (x: number, y: number): GazeSample => ({ ...classifyGaze({ x, y }, 1366, 768), phase: 'validation', task_id: null, attempt_id: null, t_ms: 12, engine_elapsed_ms: 1, scroll_x: 0, scroll_y: 20, validation_point: 0 });
describe('gaze quality and coordinates', () => {
  it('retains invalid samples and finite components without clamping', () => {
    expect(classifyGaze(null, 100, 100).invalid_reason).toBe('tracking-lost');
    expect(classifyGaze({ x: NaN, y: 1 }, 100, 100)).toMatchObject({ x: null, y: 1, invalid_reason: 'non-finite' });
    expect(classifyGaze({ x: 100, y: 0 }, 100, 100).valid).toBe(false);
    expect(classifyGaze({ x: -1, y: 40 }, 100, 100).x).toBe(-1);
    const engineData = { x: 12, y: 24, eyeFeatures: { rawImage: 'must-not-export' } };
    expect(classifyGaze(engineData, 100, 100)).toEqual({ x: 12, y: 24, valid: true, invalid_reason: null });
    expect(validRatio([])).toBe(0);
    expect(validRatio([{ valid: true }, { valid: false }])).toBe(.5);
  });
  it('aligns viewport coordinates with document coordinates on scroll', () => expect(toDocumentPoint(20, 40, 5, 120)).toEqual({ x: 25, y: 160 }));
  it('computes average Euclidean error and fails empty or sparse validation', () => {
    const point = validationPoint(100, 100, Array.from({ length: 5 }, () => sample(103, 104)));
    expect(point.error_px).toBe(5);
    expect(evaluateValidation(Array(5).fill(point), captureConfig, 0, 10000).passed).toBe(true);
    expect(evaluateValidation([], captureConfig, 0, 10000).passed).toBe(false);
    expect(evaluateValidation(Array(5).fill(validationPoint(100, 100, [sample(100, 100)])), captureConfig, 0, 10000).passed).toBe(false);
    expect(evaluateValidation(Array(5).fill({ ...point, error_px: 151 }), captureConfig, 0, 10000).passed).toBe(false);
    expect(evaluateValidation(Array(5).fill({ ...point, sample_count: 10 }), captureConfig, 0, 10000).passed).toBe(false);
  });
});
describe('task semantics and exports', () => {
  it('normalizes whitespace, full width and time separators without fuzzy answer matching', () => {
    expect(isCorrect(' 每周三 １４：００—１６：００ ', ['每周三14:00–16:00'])).toBe(true);
    expect(isCorrect('教学楼 B302', ['教学楼B302'])).toBe(true);
    expect(isCorrect('B303', ['教学楼B302'])).toBe(false);
    expect(activeDuration(1000, 5000, 1500)).toBe(2500);
  });
  it('accepts the displayed target value and rejects the other facts in each internal case', () => {
    for (const id of caseIds) {
      const { facts, tasks } = pages[id];
      for (const task of tasks) {
        for (const fact of facts) {
          expect(isCorrect(fact.value, task.acceptedAnswers), `${id} / ${task.id} / ${fact.id}`).toBe(fact.id === task.targetAoi);
        }
      }
    }
  });
  it('exports full metadata, attempt quality, failed tasks, and CSV provenance', () => {
    const session = { ...analysisFixture(), schema_version: '1.0', source: 'test-double', session_id: 'session', participant_id: 'anon', cohort: 'development', page_id: 'event', version: 'A', viewport: [1366, 768],
      validations: [{ ended_at_ms: 5, error_px: 10 }, { ended_at_ms: 100, error_px: 100 }],
      tasks: [{ ...analysisFixture().tasks[0], attempt_id: 'attempt', started_at_ms: 10, task_id: 'find_location', completed: false, end_reason: 'abandoned' }],
      samples: [{ ...sample(10, 20), phase: 'task', task_id: 'find_location', attempt_id: 'attempt' }, { ...sample(-1, 20), phase: 'task', task_id: 'find_location', attempt_id: 'attempt' }], feedback: { text: '位置,不明显\n建议突出' }, aoi_snapshots: [] } as unknown as SessionRecord;
    expect(JSON.parse(serializeSession(session, 'json')).aoi_snapshots).toEqual([]);
    const line = JSON.parse(serializeSession(session, 'jsonl'));
    expect(line).toMatchObject({ source: 'test-double', completed: false, calibration_error_px: 10, valid_gaze_ratio: .5, end_reason: 'abandoned' });
    const csv = serializeSession(session, 'csv');
    expect(csv).toContain('source,session_id,participant_id,page_id,version');
    expect(csv).toContain('test-double,session,anon,event,A,task,find_location,attempt');
    expect(csv).toContain('out-of-bounds');
  });
});
