import React, { useMemo, useState } from 'react';
import { Check, Copy, MessageSquareText, Pencil, RotateCcw } from 'lucide-react';
import { useI18n, type Lang } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import { buildQuotationText, type QuotationItemInput } from '@/lib/format';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import type { DeliverySettings } from '@/types';

interface InlineQuoteCardProps {
  items: QuotationItemInput[];
  location: 'inside' | 'outside';
  deliveryConfig: DeliverySettings;
  deliveryCharge: number;
  isFreeDelivery: boolean;
  discount: number;
  advance: number;
  isExchange?: boolean;
}

const HONORIFIC_KEY = 'sheveils_quote_honorific_v1';

export const InlineQuoteCard: React.FC<InlineQuoteCardProps> = ({
  items,
  location,
  deliveryConfig,
  deliveryCharge,
  isFreeDelivery,
  discount,
  advance,
  isExchange,
}) => {
  const { lang: appLang, t } = useI18n();
  const { showToast } = useToast();
  const [msgLang, setMsgLang] = useState<Lang>('bn');
  const [honorific, setHonorific] = useState<'ম্যাম' | 'আপু'>(() => {
    try {
      return localStorage.getItem(HONORIFIC_KEY) === 'আপু' ? 'আপু' : 'ম্যাম';
    } catch {
      return 'ম্যাম';
    }
  });
  const [editing, setEditing] = useState(false);
  const [editedText, setEditedText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const toggleHonorific = () => {
    triggerHaptic('light');
    const next = honorific === 'ম্যাম' ? 'আপু' : 'ম্যাম';
    setHonorific(next);
    setEditedText(null);
    try {
      localStorage.setItem(HONORIFIC_KEY, next);
    } catch {
      // ignore storage quota errors
    }
  };

  const generated = useMemo(
    () =>
      buildQuotationText({
        items,
        location,
        deliveryConfig,
        deliveryCharge,
        isFreeDelivery,
        discount,
        advance,
        isExchange,
        lang: msgLang,
        honorific,
      }),
    [
      advance,
      deliveryCharge,
      deliveryConfig,
      discount,
      honorific,
      isExchange,
      isFreeDelivery,
      items,
      location,
      msgLang,
    ],
  );

  const [lastGenerated, setLastGenerated] = useState<string>('');
  if (generated !== lastGenerated) {
    setLastGenerated(generated);
    if (editedText !== null) {
      setEditedText(null);
    }
  }

  if (items.length === 0) return null;

  const isBn = appLang === 'bn';
  const activeText = editedText ?? generated;

  const handleCopy = async () => {
    const ok = await copyTextNativeOrWeb(activeText);
    if (ok) {
      triggerHaptic('success');
      setCopied(true);
      showToast(t('copied'));
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
      {/* Compact Header Strip */}
      <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[var(--surface-2)]/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <MessageSquareText className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
          <span className="text-[11px] font-bold text-[var(--text)] truncate">
            {isBn ? 'কোট মেসেজ' : 'Quote Message'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {msgLang === 'bn' && (
            <button
              type="button"
              onClick={toggleHonorific}
              title="ম্যাম / আপু বদলান"
              className="h-7 px-2 rounded-lg bg-[var(--surface)] border border-[var(--border-subtle)] hover:border-[var(--primary)]/40 text-[10.5px] font-extrabold text-[var(--primary)] cursor-pointer transition-colors"
            >
              {honorific}
            </button>
          )}

          <div className="flex items-center p-0.5 rounded-lg bg-[var(--surface)] border border-[var(--border-subtle)]">
            {(['bn', 'en'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setMsgLang(code);
                  setEditedText(null);
                }}
                className={`h-6 px-2 rounded-md text-[10px] font-extrabold cursor-pointer transition-colors ${
                  msgLang === code
                    ? 'bg-[var(--primary)]/14 text-[var(--primary)]'
                    : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                }`}
              >
                {code === 'bn' ? 'বাং' : 'EN'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setEditing((v) => !v);
            }}
            aria-label={isBn ? 'এডিট' : 'Edit'}
            className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
              editing
                ? 'bg-[var(--primary)]/12 border-[var(--primary)]/40 text-[var(--primary)]'
                : 'bg-[var(--surface)] border-[var(--border-subtle)] text-[var(--text-soft)] hover:text-[var(--text)]'
            }`}
          >
            <Pencil className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer tactile transition-colors ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-[var(--primary)] text-white hover:bg-[var(--primary-dark)]'
            }`}
          >
            {copied ? <Check className="w-3 h-3 stroke-[2.5]" /> : <Copy className="w-3 h-3" />}
            <span>
              {copied ? (isBn ? 'কপি হয়েছে' : 'Copied') : isBn ? 'কপি' : 'Copy'}
            </span>
          </button>
        </div>
      </div>

      {/* Live Compact Message Bubble */}
      <div className="px-3.5 py-2.5">
        {editing ? (
          <div className="space-y-1.5">
            <textarea
              value={activeText}
              onChange={(e) => setEditedText(e.target.value)}
              rows={Math.min(7, Math.max(3, activeText.split('\n').length + 1))}
              autoFocus
              className="w-full px-2.5 py-2 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border)] text-[13px] leading-[1.6] text-[var(--text)] font-medium resize-none focus:outline-none focus:border-[var(--primary)]"
            />
            {editedText !== null && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setEditedText(null)}
                  className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[var(--primary)] cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>{isBn ? 'আগের মতো করুন' : 'Reset'}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            onClick={handleCopy}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void handleCopy();
              }
            }}
            className="space-y-2.5 text-[13px] leading-[1.65] text-[var(--text)] font-medium cursor-pointer select-text"
          >
            {activeText.split(/\n{2,}/).map((block, idx) => (
              <p key={idx} className="whitespace-pre-line">
                {block}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default InlineQuoteCard;
