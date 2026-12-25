import type { SamplingMode } from '../types/pipeline';

export interface FboSlot {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

export class WebGLContextLostError extends Error {
  constructor() {
    super('WebGL2 上下文已暂时释放 (0x9242)，正在自动恢复');
    this.name = 'WebGLContextLostError';
  }
}

export class WebGLContext {
  public readonly gl: WebGL2RenderingContext;
  public readonly maxTextureSize: number;
  public readonly supportsHalfFloat: boolean;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly maxPoolBuckets: number;
  private fboPool: Map<string, FboSlot[]> = new Map();
  private sourceTexture: WebGLTexture | null = null;
  private sourceWidth = 0;
  private sourceHeight = 0;
  private thumbSourceTexture: WebGLTexture | null = null;
  private thumbSourceWidth = 0;
  private thumbSourceHeight = 0;
  private thumbSourceKey: string | null = null;
  private protectedTexture: WebGLTexture | null = null;

  constructor(canvas: HTMLCanvasElement) {
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768;
    // Desktop requests discrete/high-performance GPU; mobile keeps 'default' to avoid Android WebView 0x9242 eviction
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: isNarrow ? 'default' : 'high-performance',
    });

    if (!gl) {
      throw new Error('当前环境不支持 WebGL2，无法启动滤镜渲染引擎。');
    }

    this.gl = gl;
    const hwMax = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 2048;
    this.maxTextureSize = Math.min(isNarrow ? 2048 : 4096, hwMax);
    this.maxPoolBuckets = isNarrow ? 6 : 16;

    this.supportsHalfFloat = Boolean(gl.getExtension('EXT_color_buffer_half_float'));

    const vao = gl.createVertexArray();
    if (!vao) {
      if (gl.isContextLost()) throw new WebGLContextLostError();
      throw new Error('无法创建 WebGL2 VertexArrayObject。');
    }
    this.emptyVao = vao;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  }

  public isContextLost(): boolean {
    return this.gl.isContextLost();
  }

  public uploadSource(source: TexImageSource, width: number, height: number): void {
    const gl = this.gl;
    if (gl.isContextLost()) throw new WebGLContextLostError();
    if (!this.sourceTexture) {
      const tex = gl.createTexture();
      if (!tex) {
        if (gl.isContextLost()) throw new WebGLContextLostError();
        throw new Error('无法分配源图像纹理。');
      }
      this.sourceTexture = tex;
    }

    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindTexture(gl.TEXTURE_2D, null);

    this.sourceWidth = width;
    this.sourceHeight = height;
  }

  /** Isolated low-res thumbnail source texture cached by key so 58 presets only upload once per photo */
  public uploadThumbSource(
    source: TexImageSource,
    width: number,
    height: number,
    cacheKey?: string
  ): WebGLTexture {
    const gl = this.gl;
    if (gl.isContextLost()) throw new WebGLContextLostError();
    if (
      cacheKey &&
      this.thumbSourceTexture &&
      this.thumbSourceKey === cacheKey &&
      this.thumbSourceWidth === width &&
      this.thumbSourceHeight === height
    ) {
      return this.thumbSourceTexture;
    }
    if (!this.thumbSourceTexture) {
      const tex = gl.createTexture();
      if (!tex) {
        if (gl.isContextLost()) throw new WebGLContextLostError();
        throw new Error('无法分配缩略图纹理。');
      }
      this.thumbSourceTexture = tex;
    }

    gl.bindTexture(gl.TEXTURE_2D, this.thumbSourceTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindTexture(gl.TEXTURE_2D, null);

    this.thumbSourceWidth = width;
    this.thumbSourceHeight = height;
    this.thumbSourceKey = cacheKey ?? null;
    return this.thumbSourceTexture;
  }

  public getSourceTexture(): WebGLTexture | null {
    return this.sourceTexture;
  }

  public getSourceSize(): { width: number; height: number } {
    return { width: this.sourceWidth, height: this.sourceHeight };
  }

  public getThumbSourceSize(): { width: number; height: number } {
    return { width: this.thumbSourceWidth, height: this.thumbSourceHeight };
  }

  /**
   * Acquire a renderable FBO of exact (width, height) that is guaranteed NOT to alias excludeTex or excludeTex2
   * (prevents GL_INVALID_OPERATION feedback loops in Ping-Pong & Mix multi-pass chains).
   */
  public acquireFbo(
    width: number,
    height: number,
    excludeTex: WebGLTexture | null,
    avoidProtected = false,
    excludeTex2: WebGLTexture | null = null
  ): FboSlot {
    if (this.gl.isContextLost()) throw new WebGLContextLostError();
    const w = Math.max(1, Math.min(this.maxTextureSize, Math.round(width)));
    const h = Math.max(1, Math.min(this.maxTextureSize, Math.round(height)));
    const key = `${w}x${h}`;

    let list = this.fboPool.get(key);
    if (!list) {
      if (this.fboPool.size >= this.maxPoolBuckets) {
        this.trimPool(excludeTex);
      }
      list = [];
      this.fboPool.set(key, list);
    }

    for (const slot of list) {
      if (
        slot.texture !== excludeTex &&
        slot.texture !== excludeTex2 &&
        (!avoidProtected || slot.texture !== this.protectedTexture)
      ) {
        return slot;
      }
    }

    const slot = this.createFbo(w, h);
    list.push(slot);
    return slot;
  }

  private createFbo(width: number, height: number): FboSlot {
    const gl = this.gl;
    if (gl.isContextLost()) throw new WebGLContextLostError();
    const texture = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!texture || !fbo) {
      if (gl.isContextLost()) throw new WebGLContextLostError();
      throw new Error(`FBO 创建失败 (${width}x${height})。`);
    }

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(fbo);
      if (gl.isContextLost() || status === 0) throw new WebGLContextLostError();
      throw new Error(`FBO 不完整，状态码: 0x${status.toString(16)}`);
    }

    return { fbo, texture, width, height };
  }

  public bindTextureWithSampling(unit: number, texture: WebGLTexture, sampling: SamplingMode): void {
    const gl = this.gl;
    const filter = sampling === 'linear' ? gl.LINEAR : gl.NEAREST;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  public drawFullscreenTriangle(): void {
    const gl = this.gl;
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  public setProtectedTexture(tex: WebGLTexture | null): void {
    this.protectedTexture = tex;
  }

  public trimPool(keepTex: WebGLTexture | null): void {
    const gl = this.gl;
    const lost = gl.isContextLost();
    for (const [key, list] of this.fboPool.entries()) {
      const remaining: FboSlot[] = [];
      for (const slot of list) {
        if ((slot.texture === keepTex || slot.texture === this.protectedTexture) && !lost) {
          remaining.push(slot);
        } else if (!lost) {
          gl.deleteTexture(slot.texture);
          gl.deleteFramebuffer(slot.fbo);
        }
      }
      if (remaining.length === 0) {
        this.fboPool.delete(key);
      } else {
        this.fboPool.set(key, remaining);
      }
    }
  }

  public dispose(): void {
    const gl = this.gl;
    const lost = gl.isContextLost();
    this.trimPool(null);
    if (!lost) {
      if (this.sourceTexture) {
        gl.deleteTexture(this.sourceTexture);
      }
      if (this.thumbSourceTexture) {
        gl.deleteTexture(this.thumbSourceTexture);
      }
      gl.deleteVertexArray(this.emptyVao);
    }
    this.sourceTexture = null;
    this.thumbSourceTexture = null;
  }
}
