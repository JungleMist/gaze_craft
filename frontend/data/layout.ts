import { pages } from '../../configs/pages';
import type { LayoutTokens, PageId } from './types';

/** Version A layout: the page's recorded design tokens plus neutral optimizer extensions. */
export function baseLayout(pageId: PageId): LayoutTokens {
  return { ...pages[pageId].tokens, factsPlacement: 'default', factEmphasis: 0, heroArtScale: 1 };
}

export const layoutKeys: (keyof LayoutTokens)[] = ['titleSize', 'gap', 'heroHeight', 'informationLayout', 'factsPlacement', 'factEmphasis', 'heroArtScale'];

/** Accepts only the exact key set with values from the given domain. */
export function parseLayoutTokens(value: unknown, domain: { [K in keyof LayoutTokens]: readonly LayoutTokens[K][] }): LayoutTokens {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('布局 token 必须是对象');
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (keys.join() !== [...layoutKeys].sort().join()) throw new Error('布局 token 字段不完整或包含未知字段');
  for (const key of layoutKeys) if (!(domain[key] as readonly unknown[]).includes(record[key])) throw new Error(`布局 token ${key} 超出允许取值`);
  return Object.fromEntries(layoutKeys.map(key => [key, record[key]])) as unknown as LayoutTokens;
}
