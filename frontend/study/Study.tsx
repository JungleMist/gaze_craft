import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { calibrationPositions, validationPositions, captureConfig } from '../../configs/capture';
import type { GazeEngineId } from '../../configs/gaze';
import { isPageId, pages } from '../../configs/pages';
import { downloadSession } from '../data/export';
import { captureAois } from '../data/aoi';
import { selectedAssignment } from '../experiment/Host';
import { isCase } from '../experiment/protocol';
import type { PageId, FeedbackRecord, CasePage } from '../data/types';
import { Brand } from '../components/Brand';
import { StimulusPage } from '../pages/StimulusPage';
import { study } from './controller';
export function StudyRoute() {
  const { pageId } = useParams();
  if (isCase(pageId) && selectedAssignment()?.page_id !== pageId) return <main className="shell empty-state"><h1>请先选择实验轮次</h1><Link to="/experiment">打开实验主持台</Link></main>;
  return isPageId(pageId) ? <Study key={pageId} pageId={pageId}/> : <main className="shell empty-state"><h1>未找到研究页面</h1><Link to="/">返回首页</Link></main>;
}
function Study({ pageId }: { pageId: PageId }) {
  const state = useSyncExternalStore(study.subscribe, study.getSnapshot);
  const navigate = useNavigate();
  const stageRoot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { study.configure(pageId, isCase(pageId) ? selectedAssignment() : null); return () => study.exit('navigation'); }, [pageId]);
  useEffect(() => {
    if (state.stage === 'finished') navigate('/results');
    if (!['calibration', 'validation', 'task'].includes(state.stage)) stageRoot.current?.querySelector<HTMLElement>('h1')?.focus();
  }, [state.stage, navigate]);
  useEffect(() => {
    const visibility = () => document.hidden ? study.hidden() : study.visible();
    const resize = () => study.resized();
    document.addEventListener('visibilitychange', visibility); window.addEventListener('resize', resize);
    return () => { document.removeEventListener('visibilitychange', visibility); window.removeEventListener('resize', resize); };
  }, []);
  const exit = () => { if (window.confirm('退出后停止摄像头。已采集记录可在结果页下载，是否退出？')) { study.exit(); navigate('/results'); } };
  const liveTask = state.stage === 'task' || (state.stage === 'paused' && !!study.currentAttemptId);
  return <div className="study-shell" id="main-content" tabIndex={-1} ref={stageRoot}>
    {!['calibration', 'validation'].includes(state.stage) && <header className="study-header"><Brand/><span>{pages[pageId].name}</span><button className="button secondary compact" onClick={exit}>退出采集</button></header>}
    {study.session?.source === 'test-double' && <div className="test-banner">TEST ONLY · 测试替身 · 非真实眼动数据</div>}
    {state.stage === 'consent' && <Consent pageId={pageId}/>}
    {state.stage === 'loading' && <main className="study-card"><div className="eyebrow">CAMERA / INITIALIZING</div><h1 tabIndex={-1}>正在初始化摄像头</h1><p role="status">请在浏览器提示中允许摄像头访问。首次加载眼动模型可能需要一些时间。</p><p className="muted">如长时间没有响应，可退出后检查网络和网站权限，再重新开始。</p><button className="button secondary" onClick={exit}>取消并退出</button></main>}
    {state.stage === 'error' && <main className="study-card"><h1 tabIndex={-1}>暂时无法开始采集</h1><p role="alert" className="notice danger">{state.error}</p><div className="actions"><button className="button" onClick={() => void study.consent()}>重试初始化</button><Link className="button secondary" to={`/pages/${pageId}`}>无摄像头预览</Link><Link className="text-link" to="/results">下载已有记录</Link></div></main>}
    {state.stage === 'calibration' && <Calibration point={state.calibrationPoint} clicks={state.calibrationClicks} lost={state.trackingLost} busy={state.calibrationBusy} fitting={state.calibrationFitting} error={state.error} exit={exit}/>}
    {state.stage === 'validation-ready' && <main className="study-card"><div className="eyebrow">INDEPENDENT VALIDATION</div><h1 tabIndex={-1}>接下来，验证定位误差</h1><p>保持头部与座位不变，依次注视五个圆点。每个圆点停留 2 秒，不需要点击。验证数据不会用于训练。</p><p className="muted">请先阅读说明，再开始；此阶段请勿切换标签页或改变窗口大小。</p><button className="button" onClick={() => study.startValidation()}>开始五点验证</button></main>}
    {state.stage === 'validation' && <main className="calibration-screen"><div className="calibration-instructions"><h1>注视圆点，不要点击</h1><p role="status">验证点 {state.validationIndex + 1} / 5{state.trackingLost ? ' · 跟踪暂时丢失，请正对摄像头' : ''}</p></div><div className="validation-dot" data-testid="validation-target" aria-label={`验证点 ${state.validationIndex + 1}`} style={{ left: `${validationPositions[state.validationIndex][0] * 100}%`, top: `${validationPositions[state.validationIndex][1] * 100}%` }}/><button className="calibration-exit text-link" onClick={exit}>退出采集</button></main>}
    {state.stage === 'quality' && <Quality/>}
    {state.stage === 'intro' && <main className="study-card"><div className="eyebrow">TASK {state.taskIndex + 1} / 2</div><h1 tabIndex={-1}>任务 {state.taskIndex + 1}：查找信息</h1><p className="task-prompt">{study.currentTask.prompt}</p><p>点击开始后才会显示页面并计时。任务不限时；找到信息后输入答案，也可以主动放弃。</p><button className="button" onClick={() => study.startTask()}>开始任务</button></main>}
    {liveTask && <TaskView paused={state.stage === 'paused'} lost={state.trackingLost} pageId={pageId}/>}
    {state.stage === 'paused' && <main className="study-card pause-card"><h1 tabIndex={-1}>采集已暂停</h1><p>{state.error || (study.currentAttemptId ? '你刚才离开了标签页，暂停时间不会计入任务用时。准备好后点击继续。' : '校准或验证被打断。准备好后重新校准。')}</p><button className="button" onClick={() => study.resume()}>{study.currentAttemptId ? '继续任务' : '重新校准'}</button></main>}
    {state.stage === 'feedback' && <Feedback/>}
  </div>;
}
function Consent({ pageId }: { pageId: PageId }) {
  const state = useSyncExternalStore(study.subscribe, study.getSnapshot);
  const [agreed, setAgreed] = useState(false);
  const [replace, setReplace] = useState(false);
  const previous = !!study.session;
  return <main className="study-card"><div className="eyebrow">BEFORE WE BEGIN / DEVELOPMENT PILOT</div><h1 tabIndex={-1}>让每一次注视，都有知情同意。</h1><p className="lead">你将浏览一个{pages[pageId].name}，完成两项信息查找任务，并回答简短问卷。</p><ul className="consent-list"><li><strong>摄像头仅在本地处理</strong><p>眼动引擎在浏览器推断注视坐标，不录制或上传视频、人脸图片；个人校准特征只在当前会话内存中使用，停止后清除。</p></li><li><strong>只采集必要的匿名数据</strong><p>记录坐标、时间、校准误差、点击与滚动、任务答案和反馈，不收集姓名。</p></li><li><strong>随时可以退出与清空</strong><p>数据仅留在本页内存，退出保留已采集记录供下载；清空或刷新后无法恢复。</p></li><li><strong>本次用于内部界面研究</strong><p>普通摄像头有定位误差，结果用于较大区域的探索分析，不代表专业眼动仪精度。眼动模型由本站提供，首次加载需要下载模型资源。</p></li></ul>
    <label className="field-label">眼动引擎<select aria-label="眼动引擎" value={state.engine} onChange={event => study.selectEngine(event.target.value as GazeEngineId)}><option value="webeyetrack">WebEyeTrack / BlazeGaze</option><option value="webgazer">WebGazer（对照）</option></select></label>
    <p className="notice">桌面 Chrome / Edge · 建议视口 1366 × 768 · 保持照明、座位与窗口尺寸稳定。</p>
    {previous && <label className="check-label"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)}/>我已导出或不再需要上一会话，允许新采集替换当前内存记录。</label>}
    <label className="check-label"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)}/>我已阅读说明，自愿参与并同意使用摄像头采集上述匿名数据。</label>
    <div className="actions"><button className="button" disabled={!agreed || (previous && !replace)} onClick={() => void study.consent()}>同意并启动摄像头</button><Link className="text-link" to={`/pages/${pageId}`}>仅预览，不使用摄像头 →</Link></div>
  </main>;
}
function Calibration({ point, clicks, lost, busy, fitting, error, exit }: { point: number; clicks: number; lost: boolean; busy: boolean; fitting: boolean; error: string; exit: () => void }) {
  const target = useRef<HTMLButtonElement>(null);
  useEffect(() => { target.current?.focus(); }, [point]);
  return <main className="calibration-screen"><div className="calibration-instructions"><h1>{fitting ? '正在适配个人眼动模型' : '看着圆点，点击五次'}</h1><p role="status">{fitting ? '请稍候，完成后将进入独立验证。' : `校准点 ${point + 1} / 9 · 已点击 ${clicks} / 5${lost ? ' · 跟踪丢失，请正对摄像头' : ''}`}</p><p className="small">头部保持稳定。也可注视圆点后用空格键点击；等待新画面后再点击。</p>{error && <p role="alert">{error}</p>}</div><button ref={target} disabled={busy} className="calibration-dot" data-testid="calibration-target" aria-label={`校准点 ${point + 1}，已点击 ${clicks} 次`} style={{ left: `${calibrationPositions[point][0] * 100}%`, top: `${calibrationPositions[point][1] * 100}%` }} onClick={() => void study.calibrationClick()}>{5 - clicks}</button><button className="calibration-exit text-link" onClick={exit}>退出采集</button></main>;
}
function Quality() {
  const session = study.session;
  const result = session?.validations.at(-1);
  if (!session || !result) return null;
  return <main className="study-card"><div className="eyebrow">VALIDATION / QUALITY CHECK</div><h1 tabIndex={-1}>{result.passed ? '验证通过，可以开始任务' : '定位暂未达到试采集门槛'}</h1><dl className="quality-grid"><div><dt>平均误差</dt><dd>{result.error_px === null ? '无有效样本' : `${result.error_px.toFixed(1)} px`}</dd></div><div><dt>有效回调比例</dt><dd>{(result.valid_ratio * 100).toFixed(1)}%</dd></div></dl><p>当前 pilot 门槛：平均误差 ≤{captureConfig.maxErrorPx} CSS px、有效回调 ≥{captureConfig.minValidRatio * 100}%，且每点至少 {captureConfig.minValidationSamplesPerPoint} 个有效样本。</p><p className="muted">有效比例以预测回调为分母。门槛是可配置的开发初值，仍需以真实设备验证。</p>
    {!result.passed && <details>
      <summary>查看五点误差与有效样本数</summary>
      <ol>{result.points.map((point, i) => <li key={i}>
        {['左上', '右上', '中心', '左下', '右下'][i]} · {point.error_px === null ? '无有效样本' : `${point.error_px.toFixed(1)} CSS px`} · 有效 {point.valid_count} / {point.sample_count}
      </li>)}</ol>
      <button className="button secondary" onClick={() => downloadSession(session, 'json')}>下载本轮会话 JSON</button>
    </details>}
    <div className="actions">{result.passed && <button className="button" onClick={() => study.proceed()}>进入任务说明</button>}<button className="button secondary" onClick={() => void study.recalibrate()}>重新校准</button></div></main>;
}
function TaskView({ pageId, paused, lost }: { pageId: PageId; paused: boolean; lost: boolean }) {
  const [answer, setAnswer] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const lastPage = useRef<CasePage | null>(null);
  const attemptId = study.currentAttemptId;
  useLayoutEffect(() => {
    if (paused || !root.current) return;
    const element = root.current;
    let frame = 0;
    const snapshot = () => {
      if (!study.session || study.currentAttemptId !== attemptId) return;
      const entry = captureAois(element, study.currentTask.id, attemptId, study.now());
      study.session.aoi_snapshots.push(entry);
      if (entry.case_page && entry.case_page !== lastPage.current) {
        study.event('case-page', { from: lastPage.current, to: entry.case_page });
        lastPage.current = entry.case_page;
      }
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(snapshot); };
    const scroll = () => { study.event('scroll', { x: window.scrollX, y: window.scrollY }); schedule(); };
    const click = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-attention-id]') : null;
      study.event('click', { x: event.clientX, y: event.clientY, aoi: target?.dataset.attentionId ?? null });
    };
    const size = new ResizeObserver(schedule); size.observe(element);
    const navigation = new MutationObserver(() => { cancelAnimationFrame(frame); snapshot(); });
    navigation.observe(element, { subtree: true, attributeFilter: ['data-case-page'] });
    window.addEventListener('scroll', scroll, { passive: true }); element.addEventListener('click', click);
    snapshot();
    return () => { cancelAnimationFrame(frame); navigation.disconnect(); size.disconnect(); window.removeEventListener('scroll', scroll); element.removeEventListener('click', click); };
  }, [attemptId, paused]);
  return <div className={paused ? 'paused-task' : ''} aria-hidden={paused || undefined} inert={paused}>
    <main><div className="task-bar"><div><span className="eyebrow">TASK {study.getSnapshot().taskIndex + 1} / 2</span><strong>{study.currentTask.prompt}</strong><span role="status" className={lost ? 'tracking-warning' : 'small muted'}>{lost ? '跟踪暂时丢失，请正对摄像头；无效数据会保留标记。' : '正在采集 · 不限时'}</span></div><form className="answer-form" onSubmit={e => { e.preventDefault(); if (answer.trim()) { study.finishTask(answer); setAnswer(''); } }}><label htmlFor="task-answer">你的答案</label><div className="answer-row"><input id="task-answer" name="answer" required value={answer} onChange={e => setAnswer(e.target.value)} autoComplete="off"/><button className="button" type="submit">提交答案</button></div><button className="text-link small" type="button" onClick={() => { study.finishTask(answer, 'abandoned'); setAnswer(''); }}>放弃这项任务</button></form></div><div className="shell task-stimulus" ref={root}><StimulusPage pageId={pageId} studyMode tokens={study.assignment?.tokens} versionLabel={study.session?.version}/></div></main>
  </div>;
}
const feedbackQuestions = [['ease', '信息是否容易找到？', '非常难', '非常容易'], ['clarity', '界面是否清晰？', '非常混乱', '非常清晰'], ['distraction', '视觉干扰程度如何？', '没有干扰', '干扰很强'], ['satisfaction', '整体满意度如何？', '非常不满意', '非常满意']] as const;
function Feedback() {
  const [values, setValues] = useState<Partial<FeedbackRecord>>({ text: '' });
  return <main className="study-card"><div className="eyebrow">REFLECTION / CAMERA STOPPED</div><h1 tabIndex={-1}>最后，谈谈你的体验。</h1><p>摄像头已停止。请按真实感受评分，帮助我们理解任务表现背后的原因。</p><form onSubmit={e => { e.preventDefault(); study.submitFeedback(values as FeedbackRecord); }}>{feedbackQuestions.map(([key, question, low, high]) => <fieldset className="rating" key={key}><legend>{question}</legend><div className="rating-options">{Array.from({ length: 7 }, (_, i) => <label key={i}><input type="radio" name={key} value={i + 1} required checked={values[key] === i + 1} onChange={() => setValues({ ...values, [key]: i + 1 })}/><span>{i + 1}</span></label>)}</div><div className="rating-ends"><span>1 · {low}</span><span>7 · {high}</span></div></fieldset>)}<label className="field-label" htmlFor="feedback-text">哪里让你难以找到信息？（选填）</label><textarea id="feedback-text" rows={4} maxLength={3000} value={values.text} onChange={e => setValues({ ...values, text: e.target.value })} placeholder="请不要填写姓名或其他个人身份信息。"/><button type="submit" className="button">完成并查看数据 →</button></form></main>;
}
