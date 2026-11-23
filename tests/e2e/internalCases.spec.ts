import { expect, test } from '@playwright/test';
import { pages } from '../../configs/pages';
import { caseIds } from '../../frontend/data/types';

for (const width of [390,768,1366]) {
  test(`internal cases and host work at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:844});
    for (const id of caseIds) {
      await page.goto('/pages/'+id);
      const stimulus = page.locator('[data-stimulus]');
      for (const t of pages[id].tasks) {
        const box = await stimulus.locator(`[data-attention-id="${t.targetAoi}"]`).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThan(0);
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x+box!.width).toBeLessThanOrEqual(width);
      }
      await expect(stimulus).toHaveAttribute('data-version','A');
      await stimulus.getByRole('button').focus();
      await page.keyboard.press('Enter');
      await expect(stimulus.getByRole('button')).toHaveAttribute('aria-pressed','true');
      await page.screenshot({path:`test-results/screenshots/${id}-A-${width}.png`,fullPage:true});
    }
    await page.goto('/experiment');
    await page.getByLabel('轮次',{exact:true}).selectOption('retest');
    await page.getByRole('button',{name:'进入知情同意'}).click();
    await expect(page.getByRole('status')).toContainText('复测前须冻结');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
