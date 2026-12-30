import {
  clearStudioCaches,
  getImageElSync,
  getProcessedImageCanvas,
  loadImageCached,
  preloadImageSync,
  roundRectPath,
  tintedLogoCache,
} from './studioCanvasCache';
import {
  drawBackground,
  drawFrameOverlay,
  drawSpacedText,
  hexToRgba,
  wrapTextLines,
} from './studioBackgroundRenderer';
import {
  drawBadgeLayer,
  drawStickerLayer,
} from './studioBadgeAndStickerRenderer';

export { clearStudioCaches, getImageElSync, loadImageCached, preloadImageSync };
import {
  getFontById,
  type ImageLayer,
  type ImageMaskShape,
  type LogoLayer,
  type MagnifierState,
  type MagnifierStyle,
  type ShapeLayer,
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
