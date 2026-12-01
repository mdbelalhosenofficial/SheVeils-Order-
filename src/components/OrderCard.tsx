import React, { useRef } from 'react';
import {
  ShoppingBag,
  CheckCircle2,
  ChevronRight,
  User,
  Phone,
  MapPin,
  Calendar,
  Clock,
  Printer,
  Box,
  Pencil,
  Trash2,
  RefreshCw,
  Check,
} from 'lucide-react';
import type { Order } from '@/types';
import { useI18n } from '@/i18n';
import {
  fmtAmountPlain,
  fmtBDT,
  formatDateShort,
  formatTimeShort,
  getDueAmount,
  getPaidAmount,
} from '@/lib/format';
import { getTelHref } from '@/lib/phone';
import { getMediaUrl } from '@/lib/supabase';
import { SourceLabelInline } from './SourceBadge';

interface OrderCardProps {
  order: Order;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onLongPressSelect: (id: string) => void;
  onOpenDetail: (order: Order) => void;
  onOpenReceipt: (order: Order) => void;
  onEdit: (order: Order) => void;
  onDelete: (order: Order) => void;
  onRetryOffline?: (order: Order) => void;
}

const PLACEHOLDER_PALETTE = [
  'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200',
  'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-200',
  'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200',
  'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-200',
];

export const OrderCard: React.FC<OrderCardProps> = ({
  order,
  selectionMode,
  selected,
  onToggleSelect,
  onLongPressSelect,
  onOpenDetail,
  onOpenReceipt,
  onEdit,
  onDelete,
  onRetryOffline,
}) => {
  const { lang, t } = useI18n();
  const pressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const sendItems = (order.items || []).filter((i) => i.kind !== 'return');
  const displayItems = sendItems.length > 0 ? sendItems : order.items || [];
  const itemCount = displayItems.length;
  const totalQty = displayItems.reduce((sum, it) => sum + (Number(it.qty) || 0), 0);

  const paid = getPaidAmount(order);
  const due = getDueAmount(order);

  // Build up to 6 thumbnail slots (last slot becomes +N if > 6 items)
  const maxSlots = 6;
  const overflowCount = displayItems.length > maxSlots ? displayItems.length - (maxSlots - 1) : 0;
  const visibleItems =
    overflowCount > 0 ? displayItems.slice(0, maxSlots - 1) : displayItems.slice(0, maxSlots);

  const statusPill = {
    pending: {
      cls: 'bg-amber-50 border-amber-300 text-amber-700 dark:bg-amber-950/50 dark:border-amber-700/60 dark:text-amber-300',
      label: t('st_pending'),
    },
    confirmed: {
      cls: 'bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-950/50 dark:border-blue-700/60 dark:text-blue-300',
      label: t('st_confirmed'),
    },
    delivered: {
      cls: 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950/50 dark:border-emerald-700/60 dark:text-emerald-300',
      label: t('st_delivered'),
    },
    cancelled: {
      cls: 'bg-red-50 border-red-300 text-red-700 dark:bg-red-950/50 dark:border-red-700/60 dark:text-red-300',
      label: t('st_cancelled'),
    },
  }[order.status];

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

  const orderNoLabel = order.order_no > 0 ? `#${order.order_no}` : lang === 'bn' ? 'অপেক্ষমাণ' : 'Queued';

  return (
    <article
      onPointerDown={handlePointerDown}
      onPointerUp={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onPointerMove={cancelLongPress}
      onClick={handleCardClick}
      className={`relative bg-[var(--card-bg)] border rounded-[var(--card-radius)] shadow-[var(--card-shadow)] p-3.5 sm:p-4 cursor-pointer transition-transform active:scale-[0.995] select-none ${
        selected
          ? 'border-[var(--card-purple)] ring-2 ring-[var(--card-purple)]/25'
          : 'border-[var(--card-border)]'
      }`}
    >
      {/* Row 1: Order # | Item/Qty | Status Pill | Total + Chevron */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pb-2.5 border-b border-[var(--card-divider)]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {selectionMode && (
            <span
              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                selected
                  ? 'bg-[var(--card-purple)] border-[var(--card-purple)] text-white'
                  : 'border-[var(--border-strong)] bg-[var(--surface-2)]'
              }`}
            >
              {selected && <Check className="w-3.5 h-3.5" />}
            </span>
          )}

          <span className="text-base sm:text-lg font-extrabold tracking-tight text-[var(--card-navy)] tabular-nums">
            {orderNoLabel}
          </span>

          <span className="h-4 w-px bg-[var(--card-divider)]" aria-hidden="true" />

          <span className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-semibold text-[var(--card-navy)] tabular-nums">
            <ShoppingBag className="w-3.5 h-3.5 text-[var(--card-navy)] shrink-0" />
            <span>
              {itemCount} {t('item_unit')} · {totalQty} {t('pcs_unit')}
            </span>
          </span>

          <span className="h-4 w-px bg-[var(--card-divider)] hidden sm:inline-block" aria-hidden="true" />

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${statusPill.cls}`}
          >
            {order.status === 'delivered' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
            <span>{statusPill.label}</span>
          </span>

          {order.is_exchange && (
            <span className="px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-[10.5px] font-bold">
              {lang === 'bn' ? 'এক্সচেঞ্জ' : 'Exchange'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          <div className="text-right">
            <div className="text-base sm:text-[17px] font-extrabold text-[var(--card-navy)] tabular-nums leading-tight">
              {fmtAmountPlain(order.total)}
            </div>
            {due > 0 && paid > 0 && (
              <div className="text-[10.5px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {t('due_short')} {fmtBDT(due)}
              </div>
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--card-navy)]" />
        </div>
      </div>

      {/* Offline / Retry Warning Bar */}
      {order._offlinePending && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11.5px] font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2"
        >
          <span>
            {order._syncFailed
              ? lang === 'bn'
                ? 'সিঙ্ক ব্যর্থ হয়েছে — আবার চেষ্টা করুন'
                : 'Sync failed — retry'
              : lang === 'bn'
                ? 'অফলাইনে সেভ আছে — নেট এলে সিঙ্ক হবে'
                : 'Saved offline — will sync'}
          </span>
          {onRetryOffline && (
            <button
              type="button"
              onClick={() => onRetryOffline(order)}
              className="px-2 py-0.5 rounded bg-amber-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{t('retry')}</span>
            </button>
          )}
        </div>
      )}

      {/* Row 2: Thumbnail Grid (left) + Customer Info (right) */}
      <div className="flex items-center gap-3 sm:gap-4 py-3 border-b border-[var(--card-divider)]">
        {/* Product Thumbnail Grid (max 6 slots + Nx badge) */}
        <div className="relative w-[84px] h-[60px] sm:w-[114px] sm:h-[78px] shrink-0 rounded-xl border border-[var(--card-border)] bg-[var(--surface-2)] p-1">
          <div className="grid grid-cols-3 grid-rows-2 gap-1 w-full h-full">
            {visibleItems.map((it, idx) => {
              const url = getMediaUrl(it.image_path);
              const colorCls = PLACEHOLDER_PALETTE[idx % PLACEHOLDER_PALETTE.length];
              return (
                <div
                  key={idx}
                  className="rounded-md overflow-hidden border border-black/5 dark:border-white/5 bg-[var(--surface)] flex items-center justify-center"
                >
                  {url ? (
                    <img
                      src={url}
                      alt={it.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span
                      className={`w-full h-full flex items-center justify-center text-[8px] sm:text-[9px] font-extrabold leading-none tracking-tight ${colorCls}`}
                    >
                      {(it.short || it.name.slice(0, 3)).toUpperCase()}
                    </span>
                  )}
                </div>
              );
            })}
            {overflowCount > 0 && (
              <div className="rounded-md bg-[var(--card-navy)]/10 text-[var(--card-navy)] text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                +{overflowCount}
              </div>
            )}
          </div>

          {/* Total Qty Purple Badge */}
          <span className="absolute -bottom-1.5 -right-1.5 min-w-[26px] h-[26px] px-1.5 rounded-full bg-gradient-to-br from-[var(--card-purple)] to-[var(--card-purple-end)] text-white text-[11px] font-extrabold flex items-center justify-center shadow-md tabular-nums">
            {totalQty}x
          </span>
        </div>

        <span
          className="hidden sm:block self-stretch w-px bg-[var(--card-divider)]"
          aria-hidden="true"
        />

        {/* Customer Info */}
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 min-w-0">
            <User className="w-4 h-4 text-[var(--card-navy)] shrink-0" />
            <span className="text-sm sm:text-[15px] font-bold text-[var(--card-navy)] truncate">
              {order.name}
            </span>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <Phone className="w-3.5 h-3.5 text-[var(--card-navy)] shrink-0" />
            <a
              href={getTelHref(order.phone)}
              onClick={(e) => e.stopPropagation()}
              className="text-xs sm:text-[13.5px] font-semibold text-[var(--card-navy)] hover:underline tabular-nums truncate"
            >
              {order.phone}
            </a>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-[var(--card-navy)] shrink-0" />
            <span className="text-xs sm:text-[13px] font-medium text-[var(--card-muted)] truncate">
              {order.location === 'inside'
                ? lang === 'bn'
                  ? 'ঢাকার ভিতরে'
                  : 'Inside Dhaka'
                : lang === 'bn'
                  ? 'ঢাকার বাইরে'
                  : 'Outside Dhaka'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5 text-[11.5px] text-[var(--card-muted)]">
            <SourceLabelInline source={order.source} lang={lang} />
            {order.created_by_name && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{order.created_by_name}</span>
              </>
            )}
          </div>

          {displayItems.length > 0 && (
            <div className="pt-1 flex flex-wrap gap-1">
              {displayItems.map((it, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--surface-2)] border border-[var(--card-border)] text-[11.5px] font-semibold text-[var(--card-navy)] leading-snug"
                >
                  {it.name}
                  {it.variant ? ` (${it.variant})` : ''}
                  {it.size ? ` · ${it.size}` : ''} ×{it.qty}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Quick Call / Edit / Delete icons */}
        {!order._offlinePending && (
          <div
            className="flex flex-col gap-1 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <a
              href={getTelHref(order.phone)}
              title={t('call')}
              className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center"
            >
              <Phone className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              title={t('edit')}
              onClick={() => onEdit(order)}
              className="w-8 h-8 rounded-lg bg-blue-500/10 text-[#0866FF] dark:text-[#5C9BFF] flex items-center justify-center cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={t('delete')}
              onClick={() => onDelete(order)}
              className="w-8 h-8 rounded-lg bg-red-500/10 text-[var(--danger)] flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Row 3: Date & Time + Receipt & View Details Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5">
        <div className="flex items-center gap-2.5 text-xs font-semibold text-[var(--card-navy)] tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-[var(--card-navy)] shrink-0" />
            <span>{formatDateShort(order.created_at, lang)}</span>
          </span>
          <span className="h-3.5 w-px bg-[var(--card-divider)]" aria-hidden="true" />
          <span className="inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[var(--card-navy)] shrink-0" />
            <span>{formatTimeShort(order.created_at)}</span>
          </span>
        </div>

        <div
          className="grid grid-cols-2 sm:flex items-center gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onOpenReceipt(order)}
            className="h-9 px-3.5 rounded-full border border-[var(--card-purple)] text-[var(--card-purple)] text-xs sm:text-[13px] font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--card-purple)]/5 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>{t('receipt_btn')}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenDetail(order)}
            className="h-9 px-4 rounded-full bg-gradient-to-r from-[var(--card-purple)] to-[var(--card-purple-end)] text-white text-xs sm:text-[13px] font-bold inline-flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 cursor-pointer whitespace-nowrap"
          >
            <Box className="w-3.5 h-3.5 shrink-0" />
            <span>{t('view_details')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </article>
  );
};
