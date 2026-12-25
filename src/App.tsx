import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomSheet, type SheetTab } from './components/BottomSheet';
import { ChainList } from './components/ChainList';
import { CreditsModal } from './components/CreditsModal';
import { CropModal } from './components/CropModal';
import { ExportPanel } from './components/ExportPanel';
import { MoreMenu } from './components/MoreMenu';
import { NodeInspector } from './components/NodeInspector';
import { PluginManagerModal } from './components/PluginManagerModal';
import { PresetGrid } from './components/PresetGrid';
import {
  type ActiveMediaSource,
  ViewportCanvas,
  type ViewportHandle,
} from './components/ViewportCanvas';
import { loadDefaultExportDirectory } from './engine/DesktopSaveFolder';
import { readJpegExifDate } from './engine/ExifReader';
import { decodeGifArrayBuffer } from './engine/GifDecoder';
import { exportStaticImage, saveBlob } from './engine/MediaExporter';
import { generateSampleCanvas, type SamplePatternId } from './engine/SampleImageGenerator';
import { useAppUpdate } from './hooks/useAppUpdate';
import { useLayoutMode } from './hooks/useLayoutMode';
import { usePresetThumbnails } from './hooks/usePresetThumbnails';
import { useThemeMode } from './hooks/useThemeMode';
import { usePipelineStore } from './state/usePipelineStore';
import type { RenderStats, ZoomMode } from './types/media';
import type { FilterNodeConfig, PresetConfig } from './types/pipeline';

const ZOOM_STORAGE_KEY = 'retro_media_sim_zoom_v1';

function loadSavedZoom(): ZoomMode {
  try {
    const raw = localStorage.getItem(ZOOM_STORAGE_KEY);
    if (raw === 'fit') return 'fit';
    const n = Number(raw);
    if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  } catch {
    // ignore
  }
  return 'fit';
}

export const App: React.FC = () => {
  const store = usePipelineStore();
  const layout = useLayoutMode();
  const themeState = useThemeMode();
  const appUpdate = useAppUpdate();

  const viewportRef = useRef<ViewportHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  const [mediaSource, setMediaSource] = useState<ActiveMediaSource | null>(null);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchIndex, setBatchIndex] = useState(0);
  const [visiblePresetIds, setVisiblePresetIds] = useState<string[]>([]);
  const [noticeBanner, setNoticeBanner] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [renderStats, setRenderStats] = useState<RenderStats | null>(null);

  const [zoomMode, setZoomModeState] = useState<ZoomMode>(() => loadSavedZoom());
  const [exportOpen, setExportOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [pluginModalOpen, setPluginModalOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [spaceCompare, setSpaceCompare] = useState(false);

  // Live Retro Camera Viewfinder state (v1.1.0 — zero external deps, WebRTC getUserMedia -> WebGL2)
  const [cameraRecording, setCameraRecording] = useState(false);
  const [cameraRecSec, setCameraRecSec] = useState(0);
  const [cameraFlashSeq, setCameraFlashSeq] = useState(0);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const preCameraSourceRef = useRef<ActiveMediaSource | null>(null);
  const cameraRecorderRef = useRef<MediaRecorder | null>(null);
  const cameraRecTimerRef = useRef<number>(0);
  const cameraRecStartRef = useRef<number>(0);
  const lastThumbSourceRef = useRef<{
    key: string;
    element: TexImageSource;
    width: number;
    height: number;
  } | null>(null);

  // Mobile / Tablet panel tab + bottom sheet snap + slider-drag translucency
  const [activeTab, setActiveTab] = useState<SheetTab>('presets');
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [sliderDragging, setSliderDragging] = useState(false);

  // Desktop right-column resizable chain height (%) + hover preset preview
  const [chainHeightPct, setChainHeightPct] = useState(34);
  const [hoveredPreset, setHoveredPreset] = useState<PresetConfig | null>(null);
  const rightColRef = useRef<HTMLDivElement | null>(null);
  const splitterDragRef = useRef(false);

  const setZoomMode = useCallback((z: ZoomMode) => {
    setZoomModeState(z);
    try {
      localStorage.setItem(ZOOM_STORAGE_KEY, String(z));
    } catch {
      // ignore
    }
  }, []);

  const cleanupVideoUrl = () => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  };

  const stopCameraTracksOnly = useCallback(() => {
    window.clearInterval(cameraRecTimerRef.current);
    cameraRecTimerRef.current = 0;
    const rec = cameraRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    cameraRecorderRef.current = null;
    setCameraRecording(false);
    setCameraRecSec(0);

    const stream = cameraStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((tr) => tr.stop());
      cameraStreamRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      stopCameraTracksOnly();
      cleanupVideoUrl();
    },
    [stopCameraTracksOnly]
  );

  const loadSample = useCallback((pattern: SamplePatternId) => {
    stopCameraTracksOnly();
    cleanupVideoUrl();
    setNoticeBanner(null);
    const canvas = generateSampleCanvas(pattern, 640, 480);

    if (pattern === 'motion_demo') {
      setMediaSource({
        kind: 'demo_video',
        canvas,
        info: {
          name: '内置动态测试视频.mp4',
          kind: 'demo_video',
          width: canvas.width,
          height: canvas.height,
          durationSec: 6.0,
          isBuiltInSample: true,
        },
      });
    } else {
      setMediaSource({
        kind: 'image',
        element: canvas,
        info: {
          name: pattern === 'pixel_arcade' ? '内置像素街机图.png' : '内置综合测试卡.png',
          kind: 'image',
          width: canvas.width,
          height: canvas.height,
          isBuiltInSample: true,
        },
      });
    }
    setMediaVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    loadSample('retro_calibration');
  }, [loadSample]);

  const handleImportFile = useCallback(async (file: File) => {
    setNoticeBanner(null);
    stopCameraTracksOnly();
    cleanupVideoUrl();

    // 1. Animated GIF (P1 #10 mobile memory cap built into GifDecoder)
    if (file.type === 'image/gif' || /\.gif$/i.test(file.name)) {
      try {
        const buf = await file.arrayBuffer();
        const gif = decodeGifArrayBuffer(buf, 300, 800);
        if (gif.cappedWarning) {
          setNoticeBanner({ kind: 'info', text: `GIF 优化提示：${gif.cappedWarning}` });
        }
        setMediaSource({
          kind: 'gif',
          gif,
          info: {
            name: file.name,
            kind: 'gif',
            width: gif.width,
            height: gif.height,
            fileBytes: file.size,
            durationSec: Math.max(0.2, gif.totalDurationMs / 1000),
            frameCount: gif.frames.length,
            isBuiltInSample: false,
          },
        });
        setMediaVersion((v) => v + 1);
      } catch (err) {
        setNoticeBanner({
          kind: 'error',
          text: `GIF 解码失败: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      return;
    }

    // 2. Video (MP4 / WebM / MOV)
    if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
      const url = URL.createObjectURL(file);
      activeObjectUrlRef.current = url;
      const video = document.createElement('video');
      video.src = url;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';

      video.onloadedmetadata = () => {
        setMediaSource({
          kind: 'video',
          video,
          info: {
            name: file.name,
            kind: 'video',
            width: video.videoWidth || 640,
            height: video.videoHeight || 480,
            fileBytes: file.size,
            durationSec: Number.isFinite(video.duration) ? video.duration : 5.0,
            isBuiltInSample: false,
          },
        });
        setMediaVersion((v) => v + 1);
      };
      video.onerror = () => {
        setNoticeBanner({
          kind: 'error',
          text: '浏览器无法解码该视频封装格式，请尝试 MP4 (H.264) 或 WebM。',
        });
        cleanupVideoUrl();
      };
      return;
    }

    // 3. Static Image (cap mobile GPU source texture cleanly at 2048px preserving exact aspect ratio + extract real EXIF capture date)
    const exifPromise = readJpegExifDate(file);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      const exifDate = await exifPromise;
      const maxEdge = Math.max(img.naturalWidth, img.naturalHeight);
      const isMobileEnv = Capacitor.isNativePlatform() || window.innerWidth < 768;
      const capEdge = isMobileEnv ? 2048 : 4096;

      let sourceEl: HTMLImageElement | HTMLCanvasElement = img;
      let width = img.naturalWidth;
      let height = img.naturalHeight;

      if (maxEdge > capEdge) {
        const ratio = capEdge / maxEdge;
        width = Math.max(16, Math.round(img.naturalWidth * ratio));
        height = Math.max(16, Math.round(img.naturalHeight * ratio));
        const downCanvas = document.createElement('canvas');
        downCanvas.width = width;
        downCanvas.height = height;
        const dCtx = downCanvas.getContext('2d');
        if (dCtx) {
          dCtx.imageSmoothingEnabled = true;
          dCtx.imageSmoothingQuality = 'high';
          dCtx.drawImage(img, 0, 0, width, height);
          sourceEl = downCanvas;
        }
      }

      setMediaSource({
        kind: 'image',
        element: sourceEl,
        info: {
          name: file.name,
          kind: 'image',
          width,
          height,
          fileBytes: file.size,
          exifDate,
          isBuiltInSample: false,
        },
      });
      setMediaVersion((v) => v + 1);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setNoticeBanner({ kind: 'error', text: '图像加载失败，请确认文件未损坏。' });
    };
    img.src = url;
  }, []);

  // Build frame-0 thumbnail source for idle real-shader preset preview generation (Section 4)
  const thumbSource = useMemo(() => {
    if (!mediaSource) return null;
    if (mediaSource.kind === 'image') {
      return {
        key: `m${mediaVersion}`,
        element: mediaSource.element,
        width: mediaSource.info.width,
        height: mediaSource.info.height,
      };
    }
    if (mediaSource.kind === 'gif') {
      const f0 = mediaSource.gif.frames[0]?.canvas;
      if (!f0) return null;
      return {
        key: `m${mediaVersion}`,
        element: f0,
        width: mediaSource.info.width,
        height: mediaSource.info.height,
      };
    }
    if (mediaSource.kind === 'demo_video') {
      return {
        key: `m${mediaVersion}`,
        element: mediaSource.canvas,
        width: mediaSource.info.width,
        height: mediaSource.info.height,
      };
    }
    if (mediaSource.kind === 'video' && mediaSource.video.readyState >= 2) {
      const next = {
        key: `m${mediaVersion}`,
        element: mediaSource.video,
        width: mediaSource.info.width,
        height: mediaSource.info.height,
      };
      lastThumbSourceRef.current = next;
      return next;
    }
    if (mediaSource.kind === 'camera') {
      return lastThumbSourceRef.current;
    }
    return null;
  }, [mediaSource, mediaVersion]);

  useEffect(() => {
    if (thumbSource && mediaSource?.kind !== 'camera') {
      lastThumbSourceRef.current = thumbSource;
    }
  }, [mediaSource?.kind, thumbSource]);

  const startCamera = useCallback(
    async (facingOverride?: 'user' | 'environment') => {
      setNoticeBanner(null);
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setNoticeBanner({
          kind: 'error',
          text: '当前环境不可调用摄像头（局域网浏览器需 HTTPS 或 localhost，安卓请使用 APK / HTTPS）。',
        });
        return;
      }

      const defaultFacing: 'user' | 'environment' =
        Capacitor.isNativePlatform() || window.innerWidth < 768 ? 'environment' : 'user';
      const facing = facingOverride ?? defaultFacing;

      if (mediaSource && mediaSource.kind !== 'camera') {
        preCameraSourceRef.current = mediaSource;
      }

      stopCameraTracksOnly();

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } catch (err) {
          const name = (err as DOMException)?.name ?? '';
          const msg =
            name === 'NotAllowedError'
              ? '摄像头权限被拒绝，请在系统/浏览器设置中允许访问摄像头。'
              : name === 'NotFoundError'
                ? '未检测到可用摄像头设备。'
                : `无法打开摄像头：${err instanceof Error ? err.message : String(err)}`;
          setNoticeBanner({ kind: 'error', text: msg });
          return;
        }
      }

      cameraStreamRef.current = stream;
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;

      await new Promise<void>((resolve) => {
        const done = () => {
          video.removeEventListener('loadedmetadata', done);
          resolve();
        };
        if (video.readyState >= 1) {
          resolve();
          return;
        }
        video.addEventListener('loadedmetadata', done, { once: true });
        setTimeout(done, 1200);
      });

      await video.play().catch(() => {});
      const w = video.videoWidth || 640;
      const h = video.videoHeight || 480;
      setZoomMode('fit');
      setMediaSource({
        kind: 'camera',
        video,
        stream,
        facingMode: facing,
        mirror: facing === 'user',
        info: {
          name: facing === 'user' ? '复古取景器（前摄）' : '复古取景器（后摄）',
          kind: 'camera',
          width: w,
          height: h,
          isBuiltInSample: false,
        },
      });
    },
    [mediaSource, setZoomMode, stopCameraTracksOnly]
  );

  const stopCamera = useCallback(() => {
    stopCameraTracksOnly();
    const prev = preCameraSourceRef.current;
    preCameraSourceRef.current = null;
    if (prev && prev.kind !== 'camera') {
      setMediaSource(prev);
    } else {
      loadSample('retro_calibration');
    }
  }, [loadSample, stopCameraTracksOnly]);

  const handleCameraSwitchFacing = useCallback(() => {
    const cur = mediaSource?.kind === 'camera' ? mediaSource.facingMode : 'user';
    void startCamera(cur === 'user' ? 'environment' : 'user');
  }, [mediaSource, startCamera]);

  const handleCameraToggleMirror = useCallback(() => {
    setMediaSource((prev) =>
      prev && prev.kind === 'camera' ? { ...prev, mirror: !prev.mirror } : prev
    );
  }, []);

  const handleCameraShutter = useCallback(async () => {
    const rendered = viewportRef.current?.renderExportImageData(1);
    if (!rendered) return;
    setCameraFlashSeq((v) => v + 1);
    try {
      const savedDir = await loadDefaultExportDirectory().catch(() => null);
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
        now.getHours()
      )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const presetTag = store.activePresetId ?? 'retro';
      const res = await exportStaticImage(rendered.imageData, store.nodes, {
        format: 'png',
        quality: 0.94,
        scale: 1,
        resizeSampling: 'auto',
        filename: `cam_${presetTag}_${stamp}`,
        useCpuPrecisionPass: true,
        gifFps: 12,
        gifDither: true,
        videoContainerFps: 30,
        clipDurationSec: 3,
        saveToGallery: true,
        alsoShareAfterSave: false,
        desktopDirectoryHandle: savedDir?.handle,
      });
      setNoticeBanner({
        kind: 'info',
        text: `快门已保存至${res.locationLabel}：${res.filename}（${res.width}×${res.height}）`,
      });
    } catch (err) {
      setNoticeBanner({
        kind: 'error',
        text: `拍照保存失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }, [store.activePresetId, store.nodes]);

  const handleCameraToggleRecord = useCallback(async () => {
    const activeRec = cameraRecorderRef.current;
    if (activeRec && activeRec.state !== 'inactive') {
      activeRec.stop();
      return;
    }

    const canvas = viewportRef.current?.getCanvasElement();
    if (!canvas || typeof MediaRecorder === 'undefined') {
      setNoticeBanner({ kind: 'error', text: '当前浏览器不支持实拍录像编码。' });
      return;
    }

    const candidates: { mime: string; ext: 'mp4' | 'webm' }[] = [
      { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
      { mime: 'video/mp4', ext: 'mp4' },
      { mime: 'video/webm;codecs=vp9', ext: 'webm' },
      { mime: 'video/webm;codecs=vp8', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' },
    ];
    const picked = candidates.find((c) => MediaRecorder.isTypeSupported(c.mime)) ?? {
      mime: 'video/webm',
      ext: 'webm' as const,
    };

    try {
      const capStream = canvas.captureStream(30);
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(capStream, {
        mimeType: picked.mime,
        videoBitsPerSecond: 3_500_000,
      });
      cameraRecorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = async () => {
        window.clearInterval(cameraRecTimerRef.current);
        cameraRecTimerRef.current = 0;
        cameraRecorderRef.current = null;
        setCameraRecording(false);
        capStream.getTracks().forEach((tr) => tr.stop());
        if (chunks.length === 0) return;

        const blob = new Blob(chunks, { type: picked.mime });
        const savedDir = await loadDefaultExportDirectory().catch(() => null);
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
          now.getHours()
        )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const presetTag = store.activePresetId ?? 'retro';
        const saved = await saveBlob(blob, `rec_${presetTag}_${stamp}.${picked.ext}`, {
          saveToGallery: true,
          desktopDirectoryHandle: savedDir?.handle,
        });
        setNoticeBanner({
          kind: 'info',
          text: `实拍录像已保存至${saved.locationLabel}：${saved.savedFilename}（${(
            blob.size /
            (1024 * 1024)
          ).toFixed(2)} MB）`,
        });
      };
      rec.start(250);
      cameraRecStartRef.current = performance.now();
      setCameraRecSec(0);
      setCameraRecording(true);
      cameraRecTimerRef.current = window.setInterval(() => {
        setCameraRecSec((performance.now() - cameraRecStartRef.current) * 0.001);
      }, 250);
    } catch (err) {
      setNoticeBanner({
        kind: 'error',
        text: `启动实拍录像失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }, [store.activePresetId]);

  const renderPresetThumbCb = useCallback(
    (presetNodes: FilterNodeConfig[], workingCanvas: HTMLCanvasElement, sourceKey?: string) =>
      viewportRef.current?.renderPresetThumbnail(presetNodes, workingCanvas, sourceKey) ?? null,
    []
  );

  const handleImportFileList = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      if (files.length === 1) {
        setBatchFiles([]);
        setBatchIndex(0);
        void handleImportFile(files[0]);
        return;
      }
      const images = files.filter(
        (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(f.name)
      );
      if (images.length >= 2) {
        setBatchFiles(images);
        setBatchIndex(0);
        void handleImportFile(images[0]);
      } else {
        setBatchFiles([]);
        setBatchIndex(0);
        void handleImportFile(files[0]);
      }
    },
    [handleImportFile]
  );

  const handleAddBatchFiles = useCallback(
    (added: File[]) => {
      if (added.length === 0) return;
      setBatchFiles((prev) => {
        const merged = [...prev, ...added];
        if (prev.length === 0 && merged.length > 0) {
          setBatchIndex(0);
          void handleImportFile(merged[0]);
        }
        return merged;
      });
    },
    [handleImportFile]
  );

  const handleSelectBatchIndex = useCallback(
    (nextIdx: number) => {
      if (batchFiles.length === 0) return;
      const clamped = (nextIdx + batchFiles.length) % batchFiles.length;
      setBatchIndex(clamped);
      void handleImportFile(batchFiles[clamped]);
    },
    [batchFiles, handleImportFile]
  );

  const { thumbnails } = usePresetThumbnails(
    store.allPresets,
    thumbSource,
    renderPresetThumbCb,
    visiblePresetIds,
    exportBusy || mediaSource?.kind === 'camera'
  );

  // Sync imported photo's real EXIF capture date into any overlay_timestamp node automatically
  useEffect(() => {
    const exif = mediaSource?.info?.exifDate;
    if (!exif) return;
    const tsNode = store.nodes.find((n) => n.shaderId === 'overlay_timestamp');
    if (!tsNode) return;
    store.applyNodeParams(tsNode.id, {
      ...tsNode.params,
      year: exif.year,
      month: exif.month,
      day: exif.day,
      hour: exif.hour,
      minute: exif.minute,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaSource?.info?.exifDate]);

  // P1 #9: Desktop keyboard shortcuts
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) =>
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (layout.resolvedLayout === 'mobile-portrait' || layout.resolvedLayout === 'mobile-landscape') {
          setActiveTab('export');
          setSheetExpanded(true);
        } else {
          setExportOpen(true);
        }
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpaceCompare(true);
        return;
      }
      if (e.key === '1') setZoomMode(1);
      else if (e.key === '2') setZoomMode(2);
      else if (e.key === '3') setZoomMode(3);
      else if (e.key === '4') setZoomMode(4);
      else if (e.key.toLowerCase() === 'f') setZoomMode('fit');
      else if (e.key === '[') store.selectRelativeNode(-1);
      else if (e.key === ']') store.selectRelativeNode(1);
      else if (e.key === 'Escape') {
        setMoreOpen(false);
        setAddSheetOpen(false);
        setPluginModalOpen(false);
        setCreditsOpen(false);
        setCropOpen(false);
        setExportOpen(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceCompare(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [layout.resolvedLayout, setZoomMode, store]);

  // P1 #11: Android / Capacitor back-button layered dismissal
  useEffect(() => {
    const dismissTopLayer = (): boolean => {
      if (moreOpen) {
        setMoreOpen(false);
        return true;
      }
      if (creditsOpen) {
        setCreditsOpen(false);
        return true;
      }
      if (pluginModalOpen) {
        setPluginModalOpen(false);
        return true;
      }
      if (addSheetOpen) {
        setAddSheetOpen(false);
        return true;
      }
      if (exportOpen) {
        setExportOpen(false);
        return true;
      }
      if (sheetExpanded) {
        setSheetExpanded(false);
        return true;
      }
      return false;
    };

    const onBack = (ev: Event) => {
      if (dismissTopLayer()) ev.preventDefault();
    };
    document.addEventListener('backbutton', onBack);

    let removeCapListener: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('backButton', ({ canGoBack }) => {
        if (dismissTopLayer()) return;
        if (canGoBack) window.history.back();
        else void CapApp.minimizeApp();
      }).then((handle) => {
        removeCapListener = () => {
          void handle.remove();
        };
      });
    }

    return () => {
      document.removeEventListener('backbutton', onBack);
      removeCapListener?.();
    };
  }, [addSheetOpen, creditsOpen, exportOpen, moreOpen, pluginModalOpen, sheetExpanded]);

  // Desktop right-column vertical splitter drag
  const handleSplitterDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    splitterDragRef.current = true;
  };
  const handleSplitterMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!splitterDragRef.current || !rightColRef.current) return;
    const rect = rightColRef.current.getBoundingClientRect();
    const pct = ((e.clientY - rect.top) / Math.max(100, rect.height)) * 100;
    setChainHeightPct(Math.max(18, Math.min(58, Math.round(pct))));
  };
  const handleSplitterUp = () => {
    splitterDragRef.current = false;
  };

  const mediaInfo = mediaSource?.info ?? null;
  const activePreset = store.allPresets.find((p) => p.presetId === store.activePresetId) ?? null;
  const defaultExportName = mediaInfo
    ? `${mediaInfo.name.replace(/\.[^.]+$/, '')}_${store.activePresetId ?? 'custom'}`
    : 'retro_export';

  const previewNodes: FilterNodeConfig[] | null =
    layout.resolvedLayout === 'desktop' && hoveredPreset ? hoveredPreset.nodes : null;

  const isMobilePortrait = layout.resolvedLayout === 'mobile-portrait';
  const isMobileLandscape = layout.resolvedLayout === 'mobile-landscape';
  const isTablet = layout.resolvedLayout === 'tablet';
  const isDesktop = layout.resolvedLayout === 'desktop';

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/*,video/*"
      multiple
      hidden
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        if (files.length > 0) handleImportFileList(files);
        e.target.value = '';
      }}
    />
  );

  const renderViewport = () => (
    <ViewportCanvas
      ref={viewportRef}
      nodes={store.nodes}
      previewNodes={previewNodes}
      globalMix={store.globalMix}
      interactiveDragging={sliderDragging}
      mediaSource={mediaSource}
      zoomMode={zoomMode}
      onZoomModeChange={setZoomMode}
      externalHoldCompare={spaceCompare}
      onImportFile={(f) => {
        setBatchFiles([]);
        setBatchIndex(0);
        void handleImportFile(f);
      }}
      onSelectSample={(pat) => {
        setBatchFiles([]);
        setBatchIndex(0);
        loadSample(pat);
      }}
      onStatsChange={setRenderStats}
      layout={layout.resolvedLayout}
      cameraRecording={cameraRecording}
      cameraRecSec={cameraRecSec}
      cameraFlashSeq={cameraFlashSeq}
      onCameraShutter={() => void handleCameraShutter()}
      onCameraToggleRecord={() => void handleCameraToggleRecord()}
      onCameraSwitchFacing={handleCameraSwitchFacing}
      onCameraToggleMirror={handleCameraToggleMirror}
      onCameraStop={stopCamera}
    />
  );

  const renderPresetGrid = (variant: 'grid' | 'horizontal') => (
    <PresetGrid
      presets={store.allPresets}
      activePresetId={store.activePresetId}
      favoriteIds={store.favoriteIds}
      recentIds={store.recentIds}
      thumbnails={thumbnails}
      loading={store.presetsLoading}
      error={store.presetsError}
      variant={variant}
      onApplyPreset={(preset) => {
        setHoveredPreset(null);
        store.applyPreset(preset);
      }}
      onInspectActive={
        !isDesktop
          ? () => {
              setActiveTab('params');
              if (isMobilePortrait) setSheetExpanded(true);
            }
          : undefined
      }
      onToggleFavorite={store.toggleFavoritePreset}
      onHoverPreset={isDesktop ? setHoveredPreset : undefined}
      onSaveCustom={store.saveCustomPreset}
      onDeleteCustom={store.deleteCustomPreset}
      onImportJson={store.importPresetJson}
      onExportJson={store.exportCurrentChainJson}
      onVisiblePresetIdsChange={setVisiblePresetIds}
    />
  );

  const renderChainList = (compact: boolean) => (
    <ChainList
      nodes={store.nodes}
      selectedNodeId={store.selectedNodeId}
      compact={compact}
      onSelectNode={(id) => {
        store.setSelectedNodeId(id);
        if (!isDesktop) {
          setActiveTab('params');
        }
      }}
      onToggleNode={store.toggleNode}
      onReorderNodes={store.reorderNodes}
      onMoveNode={store.moveNode}
      onAddNode={store.addNode}
      onRemoveNode={store.removeNode}
      onClearNodes={store.clearNodes}
      addSheetOpen={addSheetOpen}
      onSetAddSheetOpen={setAddSheetOpen}
      onOpenPluginManager={() => {
        setAddSheetOpen(false);
        setPluginModalOpen(true);
      }}
    />
  );

  const renderInspector = (showPills: boolean) => (
    <NodeInspector
      nodes={store.nodes}
      selectedNodeId={store.selectedNodeId}
      showNodePills={showPills}
      onSelectNode={store.setSelectedNodeId}
      onBeginParamEdit={store.beginParamEdit}
      onCommitParamEdit={store.commitParamEdit}
      onUpdateParam={store.updateNodeParam}
      onUpdateNodeOpacity={store.updateNodeOpacity}
      globalMix={store.globalMix}
      onChangeGlobalMix={store.setGlobalMix}
      onSetSampling={store.setNodeSampling}
      onResetParams={store.resetNodeParams}
      onApplyNodeParams={store.applyNodeParams}
      onSliderDraggingChange={setSliderDragging}
    />
  );

  const renderExportPanel = (inline: boolean) => (
    <ExportPanel
      open={inline || exportOpen}
      inline={inline}
      defaultFilename={defaultExportName}
      mediaInfo={mediaInfo}
      sourceVideoEl={mediaSource?.kind === 'video' ? mediaSource.video : null}
      batchFiles={batchFiles}
      presetSuffix={store.activePresetId ?? 'custom'}
      onAddBatchFiles={handleAddBatchFiles}
      onClearBatch={() => {
        setBatchFiles([]);
        setBatchIndex(0);
      }}
      onRenderExternalForBatch={(src, w, h, s, resizeOpts) =>
        viewportRef.current?.renderExternalSourceToData(src, w, h, s, resizeOpts) ?? null
      }
      nodes={store.nodes}
      stats={renderStats}
      onRequestImageData={(scale, resizeOpts) =>
        viewportRef.current?.renderExportImageData(scale, resizeOpts) ?? null
      }
      onResetTemporal={() => viewportRef.current?.resetTemporalForExport()}
      onBeginVideoExport={() => viewportRef.current?.beginVideoExport()}
      onEndVideoExport={() => viewportRef.current?.endVideoExport()}
      onSampleFrameAt={(t, s, resizeOpts) =>
        viewportRef.current?.sampleFrameAt(t, s, resizeOpts) ?? Promise.resolve(null)
      }
      onSampleCanvasFrameAt={(t, s, resizeOpts, opts) =>
        viewportRef.current?.sampleCanvasFrameAt(t, s, resizeOpts, opts) ?? Promise.resolve(null)
      }
      onBusyChange={setExportBusy}
      onEnableDynamicEffect={store.enableCrtDynamicGlow}
      onClose={inline ? undefined : () => setExportOpen(false)}
    />
  );

  return (
    <div className={`app-outer ${layout.isSimulatedPhoneFrame ? 'phone-simulator-outer' : ''}`}>
      <div
        className={`app-shell layout-${layout.resolvedLayout} ${
          layout.isSimulatedPhoneFrame ? 'phone-frame' : ''
        }`}
      >
        {hiddenFileInput}

        {/* TOP BAR (clean, layout-aware; zero cramped debug buttons!) */}
        {isMobilePortrait || isMobileLandscape ? (
          <header className="topbar mobile-topbar">
            <button
              type="button"
              className="top-btn ghost-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              ‹ 导入
            </button>

            <div className="mobile-title-center">
              <span className="mobile-preset-title">
                {activePreset ? activePreset.name : '自定义链路'}
              </span>
            </div>

            <div className="topbar-actions">
              <button
                type="button"
                className={`top-btn icon-only camera-trigger-btn${
                  mediaSource?.kind === 'camera' ? ' camera-active' : ''
                }`}
                onClick={() => {
                  if (mediaSource?.kind === 'camera') stopCamera();
                  else void startCamera();
                }}
                aria-label={mediaSource?.kind === 'camera' ? '关闭实时取景器' : '打开复古相机实拍'}
                title={mediaSource?.kind === 'camera' ? '关闭实时取景器' : '复古相机实拍取景器'}
              >
                📷
              </button>
              <button
                type="button"
                className={`top-btn icon-only crop-trigger-btn${
                  store.nodes.some((n) => n.shaderId === 'spatial_crop' && n.enabled)
                    ? ' crop-active'
                    : ''
                }`}
                onClick={() => setCropOpen(true)}
                aria-label="裁剪画幅"
                title="裁剪画幅与旋转"
              >
                ✂
              </button>
              <button
                type="button"
                className="top-btn icon-only"
                disabled={!store.canUndo}
                onClick={store.undo}
                aria-label="撤销"
              >
                ↶
              </button>
              <MoreMenu
                open={moreOpen}
                onToggleOpen={() => setMoreOpen((v) => !v)}
                onClose={() => setMoreOpen(false)}
                theme={themeState.theme}
                onSetTheme={themeState.setTheme}
                preference={layout.preference}
                resolvedLayout={layout.resolvedLayout}
                isManual={layout.isManual}
                onSetPreference={layout.setPreference}
                onSelectSample={loadSample}
                onOpenPluginManager={() => setPluginModalOpen(true)}
                onOpenCredits={() => setCreditsOpen(true)}
                appUpdate={appUpdate}
              />
              <button
                type="button"
                className={store.hasUnappliedChanges ? 'primary-mini-btn' : 'mini-btn'}
                onClick={() => store.confirmApplyCurrent()}
              >
                {store.justAppliedToast ? '✓ 已应用' : store.hasUnappliedChanges ? '✓ 应用' : '应用'}
              </button>
            </div>
          </header>
        ) : (
          <header className="topbar desktop-topbar">
            <div className="brand">
              <span className="brand-dot" aria-hidden="true" />
              <h1>旧时代影像模拟器</h1>
              {mediaInfo && <span className="topbar-filename">{mediaInfo.name}</span>}
            </div>

            <div className="topbar-actions">
              <div className="undo-group">
                <button
                  type="button"
                  className="top-btn icon-only"
                  disabled={!store.canUndo}
                  onClick={store.undo}
                  title="撤销 (Ctrl/Cmd+Z)"
                  aria-label="撤销"
                >
                  ↶
                </button>
                <button
                  type="button"
                  className="top-btn icon-only"
                  disabled={!store.canRedo}
                  onClick={store.redo}
                  title="重做 (Ctrl/Cmd+Shift+Z)"
                  aria-label="重做"
                >
                  ↷
                </button>
              </div>

              <button
                type="button"
                className="top-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                导入媒体
              </button>

              <button
                type="button"
                className={`top-btn camera-trigger-btn${
                  mediaSource?.kind === 'camera' ? ' camera-active' : ''
                }`}
                onClick={() => {
                  if (mediaSource?.kind === 'camera') stopCamera();
                  else void startCamera();
                }}
                title={mediaSource?.kind === 'camera' ? '退出复古相机取景器' : '用摄像头实时套滤镜拍照或录像'}
              >
                {mediaSource?.kind === 'camera' ? '⏹ 退出实拍' : '📷 实拍'}
              </button>

              <button
                type="button"
                className={`top-btn crop-trigger-btn${
                  store.nodes.some((n) => n.shaderId === 'spatial_crop' && n.enabled)
                    ? ' crop-active'
                    : ''
                }`}
                onClick={() => setCropOpen(true)}
                title="裁剪画幅、旋转与翻转"
              >
                ✂ 裁剪
              </button>

              <button
                type="button"
                className="primary-btn"
                onClick={() => setExportOpen(true)}
              >
                导出影像
              </button>

              <MoreMenu
                open={moreOpen}
                onToggleOpen={() => setMoreOpen((v) => !v)}
                onClose={() => setMoreOpen(false)}
                theme={themeState.theme}
                onSetTheme={themeState.setTheme}
                preference={layout.preference}
                resolvedLayout={layout.resolvedLayout}
                isManual={layout.isManual}
                onSetPreference={layout.setPreference}
                onSelectSample={loadSample}
                onOpenPluginManager={() => setPluginModalOpen(true)}
                onOpenCredits={() => setCreditsOpen(true)}
                appUpdate={appUpdate}
              />
            </div>
          </header>
        )}

        {/* PWA Sync-Update Banner (auto-detected via SW or version.json) */}
        {appUpdate.updateAvailable && !appUpdate.dismissed && (
          <div className="notice-bar kind-update" role="status">
            <span>
              发现新版本{appUpdate.remoteVersion ? ` (${appUpdate.remoteVersion})` : ''}，本地预设与自定义滤镜会自动保留。
            </span>
            <div className="notice-actions">
              <button
                type="button"
                className="primary-mini-btn"
                disabled={appUpdate.status === 'updating'}
                onClick={() => void appUpdate.applyUpdate()}
              >
                {appUpdate.status === 'updating' ? '同步中…' : '立即同步更新'}
              </button>
              <button type="button" className="mini-btn" onClick={appUpdate.dismissBanner}>
                稍后
              </button>
            </div>
          </div>
        )}

        {/* Batch Queue Banner when 2+ images are loaded for batch processing */}
        {batchFiles.length >= 2 && (
          <div className="notice-bar kind-info batch-queue-bar" role="status">
            <span>
              批量队列：{batchIndex + 1} / {batchFiles.length} 张（{batchFiles[batchIndex]?.name}）
            </span>
            <div className="notice-actions">
              <button
                type="button"
                className="mini-btn"
                onClick={() => handleSelectBatchIndex(batchIndex - 1)}
              >
                ‹ 上一张
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={() => handleSelectBatchIndex(batchIndex + 1)}
              >
                下一张 ›
              </button>
              <button
                type="button"
                className="primary-mini-btn"
                onClick={() => {
                  if (isMobilePortrait || isMobileLandscape) {
                    setActiveTab('export');
                    setSheetExpanded(true);
                  } else {
                    setExportOpen(true);
                  }
                }}
              >
                批量导出 ({batchFiles.length})
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={() => {
                  setBatchFiles([]);
                  setBatchIndex(0);
                }}
              >
                退出批量
              </button>
            </div>
          </div>
        )}

        {/* Notice / Warning Banner (P1 #10 large GIF, P1 #12 large image, decode error) */}
        {noticeBanner && (
          <div className={`notice-bar kind-${noticeBanner.kind}`}>
            <span>{noticeBanner.text}</span>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setNoticeBanner(null)}
            >
              知道了
            </button>
          </div>
        )}

        {/* LAYOUT 1: DESKTOP 3-COLUMN WORKBENCH (Section 3) */}
        {isDesktop && (
          <main className="desktop-workspace">
            <aside className="panel-root preset-sidebar">
              {renderPresetGrid('grid')}
            </aside>

            {renderViewport()}

            {/* Resizable Top Chain + Bottom Inspector right column */}
            <aside ref={rightColRef} className="panel-root inspector-sidebar">
              <div
                className="right-split-top"
                style={{ flexBasis: `${chainHeightPct}%` }}
              >
                {renderChainList(true)}
              </div>

              <div
                className="right-splitter"
                onPointerDown={handleSplitterDown}
                onPointerMove={handleSplitterMove}
                onPointerUp={handleSplitterUp}
                onPointerCancel={handleSplitterUp}
                title="拖动调整处理链与参数面板高度"
              >
                <span className="splitter-bar" />
              </div>

              <div className="right-split-bottom">
                {renderInspector(false)}
              </div>
            </aside>
          </main>
        )}

        {/* LAYOUT 2: TABLET 2-COLUMN (Section 2) */}
        {isTablet && (
          <main className="tablet-workspace">
            {renderViewport()}

            <aside className="panel-root side-tab-panel">
              <nav className="sheet-tabs" aria-label="右侧功能切换">
                {(
                  [
                    { id: 'presets', label: '预设' },
                    { id: 'chain', label: `链路(${store.nodes.length})` },
                    { id: 'params', label: '调整' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`sheet-tab-btn ${activeTab === t.id ? 'active' : ''}`}
                    onClick={() => setActiveTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </nav>
              <div className="side-tab-body">
                {activeTab === 'presets' && renderPresetGrid('grid')}
                {activeTab === 'chain' && renderChainList(false)}
                {(activeTab === 'params' || activeTab === 'export') && renderInspector(true)}
              </div>
            </aside>
          </main>
        )}

        {/* LAYOUT 3: MOBILE LANDSCAPE 2-COLUMN (Section 7: 62% canvas + 38% tabbed panel) */}
        {isMobileLandscape && (
          <main className="mobile-landscape-workspace">
            <div className="landscape-canvas-pane">{renderViewport()}</div>

            <aside className="panel-root landscape-side-pane">
              <nav className="sheet-tabs" aria-label="横屏工具栏">
                {(
                  [
                    { id: 'presets', label: '预设' },
                    { id: 'chain', label: `链路(${store.nodes.length})` },
                    { id: 'params', label: '调整' },
                    { id: 'export', label: '导出' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`sheet-tab-btn ${activeTab === t.id ? 'active' : ''}`}
                    onClick={() => setActiveTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </nav>
              <div className="side-tab-body">
                {activeTab === 'presets' && renderPresetGrid('grid')}
                {activeTab === 'chain' && renderChainList(false)}
                {activeTab === 'params' && renderInspector(true)}
                {activeTab === 'export' && renderExportPanel(true)}
              </div>
            </aside>
          </main>
        )}

        {/* LAYOUT 4: MOBILE PORTRAIT (Section 1: maximized canvas + 2-snap BottomSheet) */}
        {isMobilePortrait && (
          <main className="mobile-portrait-workspace">
            <div className="portrait-viewport-pane">{renderViewport()}</div>

            <BottomSheet
              activeTab={activeTab}
              onSelectTab={(tab) => {
                setActiveTab(tab);
                if (tab === 'export' || tab === 'chain') setSheetExpanded(true);
              }}
              expanded={sheetExpanded}
              onSetExpanded={setSheetExpanded}
              nodeCount={store.nodes.length}
              translucent={sliderDragging}
            >
              {activeTab === 'presets' && renderPresetGrid(sheetExpanded ? 'grid' : 'horizontal')}
              {activeTab === 'chain' && renderChainList(false)}
              {activeTab === 'params' && renderInspector(true)}
              {activeTab === 'export' && renderExportPanel(true)}
            </BottomSheet>
          </main>
        )}

        {/* Desktop & Tablet Export Modal */}
        {(isDesktop || isTablet) && renderExportPanel(false)}

        {/* Runtime GLSL Filter Plugin Manager Modal */}
        <PluginManagerModal
          open={pluginModalOpen}
          onClose={() => setPluginModalOpen(false)}
          onAddNode={(shaderId) => {
            store.addNode(shaderId);
            if (!isDesktop) setActiveTab('params');
          }}
        />

        {/* Open-Source Shaders & Historical UI Guides Attribution Modal */}
        <CreditsModal open={creditsOpen} onClose={() => setCreditsOpen(false)} />

        {/* Non-destructive Interactive Crop / Rotate / Flip Modal */}
        <CropModal
          open={cropOpen}
          onClose={() => setCropOpen(false)}
          mediaSource={mediaSource}
          existingCrop={store.nodes.find((n) => n.shaderId === 'spatial_crop') ?? null}
          onApplyCrop={store.upsertCropNode}
          onRemoveCrop={store.removeCropNode}
        />
      </div>
    </div>
  );
};

export default App;
