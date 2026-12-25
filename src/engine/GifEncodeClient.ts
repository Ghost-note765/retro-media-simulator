import { encodeAnimatedGif, type GifEncodeFrame } from './GifEncoder';
import type {
  GifWorkerFramePayload,
  GifWorkerMessage,
  GifWorkerRequest,
} from './GifEncodeWorker';

let gifReqId = 1;
let gifWorker: Worker | null = null;

const gifPending = new Map<
  number,
  {
    resolve: (blob: Blob) => void;
    reject: (err: Error) => void;
    onProgress?: (done: number, total: number) => void;
  }
>();

function getGifWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (gifWorker) return gifWorker;
  try {
    gifWorker = new Worker(new URL('./GifEncodeWorker.ts', import.meta.url), {
      type: 'module',
    });
    gifWorker.onmessage = (ev: MessageEvent<GifWorkerMessage>) => {
      const msg = ev.data;
      const entry = gifPending.get(msg.id);
      if (!entry) return;
      if (msg.type === 'progress') {
        entry.onProgress?.(msg.done, msg.total);
        return;
      }
      gifPending.delete(msg.id);
      if (msg.type === 'error') {
        entry.reject(new Error(msg.error));
        return;
      }
      entry.resolve(new Blob([msg.buffer], { type: 'image/gif' }));
    };
    gifWorker.onerror = (ev) => {
      for (const entry of gifPending.values()) {
        entry.reject(new Error(ev.message || 'GIF Worker 异常'));
      }
      gifPending.clear();
      gifWorker = null;
    };
    return gifWorker;
  } catch {
    return null;
  }
}

/**
 * Encode an animated GIF off the main thread using Transferable ArrayBuffers.
 * Automatically falls back to synchronous encoding if Web Workers are unavailable.
 */
export async function encodeAnimatedGifAsync(
  frames: GifEncodeFrame[],
  width: number,
  height: number,
  dither = true,
  onProgress?: (done: number, total: number) => void
): Promise<Blob> {
  const worker = getGifWorker();
  if (!worker) {
    return encodeAnimatedGif(frames, width, height, dither);
  }

  const id = gifReqId++;
  const payloadFrames: GifWorkerFramePayload[] = [];
  const transferables: Transferable[] = [];
  for (const f of frames) {
    // Copy into clean ArrayBuffer so caller's ImageData remains intact if needed
    const copy = new Uint8ClampedArray(f.imageData.data).buffer;
    payloadFrames.push({
      buffer: copy,
      width: f.imageData.width,
      height: f.imageData.height,
      delayCs: f.delayCs,
    });
    transferables.push(copy);
  }

  const req: GifWorkerRequest = { id, frames: payloadFrames, width, height, dither };
  try {
    return await new Promise<Blob>((resolve, reject) => {
      gifPending.set(id, { resolve, reject, onProgress });
      worker.postMessage(req, transferables);
    });
  } catch {
    // Safe fallback if worker terminated unexpectedly
    return encodeAnimatedGif(frames, width, height, dither);
  }
}
