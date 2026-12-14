import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, ArrowLeft } from 'lucide-react';
import type { CustomerLookupResult, OrderLocation, OrderSource } from '@/types';
import { useI18n } from '@/i18n';
import { capitalizeMethod, fmtBDT } from '@/lib/format';
import { getOrderStatusLabel } from '@/lib/orderStatus';
import { SourceIcon, getSourceLabel } from './SourceBadge';

interface SummaryItem {
  kind: 'new' | 'return';
  name: string;
  variant: string;
  size: string;
  qty: number;
  unit_price: number;
}

interface PreSaveSummaryModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  submitting: boolean;
  source: OrderSource;
  name: string;
  phone: string;
  address: string;
  notes: string;
  location: OrderLocation;
  isExchange: boolean;
  items: SummaryItem[];
  productTotal: number;
  deliveryCharge: number;
  isFreeDelivery: boolean;
  discount: number;
  total: number;
  advanceAmount: number;
  advanceMethod: string;
  lookup?: CustomerLookupResult | null;
}

export const PreSaveSummaryModal: React.FC<PreSaveSummaryModalProps> = ({
  open,
  onClose,
  onConfirm,
  submitting,
  source,
  name,
  phone,
  address,
  notes,
  location,
  isExchange,
  items,
  productTotal,
  deliveryCharge,
  isFreeDelivery,
  discount,
  total,
  advanceAmount,
  advanceMethod,
  lookup,
}) => {
  const { lang, t } = useI18n();
  if (!open || typeof document === 'undefined') return null;

  const effectiveAdv = Math.min(advanceAmount, total);
  const due = Math.max(0, total - effectiveAdv);
  const hasRecentDuplicate = (lookup?.recent_7d_orders?.length || 0) > 0;
  const sendTotal = items
    .filter((i) => i.kind !== 'return')
    .reduce((s, i) => s + i.unit_price * i.qty, 0);
  const returnTotal = items
    .filter((i) => i.kind === 'return')
    .reduce((s, i) => s + i.unit_price * i.qty, 0);

  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg glass-modal rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto mb-3 sm:hidden" />

        <h3 className="text-base font-bold text-center text-[var(--text)]">
          {t('review_order_title')}
        </h3>
        <p className="text-xs text-center text-[var(--text-soft)] mt-0.5 mb-4">
          {t('review_order_subtitle')}
        </p>

        {hasRecentDuplicate && (
          <div className="mb-3 p-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="font-bold">{t('duplicate_warning_title')}</div>
              {lookup!.recent_7d_orders.slice(0, 2).map((r) => (
                <div key={r.id} className="mt-0.5">
                  #{r.order_no} · {r.created_by_name || 'Staff'} · {fmtBDT(r.total)} (
                  {getOrderStatusLabel(r.status, lang)})
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="rounded-2xl glass-sub p-3.5 space-y-2 text-sm mb-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[var(--text)]">{name}</span>
            <span title={getSourceLabel(source, lang)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-soft)]">
              <SourceIcon source={source} className="w-4 h-4" />
            </span>
          </div>
          <div className="text-xs tabular-nums font-semibold text-[var(--primary)]">{phone}</div>
          <div className="text-xs text-[var(--text-soft)] leading-relaxed">{address}</div>
          {notes && (
            <div className="text-xs text-[var(--text-soft)] pt-1 border-t border-dashed border-[var(--border-subtle)]">
              {t('m_notes')}: {notes}
            </div>
          )}
        </div>

        <div className="rounded-2xl glass-sub p-3.5 mb-3">
          <div className="text-xs font-bold text-[var(--text-soft)] mb-2">
            {t('order_items')} ({items.length})
          </div>
          <div className="divide-y divide-dashed divide-[var(--border-subtle)]">
            {items.map((it, idx) => (
              <div key={idx} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text)]">
                    {it.name}
                    {it.variant ? ` (${it.variant})` : ''}
                    {it.kind === 'return' ? (
                      <span className="ml-1.5 text-amber-600 font-bold">
                        [{lang === 'bn' ? 'ফেরত' : 'Return'}]
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[var(--text-soft)] tabular-nums">
                    {t('size')} {it.size} × {it.qty}
                  </div>
                </div>
                <div
                  className={`font-bold tabular-nums shrink-0 ${
                    it.kind === 'return'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {it.kind === 'return'
                    ? `− ${fmtBDT(it.unit_price * it.qty)}`
                    : fmtBDT(it.unit_price * it.qty)}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl glass-card p-3.5 text-sm space-y-1.5 mb-4">
          {isExchange ? (
            <>
              <div className="flex justify-between text-xs text-[var(--text-soft)]">
                <span>{lang === 'bn' ? 'নতুন পণ্যের মূল্য' : 'New Items Total'}</span>
                <span className="tabular-nums font-semibold text-[var(--text)]">
                  {fmtBDT(sendTotal)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-amber-700 dark:text-amber-400">
                <span>{lang === 'bn' ? 'ফেরত পণ্যের মূল্য' : 'Returned Items Total'}</span>
                <span className="tabular-nums font-semibold">− {fmtBDT(returnTotal)}</span>
              </div>
              <div className="flex justify-between text-xs text-[var(--text-soft)]">
                <span>{lang === 'bn' ? 'মূল্যের পার্থক্য' : 'Price Difference'}</span>
                <span className="tabular-nums font-bold text-[var(--primary)]">
                  {productTotal > 0
                    ? fmtBDT(productTotal)
                    : lang === 'bn'
                      ? '৳0 (সমান মূল্য)'
                      : '৳0 (Equal Price)'}
                </span>
              </div>
            </>
          ) : (
            <div className="flex justify-between text-xs text-[var(--text-soft)]">
              <span>{t('product_total')}</span>
              <span className="tabular-nums font-semibold text-[var(--text)]">
                {fmtBDT(productTotal)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-xs text-[var(--text-soft)]">
            <span>
              {t('delivery_charge')} (
              {location === 'inside' ? t('inside_short') : t('outside_short')})
            </span>
            <span className="tabular-nums font-semibold text-[var(--text)]">
              {isFreeDelivery ? t('free_delivery') : fmtBDT(deliveryCharge)}
            </span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-xs text-emerald-600">
              <span>{t('discount')}</span>
              <span className="tabular-nums font-semibold">− {fmtBDT(discount)}</span>
            </div>
          )}
          <div className="flex justify-between pt-2 border-t border-dashed border-[var(--border-strong)] font-bold text-base text-[var(--primary)]">
            <span>{t('grand_total')}</span>
            <span className="tabular-nums">{fmtBDT(total)}</span>
          </div>
          {effectiveAdv > 0 ? (
            <div className="flex justify-between text-xs text-emerald-700 dark:text-emerald-400">
              <span>
                {t('advance_payment')}
                {advanceMethod ? ` (${capitalizeMethod(advanceMethod)})` : ''}
              </span>
              <span className="tabular-nums font-semibold">{fmtBDT(effectiveAdv)}</span>
            </div>
          ) : (
            <div className="flex justify-between text-xs text-[var(--text-soft)]">
              <span>{t('payment_method')}</span>
              <span className="font-semibold text-[var(--text)]">
                {capitalizeMethod(advanceMethod || 'cod')}
              </span>
            </div>
          )}
          <div className="flex justify-between text-xs font-bold text-amber-700 dark:text-amber-400">
            <span>{t('due_amount')}</span>
            <span className="tabular-nums">{fmtBDT(due)}</span>
          </div>
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex-1 py-3 rounded-2xl glass-sub text-[var(--text)] font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer tactile"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('go_back_edit')}</span>
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            className="flex-[1.3] py-3 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer tactile disabled:opacity-60 shadow-md"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{t('confirm_and_save')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
