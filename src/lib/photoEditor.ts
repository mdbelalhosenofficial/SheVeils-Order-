export interface PhotoAdjustments {
  /** -60 to +60 */
  brightness: number;
  /** -50 to +80 */
  contrast: number;
  /** -100 to +80 */
  saturation: number;
  /** -40 to +100 — deepens muddy grays to rich velvet black while keeping white text crisp */
  blacks: number;
  /** 0 to 100 — unsharp clarity for woven tags and stitching */
  sharpness: number;
}

export const DEFAULT_PHOTO_ADJUSTMENTS: PhotoAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  blacks: 0,
  sharpness: 0,
};

export type BgBackdrop =
  | 'transparent'
  | 'white'
  | 'cream'
  | 'gray'
  | 'black';

export interface BgRemoveOptions {
  enabled: boolean;
  /** 10 to 85 (color distance tolerance) */
  tolerance: number;
  /** 0 to 30 (soft edge feather width) */
  feather: number;
  /** Replace background with transparent PNG or solid studio tone */
  backdrop: BgBackdrop;
  /** Optional custom hex color when user picks one */
  customColor?: string;
}

export const DEFAULT_BG_REMOVE: BgRemoveOptions = {
  enabled: false,
  tolerance: 36,
  feather: 14,
  backdrop: 'white',
};

export const PHOTO_PRESETS: Array<{
  id: string;
  labelBn: string;
  labelEn: string;
  adjustments: PhotoAdjustments;
}> = [
  {
    id: 'original',
    labelBn: 'অরিজিনাল',
    labelEn: 'Original',
    adjustments: { ...DEFAULT_PHOTO_ADJUSTMENTS },
  },
  {
    id: 'deep-black',
    labelBn: 'ডিপ ব্ল্যাক',
    labelEn: 'Deep Black',
    adjustments: {
      brightness: -4,
      contrast: 22,
      saturation: 8,
      blacks: 68,
      sharpness: 38,
    },
  },
  {
    id: 'studio-clean',
    labelBn: 'স্টুডিও লাইট',
    labelEn: 'Studio Light',
    adjustments: {
      brightness: 12,
      contrast: 14,
      saturation: 4,
      blacks: 22,
      sharpness: 25,
    },
  },
  {
    id: 'crisp-tag',
    labelBn: 'ক্রিস্প ডিটেল',
    labelEn: 'Crisp Detail',
    adjustments: {
      brightness: 4,
      contrast: 28,
      saturation: 0,
      blacks: 42,
      sharpness: 75,
    },
  },
];

export const BACKDROP_HEX: Record<Exclude<BgBackdrop, 'transparent'>, string> = {
  white: '#FFFFFF',
  cream: '#FAF5EA',
  gray: '#ECEEEF',
  black: '#0D0E10',
};

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Sample dominant outer border background color using median per channel,
 * ignoring dark corner logo badges (e.g. black SheVeils stamp in top-right).
 */
function sampleDominantBorderColor(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const samples: Array<{ r: number; g: number; b: number; lum: number }> = [];

  const stepX = Math.max(1, Math.floor(w / 24));
  const stepY = Math.max(1, Math.floor(h / 24));

  const pushPixel = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    if (data[idx + 3] < 200) return;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    samples.push({ r, g, b, lum });
  };

  for (let x = 2; x < w - 2; x += stepX) {
    pushPixel(x, 2);
    pushPixel(x, h - 3);
  }
  for (let y = 2; y < h - 2; y += stepY) {
    pushPixel(2, y);
    pushPixel(w - 3, y);
  }

  if (samples.length === 0) return [250, 246, 238];

  // If the majority of border pixels are bright, filter out dark corner logos/shadows
  const light = samples.filter((s) => s.lum >= 165);
  const pool = light.length >= samples.length * 0.35 ? light : samples;

  for (const s of pool) {
    rs.push(s.r);
    gs.push(s.g);
    bs.push(s.b);
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(pool.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

/**
 * Removes solid/studio backdrop cleanly via border flood-fill with soft anti-aliased feathering
 * so fabric edges stay velvety smooth and white woven logos inside dark garments stay untouched.
 */
function applySmartBackgroundRemoval(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  tolerance: number,
  feather: number,
) {
  const [br, bg, bb] = sampleDominantBorderColor(data, w, h);
  const thresh = (tolerance / 100) * 190; // perceptual Euclidean distance range
  const soft = Math.max(4, (feather / 100) * 90);
  const highThresh = thresh + soft;

  const colorDist = (idx: number) => {
    const dr = data[idx] - br;
    const dg = data[idx + 1] - bg;
    const db = data[idx + 2] - bb;
    // Weighted perceptual distance (slightly stronger on green/luma)
    return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db) * 1.15;
  };

  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueueIfBg = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    const d = colorDist(p * 4);
    if (d <= highThresh) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  // Seed flood-fill from all 4 outer edges
  for (let x = 0; x < w; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(w - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const idx = p * 4;
    const d = colorDist(idx);

    if (d <= thresh) {
      data[idx + 3] = 0;
    } else {
      const alphaFrac = (d - thresh) / soft;
      data[idx + 3] = Math.round(data[idx + 3] * Math.max(0, Math.min(1, alphaFrac)));
    }

    // Only expand flood-fill from pixels clearly inside background threshold
    if (d <= highThresh * 0.94) {
      const x = p % w;
      const y = (p - x) / w;
      enqueueIfBg(x - 1, y);
      enqueueIfBg(x + 1, y);
      enqueueIfBg(x, y - 1);
      enqueueIfBg(x, y + 1);
    }
  }
}

function applyToneAdjustments(
  data: Uint8ClampedArray,
  adj: PhotoAdjustments,
) {
  const brightOffset = (adj.brightness / 100) * 140;
  const contrastFactor = Math.pow((adj.contrast + 100) / 100, 1.45);
  const satFactor = Math.max(0, (adj.saturation + 100) / 100);
  const blacksAmount = adj.blacks / 100; // -0.4 to +1.0

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;

    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // 1. Smart Deep Black curve: crushes muddy dark grays to rich velvet black
    //    while keeping bright white tags/text (lum > 0.58) completely crisp!
    if (blacksAmount !== 0) {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (blacksAmount > 0 && lum < 0.58) {
        const w = Math.pow(1 - lum / 0.58, 1.35);
        const mul = Math.max(0, 1 - blacksAmount * 0.88 * w);
        r *= mul;
        g *= mul;
        b *= mul;
      } else if (blacksAmount < 0 && lum < 0.55) {
        const w = 1 - lum / 0.55;
        const lift = -blacksAmount * 52 * w;
        r += lift;
        g += lift;
        b += lift;
      }
    }

    // 2. Brightness + Contrast
    r = (r + brightOffset - 128) * contrastFactor + 128;
    g = (g + brightOffset - 128) * contrastFactor + 128;
    b = (b + brightOffset - 128) * contrastFactor + 128;

    // 3. Saturation
    if (satFactor !== 1) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * satFactor;
      g = gray + (g - gray) * satFactor;
      b = gray + (b - gray) * satFactor;
    }

    data[i] = clamp255(r);
    data[i + 1] = clamp255(g);
    data[i + 2] = clamp255(b);
  }
}

/** Fast 3x3 unsharp mask sharpening for razor-crisp woven tags & stitching */
function applyUnsharpClarity(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  sharpness: number,
) {
  const amount = (sharpness / 100) * 1.15;
  if (amount <= 0.01) return;
  const copy = new Uint8ClampedArray(data);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      if (copy[idx + 3] < 40) continue;
      for (let c = 0; c < 3; c++) {
        const center = copy[idx + c];
        const blur =
          (copy[((y - 1) * w + x) * 4 + c] +
            copy[((y + 1) * w + x) * 4 + c] +
            copy[(y * w + (x - 1)) * 4 + c] +
            copy[(y * w + (x + 1)) * 4 + c] +
            center * 2) /
          6;
        data[idx + c] = clamp255(center + (center - blur) * amount * 2.1);
      }
    }
  }
}

export function hasNonDefaultAdjustments(adj: PhotoAdjustments): boolean {
  return (
    adj.brightness !== 0 ||
    adj.contrast !== 0 ||
    adj.saturation !== 0 ||
    adj.blacks !== 0 ||
    adj.sharpness !== 0
  );
}

/**
 * Produces a processed offscreen canvas with optional smart background removal,
 * studio backdrop replacement, velvet-black/tone adjustments, and sharpness clarity.
 */
export function buildProcessedPhotoCanvas(params: {
  img: HTMLImageElement;
  maxEdge: number;
  adjustments: PhotoAdjustments;
  bgRemove: BgRemoveOptions;
}): HTMLCanvasElement {
  const { img, maxEdge, adjustments, bgRemove } = params;
  const nw = img.naturalWidth || img.width || 1000;
  const nh = img.naturalHeight || img.height || 1000;
  const scale = maxEdge / Math.max(nw, nh);
  const w = Math.max(64, Math.round(nw * Math.min(2.0, scale)));
  const h = Math.max(64, Math.round(nh * Math.min(2.0, scale)));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const needsPixels = bgRemove.enabled || hasNonDefaultAdjustments(adjustments);
  if (needsPixels) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const { data } = imgData;

    if (bgRemove.enabled) {
      applySmartBackgroundRemoval(data, w, h, bgRemove.tolerance, bgRemove.feather);
    }
    if (hasNonDefaultAdjustments(adjustments)) {
      applyToneAdjustments(data, adjustments);
    }
    if (adjustments.sharpness > 0) {
      applyUnsharpClarity(data, w, h, adjustments.sharpness);
    }

    ctx.putImageData(imgData, 0, 0);
  }

  if (bgRemove.enabled && bgRemove.backdrop !== 'transparent') {
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const octx = out.getContext('2d');
    if (octx) {
      const fill =
        bgRemove.customColor && bgRemove.customColor.startsWith('#')
          ? bgRemove.customColor
          : BACKDROP_HEX[bgRemove.backdrop];
      octx.fillStyle = fill;
      octx.fillRect(0, 0, w, h);
      octx.drawImage(canvas, 0, 0);
      return out;
    }
  }

  return canvas;
}
