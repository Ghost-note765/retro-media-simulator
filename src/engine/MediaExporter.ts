import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { ExportOptions, ExportResizeOptions } from '../types/media';
import type { FilterNodeConfig } from '../types/pipeline';
import { extractCpuExportTasks, runCpuPassTasks } from './CpuPassClient';
import {
  writeBlobToSavedDirectory,
  type FsDirectoryHandle,
} from './DesktopSaveFolder';
import { encodeAnimatedGif, type GifEncodeFrame } from './GifEncoder';
import { getRegisteredCpuPasses } from './ShaderRegistry';

interface MediaGalleryPlugin {
  saveToGallery(options: {
    fileUri: string;
    filename: string;
    mimeType: string;
    album?: string;
  }): Promise<{ uri: string; album: string; filename: string }>;
}

const MediaGallery = registerPlugin<MediaGalleryPlugin>('MediaGallery');

export interface SaveBlobResult {
  method: 'gallery' | 'capacitor_share' | 'desktop_dir' | 'share' | 'download';
  locationLabel: string;
  savedFilename: string;
  fallbackNote?: string;
}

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

export interface SaveBlobOptions {
  preferShare?: boolean;
  saveToGallery?: boolean;
  alsoShareAfterSave?: boolean;
  desktopDirectoryHandle?: unknown;
}

function guessMimeFromFilename(filename: string, fallbackType: string): string {
  if (fallbackType) return fallbackType;
  const lower = filename.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  return 'image/png';
}

/**
 * Unified cross-platform blob saver:
 * 1. Capacitor native Android APK -> Writes temp cache file, then commits directly into Android MediaStore
 *    Gallery (Pictures/RetroMediaSim or Movies/RetroMediaSim) by default, with optional Share sheet & safe fallback.
 * 2. Desktop browser with user-configured default folder -> File System Access API direct write (with unique filename).
 * 3. Standard browser a.download (default Downloads folder).
 */
export async function saveBlob(
  blob: Blob,
  filename: string,
  options: SaveBlobOptions = {}
): Promise<SaveBlobResult> {
  const mimeType = guessMimeFromFilename(filename, blob.type);

  if (Capacitor.isNativePlatform()) {
    const cacheName = `retro_exp_${Date.now()}_${filename.replace(/[\\/:*?"<>|]/g, '_')}`;
    let writtenUri = '';
    try {
      const base64 = await blobToBase64(blob);
      const written = await Filesystem.writeFile({
        path: cacheName,
        data: base64,
        directory: Directory.Cache,
      });
      writtenUri = written.uri;

      const wantGallery = options.saveToGallery !== false;
      if (wantGallery) {
        try {
          const saved = await MediaGallery.saveToGallery({
            fileUri: writtenUri,
            filename,
            mimeType,
            album: 'RetroMediaSim',
          });
          if (options.alsoShareAfterSave) {
            await Share.share({
              title: saved.filename,
              url: writtenUri,
              dialogTitle: '分享导出影像',
            });
          } else {
            void Filesystem.deleteFile({ path: cacheName, directory: Directory.Cache }).catch(() => {});
          }
          return {
            method: 'gallery',
            locationLabel: `系统相册 (${saved.album})`,
            savedFilename: saved.filename,
          };
        } catch {
          // Graceful fallback to Android native Share sheet if MediaStore insert fails
          await Share.share({
            title: filename,
            url: writtenUri,
            dialogTitle: '保存或分享导出影像',
          });
          return {
            method: 'capacitor_share',
            locationLabel: '系统分享',
            savedFilename: filename,
            fallbackNote: '相册直存受限，已改用系统分享',
          };
        }
      }

      await Share.share({
        title: filename,
        url: writtenUri,
        dialogTitle: '保存或分享导出影像',
      });
      return {
        method: 'capacitor_share',
        locationLabel: '系统分享',
        savedFilename: filename,
      };
    } catch {
      // fall through to browser download
    }
  }

  let fallbackNote: string | undefined;
  const dirHandle = options.desktopDirectoryHandle as FsDirectoryHandle | undefined;
  if (dirHandle && dirHandle.kind === 'directory') {
    try {
      const res = await writeBlobToSavedDirectory(dirHandle, filename, blob);
      return {
        method: 'desktop_dir',
        locationLabel: `文件夹「${res.directoryName}」`,
        savedFilename: res.savedFilename,
      };
    } catch (err) {
      fallbackNote = `自定义目录写入未授权（${err instanceof Error ? err.message : '权限失效'}），已退回默认下载目录`;
    }
  }

  if (options.preferShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: mimeType });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return { method: 'share', locationLabel: '系统分享', savedFilename: filename };
      }
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        return { method: 'share', locationLabel: '系统分享', savedFilename: filename };
      }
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
  return {
    method: 'download',
    locationLabel: '浏览器默认下载目录',
    savedFilename: filename,
    fallbackNote,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  void saveBlob(blob, filename);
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
): Promise<{
  blob: Blob;
  filename: string;
  bytes: number;
  width: number;
  height: number;
  cpuPasses: number;
  locationLabel: string;
  fallbackNote?: string;
}> {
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

  const saved = await saveBlob(blob, filename, {
    saveToGallery: options.saveToGallery,
    alsoShareAfterSave: options.alsoShareAfterSave,
    desktopDirectoryHandle: options.desktopDirectoryHandle,
  });
  return {
    blob,
    filename: saved.savedFilename,
    bytes: blob.size,
    width: finalData.width,
    height: finalData.height,
    cpuPasses,
    locationLabel: saved.locationLabel,
    fallbackNote: saved.fallbackNote,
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
): Promise<{
  blob: Blob;
  filename: string;
  bytes: number;
  width: number;
  height: number;
  frameCount: number;
  locationLabel: string;
  fallbackNote?: string;
}> {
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
  const saved = await saveBlob(blob, filename, {
    saveToGallery: options.saveToGallery,
    alsoShareAfterSave: options.alsoShareAfterSave,
    desktopDirectoryHandle: options.desktopDirectoryHandle,
  });
  onProgress?.(1, '完成');

  return {
    blob,
    filename: saved.savedFilename,
    bytes: blob.size,
    width,
    height,
    frameCount: frames.length,
    locationLabel: saved.locationLabel,
    fallbackNote: saved.fallbackNote,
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
): Promise<{
  blob: Blob;
  filename: string;
  bytes: number;
  width: number;
  height: number;
  frameCount: number;
  locationLabel: string;
  fallbackNote?: string;
}> {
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
  const saved = await saveBlob(blob, filename, {
    saveToGallery: options.saveToGallery,
    alsoShareAfterSave: options.alsoShareAfterSave,
    desktopDirectoryHandle: options.desktopDirectoryHandle,
  });
  onProgress?.(1, '完成');

  return {
    blob,
    filename: saved.savedFilename,
    bytes: blob.size,
    width: encW,
    height: encH,
    frameCount: totalFrames,
    locationLabel: saved.locationLabel,
    fallbackNote: saved.fallbackNote,
  };
}
