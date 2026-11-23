import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import * as ort from 'onnxruntime-node';
import type { ModelProvenance } from '../../frontend/optimizer/types';
import { toNchw, type SaliencyModel } from './baseline';
import { MODEL_HEIGHT, MODEL_WIDTH } from './tiling';

/** The only module that touches onnxruntime. */
export async function loadFoveacast(path: string, variant: '1s' | '3s' | '7s'): Promise<SaliencyModel> {
  const bytes = new Uint8Array(await readFile(path).catch(() => { throw new Error('无法读取模型 ' + path + '，请运行 npm run model:setup'); }));
  const session = await ort.InferenceSession.create(bytes);
  const input = session.inputNames.includes('input') ? 'input' : session.inputNames[0];
  const output = session.outputNames.includes('output') ? 'output' : session.outputNames[0];
  const provenance: ModelProvenance = { name: 'foveacast-msi-net-ueyes', variant, precision: /fp16/i.test(path) ? 'fp16' : /int8/i.test(path) ? 'int8' : 'unspecified',
    sha256: createHash('sha256').update(bytes).digest('hex'), license: 'code MIT; weights CC BY 4.0 (UEyes, cite Jiang et al. 2023)' };
  return { provenance, close: () => session.release(), async predict(image) {
    if (image.width !== MODEL_WIDTH || image.height !== MODEL_HEIGHT) throw new Error('模型输入必须是 320×240');
    const result = await session.run({ [input]: new ort.Tensor('float32', toNchw(image), [1, 3, MODEL_HEIGHT, MODEL_WIDTH]) });
    const tensor = result[output];
    const data = tensor.data instanceof Float32Array ? tensor.data : Float32Array.from(tensor.data as ArrayLike<number>);
    if (data.length !== MODEL_WIDTH * MODEL_HEIGHT) throw new Error(`模型输出尺寸 ${tensor.dims.join('×')} 不是 1×1×240×320`);
    return data;
  } };
}
