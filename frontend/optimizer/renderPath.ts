import type { LayoutTokens, PageId } from '../data/types';

export type RenderVersion = 'A' | 'B' | 'C' | 'candidate';

export function renderPath(pageId: PageId, tokens: LayoutTokens, version: RenderVersion = 'candidate', taskId?: string): string {
  const query = new URLSearchParams({ tokens: JSON.stringify(tokens), version });
  if (taskId) query.set('task', taskId);
  return `/render/${pageId}?${query}`;
}
