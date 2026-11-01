import { optimizerConfig } from '../../configs/optimizer';
import { layoutKeys } from '../data/layout';
import type { LayoutTokens, PageId } from '../data/types';
import { operations as defaultOperations } from './operations';
import type { Candidate, Finding, Operation, OptimizerConfig, TokenDomain } from './types';

export function stableKey(tokens: LayoutTokens): string {
  return JSON.stringify(layoutKeys.map(key => [key, tokens[key]]));
}

/** FNV-1a 32-bit; an identifier, not a security hash. */
export function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** R(v): per token, index distance normalised by domain span; categorical changes cost 1. */
export function editCost(base: LayoutTokens, tokens: LayoutTokens, domain: TokenDomain): number {
  let cost = 0;
  for (const key of layoutKeys) {
    if (base[key] === tokens[key]) continue;
    const values = domain[key] as readonly unknown[];
    cost += typeof base[key] === 'number' && values.length > 1 ? Math.abs(values.indexOf(tokens[key]) - values.indexOf(base[key])) / (values.length - 1) : 1;
  }
  return cost;
}

function combinations<T>(items: T[], size: number): T[][] {
  if (size === 0) return [[]];
  return items.flatMap((item, i) => combinations(items.slice(i + 1), size - 1).map(rest => [item, ...rest]));
}

/** Deterministic enumeration over the closed operation set; fewer and cheaper edits come first. */
export function generateCandidates(pageId: PageId, base: LayoutTokens, findings: Finding[], config: OptimizerConfig = optimizerConfig, operations: Operation[] = defaultOperations): Candidate[] {
  const applicable = operations.flatMap(op => {
    const refs = findings.flatMap((f, i) => op.addresses.includes(f.kind) && (op.when?.(f) ?? true) ? [i] : []);
    return refs.length ? [{ op, refs }] : [];
  });
  const baseKey = stableKey(base);
  const seen = new Map<string, Candidate>();
  for (let size = 1; size <= config.search.max_ops_per_candidate; size++) {
    for (const combo of combinations(applicable, size)) {
      const touched = combo.flatMap(c => c.op.tokens);
      if (new Set(touched).size !== touched.length) continue;
      let variants = [base];
      for (const { op } of combo) variants = variants.flatMap(v => op.apply(v, config.domain));
      for (const tokens of variants) {
        const key = stableKey(tokens);
        if (key === baseKey || seen.has(key)) continue;
        const refs = [...new Set(combo.flatMap(c => c.refs))].sort((a, b) => a - b);
        seen.set(key, { id: `cand-${shortHash(`${pageId}:${key}`)}`, page_id: pageId, tokens, operations: combo.map(c => c.op.id), finding_refs: refs,
          edit_cost: editCost(base, tokens, config.domain), rationale: combo.map(c => c.op.rationale(findings[c.refs[0]])) });
      }
    }
  }
  return [...seen.values()].sort((a, b) => a.operations.length - b.operations.length || a.edit_cost - b.edit_cost || (a.id < b.id ? -1 : 1)).slice(0, config.search.max_candidates);
}
