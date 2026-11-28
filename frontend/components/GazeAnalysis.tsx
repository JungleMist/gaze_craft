import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeSession, casePagePath } from '../data/analysis';
import type { AnalysisWindow, AttemptAnalysis, SessionAnalysis } from '../data/analysisTypes';
import { downloadAnalysis, downloadBlob } from '../data/export';
import { generateHeatmap } from '../data/heatmap';
import { drawHeatmap, windowLabels } from '../data/heatmapCanvas';
import { casePageLabels, type SessionRecord } from '../data/types';

const percentage = (value: number | null): string => value === null ? '—' : `${(value * 100).toFixed(1)}%`;
const seconds = (value: number | null): string => value === null ? '—' : `${(value / 1000).toFixed(3)} s`;
const qualityLabels: Record<string, string> = {
  'test-only': '测试替身数据，仅供功能检查',
  'unreconstructable-active-time': '无法可靠重建暂停位置，时间分析不可用',
  'missing-or-failed-validation': '缺少任务前通过的独立验证',
  'low-time-coverage': '有效时间覆盖不足',
  'missing-aoi-snapshot': '部分时间缺少可用 AOI 快照',
  'missing-target-aoi': '目标 AOI 缺失或尺寸为零，无法判断其是否被发现',
};

export function GazeAnalysis({ session }: { session: SessionRecord }) {
  const analysis = useMemo(() => analyzeSession(session), [session]);
  const [attemptIndex, setAttemptIndex] = useState(0);
  const [message, setMessage] = useState('');
  const attempt = analysis.attempts[attemptIndex] ?? analysis.attempts[0];
  return <section className="panel gaze-analysis" aria-labelledby="analysis-heading">
    <div className="analysis-heading"><div><div className="eyebrow">GAZE / TIME-WEIGHTED</div><h2 id="analysis-heading">凝视分布与 AOI 指标</h2></div><span className="small muted">{analysis.config.method_version} · 本地重算</span></div>
    <p>按有效时间加权；首次有效命中不是 fixation TTFF。普通摄像头数据用于较大区域的探索分析。</p>
    {!attempt ? <p className="notice">尚无已结束的任务尝试。校准、独立验证及尚未结束的任务不参与分析。</p> : <>
      <label className="field-label" htmlFor="analysis-attempt">任务尝试（含放弃与中止）</label>
      <select id="analysis-attempt" value={attemptIndex} onChange={event => setAttemptIndex(Number(event.target.value))}>{analysis.attempts.map((item, index) => <option value={index} key={item.task.attempt_id}>{index + 1} · {item.task.task_id} · {item.task.completed ? item.task.correct ? '正确' : '错误' : '未完成'} · {item.task.attempt_id}</option>)}</select>
      <AttemptView key={attempt.task.attempt_id} analysis={analysis} attempt={attempt}/>
    </>}
    <details><summary>分析规则与复现参数</summary><p>相邻有效样本间隔 ≤{analysis.config.max_gap_ms}ms 才计时；失效点、暂停和长断档阻断连续性，不插值、不外推。重叠区域按最小面积独占，面积相同按 ID 排序。份额以全部有效凝视时间为分母，缺快照和未命中时间单列。</p><p>开发质量门槛：任务前独立验证通过、有效时间覆盖 ≥{percentage(analysis.config.min_time_coverage)}、AOI 映射完整。达到门槛不代表真人定位精度已验证。热图统一核大小、总和归一化和固定密度色阶；热图不表达绝对停留时长。</p></details>
    <div className="actions">{(['json', 'csv'] as const).map(format => <button type="button" className="button secondary" key={format} onClick={() => { try { downloadAnalysis(analysis, format); setMessage(`${format === 'json' ? '分析 JSON' : 'AOI CSV'} 下载已发起`); } catch { setMessage('分析导出失败，请减少数据量后重试。'); } }}>下载{format === 'json' ? '分析 JSON' : ' AOI CSV'}</button>)}</div><p role="status">{message}</p>
  </section>;
}

function AttemptView({ analysis, attempt }: { analysis: SessionAnalysis; attempt: AttemptAnalysis }) {
  const q = attempt.quality;
  const path = casePagePath(attempt);
  return <>
    <p className={`notice${q.eligible_for_comparison ? '' : ' danger'}`} data-testid="analysis-quality">{q.eligible_for_comparison ? '达到开发质量门槛；仍需结合设备误差解释。' : `不适合研究比较：${q.reasons.map(reason => qualityLabels[reason] ?? reason).join('；')}。`}</p>
    <dl className="analysis-quality-grid">
      <div><dt>原始有效回调</dt><dd>{percentage(q.raw_valid_ratio)}</dd></div><div><dt>清洗后有效回调</dt><dd>{percentage(q.cleaned_valid_ratio)}</dd></div>
      <div><dt>有效时间覆盖</dt><dd data-testid="time-coverage">{percentage(q.time_coverage)}</dd></div><div><dt>有效 / 活动时间</dt><dd>{seconds(q.observed_ms)} / {seconds(q.active_duration_ms)}</dd></div>
      <div><dt>未覆盖 / 长断档</dt><dd>{seconds(q.unobserved_ms)} / {seconds(q.long_gap_ms)}</dd></div><div><dt>任务前独立验证误差</dt><dd>{q.validation?.error_px === null || !q.validation ? '—' : `${q.validation.error_px.toFixed(1)} px`}</dd></div>
    </dl><p>有效回调以预测回调数为分母；时间覆盖以排除暂停后的活动时间为分母。无回调、失效及没有相邻样本支持的首尾时间均属于未覆盖时间。</p>
    {path.length > 0 && <p>访问路径：{path.map(page => casePageLabels[page]).join(' → ')}</p>}
    <HeatmapView analysis={analysis} attempt={attempt}/>
    <h3>语义 AOI 停留记录</h3><p>未命中区域：{seconds(q.unassigned_ms)}；缺少可用快照：{seconds(q.unmapped_ms)}。首 1/3 秒按活动时间截取，短任务使用实际时长；同时报告窗口覆盖率。</p>
    <div className="table-wrap" tabIndex={0} role="region" aria-label="AOI 指标，可横向滚动"><table data-testid="aoi-metrics"><caption className="sr-only">独占 AOI 凝视指标，时间不等同于 fixation</caption><thead><tr><th scope="col">AOI</th><th scope="col">首次有效命中</th><th scope="col">停留时间</th><th scope="col">有效时间份额</th><th scope="col">首 1 秒份额 / 覆盖</th><th scope="col">首 3 秒份额 / 覆盖</th></tr></thead><tbody>{attempt.aoi_metrics.map(aoi => <tr key={aoi.aoi_id}><th scope="row">{aoi.aoi_id}{aoi.is_target ? '（目标）' : ''}</th><td>{seconds(aoi.first_hit_ms)}</td><td>{seconds(aoi.dwell_ms)}</td><td>{percentage(aoi.share)}</td><td>{percentage(aoi.first_1s.share)} / {percentage(aoi.first_1s.coverage)}<small className="window-duration">窗口 {seconds(aoi.first_1s.duration_ms)}</small></td><td>{percentage(aoi.first_3s.share)} / {percentage(aoi.first_3s.coverage)}<small className="window-duration">窗口 {seconds(aoi.first_3s.duration_ms)}</small></td></tr>)}</tbody></table></div>
    <details><summary>清洗审计摘要</summary><p>原始任务回调 {q.sample_count} 条，清洗后 {q.accepted_count} 条，加权区间 {attempt.intervals.length} 段。分析 JSON 保存原始样本索引、清洗原因、相邻样本和快照索引，便于回查。</p></details>
  </>;
}

function HeatmapView({ analysis, attempt }: { analysis: SessionAnalysis; attempt: AttemptAnalysis }) {
  const [window, setWindow] = useState<AnalysisWindow>('all');
  const [snapshotIndex, setSnapshotIndex] = useState<number | null>(attempt.snapshots[0]?.raw_index ?? null);
  const [message, setMessage] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const casePage = attempt.snapshots.find(s => s.raw_index === snapshotIndex)?.snapshot.case_page;
  const grid = useMemo(() => generateHeatmap(attempt, window, analysis.config, casePage), [attempt, window, analysis.config, casePage]);
  useEffect(() => { if (canvas.current) drawHeatmap(canvas.current, grid, attempt, snapshotIndex, analysis); }, [grid, attempt, snapshotIndex, analysis]);
  const layouts = new Set(attempt.snapshots.map(({ snapshot }) => JSON.stringify(snapshot.elements.map(e => ({ ...e, x: Math.round((e.x + snapshot.scroll_x) * 10) / 10, y: Math.round((e.y + snapshot.scroll_y) * 10) / 10 })))));
  const exportPng = () => {
    try { canvas.current?.toBlob(blob => { if (!blob) { setMessage('PNG 生成失败，请重试。'); return; } downloadBlob(blob, `${analysis.source === 'test-double' ? 'TEST_ONLY_' : ''}${analysis.session_id}_${attempt.task.attempt_id}${grid.case_page ? `_${grid.case_page}` : ''}_${window}_heatmap.png`); setMessage('热图 PNG 下载已发起'); }, 'image/png'); }
    catch { setMessage('PNG 生成失败，请重试。'); }
  };
  return <div className="heatmap-section"><div className="analysis-heading"><h3>{analysis.source === 'test-double' ? '测试凝视分布' : '采集凝视分布'}</h3><button type="button" className="button secondary compact" onClick={exportPng}>下载热图 PNG</button></div>
    <div className="heatmap-controls"><label>时间窗口<select aria-label="时间窗口" value={window} onChange={event => setWindow(event.target.value as AnalysisWindow)}>{Object.entries(windowLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><label>AOI 轮廓快照<select aria-label="AOI 轮廓快照" value={snapshotIndex ?? ''} disabled={!attempt.snapshots.length} onChange={event => setSnapshotIndex(Number(event.target.value))}>{!attempt.snapshots.length && <option value="">没有可用快照</option>}{attempt.snapshots.map(({ raw_index, snapshot }) => <option key={raw_index} value={raw_index}>{snapshot.case_page ? `${casePageLabels[snapshot.case_page]} · ` : ''}{snapshot.t_ms.toFixed(1)} ms（会话时间）</option>)}</select></label></div>
    {grid.case_page ? <p className="notice">热图仅显示所选快照对应的{casePageLabels[grid.case_page]}。时间窗口从任务开始计时，下方指标统计完整任务。</p> : layouts.size > 1 && <p className="notice">记录到布局变化。轮廓仅表示所选快照；热图表示所选时间窗口，指标始终使用各时刻对应的历史快照。</p>}
    <figure className="heatmap-figure"><canvas ref={canvas} role="img" aria-label={`${analysis.source === 'test-double' ? 'TEST ONLY 测试' : '采集'}凝视分布，${windowLabels[window]}，文档 CSS 坐标，等价指标见下方 AOI 表`} data-testid="gaze-heatmap"/><figcaption>AOI 坐标底图，目标以实线和“目标”文字标记。σ={grid.sigma_px}px，网格 {grid.step_px.toFixed(2)}px；总和归一化，固定密度色阶 0–{grid.color_max_density} / CSS px²。有效权重 {seconds(grid.total_weight_ms)}。</figcaption></figure>
    {!grid.total_weight_ms && <p className="notice">此时间窗口没有可加权的有效凝视数据。</p>}<p role="status">{message}</p>
  </div>;
}
