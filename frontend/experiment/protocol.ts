import { pages } from '../../configs/pages';
import { optimizerConfig } from '../../configs/optimizer';
import { analysisConfig } from '../../configs/analysis';
import { captureConfig } from '../../configs/capture';
import { baseLayout, parseLayoutTokens, layoutKeys } from '../data/layout';
import { caseIds, type Assignment, type CaseId, type Member, type PageId, type Round, type SessionRecord, type Version } from '../data/types';
import { sha256 } from '../optimizer/bundle';
import type { FrozenVersion } from '../optimizer/types';

export const members: Member[] = ['M1', 'M2', 'M3'];
export const versions: Version[] = ['A', 'B', 'C'];
export const isCase = (id: unknown): id is CaseId => caseIds.some(item => item === id);
export const validHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const sameLayout = (a: Assignment['tokens'], b: Assignment['tokens']) => layoutKeys.every(k => a[k] === b[k]);
export const baselineId = (page: PageId) => sha256(JSON.stringify({ protocol: 'internal-abc-v1', renderer: import.meta.env.GAZECRAFT_RENDER_REVISION, page: pages[page], layout: baseLayout(page) }));
export const protocolId = () => sha256(JSON.stringify({ revision: 'internal-abc-v1', renderer: import.meta.env.GAZECRAFT_RENDER_REVISION, pages: caseIds.map(id => pages[id]), analysisConfig, captureConfig, optimizerConfig }));
export type Frozen = FrozenVersion & Required<Pick<FrozenVersion, 'version_sha256' | 'parent_sha256' | 'findings' | 'session_ids' | 'prediction'>>;
export async function verifyFrozen(value: FrozenVersion, page: PageId, parentHash: string, version: 'B' | 'C'): Promise<Frozen> {
  if (!value || value.frozen_schema_version !== '1.0' || value.page_id !== page || value.version !== version || value.derived_from !== (version === 'B' ? 'A' : 'B') || value.parent_sha256 !== parentHash || !validHash(value.bundle_sha256) || typeof value.test_only !== 'boolean' || !Array.isArray(value.session_ids) || !Array.isArray(value.findings) || !Array.isArray(value.decisions) || !value.decisions.length || !value.prediction) throw new Error('冻结文件缺少审核证据，或案例、父版、轮次不匹配');
  parseLayoutTokens(value.tokens, optimizerConfig.domain);
  const { version_sha256, ...payload } = value;
  if (await sha256(JSON.stringify(payload)) !== version_sha256) throw new Error('冻结文件内容摘要不匹配');
  return value as Frozen;
}
export interface Receipt {
  session_id: string; participant_id: string; page_id: CaseId; version: Version; round: Round;
  version_sha256: string; file: string; sha256: string; status: SessionRecord['status']; created_at: string;
}
export interface Manifest {
  schema: 'internal-abc-v1'; protocol_sha256: string; test_only: boolean;
  frozen: Frozen[]; sessions: Receipt[];
}
export async function newManifest(test_only = false): Promise<Manifest> {
  return { schema: 'internal-abc-v1', protocol_sha256: await protocolId(), test_only, frozen: [], sessions: [] };
}
export async function assign(m: Manifest, page: CaseId, member: Member, round: Round, version: Version): Promise<Assignment> {
  if (!isCase(page) || !members.includes(member) || !versions.includes(version) || !['A0', 'B0', 'retest'].includes(round) || (round === 'A0' && version !== 'A') || (round === 'B0' && version !== 'B')) throw new Error('案例、成员或轮次无效');
  const frozen = m.frozen.find(f => f.page_id === page && f.version === version);
  if ((version !== 'A' && !frozen) || (round === 'retest' && !caseIds.every(id => m.frozen.some(f => f.page_id === id && f.version === 'C')))) throw new Error('请先载入本轮需要的冻结版本；复测前须冻结全部三个案例');
  return { page_id: page, participant_id: member, version, round, tokens: frozen?.tokens ?? baseLayout(page), version_sha256: frozen?.version_sha256 ?? await baselineId(page), test_only: m.test_only };
}
export async function addFrozen(m: Manifest, value: FrozenVersion): Promise<Manifest> {
  if (!isCase(value.page_id) || !['B','C'].includes(value.version)) throw new Error('内部案例或版本无效');
  const parent = value.version === 'B' ? await baselineId(value.page_id) : m.frozen.find(f => f.page_id === value.page_id && f.version === 'B')?.version_sha256;
  if (!parent) throw new Error('请先导入对应的 B');
  const f = await verifyFrozen(value, value.page_id, parent, value.version);
  if (!f.session_ids.length || f.session_ids.some(id => !m.sessions.some(s => s.session_id === id && s.sha256 === f.session_hashes?.[id] && s.page_id === f.page_id && s.version_sha256 === parent && s.round === (value.version === 'B' ? 'A0' : 'B0')))) throw new Error('请先登记此冻结版所用的开发会话');
  if (f.test_only !== m.test_only) throw new Error('真人与演练文件不可混用');
  const old = m.frozen.find(x => x.page_id === f.page_id && x.version === f.version);
  if (old && old.version_sha256 !== f.version_sha256) throw new Error('此版本已冻结；更换设计需要新批次');
  return old ? m : { ...m, frozen: [...m.frozen, f] };
}
export async function addSession(m: Manifest, s: SessionRecord, file: string, digest: string): Promise<Manifest> {
  if (!isCase(s.page_id) || !s.round || !validHash(digest) || /[/\\]/.test(file) || !file || s.status === 'in-progress') throw new Error('需要已结束的内部会话及本地文件名');
  const a = await assign(m, s.page_id, s.participant_id as Member, s.round, s.version);
  if (a.version_sha256 !== s.version_sha256 || !sameLayout(a.tokens, s.design_tokens as Assignment['tokens']) || a.test_only !== (s.source === 'test-double')) throw new Error('会话来源、布局或版本摘要与清单不符');
  const old = m.sessions.find(r => r.session_id === s.session_id || r.file === file);
  if (old && (old.sha256 !== digest || old.session_id !== s.session_id)) throw new Error('会话标识或文件名冲突');
  return old ? m : { ...m, sessions: [...m.sessions, { session_id: s.session_id, participant_id: s.participant_id, round: s.round, page_id: s.page_id, version: s.version, version_sha256: a.version_sha256, file, sha256: digest, status: s.status, created_at: s.created_at }] };
}
export async function readManifest(text: string): Promise<Manifest> {
  const raw = JSON.parse(text) as Manifest;
  if (raw.schema !== 'internal-abc-v1' || raw.protocol_sha256 !== await protocolId() || typeof raw.test_only !== 'boolean' || !Array.isArray(raw.frozen) || !Array.isArray(raw.sessions)) throw new Error('实验清单或协议摘要无效');
  let m = await newManifest(raw.test_only);
  async function restore(r: Receipt) {
    const a = await assign(m, r.page_id, r.participant_id as Member, r.round, r.version);
    if (a.version_sha256 !== r.version_sha256 || !validHash(r.sha256) || !r.file || /[/\\]/.test(r.file) || !r.session_id || !['completed','exited'].includes(r.status) || !Number.isFinite(Date.parse(r.created_at)) || m.sessions.some(x => x.session_id === r.session_id || x.file === r.file)) throw new Error('清单会话关联无效或重复');
    m.sessions.push(r);
  }
  for (const round of ['A0','B0','retest'] as const) {
    for (const r of raw.sessions.filter(s => s.round === round)) await restore(r);
    if (round !== 'retest') for (const f of raw.frozen.filter(v => v.version === (round === 'A0' ? 'B' : 'C'))) m = await addFrozen(m,f);
  }
  if (m.frozen.length !== raw.frozen.length || m.sessions.length !== raw.sessions.length) throw new Error('未知轮次或重复冻结记录');
  return m;
}
