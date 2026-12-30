import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  Info,
  Loader2,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import { triggerHaptic } from '@/lib/haptics';
import { saveOrShareDataUrl } from '@/lib/native';
import { setStudioLaunchPayload } from '@/lib/studioBridge';
import {
  blobToDataUrl,
  formatBytesCompact,
  sanitizeCleanFilename,
  stripAiMetadataDeep,
  stripAiMetadataLossless,
  type AiVerdictKind,
  type StripMode,
  type StripResult,
} from '@/lib/metadataStripper';

import {
  computeSafeCanvasSize,
  createFastThumbnailDataUrl,
  releaseCanvasMemory,
} from '@/lib/imageMemory';

interface CleanedItem {
  id: string;
  file: File;
  previewUrl: string;
  busy: boolean;
  error: string | null;
  result: StripResult | null;
  expanded: boolean;
}

function getVerdictMeta(verdict: AiVerdictKind, isBn: boolean) {
  switch (verdict) {
    case 'confirmed_ai':
      return {
        title: isBn ? 'AI দিয়ে তৈরি প্রমাণ পাওয়া গেছে' : 'AI-Generated Evidence Found',
        badge: isBn ? 'AI শনাক্ত হয়েছে' : 'AI Detected',
        boxClass: 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-300',
        badgeClass: 'bg-rose-600 text-white',
        Icon: ShieldAlert,
      };
    case 'possible_ai':
      return {
        title: isBn ? 'AI বা এডিটের সন্দেহজনক ইঙ্গিত আছে' : 'Possible AI / Edited Hints',
        badge: isBn ? 'সন্দেহজনক' : 'Possible AI',
        boxClass: 'bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-300',
        badgeClass: 'bg-amber-500 text-white',
        Icon: AlertTriangle,
      };
    case 'likely_camera':
      return {
        title: isBn ? 'আসল ক্যামেরা/ফোনের ছবি মনে হচ্ছে' : 'Likely Real Camera Photo',
        badge: isBn ? 'ক্যামেরা ছবি' : 'Camera Photo',
        boxClass: 'bg-sky-500/10 border-sky-500/35 text-sky-800 dark:text-sky-300',
        badgeClass: 'bg-sky-600 text-white',
        Icon: Camera,
      };
    default:
      return {
        title: isBn ? 'কোনো AI প্রমাণ পাওয়া যায়নি' : 'No AI Markers Found',
        badge: isBn ? 'কোনো চিহ্ন নেই' : 'No Markers',
        boxClass: 'bg-emerald-500/10 border-emerald-500/35 text-emerald-800 dark:text-emerald-300',
        badgeClass: 'bg-emerald-600 text-white',
        Icon: CheckCircle2,
      };
  }
}

function formatExifLabel(key: string, isBn: boolean): string {
  const map: Record<string, [string, string]> = {
    make: ['ক্যামেরা / ব্র্যান্ড', 'Brand / Make'],
    model: ['ডিভাইস মডেল', 'Device Model'],
    software: ['সফটওয়্যার / অ্যাপ', 'Software'],
    dateTime: ['তারিখ ও সময়', 'Date / Time'],
    artist: ['শিল্পী / লেখক', 'Artist'],
    copyright: ['কপিরাইট', 'Copyright'],
    description: ['বর্ণনা', 'Description'],
    userComment: ['ইউজার কমেন্ট', 'User Comment'],
    exposureTime: ['শাটার স্পিড', 'Shutter'],
    fNumber: ['অ্যাপারচার', 'Aperture'],
    iso: ['ISO', 'ISO'],
    focalLength: ['ফোকাল লেন্থ', 'Focal Length'],
    orientation: ['ওরিয়েন্টেশন', 'Orientation'],
  };
  const pair = map[key];
  if (!pair) return key;
  return isBn ? pair[0] : pair[1];
}

export default function AiCleanerPage() {
  const navigate = useNavigate();
  const { lang } = useI18n();
  const isBn = lang === 'bn';
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<StripMode>('lossless');
  const [items, setItems] = useState<CleanedItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [batchWatermark, setBatchWatermark] = useState(false);
  const [watermarkText, setWatermarkText] = useState('SheVeils');
  const [watermarkStyle, setWatermarkStyle] = useState<'corner' | 'diagonal'>('corner');

  const applyWatermarkToDataUrl = (dataUrl: string, mimeType: string): Promise<string> => {
    const label = watermarkText.trim() || 'SheVeils';
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const { width, height } = computeSafeCanvasSize(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          2400,
        );
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          releaseCanvasMemory(canvas);
          resolve(dataUrl);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        const minSide = Math.min(canvas.width, canvas.height);
        ctx.save();
        if (watermarkStyle === 'diagonal') {
          const fontSize = Math.max(18, Math.round(minSide * 0.055));
          ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
          ctx.lineWidth = Math.max(1, fontSize * 0.04);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate(-Math.PI / 6);
          const stepX = Math.max(fontSize * 6, 220);
          const stepY = Math.max(fontSize * 4, 150);
          for (let y = -canvas.height; y <= canvas.height; y += stepY) {
            for (let x = -canvas.width; x <= canvas.width; x += stepX) {
              ctx.strokeText(label, x, y);
              ctx.fillText(label, x, y);
            }
          }
        } else {
          const fontSize = Math.max(16, Math.round(minSide * 0.04));
          const pad = Math.round(minSide * 0.035);
          ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
          ctx.shadowBlur = Math.max(4, Math.round(fontSize * 0.25));
          ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.fillText(label, canvas.width - pad, canvas.height - pad);
        }
        ctx.restore();
        const encoded = canvas.toDataURL(mimeType || 'image/jpeg', 0.94);
        releaseCanvasMemory(canvas);
        resolve(encoded);
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  };

  const processItem = async (id: string, file: File, targetMode: StripMode) => {
    try {
      const result =
        targetMode === 'deep'
          ? await stripAiMetadataDeep(file)
          : await stripAiMetadataLossless(file);
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, busy: false, error: null, result } : it)),
      );
      triggerHaptic('success');
    } catch (err) {
      setItems((prev) =>
        prev.map((it) =>
          it.id === id
            ? {
                ...it,
                busy: false,
                error:
                  (err as Error).message || (isBn ? 'ফাইল পড়া যায়নি' : 'Unsupported file'),
              }
            : it,
        ),
      );
    }
  };

  const handleFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    const valid = Array.from(fileList).filter(
      (f) => /^image\/(png|jpeg|jpg|webp)$/i.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name),
    );
    if (valid.length === 0) {
      showToast(
        isBn
          ? 'শুধু PNG, JPEG বা WebP ছবি বাছুন'
          : 'Please choose PNG, JPEG, or WebP images',
        { variant: 'error' },
      );
      return;
    }

    const activeMode = mode;
    const autoExpand = valid.length === 1 && items.length === 0;
    for (const file of valid) {
      const id = `clean-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      let previewUrl = '';
      try {
        previewUrl = await createFastThumbnailDataUrl(file, 240, 0.78);
      } catch {
        previewUrl = '';
      }
      setItems((prev) => [
        { id, file, previewUrl, busy: true, error: null, result: null, expanded: autoExpand || valid.length === 1 },
        ...prev,
      ]);
      void processItem(id, file, activeMode);
    }
  };

  const handleModeSwitch = (nextMode: StripMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    triggerHaptic('light');
    if (items.length > 0) {
      setItems((prev) => prev.map((it) => ({ ...it, busy: true, error: null, result: null })));
      for (const it of items) {
        void processItem(it.id, it.file, nextMode);
      }
    }
  };

  const handleToggleExpand = (id: string) => {
    triggerHaptic('light');
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, expanded: !it.expanded } : it)));
  };

  const handleRerunDeep = (item: CleanedItem) => {
    setItems((prev) =>
      prev.map((it) => (it.id === item.id ? { ...it, busy: true, error: null, result: null } : it)),
    );
    void processItem(item.id, item.file, 'deep');
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    triggerHaptic('light');
  };

  const handleDownloadOne = async (item: CleanedItem) => {
    if (!item.result) return;
    try {
      let url = await blobToDataUrl(item.result.cleanBlob);
      if (batchWatermark) {
        url = await applyWatermarkToDataUrl(url, item.result.mimeType);
      }
      const ext = item.result.format === 'jpeg' ? 'jpg' : item.result.format;
      const baseName = sanitizeCleanFilename(item.file.name, ext);
      const cleanName = batchWatermark ? baseName.replace(/(\.[^.]+)$/, '_wm$1') : baseName;
      const res = await saveOrShareDataUrl({
        dataUrl: url,
        fileName: cleanName,
        mimeType: item.result.mimeType,
        shareTitle: batchWatermark ? 'Watermarked Clean Image' : 'Clean Image',
        preferShare: false,
      });
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? isBn
            ? 'ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Image ready'
          : isBn
            ? batchWatermark ? 'ওয়াটারমার্কসহ ক্লিন ছবি সেভ হয়েছে ✓' : 'ক্লিন ছবি সেভ হয়েছে ✓'
            : batchWatermark ? 'Watermarked clean image saved ✓' : 'Clean image saved ✓',
      );
    } catch (err) {
      showToast((err as Error).message || 'Download failed', { variant: 'error' });
    }
  };

  const handleDownloadAll = async () => {
    const ready = items.filter((it) => it.result);
    for (const item of ready) {
      await handleDownloadOne(item);
    }
  };

  const handleOpenInStudio = async (item: CleanedItem) => {
    if (!item.result) return;
    try {
      const url = await blobToDataUrl(item.result.cleanBlob);
      setStudioLaunchPayload({
        initialImageUrl: url,
        initialTitle: item.file.name.replace(/\.[^.]+$/, ''),
        initialTab: 'image',
        returnTo: '/ai-cleaner',
      });
      navigate('/studio');
    } catch {
      showToast(isBn ? 'স্টুডিওতে খোলা যায়নি' : 'Failed to open in Studio', {
        variant: 'error',
      });
    }
  };

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  const readyCount = items.filter((it) => Boolean(it.result)).length;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Focused, Minimal Top Header */}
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
                <ShieldCheck className="w-4.5 h-4.5 text-[#166241] shrink-0" />
                <span>{isBn ? 'AI ক্লিনার ও ডিটেক্টর' : 'AI Cleaner & Inspector'}</span>
              </h1>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {isBn
                  ? 'ছবিটি AI কিনা পরীক্ষা করুন ও সব গোপন ডাটা মুছে ফেলুন'
                  : 'Inspect AI evidence & strip all hidden metadata'}
              </p>
            </div>
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setItems([])}
              className="h-8 px-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--danger)] flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isBn ? 'মুছুন' : 'Clear'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Centered Standalone Workspace */}
      <main className="flex-1 w-full max-w-xl mx-auto px-4 py-5 space-y-4">
        {/* Clean Mode Switch */}
        <section className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2.5 shadow-sm">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => handleModeSwitch('lossless')}
              className={`h-9 rounded-lg text-[12px] font-semibold cursor-pointer transition-all ${
                mode === 'lossless'
                  ? 'bg-[#2D70E8] text-white shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {isBn ? 'লসলেস (আসল কোয়ালিটি)' : 'Lossless Binary'}
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('deep')}
              className={`h-9 rounded-lg text-[12px] font-semibold cursor-pointer transition-all ${
                mode === 'deep'
                  ? 'bg-[#166241] text-white shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {isBn ? 'ডীপ ক্লিন (রিসেভ)' : 'Deep Clean'}
            </button>
          </div>
          <p className="text-[11.5px] text-[var(--text-muted)] leading-relaxed px-0.5">
            {mode === 'deep'
              ? isBn
                ? 'আগে সব গোপন ডাটা ও AI প্রমাণ রিপোর্ট দেখাবে, তারপর নতুন ফ্রেশ ফাইল তৈরি করে সব C2PA, প্রম্পট, EXIF, GPS ও শেষের লুকানো বাইট মুছে ফেলবে।'
                : 'Inspects all hidden data first, then re-encodes fresh pixels to wipe C2PA, prompts, EXIF, GPS, and trailing bytes.'
              : isBn
                ? 'ছবিটি AI কিনা ও ভেতরে কী কী গোপন ডাটা ছিল তা বিস্তারিত দেখিয়ে কোয়ালিটি না কমিয়েই সব ট্যাগ সরিয়ে দেবে।'
                : 'Inspects AI evidence and all hidden metadata, then strips every tag losslessly without changing pixels.'}
          </p>

          {/* Optional Batch Watermark Stamp */}
          <div className="pt-2.5 border-t border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[var(--text)]">
                {isBn ? 'ব্যাচ ওয়াটারমার্ক (সেভ করার সময়)' : 'Batch Watermark on Export'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={batchWatermark}
                onClick={() => setBatchWatermark((v) => !v)}
                className={`w-10 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                  batchWatermark ? 'bg-[#166241]' : 'bg-[var(--border)]'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                    batchWatermark ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            {batchWatermark && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={watermarkText}
                  onChange={(e) => setWatermarkText(e.target.value)}
                  placeholder="SheVeils"
                  className="h-9 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                  <button
                    type="button"
                    onClick={() => setWatermarkStyle('corner')}
                    className={`rounded-lg text-[11px] font-bold cursor-pointer ${
                      watermarkStyle === 'corner' ? 'bg-[#166241] text-white' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {isBn ? 'কর্নার' : 'Corner'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWatermarkStyle('diagonal')}
                    className={`rounded-lg text-[11px] font-bold cursor-pointer ${
                      watermarkStyle === 'diagonal' ? 'bg-[#166241] text-white' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {isBn ? 'ডায়াগোনাল' : 'Diagonal'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Big Inviting Upload / Drop Zone */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={`w-full py-8 px-4 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 cursor-pointer transition-all ${
            dragOver
              ? 'border-[#166241] bg-[#166241]/10'
              : 'border-[#C8A355]/55 bg-[var(--surface)] hover:border-[#C8A355]'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-[#166241]/12 flex items-center justify-center">
            <Upload className="w-6 h-6 text-[#166241]" />
          </div>
          <div className="text-[14px] font-semibold text-[var(--text)]">
            {isBn ? 'ছবি বাছুন (এক বা একাধিক)' : 'Select Image(s)'}
          </div>
          <div className="text-[11.5px] text-[var(--text-muted)]">
            {isBn
              ? 'PNG · JPEG · WebP — স্ক্যান, বিস্তারিত রিপোর্ট ও ক্লিন সাথে সাথে হবে'
              : 'PNG · JPEG · WebP — scan, full report & clean instantly'}
          </div>
        </button>

        {/* Batch Download Bar */}
        {readyCount > 1 && (
          <button
            type="button"
            onClick={() => void handleDownloadAll()}
            className="w-full h-11 rounded-xl bg-[#166241] hover:bg-[#1C754E] text-white font-semibold text-[13px] flex items-center justify-center gap-2 cursor-pointer shadow-sm"
          >
            <Download className="w-4 h-4" />
            <span>
              {isBn
                ? `সবগুলো ক্লিন ছবি সেভ করুন (${readyCount})`
                : `Save All Clean Images (${readyCount})`}
            </span>
          </button>
        )}

        {/* Cleaned Image Cards with Full Forensic Report */}
        <div className="space-y-3.5">
          {items.map((item) => {
            const res = item.result;
            const rpt = res?.report;
            const verdictMeta = rpt ? getVerdictMeta(rpt.verdict, isBn) : null;
            const savedBytes = res ? Math.max(0, res.removedBytes) : 0;

            const exifRows = rpt
              ? Object.entries(rpt.exif).filter(
                  ([k, v]) => k !== 'gps' && typeof v === 'string' && v.trim().length > 0,
                ) as Array<[string, string]>
              : [];

            const xmpRows = rpt
              ? ([
                  [isBn ? 'ক্রিয়েটর টুল' : 'Creator Tool', rpt.xmp.creatorTool],
                  [isBn ? 'ডিজিটাল সোর্স টাইপ' : 'Digital Source Type', rpt.xmp.digitalSourceType],
                  [isBn ? 'ক্লেইম জেনারেটর' : 'Claim Generator', rpt.xmp.claimGenerator],
                  [isBn ? 'সফটওয়্যার এজেন্ট' : 'Software Agent', rpt.xmp.softwareAgent],
                  [isBn ? 'ক্রেডিট' : 'Credit', rpt.xmp.credit],
                  [isBn ? 'তৈরির তারিখ' : 'Create Date', rpt.xmp.createDate],
                  [isBn ? 'পরিবর্তনের তারিখ' : 'Modify Date', rpt.xmp.modifyDate],
                  [isBn ? 'বর্ণনা' : 'Description', rpt.xmp.description],
                ].filter(([, val]) => Boolean(val)) as Array<[string, string]>)
              : [];

            const aiSignalCount = rpt
              ? (rpt.c2pa.present ? 1 : 0) +
                rpt.c2pa.digitalSourceTypes.length +
                rpt.detectedTools.filter((t) => !/Editor/i.test(t)).length +
                rpt.textEntries.filter((e) => e.isAiRelated).length
              : 0;

            return (
              <article
                key={item.id}
                className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-3"
              >
                {/* Header Row: Thumbnail + Name + Dimensions + Size */}
                <div className="flex items-center gap-3">
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="w-14 h-14 rounded-xl object-cover bg-black/15 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-[var(--bg)] shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-bold text-[var(--text)] truncate">
                      {item.file.name}
                    </div>
                    {item.busy ? (
                      <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] mt-0.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C8A355]" />
                        <span>
                          {isBn ? 'বিস্তারিত স্ক্যান ও ক্লিন হচ্ছে...' : 'Scanning & cleaning...'}
                        </span>
                      </div>
                    ) : res ? (
                      <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5 space-y-0.5">
                        <div>
                          {res.format.toUpperCase()}
                          {rpt?.width && rpt?.height ? ` · ${rpt.width}×${rpt.height}px` : ''}
                          {rpt?.hasIccProfile ? (isBn ? ' · ICC কালার সংরক্ষিত' : ' · ICC kept') : ''}
                        </div>
                        <div>
                          {formatBytesCompact(res.originalBytes)} → {formatBytesCompact(res.cleanBytes)}
                          {savedBytes > 0 ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              {' '}
                              (−{formatBytesCompact(savedBytes)})
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(item.id)}
                    aria-label={isBn ? 'সরান' : 'Remove'}
                    className="w-8 h-8 rounded-lg bg-[var(--bg)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {item.error && (
                  <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-[12px] text-[var(--danger)]">
                    {item.error}
                  </div>
                )}

                {res && rpt && verdictMeta && (
                  <>
                    {/* Clear AI Verdict Card */}
                    <div className={`p-3 rounded-xl border space-y-1.5 ${verdictMeta.boxClass}`}>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 text-[13px] font-bold">
                          <verdictMeta.Icon className="w-4 h-4 shrink-0" />
                          <span>{verdictMeta.title}</span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${verdictMeta.badgeClass}`}
                        >
                          {verdictMeta.badge}
                        </span>
                      </div>

                      {rpt.reasons.length > 0 && (
                        <ul className="space-y-1 pt-0.5">
                          {rpt.reasons.map((reason, idx) => (
                            <li
                              key={idx}
                              className="text-[11.5px] leading-snug flex items-start gap-1.5 opacity-95"
                            >
                              <span className="mt-1.5 w-1 h-1 rounded-full bg-current shrink-0" />
                              <span>{isBn ? reason.bn : reason.en}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* 4 Compact Summary Counters */}
                    <div className="grid grid-cols-4 gap-1.5">
                      <div className="p-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-center">
                        <div className="text-[14px] font-extrabold text-[var(--text)] tabular-nums">
                          {res.removedChunks.filter((c) => c !== 'FRESH_PIXELS').length}
                        </div>
                        <div className="text-[9.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                          {isBn ? 'ব্লক সরানো' : 'Chunks'}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-center">
                        <div
                          className={`text-[14px] font-extrabold tabular-nums ${
                            aiSignalCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--text)]'
                          }`}
                        >
                          {aiSignalCount}
                        </div>
                        <div className="text-[9.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                          {isBn ? 'AI সিগন্যাল' : 'AI Signals'}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-center">
                        <div className="text-[14px] font-extrabold text-[var(--text)] tabular-nums">
                          {exifRows.length}
                        </div>
                        <div className="text-[9.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                          {isBn ? 'EXIF তথ্য' : 'EXIF Fields'}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-center">
                        <div
                          className={`text-[14px] font-extrabold tabular-nums ${
                            rpt.hasGps ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text)]'
                          }`}
                        >
                          {rpt.hasGps ? (isBn ? 'ছিল' : 'YES') : isBn ? 'নেই' : 'NO'}
                        </div>
                        <div className="text-[9.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                          {isBn ? 'GPS লোকেশন' : 'GPS Data'}
                        </div>
                      </div>
                    </div>

                    {/* Expand / Collapse Detailed Hidden Data Breakdown */}
                    <button
                      type="button"
                      onClick={() => handleToggleExpand(item.id)}
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between text-[12px] font-semibold text-[var(--text)] hover:border-[#C8A355]/50 cursor-pointer"
                    >
                      <span>
                        {isBn
                          ? 'বিস্তারিত গোপন ডাটা রিপোর্ট দেখুন'
                          : 'View Detailed Hidden Data Report'}
                      </span>
                      {item.expanded ? (
                        <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
                      )}
                    </button>

                    {item.expanded && (
                      <div className="space-y-2.5 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-[11.5px]">
                        {/* 1. AI & C2PA Details */}
                        {(rpt.c2pa.present ||
                          rpt.detectedTools.length > 0 ||
                          xmpRows.length > 0 ||
                          rpt.filenameHint) && (
                          <div className="space-y-1.5">
                            <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                              <Bot className="w-3.5 h-3.5 text-rose-500" />
                              <span>{isBn ? 'AI ও C2PA বিবরণ' : 'AI & C2PA Details'}</span>
                            </div>
                            <div className="space-y-1 pl-5">
                              {rpt.detectedTools.length > 0 && (
                                <div className="text-[var(--text-soft)]">
                                  <strong className="text-[var(--text)]">
                                    {isBn ? 'শনাক্তকৃত টুল/অ্যাপ: ' : 'Detected Tool: '}
                                  </strong>
                                  {rpt.detectedTools.join(', ')}
                                </div>
                              )}
                              {rpt.filenameHint && (
                                <div className="text-[var(--text-soft)]">
                                  <strong className="text-[var(--text)]">
                                    {isBn ? 'ফাইল নামের ইঙ্গিত: ' : 'Filename Hint: '}
                                  </strong>
                                  {rpt.filenameHint}
                                </div>
                              )}
                              {rpt.c2pa.present && (
                                <div className="text-[var(--text-soft)]">
                                  <strong className="text-[var(--text)]">C2PA Container: </strong>
                                  {rpt.c2pa.sources.join(', ')}
                                </div>
                              )}
                              {rpt.c2pa.claimGenerators.length > 0 && (
                                <div className="text-[var(--text-soft)]">
                                  <strong className="text-[var(--text)]">Claim Generator: </strong>
                                  {rpt.c2pa.claimGenerators.join(', ')}
                                </div>
                              )}
                              {rpt.c2pa.softwareAgents.length > 0 && (
                                <div className="text-[var(--text-soft)]">
                                  <strong className="text-[var(--text)]">Software Agent: </strong>
                                  {rpt.c2pa.softwareAgents.join(', ')}
                                </div>
                              )}
                              {rpt.c2pa.digitalSourceTypes.length > 0 && (
                                <div className="text-[var(--text-soft)]">
                                  <strong className="text-[var(--text)]">DigitalSourceType: </strong>
                                  {rpt.c2pa.digitalSourceTypes.join(', ')}
                                </div>
                              )}
                              {rpt.c2pa.actions.length > 0 && (
                                <div className="text-[var(--text-soft)]">
                                  <strong className="text-[var(--text)]">C2PA Actions: </strong>
                                  {rpt.c2pa.actions.join(', ')}
                                </div>
                              )}
                              {xmpRows.map(([label, val]) => (
                                <div key={label} className="text-[var(--text-soft)] break-words">
                                  <strong className="text-[var(--text)]">{label}: </strong>
                                  {val}
                                </div>
                              ))}
                              {rpt.xmp.actions.length > 0 && (
                                <div className="text-[var(--text-soft)]">
                                  <strong className="text-[var(--text)]">
                                    {isBn ? 'XMP এডিট অ্যাকশন: ' : 'XMP Actions: '}
                                  </strong>
                                  {rpt.xmp.actions.join(', ')}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* 2. Camera / Device EXIF & GPS */}
                        {(exifRows.length > 0 || rpt.exif.gps) && (
                          <div className="space-y-1.5 pt-2 border-t border-[var(--border)]/70">
                            <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                              <Camera className="w-3.5 h-3.5 text-sky-500" />
                              <span>
                                {isBn ? 'ক্যামেরা, ডিভাইস ও সময় (EXIF)' : 'Camera, Device & EXIF'}
                              </span>
                            </div>
                            <div className="space-y-1 pl-5">
                              {exifRows.map(([k, v]) => (
                                <div key={k} className="text-[var(--text-soft)] break-words">
                                  <strong className="text-[var(--text)]">
                                    {formatExifLabel(k, isBn)}:{' '}
                                  </strong>
                                  {v}
                                </div>
                              ))}
                              {rpt.exif.gps && (
                                <div className="flex items-start gap-1 text-amber-700 dark:text-amber-300 font-semibold">
                                  <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                  <span>
                                    {isBn ? 'গোপন GPS লোকেশন (মুছে ফেলা হয়েছে): ' : 'Hidden GPS (Removed): '}
                                    {rpt.exif.gps.formatted}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* 3. Hidden Text / Prompts / Comments */}
                        {rpt.textEntries.length > 0 && (
                          <div className="space-y-1.5 pt-2 border-t border-[var(--border)]/70">
                            <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                              <FileCode2 className="w-3.5 h-3.5 text-[#C8A355]" />
                              <span>
                                {isBn ? 'লুকানো টেক্সট ও প্রম্পট' : 'Hidden Text & Prompts'}
                              </span>
                            </div>
                            <div className="space-y-1.5 pl-5">
                              {rpt.textEntries.map((entry, idx) => (
                                <div
                                  key={idx}
                                  className={`p-2 rounded-lg border text-[11px] leading-relaxed break-words ${
                                    entry.isAiRelated
                                      ? 'bg-rose-500/8 border-rose-500/30 text-[var(--text)]'
                                      : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-soft)]'
                                  }`}
                                >
                                  <div className="font-bold text-[10.5px] text-[var(--text)] mb-0.5">
                                    {entry.source} · {entry.keyword}
                                    {entry.isAiRelated ? (isBn ? ' (AI প্রম্পট)' : ' (AI Prompt)') : ''}
                                  </div>
                                  <div className="font-mono text-[10.5px] break-all">
                                    {entry.value}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* 4. Removed Binary Chunks Table */}
                        {rpt.chunkDetails.length > 0 && (
                          <div className="space-y-1.5 pt-2 border-t border-[var(--border)]/70">
                            <div className="font-bold text-[var(--text)]">
                              {isBn ? 'সরানো বাইনারি ব্লক / সেগমেন্ট' : 'Removed Binary Chunks'}
                            </div>
                            <div className="space-y-1">
                              {rpt.chunkDetails.map((ch, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[10.5px]"
                                >
                                  <div className="min-w-0">
                                    <span className="font-bold text-[var(--text)]">{ch.name}</span>
                                    {ch.summary ? (
                                      <span className="text-[var(--text-muted)]"> — {ch.summary}</span>
                                    ) : null}
                                  </div>
                                  <span className="tabular-nums font-semibold text-[var(--text-muted)] shrink-0">
                                    {formatBytesCompact(ch.sizeBytes)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Clean file note */}
                        {rpt.chunkDetails.length === 0 &&
                          exifRows.length === 0 &&
                          !rpt.exif.gps &&
                          rpt.textEntries.length === 0 && (
                            <div className="text-[var(--text-soft)] leading-relaxed">
                              {isBn
                                ? 'এই ছবির ফাইলের ভেতরে কোনো লুকানো EXIF, GPS, XMP, C2PA, প্রম্পট বা কমেন্ট পাওয়া যায়নি।'
                                : 'No hidden EXIF, GPS, XMP, C2PA, prompt, or comment chunks were found in this file.'}
                            </div>
                          )}

                        {/* Honest Limitation Note */}
                        <div className="flex items-start gap-1.5 pt-2 border-t border-[var(--border)]/70 text-[10.5px] text-[var(--text-muted)] leading-relaxed">
                          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          <span>
                            {isBn
                              ? 'নোট: কোনো AI ছবি WhatsApp, Facebook বা স্ক্রিনশট হয়ে আসলে তার ফাইল হেডারের মেটাডেটা আগেই মুছে যেতে পারে। এছাড়া SynthID-এর মতো অদৃশ্য পিক্সেল ওয়াটারমার্ক ফাইল হেডারে থাকে না, তাই কোনো চিহ্ন না পেলে নিশ্চিতভাবে "মানুষের তোলা" বলা যায় না।'
                              : 'Note: Social apps (WhatsApp/Facebook) and screenshots strip file metadata automatically. Invisible pixel watermarks like SynthID are not stored in file headers, so "no markers" cannot guarantee a photo is non-AI.'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Post-Clean Verification Status */}
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                      <div
                        className={`flex items-center gap-1.5 text-[12px] font-semibold ${
                          res.verifiedClean
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {res.verifiedClean
                            ? isBn
                              ? '১০০% পরিষ্কার যাচাইকৃত'
                              : '100% Verified Clean'
                            : isBn
                              ? `${res.remainingChunks}টি চাঙ্ক বাকি — ডীপ ক্লিন চালান`
                              : `${res.remainingChunks} left — run Deep Clean`}
                        </span>
                      </div>
                      <span className="text-[10.5px] font-medium text-[var(--text-muted)]">
                        {res.mode === 'deep'
                          ? isBn
                            ? 'ডীপ ক্লিন (রিসেভ)'
                            : 'Deep Clean'
                          : isBn
                            ? 'লসলেস'
                            : 'Lossless'}
                      </span>
                    </div>

                    {!res.verifiedClean && res.mode === 'lossless' && (
                      <button
                        type="button"
                        onClick={() => handleRerunDeep(item)}
                        className="w-full h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold text-[12px] cursor-pointer"
                      >
                        {isBn
                          ? 'ডীপ ক্লিন চালিয়ে সম্পূর্ণ পরিষ্কার করুন'
                          : 'Run Deep Clean Now'}
                      </button>
                    )}

                    {/* Action Buttons */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDownloadOne(item)}
                        className="h-10 rounded-xl bg-[#166241] hover:bg-[#1C754E] text-white font-semibold text-[12px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>{isBn ? 'ক্লিন সেভ' : 'Save Clean'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenInStudio(item)}
                        className="h-10 rounded-xl bg-[var(--bg)] hover:border-[#C8A355]/60 border border-[var(--border)] text-[var(--text)] font-medium text-[12px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#C8A355]" />
                        <span>{isBn ? 'স্টুডিওতে নিন' : 'Open in Studio'}</span>
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      </main>
    </div>
  );
}
