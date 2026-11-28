import { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { isPageId, pages } from '../../configs/pages';
import { optimizerConfig } from '../../configs/optimizer';
import { Brand } from '../components/Brand';
import { baseLayout, parseLayoutTokens } from '../data/layout';
import type { LayoutTokens } from '../data/types';
import { StimulusPage } from '../pages/StimulusPage';

const versionLabels: Record<string, string> = { A: 'A', B: 'B', C: 'C', candidate: '候选' };

/** Camera-free replica of the task stage, for Playwright measurement and workbench previews only. */
export function RenderRoute() {
  const { pageId } = useParams();
  const [query] = useSearchParams();
  const parsed = useMemo((): { tokens: LayoutTokens } | { error: string } | null => {
    if (!isPageId(pageId)) return null;
    const raw = query.get('tokens');
    if (raw === null) return { tokens: baseLayout(pageId) };
    try { return { tokens: parseLayoutTokens(JSON.parse(raw), optimizerConfig.domain) }; } catch (error) { return { error: error instanceof Error ? error.message : '无法解析布局 token' }; }
  }, [pageId, query]);
  if (!isPageId(pageId) || !parsed) return <main id="main-content" className="shell empty-state"><h1>未找到示例页面</h1><Link to="/">返回首页</Link></main>;
  if ('error' in parsed) return <main id="main-content" className="shell empty-state"><h1>布局 token 无效</h1><p role="alert" className="notice danger">{parsed.error}</p></main>;
  const page = pages[pageId];
  const task = page.tasks.find(t => t.id === query.get('task')) ?? page.tasks[0];
  const version = versionLabels[query.get('version') ?? 'candidate'] ?? '候选';
  return <div className="study-shell render-frame" data-render-frame>
    <header className="study-header" inert><Brand/><span>{page.name}</span><span className="button secondary compact">退出采集</span></header>
    <main id="main-content"><div className="task-bar" inert><div><span className="eyebrow">TASK 1 / 2</span><strong>{task.prompt}</strong><span className="small muted">正在采集 · 不限时</span></div><div className="answer-form"><label>你的答案</label><div className="answer-row"><input readOnly value="" aria-label="你的答案"/><button className="button">提交答案</button></div><button className="text-link small" type="button">放弃这项任务</button></div></div>
      <div className="shell task-stimulus"><StimulusPage key={pageId} pageId={pageId} studyMode measurement tokens={parsed.tokens} versionLabel={version}/></div></main>
  </div>;
}
