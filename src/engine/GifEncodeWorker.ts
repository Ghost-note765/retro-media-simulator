import { encodeAnimatedGifBytes, type GifRawFrame } from './GifEncoder';

export interface GifWorkerFramePayload {
  buffer: ArrayBuffer;
  width: number;
  height: number;
  delayCs: number;
}

export interface GifWorkerRequest {
  id: number;
  frames: GifWorkerFramePayload[];
  width: number;
  height: number;
  dither: boolean;
}

export type GifWorkerMessage =
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'done'; buffer: ArrayBuffer }
  | { id: number; type: 'error'; error: string };

if (typeof self !== 'undefined' && typeof (self as unknown as Worker).postMessage === 'function') {
  self.onmessage = (ev: MessageEvent<GifWorkerRequest>) => {
    const { id, frames, width, height, dither } = ev.data;
    try {
      const rawFrames: GifRawFrame[] = frames.map((f) => ({
        data: new Uint8ClampedArray(f.buffer),
        width: f.width,
        height: f.height,
        delayCs: f.delayCs,
      }));
      const encoded = encodeAnimatedGifBytes(rawFrames, width, height, dither, (done, total) => {
        const prog: GifWorkerMessage = { id, type: 'progress', done, total };
        self.postMessage(prog);
      });
      const doneMsg: GifWorkerMessage = { id, type: 'done', buffer: encoded.buffer };
      (self as unknown as Worker).postMessage(doneMsg, [encoded.buffer]);
    } catch (err) {
      const errMsg: GifWorkerMessage = {
        id,
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      };
      self.postMessage(errMsg);
    }
  };
}
