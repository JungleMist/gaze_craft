import type { Page } from '@playwright/test';
import type { DepthPrior, Measurement, SaliencyGrid, TilePlan, TilingConfig } from '../../frontend/optimizer/types';
import type { RgbImage, SaliencyModel } from './baseline';
import { MODEL_HEIGHT, MODEL_WIDTH, mergeTiles, planTiles } from './tiling';

/**
 * Screenshots one tile's real content (document clip, DPR 1), then letterboxes it at the bottom
 * with the page background and resamples to 320×240 on a canvas in a blank page. Tiles are
 * already 4:3, so there is no anisotropic stretch beyond rounding (`aspect_error`).
 */
async function tileImages(page: Page, plan: TilePlan, background: string): Promise<RgbImage[]> {
  const scratch = await page.context().newPage();
  try {
    const images: RgbImage[] = [];
    for (const tile of plan.tiles) {
      const png = await page.screenshot({ clip: { x: 0, y: tile.y, width: tile.width, height: tile.content_height }, fullPage: true, animations: 'disabled', caret: 'hide', type: 'png' });
      const raw = await scratch.evaluate(async ({ b64, tile, background, w, h }) => {
        const image = new Image(); image.src = `data:image/png;base64,${b64}`; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
        const context = canvas.getContext('2d')!;
        context.fillStyle = background; context.fillRect(0, 0, w, h);
        context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, image.width, image.height, 0, 0, w, h * tile.content_height / tile.height);
        const rgba = context.getImageData(0, 0, w, h).data;
        let out = '';
        for (let i = 0; i < rgba.length; i += 4) out += String.fromCharCode(rgba[i], rgba[i + 1], rgba[i + 2]);
        return btoa(out);
      }, { b64: png.toString('base64'), tile, background, w: MODEL_WIDTH, h: MODEL_HEIGHT });
      images.push({ width: MODEL_WIDTH, height: MODEL_HEIGHT, data: new Uint8Array(Buffer.from(raw, 'base64')) });
    }
    return images;
  } finally { await scratch.close(); }
}

/** Long page → 4:3 tiles → per-tile prediction → feathered merge on the analysis grid. */
export async function predictRegion(model: SaliencyModel, page: Page, m: Measurement, region: 'viewport' | 'full-page', tiling: TilingConfig, stepPx: number): Promise<SaliencyGrid> {
  const regionHeight = region === 'viewport' ? Math.min(m.viewport[1], m.document[1]) : m.document[1];
  const plan = planTiles(m.document[0], regionHeight, tiling);
  const images = await tileImages(page, plan, m.background);
  const outputs: Float32Array[] = [];
  for (const image of images) outputs.push(await model.predict(image));
  const prior: DepthPrior = region === 'viewport' ? { kind: 'none' } : tiling.depth_prior;
  const grid = mergeTiles(plan, outputs, stepPx, m.viewport[1], prior);
  return { source: model.provenance.variant === 'heuristic' ? 'baseline' : 'model', model: model.provenance, region, tile_plan: plan, depth_prior: prior, ...grid };
}
