import type { DepthPrior, Tile, TilePlan, TilingConfig } from '../../frontend/optimizer/types';

export const MODEL_WIDTH = 320;
export const MODEL_HEIGHT = 240;

/**
 * Full-width 4:3 tiles over [0, regionHeight). Tiles overlap by `overlap`; the last tile is
 * bottom-aligned, so only a region shorter than one tile needs background padding.
 */
export function planTiles(width: number, regionHeight: number, cfg: TilingConfig): TilePlan {
  if (!(width > 0) || !(regionHeight > 0) || !Number.isFinite(width) || !Number.isFinite(regionHeight)) throw new Error('分块区域尺寸无效');
  if (!(cfg.overlap >= cfg.min_overlap) || cfg.min_overlap < 0 || cfg.overlap >= 0.5 || cfg.max_tiles < 1) throw new Error('分块配置无效：要求 0 ≤ min_overlap ≤ overlap < 0.5');
  const tileHeight = Math.max(1, Math.round(width * MODEL_HEIGHT / MODEL_WIDTH));
  const aspect_error = Math.abs(tileHeight / width - MODEL_HEIGHT / MODEL_WIDTH);
  if (regionHeight <= tileHeight) {
    return { region_height: regionHeight, tile_width: width, tile_height: tileHeight, stride: tileHeight, overlap: 0, aspect_error,
      tiles: [{ index: 0, y: 0, width, height: tileHeight, content_height: regionHeight }] };
  }
  for (let overlap = cfg.overlap; overlap >= cfg.min_overlap - 1e-9; overlap = Math.round((overlap - 0.05) * 100) / 100) {
    const stride = Math.max(1, Math.round(tileHeight * (1 - overlap)));
    const count = Math.ceil((regionHeight - tileHeight) / stride) + 1;
    if (count > cfg.max_tiles) continue;
    const tiles: Tile[] = Array.from({ length: count }, (_, index) => ({ index, y: Math.min(index * stride, regionHeight - tileHeight), width, height: tileHeight, content_height: tileHeight }));
    return { region_height: regionHeight, tile_width: width, tile_height: tileHeight, stride, overlap, aspect_error, tiles };
  }
  throw new Error(`区域高度 ${regionHeight}px 需要超过 ${cfg.max_tiles} 个 4:3 分块；拒绝跳过页面区域`);
}

/**
 * Blend weight of a tile at document y: 1 in its interior, ramping linearly to 0 across each edge
 * it shares with an overlapping neighbour. Edges at the region boundary are not feathered.
 */
export function featherWeight(plan: TilePlan, index: number, y: number): number {
  const tile = plan.tiles[index];
  const end = tile.y + tile.content_height;
  if (y < tile.y || y >= end) return 0;
  let weight = 1;
  const above = plan.tiles[index - 1];
  if (above && above.y + above.content_height > tile.y) weight = Math.min(weight, (y - tile.y + 0.5) / (above.y + above.content_height - tile.y));
  const below = plan.tiles[index + 1];
  if (below && below.y < end) weight = Math.min(weight, (end - y - 0.5) / (end - below.y));
  return Math.max(weight, 1e-6);
}

export function depthWeight(prior: DepthPrior, y: number, viewportHeight: number): number {
  return prior.kind === 'none' ? 1 : Math.exp(-y / (prior.tau_viewports * viewportHeight));
}

/** Bilinear sample of a MODEL_HEIGHT×MODEL_WIDTH map at continuous pixel-centre coordinates. */
function sample(map: Float32Array | number[], u: number, v: number): number {
  const x = Math.min(MODEL_WIDTH - 1, Math.max(0, u)); const y = Math.min(MODEL_HEIGHT - 1, Math.max(0, v));
  const x0 = Math.floor(x); const y0 = Math.floor(y); const x1 = Math.min(MODEL_WIDTH - 1, x0 + 1); const y1 = Math.min(MODEL_HEIGHT - 1, y0 + 1);
  const fx = x - x0; const fy = y - y0;
  const at = (xx: number, yy: number) => map[yy * MODEL_WIDTH + xx];
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

export interface MergedGrid { columns: number; rows: number; step_px: number; values: number[]; }

/**
 * Each tile is upsampled to document cells and normalised to unit mass over its real content
 * (padding masked), blended with feather weights (a partition of unity), multiplied by the depth
 * prior, then normalised to sum one over the region.
 */
export function mergeTiles(plan: TilePlan, outputs: (Float32Array | number[])[], stepPx: number, viewportHeight: number, prior: DepthPrior): MergedGrid {
  if (outputs.length !== plan.tiles.length) throw new Error('分块输出数量与方案不一致');
  if (outputs.some(o => o.length !== MODEL_WIDTH * MODEL_HEIGHT)) throw new Error(`每块输出必须是 ${MODEL_HEIGHT}×${MODEL_WIDTH}`);
  const columns = Math.ceil(plan.tile_width / stepPx); const rows = Math.ceil(plan.region_height / stepPx);
  const perTile = plan.tiles.map((tile, i) => {
    const cells = new Float64Array(columns * rows);
    let total = 0;
    for (let row = 0; row < rows; row++) {
      const y = Math.min((row + 0.5) * stepPx, plan.region_height - 0.5);
      if (y < tile.y || y >= tile.y + tile.content_height) continue;
      const v = (y - tile.y) / tile.height * MODEL_HEIGHT - 0.5;
      for (let column = 0; column < columns; column++) {
        const x = Math.min((column + 0.5) * stepPx, plan.tile_width - 0.5);
        const value = Math.max(0, sample(outputs[i], x / tile.width * MODEL_WIDTH - 0.5, v));
        cells[row * columns + column] = value; total += value;
      }
    }
    if (total > 0) for (let c = 0; c < cells.length; c++) cells[c] /= total;
    return cells;
  });
  const values = new Array<number>(columns * rows).fill(0);
  let sum = 0;
  for (let row = 0; row < rows; row++) {
    const y = Math.min((row + 0.5) * stepPx, plan.region_height - 0.5);
    const weights = plan.tiles.map((_, i) => featherWeight(plan, i, y));
    const norm = weights.reduce((a, b) => a + b, 0);
    if (!norm) continue;
    const depth = depthWeight(prior, y, viewportHeight);
    for (let column = 0; column < columns; column++) {
      let value = 0;
      for (let i = 0; i < weights.length; i++) if (weights[i]) value += weights[i] * perTile[i][row * columns + column];
      value = value / norm * depth;
      values[row * columns + column] = value; sum += value;
    }
  }
  if (sum > 0) for (let c = 0; c < values.length; c++) values[c] /= sum;
  return { columns, rows, step_px: stepPx, values };
}
