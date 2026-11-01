import type { FramePrediction, WorkerReply, WorkerRequest } from './protocol';
type Command = WorkerRequest extends infer Request ? Request extends { id: number } ? Omit<Request, 'id'> : never : never;
// Model loading (wasm, landmarker, tfjs warm-up) and personal fitting can be slow on first use.
const timeouts: Record<Command['type'], number> = { init: 300000, fit: 300000, step: 60000, calibrate: 60000, reset: 60000 };

export class WorkerChannel {
  private nextId = 0;
  private closed = false;
  private pending = new Map<number, { resolve: (result: FramePrediction | undefined) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  constructor(private worker: Worker) {
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const pending = this.pending.get(event.data.id);
      if (!pending) return;
      clearTimeout(pending.timer); this.pending.delete(event.data.id);
      if (event.data.error) pending.reject(new Error(event.data.error));
      else pending.resolve(event.data.result);
    };
    worker.onerror = () => this.close(new Error('WebEyeTrack 工作线程失败，请停止后重新启动。'));
    worker.onmessageerror = () => this.close(new Error('WebEyeTrack 工作线程返回了无法读取的数据。'));
  }
  request(command: Command, transfer: Transferable[] = []): Promise<FramePrediction | undefined> {
    if (this.closed) return Promise.reject(new DOMException('眼动计算已取消。', 'AbortError'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.close(new Error('WebEyeTrack 计算超时，请检查设备与模型资源后重试。')), timeouts[command.type]);
      this.pending.set(id, { resolve, reject, timer });
      try { this.worker.postMessage({ ...command, id }, transfer); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  close(error: Error = new DOMException('眼动计算已取消。', 'AbortError')): void {
    if (this.closed) return;
    this.closed = true; this.worker.terminate();
    this.pending.forEach(pending => { clearTimeout(pending.timer); pending.reject(error); });
    this.pending.clear();
  }
}
