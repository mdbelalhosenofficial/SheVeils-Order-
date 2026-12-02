import React, { useRef } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  MapPin,
  Pencil,
  Phone,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { Order } from '@/types';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import {
  fmtBDT,
  formatCardItemSummary,
  formatCourierCopyText,
  formatDateShort,
  formatTimeShort,
  getPaymentBreakdown,
} from '@/lib/format';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import { getTelHref } from '@/lib/phone';
import { SourceIcon, getSourceLabel } from './SourceBadge';

interface OrderCardProps {
  order: Order;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onLongPressSelect: (id: string) => void;
  onOpenDetail: (order: Order) => void;
  onEdit: (order: Order) => void;
  onDelete: (order: Order) => void;
  onRetryOffline?: (order: Order) => void;
}

export const OrderCard: React.FC<OrderCardProps> = ({
  order,
  selectionMode,
  selected,
  onToggleSelect,
  onLongPressSelect,
  onOpenDetail,
  onEdit,
  onDelete,
  onRetryOffline,
}) => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const pressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const sendItems = (order.items || []).filter((i) => i.kind !== 'return');
  const displayItems = sendItems.length > 0 ? sendItems : order.items || [];

  const { dueAmount: due } = getPaymentBreakdown(order);

  const statusPill = {
    pending: {
      cls: 'bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-300',
      label: t('st_pending'),
    },
    confirmed: {
      cls: 'bg-blue-500/15 border-blue-500/35 text-blue-700 dark:text-blue-300',
      label: t('st_confirmed'),
    },
    delivered: {
      cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300',
      label: t('st_delivered'),
    },
    cancelled: {
      cls: 'bg-red-500/15 border-red-500/35 text-red-700 dark:text-red-300',
      label: t('st_cancelled'),
    },
  }[order.status];

  const payPill = {
    unpaid: {
      cls: 'bg-red-500/12 border-red-500/25 text-red-700 dark:text-red-300',
      label: t('pay_unpaid'),
    },
    partial: {
      cls: 'bg-amber-500/14 border-amber-500/30 text-amber-700 dark:text-amber-300',
      label: due > 0 ? `${t('pay_partial')} (${fmtBDT(due)})` : t('pay_partial'),
    },
    paid: {
      cls: 'bg-emerald-500/14 border-emerald-500/30 text-emerald-700 dark:text-emerald-300',
      label: t('pay_paid'),
    },
  }[order.payment_status || 'unpaid'];

  const handlePointerDown = () => {
    longPressedRef.current = false;
    pressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      onLongPressSelect(order.id);
    }, 480);
  };

  const cancelLongPress = () => {
    if (pressTimerRef.current) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const handleCardClick = () => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    if (selectionMode) {
      onToggleSelect(order.id);
      return;
    }
    onOpenDetail(order);
  };

  const handleCopyPhone = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyTextNativeOrWeb(order.phone);
    if (ok) {
      triggerHaptic('success');
      showToast(t('copied'));
    }
  };

  const handleCopyCourier = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyTextNativeOrWeb(formatCourierCopyText(order));
    if (ok) {
      triggerHaptic('success');
      showToast(lang === 'bn' ? 'কুরিয়ার ঠিকানা কপি হয়েছে!' : 'Courier address copied!');
    }
  };

  const orderNoLabel =
    order.order_no > 0 ? `#${order.order_no}` : lang === 'bn' ? 'কিউ' : 'Queued';

  const productSummaryLine = displayItems
    .map((it) => formatCardItemSummary(it))
    .join('  ·  ');

  return (
    <article
      onPointerDown={handlePointerDown}
      onPointerUp={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onPointerMove={cancelLongPress}
      onClick={handleCardClick}
      className={`relative glass-card rounded-2xl p-2.5 sm:p-3 space-y-1.5 cursor-pointer tactile select-none ${
        selected ? 'ring-2 ring-[var(--primary)] border-[var(--primary)]/60' : ''
      }`}
    >
      {/* Line 1: [Checkbox] #OrderNo + Status Pill + Source/Staff | Total + Payment Status Pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          {selectionMode && (
            <span
              className={`w-4.5 h-4.5 rounded-md border flex items-center justify-center shrink-0 ${
                selected
                  ? 'bg-[var(--primary)] border-[var(--primary)] text-white'
                  : 'border-[var(--border-strong)] bg-[var(--surface-2)]'
              }`}
            >
              {selected && <Check className="w-3 h-3" />}
            </span>
          )}

          <span className="text-[14px] font-extrabold tracking-tight text-[var(--card-navy)] tabular-nums shrink-0">
            {orderNoLabel}
          </span>

          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold leading-none shrink-0 ${statusPill.cls}`}
          >
            {statusPill.label}
          </span>

          {order.is_exchange && (
            <span className="px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold leading-none shrink-0">
              {lang === 'bn' ? 'এক্সচেঞ্জ' : 'Exch'}
            </span>
          )}

          <span
            className="inline-flex items-center gap-1 min-w-0 text-[11px] font-semibold text-[var(--text-soft)]"
            title={getSourceLabel(order.source, lang)}
          >
            <SourceIcon source={order.source} className="w-3.5 h-3.5 shrink-0" />
            {order.created_by_name && (
              <span className="truncate max-w-[82px]">· {order.created_by_name}</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[14.5px] font-extrabold text-[var(--card-navy)] tabular-nums leading-none">
            {fmtBDT(order.total)}
          </span>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold leading-none tabular-nums ${payPill.cls}`}
          >
            {payPill.label}
          </span>
        </div>
      </div>

      {/* Offline / Retry Warning Bar */}
      {order._offlinePending && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2"
        >
          <span>
            {order._syncFailed
              ? lang === 'bn'
                ? 'সিঙ্ক ব্যর্থ হয়েছে'
                : 'Sync failed'
              : lang === 'bn'
                ? 'অফলাইনে জমা আছে'
                : 'Queued offline'}
          </span>
          {onRetryOffline && (
            <button
              type="button"
              onClick={() => onRetryOffline(order)}
              className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              <span>{t('retry')}</span>
            </button>
          )}
        </div>
      )}

      {/* Line 2: Left Name + Dhaka Zone Tag | Right Phone + Copy & Call */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="font-bold text-[13px] text-[var(--card-navy)] truncate">
            {order.name}
          </span>
          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full glass-sub text-[10px] font-semibold text-[var(--card-muted)] shrink-0">
            <MapPin className="w-2.5 h-2.5 shrink-0 text-[var(--primary)]" />
            <span>{order.location === 'inside' ? t('inside_short') : t('outside_short')}</span>
          </span>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="text-[12px] font-semibold text-[var(--text-soft)] tabular-nums">
            {order.phone}
          </span>
          <button
            type="button"
            onClick={handleCopyPhone}
            title={t('copy')}
            aria-label={`${t('copy')} ${order.phone}`}
            className="w-6 h-6 rounded-lg glass-sub text-[var(--primary)] inline-flex items-center justify-center cursor-pointer tactile shrink-0"
          >
            <Copy className="w-3 h-3" />
          </button>
          <a
            href={getTelHref(order.phone)}
            title={t('call')}
            aria-label={`${t('call')} ${order.phone}`}
            className="w-6 h-6 rounded-lg bg-emerald-500/14 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 inline-flex items-center justify-center tactile shrink-0"
          >
            <Phone className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Line 3: Customer Address (1 line truncated) | Copy Address Button */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <p className="text-[11.5px] font-medium text-[var(--text-soft)] truncate flex-1 min-w-0 m-0">
          {order.address}
        </p>
        <button
          type="button"
          onClick={handleCopyCourier}
          title={lang === 'bn' ? 'কুরিয়ার ঠিকানা কপি করুন' : 'Copy formatted courier address'}
          aria-label={lang === 'bn' ? 'ঠিকানা কপি' : 'Copy Address'}
          className="h-7 px-2.5 rounded-xl glass-sub text-[10.5px] font-bold text-[var(--primary)] inline-flex items-center gap-1 cursor-pointer tactile shrink-0 whitespace-nowrap"
        >
          <Copy className="w-3 h-3 shrink-0" />
          <span>{lang === 'bn' ? 'ঠিকানা কপি' : 'Copy Address'}</span>
        </button>
      </div>

      {/* Line 4: Compact Product Code Pill + Date/Time | Edit, Delete, Details > */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {productSummaryLine && (
            <span className="glass-sub rounded-full px-2.5 py-0.5 text-[11px] font-bold text-[var(--card-navy)] truncate max-w-[58%] tabular-nums">
              {productSummaryLine}
            </span>
          )}
          <span className="text-[10.5px] font-medium text-[var(--text-soft)] tabular-nums truncate">
            {formatDateShort(order.created_at, lang)} · {formatTimeShort(order.created_at)}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {!order._offlinePending && (
            <>
              <button
                type="button"
                title={t('edit')}
                aria-label={t('edit')}
                onClick={() => onEdit(order)}
                className="w-7 h-7 rounded-xl glass-sub text-[var(--primary)] flex items-center justify-center cursor-pointer tactile"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title={t('delete')}
                aria-label={t('delete')}
                onClick={() => {
                  triggerHaptic('warning');
                  onDelete(order);
                }}
                className="w-7 h-7 rounded-xl bg-red-500/12 border border-red-500/20 text-[var(--danger)] flex items-center justify-center cursor-pointer tactile"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onOpenDetail(order)}
            className="h-7 px-2.5 rounded-full bg-[var(--primary)] text-white text-[11px] font-bold inline-flex items-center gap-0.5 cursor-pointer tactile shadow-xs"
          >
            <span>{lang === 'bn' ? 'বিস্তারিত' : 'Details'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
};
