import { webEyeTrackMethod, webEyeTrackRevision } from '../../../configs/gaze';
import type { GazeAdapter, GazeData, GazeListener } from '../adapter';
import { WorkerChannel } from './channel';
import type { FramePrediction } from './protocol';
import './preview.css';

export function viewportPrediction(result: FramePrediction, width: number, height: number): GazeData | null {
  if (result.status !== 'open' || !result.normPog || !result.modelPog) return null;
  const [x, y] = result.normPog;
  const [modelX, modelY] = result.modelPog;
  return { x: (x + 0.5) * width, y: (y + 0.5) * height,
    model_x: (modelX + 0.5) * width, model_y: (modelY + 0.5) * height, captured_at: result.capturedAt };
}

export class WebEyeTrackAdapter implements GazeAdapter {
  readonly source = 'webeyetrack' as const;
  readonly metadata = { model_revision: webEyeTrackRevision, calibration_method: webEyeTrackMethod, smoothing: 'none', clipping: false } as const;
  private channel?: WorkerChannel;
  private stream?: MediaStream;
  private video?: HTMLVideoElement;
  private canvas?: HTMLCanvasElement;
  private listener?: GazeListener;
  private onError?: (error: unknown) => void;
  private wanted = false;
  private pending = false;
  private paused = true;
  private generation = 0;
  private epoch = 0;
  private animation?: number;
  private inFlight = false;
  private calibrationPending = false;
  private origin = 0;
  private frameId = 0;
  private lastVideoTime = -1;
  private latest?: FramePrediction;
  private latestReceivedAt = 0;
  private calibrationReadyAt = 0;
  constructor(private createWorker: () => Worker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })) {}

  async start(listener: GazeListener, onError?: (error: unknown) => void): Promise<void> {
    if (this.pending || this.wanted) throw new Error('摄像头正在初始化，请稍候或退出后重试。');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('请使用 localhost 或 HTTPS，并在桌面 Chrome / Edge 中打开。');
    this.pending = true; this.wanted = true; this.origin = performance.now();
    const generation = ++this.generation;
    this.listener = listener; this.onError = onError;
    try {
      this.channel = new WorkerChannel(this.createWorker());
      const baseUrl = new URL(`${import.meta.env.BASE_URL}vendor/webeyetrack`, location.origin).href;
      await this.channel.request({ type: 'init', baseUrl });
      if (generation !== this.generation) return;
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } }, audio: false });
      if (generation !== this.generation) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      const video = document.createElement('video');
      this.video = video; video.id = 'webeyetrack-video'; video.className = 'webeyetrack-video';
      video.autoplay = true; video.muted = true; video.playsInline = true; video.hidden = true; video.setAttribute('aria-hidden', 'true');
      video.srcObject = stream; document.body.append(video);
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([video.play(), new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('摄像头画面启动超时，请重试。')), 15000); })]);
      } finally { clearTimeout(timeout); }
      if (generation !== this.generation) return;
      this.canvas = document.createElement('canvas');
      this.frameId = 0; this.lastVideoTime = -1; this.calibrationReadyAt = 0; this.paused = false; this.schedule();
    } catch (error) {
      if (generation !== this.generation) return;
      this.stop(); throw error;
    } finally { this.pending = false; }
  }

  private schedule(): void {
    if (!this.wanted || this.paused || this.animation !== undefined || this.inFlight) return;
    this.animation = requestAnimationFrame(() => {
      this.animation = undefined;
      void this.step();
    });
  }
  private async step(): Promise<void> {
    const video = this.video; const canvas = this.canvas; const channel = this.channel;
    if (!this.wanted || this.paused || !video || !canvas || !channel) return;
    if (video.readyState < 2 || video.videoWidth === 0 || this.lastVideoTime === video.currentTime) { this.schedule(); return; }
    this.lastVideoTime = video.currentTime;
    const generation = this.generation; const epoch = this.epoch;
    this.inFlight = true;
    try {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('无法读取摄像头画面。');
      context.drawImage(video, 0, 0);
      const frame = context.getImageData(0, 0, canvas.width, canvas.height);
      const result = await channel.request({ type: 'step', frame, frameId: ++this.frameId, capturedAt: performance.now() }, [frame.data.buffer]);
      if (generation !== this.generation || epoch !== this.epoch || this.paused || !result) return;
      this.latest = result; this.latestReceivedAt = performance.now();
      this.listener?.(viewportPrediction(result, window.innerWidth, window.innerHeight), result.capturedAt - this.origin, result.capturedAt);
    } catch (error) {
      if (generation === this.generation && this.wanted) { const onError = this.onError; this.stop(); onError?.(error); }
    } finally {
      if (generation === this.generation) { this.inFlight = false; this.schedule(); }
    }
  }

  beginCalibrationPoint(): void { this.latest = undefined; this.calibrationReadyAt = performance.now() + 500; }
  async calibrate(x: number, y: number): Promise<void> {
    const latest = this.latest;
    // Stale means no newer reply arrived when one was due. Allow twice the observed
    // inference latency so slow (CPU-backend) devices can still calibrate.
    const maxAge = latest ? Math.max(500, 2 * (this.latestReceivedAt - latest.capturedAt)) : 0;
    if (this.paused || this.calibrationPending || !this.channel || !latest || latest.status !== 'open' || latest.capturedAt < this.calibrationReadyAt || performance.now() - this.latestReceivedAt > maxAge) {
      throw new Error('请正对摄像头并保持注视，等待新的有效画面后再点击。');
    }
    this.calibrationPending = true;
    try { await this.channel.request({ type: 'calibrate', frameId: latest.frameId, target: [x / window.innerWidth - 0.5, y / window.innerHeight - 0.5] }); }
    finally { this.calibrationPending = false; }
  }
  async finishCalibration(): Promise<void> {
    if (!this.channel) throw new Error('眼动模型已经停止。');
    this.pause(); const epoch = this.epoch; const generation = this.generation;
    await this.channel.request({ type: 'fit', viewport: [window.innerWidth, window.innerHeight] });
    if (generation === this.generation && epoch === this.epoch) this.resume();
  }
  preview(show: boolean): void { if (this.video) this.video.hidden = !show; }
  pause(): void {
    this.paused = true; ++this.epoch; this.latest = undefined;
    if (this.animation !== undefined) cancelAnimationFrame(this.animation);
    this.animation = undefined;
  }
  resume(): void {
    if (!this.wanted) return;
    this.paused = false; this.latest = undefined; this.lastVideoTime = -1; this.schedule();
  }
  async reset(): Promise<void> {
    if (!this.channel) throw new Error('眼动模型已经停止。');
    this.latest = undefined;
    await this.channel.request({ type: 'reset' });
  }
  stop(): void {
    this.wanted = false; ++this.generation; this.pause();
    this.channel?.close(); this.channel = undefined;
    this.stream?.getTracks().forEach(track => track.stop()); this.stream = undefined;
    if (this.video) { this.video.pause(); this.video.srcObject = null; this.video.remove(); }
    this.video = undefined; this.canvas = undefined; this.listener = undefined; this.onError = undefined;
    this.inFlight = false; this.calibrationPending = false;
  }
}
