import type { DataSource } from '../data/types';
import { defaultGazeEngine, type GazeEngineId } from '../../configs/gaze';
import { WebEyeTrackAdapter } from './webeyetrack/adapter';
export interface GazeData { x: number; y: number; model_x?: number; model_y?: number; captured_at?: number; }
export type GazeListener = (data: GazeData | null, elapsed: number, capturedAt?: number) => void;
export interface GazeAdapter {
  readonly source: DataSource;
  readonly metadata?: { model_revision: string; calibration_method: string; smoothing: 'none'; clipping: false };
  start(listener: GazeListener, onError?: (error: unknown) => void): Promise<void>;
  calibrate(x: number, y: number): Promise<void> | void;
  beginCalibrationPoint?(): void;
  finishCalibration?(): Promise<void>;
  preview(show: boolean): void;
  pause(): void;
  resume(): Promise<void> | void;
  stop(): void;
  reset(): Promise<void>;
}
export interface WebGazer {
  params: { faceMeshSolutionPath: string };
  begin(): Promise<unknown>;
  end(): unknown;
  pause(): unknown;
  resume(): Promise<unknown>;
  stopVideo(): unknown;
  clearData(): Promise<unknown>;
  clearGazeListener(): unknown;
  setGazeListener(listener: GazeListener): WebGazer;
  saveDataAcrossSessions(value: boolean): WebGazer;
  removeMouseEventListeners(): WebGazer;
  showPredictionPoints(value: boolean): WebGazer;
  showVideoPreview(value: boolean): WebGazer;
  showVideo(value: boolean): WebGazer;
  setVideoViewerSize(width: number, height: number): WebGazer;
  recordScreenPosition(x: number, y: number, event: string): unknown;
}
declare global {
  interface Window { webgazer?: WebGazer; __GAZECRAFT_TEST_ADAPTER__?: GazeAdapter; }
}
let scriptPromise: Promise<WebGazer> | undefined;
async function loadWebGazer() {
  if (window.webgazer) return window.webgazer;
  if (!scriptPromise) {
    scriptPromise = (async () => {
      const { default: url } = await import('webgazer/dist/webgazer.js?url');
      return new Promise<WebGazer>((resolve, reject) => {
        const script = document.createElement('script'); script.src = url; script.async = true;
        const timeout = window.setTimeout(() => { script.remove(); reject(new Error('WebGazer 加载超时，请检查网络后重试。')); }, 30000);
        script.onload = () => { clearTimeout(timeout); if (window.webgazer) resolve(window.webgazer); else reject(new Error('WebGazer 资源加载不完整。')); };
        script.onerror = () => { clearTimeout(timeout); script.remove(); reject(new Error('WebGazer 加载失败，请检查网络后重试。')); };
        document.head.append(script);
      });
    })().catch(error => { scriptPromise = undefined; throw error; });
  }
  return scriptPromise;
}
// Application-owned singleton: React mount/unmount never starts the camera implicitly.
export class WebGazerAdapter implements GazeAdapter {
  readonly source = 'webgazer' as const;
  private engine?: WebGazer;
  private generation = 0;
  private pending = false;
  private wanted = false;
  private tracks = new Set<MediaStreamTrack>();
  private collectTracks() {
    const stream = document.querySelector<HTMLVideoElement>('#webgazerVideoFeed')?.srcObject;
    if (typeof MediaStream !== 'undefined' && stream instanceof MediaStream) stream.getTracks().forEach(track => this.tracks.add(track));
  }
  async start(listener: GazeListener) {
    if (this.pending || this.wanted) throw new Error('摄像头正在初始化，请稍候或退出后重试。');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('请使用 localhost 或 HTTPS，并在桌面 Chrome / Edge 中打开。');
    this.pending = true; this.wanted = true; const generation = ++this.generation;
    try {
      this.engine = await loadWebGazer();
      if (generation !== this.generation) return;
      this.engine.params.faceMeshSolutionPath = `${import.meta.env.BASE_URL}vendor/mediapipe/face_mesh`;
      this.engine.saveDataAcrossSessions(false).showPredictionPoints(false).showVideoPreview(false);
      await this.engine.clearData();
      if (generation !== this.generation) return;
      this.engine.setGazeListener((data, elapsed) => { if (this.wanted && generation === this.generation) listener(data, elapsed); });
      // WebGazer does not expose the acquired stream and can fail before its DOM
      // is ready. Capture ONLY its synchronous getUserMedia call, restoring the
      // browser method immediately (before any other event can run).
      const media = navigator.mediaDevices;
      const original = media.getUserMedia;
      media.getUserMedia = constraints => original.call(media, constraints).then(stream => {
        stream.getTracks().forEach(track => this.tracks.add(track));
        if (generation !== this.generation) {
          this.releaseTracks();
          throw new DOMException('Camera start cancelled', 'AbortError');
        }
        return stream;
      });
      let initialization: Promise<unknown>;
      try { initialization = this.engine.begin(); }
      finally { media.getUserMedia = original; }
      await initialization;
      this.collectTracks();
      this.engine.setVideoViewerSize(160, 120);
      this.engine.removeMouseEventListeners();
      if (generation !== this.generation) { this.cleanup(); return; }
    } catch (error) {
      this.wanted = false; this.cleanup();
      throw error;
    } finally {
      this.pending = false;
      if (!this.wanted) this.cleanup();
    }
  }
  private releaseTracks() { this.tracks.forEach(track => track.stop()); this.tracks.clear(); }
  private cleanup() {
    this.collectTracks(); this.releaseTracks();
    if (!this.engine) return;
    this.engine.pause(); this.engine.clearGazeListener(); this.engine.removeMouseEventListeners();
    // Upstream end() removes the DOM but does not stop the camera in 3.5.3.
    try { this.engine.stopVideo(); } catch { /* Initialization may not have created video overlays. */ }
    try { this.engine.end(); } catch { /* DOM may already have been removed. */ }
    void this.engine.clearData().catch(() => { /* In-memory model is still isolated by saveDataAcrossSessions(false). */ });
  }
  calibrate(x: number, y: number) { this.engine?.recordScreenPosition(x, y, 'click'); }
  preview(show: boolean) { this.engine?.showVideoPreview(show).showVideo(show).showPredictionPoints(false); }
  pause() { this.engine?.pause(); }
  async resume() { await this.engine?.resume(); }
  stop() { this.wanted = false; ++this.generation; this.cleanup(); }
  async reset() { await this.engine?.clearData(); }
}
const realAdapter = new WebGazerAdapter();
const webEyeTrackAdapter = new WebEyeTrackAdapter();
export function getGazeAdapter(engine: GazeEngineId = defaultGazeEngine): GazeAdapter {
  // Injected only by browser tests against a Vite dev server. Production has no fake-data route or toggle.
  return import.meta.env.DEV && window.__GAZECRAFT_TEST_ADAPTER__ ? window.__GAZECRAFT_TEST_ADAPTER__ : engine === 'webeyetrack' ? webEyeTrackAdapter : realAdapter;
}
export function cameraError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return '摄像头权限被拒绝。请在浏览器网站设置中允许访问后重试，或使用无摄像头预览。';
    if (error.name === 'NotFoundError') return '未找到摄像头。请连接摄像头后重试，或使用无摄像头预览。';
    if (error.name === 'NotReadableError') return '摄像头无法读取，可能正被其他应用占用。请关闭占用程序后重试。';
  }
  return error instanceof Error ? `初始化失败：${error.message}` : '摄像头初始化失败，请检查设备与网络后重试。';
}
