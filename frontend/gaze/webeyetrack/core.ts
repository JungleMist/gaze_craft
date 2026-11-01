import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import * as tf from '@tensorflow/tfjs';
import { Matrix, pseudoInverse } from 'ml-matrix';
import { computeEAR, computeFaceOrigin3D, createIntrinsicsMatrix, createPerspectiveMatrix, estimateFaceWidth, faceReconstruction, getHeadVector, obtainEyePatch, translateMatrix } from './vendor/mathUtils';
import type { FramePrediction } from './protocol';
import { createFaceLandmarker } from './landmarker';

interface Features { embedding: number[]; head: number[]; origin: number[]; }
interface CalibrationSample extends Features { target: [number, number]; }

// WebEyeTrack's pretrained encoder, head, and metric preprocessing. Application
// lifecycle and calibration are explicit; there are no global click listeners.
export class WebEyeTrackCore {
  private face?: FaceLandmarker;
  private model?: tf.LayersModel;
  private encoder?: tf.LayersModel;
  private head?: tf.LayersModel;
  private initialWeights: tf.Tensor[] = [];
  private optimizer?: tf.Optimizer;
  private faceWidth?: number;
  private frames = new Map<number, Features>();
  private samples: CalibrationSample[] = [];
  private usedFrames = new Set<number>();
  private affine?: number[][];

  async initialize(baseUrl: string): Promise<void> {
    try {
      try { await tf.setBackend('webgl'); } catch { await tf.setBackend('cpu'); }
      await tf.ready();
      this.face = await createFaceLandmarker(baseUrl);
      this.model = await tf.loadLayersModel(`${baseUrl}/model.json`);
      this.encoder = this.model.getLayer('cnn_encoder') as tf.LayersModel;
      this.encoder.trainable = false;
      this.head = this.model.getLayer('gaze_mlp') as tf.LayersModel;
      this.head.trainable = true;
      this.initialWeights = this.head.getWeights().map(weight => weight.clone());
    } catch (error) { this.dispose(); throw error; }
  }

  private prepare(frame: ImageData, result: FaceLandmarkerResult): [ImageData, number[], number[]] {
    const landmarks = result.faceLandmarks[0];
    const points = landmarks.map(point => [Math.floor(point.x * frame.width), Math.floor(point.y * frame.height)]);
    const rotation = translateMatrix(result.facialTransformationMatrixes[0]);
    this.faceWidth ??= estimateFaceWidth(points);
    const [, metricFace] = faceReconstruction(createPerspectiveMatrix(frame.width / frame.height),
      landmarks.map(point => [point.x, point.y]) as [number, number][], rotation,
      createIntrinsicsMatrix(frame.width, frame.height), this.faceWidth, frame.width, frame.height, 60);
    return [obtainEyePatch(frame, points), getHeadVector(rotation), computeFaceOrigin3D(metricFace)];
  }

  step(frame: ImageData, frameId: number, capturedAt: number): FramePrediction {
    if (!this.face || !this.encoder || !this.head) throw new Error('眼动模型尚未加载。');
    const result = this.face.detect(frame);
    if (!result.faceLandmarks[0] || !result.facialTransformationMatrixes[0] || result.faceLandmarks[0].length < 478) {
      this.frames.clear();
      return { frameId, capturedAt, status: 'no-face' };
    }
    if (computeEAR(result.faceLandmarks[0], 'left') < 0.2 || computeEAR(result.faceLandmarks[0], 'right') < 0.2) {
      this.frames.clear();
      return { frameId, capturedAt, status: 'closed' };
    }
    const [patch, head, origin] = this.prepare(frame, result);
    const features = tf.tidy(() => {
      const image = tf.browser.fromPixels(patch).toFloat().div(255).expandDims(0);
      const embedding = this.encoder!.predict(image) as tf.Tensor;
      return { embedding: Array.from(embedding.dataSync()), head, origin };
    });
    if (![...features.embedding, ...head, ...origin].every(Number.isFinite)) {
      this.frames.clear();
      return { frameId, capturedAt, status: 'no-face' };
    }
    const modelPog = this.predict([features])[0];
    const normPog = this.affine ? this.affine.map(row => row[0] * modelPog[0] + row[1] * modelPog[1] + row[2]) : modelPog;
    this.frames.set(frameId, features);
    while (this.frames.size > 3) this.frames.delete(this.frames.keys().next().value!);
    // Deliberately no Kalman filtering or clipping: out-of-viewport predictions
    // must remain visible to quality checks and raw exports.
    return { frameId, capturedAt, status: 'open', modelPog, normPog };
  }

  calibrate(frameId: number, target: [number, number]): void {
    const features = this.frames.get(frameId);
    if (!features || this.usedFrames.has(frameId)) throw new Error('请保持注视圆点，等待新的有效画面后再点击。');
    if (target.some(value => !Number.isFinite(value) || value < -0.5 || value > 0.5)) throw new Error('校准目标超出视口，请重新校准。');
    if (this.samples.length >= 45) throw new Error('校准样本已满，请完成或重新校准。');
    this.samples.push({ ...features, target }); this.usedFrames.add(frameId);
  }

  private inputs(samples: Features[]): tf.Tensor[] {
    return [tf.tensor2d(samples.map(sample => sample.embedding)), tf.tensor2d(samples.map(sample => sample.head)), tf.tensor2d(samples.map(sample => sample.origin))];
  }
  private predict(samples: Features[]): number[][] {
    return tf.tidy(() => (this.head!.predict(this.inputs(samples)) as tf.Tensor).arraySync() as number[][]);
  }

  async fit(): Promise<void> {
    if (!this.head || new Set(this.samples.map(sample => sample.target.join(','))).size < 9) throw new Error('需要覆盖九个校准位置的有效样本。');
    const inputs = this.inputs(this.samples);
    const targets = tf.tensor2d(this.samples.map(sample => sample.target));
    try {
      this.optimizer?.dispose(); this.optimizer = tf.train.adam(1e-5);
      this.head.compile({ optimizer: this.optimizer, loss: 'meanSquaredError' });
      // Cache encoder embeddings so personal adaptation trains only the small
      // MLP, without retaining eye/face images or re-running the CNN each epoch.
      await this.head.fit(inputs, targets, { epochs: 5, batchSize: 8, shuffle: false, verbose: 0 });
      const predictions = this.predict(this.samples);
      if (!predictions.flat().every(Number.isFinite)) throw new Error('个人校准产生无效数值，请重新校准。');
      const x = new Matrix(predictions.map(point => [...point, 1]));
      // Regularized least squares handles near-collinear model outputs.
      const transpose = x.transpose();
      const gram = transpose.mmul(x).add(Matrix.eye(3).mul(1e-6));
      const affine = pseudoInverse(gram).mmul(transpose).mmul(new Matrix(this.samples.map(sample => sample.target))).transpose().to2DArray();
      if (!affine.flat().every(Number.isFinite)) throw new Error('个人校准拟合失败，请重新校准。');
      this.affine = affine;
    } catch (error) { this.reset(); throw error; }
    finally { tf.dispose(inputs); targets.dispose(); this.samples = []; this.frames.clear(); this.usedFrames.clear(); }
  }

  reset(): void {
    this.head?.setWeights(this.initialWeights);
    this.optimizer?.dispose(); this.optimizer = undefined;
    this.affine = undefined; this.faceWidth = undefined;
    this.frames.clear(); this.samples = []; this.usedFrames.clear();
  }
  dispose(): void {
    this.face?.close(); this.face = undefined;
    this.optimizer?.dispose(); this.optimizer = undefined;
    tf.dispose(this.initialWeights); this.initialWeights = [];
    this.model?.dispose(); this.model = undefined; this.encoder = undefined; this.head = undefined;
    this.frames.clear(); this.samples = []; this.usedFrames.clear();
  }
}
