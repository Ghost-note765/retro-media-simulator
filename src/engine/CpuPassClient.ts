import type { FilterNodeConfig } from '../types/pipeline';
import {
  applyAtkinsonDither,
  applyFloydSteinberg,
  type CpuDitherColorMode,
  type CpuPassTask,
  type CpuWorkerRequest,
  type CpuWorkerResponse,
} from './CpuPassWorker';

let reqIdCounter = 1;
let workerInstance: Worker | null = null;
const pendingMap = new Map<
  number,
  { resolve: (data: ImageData) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (workerInstance) return workerInstance;
  try {
    workerInstance = new Worker(new URL('./CpuPassWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (ev: MessageEvent<CpuWorkerResponse>) => {
      const { id, width, height, buffer, error } = ev.data;
      const entry = pendingMap.get(id);
      if (!entry) return;
      pendingMap.delete(id);
      if (error || !buffer) {
        entry.reject(new Error(error || 'CPU Worker 未返回像素数据。'));
        return;
      }
      entry.resolve(new ImageData(new Uint8ClampedArray(buffer), width, height));
    };
    workerInstance.onerror = (ev) => {
      for (const entry of pendingMap.values()) {
        entry.reject(new Error(ev.message || 'CPU Worker 异常'));
      }
      pendingMap.clear();
      workerInstance = null;
    };
    return workerInstance;
  } catch {
    return null;
  }
}

/**
 * Inspect enabled pipeline nodes and extract any CPU-grade refinement tasks
 * (true Floyd-Steinberg error diffusion or true multi-generation JPEG re-encoding).
 */
export function extractCpuExportTasks(nodes: FilterNodeConfig[]): CpuPassTask[] {
  const tasks: CpuPassTask[] = [];
  for (const node of nodes) {
    if (!node.enabled) continue;
    if (
      node.shaderId === 'quantize_dither' &&
      (node.params.ditherMode === 'floyd_steinberg' || node.params.ditherMode === 'atkinson')
    ) {
      const cm = String(node.params.colorMode ?? 'bitdepth');
      const colorMode: CpuDitherColorMode =
        cm === 'web216' || cm === 'vga16' || cm === 'mono1bit' ? cm : 'bitdepth';
      tasks.push({
        type: node.params.ditherMode === 'atkinson' ? 'atkinson' : 'floyd_steinberg',
        colorMode,
        bitDepth: Number(node.params.bitDepth ?? 5),
        strength: Number(node.params.ditherStrength ?? 0.85),
      });
    }
    if (node.shaderId === 'jpeg_mpeg_artifact' && Boolean(node.params.realCpuJpegOnExport)) {
      tasks.push({
        type: 'real_jpeg',
        quality: Number(node.params.quality ?? 28),
        passes: Number(node.params.passes ?? 2),
      });
    }
  }
  return tasks;
}

async function applyRealJpegMainThreadFallback(
  imageData: ImageData,
  quality: number,
  passes: number
): Promise<ImageData> {
  const canvas = document.createElement('canvas');
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageData;
  ctx.putImageData(imageData, 0, 0);

  const q = Math.max(0.05, Math.min(0.95, quality / 100));
  const count = Math.max(1, Math.min(10, Math.round(passes)));
  for (let i = 0; i < count; i++) {
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', q));
    if (!blob) break;
    const url = URL.createObjectURL(blob);
    await new Promise<void>((res, rej) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        res();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        rej(new Error('JPEG 解码失败'));
      };
      img.src = url;
    });
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Execute CPU-grade tasks (Floyd-Steinberg / real multi-generation JPEG) off the main thread
 * via CpuPassWorker, with automatic main-thread fallback if Worker/OffscreenCanvas is unavailable.
 */
export async function runCpuPassTasks(
  imageData: ImageData,
  tasks: CpuPassTask[]
): Promise<ImageData> {
  if (tasks.length === 0) return imageData;

  const worker = getWorker();
  if (worker) {
    try {
      const id = ++reqIdCounter;
      const copy = new Uint8ClampedArray(imageData.data.length);
      copy.set(imageData.data);
      const buffer = copy.buffer;
      const req: CpuWorkerRequest = {
        id,
        width: imageData.width,
        height: imageData.height,
        buffer,
        tasks,
      };
      return await new Promise<ImageData>((resolve, reject) => {
        pendingMap.set(id, { resolve, reject });
        worker.postMessage(req, [buffer]);
      });
    } catch {
      // Fall through to deterministic main-thread fallback
    }
  }

  let current = new ImageData(
    new Uint8ClampedArray(imageData.data),
    imageData.width,
    imageData.height
  );
  for (const task of tasks) {
    if (task.type === 'floyd_steinberg') {
      applyFloydSteinberg(current.data, current.width, current.height, task);
    } else if (task.type === 'atkinson') {
      applyAtkinsonDither(current.data, current.width, current.height, task);
    } else if (task.type === 'real_jpeg') {
      current = await applyRealJpegMainThreadFallback(current, task.quality, task.passes);
    }
  }
  return current;
}
