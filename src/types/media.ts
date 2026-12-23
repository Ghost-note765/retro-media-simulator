export type MediaKind = 'image' | 'gif' | 'video' | 'demo_video';

export interface MediaInfo {
  name: string;
  kind: MediaKind;
  width: number;
  height: number;
  durationSec?: number;
  frameCount?: number;
  isBuiltInSample: boolean;
}

export type ZoomMode = 'fit' | 1 | 2 | 3 | 4;

export type CompareMode = 'off' | 'hold' | 'split';

export type CompareTarget = 'original' | 'snapshot';

export type LayoutPreference = 'auto' | 'mobile' | 'tablet' | 'desktop';

export type ResolvedLayout = 'mobile-portrait' | 'mobile-landscape' | 'tablet' | 'desktop';

export type ExportFormat = 'png' | 'jpeg' | 'gif' | 'video';

export interface ExportOptions {
  format: ExportFormat;
  quality: number; // 0.1 - 1.0 for jpeg
  scale: 1 | 2 | 3 | 4; // integer nearest upscale on export
  filename: string;
  useCpuPrecisionPass: boolean; // run true Floyd-Steinberg & true multi-pass JPEG in CpuPassWorker
  gifFps: number; // e.g. 8, 10, 12, 15
  gifDither: boolean;
  videoContainerFps: 24 | 30;
  clipDurationSec: number; // used for gif / video / demo_video export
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
