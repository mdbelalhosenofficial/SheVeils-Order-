import React, { useEffect, useRef, useState } from 'react';
import { DEFAULT_MAGNIFIER_STATE, getFormatById, type StudioTemplateMeta } from '@/lib/studioTemplates';
import { renderStudioDocument } from '@/lib/studioRenderer';

interface TemplatePreviewThumbProps {
  template: StudioTemplateMeta;
  productSrc?: string;
  productTitle?: string;
  productPrice?: string;
  companyPhone?: string;
  fontsVersion?: number;
  className?: string;
}

export const TemplatePreviewThumb: React.FC<TemplatePreviewThumbProps> = ({
  template,
  productSrc,
  productTitle,
  productPrice,
  companyPhone,
  fontsVersion = 0,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fmt = getFormatById(template.formatId);
    const maxSide = 360;
    const scale = maxSide / Math.max(fmt.width, fmt.height);
    const w = Math.max(120, Math.round(fmt.width * scale));
    const h = Math.max(80, Math.round(fmt.height * scale));
    const doc = template.build({
      productSrc,
      productTitle,
      productPrice,
      companyPhone,
    });
    renderStudioDocument({
      canvas,
      doc,
      width: w,
      height: h,
      isExport: true,
      magnifier: template.defaultMagnifier
        ? { ...DEFAULT_MAGNIFIER_STATE, ...template.defaultMagnifier, enabled: true, bakeToExport: true }
        : null,
      onImageLoaded: () => setTick((v) => v + 1),
    });
  }, [template, productSrc, productTitle, productPrice, companyPhone, fontsVersion, tick]);

  return (
    <canvas
      ref={canvasRef}
      className={`block max-w-full max-h-full object-contain rounded-lg shadow-sm ${className}`}
    />
  );
};

export default TemplatePreviewThumb;
