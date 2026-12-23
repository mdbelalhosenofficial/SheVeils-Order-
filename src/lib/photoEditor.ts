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

export type BgRemoveMode = 'auto' | 'light' | 'dark' | 'custom';

export interface BgRemoveOptions {
  enabled: boolean;
  /** Optional precomputed neural alpha matte (e.g., RMBG-1.4 grayscale image) */
  aiMaskImage?: HTMLImageElement | null;
  /** -40 to +40 — tightens (-) or expands (+) neural matte edge non-destructively */
  maskShift?: number;
  /** 'auto' samples upper edges, 'light' targets white/cream walls, 'dark' targets dark walls, 'custom' uses targetColor */
  mode?: BgRemoveMode;
  /** Optional target hex color when mode === 'custom' */
  targetColor?: string;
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
  mode: 'auto',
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

function hexToRgb(hex?: string): [number, number, number] | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Collects up to 4 representative border backdrop tones while biasing away from
 * the bottom edge (where full-length abayas/garments often touch the frame)
 * and ignoring small dark corner logos.
 */
function sampleBackdropClusters(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  mode: BgRemoveMode = 'auto',
  targetColor?: string,
): Array<[number, number, number]> {
  if (mode === 'custom') {
    const rgb = hexToRgb(targetColor);
    if (rgb) return [rgb];
  }

  const stepX = Math.max(1, Math.floor(w / 36));
  const stepY = Math.max(1, Math.floor(h / 36));
  const samples: Array<{ r: number; g: number; b: number; lum: number; sat: number; weight: number }> = [];

  const pushPixel = (x: number, y: number, weight: number) => {
    const idx = (y * w + x) * 4;
    if (data[idx + 3] < 200) return;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
    samples.push({ r, g, b, lum, sat, weight });
  };

  const pad = Math.min(5, Math.max(1, Math.floor(Math.min(w, h) * 0.015)));
  const sideBottomLimit = Math.floor(h * 0.78);

  // Top edge (strongest wall/backdrop signal)
  for (let x = pad; x < w - pad; x += stepX) {
    pushPixel(x, pad, 2.0);
  }
  // Upper-to-mid left & right edges (avoids hem of full-length dresses)
  for (let y = pad; y < sideBottomLimit; y += stepY) {
    const wSide = y < h * 0.5 ? 1.5 : 1.0;
    pushPixel(pad, y, wSide);
    pushPixel(w - 1 - pad, y, wSide);
  }
  // Outer bottom corners only
  const cornerSpan = Math.max(pad + 4, Math.floor(w * 0.14));
  for (let x = pad; x < cornerSpan; x += Math.max(1, Math.floor(stepX / 2))) {
    pushPixel(x, h - 1 - pad, 1.0);
    pushPixel(w - 1 - x, h - 1 - pad, 1.0);
  }

  if (samples.length === 0) return [[250, 246, 238]];

  let pool = samples;
  if (mode === 'light') {
    const bright = samples.filter((s) => s.lum >= 145 && s.sat <= 0.35);
    pool = bright.length >= 4 ? bright : samples.filter((s) => s.lum >= 125);
    if (pool.length === 0) return [[248, 248, 248]];
  } else if (mode === 'dark') {
    const dark = samples.filter((s) => s.lum <= 95);
    pool = dark.length >= 4 ? dark : samples.filter((s) => s.lum <= 125);
    if (pool.length === 0) return [[18, 18, 22]];
  } else {
    // Auto: if upper/side border has strong bright/neutral presence, ignore dark corner logos & dark hems
    const brightWeight = samples
      .filter((s) => s.lum >= 152)
      .reduce((acc, s) => acc + s.weight, 0);
    const totalWeight = samples.reduce((acc, s) => acc + s.weight, 0);
    if (brightWeight >= totalWeight * 0.35) {
      const brightNeutral = samples.filter((s) => s.lum >= 152 && s.sat <= 0.42);
      pool = brightNeutral.length >= 5 ? brightNeutral : samples.filter((s) => s.lum >= 152);
    }
  }

  // Weighted greedy clustering with perceptual merge radius
  const clusters: Array<{ r: number; g: number; b: number; weight: number }> = [];
  for (const s of pool) {
    let best: { r: number; g: number; b: number; weight: number } | null = null;
    let bestDist = 38;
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
      const nw = best.weight + s.weight;
      best.r = (best.r * best.weight + s.r * s.weight) / nw;
      best.g = (best.g * best.weight + s.g * s.weight) / nw;
      best.b = (best.b * best.weight + s.b * s.weight) / nw;
      best.weight = nw;
    } else {
      clusters.push({ r: s.r, g: s.g, b: s.b, weight: s.weight });
    }
  }

  clusters.sort((a, b) => b.weight - a.weight);
  const sumW = pool.reduce((acc, s) => acc + s.weight, 0);
  const minW = Math.max(2, sumW * 0.07);
  const top = clusters.filter((c) => c.weight >= minW).slice(0, 4);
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
  const redmean = Math.sqrt(
    (((512 + rMean) * dr * dr) >> 8) +
      4 * dg * dg +
      (((767 - rMean) * db * db) >> 8),
  ) * 0.42;

  // Chroma penalty: protects colored garments, skin tones, and gold pendants on neutral walls
  const c1r = r1 - g1;
  const c1b = b1 - g1;
  const c2r = r2 - g2;
  const c2b = b2 - g2;
  const chromaDiff = Math.sqrt((c1r - c2r) ** 2 + (c1b - c2b) ** 2) * 0.28;
  return redmean + chromaDiff;
}

/**
 * Removes tiny floating dust specks detached from the main subject so cutouts stay spotless.
 */
function removeStraySpeckles(alpha: Uint8Array, w: number, h: number): void {
  const total = w * h;
  const maxSpeckleArea = Math.min(180, Math.max(24, Math.floor(total * 0.00028)));
  const seen = new Uint8Array(total);
  const stack = new Int32Array(maxSpeckleArea + 8);
  const component = new Int32Array(maxSpeckleArea + 8);

  for (let p = 0; p < total; p++) {
    if (seen[p] || alpha[p] < 24) continue;
    let sp = 0;
    let count = 0;
    let overflow = false;
    seen[p] = 1;
    stack[sp++] = p;

    while (sp > 0) {
      const cur = stack[--sp];
      if (count < maxSpeckleArea) {
        component[count] = cur;
      } else {
        overflow = true;
      }
      count++;
      if (overflow && sp > maxSpeckleArea) break;

      const x = cur % w;
      const y = (cur - x) / w;
      if (x > 0 && !seen[cur - 1] && alpha[cur - 1] >= 24) {
        seen[cur - 1] = 1;
        if (sp < stack.length) stack[sp++] = cur - 1;
      }
      if (x < w - 1 && !seen[cur + 1] && alpha[cur + 1] >= 24) {
        seen[cur + 1] = 1;
        if (sp < stack.length) stack[sp++] = cur + 1;
      }
      if (y > 0 && !seen[cur - w] && alpha[cur - w] >= 24) {
        seen[cur - w] = 1;
        if (sp < stack.length) stack[sp++] = cur - w;
      }
      if (y < h - 1 && !seen[cur + w] && alpha[cur + w] >= 24) {
        seen[cur + w] = 1;
        if (sp < stack.length) stack[sp++] = cur + w;
      }
    }

    if (!overflow && count <= maxSpeckleArea) {
      for (let i = 0; i < count; i++) {
        alpha[component[i]] = 0;
      }
    }
  }
}

/**
 * Multi-stage studio background remover:
 * 1. Upper-edge weighted multi-cluster backdrop modeling (supports auto/light/dark/custom)
 * 2. Chroma-aware perceptual Redmean distance + image gradient edge-barrier BFS
 * 3. Optional trapped inner-pocket cleanup (tighter threshold protects white logos/pearls)
 * 4. 3x3 transition alpha smoothing + stray floating speckle cleanup
 * 5. True interior-foreground RGB bleeding + background spill subtraction (kills light/dark halos)
 */
function applySmartBackgroundRemoval(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  tolerance: number,
  feather: number,
  removeInnerHoles = false,
  decontaminateEdge = true,
  mode: BgRemoveMode = 'auto',
  targetColor?: string,
) {
  const clusters = sampleBackdropClusters(data, w, h, mode, targetColor);
  const thresh = Math.max(8, (tolerance / 100) * 145);
  const soft = Math.max(6, (feather / 100) * 76);
  const highThresh = thresh + soft;
  const total = w * h;

  // 1. Distance map to nearest backdrop cluster + luminance map for edge barrier
  const distMap = new Float32Array(total);
  const lumMap = new Float32Array(total);
  const nearestBgIdx = new Uint8Array(total);

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    if (data[idx + 3] < 8) {
      distMap[p] = 0;
      lumMap[p] = 0;
      nearestBgIdx[p] = 0;
      continue;
    }
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    lumMap[p] = 0.299 * r + 0.587 * g + 0.114 * b;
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

  // 2. Fast local gradient barrier so low-contrast edges don't bleed into the subject
  const edgeMap = new Float32Array(total);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx = Math.abs(lumMap[p + 1] - lumMap[p - 1]);
      const gy = Math.abs(lumMap[p + w] - lumMap[p - w]);
      edgeMap[p] = gx + gy;
    }
  }

  // 3. Edge-barrier BFS flood fill from all border pixels
  const visited = new Uint8Array(total);
  const bgStrength = new Float32Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const edgeBarrier = Math.max(26, thresh * 1.15);

  const enqueueIfBg = (x: number, y: number, fromDist: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    const d = distMap[p];
    const stepJump = d - fromDist;
    const crossedSharpEdge = edgeMap[p] > edgeBarrier && d > thresh * 0.65;
    if (
      !crossedSharpEdge &&
      d <= highThresh &&
      (d <= thresh * 0.88 || stepJump < Math.max(22, soft * 0.7))
    ) {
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

    if (d <= highThresh * 0.96) {
      const x = p % w;
      const y = (p - x) / w;
      enqueueIfBg(x - 1, y, d);
      enqueueIfBg(x + 1, y, d);
      enqueueIfBg(x, y - 1, d);
      enqueueIfBg(x, y + 1, d);
    }
  }

  // 4. Optional inner trapped-pocket cleanup (tighter threshold protects logos/highlights)
  if (removeInnerHoles) {
    const holeThresh = thresh * 0.7;
    const holeSoft = Math.max(4, soft * 0.6);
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

  // 5. Build initial alpha matte + feather 1px edge touching removed background
  const rawAlpha = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const origA = data[p * 4 + 3];
      const keep = 1 - bgStrength[p];
      if (keep <= 0.02) {
        rawAlpha[p] = 0;
        continue;
      }
      if (keep >= 0.98) {
        if (x > 0 && x < w - 1 && y > 0 && y < h - 1 && soft >= 8) {
          const nRemoved =
            (bgStrength[p - 1] > 0.85 ? 1 : 0) +
            (bgStrength[p + 1] > 0.85 ? 1 : 0) +
            (bgStrength[p - w] > 0.85 ? 1 : 0) +
            (bgStrength[p + w] > 0.85 ? 1 : 0);
          if (nRemoved >= 3) rawAlpha[p] = Math.round(origA * 0.35);
          else if (nRemoved === 2) rawAlpha[p] = Math.round(origA * 0.72);
          else rawAlpha[p] = origA;
        } else {
          rawAlpha[p] = origA;
        }
        continue;
      }
      rawAlpha[p] = Math.round(origA * keep);
    }
  }

  // 6. Smooth transition pixels (3x3 weighted filter) to eliminate jagged stair-stepping
  const finalAlpha = new Uint8Array(rawAlpha);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const a = rawAlpha[p];
      if (a > 0 && a < 252) {
        const avg =
          (rawAlpha[p] * 4 +
            rawAlpha[p - 1] * 2 +
            rawAlpha[p + 1] * 2 +
            rawAlpha[p - w] * 2 +
            rawAlpha[p + w] * 2 +
            rawAlpha[p - w - 1] +
            rawAlpha[p - w + 1] +
            rawAlpha[p + w - 1] +
            rawAlpha[p + w + 1]) /
          16;
        finalAlpha[p] = Math.round(avg);
      }
    }
  }

  // 7. Remove tiny floating dust specks
  removeStraySpeckles(finalAlpha, w, h);

  // 8. Copy original RGB before decontamination so interior lookup always reads clean colors
  const srcRgb = decontaminateEdge ? new Uint8ClampedArray(data) : null;

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const newA = finalAlpha[p];
    data[idx + 3] = newA;

    if (decontaminateEdge && srcRgb && newA > 4 && newA < 240) {
      const x = p % w;
      const y = (p - x) / w;
      const bg = clusters[nearestBgIdx[p]] || clusters[0];

      // Subtract background color spill
      const aNorm = newA / 255;
      const invBg = 1 - aNorm;
      const denom = Math.max(0.28, aNorm);
      let unmixR = (srcRgb[idx] - bg[0] * invBg) / denom;
      let unmixG = (srcRgb[idx + 1] - bg[1] * invBg) / denom;
      let unmixB = (srcRgb[idx + 2] - bg[2] * invBg) / denom;

      // Also sample nearby solidly opaque interior foreground pixel (radius 3)
      // to pull true fabric color out onto anti-aliased edge pixels (kills white/gray halo!)
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;
      const y0 = Math.max(0, y - 3);
      const y1 = Math.min(h - 1, y + 3);
      const x0 = Math.max(0, x - 3);
      const x1 = Math.min(w - 1, x + 3);
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const np = ny * w + nx;
          if (finalAlpha[np] >= 244) {
            const ni = np * 4;
            sumR += srcRgb[ni];
            sumG += srcRgb[ni + 1];
            sumB += srcRgb[ni + 2];
            count++;
          }
        }
      }

      if (count > 0) {
        const fgR = sumR / count;
        const fgG = sumG / count;
        const fgB = sumB / count;
        const fgBlend = Math.min(0.78, Math.max(0.35, 1 - aNorm * 0.65));
        unmixR = unmixR * (1 - fgBlend) + fgR * fgBlend;
        unmixG = unmixG * (1 - fgBlend) + fgG * fgBlend;
        unmixB = unmixB * (1 - fgBlend) + fgB * fgBlend;
      }

      data[idx] = clamp255(unmixR);
      data[idx + 1] = clamp255(unmixG);
      data[idx + 2] = clamp255(unmixB);
    }
  }
}

/**
 * Studio-grade refinement pipeline for neural alpha mattes (BRIA RMBG-1.4):
 * 1. Bicubic resize to target canvas resolution
 * 2. Smoothstep threshold curve with live edge choke/expand (maskShift) & feather
 * 3. 3x3 weighted transition smoothing to kill stair-stepping
 * 4. Floating dust speckle cleanup
 * 5. Local background-aware spill subtraction + radius-4 opaque interior foreground RGB bleeding
 *    (eliminates bright white/gray halos around dark abayas, niqabs, hair, and fine edges)
 */
function applyNeuralAlphaMatte(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  aiMaskImg: HTMLImageElement,
  maskShift = 0,
  feather = 14,
  decontaminateEdge = true,
) {
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!mctx) return;

  mctx.imageSmoothingEnabled = true;
  mctx.imageSmoothingQuality = 'high';
  mctx.drawImage(aiMaskImg, 0, 0, w, h);
  const mData = mctx.getImageData(0, 0, w, h).data;

  const total = w * h;

  // Fast joint-bilateral color-guided snap on uncertain boundary pixels (0.04 < p < 0.96):
  // locks the 1024px neural matte razor-sharp onto the actual garment/hijab/product edge pixels!
  const guidedProb = new Float32Array(total);
  for (let p = 0; p < total; p++) {
    guidedProb[p] = mData[p * 4] / 255;
  }

  const refinedProb = new Float32Array(guidedProb);
  const sigmaColorSq = 2 * 26 * 26;
  const gRad = 2;
  for (let y = gRad; y < h - gRad; y++) {
    for (let x = gRad; x < w - gRad; x++) {
      const p = y * w + x;
      const centerProb = guidedProb[p];
      if (centerProb <= 0.04 || centerProb >= 0.96) continue;

      const cIdx = p * 4;
      const cr = data[cIdx];
      const cg = data[cIdx + 1];
      const cb = data[cIdx + 2];

      let wSum = 0;
      let pSum = 0;
      for (let ny = y - gRad; ny <= y + gRad; ny++) {
        for (let nx = x - gRad; nx <= x + gRad; nx++) {
          const np = ny * w + nx;
          const nIdx = np * 4;
          const dr = data[nIdx] - cr;
          const dg = data[nIdx + 1] - cg;
          const db = data[nIdx + 2] - cb;
          const colorDistSq = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
          const wColor = Math.exp(-colorDistSq / sigmaColorSq);
          wSum += wColor;
          pSum += guidedProb[np] * wColor;
        }
      }
      if (wSum > 0) {
        refinedProb[p] = pSum / wSum;
      }
    }
  }

  // Positive maskShift expands subject (lower threshold); negative tightens edge (higher threshold)
  const center = Math.max(0.18, Math.min(0.82, 0.52 - maskShift * 0.0085));
  const soft = Math.max(0.055, Math.min(0.45, 0.075 + feather * 0.0095));
  const lo = center - soft * 0.5;

  const rawAlpha = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const origA = data[idx + 3];
    if (origA === 0) continue;

    const prob = refinedProb[p];
    let t = (prob - lo) / soft;
    if (t <= 0) {
      rawAlpha[p] = 0;
    } else if (t >= 1) {
      rawAlpha[p] = origA;
    } else {
      // Cubic smoothstep for crisp yet silky edges
      const smooth = t * t * (3 - 2 * t);
      rawAlpha[p] = Math.round(origA * smooth);
    }
  }

  // Smooth only transition pixels (3x3 weighted filter)
  const finalAlpha = new Uint8Array(rawAlpha);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const a = rawAlpha[p];
      if (a > 0 && a < 252) {
        const avg =
          (a * 4 +
            rawAlpha[p - 1] * 2 +
            rawAlpha[p + 1] * 2 +
            rawAlpha[p - w] * 2 +
            rawAlpha[p + w] * 2 +
            rawAlpha[p - w - 1] +
            rawAlpha[p - w + 1] +
            rawAlpha[p + w - 1] +
            rawAlpha[p + w + 1]) /
          16;
        finalAlpha[p] = Math.round(avg);
      }
    }
  }

  // Clean tiny floating dust islands detached from the main subject
  removeStraySpeckles(finalAlpha, w, h);

  const srcRgb = decontaminateEdge ? new Uint8ClampedArray(data) : null;

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const newA = finalAlpha[p];
    data[idx + 3] = newA;

    if (decontaminateEdge && srcRgb && newA > 3 && newA < 246) {
      const x = p % w;
      const y = (p - x) / w;
      const aNorm = newA / 255;

      // Sample nearby solidly opaque interior foreground RGB AND local removed background RGB
      let fgR = 0;
      let fgG = 0;
      let fgB = 0;
      let fgCount = 0;
      let bgR = 0;
      let bgG = 0;
      let bgB = 0;
      let bgCount = 0;

      const rad = 4;
      const y0 = Math.max(0, y - rad);
      const y1 = Math.min(h - 1, y + rad);
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(w - 1, x + rad);

      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const np = ny * w + nx;
          const na = finalAlpha[np];
          const ni = np * 4;
          if (na >= 244) {
            fgR += srcRgb[ni];
            fgG += srcRgb[ni + 1];
            fgB += srcRgb[ni + 2];
            fgCount++;
          } else if (na <= 16) {
            bgR += srcRgb[ni];
            bgG += srcRgb[ni + 1];
            bgB += srcRgb[ni + 2];
            bgCount++;
          }
        }
      }

      if (fgCount > 0) {
        const meanFgR = fgR / fgCount;
        const meanFgG = fgG / fgCount;
        const meanFgB = fgB / fgCount;

        let outR = meanFgR;
        let outG = meanFgG;
        let outB = meanFgB;

        if (bgCount > 0) {
          const meanBgR = bgR / bgCount;
          const meanBgG = bgG / bgCount;
          const meanBgB = bgB / bgCount;
          const invBg = 1 - aNorm;
          const denom = Math.max(0.28, aNorm);
          const unmixR = (srcRgb[idx] - meanBgR * invBg) / denom;
          const unmixG = (srcRgb[idx + 1] - meanBgG * invBg) / denom;
          const unmixB = (srcRgb[idx + 2] - meanBgB * invBg) / denom;
          const fgWeight = Math.min(0.84, Math.max(0.4, 1 - aNorm * 0.58));
          outR = unmixR * (1 - fgWeight) + meanFgR * fgWeight;
          outG = unmixG * (1 - fgWeight) + meanFgG * fgWeight;
          outB = unmixB * (1 - fgWeight) + meanFgB * fgWeight;
        }

        data[idx] = clamp255(outR);
        data[idx + 1] = clamp255(outG);
        data[idx + 2] = clamp255(outB);
      }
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
      if (bgRemove.aiMaskImage && bgRemove.aiMaskImage.naturalWidth > 0) {
        applyNeuralAlphaMatte(
          data,
          w,
          h,
          bgRemove.aiMaskImage,
          bgRemove.maskShift || 0,
          bgRemove.feather,
          bgRemove.decontaminateEdge !== false,
        );
      } else {
        applySmartBackgroundRemoval(
          data,
          w,
          h,
          bgRemove.tolerance,
          bgRemove.feather,
          Boolean(bgRemove.removeInnerHoles),
          bgRemove.decontaminateEdge !== false,
          bgRemove.mode || 'auto',
          bgRemove.targetColor,
        );
      }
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
