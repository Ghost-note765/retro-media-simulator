import type { ExifCaptureDate } from '../engine/ExifReader';

export type MediaKind = 'image' | 'gif' | 'video' | 'demo_video' | 'camera';

export interface MediaInfo {
  name: string;
  kind: MediaKind;
  width: number;
  height: number;
  fileBytes?: number;
  durationSec?: number;
  frameCount?: number;
  exifDate?: ExifCaptureDate | null;
  isBuiltInSample: boolean;
}

export type ZoomMode = 'fit' | 1 | 2 | 3 | 4;

export type CompareMode = 'off' | 'hold' | 'split';

export type CompareTarget = 'original' | 'snapshot';

export type LayoutPreference = 'auto' | 'mobile' | 'tablet' | 'desktop';

export type ResolvedLayout = 'mobile-portrait' | 'mobile-landscape' | 'tablet' | 'desktop';

export type ExportFormat = 'png' | 'jpeg' | 'gif' | 'video';

export type ExportResizeSampling = 'auto' | 'nearest' | 'linear';

export interface ExportResizeOptions {
  maxLongEdge?: number;
  resizeSampling?: ExportResizeSampling;
}

export type RetroAudioMode = 'original' | 'tape_lofi' | 'phone_8khz';

export interface ExportOptions {
  format: ExportFormat;
  quality: number; // 0.1 - 1.0 for jpeg
  scale: number; // 0.25..4.0 export scale (downscale or integer upscale)
  maxLongEdge?: number; // optional custom long-edge target in px (aspect-locked)
  resizeSampling: ExportResizeSampling;
  filename: string;
  useCpuPrecisionPass: boolean; // run true Floyd-Steinberg / Atkinson / true multi-pass JPEG in CpuPassWorker
  gifFps: number; // e.g. 8, 10, 12, 15
  gifDither: boolean;
  videoContainerFps: 24 | 30;
  clipStartSec?: number; // start offset in seconds for gif/video trim
  clipDurationSec: number; // used for gif / video / demo_video export
  keepVideoAudio?: boolean; // retain original audio track when exporting a video
  retroAudioMode?: RetroAudioMode; // deterministic Web Audio lo-fi filter (zero AI)
  /** Android native APK: save directly into MediaStore gallery (Pictures/RetroMediaSim or Movies/RetroMediaSim) by default */
  saveToGallery?: boolean;
  /** Android native APK: optionally open OS share sheet after saving to gallery */
  alsoShareAfterSave?: boolean;
  /** Desktop Chromium File System Access API persisted default export folder handle */
  desktopDirectoryHandle?: unknown;
}

export interface RenderStats {
  fps: number;
  passCount: number;
  inputWidth: number;
  inputHeight: number;
  outputWidth: number;
  outputHeight: number;
  canvasBackingWidth: number;
  canvasBackingHeight: number;
  dpr: number;
  pixelScale: number;
}
