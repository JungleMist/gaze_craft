import { test, expect } from '@playwright/test';
import { installFake, start, validate, taskIntro } from './fixture';
import { readFile } from 'node:fs/promises';
import { analysisFixture } from '../analysisFixture';
test('complete calibrated session, preserve provenance in downloads and clear', async ({ page }) => {
  await installFake(page); await start(page);
  await page.screenshot({ path: 'test-results/screenshots/calibration.png' });
  await validate(page);
  await page.screenshot({ path: 'test-results/screenshots/quality.png' });
  expect(await page.evaluate(() => window.__gazeTest.calibration)).toBe(45);
  await taskIntro(page);
  await page.screenshot({ path: 'test-results/screenshots/task-intro.png' });
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '开始任务', exact: true }).click();
    if (i === 0) await page.screenshot({ path: 'test-results/screenshots/task.png', fullPage: true });
    const prompt = await page.locator('.task-bar strong').innerText();
    await page.locator('#task-answer').fill(prompt.includes('截止') ? '2026年11月06日 18:00' : '创意中心 A201');
    await page.getByRole('button', { name: '提交答案' }).click();
  }
  await expect(page.getByRole('heading', { name: '最后，谈谈你的体验。' })).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/feedback.png', fullPage: true });
  expect(await page.evaluate(() => window.__gazeTest.active)).toBe(false);
  for (const key of ['ease', 'clarity', 'distraction', 'satisfaction']) await page.locator(`input[name=${key}][value="5"]`).check();
  await page.getByLabel('哪里让你难以找到信息？（选填）').fill('测试反馈，不用于研究。');
  await page.getByRole('button', { name: '完成并查看数据 →' }).click();
  await expect(page).toHaveURL('/results');
  await page.screenshot({ path: 'test-results/screenshots/results.png', fullPage: true });
  await expect(page.getByRole('cell', { name: '正确', exact: true })).toHaveCount(2);
  await expect(page.getByRole('heading', { name: '凝视分布与 AOI 指标' })).toBeVisible();
  let originalSessionId = '';
  for (const format of ['JSON', 'JSONL', 'CSV']) {
    const pending = page.waitForEvent('download'); await page.getByRole('button', { name: `下载 ${format}`, exact: true }).click();
    const download = await pending; expect(download.suggestedFilename()).toMatch(/^TEST_ONLY_/);
    const text = await readFile((await download.path())!, 'utf8');
    expect(text).toContain('test-double');
    if (format === 'JSON') { const session = JSON.parse(text); originalSessionId = session.session_id; expect(session.tasks).toHaveLength(2); expect(session.aoi_snapshots.length).toBeGreaterThan(0); expect(session.status).toBe('completed'); }
    if (format === 'JSONL') { const lines = text.trim().split('\n').map(line => JSON.parse(line)); expect(lines[0].gaze_analysis.method_version).toBe('gaze-time-v1'); }
  }
  await page.getByLabel('导入完整会话 JSON').setInputFiles({ name: 'TEST_ONLY_session.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(analysisFixture())) });
  await expect(page.getByTestId('time-coverage')).toHaveText('100.0%');
  await page.getByLabel('数据来源', { exact: true }).selectOption('current');
  await page.getByText('会话元信息', { exact: true }).click();
  await expect(page.getByText(originalSessionId, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__gazeTest.active)).toBe(false);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '清空当前会话' }).click();
  await expect(page.getByRole('heading', { name: '还没有采集记录' })).toBeVisible();
  await page.getByLabel('数据来源', { exact: true }).selectOption('imported');
  await expect(page.getByTestId('time-coverage')).toHaveText('100.0%');
});
test('denied camera permission is recoverable and supports camera-free preview', async ({ page }) => {
  await installFake(page, 'denied'); await start(page);
  await expect(page.getByRole('alert')).toContainText('权限被拒绝');
  expect(await page.evaluate(() => window.__gazeTest.active)).toBe(false);
  await page.getByRole('link', { name: '无摄像头预览' }).click();
  await expect(page.locator('[data-stimulus]')).toBeVisible();
});
test('failed independent validation cannot enter tasks or silently train the model', async ({ page }) => {
  await installFake(page, 'biased'); await start(page); await validate(page, false);
  await expect(page.getByText('100.0%', { exact: true })).toBeVisible();
  await page.getByText('查看五点误差与有效样本数').press('Enter');
  await expect(page.getByText(/中心 · 0.0 CSS px/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载本轮会话 JSON' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.json$/);
  await expect(page.getByRole('button', { name: '进入任务说明' })).toHaveCount(0);
  expect(await page.evaluate(() => window.__gazeTest.calibration)).toBe(45);
  await page.getByRole('button', { name: '重新校准' }).click();
  await expect(page.getByTestId('calibration-target')).toBeVisible();
  page.once('dialog', dialog => dialog.accept()); await page.getByRole('button', { name: '退出采集' }).click();
  await expect(page).toHaveURL('/results'); expect(await page.evaluate(() => window.__gazeTest.active)).toBe(false);
});
test('abandonment and viewport interruption remain in the record', async ({ page }) => {
  await installFake(page); await start(page, 'course'); await validate(page); await taskIntro(page);
  await page.getByRole('button', { name: '开始任务', exact: true }).click();
  await page.getByRole('button', { name: '放弃这项任务' }).click();
  await page.getByRole('button', { name: '开始任务', exact: true }).click();
  await page.setViewportSize({ width: 1200, height: 768 });
  await expect(page.getByRole('heading', { name: '采集已暂停' })).toBeVisible();
  await expect(page.getByText('窗口尺寸已改变。', { exact: false })).toBeVisible();
  page.once('dialog', dialog => dialog.accept()); await page.getByRole('button', { name: '退出采集' }).click();
  await expect(page.getByRole('cell', { name: '主动放弃' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '窗口改变' })).toBeVisible();
});
test('hidden task pauses, retains answer and resumes only on explicit confirmation', async ({ page }) => {
  await installFake(page); await start(page); await validate(page); await taskIntro(page);
  await page.getByRole('button', { name: '开始任务', exact: true }).click();
  await page.getByLabel('你的答案').fill('尚未完成的答案');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.getByRole('heading', { name: '采集已暂停' })).toBeVisible();
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); document.dispatchEvent(new Event('visibilitychange')); });
  expect(await page.evaluate(() => window.__gazeTest.active)).toBe(false);
  await page.getByRole('button', { name: '继续任务' }).click();
  await expect(page.getByLabel('你的答案')).toHaveValue('尚未完成的答案');
});
