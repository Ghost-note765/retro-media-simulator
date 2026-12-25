import { useEffect, useRef, useState } from 'react';
import type { FilterNodeConfig, PresetConfig } from '../types/pipeline';

interface ThumbnailSource {
  key: string;
  element: TexImageSource;
  width: number;
  height: number;
}

export type ThumbnailRenderFn = (
  nodes: FilterNodeConfig[],
  workingCanvas: HTMLCanvasElement,
  sourceKey?: string
) => { imageData: ImageData; width: number; height: number } | null;

function scheduleIdle(minDelayMs: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(() => {
      const ric = (
        window as unknown as {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof ric === 'function') {
        ric(() => resolve(), { timeout: 100 });
      } else {
        resolve();
      }
    }, minDelayMs);
  });
}

function prepareWorkingCanvas(source: ThumbnailSource, maxLongSide = 320): HTMLCanvasElement | null {
  const longSide = Math.max(source.width, source.height);
  if (longSide <= 0) return null;
  const scale = longSide > maxLongSide ? maxLongSide / longSide : 1;
  const w = Math.max(16, Math.round(source.width * scale));
  const h = Math.max(16, Math.round(source.height * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(source.element as CanvasImageSource, 0, 0, w, h);
    return c;
  } catch {
    return null;
  }
}

// Reuse a single scratch canvas across all 58 preset thumbnails (eliminates 58 DOM canvas allocations & GC churn)
let sharedEncodeCanvas: HTMLCanvasElement | null = null;
let sharedEncodeCtx: CanvasRenderingContext2D | null = null;

function imageDataToThumbUrl(imageData: ImageData): string {
  if (!sharedEncodeCanvas) {
    sharedEncodeCanvas = document.createElement('canvas');
    sharedEncodeCtx = sharedEncodeCanvas.getContext('2d');
  }
  if (!sharedEncodeCtx) return '';
  if (sharedEncodeCanvas.width !== imageData.width || sharedEncodeCanvas.height !== imageData.height) {
    sharedEncodeCanvas.width = imageData.width;
    sharedEncodeCanvas.height = imageData.height;
  }
  sharedEncodeCtx.putImageData(imageData, 0, 0);

  const webp = sharedEncodeCanvas.toDataURL('image/webp', 0.8);
  if (webp.startsWith('data:image/webp')) return webp;
  return sharedEncodeCanvas.toDataURL('image/jpeg', 0.82);
}

/**
 * Generates real-shader preset thumbnails strictly reusing the SINGLE main WebGL2 context:
 * - Uploads working source texture ONCE per photo (cached by source.key)
 * - Viewport-priority scheduling via IntersectionObserver
 * - Reuses 1 scratch canvas + batches React state commits to avoid 58 full-tree re-renders
 */
export function usePresetThumbnails(
  presets: PresetConfig[],
  source: ThumbnailSource | null,
  renderThumbnail: ThumbnailRenderFn,
  priorityPresetIds: string[] = [],
  paused = false
): { thumbnails: Record<string, string>; generating: boolean } {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState(false);

  const lastMediaKeyRef = useRef<string | null>(null);
  const pausedRef = useRef<boolean>(paused);
  pausedRef.current = paused;
  const renderedSigMapRef = useRef<Map<string, string>>(new Map());
  const runIdRef = useRef(0);
  const renderFnRef = useRef<ThumbnailRenderFn>(renderThumbnail);
  renderFnRef.current = renderThumbnail;

  const prioritySetRef = useRef<Set<string>>(new Set(priorityPresetIds));
  prioritySetRef.current = new Set(priorityPresetIds);

  useEffect(() => {
    if (!source || presets.length === 0) return;

    if (lastMediaKeyRef.current !== source.key) {
      lastMediaKeyRef.current = source.key;
      renderedSigMapRef.current.clear();
      setThumbnails({});
    }

    const remaining = presets.filter((p) => {
      const sig = `${source.key}:${JSON.stringify(p.nodes)}`;
      return renderedSigMapRef.current.get(p.presetId) !== sig;
    });

    if (remaining.length === 0) return;

    const myRunId = ++runIdRef.current;
    let cancelled = false;
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768;

    const run = async () => {
      setGenerating(true);
      await scheduleIdle(isNarrow ? 120 : 24);
      if (cancelled || myRunId !== runIdRef.current) return;

      const working = prepareWorkingCanvas(source, 320);
      if (!working) {
        setGenerating(false);
        return;
      }

      let pendingBatch: Record<string, string> = {};
      let batchCount = 0;
      let lastFlush = performance.now();

      const flushBatch = () => {
        if (batchCount === 0 || cancelled || myRunId !== runIdRef.current) return;
        const patch = pendingBatch;
        pendingBatch = {};
        batchCount = 0;
        lastFlush = performance.now();
        setThumbnails((prev) => ({ ...prev, ...patch }));
      };

      try {
        while (remaining.length > 0) {
          if (cancelled || myRunId !== runIdRef.current) break;
          if (pausedRef.current) {
            flushBatch();
            await new Promise((r) => window.setTimeout(r, 120));
            continue;
          }

          const pSet = prioritySetRef.current;
          let pickIdx = remaining.findIndex((p) => pSet.has(p.presetId));
          const isVisiblePriority = pickIdx !== -1;
          if (pickIdx === -1) pickIdx = 0;

          const [preset] = remaining.splice(pickIdx, 1);

          const delayMs = isVisiblePriority
            ? isNarrow
              ? 14
              : 1
            : isNarrow
              ? 40
              : 6;
          await scheduleIdle(delayMs);
          if (cancelled || myRunId !== runIdRef.current) break;

          try {
            let res = renderFnRef.current(preset.nodes, working, source.key);
            for (
              let attempt = 0;
              !res && attempt < 3 && !cancelled && myRunId === runIdRef.current;
              attempt++
            ) {
              await scheduleIdle(200);
              res = renderFnRef.current(preset.nodes, working, source.key);
            }
            if (!res) continue;
            const url = imageDataToThumbUrl(res.imageData);
            if (url && !cancelled && myRunId === runIdRef.current) {
              const sig = `${source.key}:${JSON.stringify(preset.nodes)}`;
              renderedSigMapRef.current.set(preset.presetId, sig);
              pendingBatch[preset.presetId] = url;
              batchCount += 1;

              const flushThreshold = isVisiblePriority ? 3 : 6;
              if (batchCount >= flushThreshold || performance.now() - lastFlush >= 90) {
                flushBatch();
              }
            }
          } catch {
            // Skip failed preset thumbnail cleanly; placeholder remains visible
          }
        }
        flushBatch();
      } finally {
        if (!cancelled && myRunId === runIdRef.current) {
          setGenerating(false);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [presets, source]);

  return { thumbnails, generating };
}
