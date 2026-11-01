import { calibrationPositions, captureConfig } from '../../../configs/capture';
import { defaultGazeEngine } from '../../../configs/gaze';
import { classifyGaze } from '../../data/metrics';
import type { DataSource } from '../../data/types';
import { cameraError, getGazeAdapter, type GazeAdapter } from '../adapter';
export type DebugPhase = 'idle' | 'starting' | 'resetting' | 'resuming' | 'running' | 'paused' | 'error';
type Prediction = ReturnType<typeof classifyGaze> & { received_at: number };
export interface DebugState {
  phase: DebugPhase; source: DataSource; error: string; showPoint: boolean; showVideo: boolean;
  sample: Prediction | null; total: number; valid: number; hz: number;
  calibrationPoint: number | null; calibrationClicks: number; calibrated: boolean;
  calibrationBusy: boolean; calibrationFitting: boolean;
}
const initialState = (): DebugState => ({
  phase: 'idle', source: defaultGazeEngine, error: '', showPoint: true, showVideo: true,
  sample: null, total: 0, valid: 0, hz: 0, calibrationPoint: null, calibrationClicks: 0, calibrated: false, calibrationBusy: false, calibrationFitting: false,
});
// A separate consumer of the shared camera adapter. It never creates or modifies
// study.session, records gaze arrays, or adds a second WebGazer listener.
export class GazeDebugController {
  private state = initialState();
  private listeners = new Set<() => void>();
  private adapter?: GazeAdapter;
  private generation = 0;
  private latest: Prediction | null = null;
  private total = 0;
  private valid = 0;
  private recentTimes: number[] = [];
  private timer?: number;
  private interrupted = false;
  private viewport: [number, number] = [0, 0];
  constructor(private adapterFactory: () => GazeAdapter = getGazeAdapter) {}
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<DebugState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()); }
  private clearLiveSample() { this.latest = null; this.recentTimes = []; }
  private tick = () => {
    const cutoff = performance.now() - 1000;
    this.recentTimes = this.recentTimes.filter(time => time > cutoff);
    this.update({ sample: this.latest, total: this.total, valid: this.valid, hz: this.recentTimes.length });
  };
  // The marker reads latest samples on animation frames; React telemetry updates
  // only at 10 Hz, keeping the test page out of the inference/render loop.
  getVisiblePrediction = (): Prediction | null => {
    if (this.state.phase !== 'running' || !this.state.showPoint || this.state.calibrationPoint !== null || !this.latest?.valid || performance.now() - this.latest.received_at > 500) return null;
    return this.latest;
  };
  async start() {
    if (!['idle', 'error'].includes(this.state.phase)) return;
    const generation = ++this.generation;
    this.adapter = this.adapterFactory();
    this.viewport = [window.innerWidth, window.innerHeight];
    this.total = 0; this.valid = 0; this.clearLiveSample();
    this.update({ ...initialState(), phase: 'starting', source: this.adapter.source, showPoint: this.state.showPoint, showVideo: this.state.showVideo });
    try {
      await this.adapter.start(data => {
        if (generation !== this.generation || this.state.phase !== 'running') return;
        const sample = classifyGaze(data, window.innerWidth, window.innerHeight);
        this.latest = { ...sample, received_at: performance.now() };
        ++this.total; if (sample.valid) ++this.valid;
        this.recentTimes.push(this.latest.received_at);
        this.recentTimes = this.recentTimes.filter(time => time > performance.now() - 1000);
      }, error => { if (generation === this.generation) this.fail(error); });
      if (generation !== this.generation) return;
      this.adapter.preview(this.state.showVideo);
      this.update({ phase: 'running' });
      this.timer = window.setInterval(this.tick, 100);
      if (document.hidden) this.pause();
    } catch (error) { if (generation === this.generation) this.fail(error); }
  }
  private fail(error: unknown) {
    ++this.generation; clearInterval(this.timer); this.adapter?.stop(); this.clearLiveSample();
    this.update({ phase: 'error', error: cameraError(error), sample: null, hz: 0, calibrationPoint: null });
  }
  setPoint(show: boolean) { this.update({ showPoint: show }); }
  setVideo(show: boolean) {
    if (this.state.phase === 'running') this.adapter?.preview(show);
    this.update({ showVideo: show });
  }
  pause() {
    if (['resetting', 'resuming'].includes(this.state.phase)) { this.interrupted = true; this.adapter?.pause(); this.adapter?.preview(false); return; }
    if (this.state.phase !== 'running') return;
    this.adapter?.pause(); this.adapter?.preview(false); this.clearLiveSample();
    this.update({ phase: 'paused', sample: null, hz: 0, calibrated: this.state.calibrationPoint === null && this.state.calibrated, calibrationPoint: null, calibrationClicks: 0 });
  }
  async resume() {
    if (this.state.phase !== 'paused') return;
    const generation = this.generation; this.interrupted = false; this.update({ phase: 'resuming' });
    try {
      await this.adapter?.resume();
      if (generation !== this.generation) return;
      if (this.interrupted || document.hidden) { this.adapter?.pause(); this.update({ phase: 'paused' }); return; }
      this.adapter?.preview(this.state.showVideo); this.update({ phase: 'running' });
    } catch (error) { if (generation === this.generation) this.fail(error); }
  }
  async beginCalibration() {
    if (this.state.phase !== 'running' || this.state.calibrationPoint !== null) return;
    const generation = this.generation; this.interrupted = false;
    this.adapter?.pause(); this.clearLiveSample();
    this.update({ phase: 'resetting', sample: null, calibrated: false, calibrationClicks: 0 });
    try {
      await this.adapter?.reset();
      if (generation !== this.generation) return;
      if (this.interrupted || document.hidden) { this.update({ phase: 'paused' }); return; }
      await this.adapter?.resume();
      if (generation !== this.generation) return;
      if (this.interrupted || document.hidden) { this.adapter?.pause(); this.update({ phase: 'paused' }); return; }
      this.adapter?.preview(this.state.showVideo);
      this.update({ phase: 'running', calibrationPoint: 0, calibrationBusy: false, calibrationFitting: false, error: '' });
      this.adapter?.beginCalibrationPoint?.();
    } catch (error) { if (generation === this.generation) this.fail(error); }
  }
  async calibrationClick() {
    if (this.state.phase !== 'running' || this.state.calibrationPoint === null || this.state.calibrationBusy) return;
    const generation = this.generation; const point = this.state.calibrationPoint;
    const [x, y] = calibrationPositions[this.state.calibrationPoint];
    this.update({ calibrationBusy: true, error: '' });
    try {
      await this.adapter?.calibrate(x * window.innerWidth, y * window.innerHeight);
      if (generation !== this.generation || this.state.phase !== 'running' || this.state.calibrationPoint !== point) return;
      const clicks = this.state.calibrationClicks + 1;
      if (clicks < captureConfig.calibrationClicks) this.update({ calibrationClicks: clicks });
      else if (point < calibrationPositions.length - 1) { this.update({ calibrationPoint: point + 1, calibrationClicks: 0 }); this.adapter?.beginCalibrationPoint?.(); }
      else {
        this.update({ calibrationFitting: true });
        await this.adapter?.finishCalibration?.();
        if (generation === this.generation && this.state.phase === 'running' && this.state.calibrationPoint === point) {
          this.clearLiveSample(); this.update({ calibrationPoint: null, calibrationClicks: 0, calibrated: true, sample: null });
        }
      }
    } catch (error) {
      if (generation !== this.generation || this.state.phase !== 'running' || this.state.calibrationPoint !== point) return;
      if (this.state.calibrationFitting) this.fail(error);
      else this.update({ error: error instanceof Error ? error.message : '未获得有效校准样本，请重试。' });
    } finally { if (generation === this.generation) this.update({ calibrationBusy: false, calibrationFitting: false }); }
  }
  cancelCalibration() {
    if (this.state.calibrationPoint === null) return;
    if (this.state.calibrationBusy) this.pause();
    // The worker processes requests in order, so this reset runs after an in-flight fit and discards it.
    if (this.state.calibrationFitting) {
      const generation = this.generation;
      void Promise.resolve(this.adapter?.reset()).catch(error => { if (generation === this.generation) this.fail(error); });
    }
    this.clearLiveSample(); this.update({ calibrationPoint: null, calibrationClicks: 0, calibrated: false, sample: null });
  }
  resized() {
    if (this.viewport[0] === window.innerWidth && this.viewport[1] === window.innerHeight) return;
    this.viewport = [window.innerWidth, window.innerHeight];
    if (!['running', 'paused', 'resetting', 'resuming'].includes(this.state.phase)) return;
    this.pause(); this.update({ calibrated: false });
  }
  stop() {
    ++this.generation; clearInterval(this.timer); this.adapter?.stop(); this.clearLiveSample();
    this.update({ phase: 'idle', sample: null, hz: 0, calibrationPoint: null, calibrationClicks: 0, calibrated: false, calibrationBusy: false, calibrationFitting: false, error: '' });
  }
}
