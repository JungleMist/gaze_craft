import type { Browser, Page } from '@playwright/test';
import { optimizerConfig } from '../../configs/optimizer';
import type { LayoutTokens, PageId } from '../../frontend/data/types';
import { renderPath, type RenderVersion } from '../../frontend/optimizer/renderPath';
import type { Measurement } from '../../frontend/optimizer/types';

/** Runs inside the page. Kept free of closures so Playwright can serialise it. */
function inspectPage(thresholds: { normal: number; large: number }): Omit<Measurement, 'viewport' | 'screenshot'> {
  const root = document.querySelector<HTMLElement>('[data-stimulus]');
  if (!root) throw new Error('render route has no stimulus');
  const doc = document.documentElement;
  const rect = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height }; };
  const aois = Array.from(root.querySelectorAll<HTMLElement>('[data-attention-id]')).map(el => ({ id: el.dataset.attentionId!, ...rect(el) }));
  const label = (el: Element) => `${el.tagName.toLowerCase()}${el.closest('[data-attention-id]') ? `@${(el.closest('[data-attention-id]') as HTMLElement).dataset.attentionId}` : ''}`;
  const textElements = Array.from(root.querySelectorAll<HTMLElement>('*')).filter(el => Array.from(el.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()));
  const clipped: string[] = [];
  for (const el of textElements) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if ((el.scrollWidth > el.clientWidth + 1 && style.overflowX !== 'visible') || (el.scrollHeight > el.clientHeight + 1 && style.overflowY !== 'visible')) clipped.push(label(el));
    const box = el.getBoundingClientRect();
    for (let parent = el.parentElement; parent && parent !== root.parentElement; parent = parent.parentElement) {
      const ps = getComputedStyle(parent);
      if (ps.overflow === 'visible') continue;
      const pr = parent.getBoundingClientRect();
      if (box.right > pr.right + 1 || box.bottom > pr.bottom + 1 || box.left < pr.left - 1 || box.top < pr.top - 1) { if (!parent.matches('.page-hero') || !el.closest('.poster-art, .course-monogram')) clipped.push(label(el)); }
      break;
    }
  }
  const parse = (color: string): [number, number, number, number] | null => {
    const m = color.match(/rgba?\(([^)]+)\)/); if (!m) return null;
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [parts[0], parts[1], parts[2], parts[3] ?? 1];
  };
  const lum = ([r, g, b]: number[]) => { const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const failures: { text: string; ratio: number; required: number }[] = [];
  let incomplete = 0;
  for (const el of textElements) {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || el.closest('[aria-hidden=true]')) continue;
    const fg = parse(style.color);
    let bg: [number, number, number, number] | null = null; let unknown = false;
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const s = getComputedStyle(node);
      if (s.backgroundImage !== 'none') { unknown = true; break; }
      const c = parse(s.backgroundColor);
      if (c && c[3] >= 1) { bg = c; break; }
      if (c && c[3] > 0) { unknown = true; break; }
    }
    if (!fg || fg[3] < 1 || unknown || !bg || Number(style.opacity) < 1) { incomplete++; continue; }
    const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const required = size >= 24 || (size >= 18.66 && weight >= 700) ? thresholds.large : thresholds.normal;
    if (ratio + 1e-6 < required) failures.push({ text: (el.textContent ?? '').trim().slice(0, 40), ratio, required });
  }
  const focusable = Array.from(root.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')).filter(el => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled);
  const positive = focusable.filter(el => el.tabIndex > 0).sort((a, b) => a.tabIndex - b.tabIndex);
  const focus_order = [...positive, ...focusable.filter(el => el.tabIndex === 0)].map(el => `${el.tagName.toLowerCase()}:${el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''}`);
  const fixed_elements = Array.from(document.body.querySelectorAll('*')).filter(el => { const r = el.getBoundingClientRect(); return ['fixed', 'sticky'].includes(getComputedStyle(el).position) && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight; }).length;
  return { document: [doc.scrollWidth, doc.scrollHeight], aois, horizontal_overflow: doc.scrollWidth > window.innerWidth, clipped: [...new Set(clipped)],
    headings: Array.from(root.querySelectorAll('h1, h2, h3')).map(h => `${h.tagName}:${h.textContent?.trim()}`), focus_order,
    contrast: { checker: 'gazecraft-wcag-aa-v1', failures, incomplete }, fixed_elements, background: getComputedStyle(document.body).backgroundColor };
}

export interface MeasuredPage { measurement: Measurement; page: Page; }

/** Opens the camera-free render route at DPR 1 with motion reduced, and measures it. Caller closes `page`. */
export async function measure(browser: Browser, baseUrl: string, pageId: PageId, tokens: LayoutTokens, viewport: [number, number], version: RenderVersion = 'candidate'): Promise<MeasuredPage> {
  const context = await browser.newContext({ viewport: { width: viewport[0], height: viewport[1] }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('close', () => { void context.close(); });
  await page.goto(new URL(renderPath(pageId, tokens, version), baseUrl).href);
  await page.locator('[data-stimulus]').waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const data = await page.evaluate(inspectPage, { normal: optimizerConfig.constraints.min_contrast_normal, large: optimizerConfig.constraints.min_contrast_large });
  return { page, measurement: { ...data, viewport, screenshot: null } };
}
