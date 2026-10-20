import { captureConfig, calibrationPositions, validationPositions } from '../../configs/capture';
import { pages } from '../../configs/pages';
import { activeDuration, classifyGaze, evaluateValidation, isCorrect, validationPoint } from '../data/metrics';
import type { BehaviorEvent, FeedbackRecord, PageId, SessionRecord, TaskRecord, ValidationPoint } from '../data/types';
import { cameraError, getGazeAdapter, type GazeAdapter } from '../gaze/adapter';
export type Stage = 'consent' | 'loading' | 'calibration' | 'validation-ready' | 'validation' | 'quality' | 'intro' | 'task' | 'paused' | 'feedback' | 'finished' | 'error';
export interface StudyState { stage: Stage; pageId: PageId; calibrationPoint: number; calibrationClicks: number; validationIndex: number; taskIndex: number; error: string; trackingLost: boolean; }
export class StudyController {
  private state: StudyState = { stage: 'consent', pageId: 'event', calibrationPoint: 0, calibrationClicks: 0, validationIndex: 0, taskIndex: 0, error: '', trackingLost: false };
  private listeners = new Set<() => void>();
  session: SessionRecord | null = null;
  private adapter?: GazeAdapter;
  private origin = 0;
  private generation = 0;
  private validationTimer?: number;
  private validationStart = 0;
  private pointStart = 0;
  private pointSamplesStart = 0;
  private validationPoints: ValidationPoint[] = [];
  private taskStart = 0;
  private pauseStart = 0;
  private pausedMs = 0;
  private attemptId = '';
  private lastValid = 0;
  private lostTimer?: number;
  private taskOrder: number[] = [0, 1];
  private viewport: [number, number] = [0, 0];
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<StudyState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()); }
  now = () => performance.now() - this.origin;
  get currentTask() { return pages[this.state.pageId].tasks[this.taskOrder[this.state.taskIndex]]; }
  get currentAttemptId() { return this.attemptId; }
  configure(pageId: PageId) { if (this.state.pageId === pageId && this.state.stage !== 'finished') return; this.exit('navigation'); this.update({ stage: 'consent', pageId, taskIndex: 0, error: '' }); }
  async consent() {
    if (!['consent', 'error'].includes(this.state.stage)) return;
    this.stopTimers(); this.adapter?.stop();
    const generation = ++this.generation;
    this.adapter = getGazeAdapter(); this.origin = performance.now();
    this.viewport = [window.innerWidth, window.innerHeight];
    this.taskOrder = crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? [1, 0] : [0, 1];
    this.session = { schema_version: '1.0', session_id: crypto.randomUUID(), participant_id: `anon_${crypto.randomUUID()}`,
      source: this.adapter.source, cohort: 'development', page_id: this.state.pageId, version: 'A', created_at: new Date().toISOString(),
      clock: 'performance.now relative to session start; milliseconds', viewport: [...this.viewport], dpr: window.devicePixelRatio,
      design_tokens: { ...pages[this.state.pageId].tokens }, capture_config: { ...captureConfig }, consent_at: new Date().toISOString(),
      calibration_attempts: 0, validations: [], samples: [], tasks: [], aoi_snapshots: [], events: [], feedback: null, status: 'in-progress' };
    this.update({ stage: 'loading', error: '', taskIndex: 0, trackingLost: false });
    try {
      await this.adapter.start((data, elapsed) => this.receive(data, elapsed));
      if (generation !== this.generation) return;
      if (document.hidden) { this.adapter.pause(); this.update({ stage: 'paused' }); return; }
      this.beginCalibration();
    } catch (error) { if (generation === this.generation) { this.adapter.stop(); this.update({ stage: 'error', error: cameraError(error) }); } }
  }
  private receive(data: { x: number; y: number } | null, elapsed: number) {
    const stage = this.state.stage;
    if (!this.session || !['calibration', 'validation', 'task'].includes(stage)) return;
    const gaze = classifyGaze(data, window.innerWidth, window.innerHeight);
    if (gaze.valid) { this.lastValid = performance.now(); if (this.state.trackingLost) this.update({ trackingLost: false }); }
    // The first 500 ms at each validation target are settling time, never training or scored samples.
    if (stage === 'validation' && this.now() - this.pointStart < captureConfig.validationSettleMs) return;
    this.session.samples.push({ ...gaze, t_ms: this.now(), engine_elapsed_ms: Number.isFinite(elapsed) ? elapsed : null,
      phase: stage as 'calibration' | 'validation' | 'task', task_id: stage === 'task' ? this.currentTask.id : null, attempt_id: stage === 'task' ? this.attemptId : null,
      scroll_x: window.scrollX, scroll_y: window.scrollY, validation_point: stage === 'validation' ? this.state.validationIndex : null });
  }
  private monitorTracking() {
    clearInterval(this.lostTimer); this.lastValid = performance.now();
    this.lostTimer = window.setInterval(() => {
      const lost = performance.now() - this.lastValid > 2000;
      if (lost !== this.state.trackingLost && ['calibration', 'validation', 'task'].includes(this.state.stage)) this.update({ trackingLost: lost });
    }, 500);
  }
  private resumeCamera() {
    const generation = this.generation;
    void Promise.resolve(this.adapter?.resume()).catch(error => {
      if (generation !== this.generation) return;
      this.finishTask('', 'exited'); this.stopTimers(); this.adapter?.stop();
      if (this.session) this.session.status = 'exited';
      this.update({ stage: 'error', error: `恢复摄像头失败。${cameraError(error)} 请先下载已有记录，再重试。` });
    });
  }
  private beginCalibration() {
    if (!this.session) return;
    ++this.session.calibration_attempts;
    this.viewport = [window.innerWidth, window.innerHeight];
    window.scrollTo(0, 0); this.resumeCamera(); this.adapter?.preview(true);
    this.update({ stage: 'calibration', calibrationPoint: 0, calibrationClicks: 0, trackingLost: false, error: '' }); this.monitorTracking();
  }
  async recalibrate() {
    this.stopTimers(); this.adapter?.pause();
    const generation = ++this.generation;
    try { await this.adapter?.reset(); if (generation === this.generation) this.beginCalibration(); }
    catch { this.update({ stage: 'error', error: '校准重置失败，请退出并重新开始。' }); this.adapter?.stop(); }
  }
  calibrationClick() {
    if (this.state.stage !== 'calibration') return;
    const [x, y] = calibrationPositions[this.state.calibrationPoint];
    this.adapter?.calibrate(x * window.innerWidth, y * window.innerHeight);
    const count = this.state.calibrationClicks + 1;
    if (count < captureConfig.calibrationClicks) this.update({ calibrationClicks: count });
    else if (this.state.calibrationPoint < 8) this.update({ calibrationPoint: this.state.calibrationPoint + 1, calibrationClicks: 0 });
    else { this.adapter?.preview(false); this.update({ stage: 'validation-ready' }); }
  }
  startValidation() {
    if (this.state.stage !== 'validation-ready') return;
    this.validationPoints = []; this.validationStart = this.now(); this.nextValidationPoint(0);
  }
  private nextValidationPoint(index: number) {
    if (!this.session) return;
    this.pointStart = this.now(); this.pointSamplesStart = this.session.samples.length;
    this.update({ stage: 'validation', validationIndex: index });
    this.validationTimer = window.setTimeout(() => {
      if (this.state.stage !== 'validation' || !this.session) return;
      const [x, y] = validationPositions[index];
      this.validationPoints.push(validationPoint(x * window.innerWidth, y * window.innerHeight, this.session.samples.slice(this.pointSamplesStart)));
      if (index < 4) this.nextValidationPoint(index + 1);
      else {
        this.session.validations.push(evaluateValidation(this.validationPoints, captureConfig, this.validationStart, this.now()));
        this.adapter?.pause(); this.update({ stage: 'quality' });
      }
    }, captureConfig.validationDurationMs);
  }
  proceed() {
    if (this.state.stage !== 'quality' || !this.session?.validations.at(-1)?.passed) return;
    this.update({ stage: 'intro', error: '', trackingLost: false });
  }
  startTask() {
    if (this.state.stage !== 'intro' || !this.session?.validations.at(-1)?.passed) return;
    this.taskStart = this.now(); this.pausedMs = 0; this.attemptId = crypto.randomUUID();
    window.scrollTo(0, 0); this.adapter?.preview(false); this.resumeCamera();
    this.update({ stage: 'task', trackingLost: false }); this.monitorTracking();
  }
  finishTask(answer: string, reason: TaskRecord['end_reason'] = 'submitted') {
    if (!this.session || !['task', 'paused'].includes(this.state.stage) || !this.attemptId) return;
    const end = this.now();
    if (this.state.stage === 'paused') this.pausedMs += end - this.pauseStart;
    const task = this.currentTask;
    this.session.tasks.push({ attempt_id: this.attemptId, task_id: task.id, target_aoi: task.targetAoi, order: this.state.taskIndex + 1, answer,
      viewport: [...this.viewport], dpr: window.devicePixelRatio, started_at_ms: this.taskStart, ended_at_ms: end, paused_ms: this.pausedMs, completion_time_ms: activeDuration(this.taskStart, end, this.pausedMs),
      completed: reason === 'submitted', correct: reason === 'submitted' && isCorrect(answer, task.acceptedAnswers), end_reason: reason });
    this.attemptId = ''; this.adapter?.pause(); clearInterval(this.lostTimer);
    if (reason === 'viewport-changed' || reason === 'navigation' || reason === 'exited') return;
    if (this.state.taskIndex === 0) this.update({ stage: 'intro', taskIndex: 1, trackingLost: false });
    else { this.adapter?.stop(); this.update({ stage: 'feedback', trackingLost: false }); }
  }
  event(type: BehaviorEvent['type'], detail: BehaviorEvent['detail']) {
    if (this.session) this.session.events.push({ type, detail, task_id: this.attemptId ? this.currentTask.id : null, attempt_id: this.attemptId || null, t_ms: this.now() });
  }
  hidden() {
    this.event('visibility', { hidden: true });
    if (this.state.stage === 'task') {
      this.pauseStart = this.now(); this.adapter?.pause(); this.update({ stage: 'paused' }); this.event('pause', { reason: 'hidden' });
    } else if (['calibration', 'validation', 'validation-ready'].includes(this.state.stage)) {
      this.stopTimers(); this.adapter?.pause(); this.update({ stage: 'paused' });
    }
  }
  visible() { this.event('visibility', { hidden: false }); }
  resume() {
    if (this.state.stage !== 'paused' || document.hidden) return;
    if (this.attemptId) {
      this.pausedMs += this.now() - this.pauseStart; this.event('resume', {}); this.resumeCamera(); this.update({ stage: 'task' }); this.monitorTracking();
    } else void this.recalibrate();
  }
  resized() {
    if (this.viewport[0] === window.innerWidth && this.viewport[1] === window.innerHeight) return;
    if (!['calibration', 'validation', 'validation-ready', 'quality', 'intro', 'task', 'paused'].includes(this.state.stage)) return;
    this.event('resize', { width: window.innerWidth, height: window.innerHeight });
    this.finishTask('', 'viewport-changed'); this.stopTimers(); this.adapter?.pause();
    this.update({ stage: 'paused', error: '窗口尺寸已改变。当前任务已中止并保留记录，继续前需要重新校准。' });
  }
  submitFeedback(feedback: FeedbackRecord) {
    if (this.state.stage !== 'feedback' || !this.session) return;
    this.session.feedback = feedback; this.session.status = 'completed'; this.stopTimers(); this.adapter?.stop(); this.update({ stage: 'finished' });
  }
  private stopTimers() { clearTimeout(this.validationTimer); clearInterval(this.lostTimer); }
  exit(reason: 'navigation' | 'exited' = 'exited') {
    ++this.generation; this.finishTask('', reason); this.stopTimers(); this.adapter?.stop();
    if (this.session?.status === 'in-progress') this.session.status = 'exited';
    this.update({ stage: 'consent', error: '', trackingLost: false });
  }
  clear() { this.exit(); this.session = null; this.update({ stage: 'consent', taskIndex: 0 }); }
}
export const study = new StudyController();
