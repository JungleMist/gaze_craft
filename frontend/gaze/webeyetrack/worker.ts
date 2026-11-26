import { WebEyeTrackCore } from './core';
import type { WorkerReply, WorkerRequest } from './protocol';
const core = new WebEyeTrackCore();
let queue = Promise.resolve();
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  queue = queue.then(async () => {
    let result: WorkerReply['result'];
    try {
      switch (request.type) {
        case 'init': await core.initialize(request.baseUrl); break;
        case 'step': result = core.step(request.frame, request.frameId, request.capturedAt); break;
        case 'calibrate': core.calibrate(request.frameId, request.target); break;
        case 'fit': core.fit(request.viewport); break;
        case 'reset': core.reset(); break;
      }
      self.postMessage({ id: request.id, result } satisfies WorkerReply);
    } catch (error) {
      self.postMessage({ id: request.id, error: error instanceof Error ? error.message : '眼动计算失败。' } satisfies WorkerReply);
    }
  });
};
