import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { ExportOptions, ExportResizeOptions } from '../types/media';
import type { FilterNodeConfig } from '../types/pipeline';
import { extractCpuExportTasks, runCpuPassTasks } from './CpuPassClient';
import { encodeAnimatedGif, type GifEncodeFrame } from './GifEncoder';
import { getRegisteredCpuPasses } from './ShaderRegistry';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = () => reject(new Error('文件编码失败'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Unified cross-platform blob saver (P0 #3):
 * 1. Capacitor native shell -> Filesystem.writeFile(Directory.Cache) + native Share sheet (Android/iOS)
 * 2. Optional Web Share Level 2 on touch mobile browsers (when preferShare is true)
 * 3. Standard browser a.download
 */
export async function saveBlob(
  blob: Blob,
  filename: string,
  preferShare = false
): Promise<'capacitor' | 'share' | 'download'> {
  if (Capacitor.isNativePlatform()) {
    try {
      const base64 = await blobToBase64(blob);
      const written = await Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: Directory.Cache,
      });
      await Share.share({
        title: filename,
        url: written.uri,
        dialogTitle: '保存或分享导出影像',
      });
      return 'capacitor';
    } catch {
      // fall back to Web Share or download
    }
  }

  if (preferShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return 'share';
      }
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return 'share';
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'download';
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  void saveBlob(blob, filename, false);
}

export async function imageDataToBlob(
  imageData: ImageData,
  format: 'png' | 'jpeg',
  quality: number
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D 导出画布。');
  ctx.putImageData(imageData, 0, 0);

  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('导出编码失败。'));
          return;
        }
        resolve(blob);
      },
      mime,
      format === 'jpeg' ? Math.max(0.1, Math.min(1, quality)) : undefined
    );
  });
}

export async function exportStaticImage(
  rawImageData: ImageData,
  nodes: FilterNodeConfig[],
  options: ExportOptions
): Promise<{ blob: Blob; filename: string; bytes: number; width: number; height: number; cpuPasses: number }> {
  let finalData = rawImageData;
  let cpuPasses = 0;

  if (options.useCpuPrecisionPass) {
    const tasks = extractCpuExportTasks(nodes);
    if (tasks.length > 0) {
      finalData = await runCpuPassTasks(rawImageData, tasks);
      cpuPasses = tasks.length;
    }
    // Execute any runtime-registered deterministic CPU post-pass plugins matching enabled nodes
    const registeredPasses = getRegisteredCpuPasses();
    if (registeredPasses.length > 0) {
      const passMap = new Map(registeredPasses.map((p) => [p.id, p]));
      for (const node of nodes) {
        if (!node.enabled) continue;
        const pluginPass = passMap.get(node.shaderId);
        if (pluginPass) {
          finalData = await pluginPass.process(finalData, node.params);
          cpuPasses += 1;
        }
      }
    }
  }

  const fmt = options.format === 'jpeg' ? 'jpeg' : 'png';
  const blob = await imageDataToBlob(finalData, fmt, options.quality);
  const ext = fmt === 'jpeg' ? 'jpg' : 'png';
  const safeBase = (options.filename || 'retro-export').replace(/\.(png|jpe?g|gif|mp4|webm)$/i, '');
  const filename = `${safeBase}.${ext}`;

  await saveBlob(blob, filename, false);
  return {
    blob,
    filename,
    bytes: blob.size,
    width: finalData.width,
    height: finalData.height,
    cpuPasses,
  };
}

export type FrameSampler = (
  timeSec: number,
  scale: number,
  resizeOpts?: ExportResizeOptions
) => Promise<{
  imageData: ImageData;
  width: number;
  height: number;
} | null>;

export function computeTargetVideoBitrate(width: number, height: number, fps: number): number {
  const pxPerSec = Math.max(1, width * height * fps);
  // Scale bitrate smoothly with pixel area so downscaled retro exports stay compact
  return Math.round(Math.max(350_000, Math.min(4_500_000, pxPerSec * 0.22)));
}

/**
 * Export an Animated GIF using deterministic frame stepping + pure local GIF89a LZW encoder.
 */
export async function exportAnimatedGif(
  sampleFrameAt: FrameSampler,
  nodes: FilterNodeConfig[],
  options: ExportOptions,
  onProgress?: (ratio: number, label: string) => void
): Promise<{ blob: Blob; filename: string; bytes: number; width: number; height: number; frameCount: number }> {
  const fps = Math.max(4, Math.min(20, Math.round(options.gifFps || 12)));
  const duration = Math.max(0.5, Math.min(12, options.clipDurationSec || 2.5));
  const totalFrames = Math.max(2, Math.round(duration * fps));
  const delayCs = Math.max(2, Math.round(100 / fps));
  const cpuTasks = options.useCpuPrecisionPass ? extractCpuExportTasks(nodes) : [];

  const frames: GifEncodeFrame[] = [];
  let width = 0;
  let height = 0;

  const resizeOpts: ExportResizeOptions = {
    maxLongEdge: options.maxLongEdge,
    resizeSampling: options.resizeSampling,
  };

  for (let i = 0; i < totalFrames; i++) {
    const t = i / fps;
    onProgress?.(i / totalFrames, `渲染帧 ${i + 1}/${totalFrames}`);
    const sampled = await sampleFrameAt(t, options.scale, resizeOpts);
    if (!sampled) throw new Error('无法采样当前渲染帧。');
    let data = sampled.imageData;
    if (cpuTasks.length > 0) {
      data = await runCpuPassTasks(data, cpuTasks);
    }
    width = data.width;
    height = data.height;
    frames.push({ imageData: data, delayCs });
    // Yield briefly so UI progress updates smoothly
    await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.(0.95, 'LZW 编码 GIF89a…');
  const blob = encodeAnimatedGif(frames, width, height, options.gifDither);
  const safeBase = (options.filename || 'retro-export').replace(/\.(png|jpe?g|gif|mp4|webm)$/i, '');
  const filename = `${safeBase}.gif`;
  await saveBlob(blob, filename, false);
  onProgress?.(1, '完成');

  return {
    blob,
    filename,
    bytes: blob.size,
    width,
    height,
    frameCount: frames.length,
  };
}

function pickVideoMimeType(): { mime: string; ext: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('当前浏览器不支持 MediaRecorder 视频录制导出。');
  }
  const candidates: { mime: string; ext: 'mp4' | 'webm' }[] = [
    { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mime)) return c;
  }
  return { mime: 'video/webm', ext: 'webm' };
}

/**
 * Export fixed-container-FPS Video (MP4 when browser supports it, else WebM)
 * keeping container smooth (24/30fps) while preserving hard step-frame holds inside content (Red Line #7).
 */
export async function exportRenderedVideo(
  sampleFrameAt: FrameSampler,
  nodes: FilterNodeConfig[],
  options: ExportOptions,
  onProgress?: (ratio: number, label: string) => void
): Promise<{ blob: Blob; filename: string; bytes: number; width: number; height: number; frameCount: number }> {
  const { mime, ext } = pickVideoMimeType();
  const containerFps = options.videoContainerFps === 24 ? 24 : 30;
  const duration = Math.max(0.5, Math.min(15, options.clipDurationSec || 3.0));
  const totalFrames = Math.max(4, Math.round(duration * containerFps));
  const frameIntervalMs = 1000 / containerFps;
  const cpuTasks = options.useCpuPrecisionPass ? extractCpuExportTasks(nodes) : [];

  const resizeOpts: ExportResizeOptions = {
    maxLongEdge: options.maxLongEdge,
    resizeSampling: options.resizeSampling,
  };

  const first = await sampleFrameAt(0, options.scale, resizeOpts);
  if (!first) throw new Error('画布尚未就绪，无法导出视频。');

  // Ensure even dimensions for H.264 / VP9 encoders
  const encW = first.width % 2 === 0 ? first.width : first.width + 1;
  const encH = first.height % 2 === 0 ? first.height : first.height + 1;

  const offCanvas = document.createElement('canvas');
  offCanvas.width = encW;
  offCanvas.height = encH;
  const ctx = offCanvas.getContext('2d');
  if (!ctx) throw new Error('无法创建视频导出画布。');
  ctx.imageSmoothingEnabled = false;

  const stream = offCanvas.captureStream(containerFps);
  const bitrate = computeTargetVideoBitrate(encW, encH, containerFps);
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: bitrate,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
    recorder.onerror = () => reject(new Error('视频编码器错误。'));
  });

  recorder.start();

  for (let i = 0; i < totalFrames; i++) {
    const t = i / containerFps;
    onProgress?.(i / totalFrames, `编码视频帧 ${i + 1}/${totalFrames} (${containerFps}fps)`);
    const sampled = i === 0 ? first : await sampleFrameAt(t, options.scale, resizeOpts);
    if (!sampled) break;
    let data = sampled.imageData;
    if (cpuTasks.length > 0) {
      data = await runCpuPassTasks(data, cpuTasks);
    }
    ctx.putImageData(data, 0, 0);
    await new Promise((r) => setTimeout(r, frameIntervalMs));
  }

  recorder.stop();
  const blob = await stopPromise;
  stream.getTracks().forEach((tr) => tr.stop());

  const safeBase = (options.filename || 'retro-export').replace(/\.(png|jpe?g|gif|mp4|webm)$/i, '');
  const filename = `${safeBase}.${ext}`;
  await saveBlob(blob, filename, false);
  onProgress?.(1, '完成');

  return {
    blob,
    filename,
    bytes: blob.size,
    width: encW,
    height: encH,
    frameCount: totalFrames,
  };
}
