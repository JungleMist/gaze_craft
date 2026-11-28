import { useState, type CSSProperties } from 'react';
import { ServiceCase } from './ServiceCase';
import { pages } from '../../configs/pages';
import { baseLayout } from '../data/layout';
import type { LayoutTokens, PageId } from '../data/types';
export function StimulusPage({ pageId, studyMode = false, tokens, versionLabel = 'A', measurement = false }: { pageId: PageId; studyMode?: boolean; tokens?: LayoutTokens; versionLabel?: string; measurement?: boolean }) {
  const page = pages[pageId];
  const layout = tokens ?? baseLayout(pageId);
  const [selected, setSelected] = useState(false);
  if (pageId !== 'event' && pageId !== 'course') return <ServiceCase id={pageId} layout={layout} studyMode={studyMode} version={versionLabel} measurement={measurement}/>;
  const variables = { '--page-title': `${layout.titleSize}px`, '--page-gap': `${layout.gap}px`, '--hero-height': `${layout.heroHeight}px`, ...(layout.heroArtScale !== 1 ? { '--hero-art-scale': layout.heroArtScale } : {}) } as CSSProperties;
  const raised = layout.factsPlacement === 'raised';
  const facts = <Facts pageId={pageId} layout={layout}/>;
  return <article className={`stimulus ${pageId}${layout.heroArtScale !== 1 ? ' hero-art-scaled' : ''}`} style={variables} data-stimulus data-version={versionLabel}>
    <div className="fixture-label">虚构课程演示 · 页面 {versionLabel} {studyMode ? '' : ' / 无摄像头预览'}</div>
    <div className="campus-nav"><span className="campus-mark">▥ {pageId === 'event' ? '校园共创计划' : '开放学习 · 课程目录'}</span><span>2026 秋季学期</span></div>
    <div className="page-composition">
      <section className="page-primary">
        <div className="page-hero" data-attention-id="hero">
          <div className="eyebrow">{page.eyebrow}</div>
          <h1 data-attention-id="title">{page.title}</h1><p>{page.description}</p>
          {pageId === 'event' && raised && facts}
          {pageId === 'event' ? <div className="poster-art" aria-hidden="true"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit orbit-three"/><span>看见<br/>可能性</span><div className="crosshair"/></div> : <div className="course-monogram" aria-hidden="true"><span>人</span><span>×</span><span>交互</span></div>}
        </div>
        {pageId === 'event' && !raised && facts}
        <section className="body-section"><div className="eyebrow">{pageId === 'event' ? 'ABOUT THE WORKSHOP' : 'WHAT YOU WILL LEARN'}</div><h2>{pageId === 'event' ? '把好奇心带进工作坊' : '从理解人，到设计体验'}</h2><p>{pageId === 'event' ? '一次轻松的跨学科共创。不需要设计基础，带上你对校园生活的一个观察，我们会一起学习访谈、整理问题，并用纸笔制作第一个原型。' : '这门课程围绕真实使用情境展开。你将学习用户研究、信息架构、可用性评估与交互原型，并以小组形式完成一项校园体验改进项目。'}</p></section>
        <section className="body-section"><h2>{pageId === 'event' ? '下午的安排' : '学习路径'}</h2><ol className="agenda">{(pageId === 'event' ? [['14:00', '观察与发现', '从校园日常中收集问题'], ['15:00', '想法与原型', '把讨论变成可以触摸的方案'], ['16:30', '交流与分享', '相互体验，收集下一步的灵感']] : [['模块一', '观察与研究', '访谈、情境观察与研究伦理'], ['模块二', '结构与表达', '信息架构与交互原型'], ['模块三', '评估与迭代', '可用性测试与设计反思']]).map(([time, title, detail]) => <li key={time}><span>{time}</span><div><h3>{title}</h3><p>{detail}</p></div></li>)}</ol></section>
      </section>
      <aside className="page-aside">
        {pageId === 'course' ? <>{raised && facts}<div className="semester">FALL<br/><strong>2026</strong><span>本科课程 / HCI 2100</span></div>{!raised && facts}</> : <><div className="eyebrow">JOIN THE STUDIO</div><h2>为校园，<br/>做一点新尝试。</h2><p>开放给所有专业的同学。以三到四人小组协作，材料由现场提供。</p><div className="aside-note">参与方式<br/><strong>免费参与 · 需提前报名</strong></div></>}
        <button className="button w-full" data-attention-id="cta" aria-pressed={selected} onClick={() => setSelected(!selected)}>{selected ? '已加入演示清单 ✓' : pageId === 'event' ? '加入活动演示清单 ↗' : '加入选课演示清单 ↗'}</button>
        <p className="small muted">仅为页面交互演示，不提交真实报名或选课。</p>
      </aside>
    </div>
    <footer className="page-footer">{pageId === 'event' ? '校园共创计划 · 用设计连接日常' : '开放学习 · 在实践中理解交互'}<span>GazeCraft 示例页面</span></footer>
  </article>;
}
function Facts({ pageId, layout }: { pageId: PageId; layout: LayoutTokens }) {
  return <dl className={`facts facts-${layout.informationLayout}${layout.factEmphasis ? ` facts-emphasis-${layout.factEmphasis}` : ''}`}>{pages[pageId].facts.map(fact => <div key={fact.id} data-attention-id={fact.id}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>;
}
