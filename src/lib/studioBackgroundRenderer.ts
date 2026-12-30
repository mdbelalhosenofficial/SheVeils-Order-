import { getPaperGrainCanvas, preloadImageSync } from './studioCanvasCache';
import {
  STUDIO_BG_PRESETS,
  type BackgroundFrameStyle,
  type BackgroundPatternKind,
  type StudioDocument,
} from './studioTemplates';

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#000000').trim().replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(0,0,0,${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

export function drawBackgroundPattern(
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

export function drawBackground(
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
      const angle =
        typeof doc.bgGradientAngle === 'number' ? doc.bgGradientAngle : (preset?.angle ?? 155);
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

  // 3) Key-light glow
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
      rg.addColorStop(
        0,
        hexToRgba(doc.bgGlowColor || '#FFFFFF', (doc.bgGlowIntensity / 100) * 0.55),
      );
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

  // 4) Edge vignette
  const isDarkPreset =
    preset?.id === 'royal-emerald' ||
    preset?.id === 'obsidian-gold' ||
    preset?.id === 'midnight-navy' ||
    preset?.id === 'maroon-eid' ||
    preset?.id === 'charcoal-matte';

  const manualVignette = typeof doc.bgVignette === 'number' ? doc.bgVignette : null;
  const vignetteStrength =
    manualVignette !== null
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

export function drawFrameOverlay(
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

    ctx.beginPath();
    ctx.moveTo(0, bandTop + h * 0.012);
    ctx.bezierCurveTo(w * 0.28, bandTop - h * 0.025, w * 0.62, bandTop + h * 0.04, w, bandTop);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = '#16653E';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, bandTop + h * 0.024);
    ctx.bezierCurveTo(
      w * 0.3,
      bandTop - h * 0.006,
      w * 0.68,
      bandTop + h * 0.048,
      w,
      bandTop + h * 0.016,
    );
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = '#0D3F2A';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, bandTop + h * 0.024);
    ctx.bezierCurveTo(
      w * 0.3,
      bandTop - h * 0.006,
      w * 0.68,
      bandTop + h * 0.048,
      w,
      bandTop + h * 0.016,
    );
    ctx.strokeStyle = 'rgba(218, 179, 86, 0.72)';
    ctx.lineWidth = Math.max(2, Math.round(h * 0.0025));
    ctx.stroke();
  } else if (frame === 'corner-flourish') {
    const arm = Math.min(w, h) * 0.095;
    const lw = Math.max(2.5, Math.min(w, h) * 0.0042);
    ctx.strokeStyle = 'rgba(223, 182, 96, 0.8)';
    ctx.lineWidth = lw;
    ctx.lineCap = 'square';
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

export function wrapTextLines(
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

export function drawSpacedText(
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
