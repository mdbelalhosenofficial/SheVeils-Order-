import {
  buildProcessedPhotoCanvas,
  DEFAULT_BG_REMOVE,
  DEFAULT_TRANSFORM,
} from './photoEditor';
import type { ImageLayer } from './studioTemplates';

const imageElCache = new Map<string, Promise<HTMLImageElement | null>>();
const processedLayerCache = new Map<string, HTMLCanvasElement>();
const maskCanvasCache = new Map<string, HTMLCanvasElement>();
export const tintedLogoCache = new Map<string, HTMLCanvasElement>();
const syncImageMap = new Map<string, HTMLImageElement>();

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

export function getProcessedImageCanvas(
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
  const maskSource =
    liveMaskCanvas || (layer.maskDataUrl ? getMaskCanvasSync(layer.id, layer.maskDataUrl) : null);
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

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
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

export function getPaperGrainCanvas(): HTMLCanvasElement | null {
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
