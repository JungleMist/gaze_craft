import type { CaptureConfig } from '../frontend/data/types';
// Pilot defaults, not validated accuracy guarantees. Freeze before independent evaluation.
export const captureConfig: CaptureConfig = {
  calibrationClicks: 5, validationDurationMs: 2000, validationSettleMs: 500,
  maxErrorPx: 150, minValidRatio: 0.7, minValidationSamplesPerPoint: 5,
};
export const calibrationPositions = [[0.1, 0.12], [0.5, 0.12], [0.9, 0.12], [0.1, 0.5], [0.5, 0.5], [0.9, 0.5], [0.1, 0.86], [0.5, 0.86], [0.9, 0.86]] as const;
export const validationPositions = [[0.25, 0.3], [0.75, 0.3], [0.5, 0.5], [0.25, 0.7], [0.75, 0.7]] as const;
