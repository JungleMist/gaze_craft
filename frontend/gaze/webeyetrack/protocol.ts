export interface FramePrediction {
  frameId: number;
  capturedAt: number;
  status: 'open' | 'closed' | 'no-face';
  modelPog?: number[];
  normPog?: number[];
}
export type WorkerRequest = { id: number } & (
  | { type: 'init'; baseUrl: string }
  | { type: 'step'; frame: ImageData; frameId: number; capturedAt: number }
  | { type: 'calibrate'; frameId: number; target: [number, number] }
  | { type: 'fit'; viewport: [number, number] } | { type: 'reset' }
);
export interface WorkerReply { id: number; result?: FramePrediction; error?: string; }
