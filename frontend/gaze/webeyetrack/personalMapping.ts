import { Matrix, solve } from 'ml-matrix';

type Signal = 'modelPog' | 'embedding';
export interface MappingSample {
  embedding: number[];
  modelPog: number[];
  target: [number, number];
}
interface Readout {
  signal: Signal;
  center: number[];
  targetCenter: number[];
  weights: number[][];
}

export function project(mapping: Readout, frame: Pick<MappingSample, Signal>): number[] {
  const result = [...mapping.targetCenter];
  frame[mapping.signal].forEach((value, i) => {
    const delta = value - mapping.center[i];
    result[0] += delta * mapping.weights[i][0];
    result[1] += delta * mapping.weights[i][1];
  });
  return result;
}

function fit(samples: MappingSample[], signal: Signal): Readout {
  const x = new Matrix(samples.map(sample => sample[signal]));
  const y = new Matrix(samples.map(sample => sample.target));
  const center = x.mean('column');
  const targetCenter = y.mean('column');
  x.subRowVector(center);
  y.subRowVector(targetCenter);
  // The dual system is at most 45 x 45 even for the 512-feature encoder.
  const gram = x.mmul(x.transpose());
  const ridge = Math.max(1e-9, gram.trace() / samples.length * (signal === 'embedding' ? 0.1 : 0.001));
  for (let i = 0; i < gram.rows; i++) gram.set(i, i, gram.get(i, i) + ridge);
  const weights = x.transpose().mmul(solve(gram, y)).to2DArray();
  return { signal, center, targetCenter, weights };
}

export function fitPersonalMapping(samples: MappingSample[], viewport: [number, number]): Readout {
  const positions = new Set(samples.map(sample => sample.target.join(',')));
  if (positions.size < 9) throw new Error('需要覆盖九个校准位置的有效样本。');
  function heldOutError(signal: Signal): number {
    let error = 0;
    for (const position of positions) {
      const training = samples.filter(sample => sample.target.join(',') !== position);
      const mapping = fit(training, signal);
      for (const sample of samples) {
        if (sample.target.join(',') !== position) continue;
        const [x, y] = project(mapping, sample);
        error += Math.hypot((x - sample.target[0]) * viewport[0], (y - sample.target[1]) * viewport[1]);
      }
    }
    return error;
  }
  const signal = heldOutError('embedding') < heldOutError('modelPog') ? 'embedding' : 'modelPog';
  return fit(samples, signal);
}
