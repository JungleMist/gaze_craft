import { optimizerConfig } from '../../configs/optimizer';
import type { PageDefinition } from '../data/types';
import type { Box, ConstraintResult, Measurement, OptimizerConfig } from './types';

const contains = (outer: Box, inner: Box): boolean => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
const intersects = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const sameSequence = (a: string[], b: string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Hard constraints reject a candidate; soft ones are reported only. `base` is version A measured
 * at the same viewport, so relative rules compare like with like.
 */
export function checkConstraints(m: Measurement, base: Measurement, page: PageDefinition, config: OptimizerConfig = optimizerConfig): ConstraintResult[] {
  const vp = m.viewport;
  const result = (id: string, hard: boolean, passed: boolean, detail: string): ConstraintResult => ({ id, viewport: vp, hard, passed, detail: passed ? '' : detail });
  const byId = new Map(m.aois.map(a => [a.id, a]));
  const missing = base.aois.map(a => a.id).filter(id => { const box = byId.get(id); return !box || box.width <= 0 || box.height <= 0 || box.x < 0 || box.y < 0 || box.x + box.width > m.document[0] + 0.5 || box.y + box.height > m.document[1] + 0.5; });
  const partial: string[] = [];
  for (let i = 0; i < m.aois.length; i++) for (let j = i + 1; j < m.aois.length; j++) {
    const [a, b] = [m.aois[i], m.aois[j]];
    if (intersects(a, b) && !contains(a, b) && !contains(b, a)) partial.push(`${a.id}×${b.id}`);
  }
  const cta = byId.get('cta');
  const area = (box: Box | undefined) => box ? box.width * box.height : 0;
  const grown = page.tasks.flatMap(t => { const before = area(base.aois.find(a => a.id === t.targetAoi)); const after = area(byId.get(t.targetAoi)); return before > 0 && after > before * config.constraints.max_target_area_ratio ? [`${t.targetAoi} ${(after / before).toFixed(2)}×`] : []; });
  const belowFold = page.tasks.flatMap(t => { const box = byId.get(t.targetAoi); return box && box.y + box.height > vp[1] ? [t.targetAoi] : []; });
  return [
    result('aoi-present', true, !missing.length, `缺失、零尺寸或越界：${missing.join(', ')}`),
    result('aoi-no-partial-overlap', true, !partial.length, `语义区域部分重叠（嵌套允许）：${partial.join(', ')}`),
    result('no-horizontal-overflow', true, !m.horizontal_overflow, '页面出现横向溢出'),
    result('no-text-clipping', true, !m.clipped.length, `文字被裁切：${m.clipped.join(', ')}`),
    result('heading-order-preserved', true, sameSequence(m.headings, base.headings), '标题层级或顺序与基线不同'),
    result('focus-order-preserved', true, sameSequence(m.focus_order, base.focus_order), '键盘焦点顺序与基线不同'),
    result('text-contrast-aa', true, !m.contrast.failures.length, m.contrast.failures.map(f => `“${f.text}” ${f.ratio.toFixed(2)} < ${f.required}`).join('；')),
    result('cta-min-size', true, !!cta && cta.width >= config.constraints.min_cta_px && cta.height >= config.constraints.min_cta_px, `主要操作小于 ${config.constraints.min_cta_px}px`),
    result('target-area-budget', true, !grown.length, `目标面积增长超过 ${config.constraints.max_target_area_ratio}×：${grown.join(', ')}`),
    result('no-fixed-elements', true, m.fixed_elements === 0, `存在 ${m.fixed_elements} 个 fixed/sticky 元素，长截图无法代表滚动视图`),
    result('contrast-check-complete', false, m.contrast.incomplete === 0, `${m.contrast.incomplete} 处文字背景无法自动判定，需人工检查`),
    result('targets-above-fold', false, !belowFold.length, `首屏外：${belowFold.join(', ')}`),
  ];
}

export const isFeasible = (results: ConstraintResult[]): boolean => results.every(r => !r.hard || r.passed);
