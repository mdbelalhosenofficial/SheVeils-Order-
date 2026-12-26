import React, { useRef } from 'react';
import {
  Check,
  Copy,
  MapPin,
  Phone,
  RefreshCw,
  User,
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
import {
  buildOrderWhatsAppMessage,
  getTelHref,
  getWhatsAppBusinessHref,
} from '@/lib/phone';
import { maskPhoneNumber } from '@/lib/permissions';
import {
  formatCancelReasonClean,
  getCancelStageBadgeClass,
  getCancelStageLabel,
  getOrderCancelStage,
  getOrderStatusLabel,
  getOrderStatusMeta,
} from '@/lib/orderStatus';
import { SourceIcon, getSourceLabel } from './SourceBadge';

interface OrderCardProps {
  order: Order;
  creatorName?: string;
  maskPhone?: boolean;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onLongPressSelect: (id: string) => void;
  onOpenDetail: (order: Order) => void;
  onRetryOffline?: (order: Order) => void;
}

export const OrderCard = React.memo<OrderCardProps>(({
  order,
  creatorName,
  maskPhone = false,
  selectionMode,
  selected,
  onToggleSelect,
  onLongPressSelect,
  onOpenDetail,
  onRetryOffline,
}) => {
  const resolvedCreator = (order.created_by_name || creatorName || '').trim();
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const pressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const sendItems = (order.items || []).filter((i) => i.kind !== 'return');
  const displayItems = sendItems.length > 0 ? sendItems : order.items || [];

  const { totalPaid: paid, dueAmount: due } = getPaymentBreakdown(order);
  const statusMeta = getOrderStatusMeta(order.status);
  const isPartlyDelivered = statusMeta.value === 'partly_delivered';
  const showPaymentBreakdown = isPartlyDelivered || (order.payment_status === 'partial' && (paid > 0 || due > 0));
  const statusPill = {
    cls: statusMeta.pillClass,
    label: getOrderStatusLabel(order.status, lang),
  };
  const cancelStage =
    statusMeta.value === 'order_cancelled' ? getOrderCancelStage(order) : null;
  const rawCleanReason = cancelStage ? formatCancelReasonClean(order.cancel_reason) : '';
  const displayCancelReason =
    rawCleanReason === 'কুরিয়ারে যাওয়ার পর ক্যানসেল' ||
    rawCleanReason === 'কুরিয়ারের আগে ক্যানসেল'
      ? ''
      : rawCleanReason;

  const payPill = {
    unpaid: {
      cls: 'bg-red-500/12 border-red-500/25 text-red-700 dark:text-red-300',
      label: t('pay_unpaid'),
    },
    partial: {
      cls: 'bg-amber-500/14 border-amber-500/30 text-amber-700 dark:text-amber-300',
      label: t('pay_partial'),
    },
    paid: {
      cls: 'bg-emerald-500/14 border-emerald-500/30 text-emerald-700 dark:text-emerald-300',
      label: t('pay_paid'),
    },
  }[order.payment_status || 'unpaid'];

  const cancelLongPress = () => {
    if (pressTimerRef.current) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    touchStartRef.current = null;
  };

  const isInteractiveTarget = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    Boolean(target.closest('button, a, input, select, textarea, [data-card-action="true"]'));

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || isInteractiveTarget(e.target)) return;
    longPressedRef.current = false;
    touchStartRef.current = { x: e.clientX, y: e.clientY };
    cancelLongPress();
    touchStartRef.current = { x: e.clientX, y: e.clientY };
    pressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      onLongPressSelect(order.id);
    }, 520);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    if (!start) return;
    if (Math.abs(e.clientX - start.x) > 12 || Math.abs(e.clientY - start.y) > 12) {
      cancelLongPress();
    }
  };

  const handleCardClick = (e: React.MouseEvent<HTMLElement>) => {
    cancelLongPress();
    if (isInteractiveTarget(e.target)) return;
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    triggerHaptic('light');
    if (selectionMode) {
      onToggleSelect(order.id);
      return;
    }
    onOpenDetail(order);
  };

  const handleCopyPhone = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (maskPhone) return;
    const ok = await copyTextNativeOrWeb(order.phone);
    if (ok) {
      triggerHaptic('success');
      showToast(t('copied'));
    }
  };

  const handleCopyCourier = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (maskPhone) return;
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
      onPointerMove={handlePointerMove}
      onPointerUp={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onClick={handleCardClick}
      className={`relative glass-card order-card-perf rounded-2xl p-2.5 sm:p-3 space-y-1.5 cursor-pointer select-none touch-manipulation hover:border-[var(--border-strong)] ${
        selected ? 'ring-2 ring-[var(--primary)] border-[var(--primary)]/60' : ''
      }`}
    >
      {/* Line 1: [Checkbox] #OrderNo + Status + SourceIcon + Creator (+ Exchange) | Total + Payment */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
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

          <span className="text-[13px] sm:text-[13.5px] font-extrabold tracking-tight text-[var(--card-navy)] tabular-nums shrink-0">
            {orderNoLabel}
          </span>

          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[9.5px] sm:text-[10px] font-bold leading-none shrink-0 whitespace-nowrap ${statusPill.cls}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.dotClass}`} />
            <span>{statusPill.label}</span>
          </span>

          <span
            className="inline-flex items-center shrink-0"
            title={getSourceLabel(order.source, lang)}
          >
            <SourceIcon source={order.source} className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          </span>

          {resolvedCreator && (
            <span className="inline-flex items-center gap-0.5 text-[10px] sm:text-[10.5px] font-semibold text-[var(--text-soft)] min-w-0 max-w-[128px]">
              <User className="w-2.5 h-2.5 shrink-0 text-[var(--primary)]" />
              <span className="truncate">{resolvedCreator}</span>
            </span>
          )}

          {order.is_exchange && (
            <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0 whitespace-nowrap">
              · {lang === 'bn' ? 'এক্সচেঞ্জ' : 'Exch'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[13.5px] sm:text-[14px] font-extrabold text-[var(--card-navy)] tabular-nums leading-none">
            {fmtBDT(order.total)}
          </span>
          <span
            className={`inline-flex items-center px-1.5 py-0.5 rounded-full border text-[9.5px] sm:text-[10px] font-bold leading-none tabular-nums whitespace-nowrap ${payPill.cls}`}
          >
            {payPill.label}
          </span>
        </div>
      </div>

      {/* Dedicated cancel stage badge row for cancelled orders */}
      {cancelStage && (
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[9.5px] sm:text-[10px] font-bold leading-none shrink-0 whitespace-nowrap ${getCancelStageBadgeClass(cancelStage)}`}
          >
            {getCancelStageLabel(cancelStage, lang)}
          </span>
          {displayCancelReason && (
            <span className="text-[10.5px] font-medium text-[var(--text-soft)] truncate min-w-0 flex-1">
              {displayCancelReason}
            </span>
          )}
        </div>
      )}

      {/* Compact Collected / Due breakdown for Partial Payment & Partly Delivered */}
      {showPaymentBreakdown && (
        <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[10.5px] sm:text-[11px] font-bold tabular-nums leading-tight">
          <span className="text-emerald-700 dark:text-emerald-400">
            {lang === 'bn' ? 'আদায়:' : 'Paid:'} {fmtBDT(paid)}
          </span>
          {due > 0 && (
            <span className="text-amber-700 dark:text-amber-400">
              {lang === 'bn' ? 'বাকি:' : 'Due:'} {fmtBDT(due)}
            </span>
          )}
        </div>
      )}

      {/* Offline / Retry Warning Bar */}
      {order._offlinePending && (
        <div className="px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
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
              data-card-action="true"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onRetryOffline(order);
              }}
              className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              <span>{t('retry')}</span>
            </button>
          )}
        </div>
      )}

      {/* Line 2: Full-width Customer Name (smart 2-line wrap for long names) · Zone */}
      <div className="flex items-start justify-between gap-2 min-w-0">
        <span className="font-bold text-[13.5px] sm:text-[14px] text-[var(--card-navy)] leading-snug break-words line-clamp-2 min-w-0 flex-1">
          {order.name}
        </span>
        <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[var(--text-soft)] shrink-0 mt-0.5">
          <MapPin className="w-2.5 h-2.5 shrink-0 text-[var(--primary)]" />
          <span>{order.location === 'inside' ? t('inside_short') : t('outside_short')}</span>
        </span>
      </div>

      {/* Line 3: Phone + Quick Actions (Copy, Call) | Copy Courier Address */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1 min-w-0">
          {maskPhone ? (
            <span className="text-[12px] font-semibold text-[var(--text-soft)] tabular-nums truncate">
              {maskPhoneNumber(order.phone)}
            </span>
          ) : (() => {
            const waMessage = buildOrderWhatsAppMessage(order);
            const waHref = getWhatsAppBusinessHref(order.phone, waMessage);
            return waHref ? (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                data-card-action="true"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                title={
                  waMessage
                    ? lang === 'bn'
                      ? 'WhatsApp-এ ডেলিভারি রিভিউ মেসেজ পাঠান'
                      : 'Send delivered feedback message on WhatsApp'
                    : lang === 'bn'
                      ? 'WhatsApp-এ চ্যাট খুলুন'
                      : 'Open WhatsApp chat'
                }
                aria-label={`WhatsApp ${order.phone}`}
                className="text-[12px] font-semibold text-[var(--text-soft)] hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline underline-offset-2 tabular-nums truncate cursor-pointer"
              >
                {order.phone}
              </a>
            ) : (
              <span className="text-[12px] font-semibold text-[var(--text-soft)] tabular-nums truncate">
                {order.phone}
              </span>
            );
          })()}
          {!maskPhone && (
            <>
              <button
                type="button"
                data-card-action="true"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={handleCopyPhone}
                title={t('copy')}
                aria-label={`${t('copy')} ${order.phone}`}
                className="w-7 h-7 rounded-xl glass-sub text-[var(--primary)] inline-flex items-center justify-center cursor-pointer tactile shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <a
                href={getTelHref(order.phone)}
                data-card-action="true"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                title={t('call')}
                aria-label={`${t('call')} ${order.phone}`}
                className="w-7 h-7 rounded-xl bg-emerald-500/14 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 inline-flex items-center justify-center tactile shrink-0"
              >
                <Phone className="w-3.5 h-3.5" />
              </a>
            </>
          )}
        </div>

        {!maskPhone && (
          <button
            type="button"
            data-card-action="true"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={handleCopyCourier}
            title={lang === 'bn' ? 'কুরিয়ার ঠিকানা কপি করুন' : 'Copy formatted courier address'}
            aria-label={lang === 'bn' ? 'ঠিকানা কপি' : 'Copy Address'}
            className="h-7 px-2.5 rounded-xl glass-sub text-[10.5px] font-bold text-[var(--primary)] inline-flex items-center gap-1 cursor-pointer tactile shrink-0 whitespace-nowrap"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span>{lang === 'bn' ? 'ঠিকানা কপি' : 'Copy Address'}</span>
          </button>
        )}
      </div>

      {/* Line 4: Full-Width Customer Address */}
      {order.address && (
        <p className="text-[11.5px] font-medium text-[var(--text-soft)] leading-snug line-clamp-1 break-words m-0">
          {order.address}
        </p>
      )}

      {/* Line 5: Clean Product Summary + Date/Time */}
      <div className="flex items-center justify-between gap-2 pt-0.5 min-w-0 border-t border-[var(--border-subtle)]/60">
        {productSummaryLine ? (
          <span className="text-[11.5px] font-bold text-[var(--card-navy)] truncate max-w-[66%] tabular-nums">
            {productSummaryLine}
          </span>
        ) : (
          <span />
        )}
        <span className="text-[10.5px] font-medium text-[var(--text-soft)] tabular-nums truncate shrink-0">
          {formatDateShort(order.created_at, lang)} · {formatTimeShort(order.created_at)}
        </span>
      </div>
    </article>
  );
});
