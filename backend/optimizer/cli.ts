import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
import modelSpec from '../../configs/saliency-model.json';
import { baselineId, isCase, sameLayout, verifyFrozen } from '../../frontend/experiment/protocol';
import type { Finding, FrozenVersion } from '../../frontend/optimizer/types';
import { analysisConfig } from '../../configs/analysis';
import { optimizerConfig } from '../../configs/optimizer';
import { isPageId, pages } from '../../configs/pages';
import { analyzeSession } from '../../frontend/data/analysis';
import { parseSessionJson } from '../../frontend/data/import';
import { baseLayout } from '../../frontend/data/layout';
import type { LayoutTokens, PageId } from '../../frontend/data/types';
import { bundleFilename, filePrefix, serializeBundle } from '../../frontend/optimizer/bundle';
import { checkConstraints, isFeasible } from '../../frontend/optimizer/constraints';
import { diagnose } from '../../frontend/optimizer/diagnosis';
import { generateCandidates } from '../../frontend/optimizer/generate';
import { rankTopK, scoreCandidate } from '../../frontend/optimizer/scoring';
import type { Candidate, CandidateBundle, CodedFeedback, EvaluatedCandidate, Measurement, OptimizerConfig } from '../../frontend/optimizer/types';
import { measure } from '../capture/measure';
import { baselineModel, type SaliencyModel } from '../saliency/baseline';
import { loadFoveacast } from '../saliency/model';
import { predictRegion } from '../saliency/pipeline';

export interface CliOptions { page: PageId; sessions: string[]; feedback: string | null; out: string; model: string | null; model1s: string | null; allowTestOnly: boolean; baseUrl: string; parent?: string; heuristic?: boolean; }

const usage = `用法: npm run optimize -- --page <page-id> --sessions a.json [b.json ...] --out <dir>
  [--feedback codes.json] [--model foveacast-3s.onnx] [--model-1s foveacast-1s.onnx] [--allow-test-only]
默认使用锁定的 Foveacast 3s，先运行 npm run model:setup。--heuristic 显式使用启发式；--parent B_tokens.json 从冻结 B 迭代。--allow-test-only 仅用于软件检查，输出带 TEST_ONLY_ 前缀。`;

export function parseArgs(argv: string[], baseUrl: string): CliOptions {
  const options: Partial<CliOptions> & { sessions: string[] } = { sessions: [], feedback: null, model: null, model1s: null, allowTestOnly: false, baseUrl };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => { const v = argv[++i]; if (!v || v.startsWith('--')) throw new Error(`${arg} 缺少参数值\n${usage}`); return v; };
    if (arg === '--page') { const v = value(); if (!isPageId(v)) throw new Error(`未知页面 ${v}`); options.page = v; }
    else if (arg === '--sessions') { while (argv[i + 1] && !argv[i + 1].startsWith('--')) options.sessions.push(argv[++i]); }
    else if (arg === '--parent') options.parent = value();
    else if (arg === '--heuristic') options.heuristic = true;
    else if (arg === '--feedback') options.feedback = value();
    else if (arg === '--out') options.out = value();
    else if (arg === '--model') options.model = value();
    else if (arg === '--model-1s') options.model1s = value();
    else if (arg === '--allow-test-only') options.allowTestOnly = true;
    else throw new Error(`未知参数 ${arg}\n${usage}`);
  }
  if ((options.heuristic && (options.model || options.model1s)) || !options.page || !options.out || !options.sessions.length) throw new Error(usage);
  return options as CliOptions;
}

function parseFeedback(text: string): CodedFeedback[] {
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value) || !value.every(f => f && typeof f.session_id === 'string' && (f.task_id === null || typeof f.task_id === 'string') && ['location-hard', 'distracting'].includes(f.code))) throw new Error('反馈编码文件必须是 [{session_id, task_id|null, code}] 数组');
  return value as CodedFeedback[];
}

const log = (message: string) => process.stderr.write(`${message}\n`);

async function evaluate(browser: Browser, opts: CliOptions, config: OptimizerConfig, candidate: Candidate, base: Measurement[] | null, models: { main: SaliencyModel; glance: SaliencyModel }, screenshotPath: string | null): Promise<EvaluatedCandidate> {
  const page = pages[opts.page];
  const measurements: Measurement[] = [];
  let predicted = null; let score = null; let error: string | null = null;
  const constraints = [];
  // Measure the scoring viewport last, so inference starts only after every hard constraint passes.
  for (const [index, viewport] of [...config.viewports.entries()].reverse()) {
    const { measurement, page: tab } = await measure(browser, opts.baseUrl, opts.page, candidate.tokens, viewport, candidate.id === 'base' ? (opts.parent ? 'B' : 'A') : 'candidate');
    try {
      constraints.unshift(...checkConstraints(measurement, base?.[index] ?? measurement, page, config));
      if (index === 0 && screenshotPath) { await tab.screenshot({ path: screenshotPath, fullPage: true, animations: 'disabled' }); measurement.screenshot = screenshotPath.split(/[\\/]/).at(-1)!; }
      measurements[index] = measurement;
      if (index === 0 && isFeasible(constraints)) {
        try {
          predicted = await predictRegion(models.main, tab, measurement, 'full-page', config.tiling, config.grid_step_px);
          const glance = await predictRegion(models.glance, tab, measurement, 'viewport', config.tiling, config.grid_step_px);
          score = scoreCandidate(predicted, measurement.aois, page, measurement.document[0], candidate.edit_cost, glance, config);
        } catch (e) { error = e instanceof Error ? e.message : String(e); }
      }
    } finally { await tab.close(); }
  }
  const feasible = isFeasible(constraints) && !error;
  return { ...candidate, measurements, constraints, feasible, score, error, predicted };
}

export async function run(opts: CliOptions, config: OptimizerConfig = optimizerConfig): Promise<CandidateBundle> {
  const page = pages[opts.page];
  const inputs = await Promise.all(opts.sessions.map(async file => {
    const text = await readFile(file, 'utf8');
    return { session: parseSessionJson(text), sha256: createHash('sha256').update(text).digest('hex') };
  }));
  const sessions = inputs.map(input => input.session);
  const sessionHashes = Object.fromEntries(inputs.map(input => [input.session.session_id, input.sha256]));
  const version = opts.parent ? 'B' : 'A';
  const baseline = await baselineId(opts.page);
  const parent = opts.parent ? await verifyFrozen(JSON.parse(await readFile(opts.parent,'utf8')) as FrozenVersion, opts.page, baseline, 'B') : null;
  const parentHash = parent?.version_sha256 ?? baseline;
  const baseTokens: LayoutTokens = parent?.tokens ?? baseLayout(opts.page);
  const testOnly = sessions.some(s => s.source === 'test-double');
  if ((testOnly && (!opts.allowTestOnly || sessions.some(s => s.source !== 'test-double'))) || (parent && parent.test_only !== testOnly)) throw new Error('请分开真人与 TEST ONLY 输入，演练须指定 --allow-test-only');
  if (new Set(sessions.map(s => s.session_id)).size !== sessions.length) throw new Error('重复会话');
  for (const s of sessions) {
    if (s.page_id !== opts.page || s.version !== version || s.cohort !== 'development') throw new Error('会话案例、开发队列或父版本不匹配');
    if (isCase(opts.page) && (s.round !== (version === 'A' ? 'A0' : 'B0') || s.version_sha256 !== parentHash || !sameLayout(s.design_tokens as LayoutTokens, baseTokens))) throw new Error('会话未使用指定的冻结布局');
  }
  sessions.sort((a,b) => a.created_at.localeCompare(b.created_at) || a.session_id.localeCompare(b.session_id));
  const analyses = sessions.map(s => analyzeSession(s, analysisConfig));
  const feedback = opts.feedback ? parseFeedback(await readFile(opts.feedback, 'utf8')) : [];
  if (feedback.some(c => !sessions.some(s => s.session_id === c.session_id && (c.task_id === null || page.tasks.some(t => t.id === c.task_id))))) throw new Error('反馈编码必须属于本轮同一案例与已载入会话');
  const diagnosis = diagnose(analyses, page, { feedback, allowTestOnly: opts.allowTestOnly, version, config: config.diagnosis });
  const match = (a: Finding, b: Finding) => a.kind === b.kind && a.task_id === b.task_id && a.competitor_aoi === b.competitor_aoi;
  const previous = parent?.findings ?? [];
  const history: CandidateBundle['history'] = diagnosis.findings.map(finding => {
    const earlier = previous.find(f => match(f, finding));
    return { finding, previous: earlier, status: earlier ? '持续' : '新增' };
  });
  for (const finding of previous.filter(f => !diagnosis.findings.some(g => match(f,g)))) {
    const enough = new Set(analyses.filter(a => a.attempts.some(t => t.task.task_id === finding.task_id && (finding.kind === 'task-error' ? t.task.completed || t.task.end_reason === 'abandoned' : t.quality.reasons.every(r => testOnly && r === 'test-only')))).map(a => a.participant_id)).size >= config.diagnosis.min_attempts;
    history.push({ finding, status: enough && finding.kind !== 'feedback-location-hard' ? '缓解' : '待核实' });
  }
  const ready = !isCase(opts.page) || page.tasks.every(task => new Set(sessions.filter(s => s.tasks.some(t => t.task_id === task.id && (t.completed || t.end_reason === 'abandoned'))).map(s => s.participant_id)).size === 3);
  const candidates = generateCandidates(opts.page, baseTokens, diagnosis.findings, config);
  for (const c of candidates) for (const ref of c.finding_refs) {
    const f = diagnosis.findings[ref];
    const earlier = history[ref].previous;
    if (earlier) c.rationale.push(`A0 · ${earlier.task_id} · ${earlier.evidence[0].metric} = ${earlier.evidence[0].value ?? '未命中'}（${earlier.evidence[0].session_ids.join('、')}）`);
    c.rationale.push(`${version}0 · ${f.task_id} · ${parent ? history[ref].status : '初次发现'} · ${f.kind}（${f.evidence[0].session_ids.join('、')}）`);
  }
  log(`使用 ${diagnosis.used.length} 次眼动尝试，排除 ${diagnosis.excluded.length} 次；生成 ${candidates.length} 个候选`);
  const main = opts.heuristic ? baselineModel : await loadFoveacast(opts.model ?? modelSpec.file, '3s');
  if (!opts.heuristic && !opts.model && main.provenance.sha256 !== modelSpec.sha256) throw new Error('模型摘要不匹配，请运行 npm run model:setup');
  if (parent && (main.provenance.sha256 !== parent.prediction.model.sha256 || main.provenance.name !== parent.prediction.model.name)) throw new Error('两轮模型不一致');
  const glance = opts.model1s ? await loadFoveacast(opts.model1s, '1s') : main;
  await mkdir(opts.out, { recursive: true });
  const prefix = filePrefix(testOnly);
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const baseCandidate: Candidate = { id: 'base', page_id: opts.page, tokens: baseTokens, operations: [], finding_refs: [], edit_cost: 0, rationale: [`版本 ${version} 基线`] };
    const base = await evaluate(browser, opts, config, baseCandidate, null, { main, glance }, join(opts.out, `${prefix}${opts.page}_base.png`));
    const evaluated: EvaluatedCandidate[] = [];
    for (const [i, candidate] of candidates.entries()) {
      const result = await evaluate(browser, opts, config, candidate, base.measurements, { main, glance }, null);
      log(`[${i + 1}/${candidates.length}] ${candidate.id} ${candidate.operations.join('+')} ${result.feasible ? `J=${result.score?.objective.toFixed(4)}` : `不可行 ${result.error ?? result.constraints.filter(c => c.hard && !c.passed).map(c => `${c.id}@${c.viewport[0]}`).join(',')}`}`);
      evaluated.push(result);
    }
    const top = rankTopK(evaluated, config.top_k);
    for (const id of top) {
      const candidate = evaluated.find(c => c.id === id)!;
      const { page: tab } = await measure(browser, opts.baseUrl, opts.page, candidate.tokens, config.viewports[0]);
      const file = `${prefix}${opts.page}_${id}.png`;
      try { await tab.screenshot({ path: join(opts.out, file), fullPage: true, animations: 'disabled' }); } finally { await tab.close(); }
      candidate.measurements[0] = { ...candidate.measurements[0], screenshot: file };
    }
    // Grids are large; keep them only where the review needs them.
    for (const c of evaluated) if (!top.includes(c.id)) c.predicted = null;
    const bundle: CandidateBundle = {
      bundle_schema_version: '1.0', method_version: 'token-search-v1', created_at: new Date().toISOString(), test_only: testOnly,
      page_id: opts.page, base_version: version, ready_to_freeze: ready, parent_sha256: parentHash, ...(parent ? { history } : {}), base_tokens: baseTokens,
      inputs: { session_hashes: sessionHashes, sources: [...new Set(analyses.map(a => a.source))], session_ids: analyses.map(a => a.session_id), analysis_method_version: analyses[0]?.config.method_version ?? null, used: diagnosis.used, excluded: diagnosis.excluded, feedback_codes: feedback.length },
      config, saliency: main.provenance, findings: diagnosis.findings, base, candidates: evaluated, top,
      labels: { predicted: '模型预测注意力（非真实眼动）', observed: testOnly ? 'TEST ONLY 合成眼动' : '开发队列真实眼动' },
    };
    await writeFile(join(opts.out, bundleFilename(bundle)), serializeBundle(bundle));
    log(`已写入 ${join(opts.out, bundleFilename(bundle))}；Top-${config.top_k}: ${top.join(', ') || '无可行候选'}`);
    return bundle;
  } finally { await browser.close(); await main.close?.(); if (glance !== main) await glance.close?.(); }
}

export async function main(argv: string[], baseUrl: string): Promise<number> {
  try { await run(parseArgs(argv, baseUrl)); return 0; } catch (error) { log(error instanceof Error ? error.message : String(error)); return 1; }
}
