import React, { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { useI18n, type Lang } from '@/i18n';
import type { DeliverySettings } from '@/types';
import { buildQuotationText } from '@/lib/format';
import { copyTextNativeOrWeb } from '@/lib/native';
import { useToast } from '@/hooks/useToast';

interface QuotationModalProps {
  open: boolean;
  onClose: () => void;
  items: Array<{ name: string; qty: number; subtotal: number; kind?: 'new' | 'return' }>;
  location: 'inside' | 'outside';
  deliveryConfig: DeliverySettings;
  deliveryCharge: number;
  isFreeDelivery: boolean;
  discount: number;
  advance: number;
  isExchange?: boolean;
}

export const QuotationModal: React.FC<QuotationModalProps> = ({
  open,
  onClose,
  items,
  location,
  deliveryConfig,
  deliveryCharge,
  isFreeDelivery,
  discount,
  advance,
  isExchange,
}) => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const [quoteLang, setQuoteLang] = useState<Lang>(lang);

  useEffect(() => {
    if (open) setQuoteLang(lang);
  }, [open, lang]);

  if (!open) return null;

  const text = buildQuotationText({
    items,
    location,
    deliveryConfig,
    deliveryCharge,
    isFreeDelivery,
    discount,
    advance,
    isExchange,
    lang: quoteLang,
  });

  const handleCopy = async () => {
    const ok = await copyTextNativeOrWeb(text);
    if (ok) {
      showToast(t('copied'));
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg glass-modal rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto mb-3 sm:hidden" />
        <h3 className="text-base font-bold text-center text-[var(--text)] mb-3">
          {t('quick_quote')}
        </h3>

        <div className="flex gap-1.5 p-1 glass-sub rounded-full mb-3">
          <button
            type="button"
            onClick={() => setQuoteLang('bn')}
            className={`flex-1 py-1.5 rounded-full text-xs font-semibold cursor-pointer tactile ${
              quoteLang === 'bn' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-soft)]'
            }`}
          >
            বাংলা
          </button>
          <button
            type="button"
            onClick={() => setQuoteLang('en')}
            className={`flex-1 py-1.5 rounded-full text-xs font-semibold cursor-pointer tactile ${
              quoteLang === 'en' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-soft)]'
            }`}
          >
            English
          </button>
        </div>

        <pre className="glass-sub rounded-2xl p-3.5 text-sm leading-relaxed whitespace-pre-wrap font-sans max-h-[40vh] overflow-y-auto text-[var(--text)] select-all mb-4">
          {text}
        </pre>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-2xl glass-sub text-[var(--text)] font-semibold text-sm cursor-pointer tactile"
          >
            {t('close')}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 py-3 rounded-2xl bg-[var(--primary)] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer tactile shadow-md"
          >
            <Copy className="w-4 h-4" />
            <span>{t('copy')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
