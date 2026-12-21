import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Eraser,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  CATALOG_BRAND_SLOGAN,
  CATALOG_LOGO_DARK_URL,
} from '@/lib/catalogExporter';
import {
  BACKDROP_HEX,
  DEFAULT_BG_REMOVE,
  DEFAULT_PHOTO_ADJUSTMENTS,
  PHOTO_PRESETS,
  buildProcessedPhotoCanvas,
  hasNonDefaultAdjustments,
  type BgBackdrop,
  type BgRemoveOptions,
  type PhotoAdjustments,
} from '@/lib/photoEditor';
import { hasNativeMediaBridge, isNativeApp, saveOrShareDataUrl } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';

type LensMode = 'callout' | 'inline';
type StudioTab = 'lens' | 'color' | 'bg';

interface MagnifierLens {
  id: string;
  targetX: number;
  targetY: number;
  lensX: number;
  lensY: number;
  zoom: number;
  radiusPct: number;
  label: string;
  frameId: 'gold' | 'emerald' | 'silver' | 'black';
  showGlass: boolean;
  showHandle: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  initialImageUrl?: string;
  initialTitle?: string;
  companyPhone?: string;
  lang: 'bn' | 'en';
  showToast: (msg: string, opts?: { variant?: 'success' | 'error' | 'info' }) => void;
}

const FRAME_METALS: Record<
  MagnifierLens['frameId'],
  {
    swatch: string;
    hi: string;
    mid: string;
    lo: string;
    solid: string;
    labelBn: string;
    labelEn: string;
  }
> = {
  gold: {
    swatch: '#C99B45',
    hi: '#F3D998',
    mid: '#C7963E',
    lo: '#6D4C14',
    solid: '#B88435',
    labelBn: 'গোল্ড',
    labelEn: 'Gold',
  },
  emerald: {
    swatch: '#0F6237',
    hi: '#329661',
    mid: '#0E5530',
    lo: '#052715',
    solid: '#0D5630',
    labelBn: 'সবুজ',
    labelEn: 'Emerald',
  },
  silver: {
    swatch: '#C6CBD1',
    hi: '#F4F6F8',
    mid: '#ADB4BC',
    lo: '#5A6169',
    solid: '#9CA4AE',
    labelBn: 'সিলভার',
    labelEn: 'Silver',
  },
  black: {
    swatch: '#232528',
    hi: '#595E66',
    mid: '#26292D',
    lo: '#090A0B',
    solid: '#1C1E21',
    labelBn: 'ব্ল্যাক',
    labelEn: 'Black',
  },
};

const QUICK_LABELS = [
  'بدون اسم · BEDOONESSM',
  'Original Saudi Tag',
  'Premium Stitching',
  'Soft Cherry Fabric',
];

const BACKDROP_OPTIONS: Array<{
  id: BgBackdrop;
  labelBn: string;
  labelEn: string;
  preview: string;
}> = [
  { id: 'white', labelBn: 'সাদা', labelEn: 'White', preview: '#FFFFFF' },
  { id: 'cream', labelBn: 'ক্রিম', labelEn: 'Cream', preview: '#FAF5EA' },
  { id: 'gray', labelBn: 'গ্রে', labelEn: 'Gray', preview: '#ECEEEF' },
  { id: 'black', labelBn: 'কালো', labelEn: 'Black', preview: '#0D0E10' },
  { id: 'transparent', labelBn: 'স্বচ্ছ PNG', labelEn: 'No BG', preview: 'checker' },
];

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

async function fetchAsDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return url;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('Failed to load image');
  const blob = await resp.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load error'));
    img.src = src;
  });
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Draws a sculpted realistic magnifying glass handle (ferrule + tapered grip)
 * angled cleanly at 42 degrees from the lower-right rim of the metallic bezel.
 */
function drawRealisticHandle(
  ctx: CanvasRenderingContext2D,
  lx: number,
  ly: number,
  outerRadius: number,
  metal: (typeof FRAME_METALS)[MagnifierLens['frameId']],
) {
  const angle = Math.PI * 0.25; // bottom-right 45°
  const ferruleLen = outerRadius * 0.2;
  const ferruleW = outerRadius * 0.145;
  const gripLen = outerRadius * 0.72;
  const gripWStart = outerRadius * 0.14;
  const gripWEnd = outerRadius * 0.185;

  ctx.save();
  ctx.translate(lx, ly);
  ctx.rotate(angle);

  // Soft directional physical shadow for handle
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
  ctx.shadowBlur = Math.max(10, outerRadius * 0.1);
  ctx.shadowOffsetX = Math.max(2, outerRadius * 0.02);
  ctx.shadowOffsetY = Math.max(5, outerRadius * 0.05);

  // Ferrule collar joining bezel to handle
  const fx = outerRadius - outerRadius * 0.03;
  const fGrad = ctx.createLinearGradient(fx, -ferruleW, fx, ferruleW);
  fGrad.addColorStop(0, metal.hi);
  fGrad.addColorStop(0.45, metal.mid);
  fGrad.addColorStop(1, metal.lo);
  ctx.fillStyle = fGrad;
  drawRoundRect(ctx, fx, -ferruleW / 2, ferruleLen, ferruleW, ferruleW * 0.2);
  ctx.fill();

  // Sculpted obsidian-walnut tapered grip
  const gx = fx + ferruleLen - 2;
  const gGrad = ctx.createLinearGradient(gx, -gripWEnd / 2, gx, gripWEnd / 2);
  gGrad.addColorStop(0, '#464341');
  gGrad.addColorStop(0.28, '#262321');
  gGrad.addColorStop(0.75, '#121110');
  gGrad.addColorStop(1, '#2D2926');

  ctx.beginPath();
  ctx.moveTo(gx, -gripWStart / 2);
  ctx.lineTo(gx + gripLen - gripWEnd * 0.45, -gripWEnd / 2);
  ctx.arc(
    gx + gripLen - gripWEnd * 0.45,
    0,
    gripWEnd / 2,
    -Math.PI / 2,
    Math.PI / 2,
  );
  ctx.lineTo(gx, gripWStart / 2);
  ctx.closePath();
  ctx.fillStyle = gGrad;
  ctx.fill();
  ctx.restore();

  // Crisp metallic collar ring seam
  ctx.fillStyle = metal.hi;
  ctx.globalAlpha = 0.65;
  ctx.fillRect(fx + ferruleLen * 0.18, -ferruleW / 2 + 1, Math.max(2, ferruleLen * 0.12), ferruleW - 2);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = metal.lo;
  ctx.fillRect(fx + ferruleLen - 3, -ferruleW / 2, 3, ferruleW);

  // Subtle satin highlight strip down the rounded grip
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = '#FFFFFF';
  drawRoundRect(
    ctx,
    gx + gripLen * 0.08,
    -gripWStart * 0.32,
    gripLen * 0.72,
    Math.max(2, gripWStart * 0.16),
    4,
  );
  ctx.fill();

  ctx.restore();
}

function renderMagnifiedComposition(params: {
  canvas: HTMLCanvasElement;
  sourceCanvas: HTMLCanvasElement;
  logoImg: HTMLImageElement | null;
  lenses: MagnifierLens[];
  activeLensId: string | null;
  mode: LensMode;
  showBrandBar: boolean;
  showConnector: boolean;
  companyPhone?: string;
  transparentBackdrop: boolean;
  highlightActive: boolean;
  magnifierEnabled: boolean;
}) {
  const {
    canvas,
    sourceCanvas,
    logoImg,
    lenses,
    activeLensId,
    mode,
    showBrandBar,
    showConnector,
    companyPhone,
    transparentBackdrop,
    highlightActive,
    magnifierEnabled,
  } = params;

  const photoW = sourceCanvas.width || 1000;
  const photoH = sourceCanvas.height || 1000;
  const footerH = showBrandBar ? Math.max(40, Math.round(photoW * 0.048)) : 0;

  if (canvas.width !== photoW || canvas.height !== photoH + footerH) {
    canvas.width = photoW;
    canvas.height = photoH + footerH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Base processed image (background removal + tone/deep-black + sharpness already baked!)
  if (!transparentBackdrop) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, photoW, photoH);
  }
  ctx.drawImage(sourceCanvas, 0, 0, photoW, photoH);

  const minDim = Math.min(photoW, photoH);
  const fontFamily =
    "'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  const listToDraw = magnifierEnabled ? lenses : [];
  for (const lens of listToDraw) {
    const isActive = highlightActive && lens.id === activeLensId;
    const metal = FRAME_METALS[lens.frameId] || FRAME_METALS.gold;
    const tx = clamp(lens.targetX, 0.01, 0.99) * photoW;
    const ty = clamp(lens.targetY, 0.01, 0.99) * photoH;
    const lx = mode === 'inline' ? tx : clamp(lens.lensX, 0.06, 0.94) * photoW;
    const ly = mode === 'inline' ? ty : clamp(lens.lensY, 0.06, 0.94) * photoH;
    const radius = clamp(lens.radiusPct, 0.1, 0.28) * minDim;
    const bezelW = Math.max(7, Math.round(radius * 0.072));
    const outerR = radius + bezelW;

    // 1. Clean precision callout pointer & target reticle (ZERO thick white chalk halo!)
    if (mode === 'callout') {
      const targetR = Math.max(11, Math.round(minDim * 0.025));
      if (showConnector) {
        const dx = lx - tx;
        const dy = ly - ty;
        const dist = Math.hypot(dx, dy);
        if (dist > outerR + targetR * 0.5) {
          const ux = dx / dist;
          const uy = dy / dist;
          const x1 = tx + ux * targetR;
          const y1 = ty + uy * targetR;
          const x2 = lx - ux * (outerR - 1);
          const y2 = ly - uy * (outerR - 1);

          ctx.save();
          ctx.lineCap = 'round';
          // Subtle crisp dark shadow only (never white glow!)
          ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
          ctx.shadowBlur = 4;
          ctx.strokeStyle = metal.solid;
          ctx.lineWidth = Math.max(2.5, Math.round(bezelW * 0.3));
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Precision target ring directly around the inspected detail
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(tx, ty, targetR, 0, Math.PI * 2);
      ctx.strokeStyle = metal.hi;
      ctx.lineWidth = Math.max(2.5, Math.round(targetR * 0.14));
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(tx, ty, targetR * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = metal.solid;
      ctx.fill();
    }

    // 2. Sculpted realistic handle behind bezel rim
    if (lens.showHandle) {
      drawRealisticHandle(ctx, lx, ly, outerR, metal);
    }

    // 3. Natural dark optical drop shadow underneath the metallic frame (NO white backing fill!)
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.40)';
    ctx.shadowBlur = Math.max(20, Math.round(radius * 0.22));
    ctx.shadowOffsetX = Math.max(3, Math.round(radius * 0.03));
    ctx.shadowOffsetY = Math.max(10, Math.round(radius * 0.1));
    ctx.beginPath();
    ctx.arc(lx, ly, outerR, 0, Math.PI * 2);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.restore();

    // 4. Crisp zoomed image sampled directly from processed canvas (with BG removal & deep black!)
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, radius, 0, Math.PI * 2);
    ctx.clip();

    // Fill behind transparent areas cleanly if BG removal is transparent
    if (!transparentBackdrop) {
      ctx.fillStyle = '#151515';
      ctx.fillRect(lx - radius, ly - radius, radius * 2, radius * 2);
    } else {
      ctx.clearRect(lx - radius, ly - radius, radius * 2, radius * 2);
    }

    const srcCenterX = clamp(lens.targetX, 0, 1) * photoW;
    const srcCenterY = clamp(lens.targetY, 0, 1) * photoH;
    const srcHalfW = radius / lens.zoom;
    const srcHalfH = radius / lens.zoom;

    ctx.drawImage(
      sourceCanvas,
      srcCenterX - srcHalfW,
      srcCenterY - srcHalfH,
      srcHalfW * 2,
      srcHalfH * 2,
      lx - radius,
      ly - radius,
      radius * 2,
      radius * 2,
    );

    // Subtle real-lens glass depth vignette strictly along the outer rim (center stays 100% clear!)
    if (lens.showGlass) {
      const edgeVig = ctx.createRadialGradient(lx, ly, radius * 0.68, lx, ly, radius);
      edgeVig.addColorStop(0, 'rgba(0,0,0,0)');
      edgeVig.addColorStop(0.84, 'rgba(0,0,0,0.06)');
      edgeVig.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = edgeVig;
      ctx.fillRect(lx - radius, ly - radius, radius * 2, radius * 2);

      // Sharp realistic curved window reflection strictly hugging upper-left rim
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, radius * 0.88, Math.PI * 1.08, Math.PI * 1.48);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = Math.max(3, Math.round(radius * 0.045));
      ctx.lineCap = 'round';
      ctx.stroke();

      // Tiny crisp secondary highlight dot on upper-left edge
      ctx.beginPath();
      ctx.arc(
        lx + Math.cos(Math.PI * 1.56) * radius * 0.88,
        ly + Math.sin(Math.PI * 1.56) * radius * 0.88,
        Math.max(2, radius * 0.022),
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 5. Machined 3D metallic bezel ring (outer bevel + main brushed band + recessed dark lip)
    const rimGrad = ctx.createLinearGradient(
      lx - outerR * 0.72,
      ly - outerR * 0.72,
      lx + outerR * 0.72,
      ly + outerR * 0.72,
    );
    rimGrad.addColorStop(0, metal.hi);
    rimGrad.addColorStop(0.32, metal.mid);
    rimGrad.addColorStop(0.68, metal.lo);
    rimGrad.addColorStop(1, metal.hi);

    // Main metallic ring drawn as even-odd annulus so center stays strictly transparent/sharp
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, outerR, 0, Math.PI * 2);
    ctx.arc(lx, ly, radius, 0, Math.PI * 2, true);
    ctx.fillStyle = rimGrad;
    ctx.fill('evenodd');

    // Crisp outer chamfer hairline
    ctx.beginPath();
    ctx.arc(lx, ly, outerR - 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Subtle recessed dark inner optical gasket separating metal from glass
    ctx.beginPath();
    ctx.arc(lx, ly, radius + 1, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.48)';
    ctx.lineWidth = Math.max(2, Math.round(bezelW * 0.22));
    ctx.stroke();
    ctx.restore();

    if (isActive) {
      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.arc(lx, ly, outerR + 7, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(20, 69, 48, 0.72)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // 6. Optional sleek caption pill beneath lens (NO white shadow!)
    const cleanLabel = lens.label.trim();
    if (cleanLabel) {
      const fontSize = Math.max(15, Math.round(radius * 0.132));
      ctx.font = `700 ${fontSize}px ${fontFamily}`;
      const maxTextW = Math.max(radius * 2.1, photoW * 0.42);
      const measured = ctx.measureText(cleanLabel).width;
      const pillPadX = Math.round(fontSize * 0.9);
      const pillW = Math.min(maxTextW, measured + pillPadX * 2);
      const pillH = Math.round(fontSize * 1.95);
      const pillX = clamp(lx - pillW / 2, 12, photoW - pillW - 12);
      const preferBelow = ly + outerR + 12 + pillH <= photoH - 8;
      const pillY = preferBelow
        ? ly + outerR + 12
        : Math.max(8, ly - outerR - 12 - pillH);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.3)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      drawRoundRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = '#0F1512';
      ctx.fill();
      ctx.restore();

      drawRoundRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
      ctx.strokeStyle = metal.solid;
      ctx.lineWidth = Math.max(1.5, Math.round(fontSize * 0.085));
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cleanLabel, pillX + pillW / 2, pillY + pillH / 2 + 1, pillW - pillPadX);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    }
  }

  // 7. Optional sleek SheVeils brand footer strip
  if (showBrandBar && footerH > 0) {
    const barY = photoH;
    ctx.fillStyle = '#FAF8F4';
    ctx.fillRect(0, barY, photoW, footerH);
    ctx.fillStyle = '#E4DBC9';
    ctx.fillRect(0, barY, photoW, Math.max(1.5, Math.round(footerH * 0.03)));

    const padX = Math.round(photoW * 0.032);
    if (logoImg) {
      const lr = (logoImg.naturalWidth || 1) / (logoImg.naturalHeight || 1);
      const lh = Math.round(footerH * 0.62);
      const lw = Math.round(lh * lr);
      ctx.drawImage(logoImg, padX, barY + Math.round((footerH - lh) / 2), lw, lh);
    } else {
      ctx.font = `800 ${Math.round(footerH * 0.42)}px ${fontFamily}`;
      ctx.fillStyle = '#0B522D';
      ctx.textBaseline = 'middle';
      ctx.fillText('SheVeils', padX, barY + footerH / 2);
    }

    const rightTxt = companyPhone
      ? `${companyPhone}  ·  ${CATALOG_BRAND_SLOGAN}`
      : CATALOG_BRAND_SLOGAN;
    ctx.font = `600 ${Math.max(13, Math.round(footerH * 0.3))}px ${fontFamily}`;
    ctx.fillStyle = '#4B463E';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(rightTxt, photoW - padX, barY + footerH / 2, photoW * 0.62);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }
}

export default function PhotoMagnifierModal({
  open,
  onClose,
  initialImageUrl,
  initialTitle,
  companyPhone,
  lang,
  showToast,
}: Props) {
  const isBn = lang === 'bn';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoRef = useRef<HTMLImageElement | null>(null);
  const processedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadingImg, setLoadingImg] = useState(false);
  const [exporting, setExporting] = useState<'dl' | 'share' | null>(null);
  const [photoTitle, setPhotoTitle] = useState(initialTitle || 'SheVeils-Detail');

  const [studioTab, setStudioTab] = useState<StudioTab>('lens');
  const [magnifierEnabled, setMagnifierEnabled] = useState(true);
  const [mode, setMode] = useState<LensMode>('inline');
  const [showConnector, setShowConnector] = useState(false);
  const [showBrandBar, setShowBrandBar] = useState(true);

  const [adjustments, setAdjustments] = useState<PhotoAdjustments>({
    ...DEFAULT_PHOTO_ADJUSTMENTS,
  });
  const [bgRemove, setBgRemove] = useState<BgRemoveOptions>({
    ...DEFAULT_BG_REMOVE,
  });
  const [activePresetId, setActivePresetId] = useState<string>('original');
  const [processTick, setProcessTick] = useState(0);

  const [lenses, setLenses] = useState<MagnifierLens[]>([
    {
      id: 'lens-1',
      targetX: 0.635,
      targetY: 0.285,
      lensX: 0.635,
      lensY: 0.285,
      zoom: 2.8,
      radiusPct: 0.175,
      label: '',
      frameId: 'gold',
      showGlass: true,
      showHandle: true,
    },
  ]);
  const [activeLensId, setActiveLensId] = useState<string>('lens-1');

  const dragRef = useRef<{
    lensId: string;
    part: 'lens' | 'target';
    pointerId: number;
  } | null>(null);

  const activeLens = lenses.find((l) => l.id === activeLensId) || lenses[0];
  const isTransparent = bgRemove.enabled && bgRemove.backdrop === 'transparent';

  useEffect(() => {
    if (!open || logoRef.current) return;
    let alive = true;
    fetchAsDataUrl(CATALOG_LOGO_DARK_URL)
      .then((u) => loadImage(u))
      .then((img) => {
        if (alive) logoRef.current = img;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setPhotoTitle(initialTitle || 'SheVeils-Detail');
    if (!initialImageUrl) {
      setLoadedImg(null);
      return;
    }
    let alive = true;
    setLoadingImg(true);
    fetchAsDataUrl(initialImageUrl)
      .catch(() => initialImageUrl)
      .then((src) => loadImage(src))
      .then((img) => {
        if (alive) setLoadedImg(img);
      })
      .catch(() => {
        if (alive) {
          setLoadedImg(null);
          showToast(isBn ? 'ছবি লোড করা যায়নি' : 'Could not load image', { variant: 'error' });
        }
      })
      .finally(() => {
        if (alive) setLoadingImg(false);
      });
    return () => {
      alive = false;
    };
  }, [open, initialImageUrl, initialTitle, isBn, showToast]);

  // Rebuild cached processed image ONLY when source photo, BG removal, or color sliders change
  useEffect(() => {
    if (!open || !loadedImg) {
      processedCanvasRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      processedCanvasRef.current = buildProcessedPhotoCanvas({
        img: loadedImg,
        maxEdge: 1100,
        adjustments,
        bgRemove,
      });
      setProcessTick((t) => t + 1);
    }, 16);
    return () => window.clearTimeout(timer);
  }, [open, loadedImg, adjustments, bgRemove]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const src = processedCanvasRef.current;
    if (!canvas || !src) return;
    renderMagnifiedComposition({
      canvas,
      sourceCanvas: src,
      logoImg: logoRef.current,
      lenses,
      activeLensId,
      mode,
      showBrandBar: isTransparent ? false : showBrandBar,
      showConnector,
      companyPhone,
      transparentBackdrop: isTransparent,
      highlightActive: true,
      magnifierEnabled,
    });
  }, [lenses, activeLensId, mode, showBrandBar, showConnector, companyPhone, isTransparent, magnifierEnabled, processTick]);

  useEffect(() => {
    if (!open || !processedCanvasRef.current) return;
    const raf = requestAnimationFrame(redraw);
    return () => cancelAnimationFrame(raf);
  }, [open, redraw]);

  const handleUploadCustomImage = (file: File) => {
    if (!file) return;
    setLoadingImg(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || '');
        const img = await loadImage(dataUrl);
        setLoadedImg(img);
        const cleanName = file.name.replace(/\.[^.]+$/, '') || 'SheVeils-Detail';
        setPhotoTitle(cleanName);
        triggerHaptic('success');
      } catch {
        showToast(isBn ? 'ছবি পড়া যায়নি' : 'Could not read image', { variant: 'error' });
      } finally {
        setLoadingImg(false);
      }
    };
    reader.onerror = () => {
      setLoadingImg(false);
      showToast(isBn ? 'ছবি পড়া যায়নি' : 'Could not read image', { variant: 'error' });
    };
    reader.readAsDataURL(file);
  };

  const updateActiveLens = (patch: Partial<MagnifierLens>) => {
    setLenses((prev) =>
      prev.map((l) => (l.id === activeLens.id ? { ...l, ...patch } : l)),
    );
  };

  const handleAddLens = () => {
    if (lenses.length >= 3) {
      showToast(isBn ? 'সর্বোচ্চ ৩টি লেন্স যোগ করা যাবে' : 'Maximum 3 lenses allowed', {
        variant: 'info',
      });
      return;
    }
    const id = `lens-${Date.now()}`;
    const offset = lenses.length * 0.2;
    const nextLens: MagnifierLens = {
      id,
      targetX: clamp(0.45 + offset * 0.35, 0.15, 0.85),
      targetY: clamp(0.48 + (lenses.length % 2 === 0 ? -0.1 : 0.12), 0.15, 0.85),
      lensX: clamp(0.76 - (lenses.length === 2 ? 0.52 : 0), 0.2, 0.8),
      lensY: clamp(0.24 + lenses.length * 0.22, 0.2, 0.78),
      zoom: 3.0,
      radiusPct: 0.15,
      label: '',
      frameId: lenses[0]?.frameId || 'gold',
      showGlass: true,
      showHandle: lenses[0]?.showHandle ?? true,
    };
    setLenses((prev) => [...prev, nextLens]);
    setActiveLensId(id);
    triggerHaptic('light');
  };

  const handleRemoveActiveLens = () => {
    if (lenses.length <= 1) return;
    const next = lenses.filter((l) => l.id !== activeLens.id);
    setLenses(next);
    setActiveLensId(next[0].id);
  };

  const getNormalizedPhotoPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !processedCanvasRef.current) return null;
    const rect = canvas.getBoundingClientRect();
    const footerPx = showBrandBar ? Math.max(40, Math.round(canvas.width * 0.048)) : 0;
    const actualPhotoFrac = canvas.height > 0 ? (canvas.height - footerPx) / canvas.height : 1;
    const photoDisplayH = rect.height * actualPhotoFrac;
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0.02, 0.98);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, photoDisplayH), 0.02, 0.98);
    return { nx, ny, displayW: rect.width, displayH: photoDisplayH };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!magnifierEnabled) return;
    const pt = getNormalizedPhotoPoint(e);
    if (!pt || !canvasRef.current) return;

    const minDisplay = Math.min(pt.displayW, pt.displayH);
    const rect = canvasRef.current.getBoundingClientRect();

    for (let i = lenses.length - 1; i >= 0; i--) {
      const l = lenses[i];
      const lcx = (mode === 'inline' ? l.targetX : l.lensX) * pt.displayW;
      const lcy = (mode === 'inline' ? l.targetY : l.lensY) * pt.displayH;
      const rPx = l.radiusPct * minDisplay + 14;
      const dLens = Math.hypot(e.clientX - (rect.left + lcx), e.clientY - (rect.top + lcy));

      if (dLens <= rPx) {
        setActiveLensId(l.id);
        dragRef.current = {
          lensId: l.id,
          part: mode === 'inline' ? 'target' : 'lens',
          pointerId: e.pointerId,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      if (mode === 'callout') {
        const tcx = l.targetX * pt.displayW;
        const tcy = l.targetY * pt.displayH;
        const dTarget = Math.hypot(e.clientX - (rect.left + tcx), e.clientY - (rect.top + tcy));
        if (dTarget <= Math.max(30, minDisplay * 0.065)) {
          setActiveLensId(l.id);
          dragRef.current = {
            lensId: l.id,
            part: 'target',
            pointerId: e.pointerId,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    setLenses((prev) =>
      prev.map((l) =>
        l.id === activeLens.id
          ? mode === 'inline'
            ? { ...l, targetX: pt.nx, targetY: pt.ny, lensX: pt.nx, lensY: pt.ny }
            : { ...l, targetX: pt.nx, targetY: pt.ny }
          : l,
      ),
    );
    dragRef.current = {
      lensId: activeLens.id,
      part: 'target',
      pointerId: e.pointerId,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const pt = getNormalizedPhotoPoint(e);
    if (!pt) return;

    setLenses((prev) =>
      prev.map((l) => {
        if (l.id !== drag.lensId) return l;
        if (drag.part === 'lens') return { ...l, lensX: pt.nx, lensY: pt.ny };
        if (mode === 'inline') {
          return { ...l, targetX: pt.nx, targetY: pt.ny, lensX: pt.nx, lensY: pt.ny };
        }
        return { ...l, targetX: pt.nx, targetY: pt.ny };
      }),
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleExport = async (preferShare: boolean) => {
    if (!loadedImg || exporting) return;
    setExporting(preferShare ? 'share' : 'dl');
    try {
      const maxNative = Math.max(loadedImg.naturalWidth || 1600, loadedImg.naturalHeight || 1600);
      const exportMaxEdge = Math.min(3200, Math.max(2400, maxNative));
      const hiResSource = buildProcessedPhotoCanvas({
        img: loadedImg,
        maxEdge: exportMaxEdge,
        adjustments,
        bgRemove,
      });

      const exportCanvas = document.createElement('canvas');
      renderMagnifiedComposition({
        canvas: exportCanvas,
        sourceCanvas: hiResSource,
        logoImg: logoRef.current,
        lenses,
        activeLensId: null,
        mode,
        showBrandBar: isTransparent ? false : showBrandBar,
        showConnector,
        companyPhone,
        transparentBackdrop: isTransparent,
        highlightActive: false,
        magnifierEnabled,
      });

      const dataUrl = exportCanvas.toDataURL('image/png', 1.0);
      const safeTitle = photoTitle.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '') || 'Detail';
      const fileName = `SheVeils-Zoom-${safeTitle}.png`;

      const res = await saveOrShareDataUrl({
        dataUrl,
        fileName,
        mimeType: 'image/png',
        shareTitle: fileName.replace(/\.png$/i, ''),
        preferShare,
      });

      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? isBn
            ? 'জুম ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Zoom image ready to share'
          : isNativeApp()
            ? hasNativeMediaBridge()
              ? isBn
                ? 'ছবি ফোনের গ্যালারিতে (SheVeils অ্যালবামে) সেভ হয়েছে'
                : 'Saved to Gallery (SheVeils album)'
              : isBn
                ? 'ছবি ফোনের SheVeils ফোল্ডারে সেভ হয়েছে'
                : 'Saved to SheVeils folder'
            : isBn
              ? `${fileName} ডাউনলোড হয়েছে`
              : `Downloaded ${fileName}`,
      );
    } catch (err) {
      showToast(
        (err as Error)?.message || (isBn ? 'এক্সপোর্ট ব্যর্থ হয়েছে' : 'Export failed'),
        { variant: 'error' },
      );
    } finally {
      setExporting(null);
    }
  };

  if (!open) return null;

  const adjustedActive = hasNonDefaultAdjustments(adjustments);

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#FAF7F1] dark:bg-[#16191D] sm:rounded-2xl rounded-t-2xl max-h-[95dvh] flex flex-col overflow-hidden shadow-2xl border border-[#DFD5C3]/70 dark:border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#144530] text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ZoomIn className="w-4 h-4 text-[#E6C37A] shrink-0" />
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold leading-tight truncate">
                {isBn ? 'ম্যাগনিফায়ার ও ফটো স্টুডিও' : 'Magnifier & Photo Studio'}
              </div>
              <div className="text-[10.5px] text-white/80 truncate">
                {isBn
                  ? 'জুম লেন্স, ব্যাকগ্রাউন্ড রিমুভ ও কালার এডিটিং'
                  : 'Zoom loupe, background removal & color tuning'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <label className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{isBn ? 'অন্য ছবি' : 'Photo'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleUploadCustomImage(f);
                }}
              />
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
          {/* Interactive Live Canvas */}
          <div
            className="relative rounded-xl overflow-hidden border border-[#DDD3C1] dark:border-white/10 flex items-center justify-center min-h-[240px]"
            style={
              isTransparent
                ? {
                    backgroundColor: '#e9e9e9',
                    backgroundImage:
                      'linear-gradient(45deg, #d3d3d3 25%, transparent 25%), linear-gradient(-45deg, #d3d3d3 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d3d3d3 75%), linear-gradient(-45deg, transparent 75%, #d3d3d3 75%)',
                    backgroundSize: '18px 18px',
                    backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
                  }
                : { backgroundColor: '#ECE6DA' }
            }
          >
            {loadingImg ? (
              <div className="py-16 flex flex-col items-center gap-2 text-[#5C564D] text-xs">
                <Loader2 className="w-6 h-6 animate-spin text-[#144530]" />
                <span>{isBn ? 'HD ছবি লোড হচ্ছে...' : 'Loading HD photo...'}</span>
              </div>
            ) : !loadedImg ? (
              <label className="py-14 px-6 flex flex-col items-center gap-2.5 text-center cursor-pointer">
                <div className="w-12 h-12 rounded-2xl bg-[#144530]/10 text-[#144530] flex items-center justify-center">
                  <ImagePlus className="w-6 h-6" />
                </div>
                <div className="text-sm font-bold text-[#1A1916]">
                  {isBn ? 'একটি ছবি সিলেক্ট করুন' : 'Select a photo to edit'}
                </div>
                <div className="text-[11px] text-[#6B6458]">
                  {isBn
                    ? 'নিকাবের ডানপাশের লেখা, ব্যাকগ্রাউন্ড রিমুভ ও ডিপ ব্ল্যাক করুন'
                    : 'Zoom tags, remove background & deepen blacks cleanly'}
                </div>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleUploadCustomImage(f);
                  }}
                />
              </label>
            ) : (
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`max-w-full max-h-[48dvh] w-auto h-auto mx-auto touch-none select-none block ${
                  magnifierEnabled ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
                }`}
              />
            )}
          </div>

          {loadedImg && (
            <>
              {/* Clean 3-Tab Studio Switcher + 1-Tap Magnifier ON/OFF Toggle */}
              <div className="flex items-center gap-1.5">
                <div className="flex-1 grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#EAE3D5] dark:bg-white/10">
                  <button
                    type="button"
                    onClick={() => setStudioTab('lens')}
                    className={`h-8 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition ${
                      studioTab === 'lens'
                        ? 'bg-[#144530] text-white shadow-sm'
                        : 'text-[#4C463D] dark:text-white/75'
                    }`}
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>{isBn ? 'লেন্স' : 'Lens'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudioTab('color')}
                    className={`h-8 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition ${
                      studioTab === 'color'
                        ? 'bg-[#144530] text-white shadow-sm'
                        : 'text-[#4C463D] dark:text-white/75'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>
                      {isBn ? 'কালার' : 'Color'}
                      {adjustedActive ? ' •' : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudioTab('bg')}
                    className={`h-8 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition ${
                      studioTab === 'bg'
                        ? 'bg-[#144530] text-white shadow-sm'
                        : 'text-[#4C463D] dark:text-white/75'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>
                      {isBn ? 'ব্যাকগ্রাউন্ড' : 'BG'}
                      {bgRemove.enabled ? ' •' : ''}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMagnifierEnabled((v) => !v);
                    triggerHaptic('light');
                  }}
                  title={
                    isBn
                      ? 'ম্যাগনিফায়িং গ্লাস চালু / বন্ধ করুন'
                      : 'Toggle magnifying glass ON/OFF'
                  }
                  className={`h-10 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition ${
                    magnifierEnabled
                      ? 'bg-[#B88435] text-white border-[#B88435]'
                      : 'bg-white dark:bg-white/5 text-[#5C564D] dark:text-white/70 border-[#D8CEBC] dark:border-white/15'
                  }`}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>
                    {magnifierEnabled
                      ? isBn
                        ? 'গ্লাস ON'
                        : 'ON'
                      : isBn
                        ? 'গ্লাস OFF'
                        : 'OFF'}
                  </span>
                </button>
              </div>

              {/* TAB 1: LENS CONTROLS */}
              {studioTab === 'lens' && (
                <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg p-0.5 bg-[#F0EAE0] dark:bg-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          setMagnifierEnabled(true);
                          setMode('inline');
                        }}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-bold cursor-pointer ${
                          mode === 'inline'
                            ? 'bg-[#144530] text-white'
                            : 'text-[#524C43] dark:text-white/70'
                        }`}
                      >
                        {isBn ? 'সরাসরি গ্লাস' : 'Direct Glass'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMagnifierEnabled(true);
                          setMode('callout');
                          setShowConnector(true);
                        }}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-bold cursor-pointer ${
                          mode === 'callout'
                            ? 'bg-[#144530] text-white'
                            : 'text-[#524C43] dark:text-white/70'
                        }`}
                      >
                        {isBn ? 'কলআউট' : 'Callout'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1 flex-wrap">
                      {lenses.map((l, idx) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setActiveLensId(l.id)}
                          className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer border ${
                            l.id === activeLens.id
                              ? 'bg-[#B88435] text-white border-[#B88435]'
                              : 'bg-white dark:bg-white/5 text-[#3A3630] dark:text-white/80 border-[#DDD3C1] dark:border-white/10'
                          }`}
                        >
                          {isBn ? `লেন্স ${idx + 1}` : `L${idx + 1}`}
                        </button>
                      ))}
                      {lenses.length < 3 && (
                        <button
                          type="button"
                          onClick={handleAddLens}
                          className="h-7 px-2 rounded-lg text-[11px] font-semibold bg-[#144530]/10 text-[#144530] dark:text-emerald-300 inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {lenses.length > 1 && (
                        <button
                          type="button"
                          onClick={handleRemoveActiveLens}
                          aria-label={isBn ? 'লেন্স মুছুন' : 'Remove lens'}
                          className="h-7 w-7 rounded-lg bg-red-500/10 text-red-600 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                        <span>{isBn ? 'জুম পাওয়ার' : 'Zoom Power'}</span>
                        <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                          {activeLens.zoom.toFixed(1)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1.5}
                        max={6}
                        step={0.1}
                        value={activeLens.zoom}
                        onChange={(e) => updateActiveLens({ zoom: Number(e.target.value) })}
                        className="w-full accent-[#144530]"
                      />
                    </label>

                    <label className="space-y-1 block">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                        <span>{isBn ? 'লেন্সের সাইজ' : 'Lens Size'}</span>
                        <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                          {Math.round(activeLens.radiusPct * 200)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={0.25}
                        step={0.005}
                        value={activeLens.radiusPct}
                        onChange={(e) => updateActiveLens({ radiusPct: Number(e.target.value) })}
                        className="w-full accent-[#144530]"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold text-[#5C564D] dark:text-white/70 mr-0.5">
                        {isBn ? 'মেটাল:' : 'Metal:'}
                      </span>
                      {(Object.keys(FRAME_METALS) as Array<MagnifierLens['frameId']>).map((fid) => {
                        const fm = FRAME_METALS[fid];
                        const active = activeLens.frameId === fid;
                        return (
                          <button
                            key={fid}
                            type="button"
                            onClick={() => updateActiveLens({ frameId: fid })}
                            title={isBn ? fm.labelBn : fm.labelEn}
                            style={{ backgroundColor: fm.swatch }}
                            className={`w-6 h-6 rounded-full cursor-pointer border-2 transition ${
                              active
                                ? 'border-[#144530] scale-110 ring-2 ring-[#B88435]/50'
                                : 'border-[#CFC5B2]'
                            }`}
                          />
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2.5 text-[11px] font-semibold text-[#3C3730] dark:text-white/80 flex-wrap">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeLens.showHandle}
                          onChange={(e) => updateActiveLens({ showHandle: e.target.checked })}
                          className="accent-[#144530]"
                        />
                        <span>{isBn ? 'হ্যান্ডেল' : 'Handle'}</span>
                      </label>
                      {mode === 'callout' && (
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={showConnector}
                            onChange={(e) => setShowConnector(e.target.checked)}
                            className="accent-[#144530]"
                          />
                          <span>{isBn ? 'লাইন' : 'Line'}</span>
                        </label>
                      )}
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeLens.showGlass}
                          onChange={(e) => updateActiveLens({ showGlass: e.target.checked })}
                          className="accent-[#144530]"
                        />
                        <span>{isBn ? 'গ্লাস' : 'Glass'}</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showBrandBar}
                          onChange={(e) => setShowBrandBar(e.target.checked)}
                          className="accent-[#144530]"
                        />
                        <span>{isBn ? 'লোগো বার' : 'Logo bar'}</span>
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={activeLens.label}
                      onChange={(e) => updateActiveLens({ label: e.target.value })}
                      placeholder={
                        isBn
                          ? 'লেন্সের নিচে ক্যাপশন (ঐচ্ছিক), যেমন: بدون اسم · BEDOONESSM'
                          : 'Optional label under lens (e.g. بدون اسم · BEDOONESSM)'
                      }
                      className="w-full h-8 px-3 rounded-lg bg-[#F7F3EB] dark:bg-white/10 border border-[#DFD5C3] dark:border-white/10 text-[11.5px] text-[#1A1916] dark:text-white outline-none focus:border-[#144530]"
                    />
                    <div className="flex flex-wrap gap-1">
                      {QUICK_LABELS.map((txt) => (
                        <button
                          key={txt}
                          type="button"
                          onClick={() => updateActiveLens({ label: txt })}
                          className="px-2 py-0.5 rounded-md bg-[#F2ECE0] dark:bg-white/10 hover:bg-[#E5DCCB] text-[10.5px] font-semibold text-[#474137] dark:text-white/80 cursor-pointer"
                        >
                          {txt}
                        </button>
                      ))}
                      {activeLens.label && (
                        <button
                          type="button"
                          onClick={() => updateActiveLens({ label: '' })}
                          className="px-2 py-0.5 rounded-md bg-red-500/10 text-[10.5px] font-semibold text-red-600 cursor-pointer"
                        >
                          {isBn ? 'মুছুন' : 'Clear'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: COLOR & TONE ADJUSTMENTS (DEEP BLACK, CONTRAST, CLARITY) */}
              {studioTab === 'color' && (
                <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap gap-1.5">
                      {PHOTO_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setAdjustments({ ...p.adjustments });
                            setActivePresetId(p.id);
                          }}
                          className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer border transition ${
                            activePresetId === p.id
                              ? 'bg-[#144530] text-white border-[#144530]'
                              : 'bg-[#F7F3EB] dark:bg-white/5 text-[#3C3730] dark:text-white/80 border-[#DDD3C1] dark:border-white/10'
                          }`}
                        >
                          {isBn ? p.labelBn : p.labelEn}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustments({ ...DEFAULT_PHOTO_ADJUSTMENTS });
                        setActivePresetId('original');
                      }}
                      className="h-7 px-2 rounded-lg bg-[#F2ECE0] dark:bg-white/10 text-[#5C564D] dark:text-white/80 text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{isBn ? 'রিসেট' : 'Reset'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                    <label className="space-y-0.5 block">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#141311] dark:text-white">
                        <span>{isBn ? 'ডিপ ব্ল্যাক (আরও কালো)' : 'Deep Black'}</span>
                        <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                          {adjustments.blacks > 0 ? `+${adjustments.blacks}` : adjustments.blacks}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-40}
                        max={100}
                        value={adjustments.blacks}
                        onChange={(e) => {
                          setActivePresetId('custom');
                          setAdjustments((a) => ({ ...a, blacks: Number(e.target.value) }));
                        }}
                        className="w-full accent-[#141311]"
                      />
                    </label>

                    <label className="space-y-0.5 block">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                        <span>{isBn ? 'শার্পনেস (লেখা স্পষ্ট)' : 'Sharpness'}</span>
                        <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                          {adjustments.sharpness}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={adjustments.sharpness}
                        onChange={(e) => {
                          setActivePresetId('custom');
                          setAdjustments((a) => ({ ...a, sharpness: Number(e.target.value) }));
                        }}
                        className="w-full accent-[#144530]"
                      />
                    </label>

                    <label className="space-y-0.5 block">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                        <span>{isBn ? 'কনট্রাস্ট' : 'Contrast'}</span>
                        <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                          {adjustments.contrast > 0
                            ? `+${adjustments.contrast}`
                            : adjustments.contrast}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-50}
                        max={80}
                        value={adjustments.contrast}
                        onChange={(e) => {
                          setActivePresetId('custom');
                          setAdjustments((a) => ({ ...a, contrast: Number(e.target.value) }));
                        }}
                        className="w-full accent-[#144530]"
                      />
                    </label>

                    <label className="space-y-0.5 block">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                        <span>{isBn ? 'ব্রাইটনেস' : 'Brightness'}</span>
                        <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                          {adjustments.brightness > 0
                            ? `+${adjustments.brightness}`
                            : adjustments.brightness}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-60}
                        max={60}
                        value={adjustments.brightness}
                        onChange={(e) => {
                          setActivePresetId('custom');
                          setAdjustments((a) => ({ ...a, brightness: Number(e.target.value) }));
                        }}
                        className="w-full accent-[#144530]"
                      />
                    </label>

                    <label className="space-y-0.5 block sm:col-span-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                        <span>{isBn ? 'স্যাচুরেশন (রঙের গাঢ়ত্ব)' : 'Saturation'}</span>
                        <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                          {adjustments.saturation > 0
                            ? `+${adjustments.saturation}`
                            : adjustments.saturation}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-100}
                        max={80}
                        value={adjustments.saturation}
                        onChange={(e) => {
                          setActivePresetId('custom');
                          setAdjustments((a) => ({ ...a, saturation: Number(e.target.value) }));
                        }}
                        className="w-full accent-[#144530]"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* TAB 3: BACKGROUND REMOVAL & STUDIO BACKDROP */}
              {studioTab === 'bg' && (
                <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-bold text-[#1A1916] dark:text-white">
                        {isBn ? 'ব্যাকগ্রাউন্ড রিমুভ' : 'Remove Background'}
                      </div>
                      <div className="text-[10.5px] text-[#6B6458] dark:text-white/60">
                        {isBn
                          ? 'স্বয়ংক্রিয়ভাবে এক রঙের ব্যাকগ্রাউন্ড সরিয়ে নতুন স্টুডিও কালার দিন'
                          : 'Cleanly removes studio backdrops with smooth fabric edges'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setBgRemove((b) => ({ ...b, enabled: !b.enabled }))
                      }
                      className={`h-8 px-3 rounded-lg text-[11.5px] font-bold cursor-pointer transition shrink-0 ${
                        bgRemove.enabled
                          ? 'bg-[#144530] text-white'
                          : 'bg-[#EAE3D5] text-[#4C463D]'
                      }`}
                    >
                      {bgRemove.enabled
                        ? isBn
                          ? 'চালু আছে'
                          : 'ON'
                        : isBn
                          ? 'চালু করুন'
                          : 'Turn ON'}
                    </button>
                  </div>

                  {bgRemove.enabled && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="space-y-0.5 block">
                          <div className="flex items-center justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                            <span>{isBn ? 'সেন্সিটিভিটি' : 'Sensitivity'}</span>
                            <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                              {bgRemove.tolerance}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={85}
                            value={bgRemove.tolerance}
                            onChange={(e) =>
                              setBgRemove((b) => ({ ...b, tolerance: Number(e.target.value) }))
                            }
                            className="w-full accent-[#144530]"
                          />
                        </label>

                        <label className="space-y-0.5 block">
                          <div className="flex items-center justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                            <span>{isBn ? 'এজ সফটনেস' : 'Edge Smooth'}</span>
                            <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                              {bgRemove.feather}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={30}
                            value={bgRemove.feather}
                            onChange={(e) =>
                              setBgRemove((b) => ({ ...b, feather: Number(e.target.value) }))
                            }
                            className="w-full accent-[#144530]"
                          />
                        </label>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-[#5C564D] dark:text-white/70">
                          {isBn ? 'নতুন ব্যাকগ্রাউন্ড:' : 'New Backdrop:'}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {BACKDROP_OPTIONS.map((opt) => {
                            const active =
                              bgRemove.backdrop === opt.id && !bgRemove.customColor;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setBgRemove((b) => ({
                                    ...b,
                                    backdrop: opt.id,
                                    customColor: undefined,
                                  }))
                                }
                                className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                  active
                                    ? 'border-[#144530] bg-[#144530]/10 text-[#144530] dark:text-emerald-300'
                                    : 'border-[#DDD3C1] dark:border-white/10 bg-white dark:bg-white/5 text-[#3C3730] dark:text-white/80'
                                }`}
                              >
                                <span
                                  className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0"
                                  style={
                                    opt.preview === 'checker'
                                      ? {
                                          backgroundImage:
                                            'linear-gradient(45deg,#ccc 25%,transparent 25%),linear-gradient(-45deg,#ccc 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#ccc 75%),linear-gradient(-45deg,transparent 75%,#ccc 75%)',
                                          backgroundSize: '8px 8px',
                                        }
                                      : { backgroundColor: opt.preview }
                                  }
                                />
                                <span>{isBn ? opt.labelBn : opt.labelEn}</span>
                              </button>
                            );
                          })}
                          <label className="h-8 px-2.5 rounded-lg border border-[#DDD3C1] dark:border-white/10 bg-white dark:bg-white/5 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer text-[#3C3730] dark:text-white/80">
                            <input
                              type="color"
                              value={
                                bgRemove.customColor ||
                                (bgRemove.backdrop === 'transparent'
                                  ? '#ffffff'
                                  : BACKDROP_HEX[bgRemove.backdrop])
                              }
                              onChange={(e) =>
                                setBgRemove((b) => ({
                                  ...b,
                                  backdrop: 'white',
                                  customColor: e.target.value,
                                }))
                              }
                              className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent p-0"
                            />
                            <span>{isBn ? 'কাস্টম' : 'Custom'}</span>
                          </label>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 pb-[max(14px,env(safe-area-inset-bottom))] bg-[#F3EDE1] dark:bg-[#1C2026] border-t border-[#E0D6C4] dark:border-white/10 flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!loadedImg || exporting !== null}
            onClick={() => void handleExport(false)}
            className="flex-1 h-10 px-4 rounded-xl bg-[#144530] hover:bg-[#0f3625] text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {exporting === 'dl' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{isBn ? 'HD ছবি ডাউনলোড' : 'Download HD'}</span>
          </button>

          <button
            type="button"
            disabled={!loadedImg || exporting !== null}
            onClick={() => void handleExport(true)}
            className="h-10 px-4 rounded-xl bg-white dark:bg-white/10 border border-[#CFC5B2] dark:border-white/15 text-[#144530] dark:text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {exporting === 'share' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Share2 className="w-4 h-4" />
            )}
            <span>{isBn ? 'শেয়ার' : 'Share'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
