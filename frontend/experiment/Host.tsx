import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { pages } from '../../configs/pages';
import { downloadBlob } from '../data/export';
import { parseSessionJson } from '../data/import';
import { caseIds, type Assignment, type CaseId, type Member, type Round, type Version } from '../data/types';
import { sha256 } from '../optimizer/bundle';
import { renderPath } from '../optimizer/renderPath';
import { addFrozen, addSession, assign, members, newManifest, readManifest, versions, type Manifest } from './protocol';

let active: Manifest | null = null;
let pending: Assignment | null = null;
export const selectedAssignment = () => pending;

export function Host() {
  const [manifest, setManifest] = useState(active);
  const [page, setPage] = useState<CaseId>('exhibition');
  const [member, setMember] = useState<Member>('M1');
  const [round, setRound] = useState<Round>('A0');
  const [retest, setRetest] = useState<Version>('A');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const version = round === 'A0' ? 'A' : round === 'B0' ? 'B' : retest;
  useEffect(() => { let live = true; if (!active) void newManifest().then(m => { if (live) { active = m; setManifest(m); } }); return () => { live = false; }; }, []);
  const update = (m: Manifest) => { active = m; setManifest(m); };
  async function importFiles(files: File[]) {
    if (!manifest) return;
    setBusy(true);
    try {
      let next = manifest;
      for (const file of files) {
        const text = await file.text();
        const raw = JSON.parse(text);
        if (raw.schema) {
          if (files.length !== 1) throw new Error('恢复时请单独选择清单');
          if (manifest.sessions.length || manifest.frozen.length) {
            if (!window.confirm('载入清单将替换本页进度。请先导出当前清单。继续？')) return;
          }
          next = await readManifest(text);
        } else if (raw.frozen_schema_version) next = await addFrozen(next, raw);
        else next = await addSession(next, parseSessionJson(text), file.name, await sha256(text));
      }
      update(next); setMessage('导入完成。请导出最新清单。');
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  async function open(preview: boolean) {
    if (!manifest) return;
    try {
      const a = await assign(manifest,page,member,round,version);
      if (preview) navigate(renderPath(page,a.tokens,version));
      else { pending = a; navigate('/study/' + page); }
    } catch (error) { setMessage(String(error)); }
  }
  return <main id="main-content" className="shell optimizer"><h1>内部实验主持台</h1>
    <section className="panel"><h2>实验清单</h2><p>每次采集后下载完整会话 JSON，在这里登记文件并导出清单。刷新后可用清单恢复。</p>
    <fieldset disabled={busy || !manifest}><label>导入清单、冻结版本或会话 <input type="file" multiple accept=".json" onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; if (files.length) void importFiles(files); }}/></label>
    <button className="button secondary" onClick={() => manifest && downloadBlob(new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'}), (manifest.test_only ? 'TEST_ONLY_' : '') + 'manifest.json')}>导出清单</button></fieldset>
    <p>{manifest?.test_only ? 'TEST ONLY · 自动演练' : '内部真人实验'} · 已登记 {manifest?.sessions.length ?? 0} 个会话</p>
    <ul>{caseIds.map(id => <li key={id}>{pages[id].name} · 已冻结 A {manifest?.frozen.filter(f => f.page_id === id).map(f => f.version).join(' ')}</li>)}</ul>
    {manifest && manifest.sessions.length > 0 && <details><summary>已登记会话</summary><ul>{manifest.sessions.map(r => <li key={r.session_id}>{r.participant_id} · {pages[r.page_id].name} · {r.round} / {r.version} · {r.status} · {r.file}</li>)}</ul></details>}</section>
    <section className="panel"><h2>安排一次采集</h2><fieldset disabled={busy || !manifest} className="decision-form">
    <label>成员 <select aria-label="成员" value={member} onChange={e => setMember(e.target.value as Member)}>{members.map(v => <option key={v}>{v}</option>)}</select></label>
    <label>案例 <select aria-label="案例" value={page} onChange={e => setPage(e.target.value as CaseId)}>{caseIds.map(id => <option key={id} value={id}>{pages[id].name}</option>)}</select></label>
    <label>轮次 <select aria-label="轮次" value={round} onChange={e => setRound(e.target.value as Round)}><option>A0</option><option>B0</option><option value="retest">冻结后复测</option></select></label>
    {round === 'retest' && <label>复测版本 <select aria-label="复测版本" value={retest} onChange={e => setRetest(e.target.value as Version)}>{versions.map(v => <option key={v}>{v}</option>)}</select></label>}
    <div className="actions"><button className="button" onClick={() => void open(false)}>进入知情同意</button><button className="button secondary" onClick={() => void open(true)}>预览版本 {version}</button><Link to="/optimizer">审核候选</Link></div></fieldset></section>
    <p role="status">{message}</p></main>;
}
