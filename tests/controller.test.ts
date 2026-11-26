import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validationPositions } from '../configs/capture';
import type { GazeListener } from '../frontend/gaze/adapter';
const fake = vi.hoisted(() => ({ source: 'test-double', start: vi.fn(), stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), reset: vi.fn(), calibrate: vi.fn(), finishCalibration: vi.fn(), preview: vi.fn() }));
vi.mock('../frontend/gaze/adapter', () => ({ getGazeAdapter: () => fake, cameraError: () => '摄像头权限被拒绝' }));
import { StudyController } from '../frontend/study/controller';
let controller: StudyController;
let receive: GazeListener;
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks(); fake.resume.mockReset();
  fake.calibrate.mockReset(); fake.finishCalibration.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(window, 'innerWidth', { value: 1366, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: 768, writable: true });
  fake.start.mockImplementation(async (listener: GazeListener) => { receive = listener; });
  fake.reset.mockResolvedValue(undefined);
  controller = new StudyController();
});
afterEach(() => { controller.exit(); vi.useRealTimers(); });
async function calibrateAndValidate(good = true) {
  for (let i = 0; i < 45; i++) await controller.calibrationClick();
  expect(controller.getSnapshot().stage).toBe('validation-ready');
  controller.startValidation();
  for (const [x, y] of validationPositions) {
    await vi.advanceTimersByTimeAsync(500);
    for (let n = 0; n < 10; n++) { receive(good ? { x: x * 1366, y: y * 768 } : null, n); await vi.advanceTimersByTimeAsync(100); }
    await vi.advanceTimersByTimeAsync(500);
  }
}
async function readyTask() { await controller.consent(); await calibrateAndValidate(); controller.proceed(); controller.startTask(); }
describe('study lifecycle', () => {
  it('waits for accepted calibration samples and fitting, without training independent validation', async () => {
    await controller.consent();
    fake.calibrate.mockRejectedValueOnce(new Error('等待新的有效画面'));
    await controller.calibrationClick();
    expect(controller.getSnapshot()).toMatchObject({ stage: 'calibration', calibrationClicks: 0, error: '等待新的有效画面' });
    for (let i = 0; i < 44; ++i) await controller.calibrationClick();
    let completeFit: () => void = () => {};
    fake.finishCalibration.mockImplementation(() => new Promise<void>(resolve => { completeFit = resolve; }));
    const pending = controller.calibrationClick(); await Promise.resolve();
    expect(controller.getSnapshot()).toMatchObject({ stage: 'calibration', calibrationBusy: true, calibrationFitting: true });
    controller.startValidation(); expect(controller.getSnapshot().stage).toBe('calibration');
    completeFit(); await pending; expect(controller.getSnapshot().stage).toBe('validation-ready');
    controller.startValidation(); await vi.advanceTimersByTimeAsync(10000);
    expect(fake.calibrate).toHaveBeenCalledTimes(46); expect(fake.finishCalibration).toHaveBeenCalledTimes(1);
  });
  it('excludes delayed frames and blinks from before target settling, then admits a valid retry', async () => {
    await controller.consent(); await calibrateAndValidate(false);
    await controller.recalibrate();
    for (let i = 0; i < 45; i++) await controller.calibrationClick();
    controller.startValidation();
    for (const [x, y] of validationPositions) {
      const start = performance.now();
      await vi.advanceTimersByTimeAsync(700);
      receive({ x: 1, y: 1 }, 0, start - 100);
      receive(null, 0, start + 300);
      for (let n = 0; n < 5; n++) receive({ x: x * 1366, y: y * 768 }, 0, start + 500 + n);
      await vi.advanceTimersByTimeAsync(1300);
    }
    const [failed, retry] = controller.session!.validations;
    expect(failed.passed).toBe(false);
    expect(retry).toMatchObject({ passed: true, valid_ratio: 1, error_px: 0 });
    expect(retry.points.every(point => point.sample_count === 5)).toBe(true);
    controller.proceed(); expect(controller.getSnapshot().stage).toBe('intro');
  });
  it('does not advance late calibration completions after hiding or exiting', async () => {
    await controller.consent();
    let accept: () => void = () => {};
    fake.calibrate.mockImplementation(() => new Promise<void>(resolve => { accept = resolve; }));
    const pending = controller.calibrationClick(); await controller.calibrationClick();
    expect(fake.calibrate).toHaveBeenCalledTimes(1);
    controller.hidden(); accept(); await pending;
    expect(controller.getSnapshot()).toMatchObject({ stage: 'paused', calibrationClicks: 0 });
    controller.exit(); expect(controller.getSnapshot().stage).toBe('consent');
  });
  it('does not initialize without consent, validates without adding training clicks, gates failed quality', async () => {
    expect(fake.start).not.toHaveBeenCalled();
    await controller.consent(); await calibrateAndValidate(false);
    expect(fake.calibrate).toHaveBeenCalledTimes(45);
    expect(controller.session?.validations[0].passed).toBe(false);
    controller.proceed(); expect(controller.getSnapshot().stage).toBe('quality');
    controller.startTask(); expect(controller.session?.tasks).toEqual([]);
  });
  it('records behavior, excludes hidden time, and retains abandonment', async () => {
    await readyTask();
    await vi.advanceTimersByTimeAsync(1000); receive({ x: 100, y: 200 }, 20000);
    controller.hidden(); const count = controller.session!.samples.length;
    receive(null, 30000); expect(controller.session!.samples.length).toBe(count);
    await vi.advanceTimersByTimeAsync(3000); controller.resume();
    await vi.advanceTimersByTimeAsync(2000); controller.finishTask('unknown', 'abandoned');
    expect(controller.session!.tasks[0]).toMatchObject({ completed: false, end_reason: 'abandoned', paused_ms: 3000, completion_time_ms: 3000 });
    expect(controller.getSnapshot().stage).toBe('intro');
    controller.startTask(); controller.finishTask(controller.currentTask.acceptedAnswers[0]);
    expect(controller.session!.tasks[1].correct).toBe(true);
    expect(controller.getSnapshot().stage).toBe('feedback'); expect(fake.stop).toHaveBeenCalled();
    controller.submitFeedback({ ease: 5, clarity: 5, distraction: 2, satisfaction: 5, text: '' });
    expect(controller.session?.status).toBe('completed');
  });
  it('aborts on viewport change, keeps prior attempt, recalibrates before retry', async () => {
    await readyTask();
    window.innerWidth = 1200; controller.resized();
    expect(controller.session?.tasks[0].end_reason).toBe('viewport-changed');
    expect(controller.getSnapshot().stage).toBe('paused'); expect(controller.currentAttemptId).toBe('');
    controller.resume(); await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().stage).toBe('calibration');
  });
  it('cancels an in-flight start and never advances after exit', async () => {
    let finish: () => void = () => {};
    fake.start.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    const pending = controller.consent(); controller.exit(); finish(); await pending;
    expect(controller.getSnapshot().stage).toBe('consent'); expect(controller.session?.status).toBe('exited');
  });
  it('preserves an interrupted task and stops camera if resuming fails', async () => {
    await readyTask(); controller.hidden();
    fake.resume.mockRejectedValueOnce(new Error('model failed'));
    controller.resume(); await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().stage).toBe('error');
    expect(controller.session?.tasks[0].end_reason).toBe('exited');
    expect(controller.session?.status).toBe('exited');
  });
  it('requires the consent replacement step before retrying after a runtime failure', async () => {
    let onError: (error: unknown) => void = () => {};
    fake.start.mockImplementation(async (listener: GazeListener, error: (error: unknown) => void) => { receive = listener; onError = error; });
    await readyTask(); const session = controller.session;
    onError(new Error('worker crashed'));
    expect(controller.getSnapshot().stage).toBe('error'); expect(session?.status).toBe('exited');
    await controller.consent();
    expect(controller.getSnapshot().stage).toBe('consent'); expect(controller.session).toBe(session);
    expect(fake.start).toHaveBeenCalledTimes(1);
  });
  it('releases resources on permission failure, navigation and clear', async () => {
    fake.start.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    await controller.consent(); expect(controller.getSnapshot().stage).toBe('error'); expect(fake.stop).toHaveBeenCalled();
    controller.clear(); expect(controller.session).toBeNull();
    await readyTask(); controller.exit('navigation');
    expect(controller.session?.tasks.at(-1)?.end_reason).toBe('navigation');
    controller.clear(); expect(controller.session).toBeNull();
  });
});
