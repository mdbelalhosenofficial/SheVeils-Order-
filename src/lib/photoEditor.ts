export interface PhotoAdjustments {
  /** -60 to +60 */
  brightness: number;
  /** -50 to +80 */
  contrast: number;
  /** -100 to +80 */
  saturation: number;
  /** -50 to +50 — negative cool, positive warm gold */
  warmth: number;
  /** -40 to +100 — deepens muddy grays to rich velvet black while keeping white text crisp */
  blacks: number;
  /** 0 to 100 — unsharp clarity for woven tags and stitching */
  sharpness: number;
}

export const DEFAULT_PHOTO_ADJUSTMENTS: PhotoAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  blacks: 0,
  sharpness: 0,
};

export type AspectPreset = 'original' | '1:1' | '4:5' | '16:9' | '9:16';

export interface CropRect {
  /** Normalized 0..1 coordinates inside the rotated image */
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FULL_CROP_RECT: CropRect = { x: 0, y: 0, w: 1, h: 1 };

export interface TransformOptions {
  aspect: AspectPreset;
  rotateDeg: 0 | 90 | 180 | 270;
  /** Fine straighten tilt -45° to +45° */
  straightenDeg: number;
  flipH: boolean;
  flipV: boolean;
  /** 'cover' crops cleanly to ratio; 'contain' pads photo without cutting off edges */
  fitMode: 'contain' | 'cover';
  /** Pad color when fitMode === 'contain' ('auto' samples outer border color) */
  padBg: string;
  /** Manual crop rectangle applied to output (when not full 0,0,1,1) */
  cropRect: CropRect;
  /** Manual image zoom inside frame (0.5 to 2.5) */
  imageScale: number;
  /** Manual horizontal pan offset (-0.5 to +0.5 of frame width) */
  panX: number;
  /** Manual vertical pan offset (-0.5 to +0.5 of frame height) */
  panY: number;
}

export const DEFAULT_TRANSFORM: TransformOptions = {
  aspect: 'original',
  rotateDeg: 0,
  straightenDeg: 0,
  flipH: false,
  flipV: false,
  fitMode: 'contain',
  padBg: 'auto',
  cropRect: { ...FULL_CROP_RECT },
  imageScale: 1,
  panX: 0,
  panY: 0,
};

export type BgBackdrop =
  | 'transparent'
  | 'white'
  | 'cream'
  | 'gray'
  | 'black';

export interface BgRemoveOptions {
  enabled: boolean;
  /** 10 to 95 (color distance tolerance) */
  tolerance: number;
  /** 0 to 45 (soft edge feather width) */
  feather: number;
  /** Also clear trapped background pockets inside sleeves, loops, and hangers */
  removeInnerHoles?: boolean;
  /** Remove bright/gray halo fringe around dark fabrics */
  decontaminateEdge?: boolean;
  /** Replace background with transparent PNG or solid studio tone */
  backdrop: BgBackdrop;
  /** Optional custom hex color when user picks one */
  customColor?: string;
}

export const DEFAULT_BG_REMOVE: BgRemoveOptions = {
  enabled: false,
  tolerance: 34,
  feather: 16,
  removeInnerHoles: false,
  decontaminateEdge: true,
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
      warmth: 0,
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
      warmth: 4,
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
      warmth: 0,
      blacks: 42,
      sharpness: 75,
    },
  },
  {
    id: 'warm-luxury',
    labelBn: 'ওয়ার্ম গোল্ড',
    labelEn: 'Warm Luxury',
    adjustments: {
      brightness: 5,
      contrast: 16,
      saturation: 12,
      warmth: 18,
      blacks: 30,
      sharpness: 24,
    },
  },
];

export const BACKDROP_HEX: Record<Exclude<BgBackdrop, 'transparent'>, string> = {
  white: '#FFFFFF',
  cream: '#FAF5EA',
  gray: '#ECEEEF',
  black: '#0D0E10',
};

const ASPECT_RATIO_MAP: Record<Exclude<AspectPreset, 'original'>, number> = {
  '1:1': 1,
  '4:5': 4 / 5,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
};

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => clamp255(c).toString(16).padStart(2, '0')).join('')}`;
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
 * Collects up to 3 representative border backdrop tones (handles gradients & soft wall shadows)
 * while ignoring small dark corner logos.
 */
function sampleBackdropClusters(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): Array<[number, number, number]> {
  const stepX = Math.max(1, Math.floor(w / 32));
  const stepY = Math.max(1, Math.floor(h / 32));
  const samples: Array<{ r: number; g: number; b: number; lum: number }> = [];

  const pushPixel = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    if (data[idx + 3] < 200) return;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    samples.push({ r, g, b, lum });
  };

  const pad = Math.min(4, Math.max(1, Math.floor(Math.min(w, h) * 0.015)));
  for (let x = pad; x < w - pad; x += stepX) {
    pushPixel(x, pad);
    pushPixel(x, h - 1 - pad);
  }
  for (let y = pad; y < h - pad; y += stepY) {
    pushPixel(pad, y);
    pushPixel(w - 1 - pad, y);
  }

  if (samples.length === 0) return [[250, 246, 238]];

  const light = samples.filter((s) => s.lum >= 155);
  const pool = light.length >= samples.length * 0.35 ? light : samples;

  // Greedy clustering with perceptual merge radius
  const clusters: Array<{ r: number; g: number; b: number; count: number }> = [];
  for (const s of pool) {
    let best: { r: number; g: number; b: number; count: number } | null = null;
    let bestDist = 42;
    for (const c of clusters) {
      const dr = s.r - c.r;
      const dg = s.g - c.g;
      const db = s.b - c.b;
      const d = Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (best) {
      const n = best.count + 1;
      best.r = (best.r * best.count + s.r) / n;
      best.g = (best.g * best.count + s.g) / n;
      best.b = (best.b * best.count + s.b) / n;
      best.count = n;
    } else {
      clusters.push({ r: s.r, g: s.g, b: s.b, count: 1 });
    }
  }

  clusters.sort((a, b) => b.count - a.count);
  const minCount = Math.max(2, Math.floor(pool.length * 0.08));
  const top = clusters.filter((c) => c.count >= minCount).slice(0, 3);
  if (top.length === 0) return [[pool[0].r, pool[0].g, pool[0].b]];
  return top.map((c) => [c.r, c.g, c.b] as [number, number, number]);
}

function perceptualDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(
    (((512 + rMean) * dr * dr) >> 8) +
      4 * dg * dg +
      (((767 - rMean) * db * db) >> 8),
  ) * 0.42;
}

/**
 * Multi-stage studio background remover:
 * 1. Multi-zone border clustering (handles uneven wall lighting & soft shadows)
 * 2. Perceptual Redmean distance + edge-barrier flood fill (preserves fine garment edges)
 * 3. Optional trapped inner-pocket cleanup (between sleeves/loops/straps)
 * 4. Anti-aliased alpha feathering + halo fringe color decontamination (velvet-clean dark fabrics)
 */
function applySmartBackgroundRemoval(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  tolerance: number,
  feather: number,
  removeInnerHoles = false,
  decontaminateEdge = true,
) {
  const clusters = sampleBackdropClusters(data, w, h);
  const primaryBg = clusters[0];
  const thresh = Math.max(8, (tolerance / 100) * 145);
  const soft = Math.max(6, (feather / 100) * 78);
  const highThresh = thresh + soft;
  const total = w * h;

  const nearestClusterInfo = (idx: number): { dist: number; bg: [number, number, number] } => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    let bestDist = Infinity;
    let bestBg = primaryBg;
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i];
      const d = perceptualDist(r, g, b, c[0], c[1], c[2]);
      if (d < bestDist) {
        bestDist = d;
        bestBg = c;
      }
    }
    return { dist: bestDist, bg: bestBg };
  };

  // Precompute local edge gradient strength to stop flood fill from bleeding across crisp contours
  const distMap = new Float32Array(total);
  const nearestBgIdx = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    if (data[idx + 3] < 8) {
      distMap[p] = 0;
      nearestBgIdx[p] = 0;
      continue;
    }
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    let bestD = Infinity;
    let bestI = 0;
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i];
      const d = perceptualDist(r, g, b, c[0], c[1], c[2]);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    distMap[p] = bestD;
    nearestBgIdx[p] = bestI;
  }

  // Flood fill from all borders (plus gentle edge-barrier protection)
  const visited = new Uint8Array(total);
  const bgStrength = new Float32Array(total); // 0 = foreground, 1 = fully removed background
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueueIfBg = (x: number, y: number, fromDist: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    const d = distMap[p];
    // Reject sharp jump across garment border when pixel is already near the soft edge
    const stepJump = d - fromDist;
    if (d <= highThresh && (d <= thresh * 0.92 || stepJump < Math.max(24, soft * 0.72))) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueueIfBg(x, 0, distMap[x]);
    enqueueIfBg(x, h - 1, distMap[(h - 1) * w + x]);
  }
  for (let y = 1; y < h - 1; y++) {
    enqueueIfBg(0, y, distMap[y * w]);
    enqueueIfBg(w - 1, y, distMap[y * w + w - 1]);
  }

  while (head < tail) {
    const p = queue[head++];
    const d = distMap[p];
    if (d <= thresh) {
      bgStrength[p] = 1;
    } else {
      const keepFrac = Math.max(0, Math.min(1, (d - thresh) / soft));
      bgStrength[p] = 1 - keepFrac;
    }

    if (d <= highThresh * 0.95) {
      const x = p % w;
      const y = (p - x) / w;
      enqueueIfBg(x - 1, y, d);
      enqueueIfBg(x + 1, y, d);
      enqueueIfBg(x, y - 1, d);
      enqueueIfBg(x, y + 1, d);
    }
  }

  // Optional inner trapped-pocket cleanup (strictly tighter threshold so white logos stay safe)
  if (removeInnerHoles) {
    const holeThresh = thresh * 0.72;
    const holeSoft = Math.max(5, soft * 0.65);
    const holeHigh = holeThresh + holeSoft;
    for (let p = 0; p < total; p++) {
      if (visited[p] || data[p * 4 + 3] < 8) continue;
      const d = distMap[p];
      if (d <= holeThresh) {
        bgStrength[p] = 1;
        visited[p] = 1;
      } else if (d < holeHigh) {
        const s = 1 - Math.max(0, Math.min(1, (d - holeThresh) / holeSoft));
        if (s > bgStrength[p]) bgStrength[p] = s;
      }
    }
  }

  // Gentle 3x3 alpha smoothing pass on transition pixels only (removes jagged stair-stepping)
  const finalAlpha = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const origA = data[p * 4 + 3];
      const keep = 1 - bgStrength[p];
      if (keep <= 0.02) {
        finalAlpha[p] = 0;
        continue;
      }
      if (keep >= 0.98) {
        // Also feather 1px immediately adjacent to removed background
        if (x > 0 && x < w - 1 && y > 0 && y < h - 1 && soft >= 10) {
          const nRemoved =
            (bgStrength[p - 1] > 0.85 ? 1 : 0) +
            (bgStrength[p + 1] > 0.85 ? 1 : 0) +
            (bgStrength[p - w] > 0.85 ? 1 : 0) +
            (bgStrength[p + w] > 0.85 ? 1 : 0);
          if (nRemoved >= 3) {
            finalAlpha[p] = Math.round(origA * 0.48);
          } else if (nRemoved === 2) {
            finalAlpha[p] = Math.round(origA * 0.78);
          } else {
            finalAlpha[p] = origA;
          }
        } else {
          finalAlpha[p] = origA;
        }
        continue;
      }
      finalAlpha[p] = Math.round(origA * keep);
    }
  }

  // Apply final alpha + optional halo color decontamination on semi-transparent fringe pixels
  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const newA = finalAlpha[p];
    data[idx + 3] = newA;

    if (decontaminateEdge && newA > 4 && newA < 235) {
      const bg = clusters[nearestBgIdx[p]] || nearestClusterInfo(idx).bg;
      const aNorm = newA / 255;
      const invBg = 1 - aNorm;
      // Recover true foreground color by subtracting background spill
      const denom = Math.max(0.28, aNorm);
      data[idx] = clamp255((data[idx] - bg[0] * invBg) / denom);
      data[idx + 1] = clamp255((data[idx + 1] - bg[1] * invBg) / denom);
      data[idx + 2] = clamp255((data[idx + 2] - bg[2] * invBg) / denom);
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
  const blacksAmount = adj.blacks / 100;
  const warmShift = (adj.warmth / 50) * 26;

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

    // 3. Warmth / Temperature shift
    if (warmShift !== 0) {
      r += warmShift;
      g += warmShift * 0.18;
      b -= warmShift * 0.92;
    }

    // 4. Saturation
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
    adj.warmth !== 0 ||
    adj.blacks !== 0 ||
    adj.sharpness !== 0
  );
}

export function isFullCrop(r: CropRect): boolean {
  return (
    Math.abs(r.x) < 0.005 &&
    Math.abs(r.y) < 0.005 &&
    Math.abs(r.w - 1) < 0.005 &&
    Math.abs(r.h - 1) < 0.005
  );
}

export function hasNonDefaultTransform(tf: TransformOptions): boolean {
  return (
    tf.aspect !== 'original' ||
    tf.rotateDeg !== 0 ||
    Math.abs(tf.straightenDeg) >= 0.1 ||
    tf.flipH ||
    tf.flipV ||
    !isFullCrop(tf.cropRect) ||
    Math.abs(tf.imageScale - 1) >= 0.01 ||
    Math.abs(tf.panX) >= 0.005 ||
    Math.abs(tf.panY) >= 0.005
  );
}

/**
 * Produces a processed offscreen canvas with optional smart background removal,
 * studio backdrop replacement, velvet-black/tone/warmth adjustments, sharpness clarity,
 * 90° rotation + fine straighten, flip, interactive freehand crop rectangle,
 * manual image zoom/pan, and aspect-ratio frame.
 */
export function buildProcessedPhotoCanvas(params: {
  img: HTMLImageElement;
  maxEdge: number;
  adjustments: PhotoAdjustments;
  bgRemove: BgRemoveOptions;
  transform?: TransformOptions;
  /** When true (during live crop dragging), skips applying cropRect & aspect frame so handles sit over the full rotated photo */
  previewCropMode?: boolean;
}): HTMLCanvasElement {
  const {
    img,
    maxEdge,
    adjustments,
    bgRemove,
    transform = DEFAULT_TRANSFORM,
    previewCropMode = false,
  } = params;
  const nw = img.naturalWidth || img.width || 1000;
  const nh = img.naturalHeight || img.height || 1000;
  const scale = maxEdge / Math.max(nw, nh);
  const w = Math.max(64, Math.round(nw * Math.min(2.0, scale)));
  const h = Math.max(64, Math.round(nh * Math.min(2.0, scale)));

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = w;
  baseCanvas.height = h;
  const bctx = baseCanvas.getContext('2d', { willReadFrequently: true });
  if (!bctx) return baseCanvas;

  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(img, 0, 0, w, h);

  let sampledBorderHex = '#FFFFFF';
  const needsPixels =
    bgRemove.enabled ||
    hasNonDefaultAdjustments(adjustments) ||
    transform.padBg === 'auto';

  if (needsPixels) {
    const imgData = bctx.getImageData(0, 0, w, h);
    const { data } = imgData;

    if (transform.padBg === 'auto') {
      const [br, bg, bb] = sampleDominantBorderColor(data, w, h);
      sampledBorderHex = rgbToHex(br, bg, bb);
    }
    if (bgRemove.enabled) {
      applySmartBackgroundRemoval(
        data,
        w,
        h,
        bgRemove.tolerance,
        bgRemove.feather,
        Boolean(bgRemove.removeInnerHoles),
        bgRemove.decontaminateEdge !== false,
      );
    }
    if (hasNonDefaultAdjustments(adjustments)) {
      applyToneAdjustments(data, adjustments);
    }
    if (adjustments.sharpness > 0) {
      applyUnsharpClarity(data, w, h, adjustments.sharpness);
    }

    bctx.putImageData(imgData, 0, 0);
  }

  const isTransparentBg = bgRemove.enabled && bgRemove.backdrop === 'transparent';
  const resolvedSolidBackdrop =
    bgRemove.enabled && bgRemove.backdrop !== 'transparent'
      ? bgRemove.customColor && bgRemove.customColor.startsWith('#')
        ? bgRemove.customColor
        : BACKDROP_HEX[bgRemove.backdrop]
      : transform.padBg !== 'auto' && transform.padBg.startsWith('#')
        ? transform.padBg
        : sampledBorderHex;

  // 1. Apply 90° rotation + fine straighten + horizontal/vertical flip
  const rot = transform.rotateDeg;
  const swapDims = rot === 90 || rot === 270;
  const rw = swapDims ? h : w;
  const rh = swapDims ? w : h;

  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rw;
  rotCanvas.height = rh;
  const rctx = rotCanvas.getContext('2d');
  if (rctx) {
    rctx.imageSmoothingEnabled = true;
    rctx.imageSmoothingQuality = 'high';
    if (!isTransparentBg && Math.abs(transform.straightenDeg) >= 0.1) {
      rctx.fillStyle = resolvedSolidBackdrop;
      rctx.fillRect(0, 0, rw, rh);
    }
    rctx.translate(rw / 2, rh / 2);
    if (rot !== 0) rctx.rotate((rot * Math.PI) / 180);
    if (Math.abs(transform.straightenDeg) >= 0.1) {
      rctx.rotate((transform.straightenDeg * Math.PI) / 180);
      // Slight auto-zoom when straightening so corners never show empty wedges
      const rad = (Math.abs(transform.straightenDeg) * Math.PI) / 180;
      const fillBoost = Math.cos(rad) + Math.sin(rad) * Math.max(w / h, h / w) * 0.55;
      rctx.scale(Math.max(1, fillBoost), Math.max(1, fillBoost));
    }
    rctx.scale(transform.flipH ? -1 : 1, transform.flipV ? -1 : 1);
    rctx.drawImage(baseCanvas, -w / 2, -h / 2, w, h);
  }

  // If user is currently interacting with crop handles, return full rotated image cleanly
  if (previewCropMode) {
    if (bgRemove.enabled && bgRemove.backdrop !== 'transparent') {
      const out = document.createElement('canvas');
      out.width = rw;
      out.height = rh;
      const octx = out.getContext('2d');
      if (octx) {
        octx.fillStyle = resolvedSolidBackdrop;
        octx.fillRect(0, 0, rw, rh);
        octx.drawImage(rotCanvas, 0, 0);
        return out;
      }
    }
    return rotCanvas;
  }

  // 2. Apply manual freehand crop rectangle (if set)
  let workCanvas: HTMLCanvasElement = rotCanvas;
  let ww = rw;
  let wh = rh;
  if (!isFullCrop(transform.cropRect)) {
    const cx = Math.max(0, Math.min(0.95, transform.cropRect.x));
    const cy = Math.max(0, Math.min(0.95, transform.cropRect.y));
    const cw = Math.max(0.05, Math.min(1 - cx, transform.cropRect.w));
    const ch = Math.max(0.05, Math.min(1 - cy, transform.cropRect.h));
    const sx = Math.round(cx * rw);
    const sy = Math.round(cy * rh);
    const sw = Math.max(32, Math.round(cw * rw));
    const sh = Math.max(32, Math.round(ch * rh));

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = sw;
    cropCanvas.height = sh;
    const cctx = cropCanvas.getContext('2d');
    if (cctx) {
      cctx.imageSmoothingEnabled = true;
      cctx.imageSmoothingQuality = 'high';
      cctx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      workCanvas = cropCanvas;
      ww = sw;
      wh = sh;
    }
  }

  // 3. Apply aspect ratio frame & manual image zoom/pan
  const hasAspect = transform.aspect !== 'original';
  const hasScaleOrPan =
    Math.abs(transform.imageScale - 1) >= 0.01 ||
    Math.abs(transform.panX) >= 0.005 ||
    Math.abs(transform.panY) >= 0.005;

  if (hasAspect || hasScaleOrPan) {
    const srcRatio = ww / wh;
    const targetRatio = hasAspect ? ASPECT_RATIO_MAP[transform.aspect as Exclude<AspectPreset, 'original'>] : srcRatio;

    let outW = ww;
    let outH = wh;
    if (hasAspect) {
      if (transform.fitMode === 'contain') {
        if (srcRatio > targetRatio) {
          outW = ww;
          outH = Math.round(ww / targetRatio);
        } else {
          outH = wh;
          outW = Math.round(wh * targetRatio);
        }
      } else {
        if (srcRatio > targetRatio) {
          outH = wh;
          outW = Math.round(wh * targetRatio);
        } else {
          outW = ww;
          outH = Math.round(ww / targetRatio);
        }
      }
    }

    const longest = Math.max(outW, outH);
    if (longest > maxEdge) {
      const f = maxEdge / longest;
      outW = Math.max(64, Math.round(outW * f));
      outH = Math.max(64, Math.round(outH * f));
    }

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const octx = out.getContext('2d');
    if (octx) {
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      if (!isTransparentBg) {
        octx.fillStyle = resolvedSolidBackdrop;
        octx.fillRect(0, 0, outW, outH);
      }
      const baseScale =
        !hasAspect || transform.fitMode === 'contain'
          ? Math.min(outW / ww, outH / wh)
          : Math.max(outW / ww, outH / wh);
      const totalScale = baseScale * Math.max(0.5, Math.min(2.5, transform.imageScale));
      const dw = ww * totalScale;
      const dh = wh * totalScale;
      const dx = (outW - dw) / 2 + transform.panX * outW;
      const dy = (outH - dh) / 2 + transform.panY * outH;
      octx.drawImage(workCanvas, dx, dy, dw, dh);
      return out;
    }
  }

  // 4. Apply solid backdrop if BG removal replaced transparency
  if (bgRemove.enabled && bgRemove.backdrop !== 'transparent') {
    const out = document.createElement('canvas');
    out.width = ww;
    out.height = wh;
    const octx = out.getContext('2d');
    if (octx) {
      octx.fillStyle = resolvedSolidBackdrop;
      octx.fillRect(0, 0, ww, wh);
      octx.drawImage(workCanvas, 0, 0);
      return out;
    }
  }

  return workCanvas;
}
