import {
  buildProcessedPhotoCanvas,
  DEFAULT_BG_REMOVE,
  DEFAULT_TRANSFORM,
} from './photoEditor';
import {
  getFontById,
  STUDIO_BG_PRESETS,
  type BadgeLayer,
  type BackgroundFrameStyle,
  type BackgroundPatternKind,
  type ImageLayer,
  type ImageMaskShape,
  type LogoLayer,
  type MagnifierState,
  type MagnifierStyle,
  type ShapeLayer,
  type StickerLayer,
  type StudioDocument,
  type StudioLayer,
  type TextLayer,
} from './studioTemplates';

export interface LayerBounds {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotationRad: number;
}

const imageElCache = new Map<string, Promise<HTMLImageElement | null>>();
const processedLayerCache = new Map<string, HTMLCanvasElement>();
const maskCanvasCache = new Map<string, HTMLCanvasElement>();
const tintedLogoCache = new Map<string, HTMLCanvasElement>();

export function clearStudioCaches(): void {
  processedLayerCache.clear();
  maskCanvasCache.clear();
  tintedLogoCache.clear();
}

export function loadImageCached(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  const existing = imageElCache.get(src);
  if (existing) return existing;
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  imageElCache.set(src, p);
  return p;
}

export function getImageElSync(src: string): HTMLImageElement | null {
  if (!src) return null;
  const img = syncImageMap.get(src);
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

const syncImageMap = new Map<string, HTMLImageElement>();

export function preloadImageSync(src: string, onReady?: () => void): HTMLImageElement | null {
  if (!src) return null;
  const existing = syncImageMap.get(src);
  if (existing) {
    if (existing.complete && existing.naturalWidth > 0) return existing;
    return null;
  }
  const img = new Image();
  if (/^https?:\/\//i.test(src)) {
    img.crossOrigin = 'anonymous';
  }
  img.onload = () => onReady?.();
  img.onerror = () => {
    syncImageMap.delete(src);
  };
  syncImageMap.set(src, img);
  img.src = src;
  return null;
}

function getProcessedImageCanvas(
  layer: ImageLayer,
  img: HTMLImageElement,
  qualityEdge: number,
  liveMaskCanvas?: HTMLCanvasElement | null,
): HTMLCanvasElement {
  const needsFx =
    layer.bgRemoveEnabled ||
    layer.brightness !== 0 ||
    layer.contrast !== 0 ||
    layer.saturation !== 0 ||
    layer.blacks !== 0 ||
    layer.warmth !== 0 ||
    layer.sharpness !== 0 ||
    layer.flipH ||
    layer.flipV;

  const edgeShrink = Math.max(0, Math.min(4, Math.round(layer.bgEdgeShrink || 0)));
  const cacheKey = `${layer.id}|${qualityEdge}|${layer.src.slice(-32)}|${layer.bgRemoveEnabled ? `col:${layer.bgRemoveMode || 'auto'}:${layer.bgTargetColor || ''}:${layer.bgTolerance}:${layer.bgFeather}:${edgeShrink}:${layer.bgRemoveHoles ? 1 : 0}:${layer.bgDecontaminate === false ? 0 : 1}` : '0'}|${layer.brightness}:${layer.contrast}:${layer.saturation}:${layer.blacks}:${layer.warmth}:${layer.sharpness}|${layer.flipH ? 1 : 0}${layer.flipV ? 1 : 0}`;

  let fxCanvas: HTMLCanvasElement;
  const hit = processedLayerCache.get(cacheKey);
  if (hit) {
    fxCanvas = hit;
  } else {
    if (!needsFx) {
      const c = document.createElement('canvas');
      const nw = img.naturalWidth || 1000;
      const nh = img.naturalHeight || 1000;
      const s = Math.min(1, qualityEdge / Math.max(nw, nh));
      c.width = Math.max(32, Math.round(nw * s));
      c.height = Math.max(32, Math.round(nh * s));
      const cx = c.getContext('2d');
      if (cx) {
        cx.imageSmoothingEnabled = true;
        cx.imageSmoothingQuality = 'high';
        cx.drawImage(img, 0, 0, c.width, c.height);
      }
      fxCanvas = c;
    } else {
      fxCanvas = buildProcessedPhotoCanvas({
        img,
        maxEdge: qualityEdge,
        adjustments: {
          brightness: layer.brightness,
          contrast: layer.contrast,
          saturation: layer.saturation,
          warmth: layer.warmth,
          blacks: layer.blacks,
          sharpness: layer.sharpness,
        },
        bgRemove: {
          ...DEFAULT_BG_REMOVE,
          enabled: layer.bgRemoveEnabled,
          mode: layer.bgRemoveMode || 'auto',
          targetColor: layer.bgTargetColor,
          tolerance: layer.bgTolerance,
          feather: layer.bgFeather,
          edgeShrink,
          removeInnerHoles: Boolean(layer.bgRemoveHoles),
          decontaminateEdge: layer.bgDecontaminate !== false,
          backdrop: 'transparent',
        },
        transform: {
          ...DEFAULT_TRANSFORM,
          flipH: layer.flipH,
          flipV: layer.flipV,
        },
      });
    }
    if (processedLayerCache.size > 16) {
      const firstKey = processedLayerCache.keys().next().value;
      if (firstKey) processedLayerCache.delete(firstKey);
    }
    processedLayerCache.set(cacheKey, fxCanvas);
  }

  // Apply non-destructive eraser mask if present
  const maskSource = liveMaskCanvas || (layer.maskDataUrl ? getMaskCanvasSync(layer.id, layer.maskDataUrl) : null);
  if (!maskSource) return fxCanvas;

  const masked = document.createElement('canvas');
  masked.width = fxCanvas.width;
  masked.height = fxCanvas.height;
  const mctx = masked.getContext('2d');
  if (!mctx) return fxCanvas;
  mctx.drawImage(fxCanvas, 0, 0);
  mctx.globalCompositeOperation = 'destination-in';
  mctx.drawImage(maskSource, 0, 0, masked.width, masked.height);
  mctx.globalCompositeOperation = 'source-over';
  return masked;
}

function getMaskCanvasSync(layerId: string, maskDataUrl: string): HTMLCanvasElement | null {
  const key = `${layerId}|${maskDataUrl.slice(-40)}|${maskDataUrl.length}`;
  const cached = maskCanvasCache.get(key);
  if (cached) return cached;
  const img = syncImageMap.get(maskDataUrl);
  if (img && img.complete && img.naturalWidth > 0) {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const cx = c.getContext('2d');
    if (cx) cx.drawImage(img, 0, 0);
    if (maskCanvasCache.size > 12) {
      const fk = maskCanvasCache.keys().next().value;
      if (fk) maskCanvasCache.delete(fk);
    }
    maskCanvasCache.set(key, c);
    return c;
  }
  return null;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

let cachedPaperGrainCanvas: HTMLCanvasElement | null = null;

function getPaperGrainCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (cachedPaperGrainCanvas) return cachedPaperGrainCanvas;
  const size = 128;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  const img = tctx.createImageData(size, size);
  const d = img.data;
  // Deterministic monochrome grain so preview & HD export match identically
  let seed = 133791;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.round(nextRand() * 255);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = Math.round(nextRand() * 115 + 25);
  }
  tctx.putImageData(img, 0, 0);
  cachedPaperGrainCanvas = tile;
  return tile;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#000000').trim().replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(0,0,0,${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

function drawBackgroundPattern(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: BackgroundPatternKind,
  color: string,
  opacity: number,
) {
  if (!kind || kind === 'none' || opacity <= 0) return;
  const alpha = Math.max(0, Math.min(1, opacity / 100));
  const unit = Math.max(12, Math.round(Math.min(w, h) / 24));
  ctx.save();

  if (kind === 'paper-grain') {
    const tile = getPaperGrainCanvas();
    if (tile) {
      const pattern = ctx.createPattern(tile, 'repeat');
      if (pattern) {
        ctx.globalAlpha = Math.min(1, alpha * 1.15);
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, w, h);
      }
    }
    ctx.restore();
    return;
  }

  const strokeCol = hexToRgba(color || '#111111', alpha);
  ctx.strokeStyle = strokeCol;
  ctx.fillStyle = strokeCol;

  if (kind === 'linen') {
    const step = Math.max(8, Math.round(unit * 0.28));
    ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.0012));
    ctx.beginPath();
    for (let x = 0; x < w; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    ctx.stroke();
    ctx.strokeStyle = hexToRgba(color || '#111111', alpha * 0.72);
    ctx.beginPath();
    for (let y = 0; y < h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
  } else if (kind === 'dots') {
    const step = Math.max(18, Math.round(unit * 0.9));
    const r = Math.max(1.4, Math.min(w, h) * 0.0034);
    for (let y = step / 2; y < h; y += step) {
      for (let x = step / 2; x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === 'grid') {
    const step = Math.max(24, Math.round(unit * 1.25));
    ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.0015));
    ctx.beginPath();
    for (let x = 0; x < w; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = 0; y < h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
  } else if (kind === 'diagonal') {
    const step = Math.max(20, Math.round(unit * 0.95));
    ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.0018));
    ctx.beginPath();
    for (let d = -h; d < w + h; d += step) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d + h, h);
    }
    ctx.stroke();
  } else if (kind === 'lattice') {
    const step = Math.max(32, Math.round(unit * 1.55));
    ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.0016));
    ctx.beginPath();
    for (let d = -h; d < w + h; d += step) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d + h, h);
      ctx.moveTo(d, h);
      ctx.lineTo(d + h, 0);
    }
    ctx.stroke();
  }

  ctx.restore();
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  doc: StudioDocument,
  isExport: boolean,
  onImageLoaded?: () => void,
) {
  const preset = STUDIO_BG_PRESETS.find((p) => p.id === doc.bgPresetId);
  const mode = doc.bgMode || (preset?.type === 'transparent' ? 'transparent' : 'preset');

  if (mode === 'transparent' || (!doc.bgMode && (!preset || preset.type === 'transparent'))) {
    ctx.clearRect(0, 0, w, h);
    if (!isExport) {
      const cell = Math.max(16, Math.round(Math.min(w, h) / 28));
      for (let y = 0; y < h; y += cell) {
        for (let x = 0; x < w; x += cell) {
          const even = (x / cell + y / cell) % 2 === 0;
          ctx.fillStyle = even ? '#E5E7EB' : '#F9FAFB';
          ctx.fillRect(x, y, cell, cell);
        }
      }
    }
    return;
  }

  // 1) Base Fill: solid / gradient / image / preset
  if (mode === 'solid') {
    ctx.fillStyle = doc.customBgColor || preset?.colorA || '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
  } else if (mode === 'gradient') {
    const colorA = doc.bgGradientColorA || preset?.colorA || '#FFFFFF';
    const colorB = doc.bgGradientColorB || preset?.colorB || '#D9DCE2';
    const gType = doc.bgGradientType || 'linear';
    if (gType === 'radial') {
      const rg = ctx.createRadialGradient(
        w * 0.5,
        h * 0.44,
        Math.min(w, h) * 0.04,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.72,
      );
      rg.addColorStop(0, colorA);
      rg.addColorStop(1, colorB);
      ctx.fillStyle = rg;
    } else {
      const angle = typeof doc.bgGradientAngle === 'number' ? doc.bgGradientAngle : (preset?.angle ?? 155);
      const rad = (angle * Math.PI) / 180;
      const dx = Math.cos(rad) * w;
      const dy = Math.sin(rad) * h;
      const grad = ctx.createLinearGradient(
        w / 2 - dx / 2,
        h / 2 - dy / 2,
        w / 2 + dx / 2,
        h / 2 + dy / 2,
      );
      grad.addColorStop(0, colorA);
      grad.addColorStop(1, colorB);
      ctx.fillStyle = grad;
    }
    ctx.fillRect(0, 0, w, h);
  } else if (mode === 'image' && doc.bgImageSrc) {
    ctx.fillStyle = doc.customBgColor || '#141619';
    ctx.fillRect(0, 0, w, h);

    const img = preloadImageSync(doc.bgImageSrc, onImageLoaded);
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const fit = doc.bgImageFit || 'cover';
      const zoom = Math.max(1, Math.min(2.5, doc.bgImageZoom ?? 1));
      const panX = Math.max(-1, Math.min(1, doc.bgImagePanX ?? 0));
      const panY = Math.max(-1, Math.min(1, doc.bgImagePanY ?? 0));
      const scaleFactor = Math.min(w, h) / 1080;
      const blurPx = Math.max(0, (doc.bgImageBlur ?? 0) * scaleFactor);
      const brightness = 100 + Math.max(-60, Math.min(60, doc.bgImageBrightness ?? 0));
      const contrast = 100 + Math.max(-50, Math.min(50, doc.bgImageContrast ?? 0));

      let dw = w;
      let dh = h;
      const imgRatio = img.naturalWidth / img.naturalHeight;
      const canvasRatio = w / h;

      if (fit === 'cover') {
        if (imgRatio > canvasRatio) {
          dh = h;
          dw = h * imgRatio;
        } else {
          dw = w;
          dh = w / imgRatio;
        }
      } else if (fit === 'contain') {
        if (imgRatio > canvasRatio) {
          dw = w;
          dh = w / imgRatio;
        } else {
          dh = h;
          dw = h * imgRatio;
        }
      }

      dw *= zoom;
      dh *= zoom;

      // Extra bleed padding while blurred so edges stay solid without alpha fringes
      const bleed = blurPx > 0 ? blurPx * 2.4 : 0;
      const maxOffsetX = Math.max(0, (dw - w) / 2);
      const maxOffsetY = Math.max(0, (dh - h) / 2);
      const dx = (w - dw) / 2 - panX * maxOffsetX;
      const dy = (h - dh) / 2 - panY * maxOffsetY;

      ctx.save();
      if (blurPx > 0 || brightness !== 100 || contrast !== 100) {
        const parts: string[] = [];
        if (blurPx > 0) parts.push(`blur(${blurPx.toFixed(1)}px)`);
        if (brightness !== 100) parts.push(`brightness(${brightness}%)`);
        if (contrast !== 100) parts.push(`contrast(${contrast}%)`);
        ctx.filter = parts.join(' ');
      }
      ctx.drawImage(img, dx - bleed, dy - bleed, dw + bleed * 2, dh + bleed * 2);
      ctx.restore();
    }

    const overlayOp = doc.bgOverlayOpacity ?? 0;
    if (overlayOp > 0) {
      ctx.fillStyle = hexToRgba(doc.bgOverlayColor || '#000000', overlayOp / 100);
      ctx.fillRect(0, 0, w, h);
    }
  } else if (preset) {
    if (preset.type === 'solid') {
      ctx.fillStyle = preset.colorA;
      ctx.fillRect(0, 0, w, h);
    } else {
      const rad = ((preset.angle ?? 150) * Math.PI) / 180;
      const dx = Math.cos(rad) * w;
      const dy = Math.sin(rad) * h;
      const grad = ctx.createLinearGradient(
        w / 2 - dx / 2,
        h / 2 - dy / 2,
        w / 2 + dx / 2,
        h / 2 + dy / 2,
      );
      grad.addColorStop(0, preset.colorA);
      grad.addColorStop(1, preset.colorB || preset.colorA);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  } else {
    ctx.fillStyle = doc.customBgColor || '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
  }

  // 2) Optional procedural pattern texture
  if (doc.bgPattern && doc.bgPattern !== 'none') {
    const defaultPatColor =
      preset?.id === 'pure-black' ||
      preset?.id === 'obsidian-gold' ||
      preset?.id === 'royal-emerald' ||
      preset?.id === 'midnight-navy' ||
      preset?.id === 'maroon-eid' ||
      preset?.id === 'charcoal-matte'
        ? '#FFFFFF'
        : '#111111';
    drawBackgroundPattern(
      ctx,
      w,
      h,
      doc.bgPattern,
      doc.bgPatternColor || defaultPatColor,
      doc.bgPatternOpacity ?? 14,
    );
  }

  // 3) Key-light glow (manual overrides preset; solid mode stays flat unless user adds glow)
  if (typeof doc.bgGlowIntensity === 'number') {
    if (doc.bgGlowIntensity > 0) {
      const rg = ctx.createRadialGradient(
        w * 0.5,
        h * 0.44,
        Math.min(w, h) * 0.04,
        w * 0.5,
        h * 0.44,
        Math.max(w, h) * 0.58,
      );
      rg.addColorStop(0, hexToRgba(doc.bgGlowColor || '#FFFFFF', (doc.bgGlowIntensity / 100) * 0.55));
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }
  } else if (mode === 'preset' && preset?.glow) {
    const rg = ctx.createRadialGradient(
      w * 0.5,
      h * 0.44,
      Math.min(w, h) * 0.04,
      w * 0.5,
      h * 0.44,
      Math.max(w, h) * 0.58,
    );
    rg.addColorStop(0, preset.glow);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  }

  // 4) Edge vignette (manual overrides preset default)
  const isDarkPreset =
    preset?.id === 'royal-emerald' ||
    preset?.id === 'obsidian-gold' ||
    preset?.id === 'midnight-navy' ||
    preset?.id === 'maroon-eid' ||
    preset?.id === 'charcoal-matte';

  const manualVignette = typeof doc.bgVignette === 'number' ? doc.bgVignette : null;
  const vignetteStrength = manualVignette !== null
    ? manualVignette / 100
    : mode === 'preset' && isDarkPreset
      ? 0.34
      : 0;

  if (vignetteStrength > 0) {
    const vig = ctx.createRadialGradient(
      w * 0.5,
      h * 0.46,
      Math.min(w, h) * 0.25,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.74,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, vignetteStrength)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }
}

function drawFrameOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  frame: BackgroundFrameStyle,
) {
  if (frame === 'none') return;
  const m = Math.round(Math.min(w, h) * 0.032);
  ctx.save();
  if (frame === 'gold-double') {
    const lw1 = Math.max(2, Math.round(Math.min(w, h) * 0.0038));
    ctx.strokeStyle = 'rgba(218, 181, 88, 0.78)';
    ctx.lineWidth = lw1;
    ctx.strokeRect(m, m, w - m * 2, h - m * 2);
    const m2 = m + Math.max(7, Math.round(Math.min(w, h) * 0.012));
    ctx.strokeStyle = 'rgba(218, 181, 88, 0.38)';
    ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.0018));
    ctx.strokeRect(m2, m2, w - m2 * 2, h - m2 * 2);

    // Subtle diamond corner studs between outer & inner border
    const d = Math.max(3.5, lw1 * 1.15);
    const pts: Array<[number, number]> = [
      [m, m],
      [w - m, m],
      [m, h - m],
      [w - m, h - m],
    ];
    ctx.fillStyle = 'rgba(223, 182, 96, 0.9)';
    for (const [px, py] of pts) {
      ctx.beginPath();
      ctx.moveTo(px, py - d);
      ctx.lineTo(px + d, py);
      ctx.lineTo(px, py + d);
      ctx.lineTo(px - d, py);
      ctx.closePath();
      ctx.fill();
    }
  } else if (frame === 'emerald-border') {
    ctx.strokeStyle = 'rgba(17, 74, 49, 0.8)';
    ctx.lineWidth = Math.max(3, Math.round(Math.min(w, h) * 0.008));
    ctx.strokeRect(m * 0.65, m * 0.65, w - m * 1.3, h - m * 1.3);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
    ctx.lineWidth = Math.max(1.2, Math.round(Math.min(w, h) * 0.002));
    const inset = m * 1.15;
    ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  } else if (frame === 'arch-frame') {
    const drawArchPath = (ax: number, ay: number, aw: number, ah: number) => {
      const archR = Math.min(aw / 2, ah * 0.42);
      ctx.beginPath();
      ctx.moveTo(ax, ay + ah);
      ctx.lineTo(ax, ay + archR);
      ctx.arc(ax + aw / 2, ay + archR, aw / 2, Math.PI, 0, false);
      ctx.lineTo(ax + aw, ay + ah);
      ctx.closePath();
    };
    ctx.strokeStyle = 'rgba(218, 181, 88, 0.72)';
    ctx.lineWidth = Math.max(2, Math.round(Math.min(w, h) * 0.0042));
    drawArchPath(m * 1.5, m * 1.3, w - m * 3, h - m * 2.6);
    ctx.stroke();

    const gap = Math.max(8, Math.round(Math.min(w, h) * 0.014));
    ctx.strokeStyle = 'rgba(218, 181, 88, 0.34)';
    ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.0018));
    drawArchPath(m * 1.5 + gap, m * 1.3 + gap, w - (m * 1.5 + gap) * 2, h - (m * 1.3 + gap) * 2);
    ctx.stroke();
  } else if (frame === 'wave-footer') {
    const bandTop = h * 0.905;
    ctx.fillStyle = '#114A31';
    ctx.fillRect(0, 0, w, Math.max(6, Math.round(h * 0.012)));

    // Soft gold wave crest
    ctx.beginPath();
    ctx.moveTo(0, bandTop + h * 0.012);
    ctx.bezierCurveTo(w * 0.28, bandTop - h * 0.025, w * 0.62, bandTop + h * 0.04, w, bandTop);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = '#16653E';
    ctx.fill();

    // Primary deep emerald wave footer
    ctx.beginPath();
    ctx.moveTo(0, bandTop + h * 0.024);
    ctx.bezierCurveTo(w * 0.3, bandTop - h * 0.006, w * 0.68, bandTop + h * 0.048, w, bandTop + h * 0.016);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = '#0D3F2A';
    ctx.fill();

    // Gold hairline ridge
    ctx.beginPath();
    ctx.moveTo(0, bandTop + h * 0.024);
    ctx.bezierCurveTo(w * 0.3, bandTop - h * 0.006, w * 0.68, bandTop + h * 0.048, w, bandTop + h * 0.016);
    ctx.strokeStyle = 'rgba(218, 179, 86, 0.72)';
    ctx.lineWidth = Math.max(2, Math.round(h * 0.0025));
    ctx.stroke();
  } else if (frame === 'corner-flourish') {
    const arm = Math.min(w, h) * 0.095;
    const lw = Math.max(2.5, Math.min(w, h) * 0.0042);
    ctx.strokeStyle = 'rgba(223, 182, 96, 0.8)';
    ctx.lineWidth = lw;
    ctx.lineCap = 'square';
    // Outer fine hairline border
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.max(1.2, lw * 0.45);
    ctx.strokeRect(m, m, w - m * 2, h - m * 2);
    ctx.globalAlpha = 1;
    ctx.lineWidth = lw;

    const corners: Array<[number, number, number, number]> = [
      [m, m, 1, 1],
      [w - m, m, -1, 1],
      [m, h - m, 1, -1],
      [w - m, h - m, -1, -1],
    ];
    for (const [x0, y0, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x0, y0 + sy * arm);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x0 + sx * arm, y0);
      ctx.stroke();
      // Small diamond accent
      ctx.beginPath();
      const d = Math.max(4, lw * 1.45);
      const cx = x0 + sx * d * 2.2;
      const cy = y0 + sy * d * 2.2;
      ctx.moveTo(cx, cy - d);
      ctx.lineTo(cx + d, cy);
      ctx.lineTo(cx, cy + d);
      ctx.lineTo(cx - d, cy);
      ctx.closePath();
      ctx.fillStyle = 'rgba(223, 182, 96, 0.85)';
      ctx.fill();
    }
  } else if (frame === 'split-panel') {
    ctx.fillStyle = 'rgba(17, 74, 49, 0.075)';
    ctx.fillRect(0, 0, w * 0.46, h);
    const barW = Math.max(2, Math.round(w * 0.0032));
    ctx.fillStyle = 'rgba(198, 154, 66, 0.75)';
    ctx.fillRect(w * 0.46, 0, barW, h);
    ctx.strokeStyle = 'rgba(198, 154, 66, 0.28)';
    ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.002));
    ctx.strokeRect(m, m, w - m * 2, h - m * 2);
  }
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  letterSpacing: number,
): string[] {
  const paragraphs = (text || '').split('\n');
  const lines: string[] = [];
  const measureWithSpacing = (s: string) => {
    if (!letterSpacing) return ctx.measureText(s).width;
    return ctx.measureText(s).width + Math.max(0, s.length - 1) * letterSpacing;
  };
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${cur} ${words[i]}`;
      if (measureWithSpacing(candidate) <= maxW) {
        cur = candidate;
      } else {
        lines.push(cur);
        cur = words[i];
      }
    }
    lines.push(cur);
  }
  return lines.length > 0 ? lines : [''];
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
  align: 'left' | 'center' | 'right',
  mode: 'fill' | 'stroke',
) {
  if (!letterSpacing) {
    ctx.textAlign = align;
    if (mode === 'stroke') ctx.strokeText(text, x, y);
    else ctx.fillText(text, x, y);
    return;
  }
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * letterSpacing;
  let curX = align === 'center' ? x - totalW / 2 : align === 'right' ? x - totalW : x;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    if (mode === 'stroke') ctx.strokeText(chars[i], curX, y);
    else ctx.fillText(chars[i], curX, y);
    curX += widths[i] + letterSpacing;
  }
}

function drawBadgeLayer(
  ctx: CanvasRenderingContext2D,
  layer: BadgeLayer,
  cw: number,
  ch: number,
): LayerBounds {
  const fontFamily = getFontById(layer.fontId || 'jakarta').family;
  const heightScale = Math.max(0.7, Math.min(1.5, layer.heightScale ?? 1));
  const rawPrice = (layer.price ?? '').trim();
  const currency = layer.currency ?? '';
  const priceText = `${currency}${rawPrice || '0'}`;
  const rawOld = (layer.oldPrice || '').trim();
  const oldPriceText = rawOld ? `${currency}${rawOld}` : '';
  const labelText = (layer.label || '').trim();

  const cx = layer.x * cw;
  const cy = layer.y * ch;
  const minBaseW = cw * layer.widthFrac * layer.scale;
  const baseFontPx = Math.max(18, Math.round(cw * 0.044 * layer.scale));

  // Measure actual text so wide prices (e.g. ৳12,500 or ৯৯০ টাকা) NEVER clip or look cramped
  ctx.save();
  ctx.font = `800 ${baseFontPx}px ${fontFamily}`;
  const priceW = ctx.measureText(priceText).width;
  ctx.font = `600 ${Math.round(baseFontPx * 0.56)}px ${fontFamily}`;
  const oldW = oldPriceText ? ctx.measureText(oldPriceText).width : 0;
  ctx.font = `700 ${Math.round(baseFontPx * 0.36)}px ${fontFamily}`;
  const labelW = labelText ? ctx.measureText(labelText).width : 0;
  ctx.restore();

  const isInlineOld =
    (layer.variant === 'discount-slash' || layer.variant === 'bold-banner' || layer.variant === 'emerald-pill' || layer.variant === 'glass-pill' || layer.variant === 'minimal-card' || layer.variant === 'luxury-gold' || layer.variant === 'hanging-tag') &&
    Boolean(oldPriceText);

  const inlineGap = isInlineOld ? baseFontPx * 0.35 : 0;
  const neededTextW = Math.max(
    priceW + (isInlineOld ? oldW + inlineGap : 0),
    labelW + baseFontPx * 0.4,
  );

  const isRound = layer.variant === 'starburst' || layer.variant === 'circle-seal';
  let baseW = Math.max(minBaseW, neededTextW + baseFontPx * 1.15);
  let bh = Math.max(baseFontPx * (labelText ? 2.15 : 1.72), minBaseW * 0.34) * heightScale;

  if (isRound) {
    const dim = Math.max(minBaseW, neededTextW * 1.48 + baseFontPx * 0.9);
    baseW = dim;
    bh = dim;
  } else if (layer.variant === 'hanging-tag') {
    baseW = Math.max(minBaseW, neededTextW + baseFontPx * 1.75);
    bh = Math.max(baseFontPx * (labelText ? 2.2 : 1.75), minBaseW * 0.42) * heightScale;
  } else if (layer.variant === 'ribbon-corner') {
    baseW = Math.max(minBaseW, neededTextW + baseFontPx * 2.1);
    bh = Math.max(baseFontPx * 1.65, minBaseW * 0.32) * heightScale;
  }

  const x = -baseW / 2;
  const y = -bh / 2;
  const borderLw = Math.max(0, (layer.borderWidth ?? 2) * (cw / 1080) * 1.25);
  const shadowOn = layer.shadowEnabled ?? true;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);

  if (shadowOn) {
    ctx.shadowColor = 'rgba(0,0,0,0.22)';
    ctx.shadowBlur = Math.max(10, bh * 0.22);
    ctx.shadowOffsetY = Math.max(3, bh * 0.08);
  }

  const drawPriceRow = (centerX: number, centerY: number, pSize: number, oldColor: string, strikeColor: string) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!oldPriceText) {
      ctx.fillStyle = layer.textColor;
      ctx.font = `800 ${Math.round(pSize)}px ${fontFamily}`;
      ctx.fillText(priceText, centerX, centerY);
      return;
    }
    const oSize = Math.round(pSize * 0.56);
    const gap = Math.max(8, pSize * 0.28);
    ctx.font = `600 ${oSize}px ${fontFamily}`;
    const ow = ctx.measureText(oldPriceText).width;
    ctx.font = `800 ${Math.round(pSize)}px ${fontFamily}`;
    const pw = ctx.measureText(priceText).width;
    const total = ow + gap + pw;
    const startX = centerX - total / 2;

    // Old price with crisp diagonal strikethrough
    const oldCx = startX + ow / 2;
    ctx.font = `600 ${oSize}px ${fontFamily}`;
    ctx.fillStyle = oldColor;
    ctx.fillText(oldPriceText, oldCx, centerY + 1);
    ctx.strokeStyle = strikeColor;
    ctx.lineWidth = Math.max(1.8, oSize * 0.1);
    ctx.beginPath();
    ctx.moveTo(oldCx - ow / 2 - 3, centerY + oSize * 0.18);
    ctx.lineTo(oldCx + ow / 2 + 3, centerY - oSize * 0.18);
    ctx.stroke();

    // Main current price
    ctx.font = `800 ${Math.round(pSize)}px ${fontFamily}`;
    ctx.fillStyle = layer.textColor;
    ctx.fillText(priceText, startX + ow + gap + pw / 2, centerY);
  };

  if (layer.variant === 'emerald-pill' || layer.variant === 'glass-pill') {
    const r = bh / 2;
    roundRectPath(ctx, x, y, baseW, bh, r);
    ctx.fillStyle = layer.variant === 'glass-pill' ? hexToRgba(layer.bgColor, 0.88) : layer.bgColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (borderLw > 0) {
      ctx.lineWidth = borderLw;
      ctx.strokeStyle = layer.accentColor;
      ctx.stroke();
    }
    const pSize = Math.min(baseFontPx * 1.05, bh * (labelText ? 0.44 : 0.52));
    if (labelText) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = layer.accentColor;
      ctx.font = `700 ${Math.max(10, Math.round(bh * 0.19))}px ${fontFamily}`;
      ctx.fillText(labelText, 0, -bh * 0.24);
    }
    drawPriceRow(0, labelText ? bh * 0.12 : 0.5, pSize, hexToRgba(layer.textColor, 0.55), '#EF4444');
  } else if (layer.variant === 'luxury-gold' || layer.variant === 'minimal-card') {
    const r = Math.min(20, Math.round(bh * 0.18));
    roundRectPath(ctx, x, y, baseW, bh, r);
    ctx.fillStyle = layer.bgColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (borderLw > 0) {
      ctx.strokeStyle = layer.accentColor;
      ctx.lineWidth = borderLw;
      ctx.stroke();
    }
    if (layer.variant === 'luxury-gold') {
      const inset = Math.max(5, bh * 0.085);
      roundRectPath(ctx, x + inset, y + inset, baseW - inset * 2, bh - inset * 2, Math.max(3, r - inset / 2));
      ctx.lineWidth = Math.max(1, borderLw * 0.45);
      ctx.strokeStyle = hexToRgba(layer.accentColor, 0.5);
      ctx.stroke();
    }
    const pSize = Math.min(baseFontPx * 1.04, bh * (labelText ? 0.42 : 0.5));
    if (labelText) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = layer.accentColor;
      ctx.font = `700 ${Math.max(10, Math.round(bh * 0.18))}px ${fontFamily}`;
      ctx.fillText(labelText, 0, -bh * 0.23);
    }
    drawPriceRow(0, labelText ? bh * 0.13 : 0.5, pSize, hexToRgba(layer.textColor, 0.45), layer.accentColor);
  } else if (layer.variant === 'discount-slash' || layer.variant === 'bold-banner') {
    const r = layer.variant === 'bold-banner' ? Math.round(bh * 0.16) : bh / 2;
    roundRectPath(ctx, x, y, baseW, bh, r);
    ctx.fillStyle = layer.bgColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (borderLw > 0) {
      ctx.lineWidth = borderLw;
      ctx.strokeStyle = layer.accentColor;
      ctx.stroke();
    }
    if (labelText) {
      const lblFont = Math.max(11, Math.round(bh * 0.2));
      ctx.font = `800 ${lblFont}px ${fontFamily}`;
      const lw = ctx.measureText(labelText).width;
      const pillW = Math.min(baseW * 0.72, lw + lblFont * 1.7);
      const pillH = lblFont * 1.6;
      roundRectPath(ctx, -pillW / 2, y - pillH * 0.52, pillW, pillH, pillH / 2);
      ctx.fillStyle = layer.accentColor;
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 0, y - pillH * 0.52 + pillH / 2 + 0.5);
    }
    const pSize = Math.min(baseFontPx * 1.08, bh * 0.48);
    drawPriceRow(0, labelText ? bh * 0.08 : 0.5, pSize, hexToRgba(layer.textColor, 0.58), '#EF4444');
  } else if (layer.variant === 'starburst') {
    // Refined 20-point scalloped boutique rosette seal
    const points = 20;
    const outerR = baseW / 2;
    const innerR = outerR * 0.88;
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / points - Math.PI / 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = layer.bgColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (borderLw > 0) {
      ctx.lineWidth = borderLw;
      ctx.strokeStyle = layer.accentColor;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, innerR * 0.87, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1, borderLw * 0.45);
    ctx.strokeStyle = hexToRgba(layer.accentColor, 0.55);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (labelText) {
      ctx.fillStyle = layer.accentColor;
      ctx.font = `700 ${Math.max(11, Math.round(baseW * 0.105))}px ${fontFamily}`;
      ctx.fillText(labelText, 0, -baseW * 0.175);
    }
    ctx.fillStyle = layer.textColor;
    ctx.font = `800 ${Math.round(Math.min(baseFontPx * 1.15, baseW * 0.25))}px ${fontFamily}`;
    ctx.fillText(priceText, 0, oldPriceText ? baseW * 0.025 : labelText ? baseW * 0.075 : 0);
    if (oldPriceText) {
      ctx.font = `600 ${Math.max(10, Math.round(baseW * 0.1))}px ${fontFamily}`;
      ctx.fillStyle = hexToRgba(layer.textColor, 0.65);
      const ow2 = ctx.measureText(oldPriceText).width;
      ctx.fillText(oldPriceText, 0, baseW * 0.205);
      ctx.strokeStyle = layer.accentColor;
      ctx.lineWidth = Math.max(1.5, baseW * 0.01);
      ctx.beginPath();
      ctx.moveTo(-ow2 / 2 - 3, baseW * 0.205);
      ctx.lineTo(ow2 / 2 + 3, baseW * 0.205);
      ctx.stroke();
    }
  } else if (layer.variant === 'circle-seal') {
    const r = baseW / 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = layer.bgColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (borderLw > 0) {
      ctx.lineWidth = borderLw;
      ctx.strokeStyle = layer.accentColor;
      ctx.stroke();
    }
    ctx.save();
    ctx.setLineDash([Math.max(4, r * 0.06), Math.max(3, r * 0.045)]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1, borderLw * 0.5);
    ctx.strokeStyle = hexToRgba(layer.accentColor, 0.72);
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (labelText) {
      ctx.fillStyle = layer.accentColor;
      ctx.font = `700 ${Math.max(10, Math.round(baseW * 0.1))}px ${fontFamily}`;
      ctx.fillText(labelText, 0, -baseW * 0.175);
    }
    ctx.fillStyle = layer.textColor;
    ctx.font = `800 ${Math.round(Math.min(baseFontPx * 1.12, baseW * 0.24))}px ${fontFamily}`;
    ctx.fillText(priceText, 0, oldPriceText ? baseW * 0.02 : labelText ? baseW * 0.07 : 0);
    if (oldPriceText) {
      ctx.font = `600 ${Math.max(10, Math.round(baseW * 0.095))}px ${fontFamily}`;
      ctx.fillStyle = hexToRgba(layer.textColor, 0.62);
      const ow2 = ctx.measureText(oldPriceText).width;
      ctx.fillText(oldPriceText, 0, baseW * 0.195);
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = Math.max(1.5, baseW * 0.009);
      ctx.beginPath();
      ctx.moveTo(-ow2 / 2 - 3, baseW * 0.195);
      ctx.lineTo(ow2 / 2 + 3, baseW * 0.195);
      ctx.stroke();
    }
  } else if (layer.variant === 'hanging-tag') {
    const notch = bh * 0.44;
    const corner = Math.min(14, bh * 0.16);
    ctx.beginPath();
    ctx.moveTo(x + notch, y);
    ctx.lineTo(x + baseW - corner, y);
    ctx.quadraticCurveTo(x + baseW, y, x + baseW, y + corner);
    ctx.lineTo(x + baseW, y + bh - corner);
    ctx.quadraticCurveTo(x + baseW, y + bh, x + baseW - corner, y + bh);
    ctx.lineTo(x + notch, y + bh);
    ctx.lineTo(x, 0);
    ctx.closePath();
    ctx.fillStyle = layer.bgColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (borderLw > 0) {
      ctx.lineWidth = borderLw;
      ctx.strokeStyle = layer.accentColor;
      ctx.stroke();
    }
    // Punched eyelet hole
    const holeX = x + notch * 0.64;
    const holeR = Math.max(5, bh * 0.095);
    ctx.beginPath();
    ctx.arc(holeX, 0, holeR, 0, Math.PI * 2);
    ctx.fillStyle = layer.accentColor;
    ctx.fill();

    const textCenterX = notch * 0.36;
    const pSize = Math.min(baseFontPx * 1.0, bh * (labelText ? 0.42 : 0.48));
    if (labelText) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = layer.accentColor;
      ctx.font = `700 ${Math.max(10, Math.round(bh * 0.175))}px ${fontFamily}`;
      ctx.fillText(labelText, textCenterX, -bh * 0.22);
    }
    drawPriceRow(textCenterX, labelText ? bh * 0.12 : 0.5, pSize, hexToRgba(layer.textColor, 0.48), '#EF4444');
  } else {
    // ribbon-corner (clean swallowtail banner)
    const tail = bh * 0.36;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + baseW, y);
    ctx.lineTo(x + baseW - tail, 0);
    ctx.lineTo(x + baseW, y + bh);
    ctx.lineTo(x, y + bh);
    ctx.lineTo(x + tail, 0);
    ctx.closePath();
    ctx.fillStyle = layer.bgColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (borderLw > 0) {
      ctx.strokeStyle = layer.accentColor;
      ctx.lineWidth = borderLw;
      ctx.stroke();
    }
    const pSize = Math.min(baseFontPx * 1.02, bh * 0.48);
    drawPriceRow(0, 0.5, pSize, hexToRgba(layer.textColor, 0.58), layer.accentColor);
  }

  ctx.restore();
  return { cx, cy, w: baseW, h: bh, rotationRad: (layer.rotation * Math.PI) / 180 };
}

function drawShapeLayer(
  ctx: CanvasRenderingContext2D,
  layer: ShapeLayer,
  cw: number,
  ch: number,
): LayerBounds {
  const w = cw * layer.widthFrac * layer.scale;
  const h = ch * layer.heightFrac * layer.scale;
  const cx = layer.x * cw;
  const cy = layer.y * ch;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);

  if (layer.shadowEnabled) {
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = Math.max(8, Math.min(w, h) * 0.16);
    ctx.shadowOffsetY = 4;
  }

  ctx.fillStyle = layer.fillColor;
  if (layer.shape === 'rect') {
    ctx.fillRect(-w / 2, -h / 2, w, h);
    if (layer.strokeWidth > 0) {
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = layer.strokeWidth;
      ctx.strokeStyle = layer.strokeColor;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    }
  } else if (layer.shape === 'rounded' || layer.shape === 'pill' || layer.shape === 'line') {
    const r = layer.shape === 'pill' || layer.shape === 'line' ? h / 2 : layer.cornerRadius;
    roundRectPath(ctx, -w / 2, -h / 2, w, h, r);
    ctx.fill();
    if (layer.strokeWidth > 0) {
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = layer.strokeWidth;
      ctx.strokeStyle = layer.strokeColor;
      ctx.stroke();
    }
  } else if (layer.shape === 'circle') {
    ctx.beginPath();
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    if (layer.strokeWidth > 0) {
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = layer.strokeWidth;
      ctx.strokeStyle = layer.strokeColor;
      ctx.stroke();
    }
  } else if (layer.shape === 'arch') {
    ctx.beginPath();
    ctx.moveTo(-w / 2, h / 2);
    ctx.lineTo(-w / 2, -h / 2 + w / 2);
    ctx.arc(0, -h / 2 + w / 2, w / 2, Math.PI, 0, false);
    ctx.lineTo(w / 2, h / 2);
    ctx.closePath();
    ctx.fill();
    if (layer.strokeWidth > 0) {
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = layer.strokeWidth;
      ctx.strokeStyle = layer.strokeColor;
      ctx.stroke();
    }
  } else if (layer.shape === 'dashed-frame') {
    roundRectPath(ctx, -w / 2, -h / 2, w, h, layer.cornerRadius);
    if (layer.fillColor && layer.fillColor !== 'transparent') {
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';
    ctx.setLineDash([Math.max(8, w * 0.03), Math.max(6, w * 0.02)]);
    ctx.lineWidth = Math.max(2, layer.strokeWidth || 3);
    ctx.strokeStyle = layer.strokeColor || '#C69A42';
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (layer.shape === 'ribbon') {
    const tail = Math.min(w * 0.14, h * 0.45);
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h / 2);
    ctx.lineTo(w / 2, -h / 2);
    ctx.lineTo(w / 2 - tail, 0);
    ctx.lineTo(w / 2, h / 2);
    ctx.lineTo(-w / 2, h / 2);
    ctx.lineTo(-w / 2 + tail, 0);
    ctx.closePath();
    ctx.fill();
    if (layer.strokeWidth > 0) {
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = layer.strokeWidth;
      ctx.strokeStyle = layer.strokeColor;
      ctx.stroke();
    }
  } else if (layer.shape === 'quote-mark') {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(Math.max(w, h) * 1.45)}px "Playfair Display", Georgia, serif`;
    ctx.fillText('“', 0, h * 0.28);
  } else {
    // badge-star
    const pts = 12;
    const outer = Math.min(w, h) / 2;
    const inner = outer * 0.62;
    ctx.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i * Math.PI) / pts - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
  return { cx, cy, w, h, rotationRad: (layer.rotation * Math.PI) / 180 };
}

function drawStickerLayer(
  ctx: CanvasRenderingContext2D,
  layer: StickerLayer,
  cw: number,
  ch: number,
): LayerBounds {
  const baseW = cw * layer.widthFrac * layer.scale;
  let bh = baseW;
  if (layer.kind === 'five-star') bh = baseW * 0.36;
  else if (layer.kind === 'free-delivery' || layer.kind === 'cod-available') bh = baseW * 0.44;
  else if (layer.kind === 'botanical-leaf') bh = baseW * 1.15;

  const cx = layer.x * cw;
  const cy = layer.y * ch;
  const r = baseW / 2;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);

  if (layer.shadowEnabled) {
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = Math.max(8, baseW * 0.08);
    ctx.shadowOffsetY = Math.max(3, baseW * 0.025);
  }

  const drawScallop = (points: number, outer: number, inner: number) => {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const rad = i % 2 === 0 ? outer : inner;
      const a = (i * Math.PI) / points - Math.PI / 2;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  const drawFivePointStar = (sx: number, sy: number, outerR: number, innerR: number, fill: string) => {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const px = sx + Math.cos(a) * rad;
      const py = sy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  if (layer.kind === 'five-star') {
    const gap = baseW * 0.19;
    for (let i = -2; i <= 2; i++) {
      drawFivePointStar(i * gap, 0, bh * 0.4, bh * 0.17, layer.color);
    }
  } else if (layer.kind === 'crescent-star') {
    // Elegant crescent moon + 8-point accent star
    ctx.save();
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.arc(-r * 0.08, 0, r * 0.72, 0.35 * Math.PI, 1.65 * Math.PI, false);
    ctx.quadraticCurveTo(-r * 0.25, 0, -r * 0.08 + Math.cos(0.35 * Math.PI) * r * 0.72, Math.sin(0.35 * Math.PI) * r * 0.72);
    ctx.closePath();
    ctx.fill();
    // Refined highlight ring inside crescent
    ctx.shadowColor = 'transparent';
    drawFivePointStar(r * 0.42, -r * 0.22, r * 0.24, r * 0.095, layer.accentColor);
    drawFivePointStar(r * 0.15, -r * 0.56, r * 0.11, r * 0.045, layer.color);
    ctx.restore();
  } else if (layer.kind === 'botanical-leaf') {
    ctx.save();
    ctx.strokeStyle = layer.color;
    ctx.fillStyle = layer.accentColor;
    ctx.lineWidth = Math.max(2, baseW * 0.028);
    ctx.lineCap = 'round';
    // Curved central stem
    ctx.beginPath();
    ctx.moveTo(0, bh * 0.46);
    ctx.quadraticCurveTo(baseW * 0.12, 0, 0, -bh * 0.46);
    ctx.stroke();
    // Paired delicate olive/botanical leaves
    const leafPairs: Array<[number, number, number]> = [
      [0.24, -0.58, 0.26],
      [0.02, -0.62, 0.28],
      [-0.2, -0.58, 0.24],
    ];
    for (const [yF, ang, lenF] of leafPairs) {
      for (const dir of [-1, 1]) {
        ctx.save();
        ctx.translate(baseW * 0.03, bh * yF);
        ctx.rotate(dir * Math.abs(ang));
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(dir * baseW * lenF * 0.5, -bh * 0.12, dir * baseW * lenF, -bh * 0.05);
        ctx.quadraticCurveTo(dir * baseW * lenF * 0.5, bh * 0.07, 0, 0);
        ctx.closePath();
        ctx.fillStyle = layer.color;
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  } else if (layer.kind === 'free-delivery' || layer.kind === 'cod-available') {
    const rad = Math.round(bh * 0.24);
    roundRectPath(ctx, -baseW / 2, -bh / 2, baseW, bh, rad);
    ctx.fillStyle = layer.color;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = Math.max(2, baseW * 0.015);
    ctx.strokeStyle = layer.accentColor;
    ctx.stroke();
    // Inner hairline
    const ins = Math.max(4, baseW * 0.032);
    roundRectPath(ctx, -baseW / 2 + ins, -bh / 2 + ins, baseW - ins * 2, bh - ins * 2, Math.max(4, rad - ins * 0.6));
    ctx.lineWidth = Math.max(1, baseW * 0.006);
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = layer.accentColor;
    ctx.font = `700 ${Math.round(bh * 0.2)}px "Cinzel", "Noto Sans Bengali", sans-serif`;
    ctx.fillText(layer.kind === 'free-delivery' ? '★ EXPRESS ★' : '✓ TRUSTED', 0, -bh * 0.17);
    ctx.fillStyle = '#FFFDF8';
    ctx.font = `800 ${Math.round(bh * 0.27)}px "Plus Jakarta Sans", "Noto Sans Bengali", sans-serif`;
    ctx.fillText(layer.text || (layer.kind === 'free-delivery' ? 'FREE DELIVERY' : 'COD AVAILABLE'), 0, bh * 0.14);
  } else if (layer.kind === 'discount-burst') {
    drawScallop(14, r, r * 0.8);
    ctx.fillStyle = layer.color;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = Math.max(2, baseW * 0.02);
    ctx.strokeStyle = layer.accentColor;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = Math.max(1, baseW * 0.01);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = layer.accentColor;
    ctx.font = `800 ${Math.round(r * 0.2)}px "Oswald", sans-serif`;
    ctx.fillText('OFFER', 0, -r * 0.28);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(r * 0.46)}px "Oswald", "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(layer.text || '-20%', 0, r * 0.12);
  } else {
    // Luxury circular/scallop boutique wax seals (verified, new-arrival, premium, best-seller, limited, handcrafted)
    const isScalloped =
      layer.kind === 'verified-original' ||
      layer.kind === 'best-seller' ||
      layer.kind === 'premium-fabric';
    if (isScalloped) {
      drawScallop(18, r, r * 0.88);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
      ctx.closePath();
    }
    ctx.fillStyle = layer.color;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = Math.max(2, baseW * 0.018);
    ctx.strokeStyle = layer.accentColor;
    ctx.stroke();

    // Inner double gold ring
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.2, baseW * 0.009);
    ctx.strokeStyle = layer.accentColor;
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([Math.max(3, baseW * 0.022), Math.max(3, baseW * 0.02)]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1, baseW * 0.007);
    ctx.stroke();
    ctx.restore();

    // Optional outer user stroke
    if ((layer.strokeWidth || 0) > 0) {
      ctx.save();
      if (isScalloped) drawScallop(18, r, r * 0.88);
      else {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
      }
      ctx.lineWidth = layer.strokeWidth || 2;
      ctx.strokeStyle = layer.strokeColor || '#FFFFFF';
      ctx.stroke();
      ctx.restore();
    }

    // Center mark & text
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawFivePointStar(0, -r * 0.34, r * 0.13, r * 0.055, layer.accentColor);
    const label = (layer.text || 'VERIFIED').toUpperCase();
    const parts = label.split(/\s+/);
    if (parts.length > 1) {
      ctx.fillStyle = '#FFFDF8';
      ctx.font = `800 ${Math.round(r * 0.19)}px "Cinzel", "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(parts[0], 0, -r * 0.02);
      ctx.fillStyle = layer.accentColor;
      ctx.font = `700 ${Math.round(r * 0.16)}px "Cinzel", "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(parts.slice(1).join(' '), 0, r * 0.22);
    } else {
      ctx.fillStyle = '#FFFDF8';
      ctx.font = `800 ${Math.round(r * (label.length > 7 ? 0.18 : 0.24))}px "Cinzel", "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(label, 0, r * 0.04);
      ctx.fillStyle = layer.accentColor;
      ctx.font = `700 ${Math.round(r * 0.12)}px "Cinzel", sans-serif`;
      ctx.fillText('SHEVEILS', 0, r * 0.34);
    }
  }

  ctx.restore();
  return { cx, cy, w: baseW, h: bh, rotationRad: (layer.rotation * Math.PI) / 180 };
}

function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  cw: number,
  ch: number,
): LayerBounds {
  const fontMeta = getFontById(layer.fontId);
  const fontPx = Math.max(12, Math.round(cw * layer.fontSizeFrac * layer.scale));
  const weight = layer.bold ? 700 : 400;
  const style = layer.italic ? 'italic ' : '';
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.font = `${style}${weight} ${fontPx}px ${fontMeta.family}`;
  ctx.textBaseline = 'middle';

  const scaledSpacing = layer.letterSpacing * (fontPx / 48);
  const curveDeg = layer.curveAngle || 0;
  const cx = layer.x * cw;
  const cy = layer.y * ch;

  // Real curved arc text rendering when |curveAngle| >= 2
  if (Math.abs(curveDeg) >= 2 && !(layer.text || '').includes('\n')) {
    const chars = Array.from(layer.text || ' ');
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const arcLen = Math.max(
      fontPx,
      widths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * scaledSpacing,
    );
    const sweepRad = (Math.abs(curveDeg) * Math.PI) / 180;
    const isConvex = curveDeg > 0; // arcs upward like an arch emblem
    const radius = Math.max(fontPx * 1.4, arcLen / Math.max(0.08, sweepRad));

    ctx.translate(cx, cy);
    ctx.rotate((layer.rotation * Math.PI) / 180);

    if (layer.shadowEnabled) {
      ctx.shadowColor = layer.shadowColor;
      ctx.shadowBlur = layer.shadowBlur * (cw / 1080);
      ctx.shadowOffsetY = Math.max(2, layer.shadowBlur * 0.25 * (cw / 1080));
    }

    const halfArcW = Math.sin(Math.min(Math.PI / 2, sweepRad / 2)) * (radius + fontPx * 0.6);
    const fillStyle: string | CanvasGradient = layer.useGradient
      ? (() => {
          const g = ctx.createLinearGradient(-halfArcW, -fontPx, halfArcW, fontPx);
          g.addColorStop(0, layer.color);
          g.addColorStop(1, layer.gradientEnd || '#C8A355');
          return g;
        })()
      : layer.color;

    const sagitta = radius * (1 - Math.cos(Math.min(Math.PI / 2, sweepRad / 2)));
    const originY = isConvex ? radius - sagitta * 0.5 : -radius + sagitta * 0.5;
    let cursor = -arcLen / 2;

    ctx.textAlign = 'center';
    for (let i = 0; i < chars.length; i++) {
      const w = widths[i];
      const mid = cursor + w / 2;
      const angle = (mid / radius) * (isConvex ? 1 : -1);
      ctx.save();
      ctx.translate(0, originY);
      ctx.rotate(angle);
      const drawY = isConvex ? -radius : radius;
      if (layer.strokeEnabled && layer.strokeWidth > 0) {
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.strokeStyle = layer.strokeColor;
        ctx.lineWidth = layer.strokeWidth * (cw / 1080) * layer.scale;
        ctx.strokeText(chars[i], 0, drawY);
      }
      ctx.fillStyle = fillStyle;
      ctx.fillText(chars[i], 0, drawY);
      ctx.restore();
      cursor += w + scaledSpacing;
    }

    ctx.restore();
    const boxW = Math.max(fontPx * 2, halfArcW * 2);
    const boxH = Math.max(fontPx * 1.4, sagitta + fontPx * 1.4);
    return { cx, cy, w: boxW, h: boxH, rotationRad: (layer.rotation * Math.PI) / 180 };
  }

  const maxW = Math.max(80, cw * layer.maxWidthFrac * layer.scale);
  const lines = wrapTextLines(ctx, layer.text, maxW, scaledSpacing);
  const linePx = fontPx * layer.lineHeight;
  const measureLine = (s: string) =>
    ctx.measureText(s).width + (scaledSpacing ? Math.max(0, s.length - 1) * scaledSpacing : 0);
  const textBlockW = Math.max(fontPx, ...lines.map(measureLine));
  const textBlockH = Math.max(linePx, lines.length * linePx);
  const pad = layer.bgEnabled ? layer.bgPadding * (cw / 1080) * layer.scale : 0;
  const boxW = textBlockW + pad * 2;
  const boxH = textBlockH + pad * 1.4;

  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);

  if (layer.bgEnabled) {
    roundRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, layer.bgRadius * (cw / 1080));
    ctx.fillStyle = layer.bgColor;
    ctx.fill();
  }

  if (layer.shadowEnabled) {
    ctx.shadowColor = layer.shadowColor;
    ctx.shadowBlur = layer.shadowBlur * (cw / 1080);
    ctx.shadowOffsetY = Math.max(2, layer.shadowBlur * 0.25 * (cw / 1080));
  }

  const startY = -((lines.length - 1) * linePx) / 2;
  const alignX =
    layer.align === 'left'
      ? -textBlockW / 2
      : layer.align === 'right'
        ? textBlockW / 2
        : 0;

  if (layer.strokeEnabled && layer.strokeWidth > 0) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = layer.strokeColor;
    ctx.lineWidth = layer.strokeWidth * (cw / 1080) * layer.scale;
    lines.forEach((line, idx) => {
      drawSpacedText(ctx, line, alignX, startY + idx * linePx, scaledSpacing, layer.align, 'stroke');
    });
  }

  if (layer.useGradient) {
    const grad = ctx.createLinearGradient(-textBlockW / 2, -textBlockH / 2, textBlockW / 2, textBlockH / 2);
    grad.addColorStop(0, layer.color);
    grad.addColorStop(1, layer.gradientEnd || '#F59E0B');
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = layer.color;
  }

  lines.forEach((line, idx) => {
    drawSpacedText(ctx, line, alignX, startY + idx * linePx, scaledSpacing, layer.align, 'fill');
  });

  ctx.restore();
  return { cx, cy, w: boxW, h: boxH, rotationRad: (layer.rotation * Math.PI) / 180 };
}

function traceRegularPolygon(
  ctx: CanvasRenderingContext2D,
  sides: number,
  rx: number,
  ry: number,
  angleOffset = -Math.PI / 2,
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = angleOffset + (i * Math.PI * 2) / sides;
    const px = Math.cos(a) * rx;
    const py = Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function traceImageMaskPath(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  shape: ImageMaskShape,
  cornerRadiusPx: number,
) {
  const hw = w / 2;
  const hh = h / 2;
  if (shape === 'circle') {
    ctx.beginPath();
    ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
    ctx.closePath();
  } else if (shape === 'arch') {
    const r = Math.min(hw, h * 0.48);
    ctx.beginPath();
    ctx.moveTo(-hw, hh);
    ctx.lineTo(-hw, -hh + r);
    ctx.arc(0, -hh + r, hw, Math.PI, 0, false);
    ctx.lineTo(hw, hh);
    ctx.closePath();
  } else if (shape === 'squircle') {
    roundRectPath(ctx, -hw, -hh, w, h, Math.min(w, h) * 0.24);
  } else if (shape === 'pill') {
    roundRectPath(ctx, -hw, -hh, w, h, Math.min(w, h) * 0.5);
  } else if (shape === 'diamond') {
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.lineTo(hw, 0);
    ctx.lineTo(0, hh);
    ctx.lineTo(-hw, 0);
    ctx.closePath();
  } else if (shape === 'hexagon') {
    traceRegularPolygon(ctx, 6, hw, hh, -Math.PI / 2);
  } else if (shape === 'octagon') {
    traceRegularPolygon(ctx, 8, hw, hh, -Math.PI / 8);
  } else if (shape === 'star') {
    const outer = Math.min(hw, hh);
    const inner = outer * 0.48;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (shape === 'heart') {
    ctx.beginPath();
    ctx.moveTo(0, hh * 0.88);
    ctx.bezierCurveTo(-hw * 1.15, hh * 0.22, -hw * 1.05, -hh * 0.78, 0, -hh * 0.3);
    ctx.bezierCurveTo(hw * 1.05, -hh * 0.78, hw * 1.15, hh * 0.22, 0, hh * 0.88);
    ctx.closePath();
  } else if (shape === 'leaf') {
    const big = Math.min(w, h) * 0.58;
    const sm = Math.min(w, h) * 0.08;
    ctx.beginPath();
    ctx.moveTo(-hw + sm, -hh);
    ctx.lineTo(hw - big, -hh);
    ctx.quadraticCurveTo(hw, -hh, hw, -hh + big);
    ctx.lineTo(hw, hh - sm);
    ctx.quadraticCurveTo(hw, hh, hw - sm, hh);
    ctx.lineTo(-hw + big, hh);
    ctx.quadraticCurveTo(-hw, hh, -hw, hh - big);
    ctx.lineTo(-hw, -hh + sm);
    ctx.quadraticCurveTo(-hw, -hh, -hw + sm, -hh);
    ctx.closePath();
  } else if (shape === 'teardrop') {
    const r = Math.min(hw, hh);
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.bezierCurveTo(hw * 0.96, -hh * 0.2, hw, hh * 0.4, 0, hh);
    ctx.bezierCurveTo(-hw, hh * 0.4, -hw * 0.96, -hh * 0.2, 0, -hh);
    ctx.closePath();
    void r;
  } else if (shape === 'rounded' || cornerRadiusPx > 0) {
    roundRectPath(ctx, -hw, -hh, w, h, shape === 'rounded' ? Math.max(cornerRadiusPx, Math.min(w, h) * 0.09) : cornerRadiusPx);
  } else {
    ctx.beginPath();
    ctx.rect(-hw, -hh, w, h);
    ctx.closePath();
  }
}

function drawImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: ImageLayer,
  cw: number,
  ch: number,
  qualityEdge: number,
  onImageLoaded?: () => void,
  liveMaskCanvas?: HTMLCanvasElement | null,
  compareOriginal = false,
): LayerBounds {
  const img = preloadImageSync(layer.src, onImageLoaded);
  if (layer.maskDataUrl) preloadImageSync(layer.maskDataUrl, onImageLoaded);

  const imgAspect =
    img && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : layer.aspect || 1;
  const maskShape: ImageMaskShape = layer.maskShape || 'none';
  const isSymmetricMask =
    maskShape === 'circle' ||
    maskShape === 'diamond' ||
    maskShape === 'hexagon' ||
    maskShape === 'octagon' ||
    maskShape === 'heart' ||
    maskShape === 'star';

  const w = cw * layer.widthFrac * layer.scale;
  const h = isSymmetricMask
    ? w
    : maskShape === 'arch' || maskShape === 'pill' || maskShape === 'teardrop'
      ? w * 1.24
      : maskShape === 'leaf'
        ? w * 1.12
        : w / Math.max(0.15, imgAspect);

  const cx = layer.x * cw;
  const cy = layer.y * ch;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);

  const radiusPx = layer.cornerRadius * (cw / 1080);
  const hasClip = maskShape !== 'none' || radiusPx > 0;
  const borderW = (layer.borderWidth || 0) * (cw / 1080);

  if (img && img.naturalWidth > 0) {
    const sourceToDraw = compareOriginal
      ? img
      : getProcessedImageCanvas(layer, img, qualityEdge, liveMaskCanvas);

    // Build non-distorting COVER draw rectangle inside frame with user zoom & pan
    const mZoom = Math.max(1, Math.min(3.5, layer.maskZoom ?? 1));
    const mPanX = Math.max(-0.5, Math.min(0.5, layer.maskPanX ?? 0));
    const mPanY = Math.max(-0.5, Math.min(0.5, layer.maskPanY ?? 0));
    const srcW = sourceToDraw instanceof HTMLImageElement ? sourceToDraw.naturalWidth : sourceToDraw.width;
    const srcH = sourceToDraw instanceof HTMLImageElement ? sourceToDraw.naturalHeight : sourceToDraw.height;
    const coverScale = Math.max(w / Math.max(1, srcW), h / Math.max(1, srcH)) * mZoom;
    const dw = hasClip ? srcW * coverScale : w * mZoom;
    const dh = hasClip ? srcH * coverScale : h * mZoom;
    const slackX = Math.max(0, dw - w);
    const slackY = Math.max(0, dh - h);
    const dx = -dw / 2 + mPanX * (slackX > 2 ? slackX : w * 0.45);
    const dy = -dh / 2 + mPanY * (slackY > 2 ? slackY : h * 0.45);

    if (layer.shadowBlur > 0 && layer.shadowOpacity > 0 && !compareOriginal) {
      ctx.save();
      const sCol = layer.shadowColor || '#000000';
      if (sCol.startsWith('#') && sCol.length === 7) {
        const rr = parseInt(sCol.slice(1, 3), 16);
        const gg = parseInt(sCol.slice(3, 5), 16);
        const bb = parseInt(sCol.slice(5, 7), 16);
        ctx.shadowColor = `rgba(${rr},${gg},${bb},${layer.shadowOpacity})`;
      } else {
        ctx.shadowColor = `rgba(0,0,0,${layer.shadowOpacity})`;
      }
      ctx.shadowBlur = layer.shadowBlur * (cw / 1080);
      ctx.shadowOffsetY = Math.round((layer.shadowOffsetY ?? layer.shadowBlur * 0.3) * (cw / 1080));
      if (hasClip) {
        traceImageMaskPath(ctx, w, h, maskShape, radiusPx);
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.fill();
      } else {
        ctx.drawImage(sourceToDraw, dx, dy, dw, dh);
      }
      ctx.restore();
    }

    ctx.save();
    if (hasClip) {
      traceImageMaskPath(ctx, w, h, maskShape, radiusPx);
      ctx.clip();
    }
    ctx.drawImage(sourceToDraw, dx, dy, dw, dh);
    ctx.restore();

    if (borderW > 0 && !compareOriginal) {
      ctx.save();
      traceImageMaskPath(ctx, w, h, maskShape, radiusPx);
      ctx.lineWidth = borderW;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = layer.borderColor || '#C8A355';
      ctx.stroke();
      ctx.restore();
    }
  } else {
    traceImageMaskPath(ctx, w, h, maskShape, Math.max(12, radiusPx));
    ctx.fillStyle = 'rgba(150,150,150,0.12)';
    ctx.fill();
  }

  ctx.restore();
  return { cx, cy, w, h, rotationRad: (layer.rotation * Math.PI) / 180 };
}

function getTintedLogoCanvas(
  img: HTMLImageElement,
  srcKey: string,
  tintColor: string,
  tintGradientEnd?: string | null,
): HTMLCanvasElement {
  const gradKey = tintGradientEnd && tintGradientEnd !== tintColor ? tintGradientEnd : '';
  const key = `${srcKey.slice(-48)}|${srcKey.length}|${tintColor}|${gradKey}`;
  const cached = tintedLogoCache.get(key);
  if (cached) return cached;

  const nw = img.naturalWidth || 512;
  const nh = img.naturalHeight || 256;
  const maxEdge = 1024;
  const scale = Math.min(1, maxEdge / Math.max(nw, nh));
  const tw = Math.max(16, Math.round(nw * scale));
  const th = Math.max(16, Math.round(nh * scale));

  const off = document.createElement('canvas');
  off.width = tw;
  off.height = th;
  const octx = off.getContext('2d');
  if (octx) {
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(img, 0, 0, tw, th);

    // If the logo is an opaque JPG/PNG (no transparent corners), automatically extract
    // its foreground alpha against the dominant corner color so tinting never fills a solid box.
    try {
      const imgData = octx.getImageData(0, 0, tw, th);
      const d = imgData.data;
      const sampleIdx = [
        0,
        (tw - 1) * 4,
        (th - 1) * tw * 4,
        ((th - 1) * tw + (tw - 1)) * 4,
        Math.floor(tw / 2) * 4,
        ((th - 1) * tw + Math.floor(tw / 2)) * 4,
      ];
      let hasTransparency = false;
      let bgR = 0;
      let bgG = 0;
      let bgB = 0;
      let opaqueCorners = 0;
      for (const idx of sampleIdx) {
        if (d[idx + 3] < 220) {
          hasTransparency = true;
          break;
        }
        bgR += d[idx];
        bgG += d[idx + 1];
        bgB += d[idx + 2];
        opaqueCorners++;
      }

      if (!hasTransparency && opaqueCorners > 0) {
        bgR /= opaqueCorners;
        bgG /= opaqueCorners;
        bgB /= opaqueCorners;
        for (let i = 0; i < d.length; i += 4) {
          const dr = d[i] - bgR;
          const dg = d[i + 1] - bgG;
          const db = d[i + 2] - bgB;
          const dist = Math.sqrt(dr * dr + dg * dg + db * db);
          // Smooth ramp: background (< 24) -> 0, logo mark (> 92) -> 255
          const alpha = Math.max(0, Math.min(255, Math.round(((dist - 24) / 68) * 255)));
          d[i + 3] = alpha;
        }
        octx.putImageData(imgData, 0, 0);
      }
    } catch {
      // Cross-origin tainted canvas: fall back directly to source-in tinting
    }

    octx.globalCompositeOperation = 'source-in';
    if (gradKey) {
      const grad = octx.createLinearGradient(0, 0, tw, th);
      grad.addColorStop(0, tintColor);
      grad.addColorStop(0.52, tintGradientEnd as string);
      grad.addColorStop(1, tintColor);
      octx.fillStyle = grad;
    } else {
      octx.fillStyle = tintColor;
    }
    octx.fillRect(0, 0, tw, th);
    octx.globalCompositeOperation = 'source-over';
  }

  if (tintedLogoCache.size >= 36) {
    const firstKey = tintedLogoCache.keys().next().value;
    if (firstKey) tintedLogoCache.delete(firstKey);
  }
  tintedLogoCache.set(key, off);
  return off;
}

function drawLogoLayer(
  ctx: CanvasRenderingContext2D,
  layer: LogoLayer,
  cw: number,
  ch: number,
  onImageLoaded?: () => void,
): LayerBounds {
  const img = preloadImageSync(layer.src, onImageLoaded);
  const aspect =
    img && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 2.6;
  const w = cw * layer.widthFrac * layer.scale;
  const h = w / Math.max(0.2, aspect);
  const cx = layer.x * cw;
  const cy = layer.y * ch;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  if (img && img.naturalWidth > 0) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (layer.shadowEnabled) {
      ctx.shadowColor = layer.shadowColor || 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = Math.max(0, (layer.shadowBlur ?? 10) * (cw / 1080));
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(0, 3 * (cw / 1080));
    }
    const source: CanvasImageSource = layer.tintColor
      ? getTintedLogoCanvas(img, layer.src, layer.tintColor, layer.tintGradientEnd)
      : img;
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
  }
  ctx.restore();
  return { cx, cy, w, h, rotationRad: (layer.rotation * Math.PI) / 180 };
}

export interface RenderStudioOptions {
  canvas: HTMLCanvasElement;
  doc: StudioDocument;
  width: number;
  height: number;
  isExport?: boolean;
  selectedLayerId?: string | null;
  activeMaskLayerId?: string | null;
  liveMaskCanvas?: HTMLCanvasElement | null;
  showCenterSnapX?: boolean;
  showCenterSnapY?: boolean;
  showGrid?: boolean;
  compareOriginal?: boolean;
  bgOverride?: 'transparent' | null;
  magnifier?: MagnifierState | null;
  hideSelectionGizmo?: boolean;
  onImageLoaded?: () => void;
}

function resolveLoupeStyle(mag: MagnifierState): MagnifierStyle {
  if (mag.style) return mag.style;
  if (mag.shape === 'rounded') return 'rounded-card';
  if (mag.bezel === 'silver') return 'round-silver';
  if (mag.bezel === 'dark') return 'dark-glass';
  return 'gold-ring';
}

function drawSceneContent(
  ctx: CanvasRenderingContext2D,
  effectiveDoc: StudioDocument,
  width: number,
  height: number,
  qualityEdge: number,
  isExport: boolean,
  bgOverride: 'transparent' | null,
  selectedLayerId: string | null,
  activeMaskLayerId: string | null,
  liveMaskCanvas: HTMLCanvasElement | null,
  compareOriginal: boolean,
  onImageLoaded?: () => void,
): Map<string, LayerBounds> {
  const boundsMap = new Map<string, LayerBounds>();
  drawBackground(ctx, width, height, effectiveDoc, isExport, onImageLoaded);
  if (bgOverride !== 'transparent') {
    drawFrameOverlay(ctx, width, height, effectiveDoc.frameStyle);
  }

  for (const layer of effectiveDoc.layers) {
    if (!layer.visible) continue;
    let b: LayerBounds;
    if (layer.type === 'image') {
      b = drawImageLayer(
        ctx,
        layer,
        width,
        height,
        qualityEdge,
        onImageLoaded,
        activeMaskLayerId === layer.id ? liveMaskCanvas : null,
        compareOriginal && layer.id === selectedLayerId,
      );
    } else if (layer.type === 'text') {
      b = drawTextLayer(ctx, layer, width, height);
    } else if (layer.type === 'badge') {
      b = drawBadgeLayer(ctx, layer, width, height);
    } else if (layer.type === 'shape') {
      b = drawShapeLayer(ctx, layer, width, height);
    } else if (layer.type === 'sticker') {
      b = drawStickerLayer(ctx, layer, width, height);
    } else {
      b = drawLogoLayer(ctx, layer, width, height, onImageLoaded);
    }
    boundsMap.set(layer.id, b);
  }
  return boundsMap;
}

function drawMagnifierLoupe(
  ctx: CanvasRenderingContext2D,
  effectiveDoc: StudioDocument,
  mag: MagnifierState,
  w: number,
  h: number,
  baseQualityEdge: number,
  isExport: boolean,
  bgOverride: 'transparent' | null,
  selectedLayerId: string | null,
  activeMaskLayerId: string | null,
  liveMaskCanvas: HTMLCanvasElement | null,
  compareOriginal: boolean,
  onImageLoaded?: () => void,
) {
  const minDim = Math.min(w, h);
  const r = Math.max(40, minDim * mag.sizeFrac);
  const lx = mag.x * w;
  const ly = mag.y * h;
  const sx = Math.max(0, Math.min(w, lx + mag.srcOffsetX * w));
  const sy = Math.max(0, Math.min(h, ly + mag.srcOffsetY * h));
  const zoom = Math.max(1.4, Math.min(5, mag.zoom));
  const style = resolveLoupeStyle(mag);
  const isRoundedCard = style === 'rounded-card' || mag.shape === 'rounded';

  const traceLens = () => {
    if (isRoundedCard) {
      roundRectPath(ctx, lx - r, ly - r, r * 2, r * 2, r * 0.28);
    } else {
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.closePath();
    }
  };

  const accentHex =
    style === 'gold-ring' || style === 'rounded-card'
      ? '#DFB660'
      : style === 'emerald-brass'
        ? '#C8A355'
        : style === 'round-silver'
          ? '#CBD5E1'
          : style === 'minimal-clean'
            ? '#FFFFFF'
            : '#475569';

  // Sleek callout connector when lens is offset from inspected point
  if (Math.hypot(mag.srcOffsetX, mag.srcOffsetY) > 0.02) {
    ctx.save();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = Math.max(2, minDim * 0.0034);
    ctx.setLineDash([Math.max(5, r * 0.045), Math.max(4, r * 0.035)]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(lx, ly);
    ctx.stroke();
    ctx.setLineDash([]);

    // Precision target reticle dot
    const dotR = Math.max(6, minDim * 0.011);
    ctx.beginPath();
    ctx.arc(sx, sy, dotR * 1.45, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = Math.max(2, minDim * 0.004);
    ctx.stroke();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = Math.max(1.8, minDim * 0.0026);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx, sy, dotR * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = accentHex;
    ctx.fill();
    ctx.restore();
  }

  // Ergonomic metallic handle (for circular loupe styles when enabled)
  if ((mag.showHandle ?? true) && !isRoundedCard && style !== 'minimal-clean') {
    const hAngle = Math.PI * 0.27; // lower-right ergonomic angle
    const startX = lx + Math.cos(hAngle) * (r * 0.96);
    const startY = ly + Math.sin(hAngle) * (r * 0.96);
    const handleLen = r * 0.72;
    const endX = lx + Math.cos(hAngle) * (r * 0.96 + handleLen);
    const endY = ly + Math.sin(hAngle) * (r * 0.96 + handleLen);
    const hWidth = Math.max(11, r * 0.145);

    ctx.save();
    ctx.lineCap = 'round';
    // Grounded handle shadow
    ctx.shadowColor = 'rgba(0,0,0,0.38)';
    ctx.shadowBlur = Math.max(8, r * 0.14);
    ctx.shadowOffsetY = Math.max(4, r * 0.05);

    // Metallic ferrule neck
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(lx + Math.cos(hAngle) * (r * 1.12), ly + Math.sin(hAngle) * (r * 1.12));
    ctx.lineWidth = hWidth * 0.78;
    ctx.strokeStyle = accentHex;
    ctx.stroke();

    // Grip barrel
    const gripGrad = ctx.createLinearGradient(startX - hWidth, startY + hWidth, endX + hWidth, endY - hWidth);
    if (style === 'emerald-brass') {
      gripGrad.addColorStop(0, '#0D3F2A');
      gripGrad.addColorStop(0.5, '#196B47');
      gripGrad.addColorStop(1, '#08271A');
    } else if (style === 'round-silver') {
      gripGrad.addColorStop(0, '#94A3B8');
      gripGrad.addColorStop(0.45, '#F1F5F9');
      gripGrad.addColorStop(1, '#334155');
    } else if (style === 'dark-glass') {
      gripGrad.addColorStop(0, '#374151');
      gripGrad.addColorStop(0.5, '#0F1115');
      gripGrad.addColorStop(1, '#1F2937');
    } else {
      gripGrad.addColorStop(0, '#2B2214');
      gripGrad.addColorStop(0.45, '#594222');
      gripGrad.addColorStop(1, '#18140E');
    }
    ctx.beginPath();
    ctx.moveTo(lx + Math.cos(hAngle) * (r * 1.12), ly + Math.sin(hAngle) * (r * 1.12));
    ctx.lineTo(endX, endY);
    ctx.lineWidth = hWidth;
    ctx.strokeStyle = gripGrad;
    ctx.stroke();

    // Gold/accent end cap
    ctx.shadowColor = 'transparent';
    ctx.beginPath();
    ctx.arc(endX, endY, hWidth * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = accentHex;
    ctx.fill();
    ctx.restore();
  }

  // Deep multi-layer contact shadow beneath lens
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.44)';
  ctx.shadowBlur = Math.max(18, r * 0.28);
  ctx.shadowOffsetY = Math.max(7, r * 0.09);
  traceLens();
  ctx.fillStyle = '#0D0E10';
  ctx.fill();
  ctx.restore();

  // REAL-TIME RAZOR-SHARP VECTOR & HIGH-RES RE-RENDER inside clipped lens transform!
  const zoomedQualityEdge = Math.min(2600, Math.max(baseQualityEdge, Math.round(Math.max(w, h) * Math.min(zoom, 2.8))));
  ctx.save();
  traceLens();
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.save();
  ctx.translate(lx, ly);
  ctx.scale(zoom, zoom);
  ctx.translate(-sx, -sy);
  drawSceneContent(
    ctx,
    effectiveDoc,
    w,
    h,
    zoomedQualityEdge,
    true, // hide interactive gizmos/checker inside zoomed optics
    bgOverride,
    selectedLayerId,
    activeMaskLayerId,
    liveMaskCanvas,
    compareOriginal,
    onImageLoaded,
  );
  ctx.restore();

  // Delicate curved optical glass reflection (subtle realistic arc only)
  ctx.save();
  const arcR = r * 0.86;
  ctx.beginPath();
  ctx.arc(lx, ly, arcR, -Math.PI * 0.9, -Math.PI * 0.56);
  ctx.strokeStyle = style === 'dark-glass' ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.38)';
  ctx.lineWidth = Math.max(3, r * 0.048);
  ctx.lineCap = 'round';
  ctx.stroke();

  // Faint radial optical edge depth
  const edge = ctx.createRadialGradient(lx, ly, r * 0.72, lx, ly, r);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, style === 'minimal-clean' ? 'rgba(0,0,0,0.1)' : 'rgba(0,0,0,0.24)');
  ctx.fillStyle = edge;
  ctx.fillRect(lx - r, ly - r, r * 2, r * 2);

  // Subtle dark inner barrel lip
  traceLens();
  ctx.lineWidth = Math.max(2, r * 0.032);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // Premium outer bezel ring tailored per style
  const bezelGrad = ctx.createLinearGradient(lx - r, ly - r, lx + r, ly + r);
  let bezelWidth = Math.max(6, r * 0.082);
  if (style === 'gold-ring' || style === 'rounded-card') {
    bezelGrad.addColorStop(0, '#FBE9B7');
    bezelGrad.addColorStop(0.28, '#D4AF37');
    bezelGrad.addColorStop(0.62, '#805B1E');
    bezelGrad.addColorStop(1, '#F5DB96');
  } else if (style === 'round-silver') {
    bezelGrad.addColorStop(0, '#FFFFFF');
    bezelGrad.addColorStop(0.35, '#CBD5E1');
    bezelGrad.addColorStop(0.7, '#475569');
    bezelGrad.addColorStop(1, '#E2E8F0');
  } else if (style === 'emerald-brass') {
    bezelGrad.addColorStop(0, '#1C7850');
    bezelGrad.addColorStop(0.45, '#0D3F2A');
    bezelGrad.addColorStop(1, '#166241');
    bezelWidth = Math.max(8, r * 0.1);
  } else if (style === 'minimal-clean') {
    bezelGrad.addColorStop(0, '#FFFFFF');
    bezelGrad.addColorStop(1, '#F1EEE8');
    bezelWidth = Math.max(5, r * 0.06);
  } else {
    // dark-glass
    bezelGrad.addColorStop(0, '#4B5563');
    bezelGrad.addColorStop(0.48, '#111317');
    bezelGrad.addColorStop(1, '#374151');
    bezelWidth = Math.max(7, r * 0.088);
  }

  ctx.save();
  traceLens();
  ctx.lineWidth = bezelWidth;
  ctx.strokeStyle = bezelGrad;
  ctx.stroke();

  if (style === 'emerald-brass') {
    traceLens();
    ctx.lineWidth = Math.max(2, r * 0.02);
    ctx.strokeStyle = '#DFB660';
    ctx.stroke();
  }

  // Fine outer chamfer rim highlight
  if (style !== 'minimal-clean') {
    if (isRoundedCard) {
      roundRectPath(ctx, lx - r - bezelWidth * 0.45, ly - r - bezelWidth * 0.45, (r + bezelWidth * 0.45) * 2, (r + bezelWidth * 0.45) * 2, r * 0.31);
    } else {
      ctx.beginPath();
      ctx.arc(lx, ly, r + bezelWidth * 0.45, 0, Math.PI * 2);
    }
    ctx.lineWidth = Math.max(1, r * 0.01);
    ctx.strokeStyle = style === 'dark-glass' ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.45)';
    ctx.stroke();
  }

  // Crisp micro zoom indicator chip on top rim (optional)
  if (mag.showZoomTag ?? true) {
    const tag = `${zoom.toFixed(1)}×`;
    const tagFont = Math.max(10, Math.round(r * 0.135));
    ctx.font = `700 ${tagFont}px "Plus Jakarta Sans", sans-serif`;
    const tw = ctx.measureText(tag).width + tagFont * 1.15;
    const th = tagFont * 1.55;
    const tx = lx - tw / 2;
    const ty = ly - r - th * 0.42;
    roundRectPath(ctx, tx, ty, tw, th, th / 2);
    ctx.fillStyle = style === 'minimal-clean' ? '#16181A' : '#141619';
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, r * 0.012);
    ctx.strokeStyle = accentHex;
    ctx.stroke();
    ctx.fillStyle = style === 'minimal-clean' ? '#FFFFFF' : '#F3F1EC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, lx, ty + th / 2 + 0.5);
  }
  ctx.restore();
}

export function hitTestMagnifier(
  px: number,
  py: number,
  mag: MagnifierState,
  w: number,
  h: number,
): boolean {
  if (!mag.enabled) return false;
  const r = Math.max(40, Math.min(w, h) * mag.sizeFrac);
  const lx = mag.x * w;
  const ly = mag.y * h;
  return Math.hypot(px - lx, py - ly) <= r * 1.12;
}

export function renderStudioDocument(opts: RenderStudioOptions): Map<string, LayerBounds> {
  const {
    canvas,
    doc,
    width,
    height,
    isExport = false,
    selectedLayerId = null,
    activeMaskLayerId = null,
    liveMaskCanvas = null,
    showCenterSnapX = false,
    showCenterSnapY = false,
    showGrid = false,
    compareOriginal = false,
    bgOverride = null,
    magnifier = null,
    hideSelectionGizmo = false,
    onImageLoaded,
  } = opts;

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return new Map<string, LayerBounds>();

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const effectiveDoc = bgOverride === 'transparent'
    ? { ...doc, bgPresetId: 'transparent' as const, bgMode: 'transparent' as const }
    : doc;

  const qualityEdge = isExport ? Math.max(width, height, 1800) : Math.min(960, Math.max(width, height));

  const boundsMap = drawSceneContent(
    ctx,
    effectiveDoc,
    width,
    height,
    qualityEdge,
    isExport,
    bgOverride,
    selectedLayerId,
    activeMaskLayerId,
    liveMaskCanvas,
    compareOriginal,
    onImageLoaded,
  );

  // Render RAZOR-SHARP Magnifier loupe on live canvas OR baked into HD export
  if (magnifier?.enabled && (!isExport || magnifier.bakeToExport)) {
    drawMagnifierLoupe(
      ctx,
      effectiveDoc,
      magnifier,
      width,
      height,
      qualityEdge,
      isExport,
      bgOverride,
      selectedLayerId,
      activeMaskLayerId,
      liveMaskCanvas,
      compareOriginal,
      onImageLoaded,
    );
  }

  // Interactive guides & selection box (never exported!)
  if (!isExport) {
    if (showGrid) {
      ctx.save();
      ctx.strokeStyle = 'rgba(200, 163, 85, 0.34)';
      ctx.lineWidth = Math.max(1, width * 0.0014);
      // Rule of thirds lines
      for (const frac of [1 / 3, 2 / 3]) {
        ctx.beginPath();
        ctx.moveTo(width * frac, 0);
        ctx.lineTo(width * frac, height);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, height * frac);
        ctx.lineTo(width, height * frac);
        ctx.stroke();
      }
      // Subtle safe margin rectangle (6%)
      const pad = Math.min(width, height) * 0.06;
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(243, 241, 236, 0.28)';
      ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);
      ctx.restore();
    }

    if (showCenterSnapX) {
      ctx.save();
      ctx.strokeStyle = 'rgba(200, 163, 85, 0.9)';
      ctx.lineWidth = Math.max(1.5, width * 0.002);
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.stroke();
      ctx.restore();
    }
    if (showCenterSnapY) {
      ctx.save();
      ctx.strokeStyle = 'rgba(200, 163, 85, 0.9)';
      ctx.lineWidth = Math.max(1.5, width * 0.002);
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
      ctx.restore();
    }

    if (selectedLayerId && !hideSelectionGizmo) {
      const b = boundsMap.get(selectedLayerId);
      if (b) {
        drawSelectionGizmo(ctx, b, Math.min(width, height));
      }
    }
  }

  ctx.restore();
  return boundsMap;
}

function drawSelectionGizmo(
  ctx: CanvasRenderingContext2D,
  b: LayerBounds,
  minDim: number,
) {
  const pad = Math.max(6, minDim * 0.009);
  const hw = b.w / 2 + pad;
  const hh = b.h / 2 + pad;
  const handleS = Math.max(13, minDim * 0.025);

  ctx.save();
  ctx.translate(b.cx, b.cy);
  ctx.rotate(b.rotationRad);

  // Crisp subtle dark halo so selection box is legible on both ivory and dark backgrounds
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = Math.max(3.5, minDim * 0.0046);
  ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);

  // Signature Antique Gold precision frame
  ctx.strokeStyle = '#C8A355';
  ctx.lineWidth = Math.max(2, minDim * 0.0026);
  ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);

  // Crisp ivory square corner handles with emerald/gold edge
  const corners = [
    [-hw, -hh],
    [hw, -hh],
    [-hw, hh],
    [hw, hh],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = '#F3F1EC';
    ctx.strokeStyle = '#166241';
    ctx.lineWidth = Math.max(2, minDim * 0.0026);
    ctx.fillRect(cx - handleS / 2, cy - handleS / 2, handleS, handleS);
    ctx.strokeRect(cx - handleS / 2, cy - handleS / 2, handleS, handleS);
  }

  // Top rotation stem + gold circular knob
  const rotDist = Math.max(30, minDim * 0.056);
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.lineTo(0, -hh - rotDist);
  ctx.strokeStyle = '#C8A355';
  ctx.lineWidth = Math.max(1.8, minDim * 0.0022);
  ctx.stroke();

  const knobR = Math.max(9, minDim * 0.017);
  ctx.beginPath();
  ctx.arc(0, -hh - rotDist, knobR, 0, Math.PI * 2);
  ctx.fillStyle = '#C8A355';
  ctx.fill();
  ctx.lineWidth = Math.max(2, minDim * 0.0025);
  ctx.strokeStyle = '#141619';
  ctx.stroke();

  ctx.restore();
}

export function hitTestGizmo(
  px: number,
  py: number,
  b: LayerBounds,
  minDim: number,
): 'rotate' | 'scale' | 'move' | null {
  const dx = px - b.cx;
  const dy = py - b.cy;
  const cos = Math.cos(-b.rotationRad);
  const sin = Math.sin(-b.rotationRad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;

  const pad = Math.max(6, minDim * 0.009);
  const hw = b.w / 2 + pad;
  const hh = b.h / 2 + pad;
  const hitR = Math.max(24, minDim * 0.045);

  const rotDist = Math.max(28, minDim * 0.055);
  if (Math.hypot(lx, ly - (-hh - rotDist)) <= hitR) {
    return 'rotate';
  }

  const corners = [
    [-hw, -hh],
    [hw, -hh],
    [-hw, hh],
    [hw, hh],
  ];
  for (const [cx, cy] of corners) {
    if (Math.hypot(lx - cx, ly - cy) <= hitR) {
      return 'scale';
    }
  }

  if (Math.abs(lx) <= hw + 8 && Math.abs(ly) <= hh + 8) {
    return 'move';
  }
  return null;
}

export function hitTestLayers(
  px: number,
  py: number,
  layers: StudioLayer[],
  boundsMap: Map<string, LayerBounds>,
  minDim: number,
): StudioLayer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (!l.visible || l.locked) continue;
    const b = boundsMap.get(l.id);
    if (!b) continue;
    const hit = hitTestGizmo(px, py, b, minDim);
    if (hit) return l;
  }
  return null;
}
