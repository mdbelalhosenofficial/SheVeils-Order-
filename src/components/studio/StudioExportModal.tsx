import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2, Share2, X } from 'lucide-react';
import { renderStudioDocument } from '@/lib/studioRenderer';
import { formatBytesCompact } from '@/lib/metadataStripper';
import type { MagnifierState, StudioDocument, StudioFormat } from '@/lib/studioTemplates';

type ExportFileFormat = 'png' | 'jpg' | 'webp';

interface StudioExportModalProps {
  doc: StudioDocument;
  format: StudioFormat;
  magnifier: MagnifierState;
  title: string;
  lang: 'bn' | 'en';
  onClose: () => void;
  onExportAction: (opts: {
    dataUrl: string;
    mime: string;
    filename: string;
    mode: 'download' | 'share';
    width: number;
    height: number;
  }) => Promise<void>;
  onCopySuccess: () => void;
  onCopyError: (msg: string) => void;
}

export const StudioExportModal: React.FC<StudioExportModalProps> = ({
  doc,
  format,
  magnifier,
  title,
  lang,
  onClose,
  onExportAction,
  onCopySuccess,
  onCopyError,
}) => {
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const [fileFmt, setFileFmt] = useState<ExportFileFormat>('png');
  const [scale, setScale] = useState<1 | 2 | 3>(2);
  const [quality, setQuality] = useState<number>(92);
  const [transparentBg, setTransparentBg] = useState<boolean>(doc.bgPresetId === 'transparent');
  const [includeMagnifier, setIncludeMagnifier] = useState<boolean>(
    magnifier.enabled && magnifier.bakeToExport,
  );
  const [estBytes, setEstBytes] = useState<number>(0);
  const [busyMode, setBusyMode] = useState<'download' | 'share' | 'copy' | null>(null);
  const [copied, setCopied] = useState(false);

  const outW = format.width * scale;
  const outH = format.height * scale;
  const mime =
    fileFmt === 'jpg' ? 'image/jpeg' : fileFmt === 'webp' ? 'image/webp' : 'image/png';

  const safeSlug = useMemo(() => {
    const cleaned = (title || 'SheVeils-Design')
      .trim()
      .replace(/[^\w\u0980-\u09FF-]+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 32);
    return cleaned || 'SheVeils-Design';
  }, [title]);

  // Render crisp preview & estimate file size
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    const maxEdge = 640;
    const ratio = format.width / format.height;
    const pw = format.width >= format.height ? maxEdge : Math.max(120, Math.round(maxEdge * ratio));
    const ph = format.height > format.width ? maxEdge : Math.max(120, Math.round(maxEdge / ratio));

    renderStudioDocument({
      canvas,
      doc,
      width: pw,
      height: ph,
      isExport: true,
      bgOverride: transparentBg && fileFmt !== 'jpg' ? 'transparent' : null,
      magnifier: { ...magnifier, bakeToExport: includeMagnifier },
    });

    try {
      const dataUrl =
        fileFmt === 'png'
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL(mime, quality / 100);
      const b64Len = dataUrl.split(',')[1]?.length || 0;
      const previewBytes = (b64Len * 3) / 4;
      const pixelFactor = (outW * outH) / Math.max(1, pw * ph);
      const scaleAdjust = fileFmt === 'png' ? 0.62 : 0.56;
      setEstBytes(Math.max(12000, Math.round(previewBytes * pixelFactor * scaleAdjust)));
    } catch {
      setEstBytes(0);
    }
  }, [doc, fileFmt, format.height, format.width, includeMagnifier, magnifier, mime, outH, outW, quality, transparentBg]);

  const buildFullDataUrl = (): string => {
    const off = document.createElement('canvas');
    renderStudioDocument({
      canvas: off,
      doc,
      width: outW,
      height: outH,
      isExport: true,
      bgOverride: transparentBg && fileFmt !== 'jpg' ? 'transparent' : null,
      magnifier: { ...magnifier, bakeToExport: includeMagnifier },
    });
    return fileFmt === 'png'
      ? off.toDataURL('image/png')
      : off.toDataURL(mime, quality / 100);
  };

  const handleRun = async (mode: 'download' | 'share') => {
    if (busyMode) return;
    setBusyMode(mode);
    try {
      const dataUrl = buildFullDataUrl();
      const stamp = new Date().toISOString().slice(0, 10);
      const filename = `${safeSlug}-${format.id}-${stamp}.${fileFmt}`;
      await onExportAction({ dataUrl, mime, filename, mode, width: outW, height: outH });
      onClose();
    } finally {
      setBusyMode(null);
    }
  };

  const handleCopyClipboard = async () => {
    if (busyMode) return;
    setBusyMode('copy');
    try {
      const off = document.createElement('canvas');
      renderStudioDocument({
        canvas: off,
        doc,
        width: Math.min(outW, 2160),
        height: Math.min(outH, 2160),
        isExport: true,
        bgOverride: transparentBg ? 'transparent' : null,
        magnifier: { ...magnifier, bakeToExport: includeMagnifier },
      });
      const blob = await new Promise<Blob | null>((resolve) =>
        off.toBlob((b) => resolve(b), 'image/png'),
      );
      if (!blob || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
        throw new Error(lang === 'bn' ? 'ক্লিপবোর্ড কপি সাপোর্ট করে না' : 'Clipboard copy not supported');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopied(true);
      onCopySuccess();
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      onCopyError((err as Error).message || 'Copy failed');
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] bg-[var(--st-backdrop)] backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 text-[var(--st-text)]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[780px] max-h-[92vh] bg-[var(--st-surface)] border border-[var(--st-border-strong)] rounded-t-2xl sm:rounded-2xl shadow-[var(--st-shadow)] overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--st-border)] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-sm font-semibold tracking-wide">
              {lang === 'bn' ? 'এক্সপোর্ট ও ডাউনলোড' : 'Export Design'}
            </h2>
            <p className="text-[11px] text-[var(--st-text-muted)] tabular-nums">
              {outW} × {outH} px
              {estBytes > 0 && ` · ~${formatBytesCompact(estBytes)}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-[var(--st-elev)] flex items-center justify-center cursor-pointer text-[var(--st-text-muted)] hover:text-[var(--st-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-[1.15fr_1fr] divide-y md:divide-y-0 md:divide-x divide-[var(--st-border)]">
          {/* Preview Stage */}
          <div className="studio-drafting-bg p-6 flex items-center justify-center min-h-[220px] md:min-h-[360px]">
            <div
              className={`rounded-md overflow-hidden shadow-[var(--st-canvas-shadow)] ring-1 ring-[var(--st-border-strong)] max-h-[300px] md:max-h-[360px] flex items-center justify-center ${
                transparentBg && fileFmt !== 'jpg'
                  ? 'bg-[repeating-conic-gradient(#d1d5db_0%_25%,#f3f4f6_0%_50%)_50%/16px_16px]'
                  : ''
              }`}
            >
              <canvas
                ref={previewRef}
                className="block max-w-full max-h-[280px] md:max-h-[340px] w-auto h-auto object-contain"
              />
            </div>
          </div>

          {/* Controls */}
          <div className="p-5 space-y-5 text-xs">
            {/* File Type */}
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-[var(--st-text-muted)]">
                {lang === 'bn' ? 'ফাইল ফরম্যাট' : 'File Format'}
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-[var(--st-elev)] rounded-lg border border-[var(--st-border)]">
                {(
                  [
                    { id: 'png', label: 'PNG', hint: lang === 'bn' ? 'ক্রিস্প' : 'Lossless' },
                    { id: 'jpg', label: 'JPG', hint: lang === 'bn' ? 'ছোট সাইজ' : 'Social' },
                    { id: 'webp', label: 'WebP', hint: lang === 'bn' ? 'ওয়েব' : 'Fast' },
                  ] as const
                ).map((item) => {
                  const active = fileFmt === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setFileFmt(item.id);
                        if (item.id === 'jpg') setTransparentBg(false);
                      }}
                      className={`py-2 px-2 rounded-md text-center cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--st-emerald)] text-white'
                          : 'text-[var(--st-text-soft)] hover:text-[var(--st-text)] hover:bg-[var(--st-elev-hover)]'
                      }`}
                    >
                      <div className="font-semibold text-[11.5px]">{item.label}</div>
                      <div className={`text-[9.5px] ${active ? 'text-emerald-100/90' : 'text-[var(--st-text-muted)]'}`}>
                        {item.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Resolution Scale */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--st-text-muted)]">
                  {lang === 'bn' ? 'রেজোলিউশন' : 'Resolution'}
                </span>
                <span className="text-[11px] text-[var(--st-gold)] font-medium tabular-nums">
                  {outW} × {outH}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {([1, 2, 3] as const).map((sc) => {
                  const active = scale === sc;
                  return (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setScale(sc)}
                      className={`h-9 rounded-lg border text-[11.5px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--st-gold-soft)] border-[var(--st-gold)] text-[var(--st-gold)]'
                          : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:text-[var(--st-text)]'
                      }`}
                    >
                      {sc === 1 ? '1× HD' : sc === 2 ? '2× Ultra' : '3× Print'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quality Slider (for JPG/WebP) */}
            {fileFmt !== 'png' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--st-text-muted)]">
                    {lang === 'bn' ? 'ইমেজ কোয়ালিটি' : 'Quality'}
                  </span>
                  <span className="tabular-nums text-[var(--st-text)] font-medium">{quality}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={100}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="studio-slider"
                />
              </div>
            )}

            {/* Toggles */}
            <div className="space-y-2 pt-2 border-t border-[var(--st-border)]">
              {fileFmt !== 'jpg' && (
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-[var(--st-text-soft)]">
                    {lang === 'bn' ? 'স্বচ্ছ ব্যাকগ্রাউন্ড (Transparent)' : 'Transparent background'}
                  </span>
                  <input
                    type="checkbox"
                    checked={transparentBg}
                    onChange={(e) => setTransparentBg(e.target.checked)}
                    className="w-4 h-4 accent-[#166241]"
                  />
                </label>
              )}
              {magnifier.enabled && (
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-[var(--st-text-soft)]">
                    {lang === 'bn' ? 'ম্যাগনিফায়ার লেন্স যুক্ত রাখুন' : 'Include magnifier lens'}
                  </span>
                  <input
                    type="checkbox"
                    checked={includeMagnifier}
                    onChange={(e) => setIncludeMagnifier(e.target.checked)}
                    className="w-4 h-4 accent-[#166241]"
                  />
                </label>
              )}
            </div>

            {/* Primary & Secondary Actions */}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                disabled={busyMode !== null}
                onClick={() => void handleRun('download')}
                className="w-full h-11 rounded-lg bg-[var(--st-emerald)] hover:bg-[var(--st-emerald-hover)] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
              >
                {busyMode === 'download' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>{lang === 'bn' ? 'ডাউনলোড / গ্যালারিতে সেভ' : 'Download Image'}</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void handleRun('share')}
                  className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] text-[11.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busyMode === 'share' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5" />
                  )}
                  <span>{lang === 'bn' ? 'শেয়ার' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void handleCopyClipboard()}
                  className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] text-[11.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copied
                      ? lang === 'bn'
                        ? 'কপি হয়েছে'
                        : 'Copied'
                      : lang === 'bn'
                        ? 'কপি'
                        : 'Copy'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudioExportModal;
