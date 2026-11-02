import { expect, test } from '@playwright/test';
import { optimizerConfig } from '../../configs/optimizer';
import { baseLayout } from '../../frontend/data/layout';
import { renderPath } from '../../frontend/optimizer/renderPath';
import type { CandidateBundle } from '../../frontend/optimizer/types';

const boxes = (page: import('@playwright/test').Page) => page.locator('[data-stimulus] [data-attention-id]').evaluateAll(elements => Object.fromEntries(elements.map(el => {
  const r = el.getBoundingClientRect(); return [el.getAttribute('data-attention-id'), [Math.round(r.width), Math.round(r.height)]];
})));

test('render route keeps version A geometry and has no fixed elements', async ({ page }) => {
  for (const id of ['event', 'course'] as const) {
    await page.goto(`/pages/${id}`); const preview = await boxes(page);
    await page.goto(renderPath(id, baseLayout(id), 'A')); const rendered = await boxes(page);
    expect(rendered).toEqual(preview);
    expect(await page.evaluate(() => Array.from(document.body.querySelectorAll('*')).filter(el => { const r = el.getBoundingClientRect(); return ['fixed', 'sticky'].includes(getComputedStyle(el).position) && r.height > 0 && r.bottom > 0 && r.top < innerHeight; }).length)).toBe(0);
  }
});

test('raised facts keep AA label contrast on the lime event hero', async ({ page }) => {
  await page.goto(renderPath('event', { ...baseLayout('event'), factsPlacement: 'raised' }));
  const ratio = await page.locator('.page-hero .facts dt').first().evaluate(dt => {
    const rgb = (color: string) => color.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
    const lum = (c: number[]) => c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const [a, b] = [lum(rgb(getComputedStyle(dt).color)), lum(rgb(getComputedStyle(dt.closest('.page-hero')!).backgroundColor))].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

for (const width of [390, 768, 1366]) {
  test(`extreme candidate tokens reflow without overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const id of ['event', 'course'] as const) {
      const d = optimizerConfig.domain;
      await page.goto(renderPath(id, { ...baseLayout(id), titleSize: d.titleSize[0], heroHeight: d.heroHeight[0], gap: d.gap.at(-1)!, factsPlacement: 'raised', factEmphasis: 2, heroArtScale: 0.6 }));
      await expect(page.locator('[data-attention-id=location]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/screenshots/render-${id}-raised-${width}.png`, fullPage: true });
    }
  });
}

function fixtureBundle(): CandidateBundle {
  const base = baseLayout('event');
  const evaluated = (id: string, tokens = base) => ({ id, page_id: 'event' as const, tokens, operations: id === 'base' ? [] : ['reduce-hero' as const], finding_refs: [0], edit_cost: 0.25, rationale: ['降低首屏高度'],
    measurements: [], constraints: [], feasible: true, error: null, predicted: null, score: { tasks: [], distraction: 0, edit_cost: 0.25, objective: id === 'base' ? 0.05 : 0.07, first_glance: null } });
  return { bundle_schema_version: '1.0', method_version: 'token-search-v1', created_at: '2026-11-01T00:00:00Z', test_only: true, page_id: 'event', base_version: 'A', base_tokens: base,
    inputs: { sources: ['test-double'], session_ids: ['TEST_ONLY_e2e'], analysis_method_version: 'gaze-time-v1', used: [], excluded: [], feedback_codes: 0 }, config: optimizerConfig,
    saliency: { name: 'gazecraft-heuristic-contrast-centre', variant: 'heuristic', precision: 'fp32', sha256: null, license: 'project source' }, findings: [],
    base: evaluated('base'), candidates: [evaluated('cand-e2e', { ...base, heroHeight: 320 })], top: ['cand-e2e'], labels: { predicted: '模型预测注意力（非真实眼动）', observed: '开发队列真实眼动' } };
}

for (const width of [390, 768, 1366]) {
  test(`workbench review works by keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/optimizer');
    await page.getByLabel('候选 JSON').setInputFiles({ name: 'TEST_ONLY_bundle.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixtureBundle())) });
    await expect(page.getByRole('alert')).toContainText('TEST ONLY');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: /#1 · reduce-hero/ }).focus();
    await page.keyboard.press('Enter');
    await page.getByLabel('理由（采纳与拒绝必填）').fill('目标更早出现');
    await page.getByRole('button', { name: '采纳当前候选' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('decision-log')).toContainText('目标更早出现');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '冻结为版本 B 并下载' }).click();
    expect((await download).suggestedFilename()).toBe('TEST_ONLY_event_B_tokens.json');
    await page.screenshot({ path: `test-results/screenshots/optimizer-${width}.png`, fullPage: true });
  });
}
