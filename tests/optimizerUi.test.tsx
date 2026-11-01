import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { optimizerConfig } from '../configs/optimizer';
import { App } from '../frontend/App';
import { baseLayout } from '../frontend/data/layout';
import { serializeBundle } from '../frontend/optimizer/bundle';
import { review } from '../frontend/optimizer/controller';
import { renderPath } from '../frontend/optimizer/renderPath';
import type { CandidateBundle, EvaluatedCandidate } from '../frontend/optimizer/types';

afterEach(() => { cleanup(); review.clear(); vi.restoreAllMocks(); });
/** jsdom's File lacks text(); the component only needs size and text(). */
const file = (contents: string) => ({ name: 'bundle.json', size: contents.length, text: async () => contents });
const at = (path: string) => render(<MemoryRouter initialEntries={[path]}><App/></MemoryRouter>);

describe('render route', () => {
  it('replicates the task stage without app navigation or camera', () => {
    at(renderPath('event', baseLayout('event'), 'A'));
    expect(screen.queryByRole('navigation', { name: '主导航' })).toBeNull();
    expect(document.querySelector('[data-stimulus]')).toHaveAttribute('data-version', 'A');
    expect(document.querySelector('.task-bar')).toHaveTextContent('报名截止日期');
    expect(document.querySelector('script[src*=webgazer]')).toBeNull();
    expect(document.querySelector('.page-hero [data-attention-id=deadline]')).toBeNull();
  });
  it('keeps the preview page markup unchanged for version A defaults', () => {
    at('/pages/event');
    const article = document.querySelector('[data-stimulus]')!;
    expect(article.className).toBe('stimulus event');
    expect(article.getAttribute('style')).toBe('--page-title: 64px; --page-gap: 28px; --hero-height: 350px;');
    expect(article.querySelector('dl')!.className).toBe('facts facts-columns');
  });
  it('applies raised facts and emphasis inside the same column', () => {
    at(renderPath('event', { ...baseLayout('event'), factsPlacement: 'raised', factEmphasis: 2, heroArtScale: 0.6 }));
    expect(document.querySelector('.page-hero [data-attention-id=deadline]')).not.toBeNull();
    expect(document.querySelector('dl')!.className).toBe('facts facts-columns facts-emphasis-2');
    expect(document.querySelector('[data-stimulus]')).toHaveClass('hero-art-scaled');
    cleanup();
    at(renderPath('course', { ...baseLayout('course'), factsPlacement: 'raised' }));
    const aside = document.querySelector('.page-aside')!;
    expect(aside.firstElementChild!.tagName).toBe('DL');
  });
  it('rejects tokens outside the optimizer domain', () => {
    at(`/render/event?tokens=${encodeURIComponent(JSON.stringify({ ...baseLayout('event'), gap: 3 }))}`);
    expect(screen.getByRole('alert')).toHaveTextContent('gap');
  });
});

function candidate(id: string, feasible: boolean, objective: number): EvaluatedCandidate {
  const base = baseLayout('event');
  return { id, page_id: 'event', tokens: id === 'base' ? base : { ...base, heroHeight: 280 }, operations: id === 'base' ? [] : ['reduce-hero'], finding_refs: [0], edit_cost: 0.5, rationale: ['降低首屏高度'],
    measurements: [], constraints: [{ id: 'text-contrast-aa', viewport: [1366, 768], hard: true, passed: feasible, detail: feasible ? '' : '“x” 2.00 < 4.5' }], feasible, error: null, predicted: null,
    score: feasible ? { tasks: [{ task_id: 'find_deadline', target_aoi: 'deadline', attention: objective, area_fraction: 0.02, area_normalized: objective / 0.02 }], distraction: 0.1, edit_cost: 0.5, objective, first_glance: null } : null };
}
const bundle: CandidateBundle = {
  bundle_schema_version: '1.0', method_version: 'token-search-v1', created_at: '2026-11-01T00:00:00Z', test_only: true, page_id: 'event', base_version: 'A', base_tokens: baseLayout('event'),
  inputs: { sources: ['test-double'], session_ids: ['TEST_ONLY_s'], analysis_method_version: 'gaze-time-v1', used: [], excluded: [{ session_id: 'x', attempt_id: 'a', task_id: 'find_deadline', reasons: ['low-time-coverage'] }], feedback_codes: 0 },
  config: optimizerConfig, saliency: { name: 'gazecraft-heuristic-contrast-centre', variant: 'heuristic', precision: 'fp32', sha256: null, license: 'project source' },
  findings: [{ kind: 'distractor-early-capture', task_id: 'find_deadline', target_aoi: 'deadline', competitor_aoi: 'hero', evidence: [{ metric: 'median_hero_share_first_3s', value: 0.6, threshold: 0.35, comparison: '>', n_attempts: 3, session_ids: ['TEST_ONLY_s'] }] }],
  base: { ...candidate('base', true, 0.05), score: { ...candidate('base', true, 0.05).score!, edit_cost: 0, objective: 0.05 } },
  candidates: [candidate('cand-a', true, 0.08), candidate('cand-b', false, 0)], top: ['cand-a'],
  labels: { predicted: '模型预测注意力（非真实眼动）', observed: '开发队列真实眼动' },
};

describe('optimizer workbench', () => {
  it('imports, reviews with reasons, and freezes a labelled version B', async () => {
    const createObjectURL = vi.fn(() => 'blob:frozen');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    at('/optimizer');
    fireEvent.change(screen.getByLabelText('候选 JSON'), { target: { files: [file('{bad')] } });
    expect(await screen.findByText(/无法读取 JSON/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('候选 JSON'), { target: { files: [file(serializeBundle(bundle))] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('TEST ONLY');
    expect(screen.getByText(/非目标区域早期吸引注意/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /候选 cand-a/ })).toBeInTheDocument();
    expect(screen.getByTestId('score-table')).toHaveTextContent('+0.0300');
    fireEvent.click(screen.getByRole('button', { name: '采纳当前候选' }));
    expect(screen.getByText('请填写采纳理由')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看 cand-b' }));
    expect(screen.getAllByText('“x” 2.00 < 4.5').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('理由（采纳与拒绝必填）'), { target: { value: '对比度不足' } });
    fireEvent.click(screen.getByRole('button', { name: '拒绝当前候选' }));
    fireEvent.click(screen.getByRole('button', { name: /#1 · reduce-hero/ }));
    fireEvent.change(screen.getByLabelText('理由（采纳与拒绝必填）'), { target: { value: '目标更早出现' } });
    fireEvent.click(screen.getByRole('button', { name: '采纳当前候选' }));
    expect(screen.getByTestId('decision-log')).toHaveTextContent('目标更早出现');
    fireEvent.click(screen.getByRole('button', { name: '冻结为版本 B 并下载' }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(screen.getByText(/已冻结为版本 B/)).toBeInTheDocument();
    const link = click.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe('TEST_ONLY_event_B_tokens.json');
    expect(review.getSnapshot().frozen).toMatchObject({ tokens: { heroHeight: 280 }, decisions: [{ action: 'reject' }, { action: 'accept' }] });
  });
});
