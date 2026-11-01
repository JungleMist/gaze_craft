import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { ModelProvenance } from '../../frontend/optimizer/types';
import { toNchw, type SaliencyModel } from './baseline';
import { MODEL_HEIGHT, MODEL_WIDTH } from './tiling';

/** Minimal surface of onnxruntime-node used here; the package is an optional, user-installed dependency. */
interface OrtTensor { data: unknown; dims: readonly number[]; }
interface OrtModule {
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => OrtTensor;
  InferenceSession: { create(model: Uint8Array): Promise<{ inputNames: readonly string[]; outputNames: readonly string[]; run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>> }> };
}

/** The only module that touches onnxruntime. */
export async function loadFoveacast(path: string, variant: '1s' | '3s' | '7s'): Promise<SaliencyModel> {
  const name = 'onnxruntime-node';
  let ort: OrtModule;
  try { ort = await import(/* @vite-ignore */ name) as OrtModule; } catch { throw new Error('未安装 onnxruntime-node；运行 npm i -D onnxruntime-node 后重试，或不传 --model 使用启发式基线'); }
  const bytes = new Uint8Array(await readFile(path));
  const session = await ort.InferenceSession.create(bytes);
  const input = session.inputNames.includes('input') ? 'input' : session.inputNames[0];
  const output = session.outputNames.includes('output') ? 'output' : session.outputNames[0];
  const provenance: ModelProvenance = { name: 'foveacast-msi-net-ueyes', variant, precision: /fp16/i.test(path) ? 'fp16' : /int8/i.test(path) ? 'int8' : 'unspecified',
    sha256: createHash('sha256').update(bytes).digest('hex'), license: 'code MIT; weights CC BY 4.0 (UEyes, cite Jiang et al. 2023)' };
  return { provenance, async predict(image) {
    if (image.width !== MODEL_WIDTH || image.height !== MODEL_HEIGHT) throw new Error('模型输入必须是 320×240');
    const result = await session.run({ [input]: new ort.Tensor('float32', toNchw(image), [1, 3, MODEL_HEIGHT, MODEL_WIDTH]) });
    const tensor = result[output];
    const data = tensor.data instanceof Float32Array ? tensor.data : Float32Array.from(tensor.data as ArrayLike<number>);
    if (data.length !== MODEL_WIDTH * MODEL_HEIGHT) throw new Error(`模型输出尺寸 ${tensor.dims.join('×')} 不是 1×1×240×320`);
    return data;
  } };
}
