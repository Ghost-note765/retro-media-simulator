import React, { useEffect, useState } from 'react';
import { extractCpuExportTasks } from '../engine/CpuPassClient';
import {
  exportAnimatedGif,
  exportRenderedVideo,
  exportStaticImage,
  type FrameSampler,
} from '../engine/MediaExporter';
import { SHADER_DEF_MAP } from '../engine/ShaderRegistry';
import type { ExportFormat, ExportOptions, MediaInfo, RenderStats } from '../types/media';
import type { FilterNodeConfig } from '../types/pipeline';

interface ExportPanelProps {
  open: boolean;
  inline?: boolean;
  defaultFilename: string;
  mediaInfo: MediaInfo | null;
  nodes: FilterNodeConfig[];
  stats: RenderStats | null;
  onRequestImageData: (scale: 1 | 2 | 3 | 4) => {
    imageData: ImageData;
    width: number;
    height: number;
  } | null;
  onResetTemporal: () => void;
  onSampleFrameAt: FrameSampler;
  onEnableDynamicEffect: () => void;
  onClose?: () => void;
}

const FORMAT_CARDS: { id: ExportFormat; title: string; sub: string }[] = [
  { id: 'png', title: 'PNG', sub: '无损像素保真' },
  { id: 'jpeg', title: 'JPG', sub: '轻量化分享' },
  { id: 'gif', title: 'GIF', sub: '256色动图' },
  { id: 'video', title: '视频', sub: 'MP4 / WebM' },
];

export const ExportPanel: React.FC<ExportPanelProps> = ({
  open,
  inline = false,
  defaultFilename,
  mediaInfo,
  nodes,
  stats,
  onRequestImageData,
  onResetTemporal,
  onSampleFrameAt,
  onEnableDynamicEffect,
  onClose,
}) => {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [quality, setQuality] = useState(0.92);
  const [scale, setScale] = useState<1 | 2 | 3 | 4>(1);
  const [filename, setFilename] = useState(defaultFilename);
  const [useCpuPrecisionPass, setUseCpuPrecisionPass] = useState(true);
  const [gifFps, setGifFps] = useState(12);
  const [gifDither, setGifDither] = useState(true);
  const [videoContainerFps, setVideoContainerFps] = useState<24 | 30>(30);
  const [clipDurationSec, setClipDurationSec] = useState(2.5);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ ratio: number; label: string } | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open || inline) {
      setFilename(defaultFilename);
      if (mediaInfo?.durationSec) {
        setClipDurationSec(Math.min(10, Math.max(1, Number(mediaInfo.durationSec.toFixed(1)))));
      }
    }
  }, [open, inline, defaultFilename, mediaInfo?.durationSec]);

  if (!open && !inline) return null;

  const outW = (stats?.outputWidth ?? 0) * scale;
  const outH = (stats?.outputHeight ?? 0) * scale;
  const cpuTasks = extractCpuExportTasks(nodes);

  // P1 #6: Detect static image with zero animated nodes in current chain
  const hasAnimatedShader = nodes.some(
    (n) => n.enabled && Boolean(SHADER_DEF_MAP.get(n.shaderId)?.isAnimated?.(n.params))
  );
  const isStaticWithoutMotion = mediaInfo?.kind === 'image' && !hasAnimatedShader;
  const isDynamicFormat = format === 'gif' || format === 'video';

  const handleExport = async () => {
    setBusy(true);
    setResultMsg(null);
    setProgress(null);

    const opts: ExportOptions = {
      format,
      quality,
      scale,
      filename: filename.trim() || defaultFilename,
      useCpuPrecisionPass,
      gifFps,
      gifDither,
      videoContainerFps,
      clipDurationSec,
    };

    try {
      if (format === 'png' || format === 'jpeg') {
        const rendered = onRequestImageData(scale);
        if (!rendered) throw new Error('画布尚未就绪，无法导出。');
        const res = await exportStaticImage(rendered.imageData, nodes, opts);
        const kb = (res.bytes / 1024).toFixed(1);
        const cpuNote = res.cpuPasses > 0 ? `（含 ${res.cpuPasses} 项 CPU 精确通道）` : '';
        setResultMsg(`已导出 ${res.filename}（${res.width}×${res.height}，${kb} KB）${cpuNote}`);
      } else if (format === 'gif') {
        onResetTemporal();
        const res = await exportAnimatedGif(onSampleFrameAt, nodes, opts, (ratio, label) =>
          setProgress({ ratio, label })
        );
        const kb = (res.bytes / 1024).toFixed(1);
        setResultMsg(
          `已导出动图 ${res.filename}（${res.width}×${res.height}，${res.frameCount} 帧，${kb} KB）`
        );
      } else {
        onResetTemporal();
        const res = await exportRenderedVideo(onSampleFrameAt, nodes, opts, (ratio, label) =>
          setProgress({ ratio, label })
        );
        const kb = (res.bytes / 1024).toFixed(1);
        setResultMsg(
          `已导出视频 ${res.filename}（${res.width}×${res.height}，${res.frameCount} 帧 @ ${videoContainerFps}fps，${kb} KB）`
        );
      }
    } catch (err) {
      setResultMsg(`导出失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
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
        {/* 4 Format Cards (Section 1.2) */}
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

        {/* P1 #6 Static-image GIF/Video guard */}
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
            <div className="export-field">
              <div className="slider-head">
                <label>导出片段时长</label>
                <span className="mono-val">{clipDurationSec.toFixed(1)} 秒</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={10}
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
            )}
          </>
        )}

        <div className="export-field">
          <label>整数倍像素放大（最近邻无插值）</label>
          <div className="seg-group">
            {([1, 2, 3, 4] as const).map((s) => (
              <button
                key={s}
                type="button"
                className={`seg-btn ${scale === s ? 'active' : ''}`}
                onClick={() => setScale(s)}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>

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

        <div className="export-summary">
          <span>实际导出分辨率</span>
          <strong className="mono-val">{outW > 0 ? `${outW} × ${outH} px` : '等待渲染'}</strong>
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
          {busy ? '正在编码…' : `导出 ${format.toUpperCase()}`}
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
