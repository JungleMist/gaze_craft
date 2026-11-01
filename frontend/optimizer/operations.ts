import type { LayoutTokens } from '../data/types';
import type { Operation, TokenDomain, TokenKey } from './types';

/** Up to `steps` neighbouring values in the domain, in the requested direction. */
function step<K extends TokenKey>(tokens: LayoutTokens, key: K, domain: TokenDomain, direction: -1 | 1, steps = 2): LayoutTokens[] {
  const values = domain[key] as readonly LayoutTokens[K][];
  const index = values.indexOf(tokens[key]);
  if (index < 0) return [];
  const out: LayoutTokens[] = [];
  for (let i = 1; i <= steps; i++) {
    const next = index + direction * i;
    if (next >= 0 && next < values.length) out.push({ ...tokens, [key]: values[next] });
  }
  return out;
}

const competitorIs = (...ids: string[]) => (f: { kind: string; competitor_aoi: string | null }) => f.kind !== 'distractor-early-capture' || ids.includes(f.competitor_aoi ?? '');

/** The closed edit vocabulary. Every variant stays inside the configured token domain. */
export const operations: Operation[] = [
  { id: 'reduce-hero', tokens: ['heroHeight'], addresses: ['distractor-early-capture', 'target-slow-discovery', 'target-missed-early'], when: competitorIs('hero', 'title'),
    apply: (t, d) => step(t, 'heroHeight', d, -1), rationale: f => f.competitor_aoi ? `${f.competitor_aoi} 在首 3 秒占比偏高：降低首屏高度，使 ${f.target_aoi} 更早进入视野` : `${f.target_aoi} 发现偏慢：降低首屏高度，让信息区上移` },
  { id: 'shrink-hero-art', tokens: ['heroArtScale'], addresses: ['distractor-early-capture'], when: competitorIs('hero'),
    apply: (t, d) => step(t, 'heroArtScale', d, -1), rationale: f => `${f.competitor_aoi} 早期吸引注意：缩小装饰图形，减少与 ${f.target_aoi} 的竞争` },
  { id: 'reduce-title', tokens: ['titleSize'], addresses: ['distractor-early-capture', 'target-slow-discovery'], when: competitorIs('hero', 'title'),
    apply: (t, d) => step(t, 'titleSize', d, -1), rationale: f => `降低标题字号，减弱首屏视觉权重，为 ${f.target_aoi} 让出层级` },
  { id: 'emphasize-facts', tokens: ['factEmphasis'], addresses: ['target-missed-early', 'target-slow-discovery', 'task-error', 'feedback-location-hard'],
    apply: (t, d) => step(t, 'factEmphasis', d, 1), rationale: f => `提高关键信息（含 ${f.target_aoi}）的字号/字重/边框等级` },
  { id: 'raise-facts', tokens: ['factsPlacement'], addresses: ['target-slow-discovery', 'target-missed-early', 'feedback-location-hard'],
    apply: (t, d) => step(t, 'factsPlacement', d, 1, 1), rationale: f => `把关键信息（含 ${f.target_aoi}）提升到所在栏目的更前位置，保持阅读与焦点顺序一致` },
  { id: 'increase-gap', tokens: ['gap'], addresses: ['task-error', 'feedback-location-hard'],
    apply: (t, d) => step(t, 'gap', d, 1, 1), rationale: f => `增大信息项间距，降低 ${f.target_aoi} 与相邻信息混淆的可能` },
  { id: 'switch-layout', tokens: ['informationLayout'], addresses: ['target-slow-discovery', 'task-error'],
    apply: (t, d) => (d.informationLayout as readonly LayoutTokens['informationLayout'][]).filter(v => v !== t.informationLayout).map(v => ({ ...t, informationLayout: v })),
    rationale: f => `切换信息排列方式（并列/堆叠），检验 ${f.target_aoi} 的可扫描性` },
];
