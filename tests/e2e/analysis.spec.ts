import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { analysisFixture } from '../analysisFixture';
import { analyzeSession } from '../../frontend/data/analysis';
import { generateHeatmap } from '../../frontend/data/heatmap';

async function importFixture(page: Page) {
  await page.getByLabel('导入完整会话 JSON').setInputFiles({ name: 'TEST_ONLY_session.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(analysisFixture())) });
  await expect(page.getByText('会话已导入，仅在本页内存中分析。')).toBeVisible();
}

test('imports raw JSON locally, exports identical analysis and labelled PNG, preserves data on failure', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/results'); await importFixture(page);
  await expect(page.getByTestId('analysis-quality')).toContainText('测试替身数据');
  await expect(page.getByTestId('time-coverage')).toHaveText('100.0%');
  await expect(page.getByTestId('aoi-metrics').getByRole('row', { name: /title（目标）/ })).toContainText('1.000 s');
  const pending = page.waitForEvent('download'); await page.getByRole('button', { name: '下载分析 JSON', exact: true }).click();
  const download = await pending; expect(download.suggestedFilename()).toMatch(/^TEST_ONLY_.*_analysis.json$/);
  const report = JSON.parse(await readFile((await download.path())!, 'utf8'));
  const expected = analyzeSession(analysisFixture());
  expect(report.attempts).toEqual(expected.attempts); expect(report.config).toEqual(expected.config);
  const expectedGrid = generateHeatmap(expected.attempts[0]);
  const { values, ...metadata } = report.heatmaps[0].grid;
  const { values: expectedValues, ...expectedMetadata } = expectedGrid;
  expect(metadata).toEqual(expectedMetadata); expect(values).toHaveLength(expectedValues.length);
  expect(Math.max(...expectedValues.map((value, i) => Math.abs(value - values[i])))).toBeLessThan(1e-14);
  await page.getByLabel('时间窗口', { exact: true }).selectOption('1s');
  await expect(page.getByTestId('gaze-heatmap')).toHaveAttribute('aria-label', /首 1 秒/);
  for (const button of ['下载 AOI CSV', '下载热图 PNG']) {
    const pending = page.waitForEvent('download'); await page.getByRole('button', { name: button, exact: true }).click();
    const download = await pending; expect(download.suggestedFilename()).toMatch(/^TEST_ONLY_/);
    const data = await readFile((await download.path())!);
    if (button.includes('PNG')) { expect(data.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a'); await download.saveAs('test-results/screenshots/TEST_ONLY_heatmap.png'); }
    else { expect(data.toString()).toContain('first_hit_ms'); expect(data.toString()).toContain('test-only'); }
  }
  await page.getByLabel('导入完整会话 JSON').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{}\n{}') });
  await expect(page.getByText(/已有记录保持可用/)).toBeVisible(); await expect(page.getByTestId('time-coverage')).toHaveText('100.0%');
  await page.getByLabel('数据来源', { exact: true }).selectOption('current');
  await expect(page.getByRole('heading', { name: '还没有采集记录' })).toBeVisible();
  await page.getByLabel('数据来源', { exact: true }).selectOption('imported'); await expect(page.getByTestId('gaze-heatmap')).toBeVisible();
  await page.getByRole('button', { name: '移除导入会话' }).click(); await expect(page.getByTestId('gaze-heatmap')).toHaveCount(0);
  expect(await page.locator('script[src*=webgazer]').count()).toBe(0); expect(errors).toEqual([]);
});

for (const width of [390, 768, 1366]) {
  test(`analysis reflows and supports keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/results'); await importFixture(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByLabel('时间窗口', { exact: true }).focus(); await page.keyboard.press('Tab');
    await expect(page.getByLabel('AOI 轮廓快照', { exact: true })).toBeFocused(); await page.keyboard.press('Shift+Tab');
    await expect(page.getByLabel('时间窗口', { exact: true })).toBeFocused();
    // Native macOS select popups are outside the DOM. Use the supported selection API,
    // while testing actual keyboard focus traversal and Enter-triggered export separately.
    await page.getByLabel('时间窗口', { exact: true }).selectOption('1s');
    const pending = page.waitForEvent('download'); await page.getByRole('button', { name: '下载热图 PNG' }).focus(); await page.keyboard.press('Enter');
    expect((await pending).suggestedFilename()).toContain('_1s_heatmap.png');
    await page.getByLabel('时间窗口', { exact: true }).focus();
    await page.screenshot({ path: `test-results/screenshots/analysis-${width}.png`, fullPage: true });
    await page.evaluate(() => document.documentElement.style.fontSize = '200%');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.getByRole('button', { name: '下载热图 PNG' })).toBeEnabled();
  });
}

test('reimporting the same session resets task and geometry selections', async ({ page }) => {
  const session = analysisFixture();
  const repeated = { ...session.tasks[0], attempt_id: 'second-attempt' };
  session.tasks.push(repeated);
  session.samples.push(...session.samples.map(s => ({ ...s, attempt_id: repeated.attempt_id })));
  session.aoi_snapshots.push({ ...structuredClone(session.aoi_snapshots[0]), attempt_id: repeated.attempt_id });
  await page.goto('/results');
  await page.getByLabel('导入完整会话 JSON').setInputFiles({ name: 'TEST_ONLY_session.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(session)) });
  await page.getByLabel('任务尝试（含放弃与中止）').selectOption('1');
  await page.getByLabel('时间窗口', { exact: true }).selectOption('3s');
  await expect(page.getByLabel('AOI 轮廓快照', { exact: true })).toHaveValue('1');
  await importFixture(page);
  await expect(page.getByLabel('任务尝试（含放弃与中止）')).toHaveValue('0');
  await expect(page.getByLabel('时间窗口', { exact: true })).toHaveValue('all');
  await expect(page.getByLabel('AOI 轮廓快照', { exact: true })).toHaveValue('0');
});
