import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Browser } from '@playwright/test';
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

export interface CliOptions { page: PageId; sessions: string[]; feedback: string | null; out: string; model: string | null; model1s: string | null; allowTestOnly: boolean; baseUrl: string; }

const usage = `用法: npm run optimize -- --page event|course --sessions a.json [b.json ...] --out <dir>
  [--feedback codes.json] [--model foveacast-3s.onnx] [--model-1s foveacast-1s.onnx] [--allow-test-only]
无 --model 时使用启发式基线（source=baseline）。--allow-test-only 仅用于软件检查，输出带 TEST_ONLY_ 前缀。`;

export function parseArgs(argv: string[], baseUrl: string): CliOptions {
  const options: Partial<CliOptions> & { sessions: string[] } = { sessions: [], feedback: null, model: null, model1s: null, allowTestOnly: false, baseUrl };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => { const v = argv[++i]; if (!v || v.startsWith('--')) throw new Error(`${arg} 缺少参数值\n${usage}`); return v; };
    if (arg === '--page') { const v = value(); if (!isPageId(v)) throw new Error(`未知页面 ${v}`); options.page = v; }
    else if (arg === '--sessions') { while (argv[i + 1] && !argv[i + 1].startsWith('--')) options.sessions.push(argv[++i]); }
    else if (arg === '--feedback') options.feedback = value();
    else if (arg === '--out') options.out = value();
    else if (arg === '--model') options.model = value();
    else if (arg === '--model-1s') options.model1s = value();
    else if (arg === '--allow-test-only') options.allowTestOnly = true;
    else throw new Error(`未知参数 ${arg}\n${usage}`);
  }
  if (!options.page || !options.out || !options.sessions.length) throw new Error(usage);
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
  for (const [index, viewport] of config.viewports.entries()) {
    const { measurement, page: tab } = await measure(browser, opts.baseUrl, opts.page, candidate.tokens, viewport, candidate.id === 'base' ? 'A' : 'candidate');
    try {
      constraints.push(...checkConstraints(measurement, base?.[index] ?? measurement, page, config));
      if (index === 0 && screenshotPath) { await tab.screenshot({ path: screenshotPath, fullPage: true, animations: 'disabled' }); measurement.screenshot = screenshotPath.split(/[\\/]/).at(-1)!; }
      measurements.push(measurement);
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
  const sessions = await Promise.all(opts.sessions.map(async file => parseSessionJson(await readFile(file, 'utf8'))));
  const analyses = sessions.map(s => analyzeSession(s, analysisConfig));
  const feedback = opts.feedback ? parseFeedback(await readFile(opts.feedback, 'utf8')) : [];
  const diagnosis = diagnose(analyses, page, { feedback, allowTestOnly: opts.allowTestOnly });
  log(`诊断：使用 ${diagnosis.used.length} 次尝试，排除 ${diagnosis.excluded.length} 次，发现 ${diagnosis.findings.length} 项问题`);
  const baseTokens: LayoutTokens = baseLayout(opts.page);
  const candidates = generateCandidates(opts.page, baseTokens, diagnosis.findings, config);
  log(`生成 ${candidates.length} 个候选`);
  const main = opts.model ? await loadFoveacast(opts.model, '3s') : baselineModel;
  const glance = opts.model1s ? await loadFoveacast(opts.model1s, '1s') : main;
  await mkdir(opts.out, { recursive: true });
  const prefix = filePrefix(diagnosis.test_only);
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const baseCandidate: Candidate = { id: 'base', page_id: opts.page, tokens: baseTokens, operations: [], finding_refs: [], edit_cost: 0, rationale: ['版本 A 基线'] };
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
      bundle_schema_version: '1.0', method_version: 'token-search-v1', created_at: new Date().toISOString(), test_only: diagnosis.test_only,
      page_id: opts.page, base_version: 'A', base_tokens: baseTokens,
      inputs: { sources: [...new Set(analyses.map(a => a.source))], session_ids: analyses.map(a => a.session_id), analysis_method_version: analyses[0]?.config.method_version ?? null, used: diagnosis.used, excluded: diagnosis.excluded, feedback_codes: feedback.length },
      config, saliency: main.provenance, findings: diagnosis.findings, base, candidates: evaluated, top,
      labels: { predicted: '模型预测注意力（非真实眼动）', observed: '开发队列真实眼动' },
    };
    await writeFile(join(opts.out, bundleFilename(bundle)), serializeBundle(bundle));
    log(`已写入 ${join(opts.out, bundleFilename(bundle))}；Top-${config.top_k}: ${top.join(', ') || '无可行候选'}`);
    return bundle;
  } finally { await browser.close(); }
}

export async function main(argv: string[], baseUrl: string): Promise<number> {
  try { await run(parseArgs(argv, baseUrl)); return 0; } catch (error) { log(error instanceof Error ? error.message : String(error)); return 1; }
}
