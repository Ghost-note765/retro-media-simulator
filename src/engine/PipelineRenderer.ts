import type { FilterNodeConfig, SamplingMode } from '../types/pipeline';
import { SHADER_DEF_MAP, ShaderRegistry } from './ShaderRegistry';
import { TemporalRingBuffer } from './TemporalRingBuffer';
import { type FboSlot, WebGLContext, WebGLContextLostError } from './WebGLContext';

export interface RenderResult {
  passCount: number;
  outputWidth: number;
  outputHeight: number;
  glError: number;
}

export interface PresentOptions {
  showOriginal: boolean;
  splitPos: number; // < 0 disabled; 0..1 split ratio
  displaySampling: SamplingMode;
  compareTarget?: 'original' | 'snapshot';
}

export class PipelineRenderer {
  public readonly ctx: WebGLContext;
  public readonly registry: ShaderRegistry;
  private readonly temporalRing: TemporalRingBuffer;
  private snapshotSlot: FboSlot | null = null;
  private lastProcessedTex: WebGLTexture | null = null;
  private lastOutputWidth = 0;
  private lastOutputHeight = 0;
  private lastPassCount = 0;
  private mediaTick = 0;
  private readonly baseMaxWorkingDim: number;
  private interactiveCapDim: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.ctx = new WebGLContext(canvas);
    this.registry = new ShaderRegistry(this.ctx.gl);
    this.temporalRing = new TemporalRingBuffer(this.ctx, 6);
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768;
    this.baseMaxWorkingDim = Math.min(this.ctx.maxTextureSize, isNarrow ? 1280 : 3840);
  }

  /** Optional temporary resolution cap during active high-res slider dragging for silky 60fps feedback */
  public setInteractiveProxyDim(capDim: number | null): void {
    this.interactiveCapDim = capDim;
  }

  private get maxWorkingDim(): number {
    return this.interactiveCapDim
      ? Math.min(this.baseMaxWorkingDim, this.interactiveCapDim)
      : this.baseMaxWorkingDim;
  }

  public precompileAll(): string[] {
    return this.registry.precompileAll();
  }

  public setSource(source: TexImageSource, width: number, height: number, isNewMedia = false): void {
    this.ctx.uploadSource(source, width, height);
    this.lastProcessedTex = this.ctx.getSourceTexture();
    this.lastOutputWidth = width;
    this.lastOutputHeight = height;
    this.mediaTick += 1;
    if (isNewMedia) {
      this.temporalRing.reset();
      this.clearSnapshot();
    }
  }

  /** P1 #8: Pin current rendered frame into a dedicated GPU FBO for A/B snapshot compare */
  public pinSnapshot(): boolean {
    const processed = this.lastProcessedTex;
    if (!processed || this.lastOutputWidth <= 0 || this.lastOutputHeight <= 0) return false;
    const gl = this.ctx.gl;
    if (
      !this.snapshotSlot ||
      this.snapshotSlot.width !== this.lastOutputWidth ||
      this.snapshotSlot.height !== this.lastOutputHeight
    ) {
      this.clearSnapshot();
      const texture = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!texture || !fbo) return false;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.lastOutputWidth, this.lastOutputHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.snapshotSlot = { fbo, texture, width: this.lastOutputWidth, height: this.lastOutputHeight };
    }

    const blit = this.registry.getBlitProgram();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.snapshotSlot.fbo);
    gl.viewport(0, 0, this.snapshotSlot.width, this.snapshotSlot.height);
    gl.useProgram(blit.program);
    this.ctx.bindTextureWithSampling(0, processed, 'nearest');
    this.ctx.bindTextureWithSampling(1, processed, 'nearest');
    const uProc = this.registry.getUniformLocation(blit, 'uProcessedTex');
    if (uProc) gl.uniform1i(uProc, 0);
    const uSrc = this.registry.getUniformLocation(blit, 'uSourceTex');
    if (uSrc) gl.uniform1i(uSrc, 1);
    const uFlip = this.registry.getUniformLocation(blit, 'uFlipY');
    if (uFlip) gl.uniform1f(uFlip, 0.0);
    const uOrig = this.registry.getUniformLocation(blit, 'uShowOriginal');
    if (uOrig) gl.uniform1i(uOrig, 0);
    const uSplit = this.registry.getUniformLocation(blit, 'uSplitPos');
    if (uSplit) gl.uniform1f(uSplit, -1.0);
    const uOut = this.registry.getUniformLocation(blit, 'uOutputSize');
    if (uOut) gl.uniform2f(uOut, this.snapshotSlot.width, this.snapshotSlot.height);
    this.ctx.drawFullscreenTriangle();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return true;
  }

  public clearSnapshot(): void {
    if (!this.snapshotSlot) return;
    const gl = this.ctx.gl;
    gl.deleteTexture(this.snapshotSlot.texture);
    gl.deleteFramebuffer(this.snapshotSlot.fbo);
    this.snapshotSlot = null;
  }

  public hasSnapshot(): boolean {
    return this.snapshotSlot !== null;
  }

  public resetTemporalHistory(): void {
    this.temporalRing.reset();
  }

  public hasAnimatedNode(nodes: FilterNodeConfig[]): boolean {
    for (const node of nodes) {
      if (!node.enabled) continue;
      const def = SHADER_DEF_MAP.get(node.shaderId);
      if (def?.isAnimated?.(node.params)) return true;
    }
    return false;
  }

  public hasForceNearestNode(nodes: FilterNodeConfig[]): boolean {
    for (const node of nodes) {
      if (!node.enabled) continue;
      const def = SHADER_DEF_MAP.get(node.shaderId);
      if (def?.forceNearest || node.sampling === 'nearest') return true;
    }
    return false;
  }

  /**
   * Execute all enabled nodes strictly in array order using Ping-Pong FBOs.
   * Zero hardcoded preset logic: node list drives everything.
   */
  public executeChain(
    nodes: FilterNodeConfig[],
    timeSeconds: number,
    recordTemporalHistory = true,
    override?: {
      sourceTex: WebGLTexture;
      sourceW: number;
      sourceH: number;
      maxDim: number;
      updateMainState: boolean;
    },
    globalMix = 1.0
  ): {
    slot: FboSlot | null;
    texture: WebGLTexture;
    width: number;
    height: number;
    passCount: number;
  } {
    const gl = this.ctx.gl;
    if (gl.isContextLost()) throw new WebGLContextLostError();

    const sourceTex = override ? override.sourceTex : this.ctx.getSourceTexture();
    const sourceW = override ? override.sourceW : this.ctx.getSourceSize().width;
    const sourceH = override ? override.sourceH : this.ctx.getSourceSize().height;
    const maxDim = override ? override.maxDim : this.maxWorkingDim;
    const updateMainState = override ? override.updateMainState : true;

    if (!sourceTex || sourceW <= 0 || sourceH <= 0) {
      throw new Error('尚未加载源图像。');
    }

    let currentTex: WebGLTexture = sourceTex;
    let currentW = sourceW;
    let currentH = sourceH;
    let currentSlot: FboSlot | null = null;
    let passCount = 0;

    // Track dry reference (after spatial_crop so globalMix fades filter strength without jumping framing)
    let dryRefTex: WebGLTexture = sourceTex;
    let hasNonCropEffect = false;

    const blitProgram = this.registry.getBlitProgram();
    const mixProgram = this.registry.getMixProgram();
    const getLoc = this.registry.getUniformLocation.bind(this.registry);

    const runMixBlend = (
      baseTex: WebGLTexture,
      effectTex: WebGLTexture,
      outW: number,
      outH: number,
      mixAmount: number,
      sampling: SamplingMode
    ): FboSlot => {
      const safeSlot = this.ctx.acquireFbo(outW, outH, effectTex, !updateMainState, baseTex);

      gl.bindFramebuffer(gl.FRAMEBUFFER, safeSlot.fbo);
      gl.viewport(0, 0, safeSlot.width, safeSlot.height);
      gl.useProgram(mixProgram.program);
      this.ctx.bindTextureWithSampling(0, baseTex, sampling);
      this.ctx.bindTextureWithSampling(1, effectTex, sampling);
      const uBase = this.registry.getUniformLocation(mixProgram, 'uBaseTex');
      if (uBase) gl.uniform1i(uBase, 0);
      const uEff = this.registry.getUniformLocation(mixProgram, 'uEffectTex');
      if (uEff) gl.uniform1i(uEff, 1);
      const uMix = this.registry.getUniformLocation(mixProgram, 'uMix');
      if (uMix) gl.uniform1f(uMix, Math.max(0, Math.min(1, mixAmount)));
      const uFlipY = this.registry.getUniformLocation(mixProgram, 'uFlipY');
      if (uFlipY) gl.uniform1f(uFlipY, 0.0);
      this.ctx.drawFullscreenTriangle();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return safeSlot;
    };

    for (const node of nodes) {
      if (!node.enabled) continue;
      const def = SHADER_DEF_MAP.get(node.shaderId);
      if (!def) continue;

      const isCropNode = node.shaderId === 'spatial_crop';
      const nodeOpacity = isCropNode
        ? 1.0
        : Math.max(0, Math.min(1, typeof node.opacity === 'number' ? node.opacity : 1.0));
      if (!isCropNode && nodeOpacity <= 0.001) continue;

      const compiled = this.registry.getProgram(node.shaderId);

      // Compute output dimensions for this pass
      let outW = currentW;
      let outH = currentH;
      if (def.resolveOutputSize) {
        const resolved = def.resolveOutputSize(
          currentW,
          currentH,
          sourceW,
          sourceH,
          node.params,
          maxDim
        );
        outW = resolved.width;
        outH = resolved.height;
      }

      // Special temporal ring buffer binding for temporal_video node
      let passInputTex = currentTex;
      let temporalStepped = false;
      let temporalHistory:
        | {
            prev1: WebGLTexture;
            prev2: WebGLTexture;
            prev3: WebGLTexture;
            hasHistory: boolean;
            frameIndex: number;
          }
        | null = null;

      if (node.shaderId === 'temporal_video' && recordTemporalHistory) {
        const targetFps = Number(node.params.targetFps ?? 60);
        const stepRes = this.temporalRing.resolveStepFrameInput(
          currentTex,
          currentW,
          currentH,
          timeSeconds,
          targetFps,
          this.mediaTick,
          blitProgram,
          getLoc
        );
        passInputTex = stepRes.effectiveTex;
        temporalStepped = stepRes.stepped;
        temporalHistory = this.temporalRing.getHistoryTextures(passInputTex);
      }

      const targetSlot = this.ctx.acquireFbo(outW, outH, passInputTex, !updateMainState);

      gl.bindFramebuffer(gl.FRAMEBUFFER, targetSlot.fbo);
      gl.viewport(0, 0, targetSlot.width, targetSlot.height);
      gl.useProgram(compiled.program);

      let sampling: SamplingMode = def.forceNearest ? 'nearest' : node.sampling;
      if (node.shaderId === 'downsample' && node.params.filterMode === 'nearest') {
        sampling = 'nearest';
      } else if (node.shaderId === 'downsample' && node.params.filterMode === 'linear') {
        sampling = 'linear';
      }

      this.ctx.bindTextureWithSampling(0, passInputTex, sampling);

      const uInputTex = this.registry.getUniformLocation(compiled, 'uInputTex');
      if (uInputTex) gl.uniform1i(uInputTex, 0);

      if (node.shaderId === 'temporal_video') {
        const hist = temporalHistory ?? {
          prev1: passInputTex,
          prev2: passInputTex,
          prev3: passInputTex,
          hasHistory: false,
          frameIndex: 0,
        };
        this.ctx.bindTextureWithSampling(1, hist.prev1, sampling);
        this.ctx.bindTextureWithSampling(2, hist.prev2, sampling);
        this.ctx.bindTextureWithSampling(3, hist.prev3, sampling);

        const uPrev1 = this.registry.getUniformLocation(compiled, 'uPrevTex1');
        if (uPrev1) gl.uniform1i(uPrev1, 1);
        const uPrev2 = this.registry.getUniformLocation(compiled, 'uPrevTex2');
        if (uPrev2) gl.uniform1i(uPrev2, 2);
        const uPrev3 = this.registry.getUniformLocation(compiled, 'uPrevTex3');
        if (uPrev3) gl.uniform1i(uPrev3, 3);
        const uHasHist = this.registry.getUniformLocation(compiled, 'uHasHistory');
        if (uHasHist) gl.uniform1i(uHasHist, hist.hasHistory ? 1 : 0);
        const uFrameIdx = this.registry.getUniformLocation(compiled, 'uFrameIndex');
        if (uFrameIdx) gl.uniform1i(uFrameIdx, hist.frameIndex);
      }

      const uFlipY = this.registry.getUniformLocation(compiled, 'uFlipY');
      if (uFlipY) gl.uniform1f(uFlipY, 0.0);

      const uInputSize = this.registry.getUniformLocation(compiled, 'uInputSize');
      if (uInputSize) gl.uniform2f(uInputSize, currentW, currentH);

      const uOutputSize = this.registry.getUniformLocation(compiled, 'uOutputSize');
      if (uOutputSize) gl.uniform2f(uOutputSize, targetSlot.width, targetSlot.height);

      const uTime = this.registry.getUniformLocation(compiled, 'uTime');
      if (uTime) gl.uniform1f(uTime, timeSeconds);

      this.registry.bindNodeParams(compiled, node.shaderId, node.params);

      this.ctx.drawFullscreenTriangle();

      // Unbind texture units cleanly
      if (node.shaderId === 'temporal_video') {
        for (let unit = 3; unit >= 1; unit--) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, null);
        }
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);

      if (node.shaderId === 'temporal_video' && recordTemporalHistory && temporalStepped) {
        this.temporalRing.pushFrame(passInputTex, currentW, currentH, blitProgram, getLoc);
      }

      let finalNodeSlot = targetSlot;
      if (!isCropNode && nodeOpacity < 0.999) {
        finalNodeSlot = runMixBlend(
          passInputTex,
          targetSlot.texture,
          targetSlot.width,
          targetSlot.height,
          nodeOpacity,
          sampling
        );
      }

      currentTex = finalNodeSlot.texture;
      currentW = finalNodeSlot.width;
      currentH = finalNodeSlot.height;
      currentSlot = finalNodeSlot;
      passCount += 1;

      if (isCropNode && !hasNonCropEffect) {
        dryRefTex = currentTex;
      } else if (!isCropNode) {
        hasNonCropEffect = true;
      }
    }

    // Apply global wet/dry mix (0..100%) across all non-crop effects cleanly
    const clampedGlobalMix = Math.max(0, Math.min(1, globalMix));
    if (hasNonCropEffect && clampedGlobalMix < 0.999) {
      const hasCrispPixelNode = nodes.some(
        (n) => n.enabled && Boolean(SHADER_DEF_MAP.get(n.shaderId)?.forceNearest)
      );
      const mixedSlot = runMixBlend(
        dryRefTex,
        currentTex,
        currentW,
        currentH,
        clampedGlobalMix,
        hasCrispPixelNode ? 'nearest' : 'linear'
      );
      currentTex = mixedSlot.texture;
      currentW = mixedSlot.width;
      currentH = mixedSlot.height;
      currentSlot = mixedSlot;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    if (updateMainState) {
      this.lastProcessedTex = currentTex;
      this.ctx.setProtectedTexture(currentTex);
      this.lastOutputWidth = currentW;
      this.lastOutputHeight = currentH;
      this.lastPassCount = passCount;
    }

    return {
      slot: currentSlot,
      texture: currentTex,
      width: currentW,
      height: currentH,
      passCount,
    };
  }

  public render(
    nodes: FilterNodeConfig[],
    timeSeconds: number,
    present: PresentOptions,
    globalMix = 1.0
  ): RenderResult {
    const chain = this.executeChain(nodes, timeSeconds, true, undefined, globalMix);
    this.presentToScreen(present);
    const glError = this.ctx.gl.getError();
    return {
      passCount: chain.passCount,
      outputWidth: chain.width,
      outputHeight: chain.height,
      glError,
    };
  }

  public presentToScreen(present: PresentOptions): void {
    const gl = this.ctx.gl;
    const sourceTex = this.ctx.getSourceTexture();
    const processedTex = this.lastProcessedTex ?? sourceTex;
    if (!sourceTex || !processedTex) return;

    const canvasW = gl.drawingBufferWidth;
    const canvasH = gl.drawingBufferHeight;
    if (canvasW <= 0 || canvasH <= 0) return;

    const blit = this.registry.getBlitProgram();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvasW, canvasH);
    gl.useProgram(blit.program);

    const compareTex =
      present.compareTarget === 'snapshot' && this.snapshotSlot
        ? this.snapshotSlot.texture
        : sourceTex;

    this.ctx.bindTextureWithSampling(0, processedTex, present.displaySampling);
    this.ctx.bindTextureWithSampling(1, compareTex, present.displaySampling);

    const uProcessedTex = this.registry.getUniformLocation(blit, 'uProcessedTex');
    if (uProcessedTex) gl.uniform1i(uProcessedTex, 0);

    const uSourceTex = this.registry.getUniformLocation(blit, 'uSourceTex');
    if (uSourceTex) gl.uniform1i(uSourceTex, 1);

    const uFlipY = this.registry.getUniformLocation(blit, 'uFlipY');
    if (uFlipY) gl.uniform1f(uFlipY, 1.0);

    const uShowOriginal = this.registry.getUniformLocation(blit, 'uShowOriginal');
    if (uShowOriginal) gl.uniform1i(uShowOriginal, present.showOriginal ? 1 : 0);

    const uSplitPos = this.registry.getUniformLocation(blit, 'uSplitPos');
    if (uSplitPos) gl.uniform1f(uSplitPos, present.splitPos);

    const uOutputSize = this.registry.getUniformLocation(blit, 'uOutputSize');
    if (uOutputSize) gl.uniform2f(uOutputSize, canvasW, canvasH);

    this.ctx.drawFullscreenTriangle();

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  public getLastOutputMetrics(): { width: number; height: number; passCount: number } {
    return {
      width: this.lastOutputWidth,
      height: this.lastOutputHeight,
      passCount: this.lastPassCount,
    };
  }

  private resolveExportTarget(
    chainW: number,
    chainH: number,
    nodes: FilterNodeConfig[],
    exportScale: number,
    resizeOpts?: { maxLongEdge?: number; resizeSampling?: 'auto' | 'nearest' | 'linear' },
    evenDimensions = false
  ): { targetW: number; targetH: number; effectiveSampling: SamplingMode } {
    const maxTex = this.ctx.maxTextureSize;
    let targetW: number;
    let targetH: number;

    const customLong = resizeOpts?.maxLongEdge;
    if (typeof customLong === 'number' && Number.isFinite(customLong) && customLong >= 16) {
      const longEdge = Math.max(chainW, chainH, 1);
      const ratio = customLong / longEdge;
      targetW = Math.max(16, Math.min(maxTex, Math.round(chainW * ratio)));
      targetH = Math.max(16, Math.min(maxTex, Math.round(chainH * ratio)));
    } else {
      const scale = Math.max(0.1, Math.min(4, exportScale));
      targetW = Math.max(16, Math.min(maxTex, Math.round(chainW * scale)));
      targetH = Math.max(16, Math.min(maxTex, Math.round(chainH * scale)));
    }

    if (evenDimensions) {
      targetW = Math.max(16, Math.min(maxTex - (maxTex % 2), Math.round(targetW / 2) * 2));
      targetH = Math.max(16, Math.min(maxTex - (maxTex % 2), Math.round(targetH / 2) * 2));
    }

    const isUpscalingOrSame = targetW >= chainW && targetH >= chainH;
    let effectiveSampling: SamplingMode;
    if (resizeOpts?.resizeSampling === 'nearest') {
      effectiveSampling = 'nearest';
    } else if (resizeOpts?.resizeSampling === 'linear') {
      effectiveSampling = isUpscalingOrSame ? 'nearest' : 'linear';
    } else if (isUpscalingOrSame) {
      effectiveSampling = 'nearest';
    } else {
      const hasCrispPixelNode = nodes.some((n) => {
        if (!n.enabled) return false;
        const def = SHADER_DEF_MAP.get(n.shaderId);
        return Boolean(def?.forceNearest);
      });
      effectiveSampling = hasCrispPixelNode ? 'nearest' : 'linear';
    }

    return { targetW, targetH, effectiveSampling };
  }

  /**
   * Zero-copy GPU video frame export: executes the full-resolution filter chain and blits directly
   * upright onto the WebGL2 drawing buffer (no synchronous gl.readPixels / CPU copy stall).
   * Caller must consume the returned canvas synchronously (e.g. `new VideoFrame(canvas)` or `ctx.drawImage(canvas)`).
   */
  public renderToCanvasFrame(
    nodes: FilterNodeConfig[],
    timeSeconds: number,
    exportScale = 1,
    recordTemporalHistory = false,
    resizeOpts?: { maxLongEdge?: number; resizeSampling?: 'auto' | 'nearest' | 'linear' },
    globalMix = 1.0,
    evenDimensions = true
  ): { canvas: HTMLCanvasElement; width: number; height: number } {
    const gl = this.ctx.gl;
    const prevProxy = this.interactiveCapDim;
    this.interactiveCapDim = null;
    let chain: ReturnType<PipelineRenderer['executeChain']>;
    try {
      chain = this.executeChain(nodes, timeSeconds, recordTemporalHistory, undefined, globalMix);
    } finally {
      this.interactiveCapDim = prevProxy;
    }

    const { targetW, targetH, effectiveSampling } = this.resolveExportTarget(
      chain.width,
      chain.height,
      nodes,
      exportScale,
      resizeOpts,
      evenDimensions
    );

    const canvas = this.ctx.gl.canvas as HTMLCanvasElement;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const blit = this.registry.getBlitProgram();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, targetW, targetH);
    gl.useProgram(blit.program);

    this.ctx.bindTextureWithSampling(0, chain.texture, effectiveSampling);
    this.ctx.bindTextureWithSampling(1, chain.texture, effectiveSampling);

    const uProcessedTex = this.registry.getUniformLocation(blit, 'uProcessedTex');
    if (uProcessedTex) gl.uniform1i(uProcessedTex, 0);
    const uSourceTex = this.registry.getUniformLocation(blit, 'uSourceTex');
    if (uSourceTex) gl.uniform1i(uSourceTex, 1);
    const uFlipY = this.registry.getUniformLocation(blit, 'uFlipY');
    if (uFlipY) gl.uniform1f(uFlipY, 1.0);
    const uShowOriginal = this.registry.getUniformLocation(blit, 'uShowOriginal');
    if (uShowOriginal) gl.uniform1i(uShowOriginal, 0);
    const uSplitPos = this.registry.getUniformLocation(blit, 'uSplitPos');
    if (uSplitPos) gl.uniform1f(uSplitPos, -1.0);
    const uOutputSize = this.registry.getUniformLocation(blit, 'uOutputSize');
    if (uOutputSize) gl.uniform2f(uOutputSize, targetW, targetH);

    this.ctx.drawFullscreenTriangle();

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    return { canvas, width: targetW, height: targetH };
  }

  /**
   * Render exact offscreen output into an upright ImageData (independent of preview zoom/DPR).
   * Supports both integer pixel upscaling (1x..4x, strictly NEAREST) and aspect-locked downscaling
   * (0.25x..0.75x or custom maxLongEdge).
   */
  public renderToImageData(
    nodes: FilterNodeConfig[],
    timeSeconds: number,
    exportScale = 1,
    recordTemporalHistory = false,
    resizeOpts?: { maxLongEdge?: number; resizeSampling?: 'auto' | 'nearest' | 'linear' },
    globalMix = 1.0
  ): { imageData: ImageData; width: number; height: number } {
    const gl = this.ctx.gl;
    // Exports ALWAYS run at full native working resolution (never interactive proxy dim)
    const prevProxy = this.interactiveCapDim;
    this.interactiveCapDim = null;
    let chain: ReturnType<PipelineRenderer['executeChain']>;
    try {
      chain = this.executeChain(nodes, timeSeconds, recordTemporalHistory, undefined, globalMix);
    } finally {
      this.interactiveCapDim = prevProxy;
    }

    const { targetW, targetH, effectiveSampling } = this.resolveExportTarget(
      chain.width,
      chain.height,
      nodes,
      exportScale,
      resizeOpts,
      false
    );

    let readSlot: FboSlot;
    if (chain.slot && targetW === chain.width && targetH === chain.height) {
      readSlot = chain.slot;
    } else {
      const blit = this.registry.getBlitProgram();
      readSlot = this.ctx.acquireFbo(targetW, targetH, chain.texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, readSlot.fbo);
      gl.viewport(0, 0, readSlot.width, readSlot.height);
      gl.useProgram(blit.program);

      this.ctx.bindTextureWithSampling(0, chain.texture, effectiveSampling);
      this.ctx.bindTextureWithSampling(1, chain.texture, effectiveSampling);

      const uProcessedTex = this.registry.getUniformLocation(blit, 'uProcessedTex');
      if (uProcessedTex) gl.uniform1i(uProcessedTex, 0);
      const uSourceTex = this.registry.getUniformLocation(blit, 'uSourceTex');
      if (uSourceTex) gl.uniform1i(uSourceTex, 1);
      const uFlipY = this.registry.getUniformLocation(blit, 'uFlipY');
      if (uFlipY) gl.uniform1f(uFlipY, 0.0);
      const uShowOriginal = this.registry.getUniformLocation(blit, 'uShowOriginal');
      if (uShowOriginal) gl.uniform1i(uShowOriginal, 0);
      const uSplitPos = this.registry.getUniformLocation(blit, 'uSplitPos');
      if (uSplitPos) gl.uniform1f(uSplitPos, -1.0);
      const uOutputSize = this.registry.getUniformLocation(blit, 'uOutputSize');
      if (uOutputSize) gl.uniform2f(uOutputSize, readSlot.width, readSlot.height);

      this.ctx.drawFullscreenTriangle();
    }

    const pixels = new Uint8Array(readSlot.width * readSlot.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, readSlot.fbo);
    gl.readPixels(0, 0, readSlot.width, readSlot.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const imageData = new ImageData(
      new Uint8ClampedArray(pixels.buffer),
      readSlot.width,
      readSlot.height
    );
    return { imageData, width: readSlot.width, height: readSlot.height };
  }

  /**
   * Render a tiny preset thumbnail reusing the SINGLE main WebGL2 context (never spawns a 2nd GL context,
   * never clobbers main viewport textures/history, caps intermediate FBO to 420px to prevent mobile OOM/0x9242).
   */
  public renderThumbnailToImageData(
    nodes: FilterNodeConfig[],
    workingSource: TexImageSource,
    workingW: number,
    workingH: number,
    thumbMaxDim = 420,
    cacheKey?: string
  ): { imageData: ImageData; width: number; height: number } | null {
    const gl = this.ctx.gl;
    if (gl.isContextLost()) return null;

    const thumbTex = this.ctx.uploadThumbSource(workingSource, workingW, workingH, cacheKey);
    const chain = this.executeChain(nodes, 0, false, {
      sourceTex: thumbTex,
      sourceW: workingW,
      sourceH: workingH,
      maxDim: Math.min(this.baseMaxWorkingDim, thumbMaxDim),
      updateMainState: false,
    });

    const aspect = chain.height / Math.max(1, chain.width);
    const outW = Math.min(160, chain.width);
    const outH = Math.max(24, Math.round(outW * aspect));

    const blit = this.registry.getBlitProgram();
    const readSlot = this.ctx.acquireFbo(outW, outH, chain.texture, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, readSlot.fbo);
    gl.viewport(0, 0, readSlot.width, readSlot.height);
    gl.useProgram(blit.program);
    this.ctx.bindTextureWithSampling(0, chain.texture, 'linear');
    this.ctx.bindTextureWithSampling(1, chain.texture, 'linear');
    const uProc = this.registry.getUniformLocation(blit, 'uProcessedTex');
    if (uProc) gl.uniform1i(uProc, 0);
    const uSrc = this.registry.getUniformLocation(blit, 'uSourceTex');
    if (uSrc) gl.uniform1i(uSrc, 1);
    const uFlip = this.registry.getUniformLocation(blit, 'uFlipY');
    if (uFlip) gl.uniform1f(uFlip, 0.0);
    const uOrig = this.registry.getUniformLocation(blit, 'uShowOriginal');
    if (uOrig) gl.uniform1i(uOrig, 0);
    const uSplit = this.registry.getUniformLocation(blit, 'uSplitPos');
    if (uSplit) gl.uniform1f(uSplit, -1.0);
    const uOut = this.registry.getUniformLocation(blit, 'uOutputSize');
    if (uOut) gl.uniform2f(uOut, readSlot.width, readSlot.height);
    this.ctx.drawFullscreenTriangle();

    const pixels = new Uint8Array(readSlot.width * readSlot.height * 4);
    gl.readPixels(0, 0, readSlot.width, readSlot.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (gl.isContextLost()) return null;

    const imageData = new ImageData(
      new Uint8ClampedArray(pixels.buffer),
      readSlot.width,
      readSlot.height
    );
    return { imageData, width: readSlot.width, height: readSlot.height };
  }

  /**
   * Render an arbitrary external TexImageSource (for batch multi-photo export) reusing the SINGLE
   * WebGL2 context without clobbering the live viewport's source texture or temporal ring buffer.
   */
  public renderExternalSourceToImageData(
    source: TexImageSource,
    sourceW: number,
    sourceH: number,
    nodes: FilterNodeConfig[],
    exportScale = 1,
    resizeOpts?: { maxLongEdge?: number; resizeSampling?: 'auto' | 'nearest' | 'linear' },
    globalMix = 1.0
  ): { imageData: ImageData; width: number; height: number } | null {
    const gl = this.ctx.gl;
    if (gl.isContextLost()) return null;

    const tempTex = this.ctx.uploadThumbSource(source, sourceW, sourceH);
    const chain = this.executeChain(
      nodes,
      0,
      false,
      {
        sourceTex: tempTex,
        sourceW,
        sourceH,
        maxDim: this.baseMaxWorkingDim,
        updateMainState: false,
      },
      globalMix
    );

    const maxTex = this.ctx.maxTextureSize;
    let targetW: number;
    let targetH: number;
    const customLong = resizeOpts?.maxLongEdge;
    if (typeof customLong === 'number' && Number.isFinite(customLong) && customLong >= 16) {
      const longEdge = Math.max(chain.width, chain.height, 1);
      const ratio = customLong / longEdge;
      targetW = Math.max(16, Math.min(maxTex, Math.round(chain.width * ratio)));
      targetH = Math.max(16, Math.min(maxTex, Math.round(chain.height * ratio)));
    } else {
      const scale = Math.max(0.1, Math.min(4, exportScale));
      targetW = Math.max(16, Math.min(maxTex, Math.round(chain.width * scale)));
      targetH = Math.max(16, Math.min(maxTex, Math.round(chain.height * scale)));
    }

    const isUpscalingOrSame = targetW >= chain.width && targetH >= chain.height;
    let effectiveSampling: SamplingMode;
    if (resizeOpts?.resizeSampling === 'nearest') {
      effectiveSampling = 'nearest';
    } else if (resizeOpts?.resizeSampling === 'linear') {
      effectiveSampling = isUpscalingOrSame ? 'nearest' : 'linear';
    } else if (isUpscalingOrSame) {
      effectiveSampling = 'nearest';
    } else {
      const hasCrispPixelNode = nodes.some((n) => {
        if (!n.enabled) return false;
        return Boolean(SHADER_DEF_MAP.get(n.shaderId)?.forceNearest);
      });
      effectiveSampling = hasCrispPixelNode ? 'nearest' : 'linear';
    }

    let readSlot: FboSlot;
    if (chain.slot && targetW === chain.width && targetH === chain.height) {
      readSlot = chain.slot;
    } else {
      const blit = this.registry.getBlitProgram();
      readSlot = this.ctx.acquireFbo(targetW, targetH, chain.texture, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, readSlot.fbo);
      gl.viewport(0, 0, readSlot.width, readSlot.height);
      gl.useProgram(blit.program);
      this.ctx.bindTextureWithSampling(0, chain.texture, effectiveSampling);
      this.ctx.bindTextureWithSampling(1, chain.texture, effectiveSampling);
      const uProc = this.registry.getUniformLocation(blit, 'uProcessedTex');
      if (uProc) gl.uniform1i(uProc, 0);
      const uSrc = this.registry.getUniformLocation(blit, 'uSourceTex');
      if (uSrc) gl.uniform1i(uSrc, 1);
      const uFlip = this.registry.getUniformLocation(blit, 'uFlipY');
      if (uFlip) gl.uniform1f(uFlip, 0.0);
      const uOrig = this.registry.getUniformLocation(blit, 'uShowOriginal');
      if (uOrig) gl.uniform1i(uOrig, 0);
      const uSplit = this.registry.getUniformLocation(blit, 'uSplitPos');
      if (uSplit) gl.uniform1f(uSplit, -1.0);
      const uOut = this.registry.getUniformLocation(blit, 'uOutputSize');
      if (uOut) gl.uniform2f(uOut, readSlot.width, readSlot.height);
      this.ctx.drawFullscreenTriangle();
    }

    const pixels = new Uint8Array(readSlot.width * readSlot.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, readSlot.fbo);
    gl.readPixels(0, 0, readSlot.width, readSlot.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (gl.isContextLost()) return null;
    const imageData = new ImageData(
      new Uint8ClampedArray(pixels.buffer),
      readSlot.width,
      readSlot.height
    );
    return { imageData, width: readSlot.width, height: readSlot.height };
  }

  public dispose(): void {
    this.clearSnapshot();
    this.temporalRing.dispose();
    this.registry.dispose();
    this.ctx.dispose();
  }
}
