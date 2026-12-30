import React, { useRef } from 'react';
import { Download, Printer, Share2, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import {
  hasNativePrintBridge,
  isEmbeddedIframe,
  printOrdersHtmlDirect,
} from '@/lib/printOrders';
import { isNativeApp } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import { useToast } from '@/hooks/useToast';

interface NativePrintPreviewModalProps {
  html: string;
  onClose: () => void;
  onShareFallback: () => Promise<void>;
}

const NativePrintPreviewModal: React.FC<NativePrintPreviewModalProps> = ({
  html,
  onClose,
  onShareFallback,
}) => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const native = isNativeApp();
  const missingNativeBridge = native && !hasNativePrintBridge();
  const embeddedPreview = !native && isEmbeddedIframe();

  const handlePrintNow = () => {
    triggerHaptic('light');
    if (missingNativeBridge) {
      void onShareFallback();
      return;
    }

    if (native && hasNativePrintBridge()) {
      const ok = printOrdersHtmlDirect(
        html,
        `SheVeils-Orders-${new Date().toISOString().slice(0, 10)}`,
        (msg) =>
          showToast(msg || (lang === 'bn' ? 'প্রিন্ট করা যায়নি' : 'Print failed'), {
            variant: 'error',
          }),
      );
      if (!ok) {
        showToast(
          lang === 'bn'
            ? 'সরাসরি প্রিন্ট চালু করা যায়নি — শেয়ার বাটন ব্যবহার করুন।'
            : 'Could not start direct print — please use Share instead.',
          { variant: 'error' },
        );
      }
      return;
    }

    // On Web / Preview iframe, print directly from the already-rendered visible iframe to keep user gesture
    const previewWin = iframeRef.current?.contentWindow;
    if (previewWin) {
      let opened = false;
      const markOpened = () => {
        opened = true;
      };
      try {
        previewWin.addEventListener('beforeprint', markOpened, { once: true });
        previewWin.focus();
        previewWin.print();
        if (embeddedPreview) {
          window.setTimeout(() => {
            try {
              previewWin.removeEventListener('beforeprint', markOpened);
            } catch {
              // ignore
            }
            if (!opened && document.visibilityState === 'visible') {
              showToast(
                lang === 'bn'
                  ? 'এই প্রিভিউ উইন্ডোতে প্রিন্ট ডায়ালগ ব্লক থাকতে পারে — "ডাউনলোড (HTML)" দিয়ে ব্রাউজারে খুলে প্রিন্ট করুন।'
                  : 'This preview frame may block print dialogs — use "Download (HTML)" and print from your browser.',
                { variant: 'info' },
              );
            }
          }, 600);
        }
        return;
      } catch {
        // Fall through to hidden iframe helper
      }
    }

    const ok = printOrdersHtmlDirect(
      html,
      `SheVeils-Orders-${new Date().toISOString().slice(0, 10)}`,
      (msg) =>
        showToast(msg || (lang === 'bn' ? 'প্রিন্ট করা যায়নি' : 'Print failed'), {
          variant: 'error',
        }),
    );
    if (!ok) {
      showToast(
        lang === 'bn'
          ? 'প্রিন্ট চালু করা যায়নি — ডাউনলোড বাটন ব্যবহার করুন।'
          : 'Could not start print — please use Download instead.',
        { variant: 'error' },
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl h-[86vh] glass-modal rounded-3xl p-4 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[var(--text)]">
            {lang === 'bn' ? 'অর্ডার রিপোর্ট প্রিভিউ (A4)' : 'Order Report Preview (A4)'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] cursor-pointer tactile"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {missingNativeBridge && (
          <div className="px-3 py-2 rounded-2xl bg-amber-500/12 border border-amber-500/25 text-[11px] font-semibold text-amber-800 dark:text-amber-200 leading-relaxed">
            {lang === 'bn'
              ? 'এই অ্যাপ ভার্সনে সরাসরি প্রিন্ট ব্রিজ পাওয়া যায়নি। নিচের বাটন থেকে শেয়ার করে Chrome বা প্রিন্টার অ্যাপে খুলে প্রিন্ট/Save PDF করুন (অথবা নতুন APK আপডেট ইনস্টল করুন)।'
              : 'Direct print bridge is unavailable in this APK build. Tap below to share the report to Chrome or a print app to print/save PDF (or install the latest APK update).'}
          </div>
        )}

        {embeddedPreview && (
          <div className="px-3 py-2 rounded-2xl bg-sky-500/10 border border-sky-500/25 text-[11px] font-semibold text-sky-900 dark:text-sky-200 leading-relaxed">
            {lang === 'bn'
              ? 'প্রিভিউ উইন্ডোতে প্রিন্ট ডায়ালগ ব্লক থাকলে "ডাউনলোড (HTML)" চেপে ফাইলটি সেভ করুন, তারপর ব্রাউজারে খুলে প্রিন্ট / Save PDF করুন।'
              : 'If this preview window blocks the print dialog, tap "Download (HTML)" and open the file in your browser to print or save as PDF.'}
          </div>
        )}

        <div className="flex-1 rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-white">
          <iframe
            ref={iframeRef}
            title="Print Preview"
            srcDoc={html}
            className="w-full h-full border-0"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrintNow}
            className="flex-1 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-md"
          >
            {missingNativeBridge ? <Share2 className="w-4 h-4" /> : <Printer className="w-4 h-4" />}
            <span>
              {missingNativeBridge
                ? lang === 'bn'
                  ? 'শেয়ার করে প্রিন্ট / PDF'
                  : 'Share to Print / PDF'
                : lang === 'bn'
                  ? 'প্রিন্ট / Save PDF'
                  : 'Print / Save PDF'}
            </span>
          </button>
          {!missingNativeBridge && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                void onShareFallback();
              }}
              className="px-3.5 py-2.5 rounded-full glass-sub text-xs font-bold text-[var(--text)] inline-flex items-center gap-1 cursor-pointer tactile"
            >
              {native ? <Share2 className="w-4 h-4" /> : <Download className="w-4 h-4" />}
              <span>
                {native
                  ? t('share')
                  : lang === 'bn'
                    ? 'ডাউনলোড'
                    : 'Download'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2.5 rounded-full glass-sub text-xs font-bold text-[var(--text)] cursor-pointer tactile"
          >
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NativePrintPreviewModal;
