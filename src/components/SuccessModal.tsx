import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Copy, WifiOff } from 'lucide-react';
import type { Order } from '@/types';
import { useI18n, type Lang } from '@/i18n';
import { generateConfirmationMessage } from '@/lib/format';
import { copyTextNativeOrWeb } from '@/lib/native';
import { useToast } from '@/hooks/useToast';

interface SuccessModalProps {
  order: Order | null;
  offlineQueued?: boolean;
  onClose: () => void;
}

export const SuccessModal: React.FC<SuccessModalProps> = ({
  order,
  offlineQueued,
  onClose,
}) => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const [msgLang, setMsgLang] = useState<Lang>('bn');

  useEffect(() => {
    if (order) setMsgLang('bn');
  }, [order?.id]);

  if (!order || typeof document === 'undefined') return null;

  const message = generateConfirmationMessage(order, msgLang);

  const handleCopy = async () => {
    const ok = await copyTextNativeOrWeb(message);
    if (ok) showToast(t('copied'));
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg glass-modal rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto mb-3 sm:hidden" />

        <div className="flex items-center justify-center gap-2 text-center mb-1">
          {offlineQueued ? (
            <WifiOff className="w-5 h-5 text-amber-500 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <h3 className="text-base font-bold text-[var(--text)]">
            {offlineQueued ? t('order_saved_offline') : t('order_saved')}
          </h3>
        </div>

        <div className="text-center text-sm font-bold text-[var(--primary)] tabular-nums mb-3">
          {order.order_no > 0 ? `#${order.order_no}` : lang === 'bn' ? 'সিঙ্ক হচ্ছে...' : 'Syncing...'}
        </div>

        <div className="flex gap-1.5 p-1 glass-sub rounded-full mb-3">
          <button
            type="button"
            onClick={() => setMsgLang('bn')}
            className={`flex-1 py-1.5 rounded-full text-xs font-semibold cursor-pointer tactile ${
              msgLang === 'bn'
                ? 'bg-[var(--primary)] text-white'
                : 'text-[var(--text-soft)] hover:text-[var(--text)]'
            }`}
          >
            বাংলা
          </button>
          <button
            type="button"
            onClick={() => setMsgLang('en')}
            className={`flex-1 py-1.5 rounded-full text-xs font-semibold cursor-pointer tactile ${
              msgLang === 'en'
                ? 'bg-[var(--primary)] text-white'
                : 'text-[var(--text-soft)] hover:text-[var(--text)]'
            }`}
          >
            English
          </button>
        </div>

        <pre className="glass-sub rounded-2xl p-3.5 text-[13px] leading-relaxed whitespace-pre-wrap font-sans max-h-[38vh] overflow-y-auto text-[var(--text)] mb-4">
          {message}
        </pre>

        <button
          type="button"
          onClick={handleCopy}
          className="w-full py-3.5 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer tactile shadow-md"
        >
          <Copy className="w-4 h-4" />
          <span>{t('copy_message')}</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 mt-1 text-sm font-semibold text-[var(--text-soft)] cursor-pointer tactile"
        >
          {t('close')}
        </button>
      </div>
    </div>,
    document.body,
  );
};
