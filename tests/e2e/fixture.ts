import { expect, type Page } from '@playwright/test';
import type { GazeAdapter, GazeListener } from '../../frontend/gaze/adapter';
declare global { interface Window { __gazeTest: { starts: number; stops: number; calibration: number; active: boolean; mode: string }; } }
export async function installFake(page: Page, mode: 'good' | 'biased' | 'bad' | 'denied' | 'lost' = 'good') {
  await page.addInitScript((mode) => {
    let listener: GazeListener | undefined;
    let timer: number | undefined;
    const stats: Window['__gazeTest'] = window.__gazeTest = { starts: 0, stops: 0, calibration: 0, active: false, mode };
    const emit = () => {
      if (!stats.active) return;
      const target = document.querySelector('[data-testid=validation-target]')?.getBoundingClientRect();
      const x = target ? target.x + target.width / 2 : 350;
      const y = target ? target.y + target.height / 2 : 350;
      const prediction = mode === 'biased' ? { x: innerWidth / 2, y: innerHeight / 2 } : { x: x + 2, y: y + 2 };
      listener?.(mode === 'bad' || mode === 'lost' ? null : prediction, performance.now());
    };
    const adapter: GazeAdapter = {
      source: 'test-double',
      async start(callback) { ++stats.starts; if (mode === 'denied') throw new DOMException('denied', 'NotAllowedError'); listener = callback; stats.active = true; timer = window.setInterval(emit, 40); },
      calibrate() { ++stats.calibration; }, preview() {}, pause() { stats.active = false; }, resume() { stats.active = true; },
      stop() { ++stats.stops; stats.active = false; clearInterval(timer); }, async reset() {},
    };
    window.__GAZECRAFT_TEST_ADAPTER__ = adapter;
  }, mode);
}
export async function start(page: Page, id = 'event') {
  await page.goto(`/study/${id}`);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: '同意并启动摄像头' }).click();
}
export async function validate(page: Page, passed = true) {
  for (let i = 0; i < 45; i++) await page.getByTestId('calibration-target').click();
  await page.getByRole('button', { name: '开始五点验证' }).click();
  await expect(page.getByRole('heading', { name: passed ? '验证通过，可以开始任务' : '定位暂未达到试采集门槛' })).toBeVisible({ timeout: 15000 });
}
export async function taskIntro(page: Page) {
  await page.getByRole('button', { name: '进入任务说明' }).click();
  await expect(page.locator('[data-stimulus]')).toHaveCount(0);
}
