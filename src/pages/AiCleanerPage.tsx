import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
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
  type StripMode,
  type StripResult,
} from '@/lib/metadataStripper';

interface CleanedItem {
  id: string;
  file: File;
  previewUrl: string;
  busy: boolean;
  error: string | null;
  result: StripResult | null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export default function AiCleanerPage() {
  const navigate = useNavigate();
  const { lang } = useI18n();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<StripMode>('lossless');
  const [items, setItems] = useState<CleanedItem[]>([]);
  const [dragOver, setDragOver] = useState(false);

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
                  (err as Error).message ||
                  (lang === 'bn' ? 'ফাইল পড়া যায়নি' : 'Unsupported file'),
              }
            : it,
        ),
      );
    }
  };

  const handleFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    const valid = Array.from(fileList).filter((f) =>
      /^image\/(png|jpeg|jpg|webp)$/i.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name),
    );
    if (valid.length === 0) {
      showToast(
        lang === 'bn'
          ? 'শুধু PNG, JPEG বা WebP ছবি বাছুন'
          : 'Please choose PNG, JPEG, or WebP images',
        { variant: 'error' },
      );
      return;
    }

    const activeMode = mode;
    for (const file of valid) {
      const id = `clean-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      let previewUrl = '';
      try {
        previewUrl = await readFileAsDataUrl(file);
      } catch {
        previewUrl = '';
      }
      setItems((prev) => [
        { id, file, previewUrl, busy: true, error: null, result: null },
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
      const url = await blobToDataUrl(item.result.cleanBlob);
      const ext = item.result.format === 'jpeg' ? 'jpg' : item.result.format;
      const cleanName = sanitizeCleanFilename(item.file.name, ext);
      const res = await saveOrShareDataUrl({
        dataUrl: url,
        fileName: cleanName,
        mimeType: item.result.mimeType,
        shareTitle: 'Clean Image',
        preferShare: false,
      });
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? lang === 'bn'
            ? 'ক্লিন ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Clean image ready'
          : lang === 'bn'
            ? 'ক্লিন ছবি সেভ হয়েছে ✓'
            : 'Clean image saved ✓',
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
      showToast(lang === 'bn' ? 'স্টুডিওতে খোলা যায়নি' : 'Failed to open in Studio', {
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
              aria-label={lang === 'bn' ? 'ফিরে যান' : 'Back'}
              className="w-9 h-9 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-center text-[var(--text)] hover:border-[#C8A355]/60 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[15px] font-bold flex items-center gap-1.5 truncate">
                <ShieldCheck className="w-4.5 h-4.5 text-[#166241] shrink-0" />
                <span>{lang === 'bn' ? 'AI ক্লিনার' : 'AI Cleaner'}</span>
              </h1>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {lang === 'bn'
                  ? 'লুকানো AI ট্যাগ, প্রম্পট ও EXIF মুছে ফেলুন'
                  : 'Remove hidden AI tags, prompts & EXIF'}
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
              <span>{lang === 'bn' ? 'মুছুন' : 'Clear'}</span>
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
              {lang === 'bn' ? 'লসলেস (আসল কোয়ালিটি)' : 'Lossless Binary'}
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
              {lang === 'bn' ? 'ডীপ ক্লিন (রিসেভ)' : 'Deep Clean'}
            </button>
          </div>
          <p className="text-[11.5px] text-[var(--text-muted)] leading-relaxed px-0.5">
            {mode === 'deep'
              ? lang === 'bn'
                ? 'নতুন ফ্রেশ ফাইল তৈরি করে সব C2PA, প্রম্পট, EXIF, XMP ও শেষের লুকানো বাইট সম্পূর্ণ মুছে ফেলে।'
                : 'Re-encodes fresh pixels to wipe C2PA, prompts, EXIF, XMP, and hidden trailing bytes completely.'
              : lang === 'bn'
                ? 'ছবির কোয়ালিটি বিন্দুমাত্র পরিবর্তন না করেই C2PA, প্রম্পট, EXIF, XMP ও লুকানো ডেটা সরিয়ে দেয়।'
                : 'Strips C2PA, prompts, EXIF, XMP, IPTC, and trailing hidden bytes without altering pixels.'}
          </p>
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
          className={`w-full py-9 px-4 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 cursor-pointer transition-all ${
            dragOver
              ? 'border-[#166241] bg-[#166241]/10'
              : 'border-[#C8A355]/55 bg-[var(--surface)] hover:border-[#C8A355]'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-[#166241]/12 flex items-center justify-center">
            <Upload className="w-6 h-6 text-[#166241]" />
          </div>
          <div className="text-[14px] font-semibold text-[var(--text)]">
            {lang === 'bn' ? 'ছবি বাছুন (এক বা একাধিক)' : 'Select Image(s)'}
          </div>
          <div className="text-[11.5px] text-[var(--text-muted)]">
            {lang === 'bn'
              ? 'PNG · JPEG · WebP — সাথে সাথে ক্লিন হবে'
              : 'PNG · JPEG · WebP — cleaned instantly'}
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
              {lang === 'bn'
                ? `সবগুলো ক্লিন ছবি সেভ করুন (${readyCount})`
                : `Save All Clean Images (${readyCount})`}
            </span>
          </button>
        )}

        {/* Cleaned Image Cards */}
        <div className="space-y-3">
          {items.map((item) => {
            const res = item.result;
            const formattedTags = res
              ? Array.from(
                  new Set([
                    ...res.detectedTags.map((t) => t.label),
                    ...res.removedChunks.map((c) =>
                      c.startsWith('TRAILING(')
                        ? lang === 'bn'
                          ? 'লুকানো ট্রেইলিং বাইট'
                          : 'Hidden Trailing Bytes'
                        : c === 'FRESH_PIXELS'
                          ? lang === 'bn'
                            ? 'ফ্রেশ রিসেভ'
                            : 'Fresh Pixels'
                          : c,
                    ),
                  ]),
                )
              : [];
            const savedBytes = res ? Math.max(0, res.removedBytes) : 0;

            return (
              <article
                key={item.id}
                className="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-sm space-y-3"
              >
                <div className="flex items-center gap-3">
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="w-13 h-13 rounded-xl object-cover bg-black/15 shrink-0"
                    />
                  ) : (
                    <div className="w-13 h-13 rounded-xl bg-[var(--bg)] shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[var(--text)] truncate">
                      {item.file.name}
                    </div>
                    {item.busy ? (
                      <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] mt-0.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C8A355]" />
                        <span>
                          {lang === 'bn' ? 'স্ক্যান ও ক্লিন হচ্ছে...' : 'Scanning & cleaning...'}
                        </span>
                      </div>
                    ) : res ? (
                      <div className="text-[11.5px] text-[var(--text-muted)] tabular-nums mt-0.5">
                        {formatBytesCompact(res.originalBytes)} → {formatBytesCompact(res.cleanBytes)}
                        {savedBytes > 0 ? ` (−${formatBytesCompact(savedBytes)})` : ''}
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(item.id)}
                    aria-label={lang === 'bn' ? 'সরান' : 'Remove'}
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

                {res && (
                  <>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div
                        className={`flex items-center gap-1.5 text-[12px] font-semibold ${
                          res.verifiedClean ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {res.verifiedClean
                            ? lang === 'bn'
                              ? '১০০% পরিষ্কার যাচাইকৃত'
                              : '100% Verified Clean'
                            : lang === 'bn'
                              ? `${res.remainingChunks}টি চাঙ্ক বাকি — ডীপ ক্লিন চালান`
                              : `${res.remainingChunks} left — run Deep Clean`}
                        </span>
                      </div>
                      <span className="text-[10.5px] font-medium text-[var(--text-muted)]">
                        {res.mode === 'deep'
                          ? lang === 'bn' ? 'ডীপ ক্লিন' : 'Deep'
                          : lang === 'bn' ? 'লসলেস' : 'Lossless'}
                      </span>
                    </div>

                    <div className="text-[11.5px] text-[var(--text-soft)]">
                      {res.removedChunks.length > 0
                        ? lang === 'bn'
                          ? `${res.removedChunks.length}টি মেটাডেটা/AI ট্যাগ সরানো হয়েছে`
                          : `Removed ${res.removedChunks.length} metadata/AI tag(s)`
                        : lang === 'bn'
                          ? 'কোনো লুকানো AI বা মেটাডেটা ট্যাগ পাওয়া যায়নি'
                          : 'No hidden AI or metadata tags found'}
                    </div>

                    {formattedTags.length > 0 && (
                      <div className="text-[11px] text-[var(--text-muted)] bg-[var(--bg)] rounded-xl p-2.5 border border-[var(--border)] leading-relaxed max-h-24 overflow-y-auto">
                        {formattedTags.join(' · ')}
                      </div>
                    )}

                    {!res.verifiedClean && res.mode === 'lossless' && (
                      <button
                        type="button"
                        onClick={() => handleRerunDeep(item)}
                        className="w-full h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold text-[12px] cursor-pointer"
                      >
                        {lang === 'bn'
                          ? 'ডীপ ক্লিন চালিয়ে সম্পূর্ণ পরিষ্কার করুন'
                          : 'Run Deep Clean Now'}
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDownloadOne(item)}
                        className="h-10 rounded-xl bg-[#166241] hover:bg-[#1C754E] text-white font-semibold text-[12px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>{lang === 'bn' ? 'ক্লিন সেভ' : 'Save Clean'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenInStudio(item)}
                        className="h-10 rounded-xl bg-[var(--bg)] hover:border-[#C8A355]/60 border border-[var(--border)] text-[var(--text)] font-medium text-[12px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#C8A355]" />
                        <span>{lang === 'bn' ? 'স্টুডিওতে নিন' : 'Open in Studio'}</span>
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
