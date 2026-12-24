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
  /** 'auto' samples borders, 'light' targets white/cream walls, 'dark' targets dark walls, 'custom' uses targetColor */
  mode?: BgRemoveMode;
  /** Optional target hex color when mode === 'custom' */
  targetColor?: string;
  /** 10 to 95 (color distance tolerance) */
  tolerance: number;
  /** 0 to 45 (soft edge feather width) */
  feather: number;
  /** 0 to 4 (px) — shaves leftover thin white/gray halo fringe inward along outer contour */
  edgeShrink?: number;
  /** Also clear trapped background pockets inside sleeves, loops, and hangers (OFF by default to protect logos/details) */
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
  feather: 14,
  edgeShrink: 0,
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
 * Pure-code studio background remover (instant, zero AI, zero interior holes by default):
 * 1. Weighted multi-cluster border backdrop modeling (auto / light / dark / custom)
 * 2. Chroma-aware perceptual Redmean distance + shadow-tolerant local-gradient BFS from outer borders ONLY
 *    (guarantees interior logos, woven tags, embroidery, pearls, creases & sheen stay 100% solid!)
 * 3. Optional trapped inner-pocket cleanup (tighter threshold, OFF by default)
 * 4. Optional morphological edge trim (edgeShrink 0–4px) to shave off stubborn 1px wall fringes
 * 5. 3x3 transition alpha smoothing + stray floating speckle cleanup
 * 6. Dark/color-safe interior foreground RGB bleeding (kills light/dark halos without white spikes)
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
  edgeShrink = 0,
) {
  const clusters = sampleBackdropClusters(data, w, h, mode, targetColor);
  const thresh = Math.max(8, (tolerance / 100) * 145);
  const soft = Math.max(4, (feather / 100) * 76);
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

  // 2. Local gradient magnitude barrier so low-contrast garment edges stop the flood cleanly
  const edgeMap = new Float32Array(total);
  for (let y = 1; y < h - 1; y++) {
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x++) {
      const p = rowOff + x;
      const gx = Math.abs(lumMap[p + 1] - lumMap[p - 1]);
      const gy = Math.abs(lumMap[p + w] - lumMap[p - w]);
      edgeMap[p] = gx + gy;
    }
  }

  // 3. Shadow-tolerant edge-barrier BFS flood fill strictly from outer image borders
  const visited = new Uint8Array(total);
  const bgStrength = new Float32Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const edgeBarrier = Math.max(24, thresh * 1.1);
  const maxStepDiff = Math.max(18, thresh * 0.45);
  const extendedLimit = highThresh + Math.min(26, thresh * 0.35);

  const enqueueIfBg = (x: number, y: number, fromP: number, fromDist: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    const d = distMap[p];
    if (d > extendedLimit) return;

    const crossedSharpEdge = edgeMap[p] > edgeBarrier && d > thresh * 0.6;
    if (crossedSharpEdge) return;

    if (d <= thresh) {
      visited[p] = 1;
      queue[tail++] = p;
      return;
    }

    // Allow smooth wall-shadow gradients only when neighbor RGB step is gentle
    const pi = p * 4;
    const fi = fromP * 4;
    const stepColorDist = perceptualDist(
      data[pi],
      data[pi + 1],
      data[pi + 2],
      data[fi],
      data[fi + 1],
      data[fi + 2],
    );
    const stepJump = d - fromDist;
    if (
      (d <= highThresh && stepJump < Math.max(20, soft * 0.7)) ||
      (d <= extendedLimit && stepColorDist <= maxStepDiff * 0.65 && edgeMap[p] < edgeBarrier * 0.55)
    ) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    const top = x;
    if (distMap[top] <= highThresh && !visited[top]) {
      visited[top] = 1;
      queue[tail++] = top;
    }
    const bot = (h - 1) * w + x;
    if (distMap[bot] <= highThresh && !visited[bot]) {
      visited[bot] = 1;
      queue[tail++] = bot;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    const lft = y * w;
    if (distMap[lft] <= highThresh && !visited[lft]) {
      visited[lft] = 1;
      queue[tail++] = lft;
    }
    const rgt = y * w + w - 1;
    if (distMap[rgt] <= highThresh && !visited[rgt]) {
      visited[rgt] = 1;
      queue[tail++] = rgt;
    }
  }

  while (head < tail) {
    const p = queue[head++];
    const d = distMap[p];
    if (d <= thresh) {
      bgStrength[p] = 1;
    } else if (d <= highThresh) {
      const keepFrac = Math.max(0, Math.min(1, (d - thresh) / soft));
      bgStrength[p] = 1 - keepFrac;
    } else {
      // Gently fade smooth wall shadows beyond thresh
      bgStrength[p] = Math.max(0.15, 1 - (d - thresh) / (extendedLimit - thresh + 1));
    }

    if (d <= extendedLimit * 0.96) {
      const x = p % w;
      const y = (p - x) / w;
      enqueueIfBg(x - 1, y, p, d);
      enqueueIfBg(x + 1, y, p, d);
      enqueueIfBg(x, y - 1, p, d);
      enqueueIfBg(x, y + 1, p, d);
    }
  }

  // 4. Optional inner trapped-pocket cleanup (strictly OFF by default to keep logos, pearls, tags & creases solid!)
  if (removeInnerHoles) {
    const holeThresh = thresh * 0.68;
    const holeSoft = Math.max(4, soft * 0.55);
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

  // 5. Build initial alpha matte + 1px adaptive transition against removed background
  const rawAlpha = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const p = rowOff + x;
      const origA = data[p * 4 + 3];
      const keep = 1 - bgStrength[p];
      if (keep <= 0.02) {
        rawAlpha[p] = 0;
        continue;
      }
      if (keep >= 0.98) {
        if (x > 0 && x < w - 1 && y > 0 && y < h - 1 && soft >= 7) {
          const nRemoved =
            (bgStrength[p - 1] > 0.85 ? 1 : 0) +
            (bgStrength[p + 1] > 0.85 ? 1 : 0) +
            (bgStrength[p - w] > 0.85 ? 1 : 0) +
            (bgStrength[p + w] > 0.85 ? 1 : 0);
          if (nRemoved >= 3) rawAlpha[p] = Math.round(origA * 0.3);
          else if (nRemoved === 2) rawAlpha[p] = Math.round(origA * 0.7);
          else rawAlpha[p] = origA;
        } else {
          rawAlpha[p] = origA;
        }
        continue;
      }
      rawAlpha[p] = Math.round(origA * keep);
    }
  }

  // 6. Optional morphological Edge Trim (shaves 1–4px of stubborn white/gray halo inward)
  const shrinkPasses = Math.max(0, Math.min(4, Math.round(edgeShrink || 0)));
  let workingAlpha = rawAlpha;
  for (let pass = 0; pass < shrinkPasses; pass++) {
    const next = new Uint8Array(workingAlpha);
    for (let y = 1; y < h - 1; y++) {
      const rowOff = y * w;
      for (let x = 1; x < w - 1; x++) {
        const p = rowOff + x;
        const a = workingAlpha[p];
        if (a === 0) continue;
        const minN = Math.min(
          workingAlpha[p - 1],
          workingAlpha[p + 1],
          workingAlpha[p - w],
          workingAlpha[p + w],
        );
        if (minN < a) {
          next[p] = minN;
        }
      }
    }
    workingAlpha = next;
  }

  // 7. Smooth only transition pixels (3x3 weighted filter) to eliminate jagged stair-stepping
  const finalAlpha = new Uint8Array(workingAlpha);
  for (let y = 1; y < h - 1; y++) {
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x++) {
      const p = rowOff + x;
      const a = workingAlpha[p];
      if (a > 0 && a < 252) {
        const avg =
          (a * 4 +
            workingAlpha[p - 1] * 2 +
            workingAlpha[p + 1] * 2 +
            workingAlpha[p - w] * 2 +
            workingAlpha[p + w] * 2 +
            workingAlpha[p - w - 1] +
            workingAlpha[p - w + 1] +
            workingAlpha[p + w - 1] +
            workingAlpha[p + w + 1]) /
          16;
        finalAlpha[p] = Math.round(avg);
      }
    }
  }

  // 8. Remove tiny floating dust specks
  removeStraySpeckles(finalAlpha, w, h);

  // 9. Dark/color-safe halo decontamination (never pushes dark garment edges up to pure #FFFFFF!)
  const srcRgb = decontaminateEdge ? new Uint8ClampedArray(data) : null;

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const newA = finalAlpha[p];
    data[idx + 3] = newA;

    if (decontaminateEdge && srcRgb && newA > 4 && newA < 244) {
      const x = p % w;
      const y = (p - x) / w;
      const bg = clusters[nearestBgIdx[p]] || clusters[0];

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;
      const y0 = Math.max(0, y - 3);
      const y1 = Math.min(h - 1, y + 3);
      const x0 = Math.max(0, x - 3);
      const x1 = Math.min(w - 1, x + 3);
      for (let ny = y0; ny <= y1; ny++) {
        const rowOff = ny * w;
        for (let nx = x0; nx <= x1; nx++) {
          const np = rowOff + nx;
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
        const fgLum = 0.299 * fgR + 0.587 * fgG + 0.114 * fgB;
        const bgLum = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];
        const origLum = 0.299 * srcRgb[idx] + 0.587 * srcRgb[idx + 1] + 0.114 * srcRgb[idx + 2];
        const aNorm = newA / 255;
        const invBg = 1 - aNorm;
        const denom = Math.max(0.32, aNorm);

        const bgIsBrighter = bgLum > fgLum + 20;
        const bgIsDarker = bgLum + 20 < fgLum;
        let unmixR = fgR;
        let unmixG = fgG;
        let unmixB = fgB;
        if ((bgIsBrighter && origLum <= bgLum) || (bgIsDarker && origLum >= bgLum)) {
          unmixR = (srcRgb[idx] - bg[0] * invBg) / denom;
          unmixG = (srcRgb[idx + 1] - bg[1] * invBg) / denom;
          unmixB = (srcRgb[idx + 2] - bg[2] * invBg) / denom;
          if (bgIsBrighter) {
            unmixR = Math.min(unmixR, Math.max(srcRgb[idx], fgR + 8));
            unmixG = Math.min(unmixG, Math.max(srcRgb[idx + 1], fgG + 8));
            unmixB = Math.min(unmixB, Math.max(srcRgb[idx + 2], fgB + 8));
          } else if (bgIsDarker) {
            unmixR = Math.max(unmixR, Math.min(srcRgb[idx], fgR - 8));
            unmixG = Math.max(unmixG, Math.min(srcRgb[idx + 1], fgG - 8));
            unmixB = Math.max(unmixB, Math.min(srcRgb[idx + 2], fgB - 8));
          }
        }

        const fgBlend = Math.min(0.88, Math.max(0.45, 1 - aNorm * 0.55));
        data[idx] = clamp255(unmixR * (1 - fgBlend) + fgR * fgBlend);
        data[idx + 1] = clamp255(unmixG * (1 - fgBlend) + fgG * fgBlend);
        data[idx + 2] = clamp255(unmixB * (1 - fgBlend) + fgB * fgBlend);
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
        bgRemove.edgeShrink || 0,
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
