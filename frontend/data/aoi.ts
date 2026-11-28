import { isCasePage, type AoiSnapshot } from './types';
export function captureAois(root: HTMLElement, taskId: string, attemptId: string, time: number): AoiSnapshot {
  const casePage = root.querySelector<HTMLElement>('[data-case-page]')?.dataset.casePage;
  return { task_id: taskId, attempt_id: attemptId, t_ms: time, scroll_x: window.scrollX, scroll_y: window.scrollY, viewport: [window.innerWidth, window.innerHeight],
    ...(isCasePage(casePage) ? { case_page: casePage } : {}),
    elements: Array.from(root.querySelectorAll<HTMLElement>('[data-attention-id]')).map(element => {
      const rect = element.getBoundingClientRect();
      return { id: element.dataset.attentionId!, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }) };
}
