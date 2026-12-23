/*
  CpuPassWorker.ts — Dedicated Web Worker for CPU-grade deterministic passes:
  1. True Serpentine Floyd-Steinberg Error Diffusion (RGB bit-depth / Web 216 / 16-color VGA / 1-bit Mono)
  2. True Bill Atkinson 1984 6/8 Error Diffusion (Macintosh / Thermal Fax crisp 1-bit & indexed palettes)
  3. True Multi-Generation JPEG Re-encoding (real browser libjpeg encode/decode loop)
*/

export type CpuDitherColorMode = 'bitdepth' | 'web216' | 'vga16' | 'mono1bit';

export interface CpuDitherTask {
  type: 'floyd_steinberg' | 'atkinson';
  colorMode: CpuDitherColorMode;
  bitDepth: number;
  strength: number;
}

export interface CpuJpegTask {
  type: 'real_jpeg';
  quality: number; // 5..95
  passes: number;  // 1..8
}

export type CpuPassTask = CpuDitherTask | CpuJpegTask;

export interface CpuWorkerRequest {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer; // RGBA Uint8ClampedArray backing buffer
  tasks: CpuPassTask[];
}

export interface CpuWorkerResponse {
  id: number;
  width: number;
  height: number;
  buffer?: ArrayBuffer;
  error?: string;
}

const VGA16: [number, number, number][] = [
  [0, 0, 0],
  [128, 0, 0],
  [0, 128, 0],
  [128, 128, 0],
  [0, 0, 128],
  [128, 0, 128],
  [0, 128, 128],
  [192, 192, 192],
  [128, 128, 128],
  [255, 0, 0],
  [0, 255, 0],
  [255, 255, 0],
  [0, 0, 255],
  [255, 0, 255],
  [0, 255, 255],
  [255, 255, 255],
];

function quantizeColor(
  r: number,
  g: number,
  b: number,
  colorMode: CpuDitherColorMode,
  bitDepth: number
): [number, number, number] {
  const cr = Math.max(0, Math.min(255, r));
  const cg = Math.max(0, Math.min(255, g));
  const cb = Math.max(0, Math.min(255, b));

  if (colorMode === 'mono1bit') {
    const luma = cr * 0.299 + cg * 0.587 + cb * 0.114;
    const v = luma >= 127.5 ? 255 : 0;
    return [v, v, v];
  }

  if (colorMode === 'web216') {
    const step = 51; // 255 / 5
    return [
      Math.round(cr / step) * step,
      Math.round(cg / step) * step,
      Math.round(cb / step) * step,
    ];
  }

  if (colorMode === 'vga16') {
    let best = VGA16[0];
    let bestDist = Infinity;
    for (let i = 0; i < VGA16.length; i++) {
      const p = VGA16[i];
      const dr = cr - p[0];
      const dg = cg - p[1];
      const db = cb - p[2];
      const dist = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
      if (dist < bestDist) {
        bestDist = dist;
        best = p;
      }
    }
    return best;
  }

  const bits = Math.max(1, Math.min(8, Math.round(bitDepth)));
  const levels = (1 << bits) - 1;
  return [
    Math.round((cr / 255) * levels) * (255 / levels),
    Math.round((cg / 255) * levels) * (255 / levels),
    Math.round((cb / 255) * levels) * (255 / levels),
  ];
}

export function applyFloydSteinberg(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  task: CpuDitherTask
): void {
  const len = width * height;
  const buf = new Float32Array(len * 3);
  for (let i = 0; i < len; i++) {
    buf[i * 3] = rgba[i * 4];
    buf[i * 3 + 1] = rgba[i * 4 + 1];
    buf[i * 3 + 2] = rgba[i * 4 + 2];
  }

  const str = Math.max(0, Math.min(1.25, task.strength));

  for (let y = 0; y < height; y++) {
    const leftToRight = (y & 1) === 0;
    const xStart = leftToRight ? 0 : width - 1;
    const xEnd = leftToRight ? width : -1;
    const dx = leftToRight ? 1 : -1;

    for (let x = xStart; x !== xEnd; x += dx) {
      const idx = (y * width + x) * 3;
      const oldR = buf[idx];
      const oldG = buf[idx + 1];
      const oldB = buf[idx + 2];

      const [newR, newG, newB] = quantizeColor(oldR, oldG, oldB, task.colorMode, task.bitDepth);
      const outIdx = (y * width + x) * 4;
      rgba[outIdx] = Math.round(newR);
      rgba[outIdx + 1] = Math.round(newG);
      rgba[outIdx + 2] = Math.round(newB);

      const errR = (oldR - newR) * str;
      const errG = (oldG - newG) * str;
      const errB = (oldB - newB) * str;

      const spread = (nx: number, ny: number, w: number) => {
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
        const ni = (ny * width + nx) * 3;
        buf[ni] += errR * w;
        buf[ni + 1] += errG * w;
        buf[ni + 2] += errB * w;
      };

      spread(x + dx, y, 7 / 16);
      spread(x - dx, y + 1, 3 / 16);
      spread(x, y + 1, 5 / 16);
      spread(x + dx, y + 1, 1 / 16);
    }
  }
}

/**
 * Genuine Bill Atkinson (1984) 6/8 Error Diffusion:
 * Distributes 1/8 of quantization error to 6 neighbors (discarding 2/8) for airy highlights
 * and crisp deep blacks characteristic of classic Macintosh & thermal/fax printers.
 */
export function applyAtkinsonDither(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  task: CpuDitherTask
): void {
  const len = width * height;
  const buf = new Float32Array(len * 3);
  for (let i = 0; i < len; i++) {
    buf[i * 3] = rgba[i * 4];
    buf[i * 3 + 1] = rgba[i * 4 + 1];
    buf[i * 3 + 2] = rgba[i * 4 + 2];
  }

  const str = Math.max(0, Math.min(1.25, task.strength));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const oldR = buf[idx];
      const oldG = buf[idx + 1];
      const oldB = buf[idx + 2];

      const [newR, newG, newB] = quantizeColor(oldR, oldG, oldB, task.colorMode, task.bitDepth);
      const outIdx = (y * width + x) * 4;
      rgba[outIdx] = Math.round(newR);
      rgba[outIdx + 1] = Math.round(newG);
      rgba[outIdx + 2] = Math.round(newB);

      const errR = ((oldR - newR) * str) / 8;
      const errG = ((oldG - newG) * str) / 8;
      const errB = ((oldB - newB) * str) / 8;

      const spread = (nx: number, ny: number) => {
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
        const ni = (ny * width + nx) * 3;
        buf[ni] += errR;
        buf[ni + 1] += errG;
        buf[ni + 2] += errB;
      };

      spread(x + 1, y);
      spread(x + 2, y);
      spread(x - 1, y + 1);
      spread(x, y + 1);
      spread(x + 1, y + 1);
      spread(x, y + 2);
    }
  }
}

export async function applyRealJpegReencode(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  task: CpuJpegTask
): Promise<Uint8ClampedArray> {
  const passes = Math.max(1, Math.min(10, Math.round(task.passes)));
  const quality = Math.max(0.05, Math.min(0.95, task.quality / 100));

  if (typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return rgba;

    const copy = new Uint8ClampedArray(rgba.length);
    copy.set(rgba);
    ctx.putImageData(new ImageData(copy, width, height), 0, 0);

    for (let i = 0; i < passes; i++) {
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
      const bmp = await createImageBitmap(blob);
      ctx.drawImage(bmp, 0, 0, width, height);
      bmp.close();
    }
    return ctx.getImageData(0, 0, width, height).data;
  }

  return rgba;
}

// Worker message entrypoint (only executes when running inside a DedicatedWorkerGlobalScope)
const workerSelf = globalThis as unknown as {
  postMessage?: (message: CpuWorkerResponse, transfer?: Transferable[]) => void;
  onmessage?: ((ev: MessageEvent<CpuWorkerRequest>) => void) | null;
  document?: Document;
};

if (typeof workerSelf.document === 'undefined' && typeof workerSelf.postMessage === 'function') {
  workerSelf.onmessage = async (ev: MessageEvent<CpuWorkerRequest>) => {
    const { id, width, height, buffer, tasks } = ev.data;
    try {
      let data: Uint8ClampedArray<ArrayBufferLike> = new Uint8ClampedArray(buffer);
      for (const task of tasks) {
        if (task.type === 'floyd_steinberg') {
          applyFloydSteinberg(data, width, height, task);
        } else if (task.type === 'atkinson') {
          applyAtkinsonDither(data, width, height, task);
        } else if (task.type === 'real_jpeg') {
          data = await applyRealJpegReencode(data, width, height, task);
        }
      }
      const outCopy = new Uint8ClampedArray(data.length);
      outCopy.set(data);
      const outBuf = outCopy.buffer;
      workerSelf.postMessage!({ id, width, height, buffer: outBuf }, [outBuf]);
    } catch (err) {
      workerSelf.postMessage!({
        id,
        width,
        height,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };
}
