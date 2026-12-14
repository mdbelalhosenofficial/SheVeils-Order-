import React from 'react';
import { Printer, Share2, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { printOrdersHtmlDirect } from '@/lib/printOrders';
import { triggerHaptic } from '@/lib/haptics';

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

  const handlePrintNow = () => {
    triggerHaptic('light');
    printOrdersHtmlDirect(html, `SheVeils-Orders-${new Date().toISOString().slice(0, 10)}`);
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

        <div className="flex-1 rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-white">
          <iframe title="Print Preview" srcDoc={html} className="w-full h-full border-0" />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrintNow}
            className="flex-1 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-md"
          >
            <Printer className="w-4 h-4" />
            <span>{lang === 'bn' ? 'প্রিন্ট / Save PDF' : 'Print / Save PDF'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              void onShareFallback();
            }}
            className="px-3.5 py-2.5 rounded-full glass-sub text-xs font-bold text-[var(--text)] inline-flex items-center gap-1 cursor-pointer tactile"
          >
            <Share2 className="w-4 h-4" />
            <span>{t('share')}</span>
          </button>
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
