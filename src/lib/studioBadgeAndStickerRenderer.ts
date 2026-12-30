import { hexToRgba } from './studioBackgroundRenderer';
import { roundRectPath } from './studioCanvasCache';
import {
  getFontById,
  type BadgeLayer,
  type StickerLayer,
} from './studioTemplates';

export interface DrawnLayerBounds {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotationRad: number;
}

export function drawBadgeLayer(
  ctx: CanvasRenderingContext2D,
  layer: BadgeLayer,
  cw: number,
  ch: number,
): DrawnLayerBounds {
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
    (layer.variant === 'discount-slash' ||
      layer.variant === 'bold-banner' ||
      layer.variant === 'emerald-pill' ||
      layer.variant === 'glass-pill' ||
      layer.variant === 'minimal-card' ||
      layer.variant === 'luxury-gold' ||
      layer.variant === 'hanging-tag') &&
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

  const drawPriceRow = (
    centerX: number,
    centerY: number,
    pSize: number,
    oldColor: string,
    strikeColor: string,
  ) => {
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
    drawPriceRow(
      0,
      labelText ? bh * 0.12 : 0.5,
      pSize,
      hexToRgba(layer.textColor, 0.55),
      '#EF4444',
    );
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
      roundRectPath(
        ctx,
        x + inset,
        y + inset,
        baseW - inset * 2,
        bh - inset * 2,
        Math.max(3, r - inset / 2),
      );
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
    drawPriceRow(
      0,
      labelText ? bh * 0.13 : 0.5,
      pSize,
      hexToRgba(layer.textColor, 0.45),
      layer.accentColor,
    );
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
    drawPriceRow(
      0,
      labelText ? bh * 0.08 : 0.5,
      pSize,
      hexToRgba(layer.textColor, 0.58),
      '#EF4444',
    );
  } else if (layer.variant === 'starburst') {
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
    drawPriceRow(
      textCenterX,
      labelText ? bh * 0.12 : 0.5,
      pSize,
      hexToRgba(layer.textColor, 0.48),
      '#EF4444',
    );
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

export function drawStickerLayer(
  ctx: CanvasRenderingContext2D,
  layer: StickerLayer,
  cw: number,
  ch: number,
): DrawnLayerBounds {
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

  const drawFivePointStar = (
    sx: number,
    sy: number,
    outerR: number,
    innerR: number,
    fill: string,
  ) => {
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
    ctx.save();
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.arc(-r * 0.08, 0, r * 0.72, 0.35 * Math.PI, 1.65 * Math.PI, false);
    ctx.quadraticCurveTo(
      -r * 0.25,
      0,
      -r * 0.08 + Math.cos(0.35 * Math.PI) * r * 0.72,
      Math.sin(0.35 * Math.PI) * r * 0.72,
    );
    ctx.closePath();
    ctx.fill();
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
    ctx.beginPath();
    ctx.moveTo(0, bh * 0.46);
    ctx.quadraticCurveTo(baseW * 0.12, 0, 0, -bh * 0.46);
    ctx.stroke();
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
    const ins = Math.max(4, baseW * 0.032);
    roundRectPath(
      ctx,
      -baseW / 2 + ins,
      -bh / 2 + ins,
      baseW - ins * 2,
      bh - ins * 2,
      Math.max(4, rad - ins * 0.6),
    );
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
    ctx.fillText(
      layer.text || (layer.kind === 'free-delivery' ? 'FREE DELIVERY' : 'COD AVAILABLE'),
      0,
      bh * 0.14,
    );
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
