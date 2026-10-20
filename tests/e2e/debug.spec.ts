import { test, expect } from '@playwright/test';
import { installFake } from './fixture';
async function startDebug(page: import('@playwright/test').Page) {
  await page.goto('/debug/webgazer');
  await page.getByRole('checkbox', { name: '我同意在浏览器内使用摄像头调试眼动预测', exact: false }).check();
  await page.getByRole('button', { name: '启动摄像头', exact: true }).click();
}
test('debug shows live prediction, calibrates and stops without creating study records', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await installFake(page);
  await page.goto('/debug/webgazer');
  await expect(page.getByRole('button', { name: '启动摄像头', exact: true })).toBeDisabled();
  expect(await page.locator('script[src*=webgazer]').count()).toBe(0);
  await page.getByRole('checkbox', { name: '我同意在浏览器内使用摄像头调试眼动预测', exact: false }).check();
  await page.getByRole('button', { name: '启动摄像头', exact: true }).click();
  const dot = page.getByTestId('gaze-prediction-point').locator('span');
  await expect(dot).toBeVisible(); await expect(page.getByTestId('debug-coordinates')).toHaveText('352, 352');
  const bounds = await dot.boundingBox(); expect(bounds!.x + bounds!.width / 2).toBeCloseTo(352, 0); expect(bounds!.y + bounds!.height / 2).toBeCloseTo(352, 0);
  await page.getByRole('checkbox', { name: '显示预测点', exact: true }).uncheck(); await expect(dot).toBeHidden();
  await page.getByRole('checkbox', { name: '显示预测点', exact: true }).check(); await expect(dot).toBeVisible();
  await page.getByRole('button', { name: '九点校准', exact: true }).click(); await expect(dot).toBeHidden();
  await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: '取消校准' })).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(page.getByTestId('debug-calibration-target')).toBeFocused();
  for (let i = 0; i < 45; i++) await page.getByTestId('debug-calibration-target').click();
  await expect(page.getByText('已完成九点校准（尚未验证误差）')).toBeVisible();
  expect(await page.evaluate(() => window.__gazeTest.calibration)).toBe(45); await expect(dot).toBeVisible();
  await page.getByLabel('调试场景').selectOption('event'); await expect(page.locator('[data-stimulus]')).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/debug-live-1366.png' });
  await page.getByRole('button', { name: '暂停预测', exact: true }).click(); await expect(dot).toBeHidden();
  await page.getByRole('button', { name: '继续预测', exact: true }).click(); await expect(dot).toBeVisible();
  await page.getByRole('button', { name: '停止摄像头', exact: true }).click(); await expect(dot).toBeHidden();
  expect(await page.evaluate(() => window.__gazeTest.active)).toBe(false);
  await page.getByRole('link', { name: '采集记录 ↗' }).click();
  await expect(page.getByRole('heading', { name: '还没有采集记录' })).toBeVisible(); expect(errors).toEqual([]);
});
test('lost tracking hides the marker and navigation releases the debug camera', async ({ page }) => {
  await installFake(page, 'lost'); await startDebug(page);
  await expect(page.getByTestId('debug-tracking')).toHaveText('未检测到视线');
  await expect(page.getByTestId('gaze-prediction-point').locator('span')).toBeHidden();
  await page.getByRole('link', { name: '研究场景', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect.poll(() => page.evaluate(() => window.__gazeTest.active)).toBe(false);
});
test('debug reflows at narrow and intermediate widths and pauses on visibility change', async ({ page }) => {
  await installFake(page); await startDebug(page);
  const dot = page.getByTestId('gaze-prediction-point').locator('span');
  await expect(dot).toBeVisible();
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(dot).toBeHidden();
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.getByRole('button', { name: '继续预测' })).toBeVisible();
  expect(await page.evaluate(() => window.__gazeTest.active)).toBe(false);
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/screenshots/debug-${width}.png`, fullPage: true });
  }
});
