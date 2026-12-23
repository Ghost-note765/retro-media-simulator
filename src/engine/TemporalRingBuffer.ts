import type { CompiledProgram } from './ShaderRegistry';
import type { FboSlot, WebGLContext } from './WebGLContext';

/**
 * TemporalRingBuffer — Manages 2–6 frame WebGL2 history ring textures for:
 * - Hard Step-Frame holding (Red Line #7: drop & hold previous frame, zero optical flow)
 * - 480i Interlacing (current field + previous field weave)
 * - GBA / 90s LCD Ghosting (multi-frame persistence decay)
 */
export class TemporalRingBuffer {
  private readonly capacity: number;
  private readonly ctx: WebGLContext;
  private slots: FboSlot[] = [];
  private heldSlot: FboSlot | null = null;
  private width = 0;
  private height = 0;
  private head = -1;
  private filledCount = 0;
  private frameIndex = 0;
  private lastStepTime = -Infinity;
  private lastMediaTick = -1;

  constructor(ctx: WebGLContext, capacity = 6) {
    this.ctx = ctx;
    this.capacity = Math.max(2, Math.min(6, capacity));
  }

  public reset(): void {
    this.head = -1;
    this.filledCount = 0;
    this.frameIndex = 0;
    this.lastStepTime = -Infinity;
    this.lastMediaTick = -1;
  }

  private ensureSize(width: number, height: number): void {
    if (this.width === width && this.height === height && this.slots.length === this.capacity && this.heldSlot) {
      return;
    }
    this.disposeSlots();
    const gl = this.ctx.gl;
    this.width = width;
    this.height = height;

    const alloc = (): FboSlot => {
      const texture = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!texture || !fbo) throw new Error('TemporalRingBuffer FBO 分配失败。');
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return { fbo, texture, width, height };
    };

    for (let i = 0; i < this.capacity; i++) {
      this.slots.push(alloc());
    }
    this.heldSlot = alloc();
    this.reset();
  }

  private copyTexToSlot(
    srcTex: WebGLTexture,
    target: FboSlot,
    blitProgram: CompiledProgram,
    getLoc: (p: CompiledProgram, name: string) => WebGLUniformLocation | null
  ): void {
    const gl = this.ctx.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(blitProgram.program);

    this.ctx.bindTextureWithSampling(0, srcTex, 'nearest');
    this.ctx.bindTextureWithSampling(1, srcTex, 'nearest');

    const uProc = getLoc(blitProgram, 'uProcessedTex');
    if (uProc) gl.uniform1i(uProc, 0);
    const uSrc = getLoc(blitProgram, 'uSourceTex');
    if (uSrc) gl.uniform1i(uSrc, 1);
    const uFlip = getLoc(blitProgram, 'uFlipY');
    if (uFlip) gl.uniform1f(uFlip, 0.0);
    const uOrig = getLoc(blitProgram, 'uShowOriginal');
    if (uOrig) gl.uniform1i(uOrig, 0);
    const uSplit = getLoc(blitProgram, 'uSplitPos');
    if (uSplit) gl.uniform1f(uSplit, -1.0);
    const uOut = getLoc(blitProgram, 'uOutputSize');
    if (uOut) gl.uniform2f(uOut, target.width, target.height);

    this.ctx.drawFullscreenTriangle();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Apply hard step-frame cadence (Red Line #7):
   * Only updates the held frame when (timeSeconds - lastStepTime) >= (1 / targetFps)
   * or on the very first frame. Never interpolates between frames.
   */
  public resolveStepFrameInput(
    incomingTex: WebGLTexture,
    width: number,
    height: number,
    timeSeconds: number,
    targetFps: number,
    mediaTick: number,
    blitProgram: CompiledProgram,
    getLoc: (p: CompiledProgram, name: string) => WebGLUniformLocation | null
  ): { effectiveTex: WebGLTexture; stepped: boolean } {
    this.ensureSize(width, height);
    const fps = Math.max(1, Math.min(60, targetFps));
    const minInterval = 1.0 / fps;

    // Detect timeline rewind / seek -> reset step clock
    if (timeSeconds + 0.001 < this.lastStepTime) {
      this.reset();
    }

    const needInitial = this.filledCount === 0;
    const isNewMediaFrame = mediaTick !== this.lastMediaTick;
    const intervalElapsed = timeSeconds - this.lastStepTime >= minInterval - 0.0005;

    if (needInitial || (isNewMediaFrame && (fps >= 59.5 || intervalElapsed))) {
      this.copyTexToSlot(incomingTex, this.heldSlot!, blitProgram, getLoc);
      this.lastStepTime = timeSeconds;
      this.lastMediaTick = mediaTick;
      return { effectiveTex: this.heldSlot!.texture, stepped: true };
    }

    // Hold previous frame rigidly (step-frame)
    return { effectiveTex: this.heldSlot!.texture, stepped: false };
  }

  /**
   * Return up to 3 previous historical textures [t-1, t-2, t-3].
   */
  public getHistoryTextures(fallbackTex: WebGLTexture): {
    prev1: WebGLTexture;
    prev2: WebGLTexture;
    prev3: WebGLTexture;
    hasHistory: boolean;
    frameIndex: number;
  } {
    if (this.filledCount === 0 || this.head < 0) {
      return {
        prev1: fallbackTex,
        prev2: fallbackTex,
        prev3: fallbackTex,
        hasHistory: false,
        frameIndex: this.frameIndex,
      };
    }

    const pick = (backSteps: number): WebGLTexture => {
      const clamped = Math.min(backSteps, this.filledCount - 1);
      const idx = (this.head - clamped + this.capacity) % this.capacity;
      return this.slots[idx].texture;
    };

    return {
      prev1: pick(0),
      prev2: pick(1),
      prev3: pick(2),
      hasHistory: true,
      frameIndex: this.frameIndex,
    };
  }

  /**
   * Push the current stepped frame into the ring buffer for subsequent frames.
   */
  public pushFrame(
    srcTex: WebGLTexture,
    width: number,
    height: number,
    blitProgram: CompiledProgram,
    getLoc: (p: CompiledProgram, name: string) => WebGLUniformLocation | null
  ): void {
    this.ensureSize(width, height);
    this.head = (this.head + 1) % this.capacity;
    this.copyTexToSlot(srcTex, this.slots[this.head], blitProgram, getLoc);
    this.filledCount = Math.min(this.capacity, this.filledCount + 1);
    this.frameIndex += 1;
  }

  private disposeSlots(): void {
    const gl = this.ctx.gl;
    for (const slot of this.slots) {
      gl.deleteTexture(slot.texture);
      gl.deleteFramebuffer(slot.fbo);
    }
    this.slots = [];
    if (this.heldSlot) {
      gl.deleteTexture(this.heldSlot.texture);
      gl.deleteFramebuffer(this.heldSlot.fbo);
      this.heldSlot = null;
    }
  }

  public dispose(): void {
    this.disposeSlots();
  }
}
