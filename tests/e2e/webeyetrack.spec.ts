import { test, expect } from '@playwright/test';
import { installFake } from './fixture';
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'] } });

test('real WebEyeTrack loads same-origin models, emits invalid synthetic frames and releases resources', async ({ page, baseURL }) => {
  test.setTimeout(90000);
  const failures: string[] = []; const remote: string[] = []; const errors: string[] = [];
  const localOrigin = new URL(baseURL!).origin;
  page.on('requestfailed', request => failures.push(request.url()));
  page.on('request', request => { const url = new URL(request.url()); if (url.origin !== localOrigin && url.protocol !== 'blob:' && url.protocol !== 'data:') remote.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    Object.assign(window, { __webEyeTracks: [] as MediaStreamTrack[] });
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await original(constraints);
      (window as unknown as { __webEyeTracks: MediaStreamTrack[] }).__webEyeTracks.push(...stream.getTracks());
      return stream;
    };
  });
  await page.goto('/debug/webeyetrack');
  expect(await page.locator('video').count()).toBe(0);
  await page.getByRole('checkbox', { name: '我同意在浏览器内使用摄像头调试眼动预测', exact: false }).check();
  await page.getByRole('button', { name: '启动摄像头', exact: true }).click();
  await page.waitForFunction(() => ['运行中', '初始化或恢复失败'].includes(document.querySelector('[role=status]')?.textContent ?? ''), undefined, { timeout: 60000 });
  if (await page.getByRole('alert').count()) throw new Error(await page.getByRole('alert').allTextContents().then(messages => messages.join('\n')));
  await expect(page.getByRole('status')).toHaveText('运行中', { timeout: 60000 });
  await expect(page.locator('#webeyetrack-video')).toBeVisible();
  await expect(page.getByTestId('debug-tracking')).toHaveText('未检测到视线', { timeout: 20000 });
  await expect(page.getByTestId('gaze-prediction-point')).toBeHidden();
  await page.getByRole('button', { name: '九点校准', exact: true }).click();
  await page.getByTestId('debug-calibration-target').click();
  await expect(page.getByRole('alert').last()).toContainText('等待新的有效画面');
  await expect(page.getByRole('status').last()).toContainText('已点击 0');
  await page.screenshot({ path: 'test-results/screenshots/webeyetrack-synthetic.png' });
  await page.getByRole('button', { name: '取消校准', exact: true }).click();
  await page.getByRole('button', { name: '暂停预测', exact: true }).click();
  await page.getByRole('button', { name: '继续预测', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('运行中');
  await page.getByRole('link', { name: '研究场景', exact: true }).click();
  await expect(page.locator('#webeyetrack-video')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __webEyeTracks: MediaStreamTrack[] }).__webEyeTracks.every(track => track.readyState === 'ended'))).toBe(true);
  expect(failures).toEqual([]); expect(remote).toEqual([]); expect(errors).toEqual([]);
});

test('debug cancellation during asynchronous personal fitting never reports a completed calibration', async ({ page }) => {
  await installFake(page);
  await page.addInitScript(() => {
    window.__GAZECRAFT_TEST_ADAPTER__!.finishCalibration = () => new Promise(resolve => setTimeout(() => { Object.assign(window, { __webEyeFitDone: true }); resolve(); }, 1200));
  });
  await page.goto('/study/event');
  await expect(page.getByLabel('眼动引擎', { exact: true })).toHaveValue('webeyetrack');
  await page.goto('/debug/webeyetrack');
  await page.getByRole('checkbox', { name: '我同意在浏览器内使用摄像头调试眼动预测', exact: false }).check();
  await page.getByRole('button', { name: '启动摄像头', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('TEST ONLY');
  await page.getByRole('button', { name: '九点校准', exact: true }).click();
  for (let i = 0; i < 45; ++i) await page.getByTestId('debug-calibration-target').click();
  await expect(page.getByRole('heading', { name: '正在适配个人眼动模型' })).toBeVisible();
  await expect(page.getByTestId('debug-calibration-target')).toBeDisabled();
  await page.screenshot({ path: 'test-results/screenshots/webeyetrack-personal-fitting.png' });
  await page.getByRole('button', { name: '取消校准', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('已暂停，点击继续后恢复');
  // Wait past the fake fitting completion without using a fixed sleep.
  await page.waitForFunction(() => Reflect.get(window, '__webEyeFitDone') === true);
  await expect(page.getByText('已完成九点校准（尚未验证误差）')).toHaveCount(0);
  await page.getByRole('button', { name: '停止摄像头', exact: true }).click();
  await page.getByRole('link', { name: '采集记录 ↗' }).click();
  await expect(page.getByRole('heading', { name: '还没有采集记录' })).toBeVisible();
});
