import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { calibrationPositions, captureConfig } from '../../../configs/capture';
import { defaultGazeEngine, type GazeEngineId } from '../../../configs/gaze';
import { getGazeAdapter } from '../adapter';
import { StimulusPage } from '../../pages/StimulusPage';
import { GazeDebugController, type DebugState } from './controller';
export function GazeDebugPage({ engine = defaultGazeEngine }: { engine?: GazeEngineId }) {
  const [controller] = useState(() => new GazeDebugController(() => getGazeAdapter(engine)));
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [consented, setConsented] = useState(false);
  const [scene, setScene] = useState<'targets' | 'event' | 'course'>('targets');
  useEffect(() => {
    const hidden = () => { if (document.hidden) controller.pause(); };
    const resize = () => controller.resized();
    const stop = () => controller.stop();
    document.addEventListener('visibilitychange', hidden); window.addEventListener('resize', resize); window.addEventListener('pagehide', stop);
    return () => { document.removeEventListener('visibilitychange', hidden); window.removeEventListener('resize', resize); window.removeEventListener('pagehide', stop); controller.stop(); };
  }, [controller]);
  const calibrationTarget = useRef<HTMLButtonElement>(null);
  const previousCalibrationPoint = useRef<number | null>(null);
  useEffect(() => {
    if (state.calibrationPoint !== null) calibrationTarget.current?.focus();
    else if (previousCalibrationPoint.current !== null) document.getElementById(state.phase === 'paused' ? 'debug-pause' : 'debug-calibrate')?.focus();
    previousCalibrationPoint.current = state.calibrationPoint;
  }, [state.calibrationPoint, state.phase]);
  const busy = ['running', 'paused', 'resetting', 'resuming'].includes(state.phase);
  return <main id="main-content" className={`shell gaze-debug-page${state.calibrationPoint !== null ? ' calibrating' : ''}`}>
    <div className="eyebrow">{engine === 'webeyetrack' ? 'WEBEYETRACK / BLAZEGAZE' : 'WEBGAZER'} / LIVE DEBUG</div><h1>看见实时视线预测</h1><p className="lead">先启动摄像头并校准，再看向不同位置，检查预测点是否跟随你的视线。</p>
    <p className="notice">独立调试模式 · 不写入实验记录。预测点会改变视觉注意力，正式任务保持关闭。</p>
    {state.source === 'test-double' && <p className="notice danger" role="alert">TEST ONLY · 测试替身 · 非真实眼动预测</p>}
    <section className="panel debug-controls" aria-labelledby="debug-controls-heading"><div className="section-heading"><h2 id="debug-controls-heading">摄像头与预测点</h2><span className="debug-phase" role="status">{{ idle: '未启动', starting: '正在初始化…', resetting: '正在重置校准…', resuming: '正在恢复…', running: '运行中', paused: '已暂停，点击继续后恢复', error: '初始化或恢复失败' }[state.phase]}</span></div>
      {state.error && <p className="notice danger" role="alert">{state.error}</p>}
      <label className="check-label"><input type="checkbox" checked={consented} disabled={busy || state.phase === 'starting'} onChange={event => setConsented(event.target.checked)}/>我同意在浏览器内使用摄像头调试眼动预测；不录制、上传或保存视频与调试坐标。</label>
      <div className="actions">
        <button className="button" disabled={!consented || busy || state.phase === 'starting'} onClick={() => void controller.start()}>{state.phase === 'error' ? '重试启动摄像头' : '启动摄像头'}</button>
        <button id="debug-calibrate" className="button secondary" disabled={state.phase !== 'running' || state.calibrationPoint !== null} onClick={() => void controller.beginCalibration()}>九点校准</button>
        <button id="debug-pause" className="button secondary" disabled={!['running', 'paused'].includes(state.phase) || state.calibrationBusy} onClick={() => state.phase === 'paused' ? void controller.resume() : controller.pause()}>{state.phase === 'paused' ? '继续预测' : '暂停预测'}</button>
        <button className="button secondary" disabled={state.phase === 'idle'} onClick={() => controller.stop()}>停止摄像头</button>
      </div>
      <div className="debug-options"><label className="check-label"><input type="checkbox" checked={state.showPoint} onChange={event => controller.setPoint(event.target.checked)}/>显示预测点</label><label className="check-label"><input type="checkbox" checked={state.showVideo} onChange={event => controller.setVideo(event.target.checked)}/>显示摄像头预览</label><span className="small muted">{state.calibrated ? '已完成九点校准（尚未验证误差）' : '建议先完成九点校准；初始化后可能暂时没有有效预测。'}</span></div>
    </section>
    <section className="debug-telemetry" aria-label="实时预测数据"><div><span>视口坐标 / CSS px</span><strong data-testid="debug-coordinates">{state.sample?.x === null || state.sample?.x === undefined || state.sample.y === null ? '—' : `${state.sample.x.toFixed(0)}, ${state.sample.y.toFixed(0)}`}</strong></div><div><span>最近 1 秒回调频率</span><strong>{state.hz} <small>Hz</small></strong></div><div><span>有效回调 / 全部回调</span><strong>{state.valid} / {state.total}</strong></div><div><span>跟踪状态</span><strong className="debug-tracking" data-testid="debug-tracking">{trackingText(state)}</strong></div></section>
    <p className="small muted">坐标原点在浏览器视口左上角。预测点按最新坐标显示，不跟随鼠标，不做额外平滑；无效、越界或超过 500ms 未更新时隐藏。频率为回调频率，不代表定位精度。</p>
    <section aria-labelledby="debug-scene-heading"><div className="section-heading"><div><div className="eyebrow">LOOK AROUND / CHECK ALIGNMENT</div><h2 id="debug-scene-heading">选择观察场景</h2></div><label className="debug-scene-label">调试场景<select value={scene} onChange={event => setScene(event.target.value as typeof scene)}><option value="targets">定位参考画布</option><option value="event">校园活动页</option><option value="course">课程信息页</option></select></label></div>
      <DebugScene scene={scene}/>
    </section>
    <p className="small muted">切换标签页自动暂停；窗口变化后请继续并重新校准。离开本页或停止摄像头会释放媒体资源。</p>
    <PredictionPoint controller={controller}/>
    {state.calibrationPoint !== null && <div className="calibration-screen debug-calibration" role="dialog" aria-modal="true" aria-labelledby="debug-calibration-title" onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); controller.cancelCalibration(); }
      if (event.key === 'Tab') {
        event.preventDefault();
        const buttons = event.currentTarget.querySelectorAll('button');
        (document.activeElement === buttons[0] ? buttons[1] : buttons[0])?.focus();
      }
    }}><div className="calibration-instructions"><h2 id="debug-calibration-title">{state.calibrationFitting ? '正在适配个人眼动模型' : '看着圆点，点击五次'}</h2><p role="status">{state.calibrationFitting ? '请稍候，个人模型仅保留在本次调试内存中。' : `调试校准 ${state.calibrationPoint + 1} / 9 · 已点击 ${state.calibrationClicks} / ${captureConfig.calibrationClicks}`}</p><p className="small">校准期间隐藏预测点；请保持注视，等待新画面后再点击。</p>{state.error && <p role="alert">{state.error}</p>}</div><button ref={calibrationTarget} disabled={state.calibrationBusy} className="calibration-dot" data-testid="debug-calibration-target" style={{ left: `${calibrationPositions[state.calibrationPoint][0] * 100}%`, top: `${calibrationPositions[state.calibrationPoint][1] * 100}%` }} aria-label={`调试校准点 ${state.calibrationPoint + 1}`} onClick={() => void controller.calibrationClick()}>{captureConfig.calibrationClicks - state.calibrationClicks}</button><button className="calibration-exit text-link" onClick={() => controller.cancelCalibration()}>取消校准</button></div>}
  </main>;
}
function trackingText(state: DebugState) {
  if (state.phase === 'idle') return '等待启动';
  if (state.phase === 'starting') return '等待模型';
  if (state.phase === 'resetting' || state.phase === 'resuming') return '正在准备';
  if (state.phase === 'paused') return '已暂停';
  if (state.phase === 'error') return '已停止';
  if (!state.sample) return '等待预测';
  if (performance.now() - state.sample.received_at > 500) return '预测未更新';
  if (state.sample.valid) return '有效预测';
  return { 'tracking-lost': '未检测到视线', 'non-finite': '预测数值无效', 'out-of-bounds': '预测超出视口' }[state.sample.invalid_reason!];
}
function PredictionPoint({ controller }: { controller: GazeDebugController }) {
  const point = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame: number;
    const render = () => {
      const sample = controller.getVisiblePrediction();
      if (point.current) {
        point.current.hidden = !sample;
        if (sample) point.current.style.transform = `translate3d(${sample.x}px, ${sample.y}px, 0)`;
      }
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [controller]);
  return <div ref={point} hidden className="gaze-prediction-point" data-testid="gaze-prediction-point" aria-hidden="true"><span/></div>;
}

const DebugScene = memo(function DebugScene({ scene }: { scene: 'targets' | 'event' | 'course' }) {
  return <>{scene === 'targets' ? <div className="debug-target-field" aria-label="定位参考画布">{['左上', '上方', '右上', '左侧', '中心', '右侧', '左下', '下方', '右下'].map(label => <div key={label}><span aria-hidden="true">＋</span><span>{label}</span></div>)}</div> : <StimulusPage key={scene} pageId={scene} studyMode/>}</>;
});
