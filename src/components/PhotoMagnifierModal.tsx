import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crop,
  Download,
  Eraser,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Trash2,
  Type,
  Upload,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  CATALOG_BRAND_SLOGAN,
  CATALOG_LOGO_DARK_URL,
  CATALOG_WATERMARK_SOFT_URL,
} from '@/lib/catalogExporter';
import {
  BACKDROP_HEX,
  DEFAULT_BG_REMOVE,
  DEFAULT_PHOTO_ADJUSTMENTS,
  DEFAULT_TRANSFORM,
  FULL_CROP_RECT,
  PHOTO_PRESETS,
  buildProcessedPhotoCanvas,
  hasNonDefaultAdjustments,
  hasNonDefaultTransform,
  isFullCrop,
  type AspectPreset,
  type BgBackdrop,
  type BgRemoveOptions,
  type CropRect,
  type PhotoAdjustments,
  type TransformOptions,
} from '@/lib/photoEditor';
import {
  blobToDataUrl,
  formatBytesCompact,
  stripAiMetadataLossless,
  type StripResult,
} from '@/lib/metadataStripper';
import { hasNativeMediaBridge, isNativeApp, saveOrShareDataUrl } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';

type LensMode = 'callout' | 'inline';
type StudioTab = 'crop' | 'lens' | 'color' | 'bg' | 'wm' | 'text' | 'ai-clean';
type ExportFormat = 'png' | 'jpg';
type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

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

interface StudioWatermark {
  enabled: boolean;
  style: 'soft-white' | 'dark';
  opacity: number;
  scale: number;
  angle: number;
  x: number;
  y: number;
}

interface TextBadge {
  enabled: boolean;
  text: string;
  style: 'emerald' | 'gold' | 'black' | 'clean';
  sizePct: number;
  x: number;
  y: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  initialImageUrl?: string;
  initialTitle?: string;
  initialTab?: StudioTab;
  companyPhone?: string;
  lang: 'bn' | 'en';
  showToast: (msg: string, opts?: { variant?: 'success' | 'error' | 'info' }) => void;
  onSaveToProduct?: (file: File) => Promise<void>;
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

const QUICK_TEXT_BADGES = [
  '৳250',
  '৳300',
  '৳350',
  'Original Saudi Niqab',
  'In Stock',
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

const ASPECT_OPTIONS: Array<{
  id: AspectPreset;
  labelBn: string;
  labelEn: string;
  ratio?: number;
}> = [
  { id: 'original', labelBn: 'ফ্রি', labelEn: 'Free' },
  { id: '1:1', labelBn: '1:1', labelEn: '1:1', ratio: 1 },
  { id: '4:5', labelBn: '4:5', labelEn: '4:5', ratio: 4 / 5 },
  { id: '16:9', labelBn: '16:9', labelEn: '16:9', ratio: 16 / 9 },
  { id: '9:16', labelBn: '9:16', labelEn: '9:16', ratio: 9 / 16 },
];

const BADGE_STYLES: Record<
  TextBadge['style'],
  { bg: string; border: string; fg: string; labelBn: string; labelEn: string }
> = {
  emerald: { bg: '#144530', border: '#D7B56D', fg: '#FFFFFF', labelBn: 'সবুজ', labelEn: 'Emerald' },
  gold: { bg: '#C5963F', border: '#F3D998', fg: '#121210', labelBn: 'গোল্ড', labelEn: 'Gold' },
  black: { bg: '#121417', border: '#575C64', fg: '#FFFFFF', labelBn: 'ব্ল্যাক', labelEn: 'Black' },
  clean: { bg: '#FFFFFF', border: '#144530', fg: '#144530', labelBn: 'সাদা', labelEn: 'White' },
};

const DEFAULT_WM: StudioWatermark = {
  enabled: false,
  style: 'soft-white',
  opacity: 0.24,
  scale: 0.34,
  angle: -12,
  x: 0.5,
  y: 0.5,
};

const DEFAULT_BADGE: TextBadge = {
  enabled: false,
  text: '৳250',
  style: 'emerald',
  sizePct: 0.052,
  x: 0.16,
  y: 0.12,
};

const DEFAULT_LENS: MagnifierLens = {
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
};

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

function dataUrlToFile(dataUrl: string, fileName: string, mimeType: string): File {
  const parts = dataUrl.split(',');
  const base64 = parts[1] || '';
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], fileName, { type: mimeType });
}

function drawRealisticHandle(
  ctx: CanvasRenderingContext2D,
  lx: number,
  ly: number,
  outerRadius: number,
  metal: (typeof FRAME_METALS)[MagnifierLens['frameId']],
) {
  const angle = Math.PI * 0.25;
  const ferruleLen = outerRadius * 0.2;
  const ferruleW = outerRadius * 0.145;
  const gripLen = outerRadius * 0.72;
  const gripWStart = outerRadius * 0.14;
  const gripWEnd = outerRadius * 0.185;

  ctx.save();
  ctx.translate(lx, ly);
  ctx.rotate(angle);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
  ctx.shadowBlur = Math.max(10, outerRadius * 0.1);
  ctx.shadowOffsetX = Math.max(2, outerRadius * 0.02);
  ctx.shadowOffsetY = Math.max(5, outerRadius * 0.05);

  const fx = outerRadius - outerRadius * 0.03;
  const fGrad = ctx.createLinearGradient(fx, -ferruleW, fx, ferruleW);
  fGrad.addColorStop(0, metal.hi);
  fGrad.addColorStop(0.45, metal.mid);
  fGrad.addColorStop(1, metal.lo);
  ctx.fillStyle = fGrad;
  drawRoundRect(ctx, fx, -ferruleW / 2, ferruleLen, ferruleW, ferruleW * 0.2);
  ctx.fill();

  const gx = fx + ferruleLen - 2;
  const gGrad = ctx.createLinearGradient(gx, -gripWEnd / 2, gx, gripWEnd / 2);
  gGrad.addColorStop(0, '#464341');
  gGrad.addColorStop(0.28, '#262321');
  gGrad.addColorStop(0.75, '#121110');
  gGrad.addColorStop(1, '#2D2926');

  ctx.beginPath();
  ctx.moveTo(gx, -gripWStart / 2);
  ctx.lineTo(gx + gripLen - gripWEnd * 0.45, -gripWEnd / 2);
  ctx.arc(gx + gripLen - gripWEnd * 0.45, 0, gripWEnd / 2, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(gx, gripWStart / 2);
  ctx.closePath();
  ctx.fillStyle = gGrad;
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = metal.hi;
  ctx.globalAlpha = 0.65;
  ctx.fillRect(
    fx + ferruleLen * 0.18,
    -ferruleW / 2 + 1,
    Math.max(2, ferruleLen * 0.12),
    ferruleW - 2,
  );
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = metal.lo;
  ctx.fillRect(fx + ferruleLen - 3, -ferruleW / 2, 3, ferruleW);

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

function measureTextBadgeBox(
  ctx: CanvasRenderingContext2D,
  badge: TextBadge,
  photoW: number,
  photoH: number,
  fontFamily: string,
) {
  const minDim = Math.min(photoW, photoH);
  const fontSize = Math.max(14, Math.round(minDim * badge.sizePct));
  ctx.font = `800 ${fontSize}px ${fontFamily}`;
  const text = badge.text.trim();
  const measured = ctx.measureText(text).width;
  const padX = Math.round(fontSize * 0.85);
  const pillW = Math.min(photoW - 20, measured + padX * 2);
  const pillH = Math.round(fontSize * 1.9);
  const cx = clamp(badge.x, 0.05, 0.95) * photoW;
  const cy = clamp(badge.y, 0.05, 0.95) * photoH;
  const x = clamp(cx - pillW / 2, 10, photoW - pillW - 10);
  const y = clamp(cy - pillH / 2, 10, photoH - pillH - 10);
  return { x, y, w: pillW, h: pillH, fontSize, padX, cx: x + pillW / 2, cy: y + pillH / 2 };
}

function renderCropOverlay(
  ctx: CanvasRenderingContext2D,
  photoW: number,
  photoH: number,
  crop: CropRect,
) {
  const cx = clamp(crop.x, 0, 0.95) * photoW;
  const cy = clamp(crop.y, 0, 0.95) * photoH;
  const cw = clamp(crop.w, 0.08, 1 - crop.x) * photoW;
  const ch = clamp(crop.h, 0.08, 1 - crop.y) * photoH;

  // Dimmed outer mask
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
  ctx.beginPath();
  ctx.rect(0, 0, photoW, photoH);
  ctx.rect(cx, cy, cw, ch);
  ctx.fill('evenodd');

  // Crisp border frame
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(2, Math.round(Math.min(photoW, photoH) * 0.004));
  ctx.strokeRect(cx, cy, cw, ch);

  // Subtle rule-of-thirds grid lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = Math.max(1, Math.round(Math.min(photoW, photoH) * 0.0018));
  for (let i = 1; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(cx + (cw * i) / 3, cy);
    ctx.lineTo(cx + (cw * i) / 3, cy + ch);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy + (ch * i) / 3);
    ctx.lineTo(cx + cw, cy + (ch * i) / 3);
    ctx.stroke();
  }

  // Prominent L-shaped touch corner handles
  const arm = Math.max(18, Math.round(Math.min(cw, ch) * 0.14));
  const thick = Math.max(4, Math.round(Math.min(photoW, photoH) * 0.009));
  ctx.strokeStyle = '#E6C37A';
  ctx.lineWidth = thick;
  ctx.lineCap = 'square';

  const drawCorner = (x: number, y: number, dx: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * arm, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * arm);
    ctx.stroke();
  };
  drawCorner(cx, cy, 1, 1);
  drawCorner(cx + cw, cy, -1, 1);
  drawCorner(cx, cy + ch, 1, -1);
  drawCorner(cx + cw, cy + ch, -1, -1);

  // Edge pill grabbers
  ctx.fillStyle = '#FFFFFF';
  const barLen = Math.max(20, Math.round(Math.min(cw, ch) * 0.16));
  const barTh = Math.max(4, Math.round(thick * 0.72));
  ctx.fillRect(cx + cw / 2 - barLen / 2, cy - barTh / 2, barLen, barTh);
  ctx.fillRect(cx + cw / 2 - barLen / 2, cy + ch - barTh / 2, barLen, barTh);
  ctx.fillRect(cx - barTh / 2, cy + ch / 2 - barLen / 2, barTh, barLen);
  ctx.fillRect(cx + cw - barTh / 2, cy + ch / 2 - barLen / 2, barTh, barLen);
  ctx.restore();
}

function renderStudioComposition(params: {
  canvas: HTMLCanvasElement;
  sourceCanvas: HTMLCanvasElement;
  logoDarkImg: HTMLImageElement | null;
  logoSoftImg: HTMLImageElement | null;
  lenses: MagnifierLens[];
  activeLensId: string | null;
  mode: LensMode;
  showBrandBar: boolean;
  showConnector: boolean;
  companyPhone?: string;
  transparentBackdrop: boolean;
  highlightActive: boolean;
  magnifierEnabled: boolean;
  watermark: StudioWatermark;
  textBadge: TextBadge;
  activeCropOverlay?: CropRect | null;
}) {
  const {
    canvas,
    sourceCanvas,
    logoDarkImg,
    logoSoftImg,
    lenses,
    activeLensId,
    mode,
    showBrandBar,
    showConnector,
    companyPhone,
    transparentBackdrop,
    highlightActive,
    magnifierEnabled,
    watermark,
    textBadge,
    activeCropOverlay,
  } = params;

  const photoW = sourceCanvas.width || 1000;
  const photoH = sourceCanvas.height || 1000;
  const footerH = showBrandBar && !activeCropOverlay ? Math.max(40, Math.round(photoW * 0.048)) : 0;

  if (canvas.width !== photoW || canvas.height !== photoH + footerH) {
    canvas.width = photoW;
    canvas.height = photoH + footerH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!transparentBackdrop) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, photoW, photoH);
  }
  ctx.drawImage(sourceCanvas, 0, 0, photoW, photoH);

  // If actively editing crop box, show crisp interactive handles directly over the photo
  if (activeCropOverlay) {
    renderCropOverlay(ctx, photoW, photoH, activeCropOverlay);
    return;
  }

  const minDim = Math.min(photoW, photoH);
  const fontFamily =
    "'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  if (watermark.enabled) {
    const wmImg = watermark.style === 'dark' ? logoDarkImg : logoSoftImg || logoDarkImg;
    if (wmImg) {
      const ratio = (wmImg.naturalWidth || 1) / (wmImg.naturalHeight || 1);
      const wmW = photoW * watermark.scale;
      const wmH = wmW / ratio;
      ctx.save();
      ctx.globalAlpha = clamp(watermark.opacity, 0.05, 0.7);
      ctx.translate(
        clamp(watermark.x, 0.08, 0.92) * photoW,
        clamp(watermark.y, 0.08, 0.92) * photoH,
      );
      ctx.rotate((watermark.angle * Math.PI) / 180);
      ctx.drawImage(wmImg, -wmW / 2, -wmH / 2, wmW, wmH);
      ctx.restore();
    }
  }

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

    if (mode === 'callout') {
      const targetR = Math.max(11, Math.round(minDim * 0.025));
      if (showConnector) {
        const dx = lx - tx;
        const dy = ly - ty;
        const dist = Math.hypot(dx, dy);
        if (dist > outerR + targetR * 0.5) {
          const ux = dx / dist;
          const uy = dy / dist;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
          ctx.shadowBlur = 4;
          ctx.strokeStyle = metal.solid;
          ctx.lineWidth = Math.max(2.5, Math.round(bezelW * 0.3));
          ctx.beginPath();
          ctx.moveTo(tx + ux * targetR, ty + uy * targetR);
          ctx.lineTo(lx - ux * (outerR - 1), ly - uy * (outerR - 1));
          ctx.stroke();
          ctx.restore();
        }
      }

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

    if (lens.showHandle) drawRealisticHandle(ctx, lx, ly, outerR, metal);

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

    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, radius, 0, Math.PI * 2);
    ctx.clip();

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

    if (lens.showGlass) {
      const edgeVig = ctx.createRadialGradient(lx, ly, radius * 0.68, lx, ly, radius);
      edgeVig.addColorStop(0, 'rgba(0,0,0,0)');
      edgeVig.addColorStop(0.84, 'rgba(0,0,0,0.06)');
      edgeVig.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = edgeVig;
      ctx.fillRect(lx - radius, ly - radius, radius * 2, radius * 2);

      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, radius * 0.88, Math.PI * 1.08, Math.PI * 1.48);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = Math.max(3, Math.round(radius * 0.045));
      ctx.lineCap = 'round';
      ctx.stroke();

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

    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, outerR, 0, Math.PI * 2);
    ctx.arc(lx, ly, radius, 0, Math.PI * 2, true);
    ctx.fillStyle = rimGrad;
    ctx.fill('evenodd');

    ctx.beginPath();
    ctx.arc(lx, ly, outerR - 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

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

  if (textBadge.enabled && textBadge.text.trim()) {
    const style = BADGE_STYLES[textBadge.style] || BADGE_STYLES.emerald;
    const box = measureTextBadgeBox(ctx, textBadge, photoW, photoH, fontFamily);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
    ctx.shadowBlur = Math.max(8, Math.round(box.fontSize * 0.35));
    ctx.shadowOffsetY = Math.max(3, Math.round(box.fontSize * 0.14));
    drawRoundRect(ctx, box.x, box.y, box.w, box.h, box.h / 2);
    ctx.fillStyle = style.bg;
    ctx.fill();
    ctx.restore();

    drawRoundRect(ctx, box.x, box.y, box.w, box.h, box.h / 2);
    ctx.strokeStyle = style.border;
    ctx.lineWidth = Math.max(1.5, Math.round(box.fontSize * 0.09));
    ctx.stroke();

    ctx.fillStyle = style.fg;
    ctx.font = `800 ${box.fontSize}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(textBadge.text.trim(), box.cx, box.cy + 1, box.w - box.padX);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }

  if (showBrandBar && footerH > 0) {
    const barY = photoH;
    ctx.fillStyle = '#FAF8F4';
    ctx.fillRect(0, barY, photoW, footerH);
    ctx.fillStyle = '#E4DBC9';
    ctx.fillRect(0, barY, photoW, Math.max(1.5, Math.round(footerH * 0.03)));

    const padX = Math.round(photoW * 0.032);
    if (logoDarkImg) {
      const lr = (logoDarkImg.naturalWidth || 1) / (logoDarkImg.naturalHeight || 1);
      const lh = Math.round(footerH * 0.62);
      const lw = Math.round(lh * lr);
      ctx.drawImage(logoDarkImg, padX, barY + Math.round((footerH - lh) / 2), lw, lh);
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
  initialTab,
  companyPhone,
  lang,
  showToast,
  onSaveToProduct,
}: Props) {
  const isBn = lang === 'bn';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoDarkRef = useRef<HTMLImageElement | null>(null);
  const logoSoftRef = useRef<HTMLImageElement | null>(null);
  const processedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadingImg, setLoadingImg] = useState(false);
  const [exporting, setExporting] = useState<'dl' | 'share' | 'save' | null>(null);
  const [photoTitle, setPhotoTitle] = useState(initialTitle || 'SheVeils-Studio');

  const [studioTab, setStudioTab] = useState<StudioTab>(initialTab || 'lens');
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');

  const [magnifierEnabled, setMagnifierEnabled] = useState(true);
  const [mode, setMode] = useState<LensMode>('inline');
  const [showConnector, setShowConnector] = useState(false);
  const [showBrandBar, setShowBrandBar] = useState(true);

  const [adjustments, setAdjustments] = useState<PhotoAdjustments>({
    ...DEFAULT_PHOTO_ADJUSTMENTS,
  });
  const [bgRemove, setBgRemove] = useState<BgRemoveOptions>({ ...DEFAULT_BG_REMOVE });
  const [transform, setTransform] = useState<TransformOptions>({ ...DEFAULT_TRANSFORM });
  const [draftCrop, setDraftCrop] = useState<CropRect>({ ...FULL_CROP_RECT });
  const [cropEditActive, setCropEditActive] = useState(false);

  const [watermark, setWatermark] = useState<StudioWatermark>({ ...DEFAULT_WM });
  const [textBadge, setTextBadge] = useState<TextBadge>({ ...DEFAULT_BADGE });
  const [activePresetId, setActivePresetId] = useState<string>('original');
  const [processTick, setProcessTick] = useState(0);

  const [lenses, setLenses] = useState<MagnifierLens[]>([{ ...DEFAULT_LENS }]);
  const [activeLensId, setActiveLensId] = useState<string>('lens-1');

  // AI Label Remover (100% local lossless binary stripper)
  const [aiFileName, setAiFileName] = useState('');
  const [aiResult, setAiResult] = useState<StripResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiDragOver, setAiDragOver] = useState(false);
  const [aiPreviewUrl, setAiPreviewUrl] = useState<string | null>(null);

  const dragRef = useRef<{
    kind: 'lens' | 'target' | 'badge' | 'crop';
    lensId?: string;
    cropHandle?: CropHandle;
    startNx: number;
    startNy: number;
    startCrop?: CropRect;
    pointerId: number;
  } | null>(null);

  const pinchRef = useRef<{
    dist: number;
    startScale: number;
  } | null>(null);

  const activeLens = lenses.find((l) => l.id === activeLensId) || lenses[0];
  const isTransparent = bgRemove.enabled && bgRemove.backdrop === 'transparent';

  useEffect(() => {
    if (!open) return;
    if (initialTab) setStudioTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    if (!logoDarkRef.current) {
      fetchAsDataUrl(CATALOG_LOGO_DARK_URL)
        .then((u) => loadImage(u))
        .then((img) => {
          if (alive) logoDarkRef.current = img;
        })
        .catch(() => {});
    }
    if (!logoSoftRef.current) {
      fetchAsDataUrl(CATALOG_WATERMARK_SOFT_URL)
        .then((u) => loadImage(u))
        .then((img) => {
          if (alive) logoSoftRef.current = img;
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setPhotoTitle(initialTitle || 'SheVeils-Studio');
    setCompareOriginal(false);
    setCropEditActive(false);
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

  // Enter interactive crop preview mode smoothly whenever user opens Crop tab
  const handleSelectTab = (tab: StudioTab) => {
    if (tab === 'crop' && studioTab !== 'crop') {
      setDraftCrop({ ...transform.cropRect });
      setCropEditActive(true);
    } else if (tab !== 'crop' && cropEditActive) {
      setCropEditActive(false);
    }
    setStudioTab(tab);
    setCompareOriginal(false);
  };

  useEffect(() => {
    if (!open || !loadedImg || studioTab === 'ai-clean') {
      if (!loadedImg) processedCanvasRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      processedCanvasRef.current = buildProcessedPhotoCanvas({
        img: loadedImg,
        maxEdge: 1100,
        adjustments,
        bgRemove,
        transform,
        previewCropMode: cropEditActive,
      });
      setProcessTick((t) => t + 1);
    }, 16);
    return () => window.clearTimeout(timer);
  }, [open, loadedImg, adjustments, bgRemove, transform, cropEditActive, studioTab]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (compareOriginal && loadedImg) {
      const nw = loadedImg.naturalWidth || 1000;
      const nh = loadedImg.naturalHeight || 1000;
      const scale = 1100 / Math.max(nw, nh);
      const w = Math.max(64, Math.round(nw * Math.min(1, scale)));
      const h = Math.max(64, Math.round(nh * Math.min(1, scale)));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(loadedImg, 0, 0, w, h);
      }
      return;
    }

    const src = processedCanvasRef.current;
    if (!src) return;
    renderStudioComposition({
      canvas,
      sourceCanvas: src,
      logoDarkImg: logoDarkRef.current,
      logoSoftImg: logoSoftRef.current,
      lenses,
      activeLensId,
      mode,
      showBrandBar: isTransparent ? false : showBrandBar,
      showConnector,
      companyPhone,
      transparentBackdrop: isTransparent,
      highlightActive: studioTab === 'lens',
      magnifierEnabled,
      watermark,
      textBadge,
      activeCropOverlay: cropEditActive ? draftCrop : null,
    });
  }, [
    compareOriginal,
    loadedImg,
    lenses,
    activeLensId,
    mode,
    showBrandBar,
    showConnector,
    companyPhone,
    isTransparent,
    magnifierEnabled,
    watermark,
    textBadge,
    studioTab,
    cropEditActive,
    draftCrop,
    processTick,
  ]);

  useEffect(() => {
    if (!open || (!processedCanvasRef.current && !compareOriginal)) return;
    const raf = requestAnimationFrame(redraw);
    return () => cancelAnimationFrame(raf);
  }, [open, redraw, compareOriginal]);

  const handleResetAll = () => {
    setAdjustments({ ...DEFAULT_PHOTO_ADJUSTMENTS });
    setBgRemove({ ...DEFAULT_BG_REMOVE });
    setTransform({ ...DEFAULT_TRANSFORM, cropRect: { ...FULL_CROP_RECT } });
    setDraftCrop({ ...FULL_CROP_RECT });
    setWatermark({ ...DEFAULT_WM });
    setTextBadge({ ...DEFAULT_BADGE });
    setLenses([{ ...DEFAULT_LENS }]);
    setActiveLensId('lens-1');
    setMode('inline');
    setShowConnector(false);
    setMagnifierEnabled(true);
    setActivePresetId('original');
    setCompareOriginal(false);
    triggerHaptic('light');
    showToast(isBn ? 'সব এডিট রিসেট করা হয়েছে' : 'All edits reset', { variant: 'info' });
  };

  const handleUploadCustomImage = (file: File) => {
    if (!file) return;
    setLoadingImg(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || '');
        const img = await loadImage(dataUrl);
        setLoadedImg(img);
        setTransform({ ...DEFAULT_TRANSFORM, cropRect: { ...FULL_CROP_RECT } });
        setDraftCrop({ ...FULL_CROP_RECT });
        const cleanName = file.name.replace(/\.[^.]+$/, '') || 'SheVeils-Studio';
        setPhotoTitle(cleanName);
        setCompareOriginal(false);
        if (studioTab === 'ai-clean') setStudioTab('crop');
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

  const handleAiStripFile = async (file: File) => {
    if (!file) return;
    setAiBusy(true);
    setAiResult(null);
    setAiFileName(file.name);
    try {
      const res = await stripAiMetadataLossless(file);
      const preview = await blobToDataUrl(res.cleanBlob);
      setAiResult(res);
      setAiPreviewUrl(preview);
      triggerHaptic('success');
      showToast(
        res.removedChunks.length > 0
          ? isBn
            ? `${res.removedChunks.length}টি লুকানো মেটাডেটা ব্লক লোসলেসলি সরানো হয়েছে`
            : `Losslessly stripped ${res.removedChunks.length} metadata block(s)`
          : isBn
            ? 'ছবিটি একদম পরিষ্কার — কোনো AI বা মেটাডেটা ট্যাগ নেই'
            : 'Image is clean — no AI/metadata tags found',
        { variant: 'success' },
      );
    } catch (err) {
      showToast(
        isBn
          ? 'শুধু PNG, JPEG অথবা WebP ছবি সাপোর্ট করে'
          : (err as Error)?.message || 'Only PNG, JPEG, WebP supported',
        { variant: 'error' },
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleDownloadAiClean = async (preferShare = false) => {
    if (!aiResult) return;
    try {
      const dataUrl = aiPreviewUrl || (await blobToDataUrl(aiResult.cleanBlob));
      const base = (aiFileName || 'SheVeils').replace(/\.[^.]+$/, '');
      const safeBase = base.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '') || 'Photo';
      const fileName = `${safeBase}-clean.${aiResult.extension}`;
      const res = await saveOrShareDataUrl({
        dataUrl,
        fileName,
        mimeType: aiResult.mimeType,
        shareTitle: fileName,
        preferShare,
      });
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? isBn
            ? 'ক্লিন ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Clean image ready to share'
          : isNativeApp()
            ? hasNativeMediaBridge()
              ? isBn
                ? 'ক্লিন ছবি গ্যালারিতে (SheVeils অ্যালবামে) সেভ হয়েছে'
                : 'Clean image saved to Gallery'
              : isBn
                ? 'ক্লিন ছবি SheVeils ফোল্ডারে সেভ হয়েছে'
                : 'Clean image saved to SheVeils folder'
            : isBn
              ? `${fileName} (লসলেস) ডাউনলোড হয়েছে`
              : `Downloaded ${fileName} (lossless)`,
      );
    } catch (err) {
      showToast((err as Error)?.message || (isBn ? 'ডাউনলোড ব্যর্থ' : 'Download failed'), {
        variant: 'error',
      });
    }
  };

  const handleOpenCleanInStudio = async () => {
    if (!aiPreviewUrl) return;
    try {
      const img = await loadImage(aiPreviewUrl);
      setLoadedImg(img);
      const base = (aiFileName || 'SheVeils').replace(/\.[^.]+$/, '');
      setPhotoTitle(`${base}-clean`);
      setStudioTab('lens');
      setCropEditActive(false);
      triggerHaptic('light');
    } catch {
      showToast(isBn ? 'ছবি খোলা যায়নি' : 'Could not open image', { variant: 'error' });
    }
  };

  const fitDraftCropToAspect = (aspectId: AspectPreset) => {
    setTransform((t) => ({ ...t, aspect: aspectId }));
    const meta = ASPECT_OPTIONS.find((a) => a.id === aspectId);
    if (!meta?.ratio || !processedCanvasRef.current) {
      setDraftCrop({ ...FULL_CROP_RECT });
      return;
    }
    const imgRatio = processedCanvasRef.current.width / Math.max(1, processedCanvasRef.current.height);
    const targetRatio = meta.ratio;
    let w = 0.92;
    let h = 0.92;
    if (imgRatio > targetRatio) {
      // image is wider than target → shrink width
      h = 0.92;
      w = clamp((h * targetRatio) / imgRatio, 0.15, 0.96);
    } else {
      w = 0.92;
      h = clamp((w * imgRatio) / targetRatio, 0.15, 0.96);
    }
    setDraftCrop({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
    setCropEditActive(true);
  };

  const applyDraftCrop = () => {
    setTransform((t) => ({ ...t, cropRect: { ...draftCrop } }));
    setCropEditActive(false);
    triggerHaptic('success');
    showToast(isBn ? 'ক্রপ প্রয়োগ হয়েছে' : 'Crop applied', { variant: 'info' });
  };

  const resetCropOnly = () => {
    setTransform((t) => ({
      ...t,
      cropRect: { ...FULL_CROP_RECT },
      aspect: 'original',
      straightenDeg: 0,
      imageScale: 1,
      panX: 0,
      panY: 0,
    }));
    setDraftCrop({ ...FULL_CROP_RECT });
    triggerHaptic('light');
  };

  const updateActiveLens = (patch: Partial<MagnifierLens>) => {
    setLenses((prev) => prev.map((l) => (l.id === activeLens.id ? { ...l, ...patch } : l)));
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

  const getNormalizedPhotoPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || !processedCanvasRef.current) return null;
    const rect = canvas.getBoundingClientRect();
    const footerPx =
      !isTransparent && showBrandBar && !cropEditActive
        ? Math.max(40, Math.round(canvas.width * 0.048))
        : 0;
    const actualPhotoFrac = canvas.height > 0 ? (canvas.height - footerPx) / canvas.height : 1;
    const photoDisplayH = rect.height * actualPhotoFrac;
    const nx = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((clientY - rect.top) / Math.max(1, photoDisplayH), 0, 1);
    return { nx, ny, displayW: rect.width, displayH: photoDisplayH };
  };

  const hitTestCropHandle = (
    nx: number,
    ny: number,
    crop: CropRect,
    displayW: number,
    displayH: number,
  ): CropHandle | null => {
    const hx = 28 / Math.max(1, displayW);
    const hy = 28 / Math.max(1, displayH);
    const left = crop.x;
    const right = crop.x + crop.w;
    const top = crop.y;
    const bottom = crop.y + crop.h;

    if (Math.abs(nx - left) <= hx && Math.abs(ny - top) <= hy) return 'nw';
    if (Math.abs(nx - right) <= hx && Math.abs(ny - top) <= hy) return 'ne';
    if (Math.abs(nx - left) <= hx && Math.abs(ny - bottom) <= hy) return 'sw';
    if (Math.abs(nx - right) <= hx && Math.abs(ny - bottom) <= hy) return 'se';
    if (Math.abs(ny - top) <= hy && nx > left && nx < right) return 'n';
    if (Math.abs(ny - bottom) <= hy && nx > left && nx < right) return 's';
    if (Math.abs(nx - left) <= hx && ny > top && ny < bottom) return 'w';
    if (Math.abs(nx - right) <= hx && ny > top && ny < bottom) return 'e';
    if (nx >= left && nx <= right && ny >= top && ny <= bottom) return 'move';
    return null;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2 && !cropEditActive && studioTab !== 'ai-clean') {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { dist: Math.hypot(dx, dy), startScale: transform.imageScale };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const ratio = Math.hypot(dx, dy) / Math.max(10, pinchRef.current.dist);
      const nextScale = clamp(pinchRef.current.startScale * ratio, 0.5, 2.5);
      setTransform((t) => ({ ...t, imageScale: Math.round(nextScale * 100) / 100 }));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length < 2) pinchRef.current = null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (compareOriginal) return;
    const pt = getNormalizedPhotoPoint(e.clientX, e.clientY);
    if (!pt || !canvasRef.current) return;

    // 0. Interactive freehand crop handle dragging
    if (cropEditActive) {
      const handle = hitTestCropHandle(pt.nx, pt.ny, draftCrop, pt.displayW, pt.displayH);
      if (handle) {
        dragRef.current = {
          kind: 'crop',
          cropHandle: handle,
          startNx: pt.nx,
          startNy: pt.ny,
          startCrop: { ...draftCrop },
          pointerId: e.pointerId,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }

    const minDisplay = Math.min(pt.displayW, pt.displayH);
    const rect = canvasRef.current.getBoundingClientRect();

    // 1. Draggable text badge
    if (textBadge.enabled && textBadge.text.trim()) {
      const bx = textBadge.x * pt.displayW;
      const by = textBadge.y * pt.displayH;
      const dBadge = Math.hypot(e.clientX - (rect.left + bx), e.clientY - (rect.top + by));
      const badgeHitR = Math.max(38, minDisplay * 0.09);
      if (dBadge <= badgeHitR || studioTab === 'text') {
        dragRef.current = {
          kind: 'badge',
          startNx: pt.nx,
          startNy: pt.ny,
          pointerId: e.pointerId,
        };
        if (studioTab === 'text') {
          setTextBadge((b) => ({ ...b, x: pt.nx, y: pt.ny }));
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }

    if (!magnifierEnabled) return;

    // 2. Magnifying glasses
    for (let i = lenses.length - 1; i >= 0; i--) {
      const l = lenses[i];
      const lcx = (mode === 'inline' ? l.targetX : l.lensX) * pt.displayW;
      const lcy = (mode === 'inline' ? l.targetY : l.lensY) * pt.displayH;
      const rPx = l.radiusPct * minDisplay + 14;
      const dLens = Math.hypot(e.clientX - (rect.left + lcx), e.clientY - (rect.top + lcy));

      if (dLens <= rPx) {
        setActiveLensId(l.id);
        dragRef.current = {
          kind: mode === 'inline' ? 'target' : 'lens',
          lensId: l.id,
          startNx: pt.nx,
          startNy: pt.ny,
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
            kind: 'target',
            lensId: l.id,
            startNx: pt.nx,
            startNy: pt.ny,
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
      kind: 'target',
      lensId: activeLens.id,
      startNx: pt.nx,
      startNy: pt.ny,
      pointerId: e.pointerId,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const pt = getNormalizedPhotoPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (drag.kind === 'crop' && drag.startCrop && drag.cropHandle) {
      const dx = pt.nx - drag.startNx;
      const dy = pt.ny - drag.startNy;
      const s = drag.startCrop;
      const minSize = 0.12;
      let next: CropRect = { ...s };

      if (drag.cropHandle === 'move') {
        next.x = clamp(s.x + dx, 0, 1 - s.w);
        next.y = clamp(s.y + dy, 0, 1 - s.h);
      } else {
        let l = s.x;
        let t = s.y;
        let r = s.x + s.w;
        let b = s.y + s.h;
        if (drag.cropHandle.includes('w')) l = clamp(s.x + dx, 0, r - minSize);
        if (drag.cropHandle.includes('e')) r = clamp(s.x + s.w + dx, l + minSize, 1);
        if (drag.cropHandle.includes('n')) t = clamp(s.y + dy, 0, b - minSize);
        if (drag.cropHandle.includes('s')) b = clamp(s.y + s.h + dy, t + minSize, 1);
        next = { x: l, y: t, w: r - l, h: b - t };

        // Lock ratio smoothly if an aspect preset is active
        const aspectMeta = ASPECT_OPTIONS.find((a) => a.id === transform.aspect);
        if (aspectMeta?.ratio && processedCanvasRef.current) {
          const imgR =
            processedCanvasRef.current.width / Math.max(1, processedCanvasRef.current.height);
          const wantedH = clamp((next.w * imgR) / aspectMeta.ratio, minSize, 1 - next.y);
          next.h = wantedH;
          next.w = clamp((next.h * aspectMeta.ratio) / imgR, minSize, 1 - next.x);
        }
      }
      setDraftCrop(next);
      return;
    }

    if (drag.kind === 'badge') {
      setTextBadge((b) => ({ ...b, x: clamp(pt.nx, 0.05, 0.95), y: clamp(pt.ny, 0.05, 0.95) }));
      return;
    }

    setLenses((prev) =>
      prev.map((l) => {
        if (l.id !== drag.lensId) return l;
        if (drag.kind === 'lens') return { ...l, lensX: pt.nx, lensY: pt.ny };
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

  const buildHdExportDataUrl = (format: ExportFormat) => {
    if (!loadedImg) throw new Error('No image loaded');
    const finalTransform = cropEditActive ? { ...transform, cropRect: { ...draftCrop } } : transform;
    const maxNative = Math.max(loadedImg.naturalWidth || 1600, loadedImg.naturalHeight || 1600);
    const exportMaxEdge = Math.min(3200, Math.max(2400, maxNative));
    const hiResSource = buildProcessedPhotoCanvas({
      img: loadedImg,
      maxEdge: exportMaxEdge,
      adjustments,
      bgRemove,
      transform: finalTransform,
      previewCropMode: false,
    });

    const usePng = format === 'png' || isTransparent;
    const exportCanvas = document.createElement('canvas');
    renderStudioComposition({
      canvas: exportCanvas,
      sourceCanvas: hiResSource,
      logoDarkImg: logoDarkRef.current,
      logoSoftImg: logoSoftRef.current,
      lenses,
      activeLensId: null,
      mode,
      showBrandBar: usePng && isTransparent ? false : showBrandBar,
      showConnector,
      companyPhone,
      transparentBackdrop: usePng && isTransparent,
      highlightActive: false,
      magnifierEnabled,
      watermark,
      textBadge,
      activeCropOverlay: null,
    });

    const mimeType = usePng ? 'image/png' : 'image/jpeg';
    const dataUrl = usePng
      ? exportCanvas.toDataURL('image/png', 1.0)
      : exportCanvas.toDataURL('image/jpeg', 0.96);
    const ext = usePng ? 'png' : 'jpg';
    const safeTitle =
      photoTitle.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '') || 'Studio';
    const fileName = `SheVeils-Studio-${safeTitle}.${ext}`;
    return { dataUrl, mimeType, fileName };
  };

  const handleExport = async (preferShare: boolean) => {
    if (!loadedImg || exporting) return;
    setExporting(preferShare ? 'share' : 'dl');
    try {
      const { dataUrl, mimeType, fileName } = buildHdExportDataUrl(exportFormat);
      const res = await saveOrShareDataUrl({
        dataUrl,
        fileName,
        mimeType,
        shareTitle: fileName.replace(/\.(png|jpg)$/i, ''),
        preferShare,
      });
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? isBn
            ? 'স্টুডিও ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Studio image ready to share'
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

  const handleSaveProduct = async () => {
    if (!loadedImg || !onSaveToProduct || exporting) return;
    setExporting('save');
    try {
      const { dataUrl, mimeType, fileName } = buildHdExportDataUrl(exportFormat);
      const file = dataUrlToFile(dataUrl, fileName, mimeType);
      await onSaveToProduct(file);
      triggerHaptic('success');
    } catch (err) {
      showToast(
        (err as Error)?.message || (isBn ? 'প্রোডাক্টে সেভ হয়নি' : 'Could not save to product'),
        { variant: 'error' },
      );
    } finally {
      setExporting(null);
    }
  };

  if (!open) return null;

  const adjustedActive = hasNonDefaultAdjustments(adjustments);
  const transformActive = hasNonDefaultTransform(transform) || !isFullCrop(draftCrop);

  const tabs: Array<{
    id: StudioTab;
    labelBn: string;
    labelEn: string;
    icon: React.ReactNode;
    activeDot?: boolean;
  }> = [
    {
      id: 'crop',
      labelBn: 'ক্রপ',
      labelEn: 'Crop',
      icon: <Crop className="w-3.5 h-3.5" />,
      activeDot: transformActive,
    },
    {
      id: 'lens',
      labelBn: 'লেন্স',
      labelEn: 'Lens',
      icon: <ZoomIn className="w-3.5 h-3.5" />,
      activeDot: magnifierEnabled,
    },
    {
      id: 'color',
      labelBn: 'কালার',
      labelEn: 'Color',
      icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
      activeDot: adjustedActive,
    },
    {
      id: 'bg',
      labelBn: 'BG',
      labelEn: 'BG',
      icon: <Eraser className="w-3.5 h-3.5" />,
      activeDot: bgRemove.enabled,
    },
    {
      id: 'wm',
      labelBn: 'লোগো',
      labelEn: 'Logo',
      icon: <Stamp className="w-3.5 h-3.5" />,
      activeDot: watermark.enabled,
    },
    {
      id: 'text',
      labelBn: 'টেক্সট',
      labelEn: 'Text',
      icon: <Type className="w-3.5 h-3.5" />,
      activeDot: textBadge.enabled && Boolean(textBadge.text.trim()),
    },
    {
      id: 'ai-clean',
      labelBn: 'AI লেবেল',
      labelEn: 'AI Clean',
      icon: <ShieldCheck className="w-3.5 h-3.5" />,
      activeDot: Boolean(aiResult),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-3"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#FAF7F1] dark:bg-[#14171B] sm:rounded-2xl rounded-t-2xl max-h-[96dvh] flex flex-col overflow-hidden shadow-2xl border border-[#DFD5C3]/70 dark:border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Studio Bar */}
        <div className="px-3.5 py-2.5 bg-[#144530] text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Wand2 className="w-4 h-4 text-[#E6C37A] shrink-0" />
            <div className="min-w-0">
              <div className="text-[13.5px] font-extrabold leading-tight truncate">
                {isBn ? 'ফটো স্টুডিও' : 'Photo Studio'}
              </div>
              <div className="text-[10px] text-white/75 truncate">
                {isBn
                  ? 'ক্রপ · লেন্স · কালার · BG · AI লেবেল রিমুভ'
                  : 'Crop · Lens · Color · BG · AI Label Remover'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {loadedImg && studioTab !== 'ai-clean' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setCompareOriginal((v) => !v);
                    triggerHaptic('light');
                  }}
                  title={isBn ? 'মূল ছবি তুলনা করুন' : 'Compare original'}
                  aria-label={isBn ? 'মূল ছবি তুলনা করুন' : 'Compare original'}
                  className={`h-8 px-2 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                    compareOriginal
                      ? 'bg-[#E6C37A] text-[#141412]'
                      : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">
                    {compareOriginal ? (isBn ? 'এডিট' : 'Edit') : isBn ? 'আসল' : 'Orig'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleResetAll}
                  title={isBn ? 'সব রিসেট' : 'Reset all'}
                  aria-label={isBn ? 'সব রিসেট' : 'Reset all'}
                  className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <label className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{isBn ? 'ছবি' : 'Photo'}</span>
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

        {/* Always-Visible Scrollable 7-Tab Tool Dock */}
        <div className="px-3 pt-2.5 pb-1 shrink-0 flex items-center gap-1.5">
          <div className="flex-1 flex items-center gap-1 p-1 rounded-xl bg-[#EAE3D5] dark:bg-white/10 overflow-x-auto no-scrollbar">
            {tabs.map((tab) => {
              const active = studioTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTab(tab.id)}
                  className={`h-8 px-2.5 rounded-lg text-[10.5px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition whitespace-nowrap shrink-0 ${
                    active
                      ? tab.id === 'ai-clean'
                        ? 'bg-[#0E6A45] text-white shadow-sm'
                        : 'bg-[#144530] text-white shadow-sm'
                      : 'text-[#4C463D] dark:text-white/75 hover:bg-black/5'
                  }`}
                >
                  {tab.icon}
                  <span>{isBn ? tab.labelBn : tab.labelEn}</span>
                  {tab.activeDot && !active && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#B88435] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {loadedImg && studioTab !== 'ai-clean' && (
            <button
              type="button"
              onClick={() => {
                setMagnifierEnabled((v) => !v);
                setCompareOriginal(false);
                if (cropEditActive) setCropEditActive(false);
                triggerHaptic('light');
              }}
              title={isBn ? 'ম্যাগনিফায়িং গ্লাস চালু / বন্ধ' : 'Toggle magnifying glass ON/OFF'}
              className={`h-10 px-2.5 rounded-xl border text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition ${
                magnifierEnabled && !cropEditActive
                  ? 'bg-[#B88435] text-white border-[#B88435]'
                  : 'bg-white dark:bg-white/5 text-[#5C564D] dark:text-white/70 border-[#D8CEBC] dark:border-white/15'
              }`}
            >
              <ZoomIn className="w-3.5 h-3.5" />
              <span>{magnifierEnabled && !cropEditActive ? 'ON' : 'OFF'}</span>
            </button>
          )}
        </div>

        {/* Scrollable Workspace */}
        <div className="flex-1 overflow-y-auto px-3 pb-3 pt-1.5 space-y-2.5">
          {/* DEDICATED AI LABEL REMOVER TAB (WORKS WITH OR WITHOUT LOADED PHOTO) */}
          {studioTab === 'ai-clean' ? (
            <div className="space-y-3">
              <div className="rounded-2xl bg-gradient-to-br from-[#0F3C29] to-[#144530] text-white p-4 space-y-1.5 border border-[#E6C37A]/25">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#E6C37A] shrink-0" />
                  <h3 className="text-[14px] font-extrabold">
                    {isBn ? 'AI লেবেল সরান (Lossless)' : 'Remove AI Labels (Lossless)'}
                  </h3>
                </div>
                <p className="text-[11px] text-white/80 leading-relaxed">
                  {isBn
                    ? 'লুকানো AI লেবেল — প্রম্পট, মডেলের নাম, C2PA ক্রেডেনশিয়াল — ফেসবুক ও ইনস্টাগ্রামে "AI দিয়ে তৈরি" দেখাতে পারে। কোনো রি-এনকোডিং বা পিক্সেল পরিবর্তন ছাড়াই ১০০% স্থানীয়ভাবে (অফলাইনে) সেগুলো সরান।'
                    : 'Strips hidden AI prompts, model names, C2PA credentials, XMP & EXIF tags locally with zero re-encoding and zero pixel loss.'}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {['PNG · JPEG · WebP', isBn ? '১০০% লোকাল' : '100% Local', isBn ? 'লসলেস (পিক্সেল অক্ষত)' : 'Lossless'].map(
                    (badge) => (
                      <span
                        key={badge}
                        className="px-2 py-0.5 rounded-full bg-white/12 text-[10px] font-bold text-[#F3D998]"
                      >
                        {badge}
                      </span>
                    ),
                  )}
                </div>
              </div>

              {/* Drag & Drop / Upload Zone */}
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setAiDragOver(true);
                }}
                onDragLeave={() => setAiDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setAiDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleAiStripFile(f);
                }}
                className={`block rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer transition ${
                  aiDragOver
                    ? 'border-[#144530] bg-[#144530]/10'
                    : 'border-[#CBBFA8] dark:border-white/20 bg-white dark:bg-white/5 hover:border-[#144530]'
                }`}
              >
                <div className="flex flex-col items-center gap-2">
                  {aiBusy ? (
                    <Loader2 className="w-8 h-8 animate-spin text-[#144530]" />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-[#144530]/12 text-[#144530] dark:text-emerald-300 flex items-center justify-center">
                      <Upload className="w-6 h-6" />
                    </div>
                  )}
                  <div className="text-[13px] font-bold text-[#1A1916] dark:text-white">
                    {aiBusy
                      ? isBn
                        ? 'AI ট্যাগ স্ক্যান ও পরিষ্কার হচ্ছে...'
                        : 'Scanning & stripping metadata...'
                      : isBn
                        ? 'ইমেজ এখানে ড্রপ করুন বা সিলেক্ট করুন'
                        : 'Drop image here or tap to select'}
                  </div>
                  <div className="text-[10.5px] text-[#6B6458] dark:text-white/60">
                    {isBn
                      ? 'PNG, JPEG অথবা WebP ফাইল সিলেক্ট করলে সাথে সাথেই লুকানো AI ও C2PA ট্যাগ সরে যাবে'
                      : 'Supports PNG, JPEG & WebP — strips C2PA, XMP, EXIF & prompt metadata instantly'}
                  </div>
                </div>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleAiStripFile(f);
                  }}
                />
              </label>

              {/* Scan & Clean Results Card */}
              {aiResult && (
                <div className="rounded-2xl bg-white dark:bg-white/5 border border-[#DFD5C3] dark:border-white/10 p-3.5 space-y-3">
                  <div className="flex items-center gap-3">
                    {aiPreviewUrl && (
                      <img
                        src={aiPreviewUrl}
                        alt={aiFileName}
                        className="w-16 h-16 rounded-xl object-cover border border-[#DFD5C3] shrink-0 bg-[#1A1D21]"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="text-[12.5px] font-extrabold text-[#144530] dark:text-emerald-300 truncate">
                          {isBn ? 'সম্পূর্ণ পরিষ্কার ও প্রস্তুত!' : 'Cleaned & Ready!'}
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold text-[#3A3630] dark:text-white/80 truncate">
                        {aiFileName} · {aiResult.format.toUpperCase()}
                      </div>
                      <div className="text-[10.5px] text-[#6B6458] dark:text-white/60 tabular-nums">
                        {formatBytesCompact(aiResult.originalBytes)} →{' '}
                        <strong className="text-[#144530] dark:text-emerald-300">
                          {formatBytesCompact(aiResult.cleanBytes)}
                        </strong>
                        {aiResult.removedBytes > 0
                          ? ` (−${formatBytesCompact(aiResult.removedBytes)})`
                          : ''}
                      </div>
                    </div>
                  </div>

                  {/* Detected & Removed Tags List */}
                  <div className="rounded-xl bg-[#F7F3EB] dark:bg-black/25 p-2.5 space-y-1.5">
                    <div className="text-[11px] font-bold text-[#3C3730] dark:text-white/85 flex items-center justify-between">
                      <span>
                        {aiResult.detectedTags.length > 0
                          ? isBn
                            ? `সনাক্ত ও সরানো হয়েছে (${aiResult.removedChunks.length} ব্লক)`
                            : `Detected & Removed (${aiResult.removedChunks.length} block(s))`
                          : isBn
                            ? 'কোনো লুকানো AI বা মেটাডেটা ট্যাগ পাওয়া যায়নি'
                            : 'No hidden AI or metadata tags found'}
                      </span>
                      {aiResult.hasAiMarkers && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-extrabold">
                          {isBn ? 'AI ট্যাগ সরানো হয়েছে' : 'AI TAGS REMOVED'}
                        </span>
                      )}
                    </div>

                    {aiResult.detectedTags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {aiResult.detectedTags.map((tag, i) => (
                          <span
                            key={`${tag.label}-${i}`}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              tag.category === 'c2pa' || tag.category === 'ai'
                                ? 'bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300'
                                : 'bg-white dark:bg-white/10 border-[#DFD5C3] dark:border-white/10 text-[#4C463D] dark:text-white/80'
                            }`}
                          >
                            {tag.label}
                          </span>
                        ))}
                      </div>
                    )}
                    {aiResult.removedChunks.length > 0 && (
                      <div className="text-[10px] text-[#6B6458] dark:text-white/55 font-mono truncate">
                        Removed: {aiResult.removedChunks.join(', ')}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDownloadAiClean(false)}
                      className="flex-1 min-w-[140px] h-9 px-3 rounded-xl bg-[#144530] hover:bg-[#0f3625] text-white text-[12px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>
                        {isBn ? 'ক্লিন ছবি ডাউনলোড' : 'Download Clean'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadAiClean(true)}
                      className="h-9 px-3 rounded-xl bg-[#E9F1ED] text-[#144530] text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>{isBn ? 'শেয়ার' : 'Share'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenCleanInStudio()}
                      className="h-9 px-3 rounded-xl bg-[#B88435]/15 text-[#7A5218] dark:text-[#E8C27A] text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isBn ? 'এডিট করুন' : 'Edit'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Dark-Matte Studio Viewport */}
              <div
                className="relative rounded-xl overflow-hidden border border-black/15 dark:border-white/10 flex items-center justify-center min-h-[240px] p-1.5"
                style={
                  isTransparent && !compareOriginal
                    ? {
                        backgroundColor: '#2a2e33',
                        backgroundImage:
                          'linear-gradient(45deg, #3a3f46 25%, transparent 25%), linear-gradient(-45deg, #3a3f46 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #3a3f46 75%), linear-gradient(-45deg, transparent 75%, #3a3f46 75%)',
                        backgroundSize: '18px 18px',
                        backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
                      }
                    : { backgroundColor: '#1A1D21' }
                }
              >
                {compareOriginal && loadedImg && (
                  <div className="absolute top-2.5 left-2.5 z-10 px-2.5 py-0.5 rounded-full bg-[#E6C37A] text-[#141412] text-[10px] font-extrabold shadow">
                    {isBn ? 'মূল ছবি' : 'Original'}
                  </div>
                )}

                {cropEditActive && loadedImg && !compareOriginal && (
                  <div className="absolute top-2.5 left-2.5 z-10 px-2.5 py-0.5 rounded-full bg-black/70 text-[#F3D998] text-[10px] font-bold shadow pointer-events-none">
                    {isBn ? 'কোণা ধরে টেনে ক্রপ করুন' : 'Drag corners to crop'}
                  </div>
                )}

                {loadingImg ? (
                  <div className="py-16 flex flex-col items-center gap-2 text-white/80 text-xs">
                    <Loader2 className="w-6 h-6 animate-spin text-[#E6C37A]" />
                    <span>{isBn ? 'HD ছবি লোড হচ্ছে...' : 'Loading HD photo...'}</span>
                  </div>
                ) : !loadedImg ? (
                  <label className="py-14 px-6 flex flex-col items-center gap-2.5 text-center cursor-pointer">
                    <div className="w-12 h-12 rounded-2xl bg-[#E6C37A]/15 text-[#E6C37A] flex items-center justify-center">
                      <ImagePlus className="w-6 h-6" />
                    </div>
                    <div className="text-sm font-bold text-white">
                      {isBn ? 'একটি ছবি সিলেক্ট করুন' : 'Select a photo to edit'}
                    </div>
                    <div className="text-[11px] text-white/65 max-w-[260px]">
                      {isBn
                        ? 'হাত দিয়ে ক্রপ, জুম, কালার, BG রিমুভ, লোগো, টেক্সট এবং AI লেবেল সরান'
                        : 'Touch crop, zoom, color, BG removal, logo, text & AI label removal'}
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
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    className={`max-w-full max-h-[45dvh] w-auto h-auto mx-auto rounded-lg touch-none select-none block ${
                      compareOriginal
                        ? 'cursor-default'
                        : cropEditActive
                          ? 'cursor-crosshair'
                          : magnifierEnabled || (textBadge.enabled && studioTab === 'text')
                            ? 'cursor-grab active:cursor-grabbing'
                            : 'cursor-default'
                    }`}
                  />
                )}
              </div>

              {loadedImg && (
                <>
                  {/* TAB 1: TOUCH INTERACTIVE CROP, ZOOM/PAN, STRAIGHTEN & ROTATE */}
                  {studioTab === 'crop' && (
                    <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-3">
                      {/* Apply / Reset Crop Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex rounded-lg p-0.5 bg-[#F0EAE0] dark:bg-white/10">
                          <button
                            type="button"
                            onClick={() => {
                              setDraftCrop({ ...transform.cropRect });
                              setCropEditActive(true);
                            }}
                            className={`h-7 px-2.5 rounded-md text-[10.5px] font-bold cursor-pointer ${
                              cropEditActive
                                ? 'bg-[#144530] text-white'
                                : 'text-[#524C43] dark:text-white/75'
                            }`}
                          >
                            {isBn ? 'হাত দিয়ে ক্রপ' : 'Crop Box'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCropEditActive(false)}
                            className={`h-7 px-2.5 rounded-md text-[10.5px] font-bold cursor-pointer ${
                              !cropEditActive
                                ? 'bg-[#144530] text-white'
                                : 'text-[#524C43] dark:text-white/75'
                            }`}
                          >
                            {isBn ? 'ছবি জুম/পজিশন' : 'Zoom / Fit'}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={resetCropOnly}
                            className="h-7 px-2.5 rounded-lg bg-[#F2ECE0] dark:bg-white/10 text-[#5C564D] dark:text-white/80 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{isBn ? 'রিসেট' : 'Reset'}</span>
                          </button>
                          {cropEditActive && (
                            <button
                              type="button"
                              onClick={applyDraftCrop}
                              className="h-7 px-3 rounded-lg bg-[#B88435] hover:bg-[#a0712c] text-white text-[10.5px] font-extrabold cursor-pointer"
                            >
                              {isBn ? 'ক্রপ প্রয়োগ' : 'Apply'}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Aspect Ratios */}
                      <div className="grid grid-cols-5 gap-1.5">
                        {ASPECT_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => fitDraftCropToAspect(opt.id)}
                            className={`h-8 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                              transform.aspect === opt.id
                                ? 'bg-[#144530] text-white border-[#144530]'
                                : 'bg-[#F7F3EB] dark:bg-white/5 text-[#3C3730] dark:text-white/80 border-[#DDD3C1] dark:border-white/10'
                            }`}
                          >
                            {isBn ? opt.labelBn : opt.labelEn}
                          </button>
                        ))}
                      </div>

                      {/* Image Scale (Big/Small), Pan X/Y & Straighten */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                        <label className="space-y-0.5 block">
                          <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                            <span>{isBn ? 'ছবি বড় / ছোট (Zoom)' : 'Image Size'}</span>
                            <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                              {Math.round(transform.imageScale * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={50}
                            max={250}
                            step={2}
                            value={Math.round(transform.imageScale * 100)}
                            onChange={(e) => {
                              setCropEditActive(false);
                              setTransform((t) => ({
                                ...t,
                                imageScale: Number(e.target.value) / 100,
                              }));
                            }}
                            className="w-full accent-[#144530]"
                          />
                        </label>

                        <label className="space-y-0.5 block">
                          <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                            <span>{isBn ? 'সোজা করুন (Tilt)' : 'Straighten'}</span>
                            <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                              {transform.straightenDeg > 0
                                ? `+${transform.straightenDeg}°`
                                : `${transform.straightenDeg}°`}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-45}
                            max={45}
                            step={0.5}
                            value={transform.straightenDeg}
                            onChange={(e) =>
                              setTransform((t) => ({
                                ...t,
                                straightenDeg: Number(e.target.value),
                              }))
                            }
                            className="w-full accent-[#B88435]"
                          />
                        </label>

                        {!cropEditActive && (
                          <>
                            <label className="space-y-0.5 block">
                              <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                                <span>{isBn ? 'বাম – ডান সরান' : 'Move X'}</span>
                                <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                                  {Math.round(transform.panX * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={-45}
                                max={45}
                                step={1}
                                value={Math.round(transform.panX * 100)}
                                onChange={(e) =>
                                  setTransform((t) => ({
                                    ...t,
                                    panX: Number(e.target.value) / 100,
                                  }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>

                            <label className="space-y-0.5 block">
                              <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                                <span>{isBn ? 'উপর – নিচ সরান' : 'Move Y'}</span>
                                <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                                  {Math.round(transform.panY * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={-45}
                                max={45}
                                step={1}
                                value={Math.round(transform.panY * 100)}
                                onChange={(e) =>
                                  setTransform((t) => ({
                                    ...t,
                                    panY: Number(e.target.value) / 100,
                                  }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>
                          </>
                        )}
                      </div>

                      {/* Rotate 90° + Flip + Fit/Fill + Pad BG */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setTransform((t) => ({
                                ...t,
                                rotateDeg: ((t.rotateDeg + 270) % 360) as 0 | 90 | 180 | 270,
                              }))
                            }
                            className="h-8 px-2.5 rounded-lg bg-[#F7F3EB] dark:bg-white/10 border border-[#DDD3C1] dark:border-white/10 text-[11px] font-bold text-[#3C3730] dark:text-white/85 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>90°</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setTransform((t) => ({
                                ...t,
                                rotateDeg: ((t.rotateDeg + 90) % 360) as 0 | 90 | 180 | 270,
                              }))
                            }
                            className="h-8 px-2.5 rounded-lg bg-[#F7F3EB] dark:bg-white/10 border border-[#DDD3C1] dark:border-white/10 text-[11px] font-bold text-[#3C3730] dark:text-white/85 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                            <span>90°</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTransform((t) => ({ ...t, flipH: !t.flipH }))}
                            className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                              transform.flipH
                                ? 'bg-[#144530] text-white border-[#144530]'
                                : 'bg-[#F7F3EB] dark:bg-white/10 border-[#DDD3C1] dark:border-white/10 text-[#3C3730] dark:text-white/85'
                            }`}
                          >
                            <FlipHorizontal2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setTransform((t) => ({ ...t, flipV: !t.flipV }))}
                            className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                              transform.flipV
                                ? 'bg-[#144530] text-white border-[#144530]'
                                : 'bg-[#F7F3EB] dark:bg-white/10 border-[#DDD3C1] dark:border-white/10 text-[#3C3730] dark:text-white/85'
                            }`}
                          >
                            <FlipVertical2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          {transform.aspect !== 'original' && (
                            <div className="inline-flex rounded-lg p-0.5 bg-[#F0EAE0] dark:bg-white/10 mr-1">
                              <button
                                type="button"
                                onClick={() => setTransform((t) => ({ ...t, fitMode: 'contain' }))}
                                className={`h-6 px-2 rounded-md text-[10px] font-bold cursor-pointer ${
                                  transform.fitMode === 'contain'
                                    ? 'bg-[#144530] text-white'
                                    : 'text-[#524C43] dark:text-white/70'
                                }`}
                              >
                                {isBn ? 'ফিট' : 'Fit'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setTransform((t) => ({ ...t, fitMode: 'cover' }))}
                                className={`h-6 px-2 rounded-md text-[10px] font-bold cursor-pointer ${
                                  transform.fitMode === 'cover'
                                    ? 'bg-[#144530] text-white'
                                    : 'text-[#524C43] dark:text-white/70'
                                }`}
                              >
                                {isBn ? 'ফিল' : 'Fill'}
                              </button>
                            </div>
                          )}
                          {[
                            { id: 'auto', label: 'Auto' },
                            { id: '#FFFFFF', color: '#FFFFFF' },
                            { id: '#FAF5EA', color: '#FAF5EA' },
                            { id: '#0D0E10', color: '#0D0E10' },
                          ].map((sw) => (
                            <button
                              key={sw.id}
                              type="button"
                              onClick={() => setTransform((t) => ({ ...t, padBg: sw.id }))}
                              className={`h-7 px-1.5 rounded-md border text-[10px] font-bold cursor-pointer inline-flex items-center ${
                                transform.padBg === sw.id
                                  ? 'border-[#144530] bg-[#144530]/10 text-[#144530] dark:text-emerald-300'
                                  : 'border-[#DDD3C1] dark:border-white/10 text-[#5C564D] dark:text-white/75'
                              }`}
                            >
                              {sw.color ? (
                                <span
                                  className="w-3.5 h-3.5 rounded-full border border-black/20"
                                  style={{ backgroundColor: sw.color }}
                                />
                              ) : (
                                sw.label
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: MAGNIFIER LENS */}
                  {studioTab === 'lens' && (
                    <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-2.5">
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
                        <label className="space-y-0.5 block">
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

                        <label className="space-y-0.5 block">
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
                            onChange={(e) =>
                              updateActiveLens({ radiusPct: Number(e.target.value) })
                            }
                            className="w-full accent-[#144530]"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-[#5C564D] dark:text-white/70">
                            {isBn ? 'মেটাল:' : 'Metal:'}
                          </span>
                          {(Object.keys(FRAME_METALS) as Array<MagnifierLens['frameId']>).map(
                            (fid) => {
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
                            },
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 text-[11px] font-semibold text-[#3C3730] dark:text-white/80 flex-wrap">
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={activeLens.showHandle}
                              onChange={(e) =>
                                updateActiveLens({ showHandle: e.target.checked })
                              }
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
                              onChange={(e) =>
                                updateActiveLens({ showGlass: e.target.checked })
                              }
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
                              : 'Optional label under lens'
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

                  {/* TAB 3: COLOR & TONE */}
                  {studioTab === 'color' && (
                    <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-2.5">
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
                              className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold cursor-pointer border transition ${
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

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                        <label className="space-y-0.5 block">
                          <div className="flex justify-between text-[11px] font-bold text-[#141311] dark:text-white">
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
                          <div className="flex justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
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
                          <div className="flex justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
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
                          <div className="flex justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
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
                              setAdjustments((a) => ({
                                ...a,
                                brightness: Number(e.target.value),
                              }));
                            }}
                            className="w-full accent-[#144530]"
                          />
                        </label>

                        <label className="space-y-0.5 block">
                          <div className="flex justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                            <span>{isBn ? 'স্যাচুরেশন' : 'Saturation'}</span>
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
                              setAdjustments((a) => ({
                                ...a,
                                saturation: Number(e.target.value),
                              }));
                            }}
                            className="w-full accent-[#144530]"
                          />
                        </label>

                        <label className="space-y-0.5 block">
                          <div className="flex justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
                            <span>{isBn ? 'ওয়ার্মথ (উষ্ণতা)' : 'Warmth'}</span>
                            <span className="tabular-nums text-[#144530] dark:text-emerald-300">
                              {adjustments.warmth > 0 ? `+${adjustments.warmth}` : adjustments.warmth}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-50}
                            max={50}
                            value={adjustments.warmth}
                            onChange={(e) => {
                              setActivePresetId('custom');
                              setAdjustments((a) => ({ ...a, warmth: Number(e.target.value) }));
                            }}
                            className="w-full accent-[#B88435]"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* TAB 4: BACKGROUND REMOVAL */}
                  {studioTab === 'bg' && (
                    <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[12px] font-bold text-[#1A1916] dark:text-white">
                            {isBn ? 'ব্যাকগ্রাউন্ড রিমুভ' : 'Remove Background'}
                          </div>
                          <div className="text-[10.5px] text-[#6B6458] dark:text-white/60">
                            {isBn
                              ? 'এক রঙের ব্যাকগ্রাউন্ড সরিয়ে নতুন স্টুডিও কালার দিন'
                              : 'Removes studio backdrop while keeping fabric edges smooth'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setBgRemove((b) => ({ ...b, enabled: !b.enabled }))}
                          className={`h-8 px-3 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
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
                              <div className="flex justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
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
                                  setBgRemove((b) => ({
                                    ...b,
                                    tolerance: Number(e.target.value),
                                  }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>

                            <label className="space-y-0.5 block">
                              <div className="flex justify-between text-[11px] font-bold text-[#3C3730] dark:text-white/85">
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
                                  setBgRemove((b) => ({
                                    ...b,
                                    feather: Number(e.target.value),
                                  }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>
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
                        </>
                      )}
                    </div>
                  )}

                  {/* TAB 5: LOGO WATERMARK */}
                  {studioTab === 'wm' && (
                    <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[12px] font-bold text-[#1A1916] dark:text-white">
                            {isBn ? 'SheVeils ওয়াটারমার্ক' : 'SheVeils Watermark'}
                          </div>
                          <div className="text-[10.5px] text-[#6B6458] dark:text-white/60">
                            {isBn
                              ? 'ছবিতে নরম লোগো ওয়াটারমার্ক বসিয়ে নিন'
                              : 'Stamp official SheVeils logo anywhere on photo'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setWatermark((w) => ({ ...w, enabled: !w.enabled }))}
                          className={`h-8 px-3 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
                            watermark.enabled
                              ? 'bg-[#144530] text-white'
                              : 'bg-[#EAE3D5] text-[#4C463D]'
                          }`}
                        >
                          {watermark.enabled
                            ? isBn
                              ? 'চালু আছে'
                              : 'ON'
                            : isBn
                              ? 'চালু করুন'
                              : 'Turn ON'}
                        </button>
                      </div>

                      {watermark.enabled && (
                        <>
                          <div className="inline-flex rounded-lg p-0.5 bg-[#F0EAE0] dark:bg-white/10">
                            <button
                              type="button"
                              onClick={() => setWatermark((w) => ({ ...w, style: 'soft-white' }))}
                              className={`h-7 px-3 rounded-md text-[11px] font-bold cursor-pointer ${
                                watermark.style === 'soft-white'
                                  ? 'bg-[#144530] text-white'
                                  : 'text-[#524C43] dark:text-white/70'
                              }`}
                            >
                              {isBn ? 'সাদা হালকা' : 'Soft White'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setWatermark((w) => ({ ...w, style: 'dark' }))}
                              className={`h-7 px-3 rounded-md text-[11px] font-bold cursor-pointer ${
                                watermark.style === 'dark'
                                  ? 'bg-[#144530] text-white'
                                  : 'text-[#524C43] dark:text-white/70'
                              }`}
                            >
                              {isBn ? 'গাঢ় সবুজ' : 'Dark Green'}
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                            <label className="space-y-0.5 block">
                              <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                                <span>{isBn ? 'স্বচ্ছতা' : 'Opacity'}</span>
                                <span>{Math.round(watermark.opacity * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min={0.08}
                                max={0.7}
                                step={0.02}
                                value={watermark.opacity}
                                onChange={(e) =>
                                  setWatermark((w) => ({ ...w, opacity: Number(e.target.value) }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>
                            <label className="space-y-0.5 block">
                              <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                                <span>{isBn ? 'সাইজ' : 'Size'}</span>
                                <span>{Math.round(watermark.scale * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min={0.14}
                                max={0.65}
                                step={0.02}
                                value={watermark.scale}
                                onChange={(e) =>
                                  setWatermark((w) => ({ ...w, scale: Number(e.target.value) }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>
                            <label className="space-y-0.5 block">
                              <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                                <span>{isBn ? 'ডানে-বামে' : 'Pos X'}</span>
                                <span>{Math.round(watermark.x * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min={0.12}
                                max={0.88}
                                step={0.02}
                                value={watermark.x}
                                onChange={(e) =>
                                  setWatermark((w) => ({ ...w, x: Number(e.target.value) }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>
                            <label className="space-y-0.5 block">
                              <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                                <span>{isBn ? 'উপরে-নিচে' : 'Pos Y'}</span>
                                <span>{Math.round(watermark.y * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min={0.12}
                                max={0.88}
                                step={0.02}
                                value={watermark.y}
                                onChange={(e) =>
                                  setWatermark((w) => ({ ...w, y: Number(e.target.value) }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>
                            <label className="space-y-0.5 block col-span-2">
                              <div className="flex justify-between text-[10.5px] font-bold text-[#3C3730] dark:text-white/85">
                                <span>{isBn ? 'কোণ / অ্যাঙ্গেল' : 'Angle'}</span>
                                <span>{watermark.angle}°</span>
                              </div>
                              <input
                                type="range"
                                min={-25}
                                max={25}
                                step={1}
                                value={watermark.angle}
                                onChange={(e) =>
                                  setWatermark((w) => ({ ...w, angle: Number(e.target.value) }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* TAB 6: DRAGGABLE TEXT / PRICE BADGE */}
                  {studioTab === 'text' && (
                    <div className="bg-white dark:bg-white/5 border border-[#E3DAC9] dark:border-white/10 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[12px] font-bold text-[#1A1916] dark:text-white">
                            {isBn ? 'প্রাইস বা টেক্সট ব্যাজ' : 'Text / Price Badge'}
                          </div>
                          <div className="text-[10.5px] text-[#6B6458] dark:text-white/60">
                            {isBn
                              ? 'চালু করে ছবির ওপর টেনে যেকোনো জায়গায় বসান'
                              : 'Drag badge directly on canvas to place anywhere'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTextBadge((b) => ({ ...b, enabled: !b.enabled }))}
                          className={`h-8 px-3 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
                            textBadge.enabled
                              ? 'bg-[#144530] text-white'
                              : 'bg-[#EAE3D5] text-[#4C463D]'
                          }`}
                        >
                          {textBadge.enabled
                            ? isBn
                              ? 'চালু আছে'
                              : 'ON'
                            : isBn
                              ? 'চালু করুন'
                              : 'Turn ON'}
                        </button>
                      </div>

                      {textBadge.enabled && (
                        <>
                          <input
                            type="text"
                            value={textBadge.text}
                            onChange={(e) => setTextBadge((b) => ({ ...b, text: e.target.value }))}
                            placeholder={isBn ? 'যেমন: ৳250 বা Original' : 'e.g. ৳250 or In Stock'}
                            className="w-full h-9 px-3 rounded-lg bg-[#F7F3EB] dark:bg-white/10 border border-[#DFD5C3] dark:border-white/10 text-[12px] font-semibold text-[#1A1916] dark:text-white outline-none focus:border-[#144530]"
                          />

                          <div className="flex flex-wrap gap-1">
                            {QUICK_TEXT_BADGES.map((txt) => (
                              <button
                                key={txt}
                                type="button"
                                onClick={() => setTextBadge((b) => ({ ...b, text: txt }))}
                                className="px-2 py-0.5 rounded-md bg-[#F2ECE0] dark:bg-white/10 hover:bg-[#E5DCCB] text-[10.5px] font-bold text-[#474137] dark:text-white/80 cursor-pointer"
                              >
                                {txt}
                              </button>
                            ))}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              {(Object.keys(BADGE_STYLES) as Array<TextBadge['style']>).map(
                                (st) => {
                                  const cfg = BADGE_STYLES[st];
                                  const active = textBadge.style === st;
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => setTextBadge((b) => ({ ...b, style: st }))}
                                      className={`h-7 px-2.5 rounded-lg border text-[10.5px] font-bold cursor-pointer ${
                                        active
                                          ? 'border-[#144530] ring-1 ring-[#144530]'
                                          : 'border-[#DDD3C1] dark:border-white/15'
                                      }`}
                                      style={{ backgroundColor: cfg.bg, color: cfg.fg }}
                                    >
                                      {isBn ? cfg.labelBn : cfg.labelEn}
                                    </button>
                                  );
                                },
                              )}
                            </div>

                            <label className="flex items-center gap-2 text-[10.5px] font-bold text-[#3C3730] dark:text-white/85 min-w-[130px] flex-1 max-w-[180px]">
                              <span className="shrink-0">{isBn ? 'সাইজ' : 'Size'}</span>
                              <input
                                type="range"
                                min={0.032}
                                max={0.095}
                                step={0.002}
                                value={textBadge.sizePct}
                                onChange={(e) =>
                                  setTextBadge((b) => ({
                                    ...b,
                                    sizePct: Number(e.target.value),
                                  }))
                                }
                                className="w-full accent-[#144530]"
                              />
                            </label>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Bottom Export & Save Bar (hidden on AI Clean tab which has its own lossless download bar) */}
        {studioTab !== 'ai-clean' && (
          <div className="px-3.5 py-2.5 pb-[max(12px,env(safe-area-inset-bottom))] bg-[#F3EDE1] dark:bg-[#1C2026] border-t border-[#E0D6C4] dark:border-white/10 flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="inline-flex rounded-xl p-0.5 bg-[#E3DAC9] dark:bg-white/10 shrink-0">
              <button
                type="button"
                onClick={() => setExportFormat('png')}
                className={`h-8 px-2 rounded-lg text-[10.5px] font-extrabold cursor-pointer ${
                  exportFormat === 'png'
                    ? 'bg-[#144530] text-white'
                    : 'text-[#524C43] dark:text-white/75'
                }`}
              >
                PNG
              </button>
              <button
                type="button"
                disabled={isTransparent}
                onClick={() => setExportFormat('jpg')}
                className={`h-8 px-2 rounded-lg text-[10.5px] font-extrabold cursor-pointer disabled:opacity-40 ${
                  exportFormat === 'jpg' && !isTransparent
                    ? 'bg-[#144530] text-white'
                    : 'text-[#524C43] dark:text-white/75'
                }`}
              >
                JPG
              </button>
            </div>

            {onSaveToProduct && (
              <button
                type="button"
                disabled={!loadedImg || exporting !== null}
                onClick={() => void handleSaveProduct()}
                title={isBn ? 'প্রোডাক্টের ছবি হিসেবে সেভ করুন' : 'Save directly to product'}
                className="h-9 px-3 rounded-xl bg-[#B88435] hover:bg-[#a0712c] text-white text-[11.5px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {exporting === 'save' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{isBn ? 'সেভ' : 'Save'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={!loadedImg || exporting !== null}
              onClick={() => void handleExport(false)}
              className="flex-1 min-w-[115px] h-9 px-3 rounded-xl bg-[#144530] hover:bg-[#0f3625] text-white text-[12px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {exporting === 'dl' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>{isBn ? 'HD ডাউনলোড' : 'HD Download'}</span>
            </button>

            <button
              type="button"
              disabled={!loadedImg || exporting !== null}
              onClick={() => void handleExport(true)}
              aria-label={isBn ? 'শেয়ার' : 'Share'}
              className="h-9 px-3 rounded-xl bg-white dark:bg-white/10 border border-[#CFC5B2] dark:border-white/15 text-[#144530] dark:text-white text-[12px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
            >
              {exporting === 'share' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">{isBn ? 'শেয়ার' : 'Share'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
