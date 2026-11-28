import { expect, test } from '@playwright/test';
import { pages } from '../../configs/pages';
import { caseIds } from '../../frontend/data/types';

for (const width of [390,768,1366]) {
  test(`internal cases and host work at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:844});
    for (const id of caseIds) {
      await page.goto('/pages/'+id);
      const stimulus = page.locator('[data-stimulus]');
      await expect(stimulus).toHaveAttribute('data-case-page', 'overview');
      await expect(stimulus.getByRole('heading', { name: pages[id].title, level: 1 })).toBeVisible();
      await expect(stimulus.locator('.service-hero')).toHaveCSS('min-height', `${pages[id].tokens.heroHeight}px`);
      await expect(stimulus.locator('.service-body.default .service-guide')).toBeVisible();
      await expect(stimulus.locator('.service-body.default .service-facts [data-case-link]')).toHaveCount(3);
      await expect(stimulus.locator('[data-attention-id="overview-cta"]')).toBeVisible();
      await expect(stimulus.locator(`[data-attention-id="${pages[id].tasks[0].targetAoi}"]`)).toHaveCount(0);
      await stimulus.locator('[data-case-link="policies"]').focus();
      await page.keyboard.press('Enter');
      await expect(stimulus).toHaveAttribute('data-case-page', 'policies');
      await expect(stimulus.getByRole('heading', { level: 1 })).toBeFocused();
      await expect(stimulus.locator(`[data-attention-id="${pages[id].tasks[0].targetAoi}"]`)).toHaveCount(0);
      await stimulus.locator('[data-attention-id="nav-overview"]').click();
      await expect(stimulus).toHaveAttribute('data-case-page', 'overview');
      await stimulus.locator('[data-case-link="details"]').click();
      await expect(stimulus).toHaveAttribute('data-case-page', 'details');
      await expect(page).toHaveURL(`/pages/${id}`);
      for (const fact of pages[id].facts) {
        const area = stimulus.locator(`[data-attention-id="${fact.id}"]`);
        await expect(area.getByText(fact.label, { exact: true })).toBeVisible();
        await expect(area.getByText(fact.value, { exact: true })).toBeVisible();
        const box = await area.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThan(0);
        expect(box!.height).toBeGreaterThan(0);
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x+box!.width).toBeLessThanOrEqual(width);
      }
      await expect(stimulus).toHaveAttribute('data-version','A');
      await stimulus.locator('[data-attention-id="cta"]').focus();
      await page.keyboard.press('Enter');
      await expect(stimulus.locator('[data-attention-id="cta"]')).toHaveAttribute('aria-pressed','true');
      await page.screenshot({path:`test-results/screenshots/${id}-A-${width}.png`,fullPage:true});
    }
    await page.goto('/experiment');
    await page.getByLabel('轮次',{exact:true}).selectOption('retest');
    await page.getByRole('button',{name:'进入知情同意'}).click();
    await expect(page.getByRole('status')).toContainText('复测前须冻结');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
