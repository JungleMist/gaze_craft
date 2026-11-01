import { isPageId } from '../../configs/pages';
import { parseLayoutTokens } from '../data/layout';
import type { CandidateBundle, EvaluatedCandidate, FrozenVersion } from './types';

type Obj = Record<string, unknown>;
const object = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const fail = (message: string): never => { throw new Error(message); };

export function serializeBundle(bundle: CandidateBundle): string { return JSON.stringify(bundle, null, 2); }
export const filePrefix = (testOnly: boolean): string => testOnly ? 'TEST_ONLY_' : '';
export function bundleFilename(bundle: Pick<CandidateBundle, 'test_only' | 'page_id' | 'base_version'>): string {
  return `${filePrefix(bundle.test_only)}${bundle.page_id}_${bundle.base_version}_candidates.json`;
}

function checkCandidate(value: unknown, domain: CandidateBundle['config']['domain'], label: string): EvaluatedCandidate {
  if (!object(value) || typeof value.id !== 'string' || !value.id || !Array.isArray(value.operations) || !Array.isArray(value.constraints) || typeof value.feasible !== 'boolean' || !Array.isArray(value.measurements) || !finite(value.edit_cost)) return fail(`${label} 结构不完整`);
  parseLayoutTokens(value.tokens, domain);
  if (value.score !== null && (!object(value.score) || !finite(value.score.objective) || !Array.isArray(value.score.tasks))) return fail(`${label} 评分无效`);
  const grid = value.predicted;
  if (grid !== null && (!object(grid) || !finite(grid.columns) || !finite(grid.rows) || !finite(grid.step_px) || !Array.isArray(grid.values) || grid.values.length !== (grid.columns as number) * (grid.rows as number) || !object(grid.tile_plan) || !object(grid.model))) return fail(`${label} 预测网格无效`);
  return value as unknown as EvaluatedCandidate;
}

/** Structural validation of an optimizer bundle; content is treated as untrusted data. */
export function parseBundle(contents: string): CandidateBundle {
  let input: unknown;
  try { input = JSON.parse(contents); } catch { return fail('无法读取 JSON，请选择优化器生成的候选文件。'); }
  if (!object(input) || input.bundle_schema_version !== '1.0' || input.method_version !== 'token-search-v1') return fail('仅支持 bundle_schema_version=1.0、token-search-v1 的候选文件。');
  if (!isPageId(input.page_id as string) || !['A', 'B'].includes(input.base_version as string) || typeof input.test_only !== 'boolean') return fail('候选文件的页面、基线版本或来源标记无效。');
  if (!object(input.config) || !object(input.config.domain) || !object(input.saliency) || !object(input.labels) || !object(input.inputs) || !Array.isArray(input.findings)) return fail('候选文件缺少配置、模型出处或输入记录。');
  const domain = input.config.domain as unknown as CandidateBundle['config']['domain'];
  parseLayoutTokens(input.base_tokens, domain);
  checkCandidate(input.base, domain, '基线');
  if (!Array.isArray(input.candidates)) return fail('候选列表无效。');
  input.candidates.forEach((c, i) => checkCandidate(c, domain, `候选 ${i + 1}`));
  const ids = new Set((input.candidates as Obj[]).map(c => c.id));
  if (ids.size !== input.candidates.length) return fail('候选 ID 重复。');
  if (!Array.isArray(input.top) || !input.top.every(id => typeof id === 'string' && ids.has(id))) return fail('Top 列表引用了不存在的候选。');
  return input as unknown as CandidateBundle;
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function frozenFilename(frozen: Pick<FrozenVersion, 'test_only' | 'page_id' | 'version'>): string {
  return `${filePrefix(frozen.test_only)}${frozen.page_id}_${frozen.version}_tokens.json`;
}
