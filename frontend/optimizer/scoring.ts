import { optimizerConfig } from '../../configs/optimizer';
import type { PageDefinition } from '../data/types';
import type { Box, CandidateScore, EvaluatedCandidate, OptimizerConfig, SaliencyGrid, TaskScore } from './types';

/**
 * Exclusive attribution, matching analysis.ts: each cell centre belongs to the smallest containing
 * box (ties by id); left/top inclusive, right/bottom exclusive. Unassigned mass is reported too.
 */
export function exclusiveMass(grid: SaliencyGrid, boxes: Box[]): { mass: Record<string, number>; unassigned: number } {
  const ordered = [...boxes].sort((a, b) => a.width * a.height - b.width * b.height || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const mass: Record<string, number> = Object.fromEntries(boxes.map(b => [b.id, 0]));
  let unassigned = 0;
  for (let row = 0; row < grid.rows; row++) {
    const y = (row + 0.5) * grid.step_px;
    for (let column = 0; column < grid.columns; column++) {
      const value = grid.values[row * grid.columns + column];
      if (!value) continue;
      const x = (column + 0.5) * grid.step_px;
      const hit = ordered.find(b => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height);
      if (hit) mass[hit.id] += value; else unassigned += value;
    }
  }
  return { mass, unassigned };
}

function taskScores(grid: SaliencyGrid, boxes: Box[], page: PageDefinition, documentWidth: number): TaskScore[] {
  const { mass } = exclusiveMass(grid, boxes);
  const regionArea = documentWidth * grid.tile_plan.region_height;
  return page.tasks.map(task => {
    const box = boxes.find(b => b.id === task.targetAoi);
    const visible = box ? Math.max(0, Math.min(box.y + box.height, grid.tile_plan.region_height) - box.y) * box.width : 0;
    const attention = mass[task.targetAoi] ?? 0;
    const area_fraction = regionArea > 0 ? visible / regionArea : 0;
    return { task_id: task.id, target_aoi: task.targetAoi, attention, area_fraction, area_normalized: area_fraction > 0 ? attention / area_fraction : null };
  });
}

/** J(v) = Σ_t w_t·A_t(v) − λ1·D(v) − λ2·R(v), on a sum-one predicted distribution. */
export function scoreCandidate(grid: SaliencyGrid, boxes: Box[], page: PageDefinition, documentWidth: number, editCost: number, firstGlance: SaliencyGrid | null = null, config: OptimizerConfig = optimizerConfig): CandidateScore {
  const tasks = taskScores(grid, boxes, page, documentWidth);
  const { mass } = exclusiveMass(grid, boxes);
  const distraction = config.weights.distractor_aois.reduce((sum, id) => sum + (mass[id] ?? 0), 0);
  const objective = tasks.reduce((sum, t) => sum + (config.weights.task[t.task_id] ?? 1) * t.attention, 0) - config.weights.lambda_distraction * distraction - config.weights.lambda_edit * editCost;
  return { tasks, distraction, edit_cost: editCost, objective, first_glance: firstGlance ? taskScores(firstGlance, boxes, page, documentWidth) : null };
}

/** Feasible, scored candidates by J; the first k prefer distinct leading operations. */
export function rankTopK(candidates: EvaluatedCandidate[], k: number): string[] {
  const ranked = candidates.filter(c => c.feasible && c.score).sort((a, b) => b.score!.objective - a.score!.objective || a.edit_cost - b.edit_cost || (a.id < b.id ? -1 : 1));
  const picked: EvaluatedCandidate[] = [];
  const leads = new Set<string>();
  for (const c of ranked) if (picked.length < k && !leads.has(c.operations[0])) { picked.push(c); leads.add(c.operations[0]); }
  for (const c of ranked) if (picked.length < k && !picked.includes(c)) picked.push(c);
  return picked.map(c => c.id);
}
