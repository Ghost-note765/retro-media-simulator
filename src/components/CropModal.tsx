import React, { useEffect, useRef, useState } from 'react';
import type { ActiveMediaSource } from './ViewportCanvas';
import type { FilterNodeConfig, ParamValue } from '../types/pipeline';

interface CropModalProps {
  open: boolean;
  onClose: () => void;
  mediaSource: ActiveMediaSource | null;
  existingCrop: FilterNodeConfig | null;
  onApplyCrop: (params: Record<string, ParamValue>) => void;
  onRemoveCrop: () => void;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CropRatioOption {
  id: string;
  label: string;
  ratio: number | 'orig' | null;
}

const CROP_RATIOS: CropRatioOption[] = [
  { id: 'free', label: '自由', ratio: null },
  { id: 'orig', label: '原比例', ratio: 'orig' },
  { id: '4:3', label: '4:3 复古', ratio: 4 / 3 },
  { id: '3:2', label: '3:2 胶片', ratio: 3 / 2 },
  { id: '1:1', label: '1:1 拍立得', ratio: 1 },
  { id: '2.35:1', label: '2.35:1 电影', ratio: 2.35 },
  { id: '9:16', label: '9:16 竖屏', ratio: 9 / 16 },
  { id: '16:9', label: '16:9 宽屏', ratio: 16 / 9 },
  { id: '4:5', label: '4:5 小红书', ratio: 4 / 5 },
];

const HANDLES = ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e'] as const;

export const CropModal: React.FC<CropModalProps> = ({
  open,
  onClose,
  mediaSource,
  existingCrop,
  onApplyCrop,
  onRemoveCrop,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    mode: string;
    startX: number;
    startY: number;
    bounds: DOMRect;
    startRect: CropRect;
  } | null>(null);

  const srcW = mediaSource?.info?.width ?? 640;
  const srcH = mediaSource?.info?.height ?? 480;

  const [rect, setRect] = useState<CropRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [rotateDeg, setRotateDeg] = useState<string>('0');
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [ratioId, setRatioId] = useState('free');

  useEffect(() => {
    if (!open) return;
    if (existingCrop?.params) {
      const p = existingCrop.params;
      setRect({
        x: Math.max(0, Math.min(0.95, Number(p.cropX ?? 0))),
        y: Math.max(0, Math.min(0.95, Number(p.cropY ?? 0))),
        w: Math.max(0.05, Math.min(1, Number(p.cropW ?? 1))),
        h: Math.max(0.05, Math.min(1, Number(p.cropH ?? 1))),
      });
      setRotateDeg(String(p.rotateDeg ?? '0'));
      setFlipH(Boolean(p.flipH));
      setFlipV(Boolean(p.flipV));
    } else {
      setRect({ x: 0, y: 0, w: 1, h: 1 });
      setRotateDeg('0');
      setFlipH(false);
      setFlipV(false);
    }
    setRatioId('free');
  }, [open, existingCrop]);

  useEffect(() => {
    if (!open || !canvasRef.current || !mediaSource) return;
    const cv = canvasRef.current;
    const maxPreview = 640;
    const sc = Math.min(1, maxPreview / Math.max(srcW, srcH));
    cv.width = Math.max(16, Math.round(srcW * sc));
    cv.height = Math.max(16, Math.round(srcH * sc));
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    try {
      if (mediaSource.kind === 'image') {
        ctx.drawImage(mediaSource.element, 0, 0, cv.width, cv.height);
      } else if (mediaSource.kind === 'demo_video') {
        ctx.drawImage(mediaSource.canvas, 0, 0, cv.width, cv.height);
      } else if (mediaSource.kind === 'video') {
        ctx.drawImage(mediaSource.video, 0, 0, cv.width, cv.height);
      } else if (mediaSource.kind === 'gif' && mediaSource.gif.frames[0]?.canvas) {
        ctx.drawImage(mediaSource.gif.frames[0].canvas, 0, 0, cv.width, cv.height);
      }
    } catch {
      // ignore unready media frame errors
    }
  }, [open, mediaSource, srcW, srcH]);

  const getEffectiveTargetRatio = (rId: string, rot: string): number | null => {
    const item = CROP_RATIOS.find((c) => c.id === rId);
    if (!item || item.ratio === null) return null;
    const target = item.ratio === 'orig' ? srcW / Math.max(1, srcH) : item.ratio;
    return rot === '90' || rot === '270' ? 1 / target : target;
  };

  const applyAspectPreset = (rId: string, rotOverride?: string) => {
    const rot = rotOverride ?? rotateDeg;
    setRatioId(rId);
    const target = getEffectiveTargetRatio(rId, rot);
    if (!target) return;
    const imgAspect = srcW / Math.max(1, srcH);
    let w = 1;
    let h = 1;
    if (target > imgAspect) {
      w = 1;
      h = imgAspect / target;
    } else {
      h = 1;
      w = target / imgAspect;
    }
    setRect({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  };

  const startDrag = (mode: string, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const el = frameRef.current;
    if (!el) return;
    const bounds = el.getBoundingClientRect();
    if (bounds.width < 10 || bounds.height < 10) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      bounds,
      startRect: { ...rect },
    };
  };

  const onMoveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const dr = dragRef.current;
    if (!dr) return;
    const dx = (e.clientX - dr.startX) / dr.bounds.width;
    const dy = (e.clientY - dr.startY) / dr.bounds.height;
    const r0 = dr.startRect;
    const minS = 0.08;
    const lockedRatio = getEffectiveTargetRatio(ratioId, rotateDeg);
    const imgAspect = srcW / Math.max(1, srcH);
    let { x, y, w, h } = r0;

    if (dr.mode === 'move') {
      x = Math.max(0, Math.min(1 - w, r0.x + dx));
      y = Math.max(0, Math.min(1 - h, r0.y + dy));
    } else {
      let l = r0.x;
      let t = r0.y;
      let ri = r0.x + r0.w;
      let bo = r0.y + r0.h;
      if (dr.mode.includes('w')) l = Math.max(0, Math.min(ri - minS, r0.x + dx));
      if (dr.mode.includes('e')) ri = Math.min(1, Math.max(l + minS, r0.x + r0.w + dx));
      if (dr.mode.includes('n')) t = Math.max(0, Math.min(bo - minS, r0.y + dy));
      if (dr.mode.includes('s')) bo = Math.min(1, Math.max(t + minS, r0.y + r0.h + dy));
      w = ri - l;
      h = bo - t;
      x = l;
      y = t;
      if (lockedRatio) {
        const normRatio = lockedRatio / imgAspect;
        if (dr.mode === 'n' || dr.mode === 's') {
          w = Math.min(1, h * normRatio);
          if (w > 1) {
            w = 1;
            h = w / normRatio;
          }
          x = Math.max(0, Math.min(1 - w, r0.x + (r0.w - w) / 2));
        } else {
          let nh = w / normRatio;
          if (dr.mode.includes('n')) {
            if (bo - nh < 0) {
              nh = bo;
              w = nh * normRatio;
            }
            t = bo - nh;
          } else if (t + nh > 1) {
            nh = 1 - t;
            w = nh * normRatio;
          }
          if (dr.mode.includes('w')) l = ri - w;
          x = Math.max(0, l);
          y = Math.max(0, t);
          h = Math.max(minS, Math.min(1 - y, nh));
          w = Math.max(minS, Math.min(1 - x, w));
        }
      }
    }
    setRect({ x, y, w, h });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const cycleRot = (delta: number) => {
    const order = ['0', '90', '180', '270'];
    const next = order[(order.indexOf(rotateDeg) + delta + 4) % 4];
    setRotateDeg(next);
    if (ratioId !== 'free') applyAspectPreset(ratioId, next);
  };

  const outW0 = Math.max(16, Math.round(srcW * rect.w));
  const outH0 = Math.max(16, Math.round(srcH * rect.h));
  const outW = rotateDeg === '90' || rotateDeg === '270' ? outH0 : outW0;
  const outH = rotateDeg === '90' || rotateDeg === '270' ? outW0 : outH0;

  if (!open) return null;

  return (
    <div className="modal-backdrop crop-modal-backdrop" onClick={onClose}>
      <div className="crop-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-modal-header">
          <div>
            <h3>裁剪画幅与旋转翻转</h3>
            <span className="plugin-header-sub">
              拖动裁剪框四角或四边调整构图；切换不同滤镜时会自动保留当前裁剪
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭裁剪">
            ×
          </button>
        </div>

        <div className="crop-modal-body">
          <div className="crop-stage-wrap">
            <div
              ref={frameRef}
              className="crop-frame"
              onPointerMove={onMoveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <canvas ref={canvasRef} className="crop-preview-canvas" />
              <div
                className="crop-box"
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                }}
                onPointerDown={(e) => startDrag('move', e)}
              >
                <div className="crop-grid" />
                {HANDLES.map((h) => (
                  <span
                    key={h}
                    className={`crop-handle ${h}`}
                    onPointerDown={(e) => startDrag(h, e)}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="crop-meta-row">
            <span>
              原图 {srcW}×{srcH} → <span className="crop-meta-mono">{outW}×{outH} px</span>
            </span>
            <span>
              {rotateDeg !== '0' ? `旋转 ${rotateDeg}° ` : ''}
              {flipH ? '水平翻转 ' : ''}
              {flipV ? '垂直翻转 ' : ''}
            </span>
          </div>

          <div className="crop-ratio-grid">
            {CROP_RATIOS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`crop-ratio-btn${ratioId === item.id ? ' active' : ''}`}
                onClick={() => applyAspectPreset(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="crop-transform-row">
            <button type="button" className="mini-btn" onClick={() => cycleRot(-1)}>
              ↺ 左旋 90°
            </button>
            <button type="button" className="mini-btn" onClick={() => cycleRot(1)}>
              ↻ 右旋 90°
            </button>
            <button
              type="button"
              className={`mini-btn${flipH ? ' active' : ''}`}
              onClick={() => setFlipH((v) => !v)}
            >
              ⇄ 水平翻转
            </button>
            <button
              type="button"
              className={`mini-btn${flipV ? ' active' : ''}`}
              onClick={() => setFlipV((v) => !v)}
            >
              ⇅ 垂直翻转
            </button>
            <button
              type="button"
              className="mini-btn"
              onClick={() => {
                setRect({ x: 0, y: 0, w: 1, h: 1 });
                setRotateDeg('0');
                setFlipH(false);
                setFlipV(false);
                setRatioId('free');
              }}
            >
              重置全画幅
            </button>
          </div>
        </div>

        <div className="crop-modal-footer">
          {existingCrop ? (
            <button
              type="button"
              className="mini-btn"
              onClick={() => {
                onRemoveCrop();
                onClose();
              }}
            >
              移除裁剪
            </button>
          ) : (
            <span />
          )}
          <div className="crop-footer-right">
            <button type="button" className="mini-btn" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="primary-mini-btn"
              onClick={() => {
                onApplyCrop({
                  cropX: Number(rect.x.toFixed(4)),
                  cropY: Number(rect.y.toFixed(4)),
                  cropW: Number(rect.w.toFixed(4)),
                  cropH: Number(rect.h.toFixed(4)),
                  rotateDeg,
                  flipH,
                  flipV,
                });
                onClose();
              }}
            >
              ✓ 应用裁剪
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
