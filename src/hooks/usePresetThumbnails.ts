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
  workingCanvas: HTMLCanvasElement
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
        ric(() => resolve(), { timeout: 150 });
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

function imageDataToThumbUrl(imageData: ImageData): string {
  const c = document.createElement('canvas');
  c.width = imageData.width;
  c.height = imageData.height;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.putImageData(imageData, 0, 0);

  const webp = c.toDataURL('image/webp', 0.8);
  if (webp.startsWith('data:image/webp')) return webp;
  return c.toDataURL('image/jpeg', 0.82);
}

/**
 * Generates real-shader preset thumbnails strictly reusing the SINGLE main WebGL2 context
 * (never creates a 2nd WebGL2 context, eliminating Android WebView 0x9242 context eviction).
 */
export function usePresetThumbnails(
  presets: PresetConfig[],
  source: ThumbnailSource | null,
  renderThumbnail: ThumbnailRenderFn
): { thumbnails: Record<string, string>; generating: boolean } {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState(false);

  const lastMediaKeyRef = useRef<string | null>(null);
  const renderedSigMapRef = useRef<Map<string, string>>(new Map());
  const runIdRef = useRef(0);
  const renderFnRef = useRef<ThumbnailRenderFn>(renderThumbnail);
  renderFnRef.current = renderThumbnail;

  useEffect(() => {
    if (!source || presets.length === 0) return;

    if (lastMediaKeyRef.current !== source.key) {
      lastMediaKeyRef.current = source.key;
      renderedSigMapRef.current.clear();
      setThumbnails({});
    }

    const pending = presets.filter((p) => {
      const sig = `${source.key}:${JSON.stringify(p.nodes)}`;
      return renderedSigMapRef.current.get(p.presetId) !== sig;
    });

    if (pending.length === 0) return;

    const myRunId = ++runIdRef.current;
    let cancelled = false;
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768;
    const stepDelayMs = isNarrow ? 36 : 12;

    const run = async () => {
      setGenerating(true);
      // Wait briefly so main viewport completes first frame cleanly before thumbnail loop starts
      await scheduleIdle(isNarrow ? 180 : 60);
      if (cancelled || myRunId !== runIdRef.current) return;

      const working = prepareWorkingCanvas(source, 320);
      if (!working) {
        setGenerating(false);
        return;
      }

      try {
        for (const preset of pending) {
          if (cancelled || myRunId !== runIdRef.current) break;
          await scheduleIdle(stepDelayMs);
          if (cancelled || myRunId !== runIdRef.current) break;

          try {
            let res = renderFnRef.current(preset.nodes, working);
            // If main WebGL2 context is mid-boot or mid-recovery, retry cleanly without creating a 2nd context
            for (let attempt = 0; !res && attempt < 3 && !cancelled && myRunId === runIdRef.current; attempt++) {
              await scheduleIdle(220);
              res = renderFnRef.current(preset.nodes, working);
            }
            if (!res) continue;
            const url = imageDataToThumbUrl(res.imageData);
            if (url && !cancelled && myRunId === runIdRef.current) {
              const sig = `${source.key}:${JSON.stringify(preset.nodes)}`;
              renderedSigMapRef.current.set(preset.presetId, sig);
              setThumbnails((prev) => ({ ...prev, [preset.presetId]: url }));
            }
          } catch {
            // Skip failed preset thumbnail cleanly; placeholder remains visible
          }
        }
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
