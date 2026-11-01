import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GazeDebugController } from '../frontend/gaze/debug/controller';
import type { GazeAdapter, GazeListener } from '../frontend/gaze/adapter';
let listener: GazeListener;
let adapter: GazeAdapter;
let debug: GazeDebugController;
beforeEach(() => {
  vi.useFakeTimers();
  adapter = {
    source: 'test-double', start: vi.fn(async callback => { listener = callback; }),
    calibrate: vi.fn(), preview: vi.fn(), pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), reset: vi.fn(async () => {}),
  };
  debug = new GazeDebugController(() => adapter);
});
afterEach(() => { debug.stop(); vi.useRealTimers(); });
describe('isolated WebGazer debug controller', () => {
  it('starts only explicitly and exposes source without creating an experiment session', async () => {
    expect(adapter.start).not.toHaveBeenCalled();
    await debug.start(); await debug.start();
    expect(adapter.start).toHaveBeenCalledTimes(1);
    expect(debug.getSnapshot()).toMatchObject({ phase: 'running', source: 'test-double' });
    expect(adapter.preview).toHaveBeenCalledWith(true);
  });
  it('displays current viewport coordinates but hides invalid or stale predictions', async () => {
    await debug.start();
    const data = { x: 120, y: 230, eyeFeatures: 'never-retain' };
    listener(data, 20);
    expect(debug.getVisiblePrediction()).toMatchObject({ x: 120, y: 230 });
    await vi.advanceTimersByTimeAsync(100);
    expect(debug.getSnapshot().sample).not.toHaveProperty('eyeFeatures');
    expect(debug.getSnapshot()).toMatchObject({ total: 1, valid: 1, hz: 1 });
    await vi.advanceTimersByTimeAsync(401); expect(debug.getVisiblePrediction()).toBeNull();
    listener({ x: -3, y: 40 }, 30); expect(debug.getVisiblePrediction()).toBeNull();
    listener({ x: NaN, y: 20 }, 40); await vi.advanceTimersByTimeAsync(100);
    expect(debug.getSnapshot().sample?.x).toBeNull();
    listener(null, 50); await vi.advanceTimersByTimeAsync(100);
    expect(debug.getSnapshot().sample?.invalid_reason).toBe('tracking-lost');
  });
  it('toggles display, clears the paused marker, and requires a fresh sample after resume', async () => {
    await debug.start(); listener({ x: 100, y: 200 }, 0);
    debug.setPoint(false); expect(debug.getVisiblePrediction()).toBeNull();
    debug.setPoint(true); expect(debug.getVisiblePrediction()).not.toBeNull();
    debug.pause(); listener({ x: 50, y: 50 }, 0);
    expect(debug.getVisiblePrediction()).toBeNull();
    await debug.resume(); expect(debug.getVisiblePrediction()).toBeNull();
    listener({ x: 60, y: 70 }, 0); expect(debug.getVisiblePrediction()).toMatchObject({ x: 60, y: 70 });
    debug.setVideo(false); expect(adapter.preview).toHaveBeenLastCalledWith(false);
    debug.stop(); expect(adapter.stop).toHaveBeenCalled(); expect(debug.getSnapshot().phase).toBe('idle');
  });
  it('calibrates exactly nine points with five clicks without showing the prediction marker', async () => {
    await debug.start(); await debug.beginCalibration();
    listener({ x: 120, y: 230 }, 0); expect(debug.getVisiblePrediction()).toBeNull();
    for (let i = 0; i < 45; i++) await debug.calibrationClick();
    expect(adapter.calibrate).toHaveBeenCalledTimes(45);
    expect(debug.getSnapshot()).toMatchObject({ calibrationPoint: null, calibrated: true });
    expect(debug.getVisiblePrediction()).toBeNull();
    listener({ x: 120, y: 230 }, 0); expect(debug.getVisiblePrediction()).not.toBeNull();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 });
    debug.resized(); expect(debug.getSnapshot()).toMatchObject({ phase: 'paused', calibrated: false });
  });
  it('discards an in-flight personal fit when calibration is cancelled', async () => {
    let finishFit: () => void = () => {};
    adapter.finishCalibration = vi.fn(() => new Promise<void>(resolve => { finishFit = resolve; }));
    await debug.start(); await debug.beginCalibration(); vi.mocked(adapter.reset).mockClear();
    for (let i = 0; i < 44; i++) await debug.calibrationClick();
    const fitting = debug.calibrationClick(); await vi.advanceTimersByTimeAsync(0);
    expect(debug.getSnapshot().calibrationFitting).toBe(true);
    debug.cancelCalibration(); expect(adapter.reset).toHaveBeenCalledTimes(1);
    finishFit(); await fitting;
    expect(debug.getSnapshot()).toMatchObject({ phase: 'paused', calibrated: false, calibrationPoint: null, calibrationFitting: false });
  });
  it('cancels pending startup and ignores callbacks after stop', async () => {
    let resolveStart: () => void = () => {};
    vi.mocked(adapter.start).mockImplementation(callback => { listener = callback; return new Promise<void>(resolve => { resolveStart = resolve; }); });
    const pending = debug.start(); debug.stop(); resolveStart(); await pending;
    listener({ x: 100, y: 200 }, 0); await vi.advanceTimersByTimeAsync(100);
    expect(debug.getSnapshot()).toMatchObject({ phase: 'idle', total: 0 });
    expect(debug.getVisiblePrediction()).toBeNull();
  });
  it('never resumes a cancelled calibration reset', async () => {
    await debug.start();
    let resolveReset: () => void = () => {};
    vi.mocked(adapter.reset).mockImplementation(() => new Promise<void>(resolve => { resolveReset = resolve; }));
    const pending = debug.beginCalibration(); debug.stop(); resolveReset(); await pending;
    expect(adapter.resume).not.toHaveBeenCalled(); expect(debug.getSnapshot().phase).toBe('idle');
  });
  it('cleans up on permission and resume failures', async () => {
    vi.mocked(adapter.start).mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    await debug.start(); expect(debug.getSnapshot()).toMatchObject({ phase: 'error' }); expect(adapter.stop).toHaveBeenCalled();
    await debug.start(); debug.pause();
    vi.mocked(adapter.resume).mockRejectedValueOnce(new Error('model failed'));
    await debug.resume(); expect(debug.getSnapshot()).toMatchObject({ phase: 'error' }); expect(debug.getVisiblePrediction()).toBeNull();
  });
});
