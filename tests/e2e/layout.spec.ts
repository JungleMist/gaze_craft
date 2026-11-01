import { expect, test } from '@playwright/test';
for (const width of [390, 768, 1366]) {
  test(`all pages reflow without overflow at ${width}px`, async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/pages/event', '/pages/course', '/study/event', '/results', '/debug/webeyetrack']) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await page.locator('script[src*=webgazer]').count()).toBe(0);
      await page.screenshot({ path: `test-results/screenshots/${path.replaceAll('/', '_') || 'home'}-${width}.png`, fullPage: true });
      if (path.includes('/pages/')) {
        const ids = await page.locator('[data-attention-id]').evaluateAll(elements => elements.map(el => el.getAttribute('data-attention-id')));
        expect(new Set(ids).size).toBe(ids.length);
        for (const target of ['location', path.endsWith('event') ? 'deadline' : 'schedule']) {
          const box = await page.locator(`[data-attention-id=${target}]`).boundingBox();
          expect(box!.width).toBeGreaterThan(50); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        }
      }
    }
    expect(errors).toEqual([]);
  });
}
test('keyboard navigation and reduced motion / 200% text remain usable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/'); await page.keyboard.press('Tab'); await expect(page.getByRole('link', { name: '跳到主要内容' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.goto('/pages/event');
  await page.evaluate(() => document.documentElement.style.fontSize = '200%');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '加入活动演示清单 ↗' }).focus();
  await page.keyboard.press('Enter'); await expect(page.getByRole('button', { name: '已加入演示清单 ✓' })).toBeFocused();
});
