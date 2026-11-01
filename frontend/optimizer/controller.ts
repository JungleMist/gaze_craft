import { sha256 } from './bundle';
import type { CandidateBundle, Decision, FrozenVersion } from './types';

export type CandidateStatus = 'pending' | 'accepted' | 'rejected';
export interface ReviewState {
  bundle: CandidateBundle | null;
  bundleText: string;
  selected: string | null;
  decisions: Decision[];
  statuses: Record<string, CandidateStatus>;
  accepted: string | null;
  frozen: FrozenVersion | null;
}

function effective(decisions: Decision[]): Decision[] {
  const stack: Decision[] = [];
  for (const d of decisions) {
    if (d.action === 'undo') stack.pop(); else stack.push(d);
  }
  return stack;
}

/** Replays the append-only log; `undo` reverts the latest accept/reject that is not yet undone. */
export function replay(decisions: Decision[]): { statuses: Record<string, CandidateStatus>; accepted: string | null } {
  const statuses: Record<string, CandidateStatus> = {};
  let accepted: string | null = null;
  for (const d of effective(decisions)) {
    statuses[d.candidate_id] = d.action === 'accept' ? 'accepted' : 'rejected';
    if (d.action === 'accept') accepted = d.candidate_id;
    else if (accepted === d.candidate_id) accepted = null;
  }
  return { statuses, accepted };
}

const empty: ReviewState = { bundle: null, bundleText: '', selected: null, decisions: [], statuses: {}, accepted: null, frozen: null };

/** Single owner of review state; components only subscribe and call actions. */
export class ReviewController {
  private state: ReviewState = empty;
  private listeners = new Set<() => void>();
  constructor(private clock: () => Date = () => new Date()) {}
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<ReviewState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()); }

  load(bundle: CandidateBundle, text: string) {
    this.update({ ...empty, bundle, bundleText: text, selected: bundle.top[0] ?? bundle.candidates[0]?.id ?? null });
  }
  select(id: string) { if (this.state.bundle?.candidates.some(c => c.id === id)) this.update({ selected: id }); }

  private record(candidate_id: string, action: Decision['action'], reason: string) {
    const decisions = [...this.state.decisions, { candidate_id, action, reason, at: this.clock().toISOString() }];
    this.update({ decisions, ...replay(decisions), frozen: null });
  }
  accept(id: string, reason: string) {
    const candidate = this.state.bundle?.candidates.find(c => c.id === id);
    if (!candidate) throw new Error('候选不存在');
    if (!candidate.feasible) throw new Error('未通过硬约束的候选不能采纳');
    if (!reason.trim()) throw new Error('请填写采纳理由');
    if (this.state.accepted) throw new Error('已有采纳的候选；请先撤销后再采纳其他候选');
    this.record(id, 'accept', reason.trim());
  }
  reject(id: string, reason: string) {
    if (!this.state.bundle?.candidates.some(c => c.id === id)) throw new Error('候选不存在');
    if (!reason.trim()) throw new Error('请填写拒绝理由');
    this.record(id, 'reject', reason.trim());
  }
  undo(reason = '') {
    const target = effective(this.state.decisions).at(-1);
    if (!target) throw new Error('没有可撤销的决定');
    this.record(target.candidate_id, 'undo', reason.trim());
  }

  async freeze(): Promise<FrozenVersion> {
    const { bundle, accepted, decisions, bundleText } = this.state;
    if (!bundle || !accepted) throw new Error('请先采纳一个候选');
    const candidate = bundle.candidates.find(c => c.id === accepted)!;
    const frozen: FrozenVersion = { frozen_schema_version: '1.0', test_only: bundle.test_only, page_id: bundle.page_id, version: bundle.base_version === 'A' ? 'B' : 'C',
      derived_from: bundle.base_version, tokens: { ...candidate.tokens }, candidate_id: candidate.id, bundle_sha256: await sha256(bundleText), decisions: structuredClone(decisions), frozen_at: this.clock().toISOString() };
    if (this.state.bundle !== bundle) throw new Error('候选文件已更换，冻结已取消');
    this.update({ frozen });
    return frozen;
  }
  clear() { this.update(empty); }
}

export const review = new ReviewController();
