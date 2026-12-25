/**
 * Pure zero-dependency deterministic GIF89a animated encoder.
 * Uses a 256-color structured palette (6x6x6 RGB cube = 216 + 40-step neutral grayscale ramp)
 * with optional Floyd-Steinberg error diffusion and standard variable-width LZW compression.
 */

export interface GifEncodeFrame {
  imageData: ImageData;
  delayCs: number; // centiseconds (1/100s), e.g., 8 = 12.5fps
}

function build256Palette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  // 0..215: 6x6x6 RGB cube
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[idx++] = Math.round((r * 255) / 5);
        pal[idx++] = Math.round((g * 255) / 5);
        pal[idx++] = Math.round((b * 255) / 5);
      }
    }
  }
  // 216..255: 40 extra neutral grays for clean gradients & B&W scenes
  for (let i = 0; i < 40; i++) {
    const v = Math.round(((i + 1) * 255) / 41);
    pal[idx++] = v;
    pal[idx++] = v;
    pal[idx++] = v;
  }
  return pal;
}

function findNearestIndex(r: number, g: number, b: number, pal: Uint8Array): number {
  const cr = Math.max(0, Math.min(255, r));
  const cg = Math.max(0, Math.min(255, g));
  const cb = Math.max(0, Math.min(255, b));

  // Direct O(1) lookup in 6x6x6 cube
  const ri = Math.round((cr * 5) / 255);
  const gi = Math.round((cg * 5) / 255);
  const bi = Math.round((cb * 5) / 255);
  let bestIdx = ri * 36 + gi * 6 + bi;
  let dr = cr - pal[bestIdx * 3];
  let dg = cg - pal[bestIdx * 3 + 1];
  let db = cb - pal[bestIdx * 3 + 2];
  let bestDist = dr * dr + dg * dg + db * db;

  // Also check nearest neutral gray ramp entry when near-gray
  const maxC = Math.max(cr, cg, cb);
  const minC = Math.min(cr, cg, cb);
  if (maxC - minC < 24) {
    const avg = (cr + cg + cb) / 3;
    const gSlot = Math.max(0, Math.min(39, Math.round((avg * 41) / 255) - 1));
    const gIdx = 216 + gSlot;
    const gv = pal[gIdx * 3];
    const gDist = (cr - gv) * (cr - gv) + (cg - gv) * (cg - gv) + (cb - gv) * (cb - gv);
    if (gDist < bestDist) {
      bestIdx = gIdx;
    }
  }
  return bestIdx;
}

export interface GifRawFrame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  delayCs: number;
}

function quantizeRawToIndices(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  pal: Uint8Array,
  dither: boolean
): Uint8Array {
  const len = width * height;
  const indices = new Uint8Array(len);

  if (!dither) {
    for (let i = 0; i < len; i++) {
      indices[i] = findNearestIndex(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], pal);
    }
    return indices;
  }

  const buf = new Float32Array(len * 3);
  for (let i = 0; i < len; i++) {
    buf[i * 3] = data[i * 4];
    buf[i * 3 + 1] = data[i * 4 + 1];
    buf[i * 3 + 2] = data[i * 4 + 2];
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pIdx = y * width + x;
      const bIdx = pIdx * 3;
      const oldR = buf[bIdx];
      const oldG = buf[bIdx + 1];
      const oldB = buf[bIdx + 2];

      const ci = findNearestIndex(oldR, oldG, oldB, pal);
      indices[pIdx] = ci;

      const errR = oldR - pal[ci * 3];
      const errG = oldG - pal[ci * 3 + 1];
      const errB = oldB - pal[ci * 3 + 2];

      const spread = (nx: number, ny: number, w: number) => {
        if (nx < 0 || nx >= width || ny >= height) return;
        const ni = (ny * width + nx) * 3;
        buf[ni] += errR * w;
        buf[ni + 1] += errG * w;
        buf[ni + 2] += errB * w;
      };
      spread(x + 1, y, 7 / 16);
      spread(x - 1, y + 1, 3 / 16);
      spread(x, y + 1, 5 / 16);
      spread(x + 1, y + 1, 1 / 16);
    }
  }
  return indices;
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  // Flat hash table for fast LZW dictionary lookup (prefix << 8 | suffix)
  const dict = new Map<number, number>();

  const outBytes: number[] = [];
  let bitAcc = 0;
  let bitCount = 0;

  const emit = (code: number, bits: number) => {
    bitAcc |= code << bitCount;
    bitCount += bits;
    while (bitCount >= 8) {
      outBytes.push(bitAcc & 0xff);
      bitAcc >>= 8;
      bitCount -= 8;
    }
  };

  emit(clearCode, codeSize);
  let prefix = indices[0];

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      emit(prefix, codeSize);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      } else {
        emit(clearCode, codeSize);
        dict.clear();
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      }
      prefix = k;
    }
  }

  emit(prefix, codeSize);
  emit(eoiCode, codeSize);
  if (bitCount > 0) {
    outBytes.push(bitAcc & 0xff);
  }
  return new Uint8Array(outBytes);
}

export function encodeAnimatedGifBytes(
  frames: GifRawFrame[],
  width: number,
  height: number,
  dither = true,
  onFrameProgress?: (done: number, total: number) => void
): Uint8Array<ArrayBuffer> {
  if (frames.length === 0) throw new Error('没有可编码的 GIF 帧。');
  const pal = build256Palette();

  let cap = Math.max(4096, Math.round(width * height * frames.length * 0.45) + 2048);
  let buf = new Uint8Array(new ArrayBuffer(cap));
  let pos = 0;

  const ensure = (extra: number) => {
    if (pos + extra <= cap) return;
    while (pos + extra > cap) cap *= 2;
    const next = new Uint8Array(new ArrayBuffer(cap));
    next.set(buf.subarray(0, pos));
    buf = next;
  };
  const pushByte = (b: number) => {
    ensure(1);
    buf[pos++] = b & 0xff;
  };
  const writeStr = (s: string) => {
    ensure(s.length);
    for (let i = 0; i < s.length; i++) buf[pos++] = s.charCodeAt(i);
  };
  const writeU16 = (v: number) => {
    ensure(2);
    buf[pos++] = v & 0xff;
    buf[pos++] = (v >> 8) & 0xff;
  };

  // Header
  writeStr('GIF89a');

  // Logical Screen Descriptor (Global Color Table 256 colors -> packed 0xF7)
  writeU16(width);
  writeU16(height);
  pushByte(0xf7);
  pushByte(0x00);
  pushByte(0x00);

  // Global Color Table (768 bytes)
  ensure(pal.length);
  buf.set(pal, pos);
  pos += pal.length;

  // NETSCAPE 2.0 Application Extension (infinite loop)
  pushByte(0x21);
  pushByte(0xff);
  pushByte(0x0b);
  writeStr('NETSCAPE2.0');
  pushByte(0x03);
  pushByte(0x01);
  pushByte(0x00);
  pushByte(0x00);
  pushByte(0x00);

  for (let fIdx = 0; fIdx < frames.length; fIdx++) {
    const frame = frames[fIdx];
    const delayCs = Math.max(2, Math.min(65535, Math.round(frame.delayCs)));
    // Graphic Control Extension
    pushByte(0x21);
    pushByte(0xf9);
    pushByte(0x04);
    pushByte(0x04);
    writeU16(delayCs);
    pushByte(0x00);
    pushByte(0x00);

    // Image Descriptor
    pushByte(0x2c);
    writeU16(0);
    writeU16(0);
    writeU16(width);
    writeU16(height);
    pushByte(0x00);

    // LZW Image Data
    pushByte(0x08);
    const indices = quantizeRawToIndices(frame.data, width, height, pal, dither);
    const compressed = lzwEncode(indices, 8);
    let offset = 0;
    while (offset < compressed.length) {
      const chunkLen = Math.min(255, compressed.length - offset);
      ensure(chunkLen + 1);
      buf[pos++] = chunkLen;
      buf.set(compressed.subarray(offset, offset + chunkLen), pos);
      pos += chunkLen;
      offset += chunkLen;
    }
    pushByte(0x00);
    onFrameProgress?.(fIdx + 1, frames.length);
  }

  // GIF Trailer
  pushByte(0x3b);
  const finalBuf = new ArrayBuffer(pos);
  const out = new Uint8Array(finalBuf);
  out.set(buf.subarray(0, pos));
  return out;
}

export function encodeAnimatedGif(
  frames: GifEncodeFrame[],
  width: number,
  height: number,
  dither = true
): Blob {
  const rawFrames: GifRawFrame[] = frames.map((f) => ({
    data: f.imageData.data,
    width: f.imageData.width,
    height: f.imageData.height,
    delayCs: f.delayCs,
  }));
  const bytes = encodeAnimatedGifBytes(rawFrames, width, height, dither);
  return new Blob([bytes], { type: 'image/gif' });
}
