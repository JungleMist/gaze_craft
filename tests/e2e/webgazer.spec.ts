import { test, expect } from '@playwright/test';
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'] } });
  test('loads local WASM assets, initializes real engine and releases all tracks on exit', async ({ page, baseURL }) => {
    test.setTimeout(60000);
    const failed: string[] = [];
    const errors: string[] = [];
    const remote: string[] = [];
    const localOrigin = new URL(baseURL!).origin;
    page.on('requestfailed', request => failed.push(request.url()));
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { const url = new URL(request.url()); if (url.origin !== localOrigin && url.protocol !== 'blob:' && url.protocol !== 'data:') remote.push(request.url()); });
    await page.addInitScript(() => {
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      Object.assign(window, { __realTracks: [] as MediaStreamTrack[] });
      navigator.mediaDevices.getUserMedia = async constraints => {
        const stream = await original(constraints);
        (window as unknown as { __realTracks: MediaStreamTrack[] }).__realTracks.push(...stream.getTracks());
        return stream;
      };
    });
    await page.goto('/study/event');
    await page.getByLabel('眼动引擎', { exact: true }).selectOption('webgazer');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: '同意并启动摄像头' }).click();
    await expect(page.getByTestId('calibration-target')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('#webgazerVideoContainer')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/official-calibration.png' });
    expect(await page.evaluate(() => (window as unknown as { __realTracks: MediaStreamTrack[] }).__realTracks.some(track => track.readyState === 'live'))).toBe(true);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '退出采集' }).click();
    await expect(page).toHaveURL('/results');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __realTracks: MediaStreamTrack[] }).__realTracks.every(track => track.readyState === 'ended'))).toBe(true);
    await expect(page.locator('#webgazerVideoContainer')).toHaveCount(0);
    expect(failed).toEqual([]); expect(remote).toEqual([]); expect(errors).toEqual([]);
  });

test('official WebGazer debug entry starts, pauses and releases synthetic camera', async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/debug/webgazer');
  await page.getByRole('checkbox', { name: '我同意在浏览器内使用摄像头调试眼动预测', exact: false }).check();
  await page.getByRole('button', { name: '启动摄像头', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('运行中', { timeout: 45000 });
  await expect(page.locator('#webgazerVideoContainer')).toBeVisible();
  await page.evaluate(() => {
    const video = document.querySelector<HTMLVideoElement>('#webgazerVideoFeed')!;
    Object.assign(window, { __debugTracks: (video.srcObject as MediaStream).getTracks() });
  });
  await page.getByRole('button', { name: '暂停预测', exact: true }).click();
  await expect(page.locator('#webgazerVideoContainer')).toBeHidden();
  await page.getByRole('button', { name: '继续预测', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('运行中');
  await page.getByRole('button', { name: '停止摄像头', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('未启动');
  expect(await page.evaluate(() => (window as unknown as { __debugTracks: MediaStreamTrack[] }).__debugTracks.every(track => track.readyState === 'ended'))).toBe(true);
  await expect(page.locator('#webgazerVideoContainer')).toHaveCount(0);
  expect(errors).toEqual([]);
});
