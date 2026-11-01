import { describe, expect, it } from 'vitest';
import { baselineModel, heuristicSaliency, toNchw } from '../backend/saliency/baseline';
import { featherWeight, MODEL_HEIGHT, MODEL_WIDTH, mergeTiles, planTiles } from '../backend/saliency/tiling';
import type { TilingConfig } from '../frontend/optimizer/types';

const cfg: TilingConfig = { overlap: 0.25, min_overlap: 0.1, max_tiles: 16, depth_prior: { kind: 'none' } };
const constant = (value = 1) => new Float32Array(MODEL_WIDTH * MODEL_HEIGHT).fill(value);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('planTiles', () => {
  it('pads a short region into one exact 4:3 tile', () => {
    const plan = planTiles(1366, 768, cfg);
    expect(plan.tiles).toEqual([{ index: 0, y: 0, width: 1366, height: 1025, content_height: 768 }]);
    expect(plan.aspect_error).toBeLessThanOrEqual(0.5 / 1366);
  });
  it('covers a long page with bottom-aligned overlapping tiles', () => {
    const plan = planTiles(1366, 2400, cfg);
    expect(plan.tiles.map(t => t.y)).toEqual([0, 769, 1375]);
    expect(plan.tiles.at(-1)!.y + plan.tiles.at(-1)!.content_height).toBe(2400);
    for (let i = 1; i < plan.tiles.length; i++) expect(plan.tiles[i].y).toBeLessThan(plan.tiles[i - 1].y + plan.tile_height);
    expect(planTiles(390, 3000, cfg).tiles).toHaveLength(14);
  });
  it('lowers overlap before refusing to drop page regions', () => {
    expect(planTiles(390, 3000, { ...cfg, max_tiles: 13 }).overlap).toBeLessThan(0.25);
    expect(() => planTiles(390, 30000, cfg)).toThrow(/超过 16/);
    expect(() => planTiles(0, 100, cfg)).toThrow();
    expect(() => planTiles(100, 100, { ...cfg, overlap: 0.6 })).toThrow();
  });
});

describe('mergeTiles', () => {
  it('feather weights form a partition of unity inside overlaps', () => {
    const plan = planTiles(1366, 2400, cfg);
    for (const y of [10, 800, 1000, 1400, 1790, 2390]) {
      const weights = plan.tiles.map((_, i) => featherWeight(plan, i, y));
      expect(weights.some(w => w > 0)).toBe(true);
      const overlapping = plan.tiles.filter(t => y >= t.y && y < t.y + t.content_height).length;
      if (overlapping === 2) expect(sum(weights)).toBeCloseTo(1, 6);
    }
  });
  it('maps constant input to a seam-free constant, sum-one grid', () => {
    const plan = planTiles(1366, 2400, cfg);
    const grid = mergeTiles(plan, plan.tiles.map(() => constant()), 8, 768, { kind: 'none' });
    expect(grid.columns).toBe(Math.ceil(1366 / 8)); expect(grid.rows).toBe(300);
    expect(sum(grid.values)).toBeCloseTo(1, 9);
    const first = grid.values[0];
    for (const v of grid.values) expect(v).toBeCloseTo(first, 12);
  });
  it('masks padding and equals direct upsampling for a single tile', () => {
    const plan = planTiles(1366, 768, cfg);
    const map = new Float32Array(MODEL_WIDTH * MODEL_HEIGHT);
    for (let y = 0; y < MODEL_HEIGHT; y++) for (let x = 0; x < MODEL_WIDTH; x++) map[y * MODEL_WIDTH + x] = y < 120 ? 1 : 3;
    const grid = mergeTiles(plan, [map], 8, 768, { kind: 'none' });
    expect(grid.rows).toBe(96);
    expect(sum(grid.values)).toBeCloseTo(1, 9);
    // Row 0 lies in the top half of the model map, the last row (y≈764 of a 1025 tile) in the bottom half.
    expect(grid.values.at(-1)! / grid.values[0]).toBeCloseTo(3, 6);
  });
  it('applies the exponential depth prior monotonically', () => {
    const plan = planTiles(1366, 2400, cfg);
    const grid = mergeTiles(plan, plan.tiles.map(() => constant()), 8, 768, { kind: 'exponential', tau_viewports: 1.5 });
    const rowMass = (r: number) => sum(grid.values.slice(r * grid.columns, (r + 1) * grid.columns));
    for (let r = 1; r < grid.rows; r++) expect(rowMass(r)).toBeLessThan(rowMass(r - 1));
    expect(sum(grid.values)).toBeCloseTo(1, 9);
  });
  it('rejects outputs that do not match the plan', () => {
    const plan = planTiles(1366, 2400, cfg);
    expect(() => mergeTiles(plan, [constant()], 8, 768, { kind: 'none' })).toThrow();
    expect(() => mergeTiles(planTiles(1366, 700, cfg), [new Float32Array(10)], 8, 768, { kind: 'none' })).toThrow();
  });
});

describe('saliency inputs', () => {
  const image = { width: MODEL_WIDTH, height: MODEL_HEIGHT, data: new Uint8Array(MODEL_WIDTH * MODEL_HEIGHT * 3) };
  image.data.set([10, 20, 30], 0); image.data.set([40, 50, 60], 3);
  it('converts HWC uint8 to CHW float32 without rescaling', () => {
    const tensor = toNchw(image);
    const plane = MODEL_WIDTH * MODEL_HEIGHT;
    expect(tensor).toHaveLength(plane * 3);
    expect([tensor[0], tensor[plane], tensor[2 * plane], tensor[1], tensor[plane + 1]]).toEqual([10, 20, 30, 40, 50]);
  });
  it('labels the heuristic baseline and favours local contrast', async () => {
    expect(baselineModel.provenance.variant).toBe('heuristic');
    const blank = { ...image, data: new Uint8Array(image.data.length).fill(255) };
    for (let y = 100; y < 140; y++) for (let x = 30; x < 70; x++) blank.data.set([0, 0, 0], (y * MODEL_WIDTH + x) * 3);
    const map = await baselineModel.predict(blank);
    expect(map).toHaveLength(MODEL_WIDTH * MODEL_HEIGHT);
    const at = (x: number, y: number) => map[y * MODEL_WIDTH + x];
    expect(at(30, 120)).toBeGreaterThan(at(250, 120));
    expect(() => heuristicSaliency({ width: 10, height: 10, data: new Uint8Array(300) })).toThrow();
  });
});
