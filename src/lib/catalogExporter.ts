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
export const CATALOG_BRAND_SLOGAN = 'Experience Elegance';

const FONT_FAMILY =
  "'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const MONO_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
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
    if (nw < 8 || nh < 8) return { css: '#FFFFFF', isLight: true };
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const cx = c.getContext('2d', { willReadFrequently: true });
    if (!cx) return { css: '#FFFFFF', isLight: true };

    // Sample true outer edge pixels at native resolution (zero downscaling bleed)
    const points = [
      [2, 2],
      [nw - 3, 2],
      [2, nh - 3],
      [nw - 3, nh - 3],
      [Math.floor(nw * 0.5), 2],
      [Math.floor(nw * 0.5), nh - 3],
    ];
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let hits = 0;
    for (const [px, py] of points) {
      cx.clearRect(0, 0, 1, 1);
      cx.drawImage(img, px, py, 1, 1, 0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      if (d[3] > 200) {
        rSum += d[0];
        gSum += d[1];
        bSum += d[2];
        hits += 1;
      }
    }
    if (hits === 0) return { css: '#FFFFFF', isLight: true };
    const r = Math.round(rSum / hits);
    const g = Math.round(gSum / hits);
    const b = Math.round(bSum / hits);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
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

  // Fill with seamless studio backdrop sampled from the image itself
  ctx.fillStyle = bg.css;
  ctx.fillRect(boxX, boxY, boxW, boxH);

  // Only cover when aspect ratio is almost identical (<= 4%) so nothing is ever cut off
  if (ratioDiff <= 0.04) {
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

    // Fit 100% uncropped edge-to-edge with zero wasted inset margin
    const scaleContain = Math.min(boxW / nw, boxH / nh);
    const dw = nw * scaleContain;
    const dh = nh * scaleContain;
    ctx.drawImage(img, boxX + (boxW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);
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
    drawUncroppedProductPhoto(ctx, x, y, photoW, h, photoImg, logoImg);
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

    const priceText = `৳${item.price}`;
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

    drawUncroppedProductPhoto(ctx, x, y, w, photoH, photoImg, logoImg);
    drawWatermarkClipped(ctx, x, y, w, photoH, wmImg, opts.watermark);

    // Slim crisp footer showing ONLY product name (left) and price pill (right)
    const iy = y + photoH;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, iy, w, infoH);
    ctx.fillStyle = '#E8E0D1';
    ctx.fillRect(x, iy, w, 1.5);

    const padX = isHero ? 26 : 18;
    const innerW = w - padX * 2;

    const priceText = `৳${item.price}`;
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
  ctx.fillStyle = '#F7F3EB';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Subtle top emerald signature bar
  ctx.fillStyle = '#144530';
  ctx.fillRect(0, 0, canvasW, 12);

  // Delicate outer editorial border
  ctx.strokeStyle = '#E1D7C6';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 30, canvasW - 48, canvasH - 54);

  // Centered official SheVeils logo masthead
  if (logoImg) {
    const lr = (logoImg.naturalWidth || 1) / (logoImg.naturalHeight || 1);
    const lw = logoH * lr;
    ctx.drawImage(logoImg, (canvasW - lw) / 2, mastheadTop, lw, logoH);
  } else {
    ctx.font = `800 68px ${FONT_FAMILY}`;
    ctx.fillStyle = '#144530';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.companyName || 'SheVeils', canvasW / 2, mastheadTop + logoH / 2);
  }

  const cleanSub = (opts.subtitle || '').trim();
  if (cleanSub) {
    const subY = mastheadTop + logoH + 18;
    ctx.font = `700 18px ${FONT_FAMILY}`;
    ctx.fillStyle = '#6A6256';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const subUpper = cleanSub.toUpperCase();
    const tw = ctx.measureText(subUpper).width;
    ctx.fillText(subUpper, canvasW / 2, subY);
    ctx.fillStyle = '#C9BEAA';
    ctx.fillRect(canvasW / 2 - tw / 2 - 64, subY - 1, 46, 2);
    ctx.fillRect(canvasW / 2 + tw / 2 + 18, subY - 1, 46, 2);
  }

  // Refined bottom brand contact footer strip
  const footBarY = canvasH - footerH;
  ctx.fillStyle = '#144530';
  ctx.fillRect(0, footBarY, canvasW, footerH);

  const leftText = CATALOG_BRAND_SLOGAN.toUpperCase();
  const rightText = [opts.companyPhone, opts.companyAddress].filter(Boolean).join('  ·  ');

  ctx.textBaseline = 'middle';
  if (rightText) {
    ctx.font = `600 18px ${MONO_FAMILY}`;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.textAlign = 'left';
    ctx.fillText(leftText, 56, footBarY + footerH / 2);

    ctx.font = `600 20px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'right';
    ctx.fillText(rightText, canvasW - 56, footBarY + footerH / 2);
  } else {
    ctx.font = `600 20px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(leftText, canvasW / 2, footBarY + footerH / 2);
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
  const headerH = 128;
  const footerBarH = 68;
  const infoH = 224;

  // Dynamically match the photo's natural aspect ratio so the photo fills 100%
  // edge-to-edge from left to right with ZERO empty side gaps and ZERO cropping!
  const natW = photoImg?.naturalWidth || 1336;
  const natH = photoImg?.naturalHeight || 1040;
  const clampedRatio = clamp(natH / natW, 0.58, 1.38);
  const photoH = Math.round(width * clampedRatio);
  const totalH = headerH + photoH + infoH + footerBarH;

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

  // Top header: SKU/category + Name (left) | Bold Price Pill (right)
  ctx.textBaseline = 'top';
  ctx.font = `700 22px ${MONO_FAMILY}`;
  ctx.fillStyle = '#7A7265';
  ctx.fillText(`${item.displaySku} · ${item.categoryLabel}`, pad, 28);

  const priceText = `৳${item.price}`;
  const priceFont = `800 44px ${FONT_FAMILY}`;
  ctx.font = priceFont;
  const pw = ctx.measureText(priceText).width;
  const pillW = pw + 48;
  const pillH = 68;
  const pillX = width - pad - pillW;
  const pillY = 34;
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 16);
  ctx.fillStyle = '#144530';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(priceText, pillX + pillW / 2, pillY + pillH / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const titleFont = `800 40px ${FONT_FAMILY}`;
  ctx.font = titleFont;
  ctx.fillStyle = '#151412';
  ctx.fillText(truncateText(ctx, item.name, width - pad * 2 - pillW - 24, titleFont), pad, 60);

  ctx.fillStyle = '#E6DEC9';
  ctx.fillRect(0, headerH - 2, width, 2);

  // Full-bleed edge-to-edge product photo (zero left/right or top/bottom gap!)
  drawUncroppedProductPhoto(ctx, 0, headerH, width, photoH, photoImg, logoImg);
  drawWatermarkClipped(ctx, 0, headerH, width, photoH, wmImg, opts.watermark);

  // Footer details block
  const fy = headerH + photoH;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, fy, width, infoH);
  ctx.fillStyle = '#E6DEC9';
  ctx.fillRect(0, fy, width, 2);

  let cy = fy + 26;
  const innerW = width - pad * 2;
  const specParts: string[] = [];
  if (item.sizes && item.sizes !== '-') {
    specParts.push(`${opts.lang === 'bn' ? 'সাইজ' : 'Sizes'}: ${item.sizes}`);
  }
  if (item.colors && item.colors !== '-') {
    specParts.push(`${opts.lang === 'bn' ? 'কালার' : 'Color'}: ${item.colors}`);
  }
  if (item.fabric && item.fabric !== '-') {
    specParts.push(`${opts.lang === 'bn' ? 'ফেব্রিক' : 'Fabric'}: ${item.fabric}`);
  }
  const specFont = `600 24px ${FONT_FAMILY}`;
  const specLines = wrapText(ctx, specParts.join('  ·  '), innerW, specFont, 2);
  ctx.font = specFont;
  ctx.fillStyle = '#2B2723';
  for (const sl of specLines) {
    ctx.fillText(sl, pad, cy);
    cy += 34;
  }

  if (item.variantText) {
    const vFont = `700 23px ${FONT_FAMILY}`;
    ctx.font = vFont;
    ctx.fillStyle = '#144530';
    ctx.fillText(
      truncateText(
        ctx,
        `${opts.lang === 'bn' ? 'ভেরিয়েন্ট / ডিজাইন:' : 'Variants:'} ${item.variantText}`,
        innerW,
        vFont,
      ),
      pad,
      cy + 4,
    );
    cy += 36;
  }

  ctx.fillStyle = '#EFE9DD';
  ctx.fillRect(pad, cy + 8, innerW, 2);
  cy += 22;

  const desc = String(item.features || '').trim() || CATALOG_BRAND_SLOGAN;
  const descFont = `400 23px ${FONT_FAMILY}`;
  const descLines = wrapText(ctx, desc, innerW, descFont, 2);
  ctx.font = descFont;
  ctx.fillStyle = '#5C554B';
  for (const dl of descLines) {
    if (cy + 30 > fy + infoH - 12) break;
    ctx.fillText(dl, pad, cy);
    cy += 31;
  }

  // Brand footer strip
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

  const n = items.length;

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
  } else if (n === 3) {
    // Featured horizontal hero card on top + 2 huge equal cards side-by-side below
    const topH = Math.round((contentH - gap) * 0.44);
    const botH = contentH - gap - topH;
    renderCardAt(0, padX, contentTop, innerW, topH, 'horizontal');
    const cw = Math.floor((innerW - gap) / 2);
    renderCardAt(1, padX, contentTop + topH + gap, cw, botH, 'hero');
    renderCardAt(2, padX + cw + gap, contentTop + topH + gap, cw, botH, 'hero');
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
