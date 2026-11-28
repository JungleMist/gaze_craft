import type { AttemptAnalysis, HeatmapGrid, SessionAnalysis } from './analysisTypes';
import { heatColor } from './heatmap';
import { casePageLabels } from './types';

export const windowLabels = { all: '全程', '1s': '首 1 秒', '3s': '首 3 秒' };

/** One renderer for the visible figure and the downloaded, fully labelled PNG. */
export function drawHeatmap(canvas: HTMLCanvasElement, grid: HeatmapGrid, attempt: AttemptAnalysis, snapshotIndex: number | null, analysis: SessionAnalysis): void {
  const margin = 64; const top = 150; const bottom = 130;
  const scale = Math.min(1000 / grid.bounds.width, 1500 / grid.bounds.height);
  const plotWidth = Math.max(1, Math.round(grid.bounds.width * scale)); const plotHeight = Math.max(1, Math.round(grid.bounds.height * scale));
  canvas.width = plotWidth + margin * 2; canvas.height = plotHeight + top + bottom;
  const context = canvas.getContext('2d'); if (!context) return;
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#183333'; context.font = 'bold 20px sans-serif';
  context.fillText(analysis.source === 'test-double' ? 'TEST ONLY · 测试凝视分布' : '采集凝视分布', 20, 30);
  context.font = '13px sans-serif';
  context.fillText(`来源 ${analysis.source} · ${analysis.page_id} / ${analysis.version} · ${windowLabels[grid.window]}${grid.case_page ? ` · ${casePageLabels[grid.case_page]}` : ''}`, 20, 54);
  context.fillText(`会话 ${analysis.session_id}`, 20, 77, canvas.width - 40);
  context.fillText(`尝试 ${attempt.task.attempt_id} · ${attempt.task.task_id}`, 20, 99, canvas.width - 40);
  const snapshot = attempt.snapshots.find(s => s.raw_index === snapshotIndex)?.snapshot;
  context.fillText(`轮廓快照 ${snapshot ? `${snapshot.t_ms.toFixed(1)} ms` : '不可用'} · ${attempt.quality.eligible_for_comparison ? '达到开发质量门槛' : '质量受限 / 仅供检查'}`, 20, 121, canvas.width - 40);
  context.fillStyle = '#f3f6f6'; context.fillRect(margin, top, plotWidth, plotHeight);
  // Render cells at their physical CSS-pixel size, including a partial last cell.
  const layer = document.createElement('canvas'); layer.width = grid.columns; layer.height = grid.rows;
  const layerContext = layer.getContext('2d');
  if (layerContext) {
    const pixels = layerContext.createImageData(grid.columns, grid.rows);
    grid.values.forEach((value, i) => pixels.data.set(heatColor(value / (grid.step_px ** 2), grid.color_max_density), i * 4));
    layerContext.putImageData(pixels, 0, 0);
    context.save(); context.beginPath(); context.rect(margin, top, plotWidth, plotHeight); context.clip();
    context.imageSmoothingEnabled = false;
    context.drawImage(layer, margin, top, grid.columns * grid.step_px * scale, grid.rows * grid.step_px * scale);
    context.restore();
  }
  context.strokeStyle = '#526969'; context.lineWidth = 1; context.strokeRect(margin, top, plotWidth, plotHeight);
  context.font = '12px monospace'; context.fillStyle = '#526969';
  for (let i = 0; i <= 4; i++) {
    const x = margin + plotWidth * i / 4; const y = top + plotHeight * i / 4;
    context.fillText(`${Math.round(grid.bounds.width * i / 4)}`, Math.min(x, canvas.width - 48), top - 10);
    context.fillText(`${Math.round(grid.bounds.height * i / 4)}`, 4, y + 4);
  }
  context.save(); context.beginPath(); context.rect(margin, top, plotWidth, plotHeight); context.clip();
  for (const element of snapshot?.elements ?? []) {
    const x = margin + (element.x + snapshot!.scroll_x) * scale; const y = top + (element.y + snapshot!.scroll_y) * scale;
    const target = element.id === attempt.task.target_aoi;
    context.strokeStyle = target ? '#a32936' : '#183333'; context.lineWidth = target ? 2 : 1;
    context.setLineDash(target ? [] : [4, 3]); context.strokeRect(x, y, element.width * scale, element.height * scale);
    const label = `${target ? '目标 ' : ''}${element.id}`;
    context.font = '12px sans-serif'; const labelWidth = context.measureText(label).width + 6;
    context.fillStyle = '#ffffff'; context.fillRect(x + 1, y + 1, labelWidth, 17);
    context.fillStyle = '#183333'; context.fillText(label, x + 4, y + 14);
  }
  context.restore(); context.setLineDash([]);
  const legendY = top + plotHeight + 24;
  for (let x = 0; x < 180; x++) {
    const [r, g, b] = heatColor(x / 179 * grid.color_max_density, grid.color_max_density);
    context.fillStyle = `rgb(${r},${g},${b})`; context.fillRect(20 + x, legendY, 1, 14);
  }
  context.fillStyle = '#526969'; context.font = '12px sans-serif';
  context.fillText(`0 → ${grid.color_max_density} / CSS px²（固定密度色阶）`, 20, legendY + 33, canvas.width - 40);
  context.fillText(`σ=${grid.sigma_px}px · 半径=${grid.kernel_radius_sigma}σ · 网格=${grid.step_px.toFixed(2)}px · 总和归一化=1`, 20, legendY + 55, canvas.width - 40);
  context.fillText(`有效权重 ${(grid.total_weight_ms / 1000).toFixed(3)}s · 文档 CSS 坐标 · AOI 独占归属 · 非 fixation`, 20, legendY + 77, canvas.width - 40);
  if (!grid.total_weight_ms) { context.fillStyle = '#183333'; context.font = '18px sans-serif'; context.fillText('此时间窗口没有可加权的有效凝视数据', margin + 12, top + 50, plotWidth - 24); }
}
