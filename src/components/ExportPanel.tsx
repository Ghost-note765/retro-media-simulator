import { Capacitor } from '@capacitor/core';
import React, { useEffect, useMemo, useState } from 'react';
import { extractCpuExportTasks } from '../engine/CpuPassClient';
import {
  clearDefaultExportDirectory,
  isDesktopDirectoryPickerSupported,
  loadDefaultExportDirectory,
  pickDefaultExportDirectory,
  type SavedExportDirectory,
} from '../engine/DesktopSaveFolder';
import {
  type BatchImageRenderFn,
  type CanvasFrameSampler,
  computeTargetVideoBitrate,
  exportAnimatedGif,
  exportBatchImages,
  exportRenderedVideo,
  exportStaticImage,
  imageDataToBlob,
  type FrameSampler,
} from '../engine/MediaExporter';
import { SHADER_DEF_MAP } from '../engine/ShaderRegistry';
import type {
  ExportFormat,
  ExportOptions,
  ExportResizeOptions,
  ExportResizeSampling,
  MediaInfo,
  RenderStats,
  RetroAudioMode,
} from '../types/media';
import type { FilterNodeConfig } from '../types/pipeline';

interface ExportPanelProps {
  open: boolean;
  inline?: boolean;
  defaultFilename: string;
  mediaInfo: MediaInfo | null;
  sourceVideoEl?: HTMLVideoElement | null;
  batchFiles?: File[];
  presetSuffix?: string;
  onAddBatchFiles?: (files: File[]) => void;
  onClearBatch?: () => void;
  onRenderExternalForBatch?: BatchImageRenderFn;
  nodes: FilterNodeConfig[];
  stats: RenderStats | null;
  onRequestImageData: (
    scale: number,
    resizeOpts?: ExportResizeOptions
  ) => {
    imageData: ImageData;
    width: number;
    height: number;
  } | null;
  onResetTemporal: () => void;
  onBeginVideoExport?: () => void;
  onEndVideoExport?: () => void;
  onSampleFrameAt: FrameSampler;
  onSampleCanvasFrameAt?: CanvasFrameSampler;
  onBusyChange?: (busy: boolean) => void;
  onEnableDynamicEffect: () => void;
  onClose?: () => void;
}

const FORMAT_CARDS: { id: ExportFormat; title: string; sub: string }[] = [
  { id: 'png', title: 'PNG', sub: '无损像素保真' },
  { id: 'jpeg', title: 'JPG', sub: '轻量化分享' },
  { id: 'gif', title: 'GIF', sub: '256色动图' },
  { id: 'video', title: '视频', sub: 'MP4 / WebM' },
];

const SCALE_PRESETS: number[] = [0.25, 0.5, 0.75, 1, 2, 3, 4];
const LONG_EDGE_QUICK: number[] = [320, 640, 1080];
const LS_ALSO_SHARE_KEY = 'retro_media_sim_mobile_also_share_v1';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatScaleLabel(s: number): string {
  return s < 1 ? `${s}×` : `${s}×`;
}

export const ExportPanel: React.FC<ExportPanelProps> = ({
  open,
  inline = false,
  defaultFilename,
  mediaInfo,
  sourceVideoEl = null,
  batchFiles = [],
  presetSuffix = 'retro',
  onAddBatchFiles,
  onClearBatch,
  onRenderExternalForBatch,
  nodes,
  stats,
  onRequestImageData,
  onResetTemporal,
  onBeginVideoExport,
  onEndVideoExport,
  onSampleFrameAt,
  onSampleCanvasFrameAt,
  onBusyChange,
  onEnableDynamicEffect,
  onClose,
}) => {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [quality, setQuality] = useState(0.92);
  const [scale, setScale] = useState<number>(1);
  const [customLongEdgeText, setCustomLongEdgeText] = useState('');
  const [resizeSampling, setResizeSampling] = useState<ExportResizeSampling>('auto');
  const [filename, setFilename] = useState(defaultFilename);
  const [useCpuPrecisionPass, setUseCpuPrecisionPass] = useState(true);
  const [gifFps, setGifFps] = useState(12);
  const [gifDither, setGifDither] = useState(true);
  const [videoContainerFps, setVideoContainerFps] = useState<24 | 30>(30);
  const [clipStartSec, setClipStartSec] = useState(0);
  const [clipDurationSec, setClipDurationSec] = useState(2.5);
  const [keepVideoAudio, setKeepVideoAudio] = useState(true);
  const [retroAudioMode, setRetroAudioMode] = useState<RetroAudioMode>('original');
  const batchInputRef = React.useRef<HTMLInputElement | null>(null);
  const previewImageCacheRef = React.useRef<{ key: string; imageData: ImageData } | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ ratio: number; label: string } | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [sizePreview, setSizePreview] = useState<{
    loading: boolean;
    label: string;
    detail?: string;
  }>({ loading: false, label: '等待测算…' });

  const isNativeAndroid = Capacitor.isNativePlatform();
  const dirPickerSupported = useMemo(() => isDesktopDirectoryPickerSupported(), []);
  const [desktopDir, setDesktopDir] = useState<SavedExportDirectory | null>(null);
  const [alsoShareAfterSave, setAlsoShareAfterSave] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LS_ALSO_SHARE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!dirPickerSupported) return;
    let alive = true;
    void loadDefaultExportDirectory().then((saved) => {
      if (alive) setDesktopDir(saved);
    });
    return () => {
      alive = false;
    };
  }, [dirPickerSupported]);

  const handleToggleAlsoShare = (checked: boolean) => {
    setAlsoShareAfterSave(checked);
    try {
      localStorage.setItem(LS_ALSO_SHARE_KEY, checked ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  };

  const handlePickDesktopDir = async () => {
    try {
      const picked = await pickDefaultExportDirectory();
      if (picked) {
        setDesktopDir(picked);
        setResultMsg(`已将默认保存位置设为文件夹「${picked.name}」`);
      }
    } catch (err) {
      setResultMsg(`设置目录失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleClearDesktopDir = async () => {
    await clearDefaultExportDirectory();
    setDesktopDir(null);
    setResultMsg('已恢复为浏览器默认下载目录');
  };

  useEffect(() => {
    if (open || inline) {
      setFilename(defaultFilename);
      setClipStartSec(0);
      if (mediaInfo?.durationSec) {
        setClipDurationSec(Math.min(15, Math.max(1, Number(mediaInfo.durationSec.toFixed(1)))));
      }
    }
  }, [open, inline, defaultFilename, mediaInfo?.durationSec]);

  const parsedCustomLongEdge = useMemo(() => {
    const trimmed = customLongEdgeText.trim();
    if (!trimmed) return undefined;
    const n = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(n) || n < 32) return undefined;
    return Math.min(4096, n);
  }, [customLongEdgeText]);

  const baseW = stats?.outputWidth ?? 0;
  const baseH = stats?.outputHeight ?? 0;

  const { outW, outH, effectiveScale, isDownscaling } = useMemo(() => {
    if (baseW <= 0 || baseH <= 0) {
      return { outW: 0, outH: 0, effectiveScale: scale, isDownscaling: scale < 1 };
    }
    if (parsedCustomLongEdge) {
      const longEdge = Math.max(baseW, baseH, 1);
      const ratio = parsedCustomLongEdge / longEdge;
      const w = Math.max(16, Math.min(4096, Math.round(baseW * ratio)));
      const h = Math.max(16, Math.min(4096, Math.round(baseH * ratio)));
      return {
        outW: w,
        outH: h,
        effectiveScale: ratio,
        isDownscaling: w < baseW || h < baseH,
      };
    }
    const w = Math.max(16, Math.min(4096, Math.round(baseW * scale)));
    const h = Math.max(16, Math.min(4096, Math.round(baseH * scale)));
    return {
      outW: w,
      outH: h,
      effectiveScale: scale,
      isDownscaling: scale < 1,
    };
  }, [baseW, baseH, parsedCustomLongEdge, scale]);

  const cpuTasks = useMemo(() => extractCpuExportTasks(nodes), [nodes]);

  const nodesSignature = useMemo(
    () =>
      nodes
        .map((n) => `${n.id}:${n.enabled ? 1 : 0}:${n.sampling}:${JSON.stringify(n.params)}`)
        .join('|'),
    [nodes]
  );

  // Live debounced export file-size preview (exact toBlob bytes for PNG/JPG, smart estimate for GIF/Video)
  useEffect(() => {
    if ((!open && !inline) || busy || baseW <= 0 || baseH <= 0) return;

    let cancelled = false;
    setSizePreview((prev) => ({ ...prev, loading: true }));

    const timer = window.setTimeout(async () => {
      try {
        const resizeOpts: ExportResizeOptions = {
          maxLongEdge: parsedCustomLongEdge,
          resizeSampling,
        };

        const renderKey = `${nodesSignature}|${baseW}x${baseH}|${scale}|${parsedCustomLongEdge ?? ''}|${resizeSampling}`;
        const getCachedOrRenderImageData = (): ImageData | null => {
          if (previewImageCacheRef.current?.key === renderKey) {
            return previewImageCacheRef.current.imageData;
          }
          const rendered = onRequestImageData(scale, resizeOpts);
          if (!rendered) return null;
          previewImageCacheRef.current = { key: renderKey, imageData: rendered.imageData };
          return rendered.imageData;
        };

        if (format === 'png' || format === 'jpeg') {
          const imgData = getCachedOrRenderImageData();
          if (cancelled || !imgData) return;
          const blob = await imageDataToBlob(imgData, format, quality);
          if (cancelled) return;

          const parts: string[] = [];
          if (mediaInfo?.fileBytes && mediaInfo.fileBytes > 0) {
            const pct = Math.round(((blob.size - mediaInfo.fileBytes) / mediaInfo.fileBytes) * 100);
            parts.push(`较原文件 ${pct > 0 ? `+${pct}%` : `${pct}%`}`);
          }
          if (useCpuPrecisionPass && cpuTasks.length > 0) {
            parts.push('导出含 CPU 精确处理时略有浮动');
          }
          setSizePreview({
            loading: false,
            label: formatBytes(blob.size),
            detail: parts.length > 0 ? parts.join(' · ') : '实测精确体积',
          });
          return;
        }

        if (format === 'gif') {
          const imgData = getCachedOrRenderImageData();
          if (cancelled || !imgData) return;
          const singlePng = await imageDataToBlob(imgData, 'png', 1);
          if (cancelled) return;
          const totalFrames = Math.max(2, Math.round(clipDurationSec * gifFps));
          // GIF LZW compresses 8-bit indexed frames roughly 0.45..0.85x of single RGB PNG entropy
          const ditherFactor = gifDither ? 1.18 : 0.88;
          const minBytes = singlePng.size * totalFrames * 0.34 * ditherFactor;
          const maxBytes = singlePng.size * totalFrames * 0.68 * ditherFactor;
          setSizePreview({
            loading: false,
            label: `约 ${formatBytes(minBytes)} ~ ${formatBytes(maxBytes)}`,
            detail: `${totalFrames} 帧 @ ${gifFps}fps 估算`,
          });
          return;
        }

        // Video estimate based on resolution-adaptive bitrate + optional 128kbps audio
        const encW = outW % 2 === 0 ? outW : outW + 1;
        const encH = outH % 2 === 0 ? outH : outH + 1;
        const hasAudio = Boolean(keepVideoAudio && sourceVideoEl);
        const bitrate = computeTargetVideoBitrate(encW, encH, videoContainerFps) + (hasAudio ? 128_000 : 0);
        const nominalBytes = (bitrate * clipDurationSec) / 8;
        setSizePreview({
          loading: false,
          label: `约 ${formatBytes(nominalBytes * 0.65)} ~ ${formatBytes(nominalBytes * 1.15)}`,
          detail: `${Math.round(bitrate / 1000)} kbps${hasAudio ? '（含音频）' : ''} · ${clipStartSec.toFixed(1)}s→${(clipStartSec + clipDurationSec).toFixed(1)}s`,
        });
      } catch {
        if (!cancelled) {
          setSizePreview({ loading: false, label: '暂无法估算' });
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    open,
    inline,
    busy,
    baseW,
    baseH,
    outW,
    outH,
    format,
    quality,
    scale,
    parsedCustomLongEdge,
    resizeSampling,
    gifFps,
    gifDither,
    videoContainerFps,
    clipStartSec,
    clipDurationSec,
    keepVideoAudio,
    sourceVideoEl,
    useCpuPrecisionPass,
    cpuTasks.length,
    mediaInfo?.fileBytes,
    nodesSignature,
    onRequestImageData,
  ]);

  if (!open && !inline) return null;

  // P1 #6: Detect static image with zero animated nodes in current chain
  const hasAnimatedShader = nodes.some(
    (n) => n.enabled && Boolean(SHADER_DEF_MAP.get(n.shaderId)?.isAnimated?.(n.params))
  );
  const isStaticWithoutMotion = mediaInfo?.kind === 'image' && !hasAnimatedShader;
  const isDynamicFormat = format === 'gif' || format === 'video';

  const handleExport = async () => {
    setBusy(true);
    onBusyChange?.(true);
    setResultMsg(null);
    setProgress(null);

    const resizeOpts: ExportResizeOptions = {
      maxLongEdge: parsedCustomLongEdge,
      resizeSampling,
    };

    const opts: ExportOptions = {
      format,
      quality,
      scale,
      maxLongEdge: parsedCustomLongEdge,
      resizeSampling,
      filename: filename.trim() || defaultFilename,
      useCpuPrecisionPass,
      gifFps,
      gifDither,
      videoContainerFps,
      clipStartSec,
      clipDurationSec,
      keepVideoAudio: Boolean(keepVideoAudio && sourceVideoEl),
      retroAudioMode,
      saveToGallery: true,
      alsoShareAfterSave,
      desktopDirectoryHandle: desktopDir?.handle,
    };

    try {
      if ((format === 'png' || format === 'jpeg') && batchFiles.length >= 2 && onRenderExternalForBatch) {
        const res = await exportBatchImages(
          batchFiles,
          onRenderExternalForBatch,
          nodes,
          opts,
          presetSuffix,
          (ratio, label) => setProgress({ ratio, label })
        );
        setResultMsg(
          `批量导出完成：共 ${res.count} 张（${formatBytes(res.totalBytes)}），已保存至${res.locationLabel}`
        );
      } else if (format === 'png' || format === 'jpeg') {
        const rendered = onRequestImageData(scale, resizeOpts);
        if (!rendered) throw new Error('画布尚未就绪，无法导出。');
        const res = await exportStaticImage(rendered.imageData, nodes, opts);
        const cpuNote = res.cpuPasses > 0 ? `，含 ${res.cpuPasses} 项 CPU 精确通道` : '';
        const fbNote = res.fallbackNote ? `（${res.fallbackNote}）` : '';
        setResultMsg(
          `已保存至${res.locationLabel}：${res.filename}（${res.width}×${res.height}，${formatBytes(res.bytes)}${cpuNote}）${fbNote}`
        );
      } else if (format === 'gif') {
        onResetTemporal();
        const res = await exportAnimatedGif(onSampleFrameAt, nodes, opts, (ratio, label) =>
          setProgress({ ratio, label })
        );
        const fbNote = res.fallbackNote ? `（${res.fallbackNote}）` : '';
        setResultMsg(
          `已保存动图至${res.locationLabel}：${res.filename}（${res.width}×${res.height}，${res.frameCount} 帧，${formatBytes(res.bytes)}）${fbNote}`
        );
      } else {
        onResetTemporal();
        const res = await exportRenderedVideo(
          onSampleFrameAt,
          nodes,
          opts,
          (ratio, label) => setProgress({ ratio, label }),
          sourceVideoEl,
          {
            sampleCanvasFrameAt: onSampleCanvasFrameAt,
            beginVideoExport: onBeginVideoExport,
            endVideoExport: onEndVideoExport,
          }
        );
        const audioNote = res.audioIncluded ? '，含音轨' : '';
        const speedNote =
          res.encoderLabel && typeof res.elapsedMs === 'number'
            ? ` · ${res.encoderLabel} ${(res.elapsedMs / 1000).toFixed(2)}s`
            : '';
        const fbNote = res.fallbackNote ? `（${res.fallbackNote}）` : '';
        setResultMsg(
          `已保存视频至${res.locationLabel}：${res.filename}（${res.width}×${res.height}，${res.frameCount} 帧 @ ${videoContainerFps}fps${audioNote}，${formatBytes(res.bytes)}${speedNote}）${fbNote}`
        );
      }
    } catch (err) {
      setResultMsg(`导出失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  };

  const content = (
    <div className={inline ? 'export-inline' : 'export-modal'}>
      {!inline && (
        <div className="export-header">
          <h3>导出影像</h3>
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
              ×
            </button>
          )}
        </div>
      )}

      <div className="export-body">
        {/* 4 Format Cards */}
        <div className="format-card-grid" role="radiogroup" aria-label="选择导出格式">
          {FORMAT_CARDS.map((card) => {
            const dimmed = isStaticWithoutMotion && (card.id === 'gif' || card.id === 'video');
            return (
              <button
                key={card.id}
                type="button"
                className={`format-card ${format === card.id ? 'active' : ''} ${dimmed ? 'dimmed' : ''}`}
                onClick={() => setFormat(card.id)}
              >
                <span className="format-card-title">{card.title}</span>
                <span className="format-card-sub">{card.sub}</span>
              </button>
            );
          })}
        </div>

        {/* Static-image GIF/Video guard */}
        {isStaticWithoutMotion && isDynamicFormat && (
          <div className="static-motion-guard">
            <span>当前为静态图且链路无动态效果，导出将是静止帧。</span>
            <button type="button" className="mini-btn accent-outline" onClick={onEnableDynamicEffect}>
              一键开启 CRT 动态光带
            </button>
          </div>
        )}

        <div className="export-field">
          <label>文件名</label>
          <input
            type="text"
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            placeholder="retro-export"
          />
        </div>

        {format === 'jpeg' && (
          <div className="export-field">
            <div className="slider-head">
              <label>JPEG 编码质量</label>
              <span className="mono-val">{Math.round(quality * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1.0}
              step={0.05}
              value={quality}
              onChange={(e) => setQuality(Number.parseFloat(e.target.value))}
            />
          </div>
        )}

        {isDynamicFormat && (
          <>
            {(mediaInfo?.durationSec ?? 0) > 1 && (
              <div className="export-field">
                <div className="slider-head">
                  <label>片段起始时间</label>
                  <span className="mono-val">
                    {clipStartSec.toFixed(1)}s → {Math.min(mediaInfo?.durationSec ?? 20, clipStartSec + clipDurationSec).toFixed(1)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.5, Number(((mediaInfo?.durationSec ?? 6) - 0.5).toFixed(1)))}
                  step={0.5}
                  value={clipStartSec}
                  onChange={(e) => {
                    const nextStart = Number.parseFloat(e.target.value);
                    setClipStartSec(nextStart);
                    const totalDur = mediaInfo?.durationSec ?? 15;
                    if (nextStart + clipDurationSec > totalDur) {
                      setClipDurationSec(Math.max(0.5, Number((totalDur - nextStart).toFixed(1))));
                    }
                  }}
                />
              </div>
            )}

            <div className="export-field">
              <div className="slider-head">
                <label>导出片段时长</label>
                <span className="mono-val">{clipDurationSec.toFixed(1)} 秒</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={format === 'gif' ? 12 : 20}
                step={0.5}
                value={clipDurationSec}
                onChange={(e) => setClipDurationSec(Number.parseFloat(e.target.value))}
              />
            </div>

            {format === 'gif' ? (
              <>
                <div className="export-field">
                  <div className="slider-head">
                    <label>GIF 帧率</label>
                    <span className="mono-val">{gifFps} fps</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={20}
                    step={2}
                    value={gifFps}
                    onChange={(e) => setGifFps(Number.parseInt(e.target.value, 10))}
                  />
                </div>
                <label className="param-row bool-row">
                  <span className="param-label">GIF 256 色 Floyd-Steinberg 误差扩散</span>
                  <label className="switch-wrap">
                    <input
                      type="checkbox"
                      checked={gifDither}
                      onChange={(e) => setGifDither(e.target.checked)}
                    />
                    <span className="switch-track" />
                  </label>
                </label>
              </>
            ) : (
              <>
                <div className="export-field">
                  <label>容器固定帧率（内容保留硬抽帧）</label>
                  <div className="seg-group">
                    {([24, 30] as const).map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        className={`seg-btn ${videoContainerFps === fps ? 'active' : ''}`}
                        onClick={() => setVideoContainerFps(fps)}
                      >
                        {fps} fps
                      </button>
                    ))}
                  </div>
                </div>
                {sourceVideoEl && (
                  <div className="export-field export-dest-box">
                    <label className="param-row bool-row export-dest-toggle">
                      <span className="param-label">保留原视频音轨</span>
                      <label className="switch-wrap">
                        <input
                          type="checkbox"
                          checked={keepVideoAudio}
                          onChange={(e) => setKeepVideoAudio(e.target.checked)}
                        />
                        <span className="switch-track" />
                      </label>
                    </label>
                    {keepVideoAudio && (
                      <div className="seg-group">
                        {(
                          [
                            { id: 'original', label: '原声直出' },
                            { id: 'tape_lofi', label: '磁带低通' },
                            { id: 'phone_8khz', label: '06翻盖机' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            className={`seg-btn ${retroAudioMode === m.id ? 'active' : ''}`}
                            onClick={() => setRetroAudioMode(m.id)}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* Export Resize: Downscale (0.25x..0.75x) + Original (1x) + Integer Upscale (2x..4x) */}
        <div className="export-field">
          <div className="slider-head">
            <label>导出尺寸缩放（支持缩小与整数放大）</label>
            <span className="mono-val">
              {parsedCustomLongEdge
                ? `最长边 ${parsedCustomLongEdge}px`
                : `${Math.round(effectiveScale * 100)}%`}
            </span>
          </div>
          <div className="seg-group export-scale-grid">
            {SCALE_PRESETS.map((s) => (
              <button
                key={s}
                type="button"
                className={`seg-btn ${!parsedCustomLongEdge && scale === s ? 'active' : ''}`}
                onClick={() => {
                  setCustomLongEdgeText('');
                  setScale(s);
                }}
              >
                {formatScaleLabel(s)}
              </button>
            ))}
          </div>

          <div className="export-long-edge-row">
            <span className="export-sub-label">或指定最长边</span>
            <div className="export-quick-edges">
              {LONG_EDGE_QUICK.map((px) => (
                <button
                  key={px}
                  type="button"
                  className={`mini-btn ${parsedCustomLongEdge === px ? 'accent-outline' : ''}`}
                  onClick={() => setCustomLongEdgeText(String(px))}
                >
                  {px}
                </button>
              ))}
            </div>
            <input
              type="number"
              className="export-edge-input"
              min={32}
              max={4096}
              step={16}
              placeholder="px"
              aria-label="自定义导出最长边像素"
              value={customLongEdgeText}
              onChange={(e) => setCustomLongEdgeText(e.target.value)}
            />
          </div>
        </div>

        {isDownscaling && (
          <div className="export-field">
            <label>缩小采样方式</label>
            <div className="seg-group">
              {(
                [
                  { id: 'auto', label: '自动' },
                  { id: 'nearest', label: '最近邻（硬像素）' },
                  { id: 'linear', label: '双线性（平滑）' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`seg-btn ${resizeSampling === opt.id ? 'active' : ''}`}
                  onClick={() => setResizeSampling(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="param-row bool-row">
          <span className="param-label">
            CPU Worker 精确通道
            {cpuTasks.length > 0 ? `（命中 ${cpuTasks.length} 项）` : '（未触发）'}
          </span>
          <label className="switch-wrap">
            <input
              type="checkbox"
              checked={useCpuPrecisionPass}
              onChange={(e) => setUseCpuPrecisionPass(e.target.checked)}
            />
            <span className="switch-track" />
          </label>
        </label>

        {/* Save Destination: Android native Gallery default vs Desktop customizable default folder */}
        {isNativeAndroid ? (
          <div className="export-field export-dest-box">
            <div className="export-dest-row">
              <span className="export-dest-label">默认保存位置</span>
              <span className="export-dest-pill mono-val">
                系统相册 / {format === 'video' ? 'Movies' : 'Pictures'}/RetroMediaSim
              </span>
            </div>
            <label className="param-row bool-row export-dest-toggle">
              <span className="param-label">存入相册后同时弹出系统分享</span>
              <label className="switch-wrap">
                <input
                  type="checkbox"
                  checked={alsoShareAfterSave}
                  onChange={(e) => handleToggleAlsoShare(e.target.checked)}
                />
                <span className="switch-track" />
              </label>
            </label>
          </div>
        ) : (
          <div className="export-field export-dest-box">
            <div className="export-dest-row">
              <span className="export-dest-label">默认保存位置</span>
              <span className="export-dest-pill mono-val" title={desktopDir?.name || '浏览器默认下载目录'}>
                {desktopDir ? `📁 ${desktopDir.name}` : '浏览器默认下载目录'}
              </span>
            </div>
            {dirPickerSupported ? (
              <div className="export-dest-actions">
                <button type="button" className="mini-btn accent-outline" onClick={() => void handlePickDesktopDir()}>
                  {desktopDir ? '更换默认文件夹' : '设置默认文件夹'}
                </button>
                {desktopDir && (
                  <button type="button" className="mini-btn" onClick={() => void handleClearDesktopDir()}>
                    恢复默认
                  </button>
                )}
              </div>
            ) : (
              <span className="export-dest-hint">
                当前浏览器暂不支持自定义默认目录（Chrome / Edge 桌面端支持），将保存至默认下载目录。
              </span>
            )}
          </div>
        )}

        {/* Multi-Photo Batch Queue Controls (PNG/JPG) */}
        {(format === 'png' || format === 'jpeg') && onAddBatchFiles && (
          <div className="export-field export-dest-box">
            <input
              ref={batchInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []).filter((f) =>
                  f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(f.name)
                );
                if (picked.length > 0) onAddBatchFiles(picked);
                e.target.value = '';
              }}
            />
            <div className="export-dest-row">
              <span className="export-dest-label">多图批量套滤镜</span>
              <span className="export-dest-pill mono-val">
                {batchFiles.length >= 2 ? `已选 ${batchFiles.length} 张` : '单张模式'}
              </span>
            </div>
            <div className="export-dest-actions">
              <button
                type="button"
                className="mini-btn accent-outline"
                onClick={() => batchInputRef.current?.click()}
              >
                {batchFiles.length >= 2 ? '+ 追加照片' : '+ 多选批量导出'}
              </button>
              {batchFiles.length >= 2 && onClearBatch && (
                <button type="button" className="mini-btn" onClick={onClearBatch}>
                  清空队列
                </button>
              )}
            </div>
          </div>
        )}

        {/* Live Resolution + File-Size Preview Card */}
        <div className="export-summary export-summary-card">
          <div className="export-summary-row">
            <span>实际导出分辨率</span>
            <strong className="mono-val">
              {outW > 0 ? `${outW} × ${outH} px` : '等待渲染'}
            </strong>
          </div>
          <div className="export-summary-row">
            <span>{format === 'png' || format === 'jpeg' ? '预计导出大小' : '预估导出体积'}</span>
            <strong className={`mono-val ${sizePreview.loading ? 'is-dimmed' : ''}`}>
              {sizePreview.loading ? '测算中…' : sizePreview.label}
            </strong>
          </div>
          {sizePreview.detail && (
            <div className="export-summary-note">{sizePreview.detail}</div>
          )}
        </div>

        {progress && (
          <div className="export-progress">
            <div className="progress-bar-track">
              <div
                className="progress-bar-fill"
                style={{ width: `${Math.round(progress.ratio * 100)}%` }}
              />
            </div>
            <span className="mono-val">{progress.label}</span>
          </div>
        )}

        {resultMsg && <div className="inline-toast">{resultMsg}</div>}
      </div>

      <div className="export-footer sticky-footer">
        {!inline && onClose && (
          <button type="button" className="mini-btn" onClick={onClose} disabled={busy}>
            关闭
          </button>
        )}
        <button
          type="button"
          className="primary-btn export-submit-btn"
          disabled={busy || !stats}
          onClick={handleExport}
        >
          {busy
            ? '正在编码…'
            : (format === 'png' || format === 'jpeg') && batchFiles.length >= 2
              ? `批量导出 ${batchFiles.length} 张 ${format.toUpperCase()}`
              : `导出 ${format.toUpperCase()}${
                  !sizePreview.loading && sizePreview.label && !sizePreview.label.includes('等待')
                    ? ` · ${sizePreview.label}`
                    : ''
                }`}
        </button>
      </div>
    </div>
  );

  if (inline) return content;

  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose?.()}>
      <div onClick={(e) => e.stopPropagation()}>{content}</div>
    </div>
  );
};
