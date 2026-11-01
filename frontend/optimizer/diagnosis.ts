import { optimizerConfig } from '../../configs/optimizer';
import type { AttemptAnalysis, SessionAnalysis } from '../data/analysisTypes';
import type { PageDefinition, TaskDefinition } from '../data/types';
import type { AttemptRef, CodedFeedback, Diagnosis, DiagnosisConfig, Evidence, ExcludedAttempt, Finding, FindingKind } from './types';

interface Usable { session_id: string; attempt: AttemptAnalysis; }

/** Median of finite values; Infinity participates in ordering (a never-hit target is slowest). */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Development cohort only. Test doubles are excluded unless the caller explicitly opts in for a
 * software check, in which case every downstream artefact is marked test_only.
 */
export function selectAttempts(analyses: SessionAnalysis[], page: PageDefinition, allowTestOnly = false): { usable: Usable[]; used: AttemptRef[]; excluded: ExcludedAttempt[]; testOnly: boolean } {
  const usable: Usable[] = []; const excluded: ExcludedAttempt[] = [];
  let testOnly = false;
  for (const analysis of analyses) for (const attempt of analysis.attempts) {
    const ref = { session_id: analysis.session_id, attempt_id: attempt.task.attempt_id, task_id: attempt.task.task_id };
    const reasons: string[] = [];
    if (analysis.page_id !== page.id) reasons.push('other-page');
    if (analysis.cohort !== 'development') reasons.push('not-development-cohort');
    if (analysis.version !== 'A') reasons.push('unsupported-version');
    if (!page.tasks.some(t => t.id === attempt.task.task_id)) reasons.push('unknown-task');
    const quality = attempt.quality.reasons.filter(reason => !(allowTestOnly && reason === 'test-only'));
    if (analysis.source === 'test-double' && !allowTestOnly) reasons.push('test-only');
    reasons.push(...quality.filter(reason => !reasons.includes(reason)));
    if (reasons.length) { excluded.push({ ...ref, reasons }); continue; }
    if (analysis.source === 'test-double') testOnly = true;
    usable.push({ session_id: analysis.session_id, attempt });
  }
  return { usable, used: usable.map(u => ({ session_id: u.session_id, attempt_id: u.attempt.task.attempt_id, task_id: u.attempt.task.task_id })), excluded, testOnly };
}

function evidence(metric: string, value: number | null, threshold: number, comparison: Evidence['comparison'], attempts: Usable[], note?: string): Evidence {
  return { metric, value: value !== null && Number.isFinite(value) ? value : null, threshold, comparison, n_attempts: attempts.length, session_ids: [...new Set(attempts.map(a => a.session_id))].sort(), ...(note ? { note } : {}) };
}

function finding(kind: FindingKind, task: TaskDefinition, competitor: string | null, items: Evidence[]): Finding {
  return { kind, task_id: task.id, target_aoi: task.targetAoi, competitor_aoi: competitor, evidence: items };
}

/** Rules fire only with enough attempts and a value beyond a configured, exported threshold. */
export function diagnose(analyses: SessionAnalysis[], page: PageDefinition, options: { feedback?: CodedFeedback[]; allowTestOnly?: boolean; config?: DiagnosisConfig } = {}): Diagnosis {
  const cfg = options.config ?? optimizerConfig.diagnosis;
  const { usable, used, excluded, testOnly } = selectAttempts(analyses, page, options.allowTestOnly);
  const findings: Finding[] = [];
  for (const task of page.tasks) {
    const attempts = usable.filter(u => u.attempt.task.task_id === task.id);
    if (attempts.length < cfg.min_attempts) continue;
    const target = (u: Usable) => u.attempt.aoi_metrics.find(m => m.aoi_id === task.targetAoi);
    const firstHits = attempts.map(u => target(u)?.first_hit_ms ?? Infinity);
    const missed = firstHits.filter(v => v === Infinity).length;
    const firstHit = median(firstHits)!;
    if (firstHit > cfg.slow_first_hit_ms) findings.push(finding('target-slow-discovery', task, null, [evidence('median_target_first_hit_ms', firstHit, cfg.slow_first_hit_ms, '>', attempts, missed ? `${missed} 次尝试未命中目标，按最慢计入中位数` : undefined)]));
    const shares = attempts.flatMap(u => { const share = target(u)?.first_3s.share; return share === null || share === undefined ? [] : [share]; });
    const share = median(shares);
    if (share !== null && shares.length >= cfg.min_attempts && share < cfg.min_target_share_3s) findings.push(finding('target-missed-early', task, null, [evidence('median_target_share_first_3s', share, cfg.min_target_share_3s, '<', attempts)]));
    const competitors = [...new Set(attempts.flatMap(u => u.attempt.aoi_metrics.filter(m => !m.is_target).map(m => m.aoi_id)))].sort().map(id => {
      const values = attempts.flatMap(u => { const v = u.attempt.aoi_metrics.find(m => m.aoi_id === id)?.first_3s.share; return v === null || v === undefined ? [] : [v]; });
      return { id, share: values.length >= cfg.min_attempts ? median(values) : null };
    }).filter((c): c is { id: string; share: number } => c.share !== null).sort((a, b) => b.share - a.share || (a.id < b.id ? -1 : 1));
    const top = competitors[0];
    if (top && top.share > cfg.max_competitor_share_3s) findings.push(finding('distractor-early-capture', task, top.id, [evidence(`median_${top.id}_share_first_3s`, top.share, cfg.max_competitor_share_3s, '>', attempts)]));
    const accuracy = attempts.filter(u => u.attempt.task.completed && u.attempt.task.correct).length / attempts.length;
    if (accuracy < cfg.min_accuracy) findings.push(finding('task-error', task, null, [evidence('accuracy_including_abandoned', accuracy, cfg.min_accuracy, '<', attempts)]));
    const sessions = new Set(attempts.map(a => a.session_id));
    const mentions = (options.feedback ?? []).filter(f => f.code === 'location-hard' && sessions.has(f.session_id) && (f.task_id === null || f.task_id === task.id));
    const mentionSessions = new Set(mentions.map(m => m.session_id)).size;
    if (mentionSessions >= cfg.min_feedback_mentions) findings.push(finding('feedback-location-hard', task, null, [evidence('coded_feedback_sessions', mentionSessions, cfg.min_feedback_mentions, '>=', attempts.filter(a => mentions.some(m => m.session_id === a.session_id)))]));
  }
  return { findings, used, excluded, test_only: testOnly };
}
