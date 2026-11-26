import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebEyeTrackAdapter, viewportPrediction } from '../frontend/gaze/webeyetrack/adapter';
import { WorkerChannel } from '../frontend/gaze/webeyetrack/channel';
import type { FramePrediction, WorkerReply, WorkerRequest } from '../frontend/gaze/webeyetrack/protocol';

class FakeWorker {
  onmessage: ((event: MessageEvent<WorkerReply>) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  requests: WorkerRequest[] = [];
  terminate = vi.fn();
  autoInit = true;
  postMessage(request: WorkerRequest) {
    this.requests.push(request);
    if (this.autoInit && request.type === 'init') queueMicrotask(() => this.reply(request.id));
  }
  reply(id: number, result?: FramePrediction, error?: string) { this.onmessage?.({ data: { id, result, error } } as MessageEvent<WorkerReply>); }
  asWorker() { return this as unknown as Worker; }
}
const prediction = (patch: Partial<FramePrediction> = {}): FramePrediction => ({ frameId: 1, capturedAt: 100, status: 'open', normPog: [0, 0], modelPog: [-0.1, 0.1], ...patch });
const settle = async () => { for (let i = 0; i < 8; ++i) await Promise.resolve(); };

describe('WebEyeTrack viewport contract', () => {
  it('converts center-origin normalized coordinates to CSS pixels without clipping', () => {
    expect(viewportPrediction(prediction(), 1000, 800)).toMatchObject({ x: 500, y: 400, model_x: 400, model_y: 480, captured_at: 100 });
    expect(viewportPrediction(prediction({ normPog: [-0.7, 0.8] }), 1000, 800)).toMatchObject({ x: expect.closeTo(-200), y: 1040 });
  });
  it('never interprets closed-eye or missing-face placeholders as screen center', () => {
    expect(viewportPrediction(prediction({ status: 'closed' }), 1000, 800)).toBeNull();
    expect(viewportPrediction(prediction({ status: 'no-face' }), 1000, 800)).toBeNull();
  });
});

describe('worker request lifecycle', () => {
  it('matches replies by request id and surfaces calibration errors without losing the channel', async () => {
    const worker = new FakeWorker(); const channel = new WorkerChannel(worker.asWorker());
    const first = channel.request({ type: 'reset' }); const second = channel.request({ type: 'fit', viewport: [1366, 768] });
    worker.reply(2); worker.reply(1, undefined, '校准失败');
    await expect(second).resolves.toBeUndefined(); await expect(first).rejects.toThrow('校准失败');
    channel.close(); expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
  it('rejects outstanding operations on cancellation, worker crash and timeout', async () => {
    vi.useFakeTimers();
    for (const cause of ['stop', 'crash', 'timeout']) {
      const worker = new FakeWorker(); const channel = new WorkerChannel(worker.asWorker());
      const pending = channel.request(cause === 'timeout' ? { type: 'reset' } : { type: 'fit', viewport: [1366, 768] }); const rejected = expect(pending).rejects.toThrow();
      if (cause === 'stop') channel.close();
      else if (cause === 'crash') worker.onerror?.();
      else await vi.advanceTimersByTimeAsync(60000);
      await rejected; expect(worker.terminate).toHaveBeenCalledTimes(1);
    }
    vi.useRealTimers();
  });
  it('gives model loading and personal fitting a longer timeout than per-frame work', async () => {
    vi.useFakeTimers();
    for (const type of ['init', 'fit'] as const) {
      const worker = new FakeWorker(); worker.autoInit = false; const channel = new WorkerChannel(worker.asWorker());
      const pending = type === 'init' ? channel.request({ type, baseUrl: '/vendor' }) : channel.request({ type, viewport: [1366, 768] }); const rejected = expect(pending).rejects.toThrow('超时');
      await vi.advanceTimersByTimeAsync(60000); expect(worker.terminate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(240000); await rejected; expect(worker.terminate).toHaveBeenCalledTimes(1);
    }
    vi.useRealTimers();
  });
});

describe('WebEyeTrack camera adapter', () => {
  let adapter: WebEyeTrackAdapter;
  let worker: FakeWorker;
  let stopTrack: ReturnType<typeof vi.fn>;
  let frames: FrameRequestCallback[];
  let time: number;
  beforeEach(() => {
    time = 100; frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => time);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    stopTrack = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) } });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage() {}, getImageData: () => ({ width: 640, height: 480, data: new Uint8ClampedArray(640 * 480 * 4) }) } as unknown as ReturnType<HTMLCanvasElement['getContext']>);
    worker = new FakeWorker(); adapter = new WebEyeTrackAdapter(() => worker.asWorker());
  });
  afterEach(() => { adapter.stop(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const nextFrame = async (status: FramePrediction['status'] = 'open') => {
    const video = document.querySelector('video')!;
    for (const [key, value] of Object.entries({ readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: time })) Object.defineProperty(video, key, { configurable: true, value });
    frames.shift()?.(time); await settle();
    const request = worker.requests.at(-1)!;
    expect(request.type).toBe('step');
    if (request.type === 'step') worker.reply(request.id, prediction({ frameId: request.frameId, capturedAt: time, status }));
    await settle();
  };
  it('does nothing before start; stops tracks, DOM and worker on stop', async () => {
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    await adapter.start(vi.fn());
    expect(worker.requests[0]).toMatchObject({ type: 'init', baseUrl: 'http://localhost:3000/vendor/webeyetrack' });
    expect(document.querySelector('video')).toHaveAttribute('hidden');
    adapter.preview(true); expect(document.querySelector('video')).not.toHaveAttribute('hidden');
    adapter.stop(); expect(stopTrack).toHaveBeenCalledTimes(1); expect(worker.terminate).toHaveBeenCalledTimes(1); expect(document.querySelector('video')).toBeNull();
  });
  it('uses explicit calibration only, rejects stale/closed samples, pauses and requires fresh frames', async () => {
    const listener = vi.fn(); await adapter.start(listener);
    await nextFrame(); expect(listener).toHaveBeenCalledWith(expect.objectContaining({ x: window.innerWidth / 2 }), 0, 100);
    window.dispatchEvent(new MouseEvent('click', { clientX: 100, clientY: 200 }));
    expect(worker.requests.filter(request => request.type === 'calibrate')).toHaveLength(0);
    const pending = adapter.calibrate(window.innerWidth * 0.1, window.innerHeight * 0.12);
    const request = worker.requests.at(-1)!;
    expect(request).toMatchObject({ type: 'calibrate', frameId: 1, target: [-0.4, -0.38] });
    worker.reply(request.id); await pending;
    adapter.pause(); await expect(adapter.calibrate(20, 20)).rejects.toThrow('等待新的有效画面');
    adapter.resume(); time = 200; await nextFrame('closed'); expect(listener).toHaveBeenLastCalledWith(null, 100, 200);
    await expect(adapter.calibrate(20, 20)).rejects.toThrow();
    time = 300; await nextFrame(); time = 900;
    await expect(adapter.calibrate(20, 20)).rejects.toThrow();
  });
  it('cancels model initialization without opening camera, and stops a late camera stream', async () => {
    worker.autoInit = false;
    const loading = adapter.start(vi.fn()); adapter.stop(); await loading;
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    worker = new FakeWorker();
    let resolveStream: (value: MediaStream) => void = () => {};
    vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(() => new Promise(resolve => { resolveStream = resolve; }));
    const camera = adapter.start(vi.fn()); await settle(); adapter.stop();
    resolveStream({ getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream); await camera;
    expect(stopTrack).toHaveBeenCalledTimes(1); expect(document.querySelector('video')).toBeNull();
  });
  it('requires a frame captured after the target settling interval', async () => {
    await adapter.start(vi.fn()); await nextFrame(); adapter.beginCalibrationPoint();
    time = 200; await nextFrame(); await expect(adapter.calibrate(100, 100)).rejects.toThrow();
    time = 650; await nextFrame();
    const accepted = adapter.calibrate(100, 100); worker.reply(worker.requests.at(-1)!.id); await accepted;
  });
  it('accepts the newest frame on slow devices whose inference exceeds 500 ms', async () => {
    await adapter.start(vi.fn());
    const video = document.querySelector('video')!;
    for (const [key, value] of Object.entries({ readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 1 })) Object.defineProperty(video, key, { configurable: true, value });
    time = 1000; frames.shift()?.(time); await settle();
    const request = worker.requests.at(-1)!;
    time = 1800; if (request.type === 'step') worker.reply(request.id, prediction({ frameId: request.frameId, capturedAt: 1000 })); await settle();
    time = 2000; const accepted = adapter.calibrate(100, 100); worker.reply(worker.requests.at(-1)!.id); await accepted;
    time = 3700; await expect(adapter.calibrate(100, 100)).rejects.toThrow();
  });
  it('ignores in-flight predictions after pause and reports worker failure', async () => {
    const listener = vi.fn(); const error = vi.fn(); await adapter.start(listener, error);
    const video = document.querySelector('video')!;
    for (const [key, value] of Object.entries({ readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 1 })) Object.defineProperty(video, key, { configurable: true, value });
    frames.shift()?.(time); await settle(); const request = worker.requests.at(-1)!;
    adapter.pause(); worker.reply(request.id, prediction()); await settle(); expect(listener).not.toHaveBeenCalled();
    adapter.resume(); time = 200; await nextFrame();
    frames.shift()?.(time); await settle(); // same video frame cannot be submitted twice
    const before = worker.requests.filter(request => request.type === 'step').length;
    expect(before).toBe(2);
    Object.defineProperty(video, 'currentTime', { configurable: true, value: 3 });
    frames.shift()?.(time); await settle(); worker.onerror?.(); await settle();
    expect(error).toHaveBeenCalledTimes(1); expect(stopTrack).toHaveBeenCalled();
  });
});
