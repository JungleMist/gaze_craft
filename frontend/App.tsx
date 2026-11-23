import { useEffect, useRef } from 'react';
import { Link, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { isPageId } from '../configs/pages';
import { Brand } from './components/Brand';
import { Home } from './pages/Home';
import { Results } from './pages/Results';
import { StimulusPage } from './pages/StimulusPage';
import { StudyRoute } from './study/Study';
import { study } from './study/controller';
import { GazeDebugPage } from './gaze/debug/GazeDebugPage';
import { RenderRoute } from './optimizer/RenderRoute';
import { Host } from './experiment/Host';
import { isCase } from './experiment/protocol';
import { Workbench } from './optimizer/Workbench';
export function App() {
  const location = useLocation();
  const previousPath = useRef(location.pathname);
  const inStudy = location.pathname.startsWith('/study/') || location.pathname.startsWith('/render/');
  useEffect(() => {
    window.scrollTo(0, 0);
    if (previousPath.current !== location.pathname && !inStudy) {
      const title = document.querySelector<HTMLElement>('main h1');
      if (title) { title.tabIndex = -1; title.focus(); }
    }
    previousPath.current = location.pathname;
  }, [location.pathname, inStudy]);
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => { if (study.session) { event.preventDefault(); event.returnValue = ''; } };
    const pagehide = () => study.exit('navigation');
    window.addEventListener('beforeunload', unload); window.addEventListener('pagehide', pagehide);
    return () => { window.removeEventListener('beforeunload', unload); window.removeEventListener('pagehide', pagehide); };
  }, []);
  return <><a href="#main-content" className="skip-link">跳到主要内容</a>{!inStudy && <header className="app-header shell"><Brand/><nav aria-label="主导航"><Link to="/">研究场景</Link><Link to="/results">采集记录 ↗</Link><Link to="/debug/webeyetrack">WebEyeTrack 调试</Link><Link to="/debug/webgazer">WebGazer 对照</Link><Link to="/experiment">实验主持台</Link><Link to="/optimizer">候选审核</Link></nav><span className="header-label">AIAA 3800 · 研究原型</span></header>}
    <Routes><Route path="/" element={<Home/>}/><Route path="/pages/:pageId" element={<Preview/>}/><Route path="/study/:pageId" element={<StudyRoute/>}/><Route path="/results" element={<Results/>}/><Route path="/render/:pageId" element={<RenderRoute/>}/><Route path="/experiment" element={<Host/>}/><Route path="/optimizer" element={<Workbench/>}/><Route path="/debug/webeyetrack" element={<GazeDebugPage key="webeyetrack" engine="webeyetrack"/>}/><Route path="/debug/webgazer" element={<GazeDebugPage key="webgazer" engine="webgazer"/>}/><Route path="*" element={<main id="main-content" className="shell empty-state"><h1>这个页面不存在</h1><Link to="/">返回首页</Link></main>}/></Routes>
    {!inStudy && <footer className="app-footer shell"><span>GazeCraft / Human-centered interface research</span><span>本地内部研究</span></footer>}
  </>;
}
function Preview() {
  const { pageId } = useParams();
  if (!isPageId(pageId)) return <main id="main-content" className="shell empty-state"><h1>未找到示例页面</h1><Link to="/">返回首页</Link></main>;
  return <main id="main-content" className="shell preview"><div className="preview-toolbar"><Link className="text-link" to="/">← 返回场景</Link><span>自由浏览 · 不启动摄像头</span><Link className="button compact" to={isCase(pageId) ? '/experiment' : `/study/${pageId}`}>开始采集 →</Link></div><StimulusPage key={pageId} pageId={pageId}/></main>;
}
