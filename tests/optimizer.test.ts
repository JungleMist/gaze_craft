import { describe, expect, it } from 'vitest';
import { optimizerConfig } from '../configs/optimizer';
import { pages } from '../configs/pages';
import type { AoiMetrics, AttemptAnalysis, SessionAnalysis } from '../frontend/data/analysisTypes';
import { baseLayout, parseLayoutTokens } from '../frontend/data/layout';
import { parseBundle, serializeBundle } from '../frontend/optimizer/bundle';
import { checkConstraints, isFeasible } from '../frontend/optimizer/constraints';
import { ReviewController, replay } from '../frontend/optimizer/controller';
import { diagnose, median } from '../frontend/optimizer/diagnosis';
import { editCost, generateCandidates, stableKey } from '../frontend/optimizer/generate';
import { exclusiveMass, rankTopK, scoreCandidate } from '../frontend/optimizer/scoring';
import type { CandidateBundle, EvaluatedCandidate, Measurement, SaliencyGrid } from '../frontend/optimizer/types';

const window = (share: number | null) => ({ duration_ms: 3000, observed_ms: 3000, coverage: 1, dwell_ms: 0, share });
function metric(aoi_id: string, is_target: boolean, first_hit_ms: number | null, share3: number | null): AoiMetrics {
  return { aoi_id, is_target, first_hit_ms, dwell_ms: 0, share: share3, first_1s: window(share3), first_3s: window(share3) };
}
/** Synthetic analysis objects for rule tests; labelled by `source` like every other test double. */
function analysis(id: string, opts: { source?: SessionAnalysis['source']; firstHit?: number | null; target?: number; hero?: number; correct?: boolean; reasons?: string[] } = {}): SessionAnalysis {
  const source = opts.source ?? 'webeyetrack';
  const reasons = opts.reasons ?? (source === 'test-double' ? ['test-only'] : []);
  const attempt = {
    task: { attempt_id: `${id}-a`, task_id: 'find_deadline', target_aoi: 'deadline', completed: true, correct: opts.correct ?? true },
    quality: { eligible_for_comparison: reasons.length === 0, reasons },
    aoi_metrics: [metric('deadline', true, opts.firstHit === undefined ? 1000 : opts.firstHit, opts.target ?? 0.3), metric('hero', false, 0, opts.hero ?? 0.2)],
  } as unknown as AttemptAnalysis;
  return { source, session_id: id, page_id: 'event', cohort: 'development', version: 'A', attempts: [attempt] } as unknown as SessionAnalysis;
}

describe('layout tokens', () => {
  it('defaults to the recorded version A tokens', () => {
    expect(baseLayout('event')).toEqual({ ...pages.event.tokens, factsPlacement: 'default', factEmphasis: 0, heroArtScale: 1 });
    for (const id of ['event', 'course'] as const) expect(parseLayoutTokens(baseLayout(id), optimizerConfig.domain)).toEqual(baseLayout(id));
  });
  it('rejects unknown keys and out-of-domain values', () => {
    expect(() => parseLayoutTokens({ ...baseLayout('event'), extra: 1 }, optimizerConfig.domain)).toThrow();
    expect(() => parseLayoutTokens({ ...baseLayout('event'), heroHeight: 999 }, optimizerConfig.domain)).toThrow(/heroHeight/);
  });
});

describe('diagnose', () => {
  const page = pages.event;
  it('median treats a never-hit target as slowest', () => {
    expect(median([1, Infinity, 3])).toBe(3); expect(median([])).toBeNull(); expect(median([1, 2])).toBe(1.5);
  });
  it('excludes test doubles and ineligible attempts with reasons', () => {
    const result = diagnose([analysis('t', { source: 'test-double', firstHit: 9000 }), analysis('q', { reasons: ['low-time-coverage'] })], page);
    expect(result.findings).toEqual([]); expect(result.used).toEqual([]);
    expect(result.excluded.map(e => e.reasons)).toEqual([['test-only'], ['low-time-coverage']]);
    expect(result.test_only).toBe(false);
  });
  it('needs the configured minimum number of attempts', () => {
    expect(diagnose([analysis('a', { firstHit: 9000 }), analysis('b', { firstHit: 9000 })], page).findings).toEqual([]);
  });
  it('reports threshold crossings with exported evidence', () => {
    const data = ['a', 'b', 'c'].map(id => analysis(id, { firstHit: id === 'c' ? null : 2500, target: 0.1, hero: 0.5, correct: id !== 'a' }));
    const { findings } = diagnose(data, page, { feedback: [{ session_id: 'a', task_id: null, code: 'location-hard' }, { session_id: 'b', task_id: 'find_deadline', code: 'location-hard' }] });
    expect(findings.map(f => f.kind)).toEqual(['target-slow-discovery', 'target-missed-early', 'distractor-early-capture', 'task-error', 'feedback-location-hard']);
    expect(findings[0].evidence[0]).toMatchObject({ value: 2500, threshold: 2000, n_attempts: 3, session_ids: ['a', 'b', 'c'] });
    expect(findings[0].evidence[0].note).toMatch(/1 次尝试未命中/);
    expect(findings[2].competitor_aoi).toBe('hero');
  });
  it('does not fire at the threshold itself', () => {
    const data = ['a', 'b', 'c'].map(id => analysis(id, { firstHit: 2000, target: 0.15, hero: 0.35 }));
    expect(diagnose(data, page).findings).toEqual([]);
  });
  it('accepts test doubles only on explicit opt-in and marks the result', () => {
    const data = ['a', 'b', 'c'].map(id => analysis(id, { source: 'test-double', firstHit: 5000 }));
    const result = diagnose(data, page, { allowTestOnly: true });
    expect(result.test_only).toBe(true); expect(result.findings[0].kind).toBe('target-slow-discovery');
  });
});

describe('generateCandidates', () => {
  const base = baseLayout('event');
  const findings = diagnose(['a', 'b', 'c'].map(id => analysis(id, { firstHit: 3000, hero: 0.5 })), pages.event).findings;
  it('is deterministic, deduplicated, bounded and inside the domain', () => {
    const first = generateCandidates('event', base, findings);
    expect(first).toEqual(generateCandidates('event', base, findings));
    expect(first.length).toBeGreaterThan(5); expect(first.length).toBeLessThanOrEqual(optimizerConfig.search.max_candidates);
    expect(new Set(first.map(c => stableKey(c.tokens))).size).toBe(first.length);
    expect(first.some(c => stableKey(c.tokens) === stableKey(base))).toBe(false);
    for (const c of first) {
      expect(parseLayoutTokens(c.tokens, optimizerConfig.domain)).toEqual(c.tokens);
      expect(c.operations.length).toBeLessThanOrEqual(2);
      expect(c.rationale).toHaveLength(c.operations.length);
    }
    expect(first[0].operations).toHaveLength(1);
  });
  it('produces nothing without findings and respects operation gating', () => {
    expect(generateCandidates('event', base, [])).toEqual([]);
    const other = findings.filter(f => f.kind === 'distractor-early-capture').map(f => ({ ...f, competitor_aoi: 'date' }));
    expect(generateCandidates('event', base, other)).toEqual([]);
  });
  it('normalises edit cost by domain span', () => {
    expect(editCost(base, { ...base, heroHeight: 280 }, optimizerConfig.domain)).toBeCloseTo(2 / 4);
    expect(editCost(base, { ...base, factsPlacement: 'raised', titleSize: 56 }, optimizerConfig.domain)).toBeCloseTo(1 + 1 / 3);
  });
});

function measurement(patch: Partial<Measurement> = {}): Measurement {
  return { viewport: [1366, 768], document: [1366, 1600], horizontal_overflow: false, clipped: [], headings: ['H1:t'], focus_order: ['button:x'], fixed_elements: 0, background: 'rgb(255,255,255)', screenshot: null,
    contrast: { checker: 'gazecraft-wcag-aa-v1', failures: [], incomplete: 0 },
    aois: [{ id: 'hero', x: 0, y: 0, width: 800, height: 400 }, { id: 'title', x: 40, y: 40, width: 400, height: 80 }, { id: 'deadline', x: 0, y: 420, width: 260, height: 80 }, { id: 'location', x: 280, y: 420, width: 260, height: 80 }, { id: 'cta', x: 900, y: 300, width: 240, height: 48 }],
    ...patch };
}

describe('checkConstraints', () => {
  const page = pages.event;
  const failed = (m: Measurement) => checkConstraints(m, measurement(), page).filter(r => r.hard && !r.passed).map(r => r.id);
  it('passes the baseline and allows nested AOIs', () => {
    const results = checkConstraints(measurement(), measurement(), page);
    expect(isFeasible(results)).toBe(true);
    expect(results.filter(r => r.hard).length).toBeGreaterThanOrEqual(3);
  });
  it('rejects partial overlap, clipping, order changes, contrast and small CTA', () => {
    const base = measurement();
    expect(failed(measurement({ aois: base.aois.map(a => a.id === 'location' ? { ...a, x: 200 } : a) }))).toEqual(['aoi-no-partial-overlap']);
    expect(failed(measurement({ clipped: ['dd@deadline'] }))).toEqual(['no-text-clipping']);
    expect(failed(measurement({ headings: ['H2:x', 'H1:t'] }))).toEqual(['heading-order-preserved']);
    expect(failed(measurement({ focus_order: [] }))).toEqual(['focus-order-preserved']);
    expect(failed(measurement({ contrast: { checker: 'gazecraft-wcag-aa-v1', failures: [{ text: 'x', ratio: 2, required: 4.5 }], incomplete: 0 } }))).toEqual(['text-contrast-aa']);
    expect(failed(measurement({ aois: base.aois.map(a => a.id === 'cta' ? { ...a, height: 30 } : a) }))).toEqual(['cta-min-size']);
    expect(failed(measurement({ aois: base.aois.filter(a => a.id !== 'location') }))).toEqual(['aoi-present']);
    expect(failed(measurement({ aois: base.aois.map(a => a.id === 'deadline' ? { ...a, width: 520, height: 80 } : a) }))).toContain('target-area-budget');
    expect(failed(measurement({ fixed_elements: 1, horizontal_overflow: true }))).toEqual(['no-horizontal-overflow', 'no-fixed-elements']);
  });
  it('reports soft constraints without rejecting', () => {
    const results = checkConstraints(measurement({ aois: measurement().aois.map(a => a.id === 'deadline' ? { ...a, y: 900 } : a), contrast: { checker: 'gazecraft-wcag-aa-v1', failures: [], incomplete: 2 } }), measurement(), page);
    expect(isFeasible(results)).toBe(true);
    expect(results.filter(r => !r.passed).map(r => r.id)).toEqual(['contrast-check-complete', 'targets-above-fold']);
  });
});

function uniformGrid(width = 1366, height = 1600, step = 8): SaliencyGrid {
  const columns = Math.ceil(width / step); const rows = Math.ceil(height / step);
  return { source: 'baseline', model: { name: 'test', variant: 'heuristic', precision: 'fp32', sha256: null, license: 'test' }, region: 'full-page', depth_prior: { kind: 'none' },
    tile_plan: { region_height: height, tile_width: width, tile_height: 1025, stride: 769, overlap: 0.25, aspect_error: 0, tiles: [] }, columns, rows, step_px: step, values: new Array(columns * rows).fill(1 / (columns * rows)) };
}

describe('scoring', () => {
  const m = measurement();
  it('attributes mass exclusively to the smallest containing AOI', () => {
    const grid = uniformGrid();
    const { mass, unassigned } = exclusiveMass(grid, m.aois);
    const cell = 1 / (grid.columns * grid.rows);
    expect(mass.title).toBeCloseTo(50 * 10 * cell, 9);
    expect(mass.hero).toBeCloseTo((100 * 50 - 50 * 10) * cell, 9);
    expect(Object.values(mass).reduce((a, b) => a + b, 0) + unassigned).toBeCloseTo(1, 9);
  });
  it('computes J with area-normalised attention near 1 for a uniform map', () => {
    const score = scoreCandidate(uniformGrid(), m.aois, pages.event, 1366, 0.5);
    const deadline = score.tasks.find(t => t.target_aoi === 'deadline')!;
    expect(deadline.area_normalized).toBeCloseTo(1, 1);
    const expected = score.tasks.reduce((s, t) => s + t.attention, 0) - 0.5 * score.distraction - 0.02 * 0.5;
    expect(score.objective).toBeCloseTo(expected, 12);
  });
  it('ranks feasible candidates and prefers distinct leading operations', () => {
    const c = (id: string, op: string, objective: number, feasible = true) => ({ id, operations: [op], edit_cost: 0, feasible, score: { objective } } as unknown as EvaluatedCandidate);
    expect(rankTopK([c('a', 'reduce-hero', 0.5), c('b', 'reduce-hero', 0.4), c('x', 'raise-facts', 0.9, false), c('d', 'emphasize-facts', 0.3)], 3)).toEqual(['a', 'd', 'b']);
  });
});

function bundle(): CandidateBundle {
  const base = baseLayout('event');
  const evaluated = (id: string, feasible: boolean): EvaluatedCandidate => ({ id, page_id: 'event', tokens: id === 'base' ? base : { ...base, heroHeight: 320 }, operations: id === 'base' ? [] : ['reduce-hero'], finding_refs: [], edit_cost: 0.25, rationale: [],
    measurements: [measurement()], constraints: [], feasible, score: { tasks: [], distraction: 0, edit_cost: 0.25, objective: 0.1, first_glance: null }, error: null, predicted: null });
  return { bundle_schema_version: '1.0', method_version: 'token-search-v1', created_at: '2026-11-01T00:00:00Z', test_only: true, page_id: 'event', base_version: 'A', base_tokens: base,
    inputs: { sources: ['test-double'], session_ids: ['s'], analysis_method_version: 'gaze-time-v1', used: [], excluded: [], feedback_codes: 0 }, config: optimizerConfig, saliency: uniformGrid().model,
    findings: [], base: evaluated('base', true), candidates: [evaluated('cand-1', true), evaluated('cand-2', false)], top: ['cand-1'], labels: { predicted: '模型预测注意力（非真实眼动）', observed: '开发队列真实眼动' } };
}

describe('bundle', () => {
  it('round-trips and rejects malformed files', () => {
    expect(parseBundle(serializeBundle(bundle()))).toEqual(bundle());
    expect(() => parseBundle('nope')).toThrow(/JSON/);
    expect(() => parseBundle(JSON.stringify({ ...bundle(), bundle_schema_version: '2.0' }))).toThrow(/1.0/);
    expect(() => parseBundle(JSON.stringify({ ...bundle(), top: ['missing'] }))).toThrow(/Top/);
    expect(() => parseBundle(JSON.stringify({ ...bundle(), candidates: [{ ...bundle().candidates[0], tokens: { titleSize: 1 } }] }))).toThrow();
  });
});

describe('ReviewController', () => {
  const clock = () => new Date('2026-11-01T12:00:00Z');
  it('keeps an append-only log where undo reverts the latest decision', () => {
    const review = new ReviewController(clock);
    review.load(bundle(), serializeBundle(bundle()));
    expect(review.getSnapshot().selected).toBe('cand-1');
    expect(() => review.accept('cand-1', ' ')).toThrow(/理由/);
    expect(() => review.accept('cand-2', 'x')).toThrow(/硬约束/);
    review.reject('cand-2', '标题过小');
    review.accept('cand-1', '目标更早出现');
    expect(() => review.accept('cand-1', 'again')).toThrow(/撤销/);
    expect(review.getSnapshot().accepted).toBe('cand-1');
    review.undo('重新比较');
    expect(review.getSnapshot()).toMatchObject({ accepted: null, statuses: { 'cand-2': 'rejected' } });
    review.undo();
    expect(review.getSnapshot().statuses).toEqual({});
    expect(() => review.undo()).toThrow();
    expect(review.getSnapshot().decisions.map(d => d.action)).toEqual(['reject', 'accept', 'undo', 'undo']);
    expect(review.getSnapshot().decisions[2].candidate_id).toBe('cand-1');
  });
  it('freezes the accepted candidate with a bundle hash and test-only label', async () => {
    const review = new ReviewController(clock);
    await expect(review.freeze()).rejects.toThrow();
    const text = serializeBundle(bundle());
    review.load(bundle(), text); review.accept('cand-1', '目标更早出现');
    const frozen = await review.freeze();
    expect(frozen).toMatchObject({ version: 'B', derived_from: 'A', test_only: true, candidate_id: 'cand-1', tokens: { heroHeight: 320 } });
    expect(frozen.bundle_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(replay(frozen.decisions).accepted).toBe('cand-1');
  });
});
