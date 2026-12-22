import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Crop, RotateCcw, X } from 'lucide-react';

interface CropRect {
  /** Normalized 0..1 relative to the rendered image box */
  x: number;
  y: number;
  w: number;
  h: number;
}

type AspectPresetId = 'free' | '1:1' | '4:5' | '3:4' | '9:16' | '16:9';

const ASPECT_PRESETS: Array<{ id: AspectPresetId; labelBn: string; labelEn: string; ratio: number | null }> = [
  { id: 'free', labelBn: 'ফ্রি', labelEn: 'Free', ratio: null },
  { id: '1:1', labelBn: '১:১', labelEn: '1:1', ratio: 1 },
  { id: '4:5', labelBn: '৪:৫', labelEn: '4:5', ratio: 4 / 5 },
  { id: '3:4', labelBn: '৩:৪', labelEn: '3:4', ratio: 3 / 4 },
  { id: '9:16', labelBn: '৯:১৬', labelEn: '9:16', ratio: 9 / 16 },
  { id: '16:9', labelBn: '১৬:৯', labelEn: '16:9', ratio: 16 / 9 },
];

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

interface ImageCropModalProps {
  src: string;
  lang: 'bn' | 'en';
  onCancel: () => void;
  onApply: (result: { dataUrl: string; aspect: number }) => void;
}

const MIN_SIZE = 0.08;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function fitAspectRect(imgW: number, imgH: number, targetRatio: number): CropRect {
  if (imgW <= 0 || imgH <= 0) return { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };
  const imgRatio = imgW / imgH;
  if (imgRatio > targetRatio) {
    const h = 0.92;
    const w = clamp((h * targetRatio) / imgRatio, MIN_SIZE, 1);
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  }
  const w = 0.92;
  const h = clamp((w * imgRatio) / targetRatio, MIN_SIZE, 1);
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  src,
  lang,
  onCancel,
  onApply,
}) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [natSize, setNatSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [aspectId, setAspectId] = useState<AspectPresetId>('free');
  const [crop, setCrop] = useState<CropRect>({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 });
  const [busy, setBusy] = useState(false);

  const dragRef = useRef<{
    handle: DragHandle;
    startClientX: number;
    startClientY: number;
    orig: CropRect;
    boxW: number;
    boxH: number;
  } | null>(null);

  const currentRatio =
    ASPECT_PRESETS.find((p) => p.id === aspectId)?.ratio ?? null;

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setNatSize({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = src;
  }, [src]);

  const handleSelectAspect = (id: AspectPresetId) => {
    setAspectId(id);
    const preset = ASPECT_PRESETS.find((p) => p.id === id);
    if (!preset?.ratio || natSize.w === 0 || natSize.h === 0) {
      setCrop({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 });
      return;
    }
    setCrop(fitAspectRect(natSize.w, natSize.h, preset.ratio));
  };

  const beginDrag = (handle: DragHandle, e: React.PointerEvent) => {
    e.stopPropagation();
    const box = stageRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      orig: { ...crop },
      boxW: box.width,
      boxH: box.height,
    };
  };

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (e.clientX - d.startClientX) / d.boxW;
      const dy = (e.clientY - d.startClientY) / d.boxH;
      const { orig, handle } = d;

      if (handle === 'move') {
        const nx = clamp(orig.x + dx, 0, 1 - orig.w);
        const ny = clamp(orig.y + dy, 0, 1 - orig.h);
        setCrop({ ...orig, x: nx, y: ny });
        return;
      }

      let left = orig.x;
      let top = orig.y;
      let right = orig.x + orig.w;
      let bottom = orig.y + orig.h;

      if (handle.includes('w')) left = clamp(orig.x + dx, 0, right - MIN_SIZE);
      if (handle.includes('e')) right = clamp(orig.x + orig.w + dx, left + MIN_SIZE, 1);
      if (handle.includes('n')) top = clamp(orig.y + dy, 0, bottom - MIN_SIZE);
      if (handle.includes('s')) bottom = clamp(orig.y + orig.h + dy, top + MIN_SIZE, 1);

      let w = right - left;
      let h = bottom - top;

      // Enforce aspect ratio when locked
      if (currentRatio && natSize.w > 0 && natSize.h > 0) {
        const normRatio = currentRatio / (natSize.w / natSize.h);
        if (handle === 'n' || handle === 's') {
          w = clamp(h * normRatio, MIN_SIZE, 1);
          left = clamp(orig.x + (orig.w - w) / 2, 0, 1 - w);
          right = left + w;
        } else if (handle === 'e' || handle === 'w') {
          h = clamp(w / normRatio, MIN_SIZE, 1);
          top = clamp(orig.y + (orig.h - h) / 2, 0, 1 - h);
          bottom = top + h;
        } else {
          // Corner handle: derive height from width, clamp cleanly inside bounds
          let nextH = w / normRatio;
          if (handle.includes('n')) {
            if (bottom - nextH < 0) {
              nextH = bottom;
              w = nextH * normRatio;
              if (handle.includes('w')) left = right - w;
              else right = left + w;
            }
            top = bottom - nextH;
          } else {
            if (top + nextH > 1) {
              nextH = 1 - top;
              w = nextH * normRatio;
              if (handle.includes('w')) left = right - w;
              else right = left + w;
            }
            bottom = top + nextH;
          }
          h = bottom - top;
        }
      }

      setCrop({
        x: clamp(left, 0, 1 - MIN_SIZE),
        y: clamp(top, 0, 1 - MIN_SIZE),
        w: clamp(w, MIN_SIZE, 1),
        h: clamp(h, MIN_SIZE, 1),
      });
    },
    [currentRatio, natSize.h, natSize.w],
  );

  const endDrag = () => {
    dragRef.current = null;
  };

  const handleApply = async () => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    setBusy(true);
    try {
      const sx = Math.round(crop.x * img.naturalWidth);
      const sy = Math.round(crop.y * img.naturalHeight);
      const sw = Math.max(16, Math.round(crop.w * img.naturalWidth));
      const sh = Math.max(16, Math.round(crop.h * img.naturalHeight));

      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      const dataUrl = out.toDataURL('image/png');
      onApply({ dataUrl, aspect: sw / sh });
    } finally {
      setBusy(false);
    }
  };

  const outPxW = natSize.w > 0 ? Math.max(1, Math.round(crop.w * natSize.w)) : 0;
  const outPxH = natSize.h > 0 ? Math.max(1, Math.round(crop.h * natSize.h)) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] bg-[#0B0D0F]/96 flex flex-col select-none text-stone-100"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Bar */}
      <div className="h-13 px-3 sm:px-4 bg-[#141719] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-lg bg-white/6 hover:bg-white/12 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-1.5 min-w-0">
            <Crop className="w-4 h-4 text-[#C9A453] shrink-0" />
            <span className="text-sm font-semibold truncate">
              {lang === 'bn' ? 'ছবি ক্রপ করুন' : 'Crop Photo'}
            </span>
          </div>
          {outPxW > 0 && (
            <span className="hidden sm:inline text-[11px] text-stone-400 tabular-nums ml-2">
              {outPxW} × {outPxH} px
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSelectAspect('free')}
            className="h-8 px-2.5 rounded-lg bg-white/6 hover:bg-white/12 text-xs font-medium flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleApply()}
            className="h-8 px-3 rounded-lg bg-[#15573A] hover:bg-[#1B6B48] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'প্রয়োগ করুন' : 'Apply'}</span>
          </button>
        </div>
      </div>

      {/* Interactive Crop Workspace */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center p-5 sm:p-8 overflow-hidden touch-none"
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          ref={stageRef}
          className="relative inline-block max-w-full max-h-full leading-none shadow-2xl"
        >
          <img
            ref={imgRef}
            src={src}
            alt="Crop preview"
            crossOrigin="anonymous"
            draggable={false}
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth && el.naturalHeight) {
                setNatSize({ w: el.naturalWidth, h: el.naturalHeight });
              }
            }}
            className="block max-w-[88vw] max-h-[66vh] w-auto h-auto object-contain pointer-events-none"
          />

          {/* Dimmed Scrim outside crop region */}
          <div
            className="absolute bg-black/62 pointer-events-none"
            style={{ top: 0, left: 0, right: 0, height: `${crop.y * 100}%` }}
          />
          <div
            className="absolute bg-black/62 pointer-events-none"
            style={{ bottom: 0, left: 0, right: 0, height: `${(1 - crop.y - crop.h) * 100}%` }}
          />
          <div
            className="absolute bg-black/62 pointer-events-none"
            style={{
              top: `${crop.y * 100}%`,
              height: `${crop.h * 100}%`,
              left: 0,
              width: `${crop.x * 100}%`,
            }}
          />
          <div
            className="absolute bg-black/62 pointer-events-none"
            style={{
              top: `${crop.y * 100}%`,
              height: `${crop.h * 100}%`,
              right: 0,
              width: `${(1 - crop.x - crop.w) * 100}%`,
            }}
          />

          {/* Draggable Crop Box */}
          <div
            onPointerDown={(e) => beginDrag('move', e)}
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.w * 100}%`,
              height: `${crop.h * 100}%`,
              touchAction: 'none',
            }}
            className="absolute border-2 border-[#C9A453] cursor-move"
          >
            {/* Rule of thirds guides */}
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/30" />
              <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/30" />
              <div className="absolute top-1/3 left-0 right-0 h-px bg-white/30" />
              <div className="absolute top-2/3 left-0 right-0 h-px bg-white/30" />
            </div>

            {/* 4 Corner Handles */}
            {(['nw', 'ne', 'sw', 'se'] as const).map((h) => {
              const posClass =
                h === 'nw'
                  ? '-top-2.5 -left-2.5 cursor-nwse-resize'
                  : h === 'ne'
                    ? '-top-2.5 -right-2.5 cursor-nesw-resize'
                    : h === 'sw'
                      ? '-bottom-2.5 -left-2.5 cursor-nesw-resize'
                      : '-bottom-2.5 -right-2.5 cursor-nwse-resize';
              return (
                <div
                  key={h}
                  onPointerDown={(e) => beginDrag(h, e)}
                  style={{ touchAction: 'none' }}
                  className={`absolute w-6 h-6 flex items-center justify-center ${posClass}`}
                >
                  <div className="w-4 h-4 rounded-full bg-[#FAF7F0] border-2 border-[#15573A] shadow" />
                </div>
              );
            })}

            {/* 4 Edge Midpoint Handles */}
            <div
              onPointerDown={(e) => beginDrag('n', e)}
              style={{ touchAction: 'none' }}
              className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-8 h-3 flex items-center justify-center cursor-ns-resize"
            >
              <div className="w-6 h-1 rounded-full bg-[#FAF7F0]" />
            </div>
            <div
              onPointerDown={(e) => beginDrag('s', e)}
              style={{ touchAction: 'none' }}
              className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-8 h-3 flex items-center justify-center cursor-ns-resize"
            >
              <div className="w-6 h-1 rounded-full bg-[#FAF7F0]" />
            </div>
            <div
              onPointerDown={(e) => beginDrag('w', e)}
              style={{ touchAction: 'none' }}
              className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-3 h-8 flex items-center justify-center cursor-ew-resize"
            >
              <div className="h-6 w-1 rounded-full bg-[#FAF7F0]" />
            </div>
            <div
              onPointerDown={(e) => beginDrag('e', e)}
              style={{ touchAction: 'none' }}
              className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-3 h-8 flex items-center justify-center cursor-ew-resize"
            >
              <div className="h-6 w-1 rounded-full bg-[#FAF7F0]" />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Aspect Ratio Bar */}
      <div className="px-3 py-3 bg-[#141719] border-t border-white/10 flex flex-col items-center gap-2 shrink-0">
        {outPxW > 0 && (
          <div className="sm:hidden text-[11px] text-stone-400 tabular-nums">
            {outPxW} × {outPxH} px
          </div>
        )}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
          {ASPECT_PRESETS.map((p) => {
            const active = aspectId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectAspect(p.id)}
                className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer shrink-0 border transition-colors ${
                  active
                    ? 'bg-[#C9A453] border-[#C9A453] text-[#111315] font-semibold'
                    : 'bg-white/5 border-white/10 text-stone-300 hover:bg-white/10'
                }`}
              >
                {lang === 'bn' ? p.labelBn : p.labelEn}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ImageCropModal;
