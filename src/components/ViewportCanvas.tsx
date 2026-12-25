import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type { DecodedGif } from '../engine/GifDecoder';
import { PipelineRenderer } from '../engine/PipelineRenderer';
import { renderMotionDemoFrame, type SamplePatternId } from '../engine/SampleImageGenerator';
import { subscribeShaderRegistry } from '../engine/ShaderRegistry';
import { WebGLContextLostError } from '../engine/WebGLContext';
import type {
  CompareMode,
  CompareTarget,
  ExportResizeOptions,
  MediaInfo,
  RenderStats,
  ResolvedLayout,
  ZoomMode,
} from '../types/media';
import type { FilterNodeConfig } from '../types/pipeline';

export type ActiveMediaSource =
  | { kind: 'image'; element: HTMLImageElement | HTMLCanvasElement; info: MediaInfo }
  | { kind: 'gif'; gif: DecodedGif; info: MediaInfo }
  | { kind: 'video'; video: HTMLVideoElement; info: MediaInfo }
  | { kind: 'demo_video'; canvas: HTMLCanvasElement; info: MediaInfo }
  | {
      kind: 'camera';
      video: HTMLVideoElement;
      stream: MediaStream;
      facingMode: 'user' | 'environment';
      mirror: boolean;
      info: MediaInfo;
    };

export interface ViewportHandle {
  getCanvasElement: () => HTMLCanvasElement | null;
  renderExportImageData: (
    scale: number,
    resizeOpts?: ExportResizeOptions
  ) => {
    imageData: ImageData;
    width: number;
    height: number;
  } | null;
  renderExternalSourceToData: (
    source: TexImageSource,
    width: number,
    height: number,
    scale: number,
    resizeOpts?: ExportResizeOptions
  ) => {
    imageData: ImageData;
    width: number;
    height: number;
  } | null;
  renderPresetThumbnail: (
    nodes: FilterNodeConfig[],
    workingCanvas: HTMLCanvasElement,
    sourceKey?: string
  ) => { imageData: ImageData; width: number; height: number } | null;
  resetTemporalForExport: () => void;
  beginVideoExport: () => void;
  endVideoExport: () => void;
  sampleFrameAt: (
    timeSec: number,
    scale: number,
    resizeOpts?: ExportResizeOptions
  ) => Promise<{ imageData: ImageData; width: number; height: number } | null>;
  sampleCanvasFrameAt: (
    timeSec: number,
    scale: number,
    resizeOpts?: ExportResizeOptions,
    opts?: { noSeek?: boolean; evenDimensions?: boolean }
  ) => Promise<{ canvas: HTMLCanvasElement; width: number; height: number } | null>;
}

interface ViewportCanvasProps {
  nodes: FilterNodeConfig[];
  previewNodes?: FilterNodeConfig[] | null;
  globalMix?: number;
  interactiveDragging?: boolean;
  mediaSource: ActiveMediaSource | null;
  zoomMode: ZoomMode;
  onZoomModeChange: (zoom: ZoomMode) => void;
  externalHoldCompare?: boolean;
  onImportFile: (file: File) => void;
  onSelectSample: (pattern: SamplePatternId) => void;
  onStatsChange?: (stats: RenderStats) => void;
  layout: ResolvedLayout;
  cameraRecording?: boolean;
  cameraRecSec?: number;
  cameraFlashSeq?: number;
  onCameraShutter?: () => void;
  onCameraToggleRecord?: () => void;
  onCameraSwitchFacing?: () => void;
  onCameraToggleMirror?: () => void;
  onCameraStop?: () => void;
}

function pickGifFrameIndex(gif: DecodedGif, timeSec: number): number {
  if (gif.frames.length <= 1 || gif.totalDurationMs <= 0) return 0;
  const modMs = ((timeSec * 1000) % gif.totalDurationMs + gif.totalDurationMs) % gif.totalDurationMs;
  let acc = 0;
  for (let i = 0; i < gif.frames.length; i++) {
    acc += gif.frames[i].delayMs;
    if (modMs < acc) return i;
  }
  return gif.frames.length - 1;
}

const ZOOM_STEPS: ZoomMode[] = ['fit', 1, 2, 3, 4];

function snapZoomFromFactor(factor: number): ZoomMode {
  if (factor < 0.85) return 'fit';
  if (factor < 1.5) return 1;
  if (factor < 2.5) return 2;
  if (factor < 3.5) return 3;
  return 4;
}

export const ViewportCanvas = forwardRef<ViewportHandle, ViewportCanvasProps>(function ViewportCanvas(
  {
    nodes,
    previewNodes = null,
    globalMix = 1.0,
    interactiveDragging = false,
    mediaSource,
    zoomMode,
    onZoomModeChange,
    externalHoldCompare = false,
    onImportFile,
    onSelectSample,
    onStatsChange,
    layout,
    cameraRecording = false,
    cameraRecSec = 0,
    cameraFlashSeq = 0,
    onCameraShutter,
    onCameraToggleRecord,
    onCameraSwitchFacing,
    onCameraToggleMirror,
    onCameraStop,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<PipelineRenderer | null>(null);

  const effectiveNodes = previewNodes ?? nodes;
  const nodesRef = useRef<FilterNodeConfig[]>(effectiveNodes);
  nodesRef.current = effectiveNodes;
  const globalMixRef = useRef<number>(globalMix);
  globalMixRef.current = previewNodes ? 1.0 : globalMix;
  const interactiveDraggingRef = useRef<boolean>(interactiveDragging);
  interactiveDraggingRef.current = interactiveDragging;
  const lastExecutedSigRef = useRef<string>('');
  const lastExecutedMetricsRef = useRef<{ width: number; height: number; passCount: number } | null>(null);
  const glErrCheckCounterRef = useRef<number>(0);
  const mediaSourceRef = useRef<ActiveMediaSource | null>(mediaSource);
  mediaSourceRef.current = mediaSource;

  // Reset temporal history whenever active/preview shader topology changes so prior GBA/MiniDV frames never bleed across presets
  const chainTopologySig = effectiveNodes
    .filter((n) => n.enabled)
    .map((n) => n.shaderId)
    .join('>');
  useEffect(() => {
    rendererRef.current?.resetTemporalHistory();
  }, [chainTopologySig]);

  const isPhone = layout === 'mobile-portrait' || layout === 'mobile-landscape';
  const isDesktop = layout === 'desktop';

  const [compareMode, setCompareMode] = useState<CompareMode>('off');
  const [isHoldingCompare, setIsHoldingCompare] = useState(false);
  const [hasSnapshot, setHasSnapshot] = useState(false);
  const [compareTarget, setCompareTarget] = useState<CompareTarget>('original');
  const [splitPos, setSplitPos] = useState(0.5);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [canvasEpoch, setCanvasEpoch] = useState(0);
  const [rendererReadyRev, setRendererReadyRev] = useState(0);
  const [shaderRegistryRev, setShaderRegistryRev] = useState(0);
  const contextLostRef = useRef(false);
  const recoveryTimerRef = useRef<number>(0);

  useEffect(() => subscribeShaderRegistry(() => setShaderRegistryRev((v) => v + 1)), []);

  const triggerHardCanvasRecovery = useCallback(() => {
    window.clearTimeout(recoveryTimerRef.current);
    recoveryTimerRef.current = 0;
    contextLostRef.current = false;
    setContextLost(false);
    setEngineError(null);
    setCanvasEpoch((e) => e + 1);
  }, []);

  // Floating popovers (mobile info badge, zoom menu, desktop sample picker)
  const [infoOpen, setInfoOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [sampleMenuOpen, setSampleMenuOpen] = useState(false);

  // P0 #1: Telemetry throttled to 4Hz via ref so React never re-renders 60 times/sec
  const [stats, setStats] = useState<RenderStats | null>(null);
  const lastStatsEmitRef = useRef(0);
  const lastStatsSigRef = useRef('');

  const [dpr, setDpr] = useState<number>(() =>
    typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  );
  const [containerSize, setContainerSize] = useState({ width: 640, height: 480 });
  const [canvasCssSize, setCanvasCssSize] = useState({ width: 640, height: 480 });

  const [isPlaying, setIsPlaying] = useState(true);
  const [playTimeSec, setPlayTimeSec] = useState(0);
  const playTimeRef = useRef(0);
  const isPlayingRef = useRef(true);
  isPlayingRef.current = isPlaying;
  const lastGifFrameRef = useRef(-1);
  const videoFrameDirtyRef = useRef(true);
  const videoFrameSeqRef = useRef(0);
  const renderedVideoSeqRef = useRef(-1);
  const exportingRef = useRef(false);
  const mirrorCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const uploadCameraFrame = useCallback(
    (
      renderer: PipelineRenderer,
      ms: Extract<ActiveMediaSource, { kind: 'camera' }>,
      resetTemporal: boolean
    ) => {
      const w = ms.video.videoWidth || ms.info.width || 640;
      const h = ms.video.videoHeight || ms.info.height || 480;
      if (ms.mirror) {
        let mc = mirrorCanvasRef.current;
        if (!mc) {
          mc = document.createElement('canvas');
          mirrorCanvasRef.current = mc;
        }
        if (mc.width !== w || mc.height !== h) {
          mc.width = w;
          mc.height = h;
        }
        const mctx = mc.getContext('2d');
        if (mctx) {
          mctx.save();
          mctx.setTransform(-1, 0, 0, 1, w, 0);
          mctx.drawImage(ms.video, 0, 0, w, h);
          mctx.restore();
          renderer.setSource(mc, w, h, resetTemporal);
          return;
        }
      }
      renderer.setSource(ms.video, w, h, resetTemporal);
    },
    []
  );

  const startTimeRef = useRef<number>(performance.now());
  const fpsAccumRef = useRef({ frames: 0, lastStamp: performance.now(), fps: 60 });

  // Multi-touch gesture tracking (P0 #4: long-press 280ms <8px, double-tap, pinch, pan)
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const longPressTimerRef = useRef<number>(0);
  const downPosRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastTapRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; baseZoom: number } | null>(null);
  const panDragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const splitDragRef = useRef(false);

  const mediaInfo = mediaSource?.info ?? null;
  const isDynamicMedia =
    mediaSource?.kind === 'video' ||
    mediaSource?.kind === 'gif' ||
    mediaSource?.kind === 'demo_video' ||
    mediaSource?.kind === 'camera';

  const holdActive = isHoldingCompare || externalHoldCompare;

  // Reset pan when zooming back to fit
  useEffect(() => {
    if (zoomMode === 'fit') {
      setPan({ x: 0, y: 0 });
    }
  }, [zoomMode]);

  useEffect(() => {
    const updateDpr = () => setDpr(window.devicePixelRatio || 1);
    const mq = window.matchMedia?.(`(resolution: ${dpr}dppx)`);
    mq?.addEventListener?.('change', updateDpr);
    window.addEventListener('resize', updateDpr);
    return () => {
      mq?.removeEventListener?.('change', updateDpr);
      window.removeEventListener('resize', updateDpr);
    };
  }, [dpr]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setContainerSize({
        width: Math.max(120, Math.floor(rect.width)),
        height: Math.max(120, Math.floor(rect.height)),
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const initRenderer = () => {
      try {
        rendererRef.current?.dispose();
        const renderer = new PipelineRenderer(canvas);
        // Lazy-compile shaders on demand instead of synchronous precompileAll() so mobile Android WebView
        // never hits a GPU watchdog timeout (0x9242) during cold startup.
        rendererRef.current = renderer;
        contextLostRef.current = false;
        setContextLost(false);
        setEngineError(null);
        setRendererReadyRev((v) => v + 1);
      } catch (err) {
        if (err instanceof WebGLContextLostError) {
          contextLostRef.current = true;
          setContextLost(true);
        } else {
          setEngineError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      contextLostRef.current = true;
      setContextLost(true);
      setEngineError(null);
      window.clearTimeout(recoveryTimerRef.current);
      // Fallback hard canvas recreate if Android WebView does not emit webglcontextrestored automatically
      recoveryTimerRef.current = window.setTimeout(() => {
        if (contextLostRef.current && document.visibilityState === 'visible') {
          triggerHardCanvasRecovery();
        }
      }, 900);
    };

    const onContextRestored = () => {
      window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = 0;
      initRenderer();
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        const lost = contextLostRef.current || Boolean(rendererRef.current?.ctx.isContextLost());
        if (lost) {
          triggerHardCanvasRecovery();
        }
      }
    };

    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);
    document.addEventListener('visibilitychange', onVisibility);

    initRenderer();

    return () => {
      window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = 0;
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      document.removeEventListener('visibilitychange', onVisibility);
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, [canvasEpoch, triggerHardCanvasRecovery]);

  // Upload initial frame & reset temporal history / A/B snapshot on media change or context recovery
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!mediaSource) return;
    if (!renderer || renderer.ctx.isContextLost()) {
      // Returning from Android Gallery picker can lose EGL context right as the new photo arrives -> recover immediately!
      if (renderer?.ctx.isContextLost() || contextLostRef.current) {
        triggerHardCanvasRecovery();
      }
      return;
    }
    setPan({ x: 0, y: 0 });
    setHasSnapshot(false);
    setCompareTarget('original');
    playTimeRef.current = 0;
    setPlayTimeSec(0);
    lastGifFrameRef.current = -1;
    videoFrameDirtyRef.current = true;
    videoFrameSeqRef.current += 1;
    renderedVideoSeqRef.current = -1;
    lastExecutedSigRef.current = '';
    lastExecutedMetricsRef.current = null;
    setIsPlaying(true);

    try {
      if (mediaSource.kind === 'image') {
        renderer.setSource(mediaSource.element, mediaSource.info.width, mediaSource.info.height, true);
      } else if (mediaSource.kind === 'gif') {
        const first = mediaSource.gif.frames[0]?.canvas;
        if (first) {
          renderer.setSource(first, mediaSource.info.width, mediaSource.info.height, true);
          lastGifFrameRef.current = 0;
        }
      } else if (mediaSource.kind === 'demo_video') {
        renderMotionDemoFrame(mediaSource.canvas, 0);
        renderer.setSource(mediaSource.canvas, mediaSource.info.width, mediaSource.info.height, true);
      } else if (mediaSource.kind === 'video') {
        renderer.resetTemporalHistory();
        if (mediaSource.video.readyState >= 2) {
          renderer.setSource(mediaSource.video, mediaSource.info.width, mediaSource.info.height, true);
        }
        mediaSource.video.play().catch(() => {});
      } else if (mediaSource.kind === 'camera') {
        renderer.resetTemporalHistory();
        if (mediaSource.video.readyState >= 2) {
          uploadCameraFrame(renderer, mediaSource, true);
        }
        mediaSource.video.play().catch(() => {});
      }
    } catch (err) {
      if (err instanceof WebGLContextLostError || renderer.ctx.isContextLost()) {
        contextLostRef.current = true;
        setContextLost(true);
      } else {
        setEngineError(err instanceof Error ? err.message : String(err));
      }
    }
  }, [mediaSource, rendererReadyRev]);

  // P0 #5: Use requestVideoFrameCallback when available so video/camera only uploads on real decoded frames
  useEffect(() => {
    if (mediaSource?.kind !== 'video' && mediaSource?.kind !== 'camera') return;
    const vid = mediaSource.video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };
    if (typeof vid.requestVideoFrameCallback !== 'function') return;

    let handle = 0;
    let alive = true;
    const onVideoFrame = () => {
      if (!alive) return;
      videoFrameDirtyRef.current = true;
      videoFrameSeqRef.current += 1;
      handle = vid.requestVideoFrameCallback!(onVideoFrame);
    };
    handle = vid.requestVideoFrameCallback(onVideoFrame);
    return () => {
      alive = false;
      vid.cancelVideoFrameCallback?.(handle);
    };
  }, [mediaSource]);

  const computeAndApplyCanvasMetrics = useCallback(
    (outW: number, outH: number, srcW: number, srcH: number) => {
      const canvas = canvasRef.current;
      const renderer = rendererRef.current;
      if (!canvas || !renderer || outW <= 0 || outH <= 0) return { pixelScale: 1 };

      const maxBacking = Math.min(renderer.ctx.maxTextureSize, isPhone ? 1600 : 2880);
      const padW = Math.max(80, containerSize.width - (isPhone ? 16 : 32));
      const padH = Math.max(80, containerSize.height - (isPhone ? 52 : 64));

      let cssW: number;
      let cssH: number;
      let physicalScale: number;

      if (zoomMode === 'fit') {
        const fitScale = Math.min(padW / outW, padH / outH);
        if (fitScale >= 1) {
          physicalScale = Math.max(1, Math.floor(fitScale * dpr));
          cssW = (outW * physicalScale) / dpr;
          cssH = (outH * physicalScale) / dpr;
        } else {
          physicalScale = fitScale * dpr;
          cssW = Math.max(1, Math.round(outW * fitScale));
          cssH = Math.max(1, Math.round(outH * fitScale));
        }
      } else {
        physicalScale = Math.max(1, Math.round(zoomMode * dpr));
        cssW = (outW * physicalScale) / dpr;
        cssH = (outH * physicalScale) / dpr;
      }

      const desiredBackingW = Math.round(cssW * dpr);
      const minMultipleForSource = Math.max(1, Math.ceil(srcW / outW), Math.ceil(srcH / outH));
      let mult =
        zoomMode === 'fit'
          ? Math.max(minMultipleForSource, Math.max(1, Math.floor(desiredBackingW / outW)))
          : Math.max(1, Math.round(physicalScale));

      while (mult > 1 && (outW * mult > maxBacking || outH * mult > maxBacking)) {
        mult -= 1;
      }

      const backingW = Math.min(maxBacking, Math.max(1, outW * mult));
      const backingH = Math.min(maxBacking, Math.max(1, outH * mult));

      if (canvas.width !== backingW || canvas.height !== backingH) {
        canvas.width = backingW;
        canvas.height = backingH;
      }

      setCanvasCssSize((prev) =>
        Math.abs(prev.width - cssW) < 0.01 && Math.abs(prev.height - cssH) < 0.01
          ? prev
          : { width: cssW, height: cssH }
      );

      return { pixelScale: zoomMode === 'fit' ? Number((cssW / outW).toFixed(2)) : zoomMode };
    },
    [containerSize.height, containerSize.width, dpr, isPhone, zoomMode]
  );

  const renderSingleFrame = useCallback(
    (timeSeconds: number, recordHistory: boolean) => {
      const renderer = rendererRef.current;
      const canvas = canvasRef.current;
      const ms = mediaSourceRef.current;
      if (!renderer || !canvas || !ms) return;
      if (contextLostRef.current || renderer.ctx.isContextLost()) {
        if (!contextLostRef.current) {
          contextLostRef.current = true;
          setContextLost(true);
        }
        return;
      }

      const currentNodes = nodesRef.current;
      let chainW: number;
      let chainH: number;
      let passCount: number;
      try {
        const isAnimated = renderer.hasAnimatedNode(currentNodes);
        const proxyCap =
          interactiveDraggingRef.current && Math.max(ms.info.width, ms.info.height) > 1600
            ? 1440
            : null;
        renderer.setInteractiveProxyDim(proxyCap);

        // Present-only fast path: skip full multi-pass executeChain when ONLY compare/split/zoom changed on static media!
        const chainSig =
          !isDynamicMedia && !isAnimated
            ? `${rendererReadyRev}:${shaderRegistryRev}:${ms.info.name}:${ms.info.width}x${ms.info.height}:${proxyCap ?? 'full'}:${globalMixRef.current}:${JSON.stringify(currentNodes)}`
            : '';

        let ranExecute = false;
        if (chainSig && chainSig === lastExecutedSigRef.current && lastExecutedMetricsRef.current) {
          chainW = lastExecutedMetricsRef.current.width;
          chainH = lastExecutedMetricsRef.current.height;
          passCount = lastExecutedMetricsRef.current.passCount;
        } else {
          const chain = renderer.executeChain(
            currentNodes,
            timeSeconds,
            recordHistory,
            undefined,
            globalMixRef.current
          );
          chainW = chain.width;
          chainH = chain.height;
          passCount = chain.passCount;
          lastExecutedSigRef.current = chainSig;
          lastExecutedMetricsRef.current = { width: chainW, height: chainH, passCount };
          ranExecute = true;
        }

        const { pixelScale } = computeAndApplyCanvasMetrics(
          chainW,
          chainH,
          ms.info.width,
          ms.info.height
        );

        const activeSplit = compareMode === 'split' ? splitPos : -1.0;
        const displaySampling =
          zoomMode !== 'fit' || renderer.hasForceNearestNode(currentNodes) ? 'nearest' : 'linear';

        renderer.presentToScreen({
          showOriginal: holdActive,
          splitPos: activeSplit,
          displaySampling,
          compareTarget: hasSnapshot ? compareTarget : 'original',
        });

        // Avoid synchronous gl.getError() GPU command-buffer flush stall on every 60fps frame;
        // check on new chain executions & periodically every 60 frames instead.
        glErrCheckCounterRef.current += 1;
        const shouldCheckGlErr = ranExecute || glErrCheckCounterRef.current % 60 === 0;
        if (renderer.ctx.isContextLost()) {
          contextLostRef.current = true;
          setContextLost(true);
          window.clearTimeout(recoveryTimerRef.current);
          recoveryTimerRef.current = window.setTimeout(() => {
            if (contextLostRef.current && document.visibilityState === 'visible') {
              triggerHardCanvasRecovery();
            }
          }, 600);
          return;
        }
        if (shouldCheckGlErr) {
          const glErr = renderer.ctx.gl.getError();
          if (glErr === 0x9242) {
            contextLostRef.current = true;
            setContextLost(true);
            window.clearTimeout(recoveryTimerRef.current);
            recoveryTimerRef.current = window.setTimeout(() => {
              if (contextLostRef.current && document.visibilityState === 'visible') {
                triggerHardCanvasRecovery();
              }
            }, 600);
            return;
          }
          if (glErr !== 0) {
            setEngineError(`WebGL 运行时错误: 0x${glErr.toString(16)}`);
          }
        }

        const acc = fpsAccumRef.current;
        acc.frames += 1;
        const now = performance.now();
        if (now - acc.lastStamp >= 400) {
          acc.fps = Math.round((acc.frames * 1000) / (now - acc.lastStamp));
          acc.frames = 0;
          acc.lastStamp = now;
        }

        // P0 #1: Throttle React telemetry updates to <= 4Hz (or immediately when geometry/passCount changes)
        const sig = `${ms.info.width}x${ms.info.height}:${chainW}x${chainH}:${passCount}:${pixelScale}:${dpr}`;
        if (sig !== lastStatsSigRef.current || now - lastStatsEmitRef.current >= 250) {
          lastStatsSigRef.current = sig;
          lastStatsEmitRef.current = now;
          const nextStats: RenderStats = {
            fps: acc.fps,
            passCount,
            inputWidth: ms.info.width,
            inputHeight: ms.info.height,
            outputWidth: chainW,
            outputHeight: chainH,
            canvasBackingWidth: canvas.width,
            canvasBackingHeight: canvas.height,
            dpr,
            pixelScale,
          };
          setStats(nextStats);
          onStatsChange?.(nextStats);
        }
      } catch (err) {
        if (err instanceof WebGLContextLostError || renderer.ctx.isContextLost()) {
          contextLostRef.current = true;
          setContextLost(true);
          window.clearTimeout(recoveryTimerRef.current);
          recoveryTimerRef.current = window.setTimeout(() => {
            if (contextLostRef.current && document.visibilityState === 'visible') {
              triggerHardCanvasRecovery();
            }
          }, 600);
        } else {
          setEngineError(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [
      compareMode,
      compareTarget,
      computeAndApplyCanvasMetrics,
      dpr,
      hasSnapshot,
      holdActive,
      onStatsChange,
      splitPos,
      triggerHardCanvasRecovery,
      zoomMode,
    ]
  );

  // Main render loop (P0 #5: stops completely when paused & no animated shader)
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !mediaSource) return;

    const animatedShader = renderer.hasAnimatedNode(effectiveNodes);
    const shouldLoop = (isDynamicMedia && isPlaying) || animatedShader;
    let rafId = 0;
    let alive = true;
    let lastNow = performance.now();
    let lastUiTimeSync = lastNow;

    const hasRVFC =
      (mediaSource.kind === 'video' || mediaSource.kind === 'camera') &&
      typeof (mediaSource.video as HTMLVideoElement & { requestVideoFrameCallback?: unknown })
        .requestVideoFrameCallback === 'function';

    const tick = (now: number) => {
      if (!alive) return;
      if (exportingRef.current) {
        if (shouldLoop) rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.1, Math.max(0, (now - lastNow) * 0.001));
      lastNow = now;

      let mediaClock = (now - startTimeRef.current) * 0.001;
      const ms = mediaSourceRef.current;
      let skipRedundantVideoFrame = false;

      if (ms?.kind === 'demo_video') {
        const dur = ms.info.durationSec ?? 6;
        if (isPlayingRef.current) {
          playTimeRef.current = (playTimeRef.current + dt) % dur;
          renderMotionDemoFrame(ms.canvas, playTimeRef.current);
          renderer.setSource(ms.canvas, ms.info.width, ms.info.height, false);
        }
        mediaClock = playTimeRef.current;
      } else if (ms?.kind === 'gif') {
        const dur = (ms.gif.totalDurationMs || 1000) / 1000;
        if (isPlayingRef.current) {
          playTimeRef.current = (playTimeRef.current + dt) % dur;
          const fIdx = pickGifFrameIndex(ms.gif, playTimeRef.current);
          if (fIdx !== lastGifFrameRef.current) {
            renderer.setSource(ms.gif.frames[fIdx].canvas, ms.info.width, ms.info.height, false);
            lastGifFrameRef.current = fIdx;
          } else if (!animatedShader) {
            skipRedundantVideoFrame = true;
          }
        }
        mediaClock = playTimeRef.current;
      } else if (ms?.kind === 'video') {
        if (ms.video.readyState >= 2 && (!hasRVFC || videoFrameDirtyRef.current)) {
          if (isPlayingRef.current || videoFrameDirtyRef.current) {
            renderer.setSource(ms.video, ms.info.width, ms.info.height, false);
            videoFrameDirtyRef.current = false;
            renderedVideoSeqRef.current = videoFrameSeqRef.current;
          }
        } else if (
          hasRVFC &&
          !animatedShader &&
          renderedVideoSeqRef.current === videoFrameSeqRef.current &&
          lastExecutedSigRef.current !== ''
        ) {
          // Skip redundant 60Hz GPU passes between 24/30fps decoded video frames
          skipRedundantVideoFrame = true;
        }
        playTimeRef.current = ms.video.currentTime || 0;
        mediaClock = playTimeRef.current;
      } else if (ms?.kind === 'camera') {
        if (ms.video.readyState >= 2 && (!hasRVFC || videoFrameDirtyRef.current)) {
          uploadCameraFrame(renderer, ms, false);
          videoFrameDirtyRef.current = false;
          renderedVideoSeqRef.current = videoFrameSeqRef.current;
        } else if (
          hasRVFC &&
          !animatedShader &&
          renderedVideoSeqRef.current === videoFrameSeqRef.current &&
          lastExecutedSigRef.current !== ''
        ) {
          skipRedundantVideoFrame = true;
        }
        mediaClock = (now - startTimeRef.current) * 0.001;
      }

      if (isDynamicMedia && now - lastUiTimeSync >= 120) {
        setPlayTimeSec(playTimeRef.current);
        lastUiTimeSync = now;
      }

      if (!skipRedundantVideoFrame) {
        renderSingleFrame(mediaClock, isDynamicMedia && isPlayingRef.current);
      }

      if (shouldLoop) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
    };
  }, [effectiveNodes, globalMix, interactiveDragging, mediaSource, isDynamicMedia, isPlaying, renderSingleFrame, rendererReadyRev, shaderRegistryRev]);

  const handleTogglePlay = () => {
    const ms = mediaSourceRef.current;
    if (!ms) return;
    if (ms.kind === 'video') {
      if (ms.video.paused) {
        ms.video.play().catch(() => {});
        setIsPlaying(true);
      } else {
        ms.video.pause();
        setIsPlaying(false);
      }
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const handleSeek = (sec: number) => {
    const renderer = rendererRef.current;
    const ms = mediaSourceRef.current;
    if (!renderer || !ms) return;
    playTimeRef.current = sec;
    setPlayTimeSec(sec);
    renderer.resetTemporalHistory();

    if (ms.kind === 'demo_video') {
      renderMotionDemoFrame(ms.canvas, sec);
      renderer.setSource(ms.canvas, ms.info.width, ms.info.height, true);
      renderSingleFrame(sec, false);
    } else if (ms.kind === 'gif') {
      const idx = pickGifFrameIndex(ms.gif, sec);
      lastGifFrameRef.current = idx;
      renderer.setSource(ms.gif.frames[idx].canvas, ms.info.width, ms.info.height, true);
      renderSingleFrame(sec, false);
    } else if (ms.kind === 'video') {
      videoFrameDirtyRef.current = true;
      ms.video.currentTime = sec;
    }
  };

  // P1 #8: Pin/Clear A/B snapshot
  const handleTogglePinSnapshot = () => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (hasSnapshot) {
      renderer.clearSnapshot();
      setHasSnapshot(false);
      setCompareTarget('original');
    } else {
      const ok = renderer.pinSnapshot();
      if (ok) {
        setHasSnapshot(true);
        setCompareTarget('snapshot');
      }
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      getCanvasElement: () => canvasRef.current,
      renderExportImageData: (scale: number, resizeOpts?: ExportResizeOptions) => {
        const renderer = rendererRef.current;
        const ms = mediaSourceRef.current;
        if (!renderer || !ms || renderer.ctx.isContextLost()) return null;
        const t = isDynamicMedia
          ? playTimeRef.current
          : (performance.now() - startTimeRef.current) * 0.001;
        return renderer.renderToImageData(nodes, t, scale, false, resizeOpts, globalMixRef.current);
      },
      renderExternalSourceToData: (
        source: TexImageSource,
        width: number,
        height: number,
        scale: number,
        resizeOpts?: ExportResizeOptions
      ) => {
        const renderer = rendererRef.current;
        if (!renderer || contextLostRef.current || renderer.ctx.isContextLost()) return null;
        return renderer.renderExternalSourceToImageData(
          source,
          width,
          height,
          nodes,
          scale,
          resizeOpts,
          globalMixRef.current
        );
      },
      renderPresetThumbnail: (
        presetNodes: FilterNodeConfig[],
        workingCanvas: HTMLCanvasElement,
        sourceKey?: string
      ) => {
        const renderer = rendererRef.current;
        if (!renderer || contextLostRef.current || renderer.ctx.isContextLost()) return null;
        return renderer.renderThumbnailToImageData(
          presetNodes,
          workingCanvas,
          workingCanvas.width,
          workingCanvas.height,
          420,
          sourceKey
        );
      },
      resetTemporalForExport: () => {
        rendererRef.current?.resetTemporalHistory();
      },
      beginVideoExport: () => {
        exportingRef.current = true;
        rendererRef.current?.resetTemporalHistory();
      },
      endVideoExport: () => {
        exportingRef.current = false;
        lastExecutedSigRef.current = '';
        videoFrameDirtyRef.current = true;
        renderedVideoSeqRef.current = -1;
        const renderer = rendererRef.current;
        const ms = mediaSourceRef.current;
        if (renderer && ms && !renderer.ctx.isContextLost()) {
          try {
            if (ms.kind === 'image') {
              renderer.setSource(ms.element, ms.info.width, ms.info.height, false);
            } else if (ms.kind === 'video' && ms.video.readyState >= 2) {
              renderer.setSource(ms.video, ms.info.width, ms.info.height, false);
            }
          } catch {
            // ignore restore errors if context is mid-recovery
          }
        }
        renderSingleFrame(playTimeRef.current, false);
      },
      sampleFrameAt: async (timeSec: number, scale: number, resizeOpts?: ExportResizeOptions) => {
        const renderer = rendererRef.current;
        const ms = mediaSourceRef.current;
        if (!renderer || !ms) return null;

        if (ms.kind === 'demo_video') {
          const dur = ms.info.durationSec ?? 6;
          const t = timeSec % dur;
          renderMotionDemoFrame(ms.canvas, t);
          renderer.setSource(ms.canvas, ms.info.width, ms.info.height, false);
        } else if (ms.kind === 'gif') {
          const idx = pickGifFrameIndex(ms.gif, timeSec);
          renderer.setSource(ms.gif.frames[idx].canvas, ms.info.width, ms.info.height, false);
        } else if (ms.kind === 'video') {
          const dur = Math.max(0.1, ms.video.duration || ms.info.durationSec || 3);
          const targetT = Math.min(Math.max(0, timeSec), Math.max(0, dur - 0.004));
          if (!ms.video.paused) ms.video.pause();
          if (Math.abs((ms.video.currentTime || 0) - targetT) > 0.002) {
            await new Promise<void>((resolve) => {
              let settled = false;
              const done = () => {
                if (settled) return;
                settled = true;
                ms.video.removeEventListener('seeked', done);
                resolve();
              };
              ms.video.addEventListener('seeked', done, { once: true });
              ms.video.currentTime = targetT;
              setTimeout(done, 150);
            });
          }
          if (ms.video.readyState >= 2) {
            renderer.setSource(ms.video, ms.info.width, ms.info.height, false);
          }
        }
        return renderer.renderToImageData(
          nodes,
          timeSec,
          scale,
          true,
          resizeOpts,
          globalMixRef.current
        );
      },
      sampleCanvasFrameAt: async (
        timeSec: number,
        scale: number,
        resizeOpts?: ExportResizeOptions,
        opts?: { noSeek?: boolean; evenDimensions?: boolean }
      ) => {
        const renderer = rendererRef.current;
        const ms = mediaSourceRef.current;
        if (!renderer || !ms || renderer.ctx.isContextLost()) return null;

        if (ms.kind === 'demo_video') {
          const dur = ms.info.durationSec ?? 6;
          const t = timeSec % dur;
          renderMotionDemoFrame(ms.canvas, t);
          renderer.setSource(ms.canvas, ms.info.width, ms.info.height, false);
        } else if (ms.kind === 'gif') {
          const idx = pickGifFrameIndex(ms.gif, timeSec);
          renderer.setSource(ms.gif.frames[idx].canvas, ms.info.width, ms.info.height, false);
        } else if (ms.kind === 'video') {
          if (!opts?.noSeek) {
            const dur = Math.max(0.1, ms.video.duration || ms.info.durationSec || 3);
            const targetT = Math.min(Math.max(0, timeSec), Math.max(0, dur - 0.004));
            if (!ms.video.paused) ms.video.pause();
            if (Math.abs((ms.video.currentTime || 0) - targetT) > 0.002) {
              await new Promise<void>((resolve) => {
                let settled = false;
                const done = () => {
                  if (settled) return;
                  settled = true;
                  ms.video.removeEventListener('seeked', done);
                  resolve();
                };
                ms.video.addEventListener('seeked', done, { once: true });
                ms.video.currentTime = targetT;
                setTimeout(done, 150);
              });
            }
          }
          if (ms.video.readyState >= 2) {
            renderer.setSource(ms.video, ms.info.width, ms.info.height, false);
          }
        }

        return renderer.renderToCanvasFrame(
          nodes,
          timeSec,
          scale,
          true,
          resizeOpts,
          globalMixRef.current,
          opts?.evenDimensions ?? true
        );
      },
    }),
    [isDynamicMedia, nodes, renderSingleFrame]
  );

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = 0;
    }
  };

  // Unified stage pointer gestures (P0 #4: long-press compare, double-tap cycle zoom, pinch-zoom, pan)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (splitDragRef.current) return;
    if ((e.target as HTMLElement).closest('.viewport-float-controls, .floating-popover')) return;

    setZoomMenuOpen(false);
    setSampleMenuOpen(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch start
    if (activePointersRef.current.size === 2) {
      clearLongPress();
      setIsHoldingCompare(false);
      panDragRef.current.active = false;
      const pts = [...activePointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartRef.current = {
        dist: Math.max(10, dist),
        baseZoom: zoomMode === 'fit' ? 1 : zoomMode,
      };
      return;
    }

    // Single pointer down: arm long-press (280ms) + pan
    downPosRef.current = { x: e.clientX, y: e.clientY, time: performance.now() };
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = 0;
      setIsHoldingCompare(true);
    }, 280);

    if (zoomMode !== 'fit') {
      panDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (splitDragRef.current && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
      setSplitPos(Math.max(0.02, Math.min(0.98, ratio)));
      return;
    }

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Pinch-to-integer-zoom
    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = [...activePointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = dist / pinchStartRef.current.dist;
      const snapped = snapZoomFromFactor(pinchStartRef.current.baseZoom * ratio);
      if (snapped !== zoomMode) {
        onZoomModeChange(snapped);
      }
      return;
    }

    // Cancel long-press if pointer moved >= 8px (P0 #4)
    if (downPosRef.current) {
      const moved = Math.hypot(e.clientX - downPosRef.current.x, e.clientY - downPosRef.current.y);
      if (moved >= 8) {
        clearLongPress();
      }
    }

    if (!panDragRef.current.active || isHoldingCompare) return;
    const dx = e.clientX - panDragRef.current.startX;
    const dy = e.clientY - panDragRef.current.startY;
    setPan({
      x: Math.round((panDragRef.current.origX + dx) * dpr) / dpr,
      y: Math.round((panDragRef.current.origY + dy) * dpr) / dpr,
    });
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    clearLongPress();
    const wasHolding = isHoldingCompare;
    if (wasHolding) setIsHoldingCompare(false);

    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }

    // Detect clean double-tap / double-click -> cycle fit -> 200% -> 300% -> fit
    if (!wasHolding && downPosRef.current && activePointersRef.current.size === 0 && !splitDragRef.current) {
      const now = performance.now();
      const moved = Math.hypot(e.clientX - downPosRef.current.x, e.clientY - downPosRef.current.y);
      const elapsed = now - downPosRef.current.time;
      if (moved < 8 && elapsed < 260) {
        const prev = lastTapRef.current;
        if (prev && now - prev.time < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 36) {
          lastTapRef.current = null;
          const nextZoom: ZoomMode = zoomMode === 'fit' ? 2 : zoomMode === 2 ? 3 : 'fit';
          onZoomModeChange(nextZoom);
        } else {
          lastTapRef.current = { x: e.clientX, y: e.clientY, time: now };
        }
      }
    }

    downPosRef.current = null;
    panDragRef.current.active = false;
    splitDragRef.current = false;
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('image/') || file.type.startsWith('video/'))) {
      onImportFile(file);
    }
  };

  const snappedPanX = Math.round(pan.x * dpr) / dpr;
  const snappedPanY = Math.round(pan.y * dpr) / dpr;
  const durationSec = mediaInfo?.durationSec ?? 6;
  const zoomLabel = zoomMode === 'fit' ? '适应' : `${zoomMode * 100}%`;

  return (
    <section
      className={`viewport-root ${isDraggingOver ? 'drag-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={containerRef}
        className={`viewport-stage ${zoomMode !== 'fit' ? 'pannable' : ''}`}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
      >
        <div
          className="canvas-wrapper"
          style={{
            width: `${canvasCssSize.width}px`,
            height: `${canvasCssSize.height}px`,
            transform:
              zoomMode === 'fit'
                ? 'none'
                : `translate3d(${snappedPanX}px, ${snappedPanY}px, 0)`,
          }}
        >
          <canvas
            key={canvasEpoch}
            ref={canvasRef}
            className="webgl-canvas"
            style={{
              width: `${canvasCssSize.width}px`,
              height: `${canvasCssSize.height}px`,
              imageRendering: 'pixelated',
            }}
          />

          {compareMode === 'split' && (
            <div
              className="split-handle"
              style={{ left: `${splitPos * 100}%` }}
              onPointerDown={(e) => {
                e.stopPropagation();
                splitDragRef.current = true;
                (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              }}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              title="拖动分屏对比滑杆"
            >
              <span className="split-knob">⇆</span>
            </div>
          )}

          {holdActive && (
            <div className="compare-badge">
              {hasSnapshot && compareTarget === 'snapshot' ? 'A/B 固定快照' : '原图对比'}
            </div>
          )}
          {previewNodes && !holdActive && (
            <div className="compare-badge preview-badge">悬停预览</div>
          )}

          {mediaSource?.kind === 'camera' && (
            <div className={`camera-live-badge ${cameraRecording ? 'is-recording' : ''}`}>
              <span className="camera-rec-dot" aria-hidden="true" />
              {cameraRecording
                ? `REC ${String(Math.floor(cameraRecSec / 60)).padStart(2, '0')}:${String(
                    Math.floor(cameraRecSec % 60)
                  ).padStart(2, '0')}`
                : 'LIVE 取景器'}
            </div>
          )}

          {mediaSource?.kind === 'camera' && cameraFlashSeq > 0 && (
            <div key={cameraFlashSeq} className="camera-flash-overlay" aria-hidden="true" />
          )}
        </div>

        {/* MOBILE FLOATING CORNER BADGES (Section 1) */}
        {isPhone ? (
          <>
            <div className="viewport-float-controls corner-bl">
              <button
                type="button"
                className={`float-pill icon-pill ${infoOpen ? 'active' : ''}`}
                onClick={() => setInfoOpen((v) => !v)}
                aria-label="查看画面遥测信息"
                title="遥测信息"
              >
                ⓘ
              </button>
              {infoOpen && stats && (
                <div className="floating-popover info-popover mono-telemetry">
                  <div>
                    源 {stats.inputWidth}×{stats.inputHeight} → 输出 {stats.outputWidth}×{stats.outputHeight}
                  </div>
                  <div>
                    Pass {stats.passCount} · 缩放 {zoomMode === 'fit' ? `${Math.round(stats.pixelScale * 100)}%` : zoomLabel} · DPR {stats.dpr} · {stats.fps}fps
                  </div>
                  <div className="popover-hint">长按画布看{hasSnapshot ? '快照' : '原图'} · 双击切缩放</div>
                </div>
              )}
            </div>

            <div className="viewport-float-controls corner-br">
              <button
                type="button"
                className={`float-pill icon-pill ${hasSnapshot ? 'active amber' : ''}`}
                onClick={handleTogglePinSnapshot}
                aria-label={hasSnapshot ? '清除固定快照' : '固定当前画面作 A/B 对比'}
                title={hasSnapshot ? '已固定 A/B 快照（点击取消）' : '固定当前画面作 A/B 对比'}
              >
                📌
              </button>
              <button
                type="button"
                className={`float-pill icon-pill ${compareMode === 'split' ? 'active' : ''}`}
                onClick={() => setCompareMode((m) => (m === 'split' ? 'off' : 'split'))}
                aria-label="分屏对比"
                title="分屏对比"
              >
                ⇆
              </button>
              <div className="zoom-badge-wrap">
                <button
                  type="button"
                  className={`float-pill zoom-pill ${zoomMode !== 'fit' ? 'active' : ''}`}
                  onClick={() => setZoomMenuOpen((v) => !v)}
                  aria-label="缩放倍率"
                >
                  ⤢ {zoomLabel}
                </button>
                {zoomMenuOpen && (
                  <div className="floating-popover zoom-popover">
                    {ZOOM_STEPS.map((z) => (
                      <button
                        key={String(z)}
                        type="button"
                        className={`popover-item ${zoomMode === z ? 'active' : ''}`}
                        onClick={() => {
                          onZoomModeChange(z);
                          setZoomMenuOpen(false);
                        }}
                      >
                        {z === 'fit' ? '适应屏幕' : `${z * 100}%`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          /* DESKTOP & TABLET FLOATING BOTTOM-CENTER TOOLBAR (Section 2 & 3) */
          <div className="viewport-float-controls desktop-float-bar">
            <div className="float-group" role="group" aria-label="画布整数倍缩放">
              {ZOOM_STEPS.map((z) => (
                <button
                  key={String(z)}
                  type="button"
                  className={`float-btn ${zoomMode === z ? 'active' : ''}`}
                  onClick={() => onZoomModeChange(z)}
                >
                  {z === 'fit' ? '适应' : `${z * 100}%`}
                </button>
              ))}
            </div>

            <span className="float-divider" aria-hidden="true" />

            <div className="float-group">
              <button
                type="button"
                className={`float-btn compare-hold ${holdActive ? 'active' : ''}`}
                onPointerDown={() => setIsHoldingCompare(true)}
                onPointerUp={() => setIsHoldingCompare(false)}
                onPointerLeave={() => setIsHoldingCompare(false)}
                onPointerCancel={() => setIsHoldingCompare(false)}
                title="按住或按空格键对比（支持 A/B 快照）"
              >
                {hasSnapshot ? '按住看快照' : '按住看原图'}
              </button>
              <button
                type="button"
                className={`float-btn ${compareMode === 'split' ? 'active' : ''}`}
                onClick={() => setCompareMode((m) => (m === 'split' ? 'off' : 'split'))}
              >
                ⇆ 分屏
              </button>
              <button
                type="button"
                className={`float-btn ${hasSnapshot ? 'active amber' : ''}`}
                onClick={handleTogglePinSnapshot}
                title={hasSnapshot ? '点击解除固定快照' : '固定当前效果作为 A/B 对比基准'}
              >
                📌 {hasSnapshot ? '已固定' : '固定A/B'}
              </button>
            </div>

            <span className="float-divider" aria-hidden="true" />

            <div className="float-group sample-dropdown-wrap">
              <button
                type="button"
                className={`float-btn ${sampleMenuOpen ? 'active' : ''}`}
                onClick={() => setSampleMenuOpen((v) => !v)}
              >
                内置素材 ▾
              </button>
              {sampleMenuOpen && (
                <div className="floating-popover sample-popover">
                  <button
                    type="button"
                    className={`popover-item ${mediaInfo?.name.includes('测试卡') ? 'active' : ''}`}
                    onClick={() => {
                      onSelectSample('retro_calibration');
                      setSampleMenuOpen(false);
                    }}
                  >
                    综合色彩测试卡
                  </button>
                  <button
                    type="button"
                    className={`popover-item ${mediaInfo?.name.includes('像素街机') ? 'active' : ''}`}
                    onClick={() => {
                      onSelectSample('pixel_arcade');
                      setSampleMenuOpen(false);
                    }}
                  >
                    像素街机测试图
                  </button>
                  <button
                    type="button"
                    className={`popover-item ${mediaSource?.kind === 'demo_video' ? 'active' : ''}`}
                    onClick={() => {
                      onSelectSample('motion_demo');
                      setSampleMenuOpen(false);
                    }}
                  >
                    动态测试视频（6s）
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {isDraggingOver && (
          <div className="drop-overlay">
            <span>松开即导入 PNG / JPG / GIF / MP4 / WebM</span>
          </div>
        )}

        {contextLost && !engineError && (
          <div className="engine-recover-banner" role="status">
            <span>显卡上下文已暂时释放，正在自动恢复画布…</span>
            <button
              type="button"
              className="mini-btn"
              onClick={triggerHardCanvasRecovery}
            >
              立即恢复
            </button>
          </div>
        )}

        {engineError && (
          <div className="engine-error-banner" role="alert">
            <div className="engine-error-head">
              <strong>渲染引擎报错：</strong>
              <button
                type="button"
                className="mini-btn"
                onClick={triggerHardCanvasRecovery}
              >
                重建渲染引擎
              </button>
            </div>
            <pre>{engineError}</pre>
          </div>
        )}
      </div>

      {/* Live Retro Camera Viewfinder Controls */}
      {mediaSource?.kind === 'camera' && (
        <div className="camera-hud-bar" role="toolbar" aria-label="复古相机实拍控制">
          <button
            type="button"
            className="vp-btn"
            onClick={onCameraSwitchFacing}
            title="切换前置/后置摄像头"
          >
            ⇄ {mediaSource.facingMode === 'user' ? '切后摄' : '切前摄'}
          </button>
          <button
            type="button"
            className={`vp-btn ${mediaSource.mirror ? 'active' : ''}`}
            onClick={onCameraToggleMirror}
            title="水平镜像预览与成片"
          >
            ↔ 镜像
          </button>
          <button
            type="button"
            className="camera-shutter-btn"
            onClick={onCameraShutter}
            title="按下快门：按当前复古滤镜链直拍保存 PNG"
          >
            ● 快门拍照
          </button>
          <button
            type="button"
            className={`vp-btn camera-rec-btn ${cameraRecording ? 'recording' : ''}`}
            onClick={onCameraToggleRecord}
            title={cameraRecording ? '停止录像并保存' : '按当前滤镜链实时录像'}
          >
            {cameraRecording ? '⏹ 停录保存' : '● 录像'}
          </button>
          <button
            type="button"
            className="vp-btn"
            onClick={onCameraStop}
            title="关闭摄像头并返回原媒体"
          >
            ✕ 退出
          </button>
        </div>
      )}

      {/* Dynamic Media Playback Bar (hidden during live camera feed) */}
      {isDynamicMedia && mediaSource?.kind !== 'camera' && (
        <div className="playback-bar">
          <button
            type="button"
            className="vp-btn play-btn"
            onClick={handleTogglePlay}
            aria-label={isPlaying ? '暂停' : '播放'}
          >
            {isPlaying ? '⏸' : '▶'}
          </button>
          <input
            type="range"
            className="timeline-slider"
            min={0}
            max={Math.max(0.1, durationSec)}
            step={0.03}
            value={Math.min(durationSec, playTimeSec)}
            onChange={(e) => handleSeek(Number.parseFloat(e.target.value))}
          />
          <span className="mono-val playback-time">
            {playTimeSec.toFixed(1)} / {durationSec.toFixed(1)}s
          </span>
        </div>
      )}

      {/* Desktop-only quiet telemetry bar (hidden on phone per Section 0 #7) */}
      {isDesktop && (
        <div className="viewport-status">
          <span className="status-filename">{mediaInfo ? mediaInfo.name : '未加载媒体'}</span>
          {stats && (
            <span className="mono-telemetry">
              源 {stats.inputWidth}×{stats.inputHeight} → 输出 {stats.outputWidth}×{stats.outputHeight}
              {' · '}Pass {stats.passCount}
              {' · '}缩放 {zoomMode === 'fit' ? `${Math.round(stats.pixelScale * 100)}%` : zoomLabel}
              {' · '}DPR {stats.dpr}
            </span>
          )}
        </div>
      )}
    </section>
  );
});
