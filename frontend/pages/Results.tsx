import { useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { pages } from '../../configs/pages';
import { study } from '../study/controller';
import { downloadSession } from '../data/export';
import { validRatio } from '../data/metrics';
export function Results() {
  useSyncExternalStore(study.subscribe, study.getSnapshot);
  const [downloaded, setDownloaded] = useState('');
  const session = study.session;
  if (!session) return <main id="main-content" className="shell empty-state"><div className="eyebrow">SESSION / LOCAL ONLY</div><h1>还没有采集记录</h1><p>完成一次采集后，可在这里查看质量摘要并下载匿名数据。</p><Link className="button" to="/">选择研究场景</Link></main>;
  const validation = session.validations.at(-1);
  const taskGaze = session.samples.filter(s => s.phase === 'task');
  return <main id="main-content" className="shell results"><div className="eyebrow">SESSION / LOCAL ONLY</div><h1>本次采集记录</h1><p className="lead">{pages[session.page_id].name} · 页面 {session.version} · {session.status === 'completed' ? '已完成' : session.status === 'exited' ? '已退出（保留中止记录）' : '进行中'}</p>
    {session.source === 'test-double' && <p className="notice danger" role="alert">TEST ONLY · 自动化测试替身数据，不可用于真实实验分析。所有导出均包含来源标记。</p>}
    <div className="result-stats"><div><span>独立验证平均误差</span><strong>{validation?.error_px === null || !validation ? '—' : `${validation.error_px.toFixed(1)} px`}</strong></div><div><span>任务有效回调比例</span><strong>{taskGaze.length ? `${(validRatio(taskGaze) * 100).toFixed(1)}%` : '—'}</strong></div><div><span>任务尝试记录</span><strong>{session.tasks.length} <small>条</small></strong></div></div>
    <p className="small muted">有效比例以预测回调为分母，不是摄像头帧覆盖率；浏览器完全无回调的时段不会计入该比例。眼动误差须结合真实设备验证。</p>
    <section className="panel"><h2>任务结果</h2>{session.tasks.length ? <div className="table-wrap"><table><thead><tr><th>任务</th><th>用时（排除暂停）</th><th>结果</th><th>结束原因</th></tr></thead><tbody>{session.tasks.map(task => <tr key={task.attempt_id}><td>{task.task_id}</td><td>{(task.completion_time_ms / 1000).toFixed(2)} s</td><td>{!task.completed ? '未完成' : task.correct ? '正确' : '错误'}</td><td>{{ submitted: '提交答案', abandoned: '主动放弃', 'viewport-changed': '窗口改变', exited: '主动退出', navigation: '离开页面' }[task.end_reason]}</td></tr>)}</tbody></table></div> : <p>没有任务记录。初始化或校准阶段退出也会保留会话信息。</p>}</section>
    <section className="panel"><h2>下载匿名数据</h2><p>完整 JSON 包含 AOI、行为、验证和问卷；JSONL 每行记录一次任务尝试；CSV 包含所有阶段的眼动样本。</p><div className="actions">{(['json', 'jsonl', 'csv'] as const).map(format => <button className="button secondary" key={format} onClick={() => { downloadSession(session, format); setDownloaded(`${format.toUpperCase()} 下载已发起`); }}>下载 {format.toUpperCase()}</button>)}</div><p role="status" className="small">{downloaded || '文件只下载到你的设备。清空前请确认文件已保存。'}</p><details><summary>会话元信息</summary><dl className="metadata"><dt>匿名参与者</dt><dd>{session.participant_id}</dd><dt>会话 ID</dt><dd>{session.session_id}</dd><dt>数据来源</dt><dd>{session.source}</dd><dt>视口 / DPR</dt><dd>{session.viewport.join(' × ')} / {session.dpr}</dd><dt>校准次数</dt><dd>{session.calibration_attempts}</dd></dl></details></section>
    <div className="actions"><Link className="button" to="/">返回首页</Link><button className="button danger-button" onClick={() => { if (window.confirm('清空后无法恢复。请确认已下载所需数据，是否清空？')) { study.clear(); setDownloaded(''); } }}>清空当前会话</button></div>
  </main>;
}
