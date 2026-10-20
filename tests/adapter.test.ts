import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebGazerAdapter, type WebGazer } from '../frontend/gaze/adapter';
let engine: WebGazer;
let tracks: { stop: ReturnType<typeof vi.fn> }[];
let getMedia: ReturnType<typeof vi.fn>;
let adapter: WebGazerAdapter;
beforeEach(() => {
  tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  getMedia = vi.fn(async () => ({ getTracks: () => tracks }));
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: getMedia } });
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  engine = {
    params: { faceMeshSolutionPath: '' },
    begin: vi.fn(async () => { await navigator.mediaDevices.getUserMedia({ video: true }); }),
    end: vi.fn(), stopVideo: vi.fn(), pause: vi.fn(), resume: vi.fn(async () => {}), clearData: vi.fn(async () => {}), clearGazeListener: vi.fn(),
    setGazeListener: vi.fn(() => engine), saveDataAcrossSessions: vi.fn(() => engine), removeMouseEventListeners: vi.fn(() => engine),
    showPredictionPoints: vi.fn(() => engine), showVideoPreview: vi.fn(() => engine), showVideo: vi.fn(() => engine), setVideoViewerSize: vi.fn(() => engine), recordScreenPosition: vi.fn(),
  };
  window.webgazer = engine; adapter = new WebGazerAdapter();
});
afterEach(() => { adapter.stop(); delete window.webgazer; });
describe('official engine resource ownership', () => {
  it('restores media API and stops every acquired track, not just the first', async () => {
    await adapter.start(vi.fn());
    expect(navigator.mediaDevices.getUserMedia).toBe(getMedia);
    expect(engine.saveDataAcrossSessions).toHaveBeenCalledWith(false);
    expect(engine.removeMouseEventListeners).toHaveBeenCalled();
    adapter.preview(true); expect(engine.showVideo).toHaveBeenCalledWith(true);
    adapter.stop(); tracks.forEach(track => expect(track.stop).toHaveBeenCalled());
    expect(engine.clearGazeListener).toHaveBeenCalled();
  });
  it('stops a late permission result after cancellation, before WebGazer init', async () => {
    let allow: (stream: unknown) => void = () => {};
    getMedia.mockImplementationOnce(() => new Promise(resolve => { allow = resolve; }));
    const pending = adapter.start(vi.fn());
    // Let script loading and model reset settle until permission is pending.
    await vi.waitFor(() => expect(getMedia).toHaveBeenCalled());
    adapter.stop(); allow({ getTracks: () => tracks });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    tracks.forEach(track => expect(track.stop).toHaveBeenCalled());
    expect(navigator.mediaDevices.getUserMedia).toBe(getMedia);
  });
  it('releases a camera even if initialization fails before video DOM exists', async () => {
    vi.mocked(engine.begin).mockImplementationOnce(async () => { await navigator.mediaDevices.getUserMedia({ video: true }); throw new Error('model failed'); });
    await expect(adapter.start(vi.fn())).rejects.toThrow('model failed');
    tracks.forEach(track => expect(track.stop).toHaveBeenCalled());
    expect(navigator.mediaDevices.getUserMedia).toBe(getMedia);
  });
});
