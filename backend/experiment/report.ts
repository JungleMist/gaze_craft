import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pages } from '../../configs/pages';
import { caseIds, type SessionRecord } from '../../frontend/data/types';
import { parseSessionJson } from '../../frontend/data/import';
import { analyzeSession, casePagePath } from '../../frontend/data/analysis';
import { addSession, members, readManifest, sameLayout, versions } from '../../frontend/experiment/protocol';
import { baseLayout } from '../../frontend/data/layout';
import { sha256 } from '../../frontend/optimizer/bundle';
import type { CodedFeedback } from '../../frontend/optimizer/types';
import { median } from '../../frontend/optimizer/diagnosis';

const show = (n: number | null | undefined) => n == null ? '—' : String(Math.round(n * 1000) / 1000);
const range = (values: number[]) => values.length ? [Math.min(...values), Math.max(...values)] : null;

export async function report(file?: string, codedFile?: string) {
  if (!file) throw new Error('用法：npm run experiment:report -- <manifest.json> [人工反馈编码.json]');
  const m = await readManifest(await readFile(file,'utf8'));
  const dir = dirname(file);
  const sessions: SessionRecord[] = [];
  for (const r of m.sessions) {
    const text = await readFile(join(dir,r.file),'utf8');
    const digest = await sha256(text);
    if (digest !== r.sha256) throw new Error('原始文件摘要不匹配：' + r.file);
    const s = parseSessionJson(text);
    const verified = await addSession({...m,sessions:[]},s,r.file,digest);
    const actual = verified.sessions[0];
    if (Object.keys(actual).some(k => actual[k as keyof typeof actual] !== r[k as keyof typeof actual])) throw new Error('会话与清单字段不一致：' + r.file);
    sessions.push(s);
  }
  sessions.sort((a,b) => a.created_at.localeCompare(b.created_at) || a.session_id.localeCompare(b.session_id));
  const codes: CodedFeedback[] = codedFile ? JSON.parse(await readFile(codedFile,'utf8')) : [];
  if (!Array.isArray(codes) || codes.some(c => !c || !['location-hard','distracting'].includes(c.code) || !sessions.some(s => s.session_id === c.session_id && (c.task_id === null || pages[s.page_id].tasks.some(t => t.id === c.task_id))))) throw new Error('反馈编码含未知会话、任务或主题');
  const attempts = sessions.flatMap(s => analyzeSession(s).attempts.map(a => {
    const metric = a.aoi_metrics.find(x => x.is_target);
    const eligible = a.quality.reasons.every(r => m.test_only && r === 'test-only');
    return { session:s.session_id, member:s.participant_id, page:s.page_id, round:s.round, version:s.version, task:a.task.task_id, attempt:a.task.attempt_id, order:a.task.order,
      correct:a.task.correct, end:a.task.end_reason, ms:a.task.completion_time_ms, quality:a.quality.reasons, error_px:a.quality.validation?.error_px ?? null,
      coverage:a.quality.time_coverage, case_page_path:casePagePath(a), eligible, hit_ms:eligible ? metric?.first_hit_ms ?? null : null, share_3s:eligible ? metric?.first_3s.share ?? null : null };
  }));
  const rows = caseIds.flatMap(page => members.flatMap(member => versions.flatMap(version => pages[page].tasks.map(task => {
    const a = attempts.filter(a => a.page === page && a.member === member && a.version === version && a.round === 'retest' && a.task === task.id);
    const terminal = a.find(t => t.end === 'submitted' || t.end === 'abandoned');
    const f = m.frozen.find(v => v.page_id === page && v.version === (version === 'A' ? 'B' : version));
    const prediction = (version === 'A' ? f?.prediction.parent : f?.prediction.selected)?.tasks.find(t => t.task_id === task.id)?.attention ?? null;
    return { page, member, version, task:task.id, attempts:a.length, outcome:terminal?.end ?? 'missing', correct:terminal ? Number(terminal.correct) : null,
      time_ms:terminal?.correct ? terminal.ms : null, hit_ms:terminal?.hit_ms ?? null, share_3s:terminal?.share_3s ?? null, error_px:terminal?.error_px ?? null, predicted_share:prediction };
  }))));
  const pairs = rows.filter(r => r.version === 'A').flatMap(a => (['A-B','B-C','A-C'] as const).map(pair => {
    const group = rows.filter(r => r.member === a.member && r.page === a.page && r.task === a.task);
    const before = group.find(r => r.version === pair[0])!;
    const after = group.find(r => r.version === pair[2])!;
    const delta = (x:number|null,y:number|null) => x == null || y == null ? null : y-x;
    return { page:a.page, task:a.task, member:a.member, pair, time_ms:delta(before.time_ms,after.time_ms), accuracy:delta(before.correct,after.correct), hit_ms:delta(before.hit_ms,after.hit_ms), predicted_share:delta(before.predicted_share,after.predicted_share) };
  }));
  const summaries = pairs.filter(r => r.member === 'M1').map(r => {
    const values = pairs.filter(x => x.page === r.page && x.task === r.task && x.pair === r.pair).flatMap(x => x.time_ms === null ? [] : [x.time_ms]);
    return { page:r.page, task:r.task, pair:r.pair, members:values.length, median_ms:median(values), range_ms:range(values) };
  });
  const visits = sessions.map((s,i) => {
    const previous = sessions.slice(0,i).filter(p => p.participant_id === s.participant_id);
    return { session:s.session_id, member:s.participant_id, page:s.page_id, version:s.version, round:s.round, status:s.status, started:s.created_at, order:previous.length+1,
      prior_page_exposures:previous.filter(p => p.page_id === s.page_id).length, since_previous_start_ms:previous.length ? Date.parse(s.created_at)-Date.parse(previous.at(-1)!.created_at) : null,
      engine:s.source, viewport:s.viewport, task_order:s.task_order, validation:s.validations.map(v => ({passed:v.passed,error_px:v.error_px})), feedback:s.feedback, themes:codes.filter(c => c.session_id === s.session_id) };
  });
  const frozen = m.frozen.map(f => ({page:f.page_id,version:f.version,model:f.prediction.model, sha256:f.version_sha256,
    unchanged:sameLayout(f.tokens,f.version === 'B' ? baseLayout(f.page_id) : m.frozen.find(b => b.page_id === f.page_id && b.version === 'B')!.tokens), decisions:f.decisions }));
  const groups = rows.filter(x => x.task === pages[x.page].tasks[0].id).map(r => {
    const g = rows.filter(x => x.page === r.page && x.version === r.version && x.member === r.member);
    const observed = g.filter(x => x.correct !== null);
    return {page:r.page,member:r.member,version:r.version, accuracy:observed.length ? observed.reduce((n,x) => n+x.correct!,0)/observed.length : null, missing:g.length-observed.length, abandoned:g.filter(x => x.outcome === 'abandoned').length };
  });
  const prefix = m.test_only ? 'TEST_ONLY_' : '';
  const result = { test_only:m.test_only, protocol_sha256:m.protocol_sha256, groups, rows, pairs, summaries, attempts, visits, frozen };
  const lines = [`# ${prefix}三成员内部复测`, '', `已登记 ${sessions.length} 个会话，复测成员 ${new Set(visits.filter(v => v.round === 'retest').map(v => v.member)).size}/3。开发和复测按轮次保存。重复曝光、记忆和疲劳限制解释。`, '',
    '每题取首次提交或放弃。放弃计错误，中断保留并单列缺失。主耗时只比较两版均正确的同人同题。— 表示缺失或不可比。', '',
    '|案例|成员|版本|正确率|缺题|放弃|','|---|---|---|---:|---:|---:|', ...groups.map(r => `|${r.page}|${r.member}|${r.version}|${show(r.accuracy)}|${r.missing}|${r.abandoned}|`), '',
    '|案例 / 任务|成员|版本|正确耗时 ms|校准误差 px|首次命中 ms|前三秒份额|模型预测份额|','|---|---|---|---:|---:|---:|---:|---:|',...rows.map(r => `|${r.page} / ${r.task}|${r.member}|${r.version}|${[r.time_ms,r.error_px,r.hit_ms,r.share_3s,r.predicted_share].map(show).join('|')}|`),'',
    '|案例 / 任务|版本差（后减前）|M1 ms|M2 ms|M3 ms|中位差 ms|差值范围 ms|','|---|---|---:|---:|---:|---:|---|',...summaries.map(r => `|${r.page} / ${r.task}|${r.pair}|${pairs.filter(x => x.page===r.page && x.task===r.task && x.pair===r.pair).map(x=>show(x.time_ms)).join('|')}|${show(r.median_ms)}|${r.range_ms?.join(' … ') ?? '—'}|`),'',
    '## 冻结决策','',...frozen.map(f => `- ${f.page} ${f.version} · ${f.unchanged?'沿用父版布局':'修改布局'} · ${f.model.name}`),'',
    '## 主观反馈','','按易找、清晰、干扰、满意度顺序列出原始量表。开放意见及人工编码见同名 JSON。','',
    ...visits.map(v => `- ${v.member} / ${v.page} / ${v.round} / ${v.version} · ${v.feedback ? [v.feedback.ease,v.feedback.clarity,v.feedback.distraction,v.feedback.satisfaction].join(' / ') : '缺问卷'} · ${v.themes.map(c => c.code).join('、') || '无编码'}`)];
  await writeFile(join(dir,prefix+'report.json'),JSON.stringify(result,null,2));
  await writeFile(join(dir,prefix+'report.md'),lines.join('\n')+'\n');
  console.log('报告已生成',join(dir,prefix+'report.md'));
  return result;
}
