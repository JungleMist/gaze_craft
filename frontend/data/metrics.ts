import type { CaptureConfig, GazeSample, ValidationPoint, ValidationResult } from './types';
export function normalizeAnswer(value: string) { return value.normalize('NFKC').toLowerCase().replace(/\s/g, '').replace(/[–—~～至]/g, '-').replace(/：/g, ':'); }
export function isCorrect(answer: string, accepted: string[]) { return accepted.some(value => normalizeAnswer(value) === normalizeAnswer(answer)); }
export function classifyGaze(data: { x: number; y: number } | null, width: number, height: number): Pick<GazeSample, 'x' | 'y' | 'valid' | 'invalid_reason'> {
  if (!data) return { x: null, y: null, valid: false, invalid_reason: 'tracking-lost' };
  if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) return { x: Number.isFinite(data.x) ? data.x : null, y: Number.isFinite(data.y) ? data.y : null, valid: false, invalid_reason: 'non-finite' };
  const valid = data.x >= 0 && data.y >= 0 && data.x < width && data.y < height;
  return { x: data.x, y: data.y, valid, invalid_reason: valid ? null : 'out-of-bounds' };
}
export function toDocumentPoint(x: number, y: number, scrollX: number, scrollY: number) { return { x: x + scrollX, y: y + scrollY }; }
export function validRatio(samples: Pick<GazeSample, 'valid'>[]) { return samples.length ? samples.filter(s => s.valid).length / samples.length : 0; }
export function validationPoint(x: number, y: number, samples: GazeSample[]): ValidationPoint {
  const valid = samples.filter(s => s.valid && s.x !== null && s.y !== null);
  return { x, y, sample_count: samples.length, valid_count: valid.length, error_px: valid.length ? valid.reduce((sum, s) => sum + Math.hypot(s.x! - x, s.y! - y), 0) / valid.length : null };
}
export function evaluateValidation(points: ValidationPoint[], config: CaptureConfig, start: number, end: number): ValidationResult {
  const count = points.reduce((n, p) => n + p.sample_count, 0);
  const valid = points.reduce((n, p) => n + p.valid_count, 0);
  const error = valid ? points.reduce((n, p) => n + (p.error_px ?? 0) * p.valid_count, 0) / valid : null;
  const ratio = count ? valid / count : 0;
  return { started_at_ms: start, ended_at_ms: end, error_px: error, valid_ratio: ratio, points,
    passed: points.length === 5 && points.every(p => p.valid_count >= config.minValidationSamplesPerPoint) && error !== null && error <= config.maxErrorPx && ratio >= config.minValidRatio };
}
export function activeDuration(start: number, end: number, paused: number) { return Math.max(0, end - start - paused); }
