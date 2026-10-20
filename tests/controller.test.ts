import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validationPositions } from '../configs/capture';
import type { GazeListener } from '../frontend/gaze/adapter';
const fake = vi.hoisted(() => ({ source: 'test-double', start: vi.fn(), stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), reset: vi.fn(), calibrate: vi.fn(), preview: vi.fn() }));
vi.mock('../frontend/gaze/adapter', () => ({ getGazeAdapter: () => fake, cameraError: () => '摄像头权限被拒绝' }));
import { StudyController } from '../frontend/study/controller';
let controller: StudyController;
let receive: GazeListener;
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks(); fake.resume.mockReset();
  Object.defineProperty(window, 'innerWidth', { value: 1366, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: 768, writable: true });
  fake.start.mockImplementation(async (listener: GazeListener) => { receive = listener; });
  fake.reset.mockResolvedValue(undefined);
  controller = new StudyController();
});
afterEach(() => { controller.exit(); vi.useRealTimers(); });
async function calibrateAndValidate(good = true) {
  for (let i = 0; i < 45; i++) controller.calibrationClick();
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
  it('releases resources on permission failure, navigation and clear', async () => {
    fake.start.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    await controller.consent(); expect(controller.getSnapshot().stage).toBe('error'); expect(fake.stop).toHaveBeenCalled();
    controller.clear(); expect(controller.session).toBeNull();
    await readyTask(); controller.exit('navigation');
    expect(controller.session?.tasks.at(-1)?.end_reason).toBe('navigation');
    controller.clear(); expect(controller.session).toBeNull();
  });
});
