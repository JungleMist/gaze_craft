import { describe, expect, it } from 'vitest';
import { calibrationPositions, validationPositions } from '../configs/capture';
import { fitPersonalMapping, project } from '../frontend/gaze/webeyetrack/personalMapping';

describe('personal calibration from nine target locations', () => {
  for (const informative of ['embedding', 'modelPog'] as const) {
    it(`recovers unseen gaze locations when only ${informative} carries position`, () => {
      function frame(x: number, y: number) {
        return { modelPog: [0, 0], embedding: [1, 1], [informative]: [x + y, x - y] };
      }
      const samples = calibrationPositions.flatMap(([x, y]) => Array.from({ length: 5 }, () => ({
        ...frame(x, y), target: [x - 0.5, y - 0.5] as [number, number],
      })));
      const mapping = fitPersonalMapping(samples, [1366, 768]);
      expect(mapping.signal).toBe(informative);
      for (const [x, y] of validationPositions) {
        const [px, py] = project(mapping, frame(x, y));
        expect(Math.hypot((px + 0.5 - x) * 1366, (py + 0.5 - y) * 768)).toBeLessThan(10);
      }
    });
  }
});
