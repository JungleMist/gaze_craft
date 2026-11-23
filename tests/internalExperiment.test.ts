// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { pages } from '../configs/pages';
import { parseSessionJson } from '../frontend/data/import';
import { baseLayout } from '../frontend/data/layout';
import type { Member, SessionRecord } from '../frontend/data/types';
import { addFrozen, addSession, assign, baselineId, members, newManifest, readManifest, verifyFrozen } from '../frontend/experiment/protocol';
import { sha256 } from '../frontend/optimizer/bundle';
import { analyzeSession } from '../frontend/data/analysis';
import { diagnose } from '../frontend/optimizer/diagnosis';
import type { FrozenVersion } from '../frontend/optimizer/types';
import { baselineModel } from '../backend/saliency/baseline';
import { parseArgs, run } from '../backend/optimizer/cli';
import { optimizerSession } from './optimizerFixture';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { report } from '../backend/experiment/report';

const id = 'exhibition';
async function session(member: Member = 'M1'): Promise<SessionRecord> {
  return { ...optimizerSession(id,members.indexOf(member)), schema_version:'1.1', participant_id:member, round:'A0', version_sha256:await baselineId(id),
    task_order:pages[id].tasks.map(t => t.id), design_tokens:baseLayout(id) };
}
async function setup() {
  let m = await newManifest(true);
  const s = await session();
  const text = JSON.stringify(s);
  m = await addSession(m,s,'input.json',await sha256(text));
  const frozen: FrozenVersion = { frozen_schema_version:'1.0',test_only:true,page_id:id,version:'B',derived_from:'A',tokens:{...baseLayout(id),gap:28},candidate_id:'test',
    bundle_sha256:'a'.repeat(64),frozen_at:s.created_at,decisions:[{candidate_id:'test',action:'accept',reason:'TEST ONLY',at:s.created_at}],
    parent_sha256:s.version_sha256,session_ids:[s.session_id],session_hashes:{[s.session_id]:await sha256(text)},findings:[],prediction:{model:baselineModel.provenance,parent:null,selected:null} };
  frozen.version_sha256 = await sha256(JSON.stringify(frozen));
  return {m,s,text,frozen};
}
describe('internal experiment lineage', () => {
  it('round trips complete tokens, restores a verified freeze and deduplicates receipts', async () => {
    const {m,s,text,frozen} = await setup();
    expect(parseSessionJson(text)).toMatchObject({design_tokens:baseLayout(id), task_order:s.task_order, round:'A0'});
    expect(await addSession(m,s,'input.json',await sha256(text))).toBe(m);
    const next = await addFrozen(m,frozen);
    const restored = await readManifest(JSON.stringify(next));
    expect(await assign(restored,id,'M2','B0','B')).toMatchObject({tokens:frozen.tokens,version_sha256:frozen.version_sha256});
    await expect(assign(restored,id,'M1','retest','A')).rejects.toThrow(/全部/);
    await expect(addSession(next,s,'input.json','f'.repeat(64))).rejects.toThrow(/冲突/);
    expect(await addFrozen(next,frozen)).toBe(next);
  });
  it('rejects changed content, foreign parents, undeclared inputs and test provenance', async () => {
    const {m,s,frozen} = await setup();
    await expect(verifyFrozen({...frozen,tokens:baseLayout(id)},id,s.version_sha256!,'B')).rejects.toThrow(/摘要/);
    await expect(verifyFrozen(frozen,'clinic',s.version_sha256!,'B')).rejects.toThrow(/不匹配/);
    await expect(verifyFrozen(frozen,id,'0'.repeat(64),'B')).rejects.toThrow(/不匹配/);
    await expect(addFrozen({...m,sessions:[]},frozen)).rejects.toThrow(/开发会话/);
    await expect(addSession(await newManifest(),s,'s.json','f'.repeat(64))).rejects.toThrow(/来源/);
    const receipt = {...m.sessions[0],version_sha256:'0'.repeat(64)};
    await expect(readManifest(JSON.stringify({...m,sessions:[receipt]}))).rejects.toThrow(/关联/);
  });
  it('separates behavioral feedback from gaze quality and counts people once', async () => {
    const data = await Promise.all(members.map(async member => {
      const s = await session(member); s.samples=[]; s.tasks[0].correct=false;
      return analyzeSession(s);
    }));
    const codes = data.map(s => ({session_id:s.session_id,task_id:null,code:'location-hard' as const}));
    const result = diagnose(data,pages[id],{feedback:codes,allowTestOnly:true});
    expect(result.used).toHaveLength(0);
    expect(result.findings.map(f => f.kind)).toEqual(['task-error','feedback-location-hard']);
    expect(diagnose(data.map(s => ({...s,participant_id:'M1'})),pages[id],{feedback:codes,allowTestOnly:true}).findings).toHaveLength(0);
  });
  it('rejects stale B0 and retest before launching a browser, even in test mode', async () => {
    const {s,frozen} = await setup();
    const dir = await mkdtemp(join(tmpdir(),'abc-input-'));
    const file = join(dir,'s.json'), parent = join(dir,'B.json');
    await writeFile(parent, JSON.stringify(frozen));
    const args = parseArgs(['--page',id,'--sessions',file,'--parent',parent,'--allow-test-only','--heuristic','--out',dir],'http://localhost');
    await writeFile(file,JSON.stringify({...s,version:'B',round:'B0',design_tokens:frozen.tokens}));
    await expect(run(args)).rejects.toThrow(/冻结布局/);
    await writeFile(file,JSON.stringify({...s,version:'B',round:'retest',cohort:'internal-retest'}));
    await expect(run(args)).rejects.toThrow(/开发队列/);
  });
  it('computes a partial report without filling missing retests and verifies raw files', async () => {
    const {m,text} = await setup();
    const dir = await mkdtemp(join(tmpdir(),'abc-report-'));
    const file = join(dir,'manifest.json');
    await writeFile(file,JSON.stringify(m)); await writeFile(join(dir,'input.json'),text);
    const result = await report(file);
    expect(result.rows).toHaveLength(54);
    expect(result.rows.every(r => r.outcome==='missing')).toBe(true);
    expect(result.attempts).toHaveLength(1);
    expect(await readFile(join(dir,'TEST_ONLY_report.md'),'utf8')).toContain('复测成员 0/3');
    await writeFile(join(dir,'input.json'),text+' ');
    await expect(report(file)).rejects.toThrow(/原始文件摘要/);
  });
});
