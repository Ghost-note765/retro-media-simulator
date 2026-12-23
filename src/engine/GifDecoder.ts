/**
 * Pure zero-dependency GIF87a / GIF89a animated frame decoder.
 * Works offline in all browsers (Chrome, Safari, iOS WebView, Firefox) without ImageDecoder dependency.
 */

export interface DecodedGifFrame {
  canvas: HTMLCanvasElement;
  delayMs: number;
}

export interface DecodedGif {
  width: number;
  height: number;
  frames: DecodedGifFrame[];
  totalDurationMs: number;
  cappedWarning?: string;
}

function lzwDecode(minCodeSize: number, data: Uint8Array, pixelCount: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4096);

  for (let i = 0; i < clearCode; i++) {
    prefix[i] = -1;
    suffix[i] = i;
  }

  const out = new Uint8Array(pixelCount);
  let outPos = 0;

  let bitPos = 0;
  const totalBits = data.length * 8;
  const readCode = (bits: number): number => {
    if (bitPos + bits > totalBits) return eoiCode;
    let val = 0;
    for (let i = 0; i < bits; i++) {
      const byteIdx = (bitPos + i) >> 3;
      const bitIdx = (bitPos + i) & 7;
      if ((data[byteIdx] >> bitIdx) & 1) {
        val |= 1 << i;
      }
    }
    bitPos += bits;
    return val;
  };

  let prevCode = -1;
  let firstChar = 0;

  while (outPos < pixelCount) {
    const code = readCode(codeSize);
    if (code === eoiCode) break;

    if (code === clearCode) {
      codeSize = minCodeSize + 1;
      nextCode = eoiCode + 1;
      prevCode = -1;
      continue;
    }

    if (prevCode === -1) {
      if (code < clearCode) {
        out[outPos++] = suffix[code];
        firstChar = suffix[code];
        prevCode = code;
      }
      continue;
    }

    let inCode = code;
    let stackPos = 0;
    if (code >= nextCode) {
      stack[stackPos++] = firstChar;
      inCode = prevCode;
    }

    let guard = 0;
    while (inCode >= clearCode && guard++ < 4096) {
      stack[stackPos++] = suffix[inCode];
      inCode = prefix[inCode];
    }
    firstChar = suffix[inCode & 0xfff];
    stack[stackPos++] = firstChar;

    while (stackPos > 0 && outPos < pixelCount) {
      out[outPos++] = stack[--stackPos];
    }

    if (nextCode < 4096) {
      prefix[nextCode] = prevCode;
      suffix[nextCode] = firstChar;
      nextCode++;
      if (nextCode >= (1 << codeSize) && codeSize < 12) {
        codeSize++;
      }
    }
    prevCode = code;
  }

  return out;
}

export function decodeGifArrayBuffer(
  buffer: ArrayBuffer,
  maxFrames = 300,
  maxLongSide = 800
): DecodedGif {
  const bytes = new Uint8Array(buffer);
  let pos = 0;

  const header = String.fromCharCode(...bytes.slice(0, 6));
  if (header !== 'GIF87a' && header !== 'GIF89a') {
    throw new Error('无效的 GIF 文件头。');
  }
  pos = 6;

  const width = bytes[pos] | (bytes[pos + 1] << 8);
  const height = bytes[pos + 2] | (bytes[pos + 3] << 8);
  const packed = bytes[pos + 4];
  const hasGlobalCT = (packed & 0x80) !== 0;
  const globalCTSize = 1 << ((packed & 0x07) + 1);
  pos += 7; // width(2), height(2), packed(1), bgIndex(1), aspect(1)

  let globalCT: Uint8Array | null = null;
  if (hasGlobalCT) {
    globalCT = bytes.slice(pos, pos + globalCTSize * 3);
    pos += globalCTSize * 3;
  }

  const readSubBlocks = (): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (pos < bytes.length) {
      const len = bytes[pos++];
      if (len === 0) break;
      chunks.push(bytes.slice(pos, pos + len));
      total += len;
      pos += len;
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    return merged;
  };

  const scaleRatio =
    Math.max(width, height) > maxLongSide ? maxLongSide / Math.max(width, height) : 1;
  const outW = Math.max(1, Math.round(width * scaleRatio));
  const outH = Math.max(1, Math.round(height * scaleRatio));
  let hitFrameCap = false;

  // Persistent composition canvas
  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const compCtx = compCanvas.getContext('2d');
  if (!compCtx) throw new Error('无法创建 GIF 解码画布。');

  const frames: DecodedGifFrame[] = [];
  let delayMs = 100;
  let disposal = 0;
  let transparentIdx = -1;

  while (pos < bytes.length) {
    const blockId = bytes[pos++];
    if (blockId === 0x3b) break; // Trailer

    if (blockId === 0x21) {
      // Extension block
      const label = bytes[pos++];
      if (label === 0xf9) {
        // Graphic Control Extension
        const blockSize = bytes[pos++];
        const gcPacked = bytes[pos];
        disposal = (gcPacked >> 2) & 0x07;
        const hasTransparent = (gcPacked & 0x01) !== 0;
        const delayCs = bytes[pos + 1] | (bytes[pos + 2] << 8);
        delayMs = delayCs <= 1 ? 100 : delayCs * 10;
        transparentIdx = hasTransparent ? bytes[pos + 3] : -1;
        pos += blockSize;
        if (bytes[pos] === 0) pos++;
      } else {
        readSubBlocks();
      }
      continue;
    }

    if (blockId === 0x2c) {
      // Image Descriptor
      const left = bytes[pos] | (bytes[pos + 1] << 8);
      const top = bytes[pos + 2] | (bytes[pos + 3] << 8);
      const fw = bytes[pos + 4] | (bytes[pos + 5] << 8);
      const fh = bytes[pos + 6] | (bytes[pos + 7] << 8);
      const imgPacked = bytes[pos + 8];
      pos += 9;

      const hasLocalCT = (imgPacked & 0x80) !== 0;
      const interlaced = (imgPacked & 0x40) !== 0;
      const localCTSize = 1 << ((imgPacked & 0x07) + 1);

      let colorTable = globalCT;
      if (hasLocalCT) {
        colorTable = bytes.slice(pos, pos + localCTSize * 3);
        pos += localCTSize * 3;
      }

      const minCodeSize = bytes[pos++];
      const lzwData = readSubBlocks();
      const indices = lzwDecode(minCodeSize, lzwData, fw * fh);

      // Save state if disposal == 3 (restore previous)
      const prevImageData =
        disposal === 3 ? compCtx.getImageData(0, 0, width, height) : null;

      // De-interlace row mapping if needed
      const rowOrder = new Int32Array(fh);
      if (interlaced) {
        const starts = [0, 4, 2, 1];
        const steps = [8, 8, 4, 2];
        let srcRow = 0;
        for (let pass = 0; pass < 4; pass++) {
          for (let y = starts[pass]; y < fh; y += steps[pass]) {
            rowOrder[srcRow++] = y;
          }
        }
      } else {
        for (let y = 0; y < fh; y++) rowOrder[y] = y;
      }

      const compData = compCtx.getImageData(0, 0, width, height);
      const px = compData.data;

      if (colorTable) {
        for (let sy = 0; sy < fh; sy++) {
          const dy = top + rowOrder[sy];
          if (dy < 0 || dy >= height) continue;
          for (let sx = 0; sx < fw; sx++) {
            const dx = left + sx;
            if (dx < 0 || dx >= width) continue;
            const cIdx = indices[sy * fw + sx];
            if (cIdx === transparentIdx) continue;
            const ctOff = cIdx * 3;
            const dstOff = (dy * width + dx) * 4;
            px[dstOff] = colorTable[ctOff];
            px[dstOff + 1] = colorTable[ctOff + 1];
            px[dstOff + 2] = colorTable[ctOff + 2];
            px[dstOff + 3] = 255;
          }
        }
      }
      compCtx.putImageData(compData, 0, 0);

      // Snapshot composited frame (scaled cleanly if over mobile memory cap — P1 #10)
      if (frames.length < maxFrames) {
        const frameCanvas = document.createElement('canvas');
        frameCanvas.width = outW;
        frameCanvas.height = outH;
        const fCtx = frameCanvas.getContext('2d')!;
        fCtx.imageSmoothingEnabled = scaleRatio < 1;
        fCtx.drawImage(compCanvas, 0, 0, outW, outH);
        frames.push({ canvas: frameCanvas, delayMs });
      } else {
        hitFrameCap = true;
      }

      // Apply disposal for next frame
      if (disposal === 2) {
        compCtx.clearRect(left, top, fw, fh);
      } else if (disposal === 3 && prevImageData) {
        compCtx.putImageData(prevImageData, 0, 0);
      }

      // Reset GCE defaults
      delayMs = 100;
      disposal = 0;
      transparentIdx = -1;
    }
  }

  if (frames.length === 0) {
    throw new Error('GIF 中未解码出任何有效帧。');
  }

  const totalDurationMs = frames.reduce((sum, f) => sum + f.delayMs, 0);
  const warnings: string[] = [];
  if (scaleRatio < 1) {
    warnings.push(`尺寸 ${width}×${height} 已缩放至 ${outW}×${outH} 以防移动端内存溢出`);
  }
  if (hitFrameCap) {
    warnings.push(`帧数超过上限，已截取前 ${maxFrames} 帧`);
  }
  return {
    width: outW,
    height: outH,
    frames,
    totalDurationMs,
    cappedWarning: warnings.length > 0 ? warnings.join('；') : undefined,
  };
}
