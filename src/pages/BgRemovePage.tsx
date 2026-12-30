import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ArrowLeft,
  Download,
  Eraser,
  Eye,
  Loader2,
  Paintbrush,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import { triggerHaptic } from '@/lib/haptics';
import { saveOrShareDataUrl } from '@/lib/native';
import { setStudioLaunchPayload } from '@/lib/studioBridge';
import {
  cleanMaskEdges,
  clearImglyModelCache,
  getImglyCacheSummary,
  getSavedImglyModel,
  IMGLY_MODEL_APPROX_MB,
  preloadImglyLibrary,
  runImglyBackgroundRemoval,
  saveImglyModel,
  type EdgeCleanStrength,
  type ImglyBgModel,
  type ImglyCacheSummary,
} from '@/lib/imglyBgRemove';
import {
  isAndroidMlKitBgAvailable,
  runAndroidMlKitSubjectSegment,
  saveFullResTransparentPngNative,
} from '@/lib/androidBgRemove';

type EngineKind = 'isnet' | 'mlkit';
type PreviewBgKind = 'checker' | 'white' | 'black' | 'green';
type BrushMode = 'none' | 'erase' | 'restore';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function buildCheckerStyle(): React.CSSProperties {
  return {
    backgroundImage:
      'linear-gradient(45deg, rgba(128,128,128,0.22) 25%, transparent 25%), ' +
      'linear-gradient(-45deg, rgba(128,128,128,0.22) 25%, transparent 25%), ' +
      'linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.22) 75%), ' +
      'linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.22) 75%)',
    backgroundSize: '20px 20px',
    backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
  };
}

export default function BgRemovePage() {
  const navigate = useNavigate();
  const { lang } = useI18n();
  const isBn = lang === 'bn';
  const { showToast } = useToast();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseMaskDataUrlRef = useRef<string | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const mlKitAvailable = isAndroidMlKitBgAvailable();
  const [engine, setEngine] = useState<EngineKind>('isnet');
  const [model, setModel] = useState<ImglyBgModel>(() => getSavedImglyModel());
  const [cacheSummary, setCacheSummary] = useState<ImglyCacheSummary>({
    supported: true,
    cachedModels: { isnet_quint8: false, isnet_fp16: false, isnet: false },
    modelSizesMb: { ...IMGLY_MODEL_APPROX_MB },
    totalBytes: 0,
    entryCount: 0,
    persisted: false,
  });
  const [confirmClearCache, setConfirmClearCache] = useState(false);

  const [fileName, setFileName] = useState('photo');
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [maskUrl, setMaskUrl] = useState<string | null>(null);
  const [lastEngineUsed, setLastEngineUsed] = useState<EngineKind>('isnet');
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [previewBg, setPreviewBg] = useState<PreviewBgKind>('checker');
  const [showOriginal, setShowOriginal] = useState(false);
  const [edgeStrength, setEdgeStrength] = useState<'none' | EdgeCleanStrength>('none');
  const [brushMode, setBrushMode] = useState<BrushMode>('none');
  const [brushSize, setBrushSize] = useState(34);
  const [undoCount, setUndoCount] = useState(0);
  const [saving, setSaving] = useState(false);

  const refreshCacheSummary = useCallback(async (force = false) => {
    const info = await getImglyCacheSummary(force);
    setCacheSummary(info);
  }, []);

  // Pre-warm ISNet CDN module & install persistent Cache Storage interceptor early
  useEffect(() => {
    preloadImglyLibrary();
    void refreshCacheSummary();
  }, [refreshCacheSummary]);

  const handleSelectModel = (next: ImglyBgModel) => {
    setModel(next);
    saveImglyModel(next);
    setConfirmClearCache(false);
  };

  const handleClearModelCache = async () => {
    if (!confirmClearCache) {
      setConfirmClearCache(true);
      setTimeout(() => setConfirmClearCache(false), 4000);
      return;
    }
    setConfirmClearCache(false);
    await clearImglyModelCache();
    await refreshCacheSummary(true);
    triggerHaptic('light');
    showToast(isBn ? 'সেভ করা AI মডেল মুছে ফেলা হয়েছে' : 'Saved AI models cleared');
  };

  const compositePreview = useCallback(() => {
    const disp = displayCanvasRef.current;
    const orig = origCanvasRef.current;
    const mask = maskCanvasRef.current;
    if (!disp || !orig) return;
    const ctx = disp.getContext('2d');
    if (!ctx) return;
    if (disp.width !== orig.width || disp.height !== orig.height) {
      disp.width = orig.width;
      disp.height = orig.height;
    }
    ctx.clearRect(0, 0, disp.width, disp.height);
    ctx.drawImage(orig, 0, 0);
    if (mask && mask.width > 0 && mask.height > 0 && !showOriginal) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(mask, 0, 0, disp.width, disp.height);
      ctx.restore();
    }
  }, [showOriginal]);

  useEffect(() => {
    compositePreview();
  }, [compositePreview, showOriginal, maskUrl, dims]);

  const hydrateOrigAndMask = useCallback(
    async (src: string, nextMaskUrl: string | null) => {
      const origImg = await loadImage(src);
      const nw = origImg.naturalWidth || origImg.width || 1000;
      const nh = origImg.naturalHeight || origImg.height || 1000;
      const origC = document.createElement('canvas');
      origC.width = nw;
      origC.height = nh;
      const octx = origC.getContext('2d');
      if (octx) octx.drawImage(origImg, 0, 0, nw, nh);
      origCanvasRef.current = origC;
      setDims({ w: nw, h: nh });

      if (nextMaskUrl) {
        const maskImg = await loadImage(nextMaskUrl);
        const maskC = document.createElement('canvas');
        maskC.width = nw;
        maskC.height = nh;
        const mctx = maskC.getContext('2d');
        if (mctx) {
          mctx.clearRect(0, 0, nw, nh);
          mctx.drawImage(maskImg, 0, 0, nw, nh);
        }
        maskCanvasRef.current = maskC;
      } else {
        maskCanvasRef.current = null;
      }
      compositePreview();
    },
    [compositePreview],
  );

  const runRemoval = useCallback(
    async (
      src: string,
      targetEngine: EngineKind,
      targetModel: ImglyBgModel,
      bypassCache = false,
    ) => {
      setBusy(true);
      setErrorMsg(null);
      setProgress(null);
      setEdgeStrength('none');
      undoStackRef.current = [];
      setUndoCount(0);
      setBrushMode('none');
      setShowOriginal(false);

      try {
        let nextMask = '';
        if (targetEngine === 'mlkit' && isAndroidMlKitBgAvailable()) {
          setStatusMsg(isBn ? 'Android ML Kit প্রস্তুত হচ্ছে…' : 'Preparing Android ML Kit…');
          const res = await runAndroidMlKitSubjectSegment(src, (p) => {
            if (p.progress > 0) setProgress(Math.min(100, Math.round(p.progress)));
            if (p.message) setStatusMsg(p.message);
          });
          nextMask = res.maskDataUrl;
          setLastEngineUsed('mlkit');
        } else {
          setStatusMsg(isBn ? 'ISNet AI প্রস্তুত হচ্ছে…' : 'Preparing ISNet AI…');
          const res = await runImglyBackgroundRemoval(
            src,
            targetModel,
            (p) => {
              setProgress(p.progress);
              setStatusMsg(p.message);
            },
            bypassCache,
          );
          nextMask = res.maskDataUrl;
          setLastEngineUsed('isnet');
          void refreshCacheSummary(true);
        }

        baseMaskDataUrlRef.current = nextMask;
        setMaskUrl(nextMask);
        await hydrateOrigAndMask(src, nextMask);
        triggerHaptic('success');
      } catch (err) {
        const msg = (err as Error).message || (isBn ? 'ব্যাকগ্রাউন্ড সরানো যায়নি' : 'Failed to remove background');
        setErrorMsg(msg);
        showToast(msg, { variant: 'error' });
      } finally {
        setBusy(false);
        setProgress(null);
        setStatusMsg('');
      }
    },
    [hydrateOrigAndMask, isBn, refreshCacheSummary, showToast],
  );

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      showToast(isBn ? 'শুধু JPG, PNG বা WebP ছবি বাছুন' : 'Please choose JPG, PNG, or WebP', {
        variant: 'error',
      });
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setFileName(file.name.replace(/\.[^.]+$/, '') || 'photo');
      setSourceUrl(dataUrl);
      setMaskUrl(null);
      await hydrateOrigAndMask(dataUrl, null);
      void runRemoval(dataUrl, engine, model);
    } catch (err) {
      showToast((err as Error).message || 'Failed to load image', { variant: 'error' });
    }
  };

  const handleEdgeClean = async (strength: 'none' | EdgeCleanStrength) => {
    const base = baseMaskDataUrlRef.current;
    if (!base || !sourceUrl || busy) return;
    setEdgeStrength(strength);
    triggerHaptic('light');
    try {
      if (strength === 'none') {
        setMaskUrl(base);
        await hydrateOrigAndMask(sourceUrl, base);
      } else {
        const cleaned = await cleanMaskEdges(base, strength);
        setMaskUrl(cleaned.maskDataUrl);
        await hydrateOrigAndMask(sourceUrl, cleaned.maskDataUrl);
      }
      undoStackRef.current = [];
      setUndoCount(0);
    } catch (err) {
      showToast((err as Error).message || 'Edge clean failed', { variant: 'error' });
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const paintStroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const mask = maskCanvasRef.current;
    if (!mask || brushMode === 'none') return;
    const ctx = mask.getContext('2d');
    if (!ctx) return;

    const scaleRadius = Math.max(4, (brushSize / 400) * Math.max(mask.width, mask.height));
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = scaleRadius;
    if (brushMode === 'erase') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#FFFFFF';
    }
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
    compositePreview();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (brushMode === 'none' || !maskCanvasRef.current || showOriginal) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;
    const mctx = maskCanvasRef.current.getContext('2d');
    if (mctx) {
      const snap = mctx.getImageData(0, 0, maskCanvasRef.current.width, maskCanvasRef.current.height);
      undoStackRef.current.push(snap);
      if (undoStackRef.current.length > 15) undoStackRef.current.shift();
      setUndoCount(undoStackRef.current.length);
    }
    drawingRef.current = true;
    lastPtRef.current = pt;
    e.currentTarget.setPointerCapture(e.pointerId);
    paintStroke(pt, pt);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;
    paintStroke(lastPtRef.current, pt);
    lastPtRef.current = pt;
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    if (maskCanvasRef.current) {
      setMaskUrl(maskCanvasRef.current.toDataURL('image/png'));
    }
  };

  const handleUndo = () => {
    const mask = maskCanvasRef.current;
    const snap = undoStackRef.current.pop();
    if (!mask || !snap) return;
    const mctx = mask.getContext('2d');
    if (mctx) mctx.putImageData(snap, 0, 0);
    setUndoCount(undoStackRef.current.length);
    setMaskUrl(mask.toDataURL('image/png'));
    compositePreview();
    triggerHaptic('light');
  };

  const handleResetMask = async () => {
    if (!sourceUrl || !baseMaskDataUrlRef.current) return;
    setEdgeStrength('none');
    undoStackRef.current = [];
    setUndoCount(0);
    setMaskUrl(baseMaskDataUrlRef.current);
    await hydrateOrigAndMask(sourceUrl, baseMaskDataUrlRef.current);
    triggerHaptic('light');
  };

  const buildExportDataUrl = (bgFill: string | null): string | null => {
    const orig = origCanvasRef.current;
    const mask = maskCanvasRef.current;
    if (!orig) return null;
    const out = document.createElement('canvas');
    out.width = orig.width;
    out.height = orig.height;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    if (bgFill) {
      ctx.fillStyle = bgFill;
      ctx.fillRect(0, 0, out.width, out.height);
    }
    const fg = document.createElement('canvas');
    fg.width = orig.width;
    fg.height = orig.height;
    const fctx = fg.getContext('2d');
    if (!fctx) return null;
    fctx.drawImage(orig, 0, 0);
    if (mask && mask.width > 0 && mask.height > 0) {
      fctx.globalCompositeOperation = 'destination-in';
      fctx.drawImage(mask, 0, 0, orig.width, orig.height);
    }
    ctx.drawImage(fg, 0, 0);
    return bgFill ? out.toDataURL('image/jpeg', 0.95) : out.toDataURL('image/png');
  };

  const handleSaveTransparent = async () => {
    if (!maskUrl || saving) return;
    setSaving(true);
    try {
      const safeBase = fileName.replace(/[^\w\-]+/g, '-').slice(0, 36) || 'photo';
      const outName = `${safeBase}-nobg.png`;
      if (lastEngineUsed === 'mlkit' && isAndroidMlKitBgAvailable()) {
        const currentMask = maskCanvasRef.current?.toDataURL('image/png') || maskUrl;
        await saveFullResTransparentPngNative(outName, currentMask);
        triggerHaptic('success');
        showToast(isBn ? 'ফুল কোয়ালিটি PNG গ্যালারিতে সেভ হয়েছে ✓' : 'Full-res PNG saved to Gallery ✓');
        return;
      }
      const dataUrl = buildExportDataUrl(null);
      if (!dataUrl) throw new Error('Export failed');
      const res = await saveOrShareDataUrl({
        dataUrl,
        fileName: outName,
        mimeType: 'image/png',
        shareTitle: 'Cutout PNG',
        preferShare: false,
      });
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? isBn ? 'স্বচ্ছ PNG শেয়ারের জন্য প্রস্তুত' : 'Transparent PNG ready'
          : isBn ? 'স্বচ্ছ PNG সেভ হয়েছে ✓' : 'Transparent PNG saved ✓',
      );
    } catch (err) {
      showToast((err as Error).message || 'Save failed', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWhiteBg = async () => {
    if (!maskUrl || saving) return;
    setSaving(true);
    try {
      const safeBase = fileName.replace(/[^\w\-]+/g, '-').slice(0, 36) || 'photo';
      const dataUrl = buildExportDataUrl('#FFFFFF');
      if (!dataUrl) throw new Error('Export failed');
      await saveOrShareDataUrl({
        dataUrl,
        fileName: `${safeBase}-whitebg.jpg`,
        mimeType: 'image/jpeg',
        shareTitle: 'White BG Photo',
        preferShare: false,
      });
      triggerHaptic('success');
      showToast(isBn ? 'সাদা ব্যাকগ্রাউন্ড ছবি সেভ হয়েছে ✓' : 'White BG photo saved ✓');
    } catch (err) {
      showToast((err as Error).message || 'Save failed', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleOpenInStudio = () => {
    const dataUrl = buildExportDataUrl(null) || sourceUrl;
    if (!dataUrl) return;
    setStudioLaunchPayload({
      initialImageUrl: dataUrl,
      initialTitle: fileName,
      initialTab: 'image',
      returnTo: '/bg-remove',
    });
    navigate('/studio');
  };

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  const previewBgStyle: React.CSSProperties =
    previewBg === 'checker'
      ? buildCheckerStyle()
      : {
          backgroundColor:
            previewBg === 'white' ? '#FFFFFF' : previewBg === 'black' ? '#000000' : '#144530',
        };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void handleFilePick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Clean Focused Header */}
      <header className="sticky top-0 z-20 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] px-3 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label={isBn ? 'ফিরে যান' : 'Back'}
              className="w-9 h-9 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-center text-[var(--text)] hover:border-[#C8A355]/60 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[15px] font-bold flex items-center gap-1.5 truncate">
                <Scissors className="w-4 h-4 text-[#166241] shrink-0" />
                <span>{isBn ? 'ব্যাকগ্রাউন্ড রিমুভ' : 'Background Remove'}</span>
              </h1>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {isBn
                  ? 'নিখুঁত স্বচ্ছ PNG — ফটো স্টুডিও ছাড়া আলাদা টুল'
                  : 'Clean transparent PNG — standalone tool'}
              </p>
            </div>
          </div>

          {sourceUrl && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text)] flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Upload className="w-3.5 h-3.5 text-[#166241]" />
              <span>{isBn ? 'নতুন ছবি' : 'New Photo'}</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-xl mx-auto px-4 py-4 space-y-3.5 pb-8">
        {/* Engine / Model Selector */}
        <section className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2 shadow-sm">
          {mlKitAvailable && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
              <button
                type="button"
                onClick={() => setEngine('isnet')}
                className={`h-8.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                  engine === 'isnet'
                    ? 'bg-[#166241] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                ISNet AI
              </button>
              <button
                type="button"
                onClick={() => setEngine('mlkit')}
                className={`h-8.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                  engine === 'mlkit'
                    ? 'bg-[#2D70E8] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                Android ML Kit
              </button>
            </div>
          )}

          {engine === 'isnet' && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'isnet_fp16', label: isBn ? 'নিখুঁত (fp16)' : 'Balanced' },
                    { id: 'isnet_quint8', label: isBn ? 'দ্রুত (quint8)' : 'Fast' },
                    { id: 'isnet', label: isBn ? 'সর্বোচ্চ (full)' : 'Max' },
                  ] as const
                ).map((m) => {
                  const isCached = Boolean(cacheSummary.cachedModels[m.id]);
                  const mb = cacheSummary.modelSizesMb[m.id] || IMGLY_MODEL_APPROX_MB[m.id];
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSelectModel(m.id)}
                      className={`py-1.5 px-1.5 rounded-lg border text-center cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                        model === m.id
                          ? 'bg-[#166241]/14 border-[#166241] text-[#166241] dark:text-emerald-300'
                          : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text-muted)]'
                      }`}
                    >
                      <span className="text-[11px] font-semibold leading-tight">{m.label}</span>
                      <span
                        className={`text-[9.5px] font-medium leading-tight inline-flex items-center gap-0.5 ${
                          isCached
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--text-muted)] opacity-80'
                        }`}
                      >
                        {isCached ? (
                          <>
                            <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                            <span>{isBn ? 'সেভ আছে' : 'Saved'}</span>
                          </>
                        ) : (
                          <span>~{mb} MB</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 px-0.5 text-[10.5px]">
                <span className="text-[var(--text-muted)] inline-flex items-center gap-1.5 min-w-0">
                  {cacheSummary.cachedModels[model] ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate text-emerald-700 dark:text-emerald-300 font-medium">
                        {isBn
                          ? 'ফোনে সেভ আছে — আর ডাউনলোড লাগবে না'
                          : 'Saved on device — no re-download'}
                      </span>
                    </>
                  ) : (
                    <span className="truncate">
                      {isBn
                        ? 'একবার ডাউনলোড হলে ফোনে স্থায়ীভাবে সেভ থাকবে'
                        : 'Downloads once & stays saved on device'}
                    </span>
                  )}
                </span>

                {cacheSummary.totalBytes > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearModelCache()}
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                      confirmClearCache
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text-muted)] hover:text-red-600'
                    }`}
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                    <span>
                      {confirmClearCache
                        ? isBn
                          ? 'নিশ্চিত?'
                          : 'Sure?'
                        : isBn
                          ? `${Math.max(1, Math.round(cacheSummary.totalBytes / (1024 * 1024)))} MB মুছুন`
                          : `Clear ${Math.max(1, Math.round(cacheSummary.totalBytes / (1024 * 1024)))} MB`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Upload Zone */}
        {!sourceUrl ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-12 px-4 rounded-2xl border-2 border-dashed border-[#C8A355]/55 bg-[var(--surface)] hover:border-[#C8A355] flex flex-col items-center justify-center gap-2.5 cursor-pointer"
          >
            <div className="w-14 h-14 rounded-2xl bg-[#166241]/12 flex items-center justify-center">
              <Upload className="w-7 h-7 text-[#166241]" />
            </div>
            <div className="text-[15px] font-bold text-[var(--text)]">
              {isBn ? 'ছবি বাছুন — সাথে সাথে BG রিমুভ হবে' : 'Select Photo to Remove BG'}
            </div>
            <div className="text-[11.5px] text-[var(--text-muted)]">
              JPG · PNG · WebP
            </div>
          </button>
        ) : (
          <>
            {/* Interactive Canvas Preview */}
            <div className="rounded-2xl overflow-hidden border border-[var(--border)] bg-[var(--surface)] shadow-sm">
              <div
                style={previewBgStyle}
                className="relative flex items-center justify-center min-h-[260px] max-h-[60vh] p-2 overflow-hidden"
              >
                <canvas
                  ref={displayCanvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className={`max-w-full max-h-[56vh] w-auto h-auto object-contain select-none ${
                    brushMode !== 'none' && !showOriginal ? 'cursor-crosshair touch-none' : ''
                  }`}
                />

                {busy && (
                  <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2.5 p-4 text-white">
                    <Loader2 className="w-7 h-7 animate-spin text-[#E8C27A]" />
                    <div className="text-[12.5px] font-bold text-center">{statusMsg}</div>
                    <div className="w-48 h-1.5 rounded-full bg-white/25 overflow-hidden">
                      <div
                        className={`h-full rounded-full bg-[#E8C27A] transition-all ${
                          progress === null ? 'w-1/2 animate-pulse' : ''
                        }`}
                        style={progress !== null ? { width: `${progress}%` } : undefined}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Preview Controls Bar */}
              <div className="px-3 py-2 border-t border-[var(--border)] flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'checker', label: isBn ? 'স্বচ্ছ' : 'Clear', dot: 'bg-slate-400' },
                      { id: 'white', label: isBn ? 'সাদা' : 'White', dot: 'bg-white border border-slate-300' },
                      { id: 'black', label: isBn ? 'কালো' : 'Black', dot: 'bg-black' },
                      { id: 'green', label: isBn ? 'সবুজ' : 'Green', dot: 'bg-[#144530]' },
                    ] as const
                  ).map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => setPreviewBg(bg.id)}
                      className={`h-7 px-2 rounded-lg border text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        previewBg === bg.id
                          ? 'border-[#166241] bg-[#166241]/12 text-[var(--text)]'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${bg.dot}`} />
                      <span>{bg.label}</span>
                    </button>
                  ))}
                </div>

                {maskUrl && (
                  <button
                    type="button"
                    onClick={() => setShowOriginal((v) => !v)}
                    className={`h-7 px-2.5 rounded-lg border text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      showOriginal
                        ? 'bg-[#C8A355] border-[#C8A355] text-white'
                        : 'bg-[var(--bg)] border-[var(--border)] text-[var(--text)]'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>{showOriginal ? (isBn ? 'কাটআউট' : 'Cutout') : (isBn ? 'আসল' : 'Original')}</span>
                  </button>
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-[12px] text-[var(--danger)] flex items-center justify-between gap-2">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => void runRemoval(sourceUrl, engine, model, true)}
                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  {isBn ? 'আবার চেষ্টা' : 'Retry'}
                </button>
              </div>
            )}

            {/* Re-run & Edge Clean + Brush Tools */}
            <section className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-bold text-[var(--text)]">
                  {isBn ? 'ধার পরিষ্কার (হ্যালো ক্লিন)' : 'Edge Clean'}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runRemoval(sourceUrl, engine, model, true)}
                  className="h-7 px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[10.5px] font-semibold text-[#166241] dark:text-emerald-300 cursor-pointer disabled:opacity-50"
                >
                  {isBn ? 'পুনরায় AI চালান' : 'Re-run AI'}
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'none', label: isBn ? 'স্বাভাবিক' : 'Raw' },
                    { id: 'soft', label: isBn ? 'নরম' : 'Soft' },
                    { id: 'medium', label: isBn ? 'মাঝারি' : 'Medium' },
                    { id: 'tight', label: isBn ? 'টাইট' : 'Tight' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!maskUrl || busy}
                    onClick={() => void handleEdgeClean(s.id)}
                    className={`h-8 rounded-lg border text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                      edgeStrength === s.id
                        ? 'bg-[#166241] text-white border-[#166241]'
                        : 'bg-[var(--bg)] text-[var(--text-muted)] border-[var(--border)]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {/* Manual Touch-Up Brush */}
              <div className="pt-2.5 border-t border-[var(--border)]/70 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!maskUrl || busy}
                      onClick={() => setBrushMode((m) => (m === 'erase' ? 'none' : 'erase'))}
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                        brushMode === 'erase'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
                      }`}
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      <span>{isBn ? 'মুছুন' : 'Erase'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!maskUrl || busy}
                      onClick={() => setBrushMode((m) => (m === 'restore' ? 'none' : 'restore'))}
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                        brushMode === 'restore'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
                      }`}
                    >
                      <Paintbrush className="w-3.5 h-3.5" />
                      <span>{isBn ? 'ফিরান' : 'Restore'}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={undoCount === 0}
                      onClick={handleUndo}
                      className="h-8 px-2 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] inline-flex items-center gap-1 text-[11px] cursor-pointer disabled:opacity-40"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>{isBn ? 'আনডু' : 'Undo'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!maskUrl}
                      onClick={() => void handleResetMask()}
                      className="h-8 px-2 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[var(--text-muted)] inline-flex items-center gap-1 text-[11px] cursor-pointer disabled:opacity-40"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {brushMode !== 'none' && (
                  <label className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span>{isBn ? 'ব্রাশ সাইজ' : 'Brush Size'}</span>
                    <input
                      type="range"
                      min={10}
                      max={90}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="flex-1 accent-[#166241]"
                    />
                    <span className="w-7 text-right tabular-nums font-semibold text-[var(--text)]">
                      {brushSize}
                    </span>
                  </label>
                )}
              </div>
            </section>

            {/* Save & Export Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!maskUrl || busy || saving}
                onClick={() => void handleSaveTransparent()}
                className="h-11 rounded-xl bg-[#166241] hover:bg-[#1C754E] text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>{isBn ? 'স্বচ্ছ PNG সেভ' : 'Save Transparent'}</span>
              </button>
              <button
                type="button"
                disabled={!maskUrl || busy || saving}
                onClick={() => void handleSaveWhiteBg()}
                className="h-11 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4 text-[var(--primary)]" />
                <span>{isBn ? 'সাদা BG সেভ' : 'Save White BG'}</span>
              </button>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleOpenInStudio}
              className="w-full h-10 rounded-xl bg-[var(--surface)] border border-[#C8A355]/50 text-[var(--text)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#C8A355]" />
              <span>{isBn ? 'ফটো স্টুডিওতে নিয়ে ডিজাইন করুন' : 'Open in Photo Studio'}</span>
            </button>
          </>
        )}
      </main>
    </div>
  );
}
