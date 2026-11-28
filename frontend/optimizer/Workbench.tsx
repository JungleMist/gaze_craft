import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { analysisConfig } from '../../configs/analysis';
import { pages } from '../../configs/pages';
import { layoutKeys } from '../data/layout';
import { downloadBlob } from '../data/export';
import { heatColor } from '../data/heatmap';
import { isCase } from '../experiment/protocol';
import { frozenFilename, parseBundle } from './bundle';
import { review } from './controller';
import { renderPath } from './renderPath';
import type { CandidateBundle, EvaluatedCandidate, Finding, SaliencyGrid } from './types';

const findingLabels: Record<Finding['kind'], string> = {
  'target-slow-discovery': '目标发现偏慢',
  'target-missed-early': '目标首 3 秒关注不足',
  'distractor-early-capture': '非目标区域早期吸引注意',
  'task-error': '任务正确率偏低',
  'feedback-location-hard': '多名参与者反馈难以找到',
};
const constraintLabels: Record<string, string> = {
  'aoi-present': '语义区域完整', 'aoi-no-partial-overlap': '区域无部分重叠', 'no-horizontal-overflow': '无横向溢出', 'no-text-clipping': '文字未裁切',
  'heading-order-preserved': '标题顺序不变', 'focus-order-preserved': '焦点顺序不变', 'text-contrast-aa': '文字对比度 AA', 'cta-min-size': '主要操作 ≥44px',
  'target-area-budget': '目标面积预算', 'no-fixed-elements': '无固定定位元素', 'contrast-check-complete': '对比度可自动判定', 'targets-above-fold': '目标位于首屏',
};
const fmt = (v: number | null | undefined, digits = 4) => v === null || v === undefined ? '—' : v.toFixed(digits);
const signed = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(4)}`;

export function Workbench() {
  const state = useSyncExternalStore(review.subscribe, review.getSnapshot);
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState(false);
  const generation = useRef(0);
  useEffect(() => () => { ++generation.current; }, []);
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    const request = ++generation.current;
    setReading(true); setMessage('正在本地读取候选文件…');
    try {
      if (file.size > 100 * 1024 * 1024) throw new Error('文件超过 100 MiB。');
      const text = await file.text();
      if (request !== generation.current) return;
      review.load(parseBundle(text), text); setMessage('候选文件已载入，仅在本页内存中审核。');
    } catch (error) { if (request === generation.current) setMessage(`${error instanceof Error ? error.message : '导入失败。'} 已载入的内容保持不变。`); }
    finally { if (request === generation.current) setReading(false); }
  };
  const { bundle } = state;
  return <main id="main-content" className="shell optimizer"><div className="eyebrow">OPTIMIZER / HUMAN REVIEW</div><h1>候选布局审核</h1>
    <section className="panel" aria-labelledby="bundle-heading"><h2 id="bundle-heading">载入候选文件</h2>
      <p>由 <code>npm run optimize</code> 离线生成。候选只修改受限设计 token，不改写文案或 HTML；评分来自模型预测，不是新的眼动结果。最终是否采纳由研究者决定并记录理由。</p>
      <label className="field-label" htmlFor="bundle-file">候选 JSON</label><input id="bundle-file" type="file" accept=".json,application/json" onChange={event => void importFile(event)} disabled={reading}/>
      <p role="status" className="small">{message}</p>
    </section>
    {bundle && <Review key={bundle.created_at + bundle.page_id} bundle={bundle}/>}
  </main>;
}

function Review({ bundle }: { bundle: CandidateBundle }) {
  const state = useSyncExternalStore(review.subscribe, review.getSnapshot);
  const selected = bundle.candidates.find(c => c.id === state.selected) ?? null;
  const top = bundle.top.map(id => bundle.candidates.find(c => c.id === id)!);
  const baseline = bundle.saliency.variant === 'heuristic';
  return <>
    {bundle.test_only && <p className="notice danger" role="alert">TEST ONLY · 输入包含测试替身数据，只能用于软件检查，不能据此冻结研究版本。</p>}
    <section className="panel" aria-labelledby="summary-heading"><h2 id="summary-heading">{pages[bundle.page_id].name} · 基于版本 {bundle.base_version}</h2>
      <dl className="analysis-quality-grid">
        <div><dt>使用 / 排除尝试</dt><dd>{bundle.inputs.used.length} / {bundle.inputs.excluded.length}</dd></div>
        <div><dt>候选 / 可行</dt><dd>{bundle.candidates.length} / {bundle.candidates.filter(c => c.feasible).length}</dd></div>
        <div><dt>预测来源</dt><dd>{baseline ? '启发式基线' : `${bundle.saliency.name} ${bundle.saliency.variant}`}</dd></div>
      </dl>
      <p><span className="prediction-label">{bundle.labels.predicted}</span> {baseline ? '当前为无模型启发式（对比度 + 中心偏置），仅用于流程检查。' : `模型 SHA-256 ${bundle.saliency.sha256?.slice(0, 12)}…；${bundle.saliency.license}。`} 长页面按 4:3 分块预测后羽化合并，并乘以纵深先验。</p>
      {isCase(bundle.page_id) && <p className="small muted">候选图和评分对应业务信息页。真人任务从案例首页开始，导航时间计入任务耗时。</p>}
      {bundle.inputs.excluded.length > 0 && <details><summary>被排除的尝试（{bundle.inputs.excluded.length}）</summary><ul>{bundle.inputs.excluded.map(e => <li key={`${e.session_id}-${e.attempt_id}`}><code>{e.session_id} / {e.task_id}</code>：{e.reasons.join('、')}</li>)}</ul></details>}
    </section>
    {bundle.ready_to_freeze === false && <p role="alert">请补齐三名成员的两项任务记录后重新运行优化器，当前候选可预览。</p>}
    {bundle.history && <section className="panel"><h2>A0 与 B0 问题对照</h2><ul>{bundle.history.map((row,i) => <li key={i}>{row.status} · {row.finding.task_id} · {findingLabels[row.finding.kind]}
      {row.previous && <span> · A0 {row.previous.evidence[0].metric} {fmt(row.previous.evidence[0].value, 3)} → B0 {fmt(row.finding.evidence[0].value, 3)}</span>}</li>)}</ul></section>}
    <a className="text-link" href={renderPath(bundle.page_id, bundle.base_tokens, bundle.base_version)} target="_blank" rel="noreferrer">查看冻结父版布局 ↗</a>
    <div className="optimizer-grid">
      <section className="panel" aria-labelledby="findings-heading"><h2 id="findings-heading">诊断证据（{bundle.findings.length}）</h2>
        {bundle.findings.length ? <ol className="finding-list">{bundle.findings.map((f, i) => <li key={i}><strong>{i + 1}. {findingLabels[f.kind]}</strong><div className="small">任务 <code>{f.task_id}</code> · 目标 <code>{f.target_aoi}</code>{f.competitor_aoi && <> · 竞争 <code>{f.competitor_aoi}</code></>}</div>
          {f.evidence.map(e => <p key={e.metric} className="small"><code>{e.metric}</code> = {fmt(e.value, 3)} {e.comparison} {e.threshold}（n={e.n_attempts}，{e.session_ids.length} 个会话）{e.note && ` · ${e.note}`}</p>)}</li>)}</ol>
          : <p>开发数据没有达到任何诊断阈值，因此不生成候选。可以保留当前版本，或补充开发反馈后重跑。</p>}
      </section>
      <section className="panel" aria-labelledby="candidates-heading"><h2 id="candidates-heading">Top-{top.length} 候选</h2>
        {top.length ? <div className="candidate-cards">{top.map((c, i) => <CandidateCard key={c.id} rank={i + 1} candidate={c} base={bundle.base} active={c.id === state.selected} status={state.statuses[c.id] ?? 'pending'}/>)}</div> : <p>没有同时通过全部硬约束并完成评分的候选。</p>}
        <details><summary>全部候选（{bundle.candidates.length}），含未通过约束的记录</summary><div className="table-wrap" tabIndex={0} role="region" aria-label="全部候选，可横向滚动"><table><thead><tr><th scope="col">候选</th><th scope="col">操作</th><th scope="col">可行</th><th scope="col">J</th><th scope="col">未通过的硬约束</th><th scope="col"><span className="sr-only">查看</span></th></tr></thead>
          <tbody>{bundle.candidates.map(c => <tr key={c.id}><td><code>{c.id}</code></td><td>{c.operations.join(' + ')}</td><td className={c.feasible ? 'status-pass' : 'status-fail'}>{c.feasible ? '是' : '否'}</td><td>{fmt(c.score?.objective)}</td>
            <td>{c.error ?? (c.constraints.filter(r => r.hard && !r.passed).map(r => `${constraintLabels[r.id] ?? r.id}@${r.viewport[0]}`).join('、') || '—')}</td>
            <td><button type="button" className="text-link" onClick={() => review.select(c.id)} aria-label={`查看 ${c.id}`}>查看</button></td></tr>)}</tbody></table></div></details>
      </section>
    </div>
    {selected && <CandidateDetail key={selected.id} bundle={bundle} candidate={selected}/>}
    <Decisions bundle={bundle}/>
  </>;
}

function CandidateCard({ rank, candidate, base, active, status }: { rank: number; candidate: EvaluatedCandidate; base: EvaluatedCandidate; active: boolean; status: string }) {
  const delta = candidate.score && base.score ? candidate.score.objective - base.score.objective : null;
  return <button type="button" className="candidate-card" aria-pressed={active} onClick={() => review.select(candidate.id)}>
    <strong>#{rank} · {candidate.operations.join(' + ')}</strong><span><code>{candidate.id}</code></span>
    <span>J {fmt(candidate.score?.objective)}{delta !== null && `（相对父版 ${signed(delta)}）`}</span>
    <span>状态：{status === 'accepted' ? '已采纳' : status === 'rejected' ? '已拒绝' : '待审核'}</span>
  </button>;
}

function CandidateDetail({ bundle, candidate }: { bundle: CandidateBundle; candidate: EvaluatedCandidate }) {
  const base = bundle.base;
  const changed = layoutKeys.filter(key => candidate.tokens[key] !== bundle.base_tokens[key]);
  return <section className="panel" aria-labelledby="detail-heading"><h2 id="detail-heading">候选 <code>{candidate.id}</code></h2>
    <ul>{candidate.rationale.map(r => <li key={r}>{r}</li>)}</ul>
    <div className="table-wrap" tabIndex={0} role="region" aria-label="token 变化"><table><caption className="sr-only">相对基线的设计 token 变化</caption><thead><tr><th scope="col">token</th><th scope="col">版本 {bundle.base_version}</th><th scope="col">候选</th></tr></thead>
      <tbody>{changed.map(key => <tr key={key}><td><code>{key}</code></td><td>{String(bundle.base_tokens[key])}</td><td>{String(candidate.tokens[key])}</td></tr>)}</tbody></table></div>
    <h3>预测评分对比</h3>
    {candidate.score && base.score ? <div className="table-wrap" tabIndex={0} role="region" aria-label="评分对比，可横向滚动"><table data-testid="score-table"><caption className="sr-only">模型预测注意力份额与目标函数</caption><thead><tr><th scope="col">指标</th><th scope="col">版本 {bundle.base_version}</th><th scope="col">候选</th><th scope="col">差值</th></tr></thead><tbody>
      {candidate.score.tasks.map((t, i) => <Row key={t.task_id} label={`A · ${t.target_aoi}（整页 3s）`} a={base.score!.tasks[i].attention} b={t.attention}/>)}
      {candidate.score.tasks.map((t, i) => <Row key={`n-${t.task_id}`} label={`面积校正 · ${t.target_aoi}`} a={base.score!.tasks[i].area_normalized} b={t.area_normalized}/>)}
      {candidate.score.first_glance?.map((t, i) => <Row key={`g-${t.task_id}`} label={`首屏 · ${t.target_aoi}（不计入 J）`} a={base.score!.first_glance?.[i].attention ?? null} b={t.attention}/>)}
      <Row label="D · 干扰区域" a={base.score.distraction} b={candidate.score.distraction}/>
      <Row label="R · 编辑代价" a={base.score.edit_cost} b={candidate.score.edit_cost}/>
      <Row label="J · 目标函数" a={base.score.objective} b={candidate.score.objective}/>
    </tbody></table></div> : <p className="notice danger">{candidate.error ?? '未通过硬约束，未进行模型评分。'}</p>}
    <h3>约束检查</h3>
    <div className="table-wrap" tabIndex={0} role="region" aria-label="约束检查，可横向滚动"><table><thead><tr><th scope="col">约束</th><th scope="col">视口</th><th scope="col">类型</th><th scope="col">结果</th></tr></thead>
      <tbody>{candidate.constraints.map(r => <tr key={`${r.id}-${r.viewport[0]}`}><td>{constraintLabels[r.id] ?? r.id}</td><td>{r.viewport.join('×')}</td><td>{r.hard ? '硬' : '提示'}</td><td className={r.passed ? 'status-pass' : 'status-fail'}>{r.passed ? '通过' : r.detail}</td></tr>)}</tbody></table></div>
    <Preview bundle={bundle} candidate={candidate}/>
  </section>;
}

function Row({ label, a, b }: { label: string; a: number | null; b: number | null }) {
  return <tr><th scope="row">{label}</th><td>{fmt(a)}</td><td>{fmt(b)}</td><td>{a === null || b === null ? '—' : signed(b - a)}</td></tr>;
}

function drawPrediction(canvas: HTMLCanvasElement, grid: SaliencyGrid, tiles: boolean) {
  canvas.width = grid.columns; canvas.height = grid.rows;
  const context = canvas.getContext('2d'); if (!context) return;
  const pixels = context.createImageData(grid.columns, grid.rows);
  grid.values.forEach((value, i) => pixels.data.set(heatColor(value / grid.step_px ** 2, analysisConfig.color_max_density), i * 4));
  context.putImageData(pixels, 0, 0);
  if (!tiles) return;
  context.strokeStyle = '#183333'; context.lineWidth = 1; context.setLineDash([3, 2]);
  for (const tile of grid.tile_plan.tiles) context.strokeRect(0.5, tile.y / grid.step_px + 0.5, grid.columns - 1, tile.content_height / grid.step_px - 1);
}

function Preview({ bundle, candidate }: { bundle: CandidateBundle; candidate: EvaluatedCandidate }) {
  const [overlay, setOverlay] = useState(true);
  const [tiles, setTiles] = useState(false);
  const [scale, setScale] = useState(0.5);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const m = candidate.measurements[0];
  const [width, height] = m ? m.document : [1366, 768];
  useEffect(() => {
    if (!stage.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / width));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [width]);
  useEffect(() => { if (canvas.current && candidate.predicted && overlay) drawPrediction(canvas.current, candidate.predicted, tiles); }, [candidate.predicted, overlay, tiles]);
  const grid = candidate.predicted;
  return <>
    <h3>页面预览 · {m?.viewport.join('×') ?? '—'}</h3>
    <div className="preview-controls">
      <label><input type="checkbox" checked={overlay} disabled={!grid} onChange={e => setOverlay(e.target.checked)}/>叠加模型预测</label>
      <label><input type="checkbox" checked={tiles} disabled={!grid || !overlay} onChange={e => setTiles(e.target.checked)}/>显示 4:3 分块边界</label>
      {grid ? <span className="prediction-label">{bundle.labels.predicted}</span> : <span className="small muted">该候选未保存预测网格（仅 Top-{bundle.config.top_k} 保存）。</span>}
    </div>
    <div className="preview-stage" ref={stage} style={{ height: height * scale }}>
      <iframe title={`候选 ${candidate.id} 页面预览`} tabIndex={-1} src={renderPath(bundle.page_id, candidate.tokens)} style={{ width, height, transform: `scale(${scale})` }}/>
      {grid && overlay && <canvas ref={canvas} aria-hidden="true" style={{ width: grid.columns * grid.step_px, height: grid.rows * grid.step_px, transform: `scale(${scale})`, imageRendering: 'pixelated' }}/>}
    </div>
    <p className="small muted">固定密度色阶 0 → {analysisConfig.color_max_density} / CSS px²，与真实凝视热图相同；颜色只表示模型预测的相对分布。{grid && `分块 ${grid.tile_plan.tiles.length} 块，块高 ${grid.tile_plan.tile_height}px，重叠 ${Math.round(grid.tile_plan.overlap * 100)}%，纵深先验 ${grid.depth_prior.kind === 'exponential' ? `τ=${grid.depth_prior.tau_viewports} 视口` : '无'}。`}</p>
  </>;
}

function Decisions({ bundle }: { bundle: CandidateBundle }) {
  const state = useSyncExternalStore(review.subscribe, review.getSnapshot);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const act = (action: () => void, done: string) => { try { action(); setReason(''); setMessage(done); } catch (error) { setMessage(error instanceof Error ? error.message : '操作失败'); } };
  const selected = state.selected;
  const freeze = async () => {
    try {
      const frozen = await review.freeze();
      downloadBlob(new Blob([JSON.stringify(frozen, null, 2)], { type: 'application/json;charset=utf-8' }), frozenFilename(frozen));
      setMessage(`已冻结为版本 ${frozen.version}，token 与决定日志已下载。`);
    } catch (error) { setMessage(error instanceof Error ? error.message : '冻结失败'); }
  };
  return <section className="panel decision-form" aria-labelledby="decision-heading"><h2 id="decision-heading">审核决定</h2>
    <p>每次采纳、拒绝和撤销都追加到日志并保留时间与理由；撤销不会删除历史记录。一次只能采纳一个候选。</p>
    <label className="field-label" htmlFor="decision-reason">理由（采纳与拒绝必填）</label>
    <textarea id="decision-reason" value={reason} maxLength={2000} onChange={e => setReason(e.target.value)}/>
    <div className="actions">
      <button type="button" className="button" disabled={!selected} onClick={() => act(() => review.accept(selected!, reason), `已采纳 ${selected}`)}>采纳当前候选</button>
      <button type="button" className="button secondary" disabled={!selected} onClick={() => act(() => review.reject(selected!, reason), `已拒绝 ${selected}`)}>拒绝当前候选</button>
      <button type="button" className="button secondary" onClick={() => act(() => review.accept('base', reason), '已记录沿用父版布局')}>维持原版</button>
      <button type="button" className="button secondary" disabled={!state.decisions.length} onClick={() => act(() => review.undo(reason), '已撤销上一项决定')}>撤销上一步</button>
      <button type="button" className="button secondary" disabled={!state.accepted} onClick={() => void freeze()}>冻结为版本 {bundle.base_version === 'A' ? 'B' : 'C'} 并下载</button>
    </div>
    <p role="status" className="small">{message}</p>
    {state.decisions.length > 0 && <div className="table-wrap" tabIndex={0} role="region" aria-label="决定日志"><table data-testid="decision-log"><thead><tr><th scope="col">时间</th><th scope="col">动作</th><th scope="col">候选</th><th scope="col">理由</th></tr></thead>
      <tbody>{state.decisions.map((d, i) => <tr key={i}><td>{d.at}</td><td>{{ accept: '采纳', reject: '拒绝', undo: '撤销' }[d.action]}</td><td><code>{d.candidate_id}</code></td><td>{d.reason || '—'}</td></tr>)}</tbody></table></div>}
  </section>;
}
