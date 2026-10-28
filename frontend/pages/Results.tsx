import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { pages } from '../../configs/pages';
import { study } from '../study/controller';
import { downloadSession } from '../data/export';
import { validRatio } from '../data/metrics';
import { parseSessionJson } from '../data/import';
import type { SessionRecord } from '../data/types';
import { GazeAnalysis } from '../components/GazeAnalysis';
export function Results() {
  useSyncExternalStore(study.subscribe, study.getSnapshot);
  const [imported, setImported] = useState<SessionRecord | null>(null);
  const [importRevision, setImportRevision] = useState(0);
  const [source, setSource] = useState<'current' | 'imported'>('current');
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState(false);
  const generation = useRef(0);
  useEffect(() => () => { ++generation.current; }, []);
  const session = source === 'imported' ? imported : study.session;
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    const request = ++generation.current;
    setReading(true); setMessage('正在本地读取会话…');
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error('文件超过 50 MiB，请使用较小的完整会话 JSON。');
      const contents = await file.text();
      if (request !== generation.current) return;
      const parsed = parseSessionJson(contents);
      setImported(parsed); setImportRevision(request); setSource('imported'); setMessage('会话已导入，仅在本页内存中分析。');
    } catch (error) { if (request === generation.current) setMessage(`${error instanceof Error ? error.message : '导入失败。'} 已有记录保持可用。`); }
    finally { if (request === generation.current) setReading(false); }
  };
  return <main id="main-content" className="shell results"><div className="eyebrow">SESSION / LOCAL ONLY</div><h1>{session ? '本次采集记录' : '还没有采集记录'}</h1>
    <section className="panel" aria-labelledby="source-heading"><h2 id="source-heading">选择分析数据</h2><div className="source-controls"><label>数据来源<select aria-label="数据来源" value={source} onChange={event => setSource(event.target.value as 'current' | 'imported')}><option value="current">当前采集会话{!study.session ? '（暂无）' : ''}</option><option value="imported" disabled={!imported}>导入的历史会话{!imported ? '（暂无）' : ''}</option></select></label><label>导入完整会话 JSON<input type="file" accept=".json,application/json" onChange={event => void importFile(event)} disabled={reading}/></label></div><p>数据仅在本地处理，不启动摄像头。支持完整 JSON（≤50 MiB），不支持样本 CSV、任务 JSONL 或分析报告 JSON；导入不会替换当前采集会话。</p><p role="status">{message}</p>{imported && <button type="button" className="text-link" onClick={() => { ++generation.current; setImported(null); setSource('current'); setReading(false); setMessage('已移除导入会话，当前采集记录保留。'); }}>移除导入会话</button>}</section>
    {session ? <SessionResults key={`${source}-${session.session_id}-${source === 'imported' ? importRevision : 0}`} session={session} isCurrent={source === 'current'}/> : <><p>完成一次采集或导入历史会话后，可在这里查看质量、凝视分布与 AOI 指标，并下载匿名数据。</p><Link className="button" to="/">选择研究场景</Link></>}
  </main>;
}
function SessionResults({ session, isCurrent }: { session: SessionRecord; isCurrent: boolean }) {
  const [downloaded, setDownloaded] = useState('');
  const validation = session.validations.at(-1);
  const taskGaze = session.samples.filter(s => s.phase === 'task');
  return <><p className="lead">{isCurrent ? '' : '历史导入 · '}{pages[session.page_id].name} · 页面 {session.version} · {session.status === 'completed' ? '已完成' : session.status === 'exited' ? '已退出（保留中止记录）' : '进行中'}</p>
    {session.source === 'test-double' && <p className="notice danger" role="alert">TEST ONLY · 自动化测试替身数据，不可用于真实实验分析。所有导出均包含来源标记。</p>}
    <div className="result-stats"><div><span>独立验证平均误差</span><strong>{validation?.error_px === null || !validation ? '—' : `${validation.error_px.toFixed(1)} px`}</strong></div><div><span>任务有效回调比例</span><strong>{taskGaze.length ? `${(validRatio(taskGaze) * 100).toFixed(1)}%` : '—'}</strong></div><div><span>任务尝试记录</span><strong>{session.tasks.length} <small>条</small></strong></div></div>
    <p className="small muted">有效比例以预测回调为分母，不是摄像头帧覆盖率；浏览器完全无回调的时段不会计入该比例。眼动误差须结合真实设备验证。</p>
    <GazeAnalysis session={session}/>
    <section className="panel"><h2>任务结果</h2>{session.tasks.length ? <div className="table-wrap"><table><thead><tr><th>任务</th><th>用时（排除暂停）</th><th>结果</th><th>结束原因</th></tr></thead><tbody>{session.tasks.map(task => <tr key={task.attempt_id}><td>{task.task_id}</td><td>{(task.completion_time_ms / 1000).toFixed(2)} s</td><td>{!task.completed ? '未完成' : task.correct ? '正确' : '错误'}</td><td>{{ submitted: '提交答案', abandoned: '主动放弃', 'viewport-changed': '窗口改变', exited: '主动退出', navigation: '离开页面' }[task.end_reason]}</td></tr>)}</tbody></table></div> : <p>没有任务记录。初始化或校准阶段退出也会保留会话信息。</p>}</section>
    <section className="panel"><h2>下载匿名数据</h2><p>完整 JSON 保留原始样本、AOI、行为、验证和问卷；JSONL 每行一次任务尝试并附分析摘要；CSV 保持所有阶段的原始眼动样本。</p><div className="actions">{(['json', 'jsonl', 'csv'] as const).map(format => <button className="button secondary" key={format} onClick={() => { downloadSession(session, format); setDownloaded(`${format.toUpperCase()} 下载已发起`); }}>下载 {format.toUpperCase()}</button>)}</div><p role="status" className="small">{downloaded || '文件只下载到你的设备。清空前请确认文件已保存。'}</p><details><summary>会话元信息</summary><dl className="metadata"><dt>匿名参与者</dt><dd>{session.participant_id}</dd><dt>会话 ID</dt><dd>{session.session_id}</dd><dt>数据来源</dt><dd>{session.source}</dd><dt>视口 / DPR</dt><dd>{session.viewport.join(' × ')} / {session.dpr}</dd><dt>校准次数</dt><dd>{session.calibration_attempts}</dd></dl></details></section>
    <div className="actions"><Link className="button" to="/">返回首页</Link>{isCurrent && <button className="button danger-button" onClick={() => { if (window.confirm('清空后无法恢复。请确认已下载所需数据，是否清空？')) { study.clear(); setDownloaded(''); } }}>清空当前会话</button>}</div>
  </>;
}
