export type WatermarkStyle = 'soft-white' | 'dark';

export interface WatermarkConfig {
  enabled: boolean;
  /** 0.05 to 0.65 */
  opacity: number;
  /** 0.18 to 0.65 (fraction of photo width) */
  scale: number;
  /** 10 to 90 (percent from left edge of photo) */
  x: number;
  /** 10 to 90 (percent from top edge of photo) */
  y: number;
  /** -25 to 25 degrees */
  angle: number;
  style: WatermarkStyle;
}

export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  enabled: true,
  opacity: 0.24,
  scale: 0.42,
  x: 50,
  y: 50,
  angle: -12,
  style: 'soft-white',
};

const WM_STORAGE_KEY = 'sheveils_wm_config_v1';
export const CATALOG_LOGO_DARK_URL = '/assets/catalog/sheveils-logo-dark.png';
export const CATALOG_WATERMARK_SOFT_URL = '/assets/catalog/sheveils-watermark-soft.png';
export const CATALOG_BRAND_SLOGAN = 'SheVeils - Your Modesty, Our Elegance';

const FONT_FAMILY =
  "'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const MONO_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function formatEnglishPrice(raw?: string): string {
  const normalized = String(raw ?? '')
    .replace(/[০-৯]/g, (d) => BN_DIGIT_MAP[d] ?? d)
    .replace(/৳/g, '')
    .trim();
  return normalized ? `৳${normalized}` : '৳0';
}

function cleanSpecValue(val?: string): string {
  const v = String(val ?? '').trim();
  if (!v || v === '-' || v === '—' || v.toLowerCase() === 'n/a') return '';
  return v;
}

export function loadWatermarkConfig(): WatermarkConfig {
  try {
    const raw = localStorage.getItem(WM_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WATERMARK_CONFIG };
    const parsed = JSON.parse(raw) as Partial<WatermarkConfig>;
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_WATERMARK_CONFIG.enabled,
      opacity: clamp(Number(parsed.opacity ?? DEFAULT_WATERMARK_CONFIG.opacity), 0.05, 0.65),
      scale: clamp(Number(parsed.scale ?? DEFAULT_WATERMARK_CONFIG.scale), 0.18, 0.65),
      x: clamp(Number(parsed.x ?? DEFAULT_WATERMARK_CONFIG.x), 10, 90),
      y: clamp(Number(parsed.y ?? DEFAULT_WATERMARK_CONFIG.y), 10, 90),
      angle: clamp(Number(parsed.angle ?? DEFAULT_WATERMARK_CONFIG.angle), -25, 25),
      style: parsed.style === 'dark' ? 'dark' : 'soft-white',
    };
  } catch {
    return { ...DEFAULT_WATERMARK_CONFIG };
  }
}

export function saveWatermarkConfig(cfg: WatermarkConfig): void {
  try {
    localStorage.setItem(WM_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export interface PhotoFramingConfig {
  /** 0.6 to 2.0 (1.0 = default fit) */
  scale: number;
  /** -40 to +40 (% shift left/right) */
  offsetX: number;
  /** -40 to +40 (% shift up/down) */
  offsetY: number;
}

export const DEFAULT_PHOTO_FRAMING: PhotoFramingConfig = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
};

const FRAMING_STORAGE_KEY = 'sheveils_catalog_framing_v1';

export function loadCatalogFramingMap(): Record<string, PhotoFramingConfig> {
  try {
    const raw = localStorage.getItem(FRAMING_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<PhotoFramingConfig>>;
    const out: Record<string, PhotoFramingConfig> = {};
    for (const [k, v] of Object.entries(parsed || {})) {
      if (!v) continue;
      out[k] = {
        scale: clamp(Number(v.scale ?? 1), 0.6, 2.0),
        offsetX: clamp(Number(v.offsetX ?? 0), -40, 40),
        offsetY: clamp(Number(v.offsetY ?? 0), -40, 40),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCatalogFramingMap(map: Record<string, PhotoFramingConfig>): void {
  try {
    localStorage.setItem(FRAMING_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export interface ExportableCatalogItem {
  id: string;
  displaySku: string;
  categoryLabel: string;
  name: string;
  price: string;
  sizes: string;
  colors: string;
  fabric: string;
  features: string;
  variantText: string;
  resolvedImage?: string;
  framing?: PhotoFramingConfig;
}

export interface CatalogExportOptions {
  lang: 'bn' | 'en';
  companyName: string;
  companyPhone: string;
  companyAddress: string;
  watermark: WatermarkConfig;
  subtitle?: string;
}

async function fetchAsDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return url;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('Failed to fetch image');
  const blob = await resp.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

async function safeLoadImage(url?: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  try {
    const dataUrl = await fetchAsDataUrl(url).catch(() => url);
    return await loadHtmlImage(dataUrl);
  } catch {
    return null;
  }
}

/**
 * Samples the 4 outer edge corners of a product photo so any padding around an
 * uncropped `contain` photo blends invisibly with the photo's real studio backdrop
 * (warm cream, pure white, soft gray, etc.).
 */
function sampleSeamlessBg(img: HTMLImageElement): { css: string; isLight: boolean } {
  try {
    const nw = img.naturalWidth || img.width || 0;
    const nh = img.naturalHeight || img.height || 0;
    if (nw < 12 || nh < 12) return { css: '#FFFFFF', isLight: true };
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const cx = c.getContext('2d', { willReadFrequently: true });
    if (!cx) return { css: '#FFFFFF', isLight: true };

    // Sample safe outer edge pixels while avoiding corner logo badges (like top-right marks)
    const points = [
      [Math.floor(nw * 0.04), 2],
      [Math.floor(nw * 0.25), 2],
      [Math.floor(nw * 0.5), 2],
      [Math.floor(nw * 0.72), 2],
      [Math.floor(nw * 0.04), nh - 3],
      [Math.floor(nw * 0.35), nh - 3],
      [Math.floor(nw * 0.65), nh - 3],
      [Math.floor(nw * 0.92), nh - 3],
      [2, Math.floor(nh * 0.25)],
      [2, Math.floor(nh * 0.5)],
      [2, Math.floor(nh * 0.75)],
      [nw - 3, Math.floor(nh * 0.35)],
      [nw - 3, Math.floor(nh * 0.55)],
      [nw - 3, Math.floor(nh * 0.78)],
    ];

    const samples: Array<{ r: number; g: number; b: number; lum: number }> = [];
    for (const [px, py] of points) {
      cx.clearRect(0, 0, 1, 1);
      cx.drawImage(img, px, py, 1, 1, 0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      if (d[3] > 200) {
        const lum = (0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2]) / 255;
        samples.push({ r: d[0], g: d[1], b: d[2], lum });
      }
    }
    if (samples.length === 0) return { css: '#FFFFFF', isLight: true };

    // Keep bright studio backdrop samples if most edge pixels are light (ignores dark badges/shadows)
    const lightSamples = samples.filter((s) => s.lum >= 0.76);
    const pool = lightSamples.length >= Math.max(3, Math.floor(samples.length * 0.4))
      ? lightSamples
      : samples;

    // Median per channel completely rejects outlier pixels
    const median = (arr: number[]) => {
      const sorted = [...arr].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 0
        ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
        : sorted[mid];
    };

    const r = median(pool.map((s) => s.r));
    const g = median(pool.map((s) => s.g));
    const b = median(pool.map((s) => s.b));
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

    // Snap near-white studio borders cleanly to pure #FFFFFF
    if (r >= 246 && g >= 246 && b >= 246) {
      return { css: '#FFFFFF', isLight: true };
    }
    return { css: `rgb(${r}, ${g}, ${b})`, isLight: lum > 0.72 };
  } catch {
    return { css: '#FFFFFF', isLight: true };
  }
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string,
  maxLines?: number,
): string[] {
  ctx.font = font;
  const clean = String(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (maxLines && lines.length >= maxLines) {
          const last = lines[lines.length - 1];
          lines[lines.length - 1] = truncateText(ctx, `${last} ${word}`, maxWidth, font);
          return lines;
        }
      }
      current = word;
    }
  }
  if (current) lines.push(current);
  return maxLines ? lines.slice(0, maxLines) : lines;
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string,
): string {
  ctx.font = font;
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1).trimEnd();
  }
  return `${out}…`;
}

function drawRoundedRectPath(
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

function drawWatermarkClipped(
  ctx: CanvasRenderingContext2D,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  wmImg: HTMLImageElement | null,
  wm: WatermarkConfig,
) {
  if (!wm.enabled || !wmImg) return;
  const wmRatio = (wmImg.naturalHeight || 1) / (wmImg.naturalWidth || 1);
  const drawW = boxW * wm.scale;
  const drawH = drawW * wmRatio;
  const cx = boxX + (boxW * wm.x) / 100;
  const cy = boxY + (boxH * wm.y) / 100;

  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate((wm.angle * Math.PI) / 180);
  ctx.globalAlpha = wm.opacity;
  ctx.drawImage(wmImg, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

/**
 * Draws the FULL product photo cleanly with ZERO destructive cropping.
 * - Matches background seamlessly to the photo's real studio corner tone (cream/white).
 * - For darker/scenic photos where ratios differ, adds a soft blurred matching backdrop.
 * - Every single label, size (`Size: 5..12`), and variant (`Pookie`, `Moon`, `Talwar`, `Only Corner`)
 *   is guaranteed 100% visible!
 */
function drawUncroppedProductPhoto(
  ctx: CanvasRenderingContext2D,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  img: HTMLImageElement | null,
  fallbackLogo: HTMLImageElement | null,
  framing?: PhotoFramingConfig,
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();

  if (!img) {
    ctx.fillStyle = '#F6F2EA';
    ctx.fillRect(boxX, boxY, boxW, boxH);
    if (fallbackLogo) {
      const ratio = (fallbackLogo.naturalHeight || 1) / (fallbackLogo.naturalWidth || 1);
      const lw = boxW * 0.48;
      const lh = lw * ratio;
      ctx.globalAlpha = 0.72;
      ctx.drawImage(fallbackLogo, boxX + (boxW - lw) / 2, boxY + (boxH - lh) / 2, lw, lh);
    }
    ctx.restore();
    return;
  }

  const nw = img.naturalWidth || img.width || 1;
  const nh = img.naturalHeight || img.height || 1;
  const natRatio = nw / nh;
  const boxRatio = boxW / boxH;
  const ratioDiff = Math.abs(natRatio - boxRatio) / boxRatio;
  const bg = sampleSeamlessBg(img);

  const userScale = clamp(framing?.scale ?? 1, 0.6, 2.0);
  const shiftX = (clamp(framing?.offsetX ?? 0, -40, 40) / 100) * boxW;
  const shiftY = (clamp(framing?.offsetY ?? 0, -40, 40) / 100) * boxH;
  const hasCustomFraming =
    Math.abs(userScale - 1) > 0.005 || Math.abs(shiftX) > 0.5 || Math.abs(shiftY) > 0.5;

  // Fill with seamless studio backdrop sampled from the image itself
  ctx.fillStyle = bg.css;
  ctx.fillRect(boxX, boxY, boxW, boxH);

  // Only cover when aspect ratio is almost identical (<= 4%) AND user hasn't customized framing
  if (!hasCustomFraming && ratioDiff <= 0.04) {
    let sx = 0;
    let sy = 0;
    let sw = nw;
    let sh = nh;
    if (natRatio > boxRatio) {
      sw = nh * boxRatio;
      sx = (nw - sw) / 2;
    } else {
      sh = nw / boxRatio;
      sy = (nh - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, boxX, boxY, boxW, boxH);
  } else {
    // Non-light scenic/lifestyle photo gets subtle frosted self-backdrop instead of solid color band
    if (!bg.isLight) {
      ctx.save();
      ctx.globalAlpha = 0.45;
      const sc = Math.max(boxW / nw, boxH / nh) * 1.12;
      const cw = nw * sc;
      const ch = nh * sc;
      ctx.filter = 'blur(22px)';
      ctx.drawImage(img, boxX + (boxW - cw) / 2, boxY + (boxH - ch) / 2, cw, ch);
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(boxX, boxY, boxW, boxH);
    }

    // Fit cleanly with exact user scale & X/Y offset applied
    const scaleContain = Math.min(boxW / nw, boxH / nh) * userScale;
    const dw = nw * scaleContain;
    const dh = nh * scaleContain;
    ctx.drawImage(
      img,
      boxX + (boxW - dw) / 2 + shiftX,
      boxY + (boxH - dh) / 2 + shiftY,
      dw,
      dh,
    );
  }

  ctx.restore();
}

function drawEditorialCard(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  w: number;
  h: number;
  item: ExportableCatalogItem;
  photoImg: HTMLImageElement | null;
  logoImg: HTMLImageElement | null;
  wmImg: HTMLImageElement | null;
  opts: CatalogExportOptions;
  /** Compact mode for 3-col cards vs Hero mode for wider cards */
  variant: 'compact' | 'hero' | 'horizontal';
}) {
  const { ctx, x, y, w, h, item, photoImg, logoImg, wmImg, opts, variant } = params;
  const radius = variant === 'compact' ? 24 : 26;

  // Soft layered luxury card shadow
  ctx.save();
  ctx.shadowColor = 'rgba(20, 32, 26, 0.08)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.clip();

  if (variant === 'horizontal') {
    // Featured wide card (e.g. Top item in a 3-item collection): huge photo left, clean name + price right
    const photoW = Math.round(w * 0.68);
    drawUncroppedProductPhoto(ctx, x, y, photoW, h, photoImg, logoImg, item.framing);
    drawWatermarkClipped(ctx, x, y, photoW, h, wmImg, opts.watermark);

    const panelX = x + photoW;
    const panelW = w - photoW;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(panelX, y, panelW, h);
    ctx.fillStyle = '#E8E0D1';
    ctx.fillRect(panelX, y, 2, h);

    const pad = 40;
    const innerW = panelW - pad * 2;
    const nameFont = `800 38px ${FONT_FAMILY}`;
    const nameLines = wrapText(ctx, item.name, innerW, nameFont, 3);
    const nameLineH = 48;
    const pillH = 66;
    const blockH = nameLines.length * nameLineH + 26 + pillH;
    let cy = y + Math.round((h - blockH) / 2);

    ctx.font = nameFont;
    ctx.fillStyle = '#151412';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (const line of nameLines) {
      ctx.fillText(line, panelX + pad, cy);
      cy += nameLineH;
    }
    cy += 26;

    const priceText = formatEnglishPrice(item.price);
    const priceFont = `800 40px ${FONT_FAMILY}`;
    ctx.font = priceFont;
    const pw = ctx.measureText(priceText).width;
    drawRoundedRectPath(ctx, panelX + pad, cy, pw + 44, pillH, 16);
    ctx.fillStyle = '#144530';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.fillText(priceText, panelX + pad + 22, cy + pillH / 2 + 1);
    ctx.textBaseline = 'top';
  } else {
    // Photo-First Minimal Luxury Card: Maximum photo space + clean slim Name & Price footer only
    const isHero = variant === 'hero';
    const infoH = isHero ? 104 : 96;
    const photoH = h - infoH;

    drawUncroppedProductPhoto(ctx, x, y, w, photoH, photoImg, logoImg, item.framing);
    drawWatermarkClipped(ctx, x, y, w, photoH, wmImg, opts.watermark);

    // Slim crisp footer showing ONLY product name (left) and price pill (right)
    const iy = y + photoH;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, iy, w, infoH);
    ctx.fillStyle = '#E8E0D1';
    ctx.fillRect(x, iy, w, 1.5);

    const padX = isHero ? 26 : 18;
    const innerW = w - padX * 2;

    const priceText = formatEnglishPrice(item.price);
    const priceFont = `800 ${isHero ? 30 : 24}px ${FONT_FAMILY}`;
    ctx.font = priceFont;
    const priceW = ctx.measureText(priceText).width;
    const pillPadX = isHero ? 20 : 14;
    const pillH = isHero ? 50 : 42;
    const pillW = priceW + pillPadX * 2;
    const pillX = x + w - padX - pillW;
    const pillY = iy + Math.round((infoH - pillH) / 2);

    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 12);
    ctx.fillStyle = '#144530';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(priceText, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
    ctx.textAlign = 'left';

    const titleFont = `800 ${isHero ? 27 : 21}px ${FONT_FAMILY}`;
    const titleMaxW = innerW - pillW - 14;
    const titleLines = wrapText(ctx, item.name, titleMaxW, titleFont, 2);
    ctx.font = titleFont;
    ctx.fillStyle = '#151412';
    ctx.textBaseline = 'top';
    const titleLineH = isHero ? 33 : 26;
    const totalTextH = titleLines.length * titleLineH;
    const titleStartY = iy + Math.round((infoH - totalTextH) / 2);
    titleLines.forEach((tl, idx) => {
      ctx.fillText(tl, x + padX, titleStartY + idx * titleLineH);
    });
  }

  ctx.restore();

  // Crisp champagne-sand border around entire card
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.strokeStyle = '#DFD5C3';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawEmeraldWaveFooter(params: {
  ctx: CanvasRenderingContext2D;
  canvasW: number;
  canvasH: number;
  opts: CatalogExportOptions;
}) {
  const { ctx, canvasW, canvasH, opts } = params;

  // Soft outer bright-green ribbon wave (matching reference 1:1 poster footer)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, canvasH - 188);
  ctx.bezierCurveTo(
    canvasW * 0.12,
    canvasH - 266,
    canvasW * 0.3,
    canvasH - 172,
    canvasW * 0.52,
    canvasH - 196,
  );
  ctx.bezierCurveTo(
    canvasW * 0.72,
    canvasH - 218,
    canvasW * 0.87,
    canvasH - 282,
    canvasW,
    canvasH - 210,
  );
  ctx.lineTo(canvasW, canvasH);
  ctx.lineTo(0, canvasH);
  ctx.closePath();
  ctx.fillStyle = '#0D7D3C';
  ctx.fill();

  // Subtle luminous emerald ribbon accent highlight
  ctx.beginPath();
  ctx.moveTo(0, canvasH - 170);
  ctx.bezierCurveTo(
    canvasW * 0.14,
    canvasH - 242,
    canvasW * 0.33,
    canvasH - 156,
    canvasW * 0.55,
    canvasH - 180,
  );
  ctx.bezierCurveTo(
    canvasW * 0.75,
    canvasH - 202,
    canvasW * 0.89,
    canvasH - 260,
    canvasW,
    canvasH - 190,
  );
  ctx.lineTo(canvasW, canvasH);
  ctx.lineTo(0, canvasH);
  ctx.closePath();
  const hiGrad = ctx.createLinearGradient(0, canvasH - 240, canvasW, canvasH - 160);
  hiGrad.addColorStop(0, '#5AD159');
  hiGrad.addColorStop(0.5, '#27A64B');
  hiGrad.addColorStop(1, '#7CE065');
  ctx.fillStyle = hiGrad;
  ctx.globalAlpha = 0.55;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Deep signature emerald wave base
  ctx.beginPath();
  ctx.moveTo(0, canvasH - 152);
  ctx.bezierCurveTo(
    canvasW * 0.16,
    canvasH - 218,
    canvasW * 0.36,
    canvasH - 142,
    canvasW * 0.58,
    canvasH - 164,
  );
  ctx.bezierCurveTo(
    canvasW * 0.77,
    canvasH - 184,
    canvasW * 0.9,
    canvasH - 238,
    canvasW,
    canvasH - 170,
  );
  ctx.lineTo(canvasW, canvasH);
  ctx.lineTo(0, canvasH);
  ctx.closePath();
  const baseGrad = ctx.createLinearGradient(0, canvasH - 200, 0, canvasH);
  baseGrad.addColorStop(0, '#0C5A37');
  baseGrad.addColorStop(1, '#084127');
  ctx.fillStyle = baseGrad;
  ctx.fill();
  ctx.restore();

  const textY = canvasH - 72;
  const rightText = [opts.companyPhone, opts.companyAddress].filter(Boolean).join('  ·  ');

  ctx.textBaseline = 'middle';
  if (rightText) {
    ctx.font = `600 31px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.fillText(CATALOG_BRAND_SLOGAN, 58, textY);

    ctx.font = `600 31px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'right';
    ctx.fillText(rightText, canvasW - 58, textY);
  } else {
    ctx.font = `600 33px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(CATALOG_BRAND_SLOGAN, canvasW / 2, textY);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

function drawThreeUpShowcaseCard(params: {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  w: number;
  h: number;
  item: ExportableCatalogItem;
  photoImg: HTMLImageElement | null;
  logoImg: HTMLImageElement | null;
  wmImg: HTMLImageElement | null;
  opts: CatalogExportOptions;
}) {
  const { ctx, x, y, w, h, item, photoImg, logoImg, wmImg, opts } = params;
  const radius = 38;
  const bgInfo = photoImg ? sampleSeamlessBg(photoImg) : { css: '#FFFFFF', isLight: true };
  const cardBg = bgInfo.isLight ? bgInfo.css : '#FFFFFF';

  // Soft floating editorial shadow
  ctx.save();
  ctx.shadowColor = 'rgba(28, 36, 22, 0.08)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.clip();

  // Fill entire card cleanly with the photo's real light studio backdrop (zero gray seam!)
  ctx.fillStyle = cardBg;
  ctx.fillRect(x, y, w, h);

  // Generous balanced showcase zone matching the 1:1 reference poster
  const footerZoneH = 276;
  const photoTopPad = 24;
  const photoSidePad = 8;
  const photoBoxH = h - footerZoneH - photoTopPad;

  drawUncroppedProductPhoto(
    ctx,
    x + photoSidePad,
    y + photoTopPad,
    w - photoSidePad * 2,
    photoBoxH,
    photoImg,
    logoImg,
    item.framing,
  );
  drawWatermarkClipped(
    ctx,
    x + photoSidePad,
    y + photoTopPad,
    w - photoSidePad * 2,
    photoBoxH,
    wmImg,
    opts.watermark,
  );

  // Lock title top Y identically across all 3 cards (matches reference alignment)
  const padX = 26;
  const titleFont = `800 39px ${FONT_FAMILY}`;
  const titleLines = wrapText(ctx, item.name, w - padX * 2, titleFont, 2);
  const titleLineH = 48;
  const zoneTop = y + h - footerZoneH;
  const titleTopY = zoneTop + 18;

  ctx.font = titleFont;
  ctx.fillStyle = '#141311';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, x + w / 2, titleTopY + idx * titleLineH);
  });

  // Lock emerald capsule price pill baseline identically across all 3 cards (English digits)
  const pillH = 98;
  const pillBottomPad = 34;
  const pillY = y + h - pillBottomPad - pillH;
  const priceText = formatEnglishPrice(item.price);
  const priceFont = `800 60px ${FONT_FAMILY}`;
  ctx.font = priceFont;
  const pw = ctx.measureText(priceText).width;
  const pillW = Math.max(304, Math.min(w - 72, Math.round(pw + 104)));
  const pillX = x + Math.round((w - pillW) / 2);

  ctx.save();
  ctx.shadowColor = 'rgba(11, 82, 45, 0.22)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = '#0B522D';
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(priceText, x + w / 2, pillY + pillH / 2 + 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.restore();

  // Crisp delicate champagne border around card
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.strokeStyle = '#E1D6C2';
  ctx.lineWidth = 3;
  ctx.stroke();
}

function drawPosterChrome(params: {
  ctx: CanvasRenderingContext2D;
  canvasW: number;
  canvasH: number;
  logoImg: HTMLImageElement | null;
  opts: CatalogExportOptions;
  mastheadTop: number;
  logoH: number;
  footerH: number;
}) {
  const { ctx, canvasW, canvasH, logoImg, opts, mastheadTop, logoH, footerH } = params;

  // Warm luxury linen-ivory canvas
  ctx.fillStyle = '#FBF7EE';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Subtle top emerald signature bar
  ctx.fillStyle = '#0E4E33';
  ctx.fillRect(0, 0, canvasW, 14);

  // Delicate outer editorial border
  ctx.strokeStyle = '#E1D7C6';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 30, canvasW - 48, canvasH - 54);

  // Centered official SheVeils logo masthead (retains embedded "Experience Elegance" beneath logo)
  if (logoImg) {
    const lr = (logoImg.naturalWidth || 1) / (logoImg.naturalHeight || 1);
    const lw = logoH * lr;
    ctx.drawImage(logoImg, (canvasW - lw) / 2, mastheadTop, lw, logoH);
  } else {
    ctx.font = `800 68px ${FONT_FAMILY}`;
    ctx.fillStyle = '#0E4E33';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.companyName || 'SheVeils', canvasW / 2, mastheadTop + logoH / 2);
  }

  const cleanSub = (opts.subtitle || '').trim();
  if (cleanSub) {
    const subY = mastheadTop + logoH + 20;
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillStyle = '#33312E';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const subUpper = cleanSub.toUpperCase();
    const tw = ctx.measureText(subUpper).width;
    ctx.fillText(subUpper, canvasW / 2, subY);
    ctx.fillStyle = '#B88435';
    ctx.fillRect(canvasW / 2 - tw / 2 - 120, subY - 1.5, 96, 3);
    ctx.fillRect(canvasW / 2 + tw / 2 + 24, subY - 1.5, 96, 3);
  }

  // Refined bottom brand contact footer strip
  const footBarY = canvasH - footerH;
  ctx.fillStyle = '#0E4E33';
  ctx.fillRect(0, footBarY, canvasW, footerH);

  const rightText = [opts.companyPhone, opts.companyAddress].filter(Boolean).join('  ·  ');

  ctx.textBaseline = 'middle';
  if (rightText) {
    ctx.font = `600 20px ${FONT_FAMILY}`;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.textAlign = 'left';
    ctx.fillText(CATALOG_BRAND_SLOGAN, 56, footBarY + footerH / 2);

    ctx.font = `600 20px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'right';
    ctx.fillText(rightText, canvasW - 56, footBarY + footerH / 2);
  } else {
    ctx.font = `600 22px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(CATALOG_BRAND_SLOGAN, canvasW / 2, footBarY + footerH / 2);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

/**
 * Unified Pure Canvas 2D renderer for SINGLE product card export.
 * Crisp `1600 × 1600` (exact 1:1 Square) showcasing the FULL uncropped product photo.
 */
export async function exportSingleProductCardPng(
  item: ExportableCatalogItem,
  opts: CatalogExportOptions,
): Promise<string> {
  if (document.fonts?.ready) await document.fonts.ready;

  const wmUrl = opts.watermark.enabled
    ? opts.watermark.style === 'dark'
      ? CATALOG_LOGO_DARK_URL
      : CATALOG_WATERMARK_SOFT_URL
    : undefined;

  const [photoImg, logoImg, wmImg] = await Promise.all([
    safeLoadImage(item.resolvedImage),
    safeLoadImage(CATALOG_LOGO_DARK_URL),
    wmUrl ? safeLoadImage(wmUrl) : Promise.resolve(null),
  ]);

  const width = 1600;
  const pad = 48;
  const headerH = 112;
  const footerBarH = 66;

  // Build compact Size · Color · Fabric strip (1 line, max 2 lines)
  const specParts: string[] = [];
  const sizeVal = cleanSpecValue(item.sizes);
  const colorVal = cleanSpecValue(item.colors);
  const fabricVal = cleanSpecValue(item.fabric);
  if (sizeVal) specParts.push(`${opts.lang === 'bn' ? 'সাইজ' : 'Size'}: ${sizeVal}`);
  if (colorVal) specParts.push(`${opts.lang === 'bn' ? 'কালার' : 'Color'}: ${colorVal}`);
  if (fabricVal) specParts.push(`${opts.lang === 'bn' ? 'ফেব্রিক' : 'Fabric'}: ${fabricVal}`);
  const specJoined = specParts.join('   ·   ');
  const specFont = `600 26px ${FONT_FAMILY}`;
  const specLineH = 36;

  // Measure spec wrapping before sizing canvas height
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  const specLines =
    specJoined && mctx ? wrapText(mctx, specJoined, width - pad * 2, specFont, 2) : [];
  const specH = specLines.length === 0 ? 0 : specLines.length === 1 ? 68 : 106;

  // Dynamically match the photo's natural aspect ratio so the photo fills 100%
  // edge-to-edge from left to right with ZERO empty side gaps and ZERO cropping!
  const natW = photoImg?.naturalWidth || 1336;
  const natH = photoImg?.naturalHeight || 1040;
  const clampedRatio = clamp(natH / natW, 0.58, 1.38);
  const photoH = Math.round(width * clampedRatio);
  const totalH = headerH + photoH + specH + footerBarH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Clean white editorial background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalH);

  // Top emerald hairline
  ctx.fillStyle = '#144530';
  ctx.fillRect(0, 0, width, 10);

  // Clean minimal header: ONLY Product Name (left) + Bold English Price Pill (right)
  const priceText = formatEnglishPrice(item.price);
  const priceFont = `800 44px ${FONT_FAMILY}`;
  ctx.font = priceFont;
  const pw = ctx.measureText(priceText).width;
  const pillW = pw + 48;
  const pillH = 66;
  const pillX = width - pad - pillW;
  const pillY = 10 + Math.round((headerH - 12 - pillH) / 2);
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 16);
  ctx.fillStyle = '#144530';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(priceText, pillX + pillW / 2, pillY + pillH / 2 + 1);
  ctx.textAlign = 'left';

  const titleFont = `800 42px ${FONT_FAMILY}`;
  ctx.font = titleFont;
  ctx.fillStyle = '#151412';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    truncateText(ctx, item.name, width - pad * 2 - pillW - 28, titleFont),
    pad,
    10 + Math.round((headerH - 12) / 2),
  );
  ctx.textBaseline = 'top';

  ctx.fillStyle = '#E6DEC9';
  ctx.fillRect(0, headerH - 2, width, 2);

  // Full-bleed edge-to-edge product photo (zero left/right or top/bottom gap!)
  drawUncroppedProductPhoto(ctx, 0, headerH, width, photoH, photoImg, logoImg, item.framing);
  drawWatermarkClipped(ctx, 0, headerH, width, photoH, wmImg, opts.watermark);

  // Compact 1–2 line Size · Color · Fabric info bar directly below photo
  if (specLines.length > 0) {
    const specY = headerH + photoH;
    ctx.fillStyle = '#FCFAF5';
    ctx.fillRect(0, specY, width, specH);
    ctx.fillStyle = '#E6DEC9';
    ctx.fillRect(0, specY, width, 2);

    ctx.font = specFont;
    ctx.fillStyle = '#2B2823';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const totalSpecTextH = specLines.length * specLineH;
    const firstLineCenterY = specY + (specH - totalSpecTextH) / 2 + specLineH / 2 + 1;
    specLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, firstLineCenterY + idx * specLineH);
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }

  // Sleek brand footer strip
  const barY = totalH - footerBarH;
  ctx.fillStyle = '#FAF8F4';
  ctx.fillRect(0, barY, width, footerBarH);
  ctx.fillStyle = '#E6DEC9';
  ctx.fillRect(0, barY, width, 2);

  if (logoImg) {
    const lr = (logoImg.naturalWidth || 1) / (logoImg.naturalHeight || 1);
    const lh = 40;
    const lw = Math.round(lh * lr);
    ctx.drawImage(logoImg, pad, barY + (footerBarH - lh) / 2, lw, lh);
  } else {
    ctx.font = `700 24px ${FONT_FAMILY}`;
    ctx.fillStyle = '#144530';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.companyName || 'SheVeils', pad, barY + footerBarH / 2);
  }

  const rightMeta = [opts.companyPhone, opts.companyAddress].filter(Boolean).join('  ·  ');
  ctx.font = `600 20px ${FONT_FAMILY}`;
  ctx.fillStyle = '#6B6458';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(rightMeta || CATALOG_BRAND_SLOGAN, width - pad, barY + footerBarH / 2);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png', 1.0);
}

/**
 * Unified Pure Canvas 2D renderer for MULTI-PRODUCT / CATEGORY lookbook posters.
 * Outputs a balanced, symmetrical **2000 × 2000 EXACT 1:1 SQUARE** HD magazine grid
 * with ZERO wasted empty corners, ZERO cropped product photos, and huge visual presence!
 */
export async function exportCatalogSheetPng(
  items: ExportableCatalogItem[],
  opts: CatalogExportOptions,
): Promise<string> {
  if (items.length === 0) throw new Error('No products to export');
  if (items.length === 1) {
    return exportSingleProductCardPng(items[0], opts);
  }

  if (document.fonts?.ready) await document.fonts.ready;

  const wmUrl = opts.watermark.enabled
    ? opts.watermark.style === 'dark'
      ? CATALOG_LOGO_DARK_URL
      : CATALOG_WATERMARK_SOFT_URL
    : undefined;

  const [logoImg, wmImg, photoImgs] = await Promise.all([
    safeLoadImage(CATALOG_LOGO_DARK_URL),
    wmUrl ? safeLoadImage(wmUrl) : Promise.resolve(null),
    Promise.all(items.map((it) => safeLoadImage(it.resolvedImage))),
  ]);

  const size = 2000;
  const padX = 40;
  const gap = 20;
  const footerH = 60;
  const hasSubtitle = Boolean((opts.subtitle || '').trim());
  const mastheadTop = 30;
  const logoH = hasSubtitle ? 104 : 114;
  const mastheadEndY = mastheadTop + logoH + (hasSubtitle ? 38 : 14);
  const contentTop = mastheadEndY + 10;
  const contentH = size - footerH - contentTop - 22;
  const innerW = size - padX * 2;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const n = items.length;

  // SIGNATURE 3-PRODUCT VERTICAL SHOWCASE — EXACT 1:1 SQUARE (2000×2000) matching reference poster
  if (n === 3) {
    const w3Canvas = 2000;
    const h3Canvas = 2000;
    canvas.width = w3Canvas;
    canvas.height = h3Canvas;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Subtle silk-cream vertical gradient background matching reference aesthetic
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h3Canvas);
    bgGrad.addColorStop(0, '#FFFCF6');
    bgGrad.addColorStop(0.55, '#FAF3E5');
    bgGrad.addColorStop(1, '#F3EBD8');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w3Canvas, h3Canvas);

    // Top signature emerald bar
    ctx.fillStyle = '#0B522D';
    ctx.fillRect(0, 0, w3Canvas, 22);

    // Large centered official SheVeils logo (retains embedded "Experience Elegance" beneath wordmark)
    const bigLogoH = 268;
    const bigLogoTop = 50;
    if (logoImg) {
      const lr = (logoImg.naturalWidth || 1) / (logoImg.naturalHeight || 1);
      const lw = bigLogoH * lr;
      ctx.drawImage(logoImg, (w3Canvas - lw) / 2, bigLogoTop, lw, bigLogoH);
    } else {
      ctx.font = `800 108px ${FONT_FAMILY}`;
      ctx.fillStyle = '#0B522D';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(opts.companyName || 'SheVeils', w3Canvas / 2, bigLogoTop + bigLogoH / 2);
    }

    // Bold gold-flanked uppercase collection title line
    const colTitle = (opts.subtitle || 'COLLECTION').trim().toUpperCase();
    const subLineY = 392;
    ctx.font = `800 39px ${FONT_FAMILY}`;
    ctx.fillStyle = '#252320';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const subTw = ctx.measureText(colTitle).width;
    ctx.fillText(colTitle, w3Canvas / 2, subLineY);

    ctx.fillStyle = '#B88435';
    const lineGap = 32;
    const leftLineEnd = w3Canvas / 2 - subTw / 2 - lineGap;
    const rightLineStart = w3Canvas / 2 + subTw / 2 + lineGap;
    const outerMargin = 54;
    if (leftLineEnd > outerMargin + 24) {
      ctx.fillRect(outerMargin, subLineY - 2, leftLineEnd - outerMargin, 4.5);
      ctx.fillRect(rightLineStart, subLineY - 2, w3Canvas - outerMargin - rightLineStart, 4.5);
    }

    // 3 tall side-by-side rounded showcase cards filling the exact 1:1 composition
    const cardsPadX = 28;
    const cardGap = 24;
    const cardsTop = 468;
    const cardsH = 1200;
    const cardW = Math.floor((w3Canvas - cardsPadX * 2 - cardGap * 2) / 3);

    for (let i = 0; i < 3; i++) {
      drawThreeUpShowcaseCard({
        ctx,
        x: cardsPadX + i * (cardW + cardGap),
        y: cardsTop,
        w: cardW,
        h: cardsH,
        item: items[i],
        photoImg: photoImgs[i],
        logoImg,
        wmImg,
        opts,
      });
    }

    drawEmeraldWaveFooter({ ctx, canvasW: w3Canvas, canvasH: h3Canvas, opts });
    return canvas.toDataURL('image/png', 1.0);
  }

  drawPosterChrome({
    ctx,
    canvasW: size,
    canvasH: size,
    logoImg,
    opts,
    mastheadTop,
    logoH,
    footerH,
  });

  const renderCardAt = (
    idx: number,
    x: number,
    y: number,
    w: number,
    h: number,
    variant: 'compact' | 'hero' | 'horizontal',
  ) => {
    drawEditorialCard({
      ctx,
      x,
      y,
      w,
      h,
      item: items[idx],
      photoImg: photoImgs[idx],
      logoImg,
      wmImg,
      opts,
      variant,
    });
  };

  if (n === 2) {
    // 2 HUGE equal showcase cards side-by-side filling the entire square poster
    const cw = Math.floor((innerW - gap) / 2);
    const ch = contentH;
    renderCardAt(0, padX, contentTop, cw, ch, 'hero');
    renderCardAt(1, padX + cw + gap, contentTop, cw, ch, 'hero');
  } else if (n === 4) {
    // Perfect 2 × 2 symmetrical square grid
    const cw = Math.floor((innerW - gap) / 2);
    const ch = Math.floor((contentH - gap) / 2);
    for (let i = 0; i < 4; i++) {
      const r = Math.floor(i / 2);
      const c = i % 2;
      renderCardAt(i, padX + c * (cw + gap), contentTop + r * (ch + gap), cw, ch, 'hero');
    }
  } else if (n === 5) {
    // SIGNATURE BENTO ALL-PRODUCTS SQUARE:
    // Row 1: 3 equal Niqab cards spanning FULL width (626px wide)
    // Row 2: 2 HUGE showcase cards (Hijab + Abaya) spanning FULL width (950px wide) — maximum photo clarity!
    const topH = Math.round((contentH - gap) * 0.43);
    const botH = contentH - gap - topH;

    const w3 = Math.floor((innerW - gap * 2) / 3);
    for (let c = 0; c < 3; c++) {
      renderCardAt(c, padX + c * (w3 + gap), contentTop, w3, topH, 'compact');
    }

    const w2 = Math.floor((innerW - gap) / 2);
    const botY = contentTop + topH + gap;
    renderCardAt(3, padX, botY, w2, botH, 'hero');
    renderCardAt(4, padX + w2 + gap, botY, w2, botH, 'hero');
  } else {
    // 6+ items: Auto-balanced full-width Bento rows (every row spans edge to edge!)
    const rowCount = Math.ceil(n / 3);
    const rowH = Math.floor((contentH - gap * (rowCount - 1)) / rowCount);
    let idx = 0;
    for (let r = 0; r < rowCount; r++) {
      const remaining = n - idx;
      const inRow = r === rowCount - 1 ? remaining : remaining === 4 ? 2 : 3;
      const cw = Math.floor((innerW - gap * (inRow - 1)) / inRow);
      const ry = contentTop + r * (rowH + gap);
      for (let c = 0; c < inRow; c++) {
        renderCardAt(
          idx,
          padX + c * (cw + gap),
          ry,
          cw,
          rowH,
          inRow <= 2 ? 'hero' : 'compact',
        );
        idx += 1;
      }
    }
  }

  return canvas.toDataURL('image/png', 1.0);
}
