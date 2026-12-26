import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Phone,
  Copy,
  X,
  Pencil,
  ExternalLink,
  History,
  CheckCircle2,
  ArrowRight,
  Banknote,
  Clock,
  Truck,
  Check,
  AlertCircle,
  ChevronDown,
  Lock,
  MessageSquareText,
  PhoneCall,
  User,
} from 'lucide-react';
import type { Order, OrderStatus, PaymentStatus } from '@/types';
import { useI18n, type Lang } from '@/i18n';
import {
  buildOrderDetailsText,
  capitalizeMethod,
  fmtBDT,
  formatCourierCopyText,
  formatDateTime,
  generateConfirmationMessage,
  getExchangeBreakdown,
  getItemSubtotal,
  getPaymentBreakdown,
} from '@/lib/format';
import { getTelHref } from '@/lib/phone';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import {
  ORDER_STATUSES,
  formatCancelReasonClean,
  getCancelStageBadgeClass,
  getCancelStageLabel,
  getOrderCancelStage,
  getOrderStatusLabel,
  getOrderStatusMeta,
  normalizeOrderStatus,
  tagCancelReasonWithStage,
  type CancelStage,
} from '@/lib/orderStatus';
import {
  useOrderEvents,
  useSettleOrderPayment,
  useUpdateOrderStatus,
} from '@/hooks/useAppData';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import { maskPhoneNumber } from '@/lib/permissions';
import { SourceIcon, getSourceLabel } from './SourceBadge';
import { PortalSelect } from './PortalSelect';

interface OrderDetailModalProps {
  order: Order | null;
  onClose: () => void;
  onEdit: (order: Order) => void;
}

const CANCEL_REASONS = [
  { id: 'customer_declined', key: 'reason_customer_declined' },
  { id: 'wrong_entry', key: 'reason_wrong_entry' },
  { id: 'duplicate', key: 'reason_duplicate' },
  { id: 'other', key: 'reason_other' },
];

const PRIMARY_FLOW_STATUSES: OrderStatus[] = [
  'order_placed',
  'order_confirmed',
  'order_shipped',
  'partly_delivered',
  'order_delivered',
  'order_completed',
];

const SECONDARY_STATUSES: OrderStatus[] = [
  'on_hold',
  'order_returned',
  'payment_onprocess',
  'payment_failed',
  'order_cancelled',
];

export const OrderDetailModal: React.FC<OrderDetailModalProps> = ({
  order,
  onClose,
  onEdit,
}) => {
  if (typeof document === 'undefined' || !order) return null;

  return createPortal(
    <OrderDetailSheet
      key={order.id}
      order={order}
      onClose={onClose}
      onEdit={onEdit}
    />,
    document.body,
  );
};

const OrderDetailSheet: React.FC<{
  order: Order;
  onClose: () => void;
  onEdit: (order: Order) => void;
}> = ({ order, onClose, onEdit }) => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const { perms, canEditOrder } = usePermissions();
  const canViewPhone = perms.view_customer_phone;
  const canChangeStatus = perms.change_order_status;
  const canEditPayment = perms.edit_order_payment;
  const canEditThisOrder = canEditOrder(order);
  const updateStatus = useUpdateOrderStatus();
  const settlePayment = useSettleOrderPayment();
  const { data: events = [] } = useOrderEvents(order?.id);

  const [activeTab, setActiveTab] = useState<'status' | 'details' | 'messages'>('status');
  const [msgLang, setMsgLang] = useState<Lang>('bn');
  const [advInput, setAdvInput] = useState<string>(() => String(getPaymentBreakdown(order).advancePaid));
  const [advMethod, setAdvMethod] = useState<string>(() => {
    const bd = getPaymentBreakdown(order);
    return order.advance_method || (bd.advancePaid === 0 ? 'cod' : '');
  });
  const [editingAdv, setEditingAdv] = useState(false);
  const [showCancelPicker, setShowCancelPicker] = useState(false);
  const [cancelStage, setCancelStage] = useState<CancelStage>('pre_courier');
  const [statusError, setStatusError] = useState<string | null>(null);

  // Smart Delivery / Payment Settlement Prompt state
  const [settlementTrigger, setSettlementTrigger] = useState<'delivered' | 'paid' | null>(null);
  const [partialModeOpen, setPartialModeOpen] = useState(false);
  const [codInput, setCodInput] = useState<string>(() => {
    const bd = getPaymentBreakdown(order);
    return String(bd.codCollected > 0 ? bd.codCollected : '');
  });

  const settlementRef = useRef<HTMLDivElement | null>(null);
  const cancelPickerRef = useRef<HTMLDivElement | null>(null);
  const pointerDownOnBackdropRef = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Keep payment numeric inputs synced if server updates arrive while not actively editing
  useEffect(() => {
    if (!order || editingAdv) return;
    const bd = getPaymentBreakdown(order);
    setAdvInput(String(bd.advancePaid));
    setAdvMethod(order.advance_method || (bd.advancePaid === 0 ? 'cod' : ''));
    if (!partialModeOpen) {
      setCodInput(String(bd.codCollected > 0 ? bd.codCollected : ''));
    }
  }, [order, editingAdv, partialModeOpen]);

  useEffect(() => {
    if (settlementTrigger) {
      settlementRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    }
  }, [settlementTrigger]);

  useEffect(() => {
    if (showCancelPicker) {
      cancelPickerRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    }
  }, [showCancelPicker]);

  const breakdown = getPaymentBreakdown(order);
  const { advancePaid, codCollected, dueAmount } = breakdown;
  const exchangeBreakdown = order.is_exchange ? getExchangeBreakdown(order.items) : null;

  const copy = async (text: string, customToast?: string) => {
    const ok = await copyTextNativeOrWeb(text);
    if (ok) {
      triggerHaptic('success');
      showToast(customToast || t('copied'));
    }
  };

  const normalizedStatus = normalizeOrderStatus(order.status);
  const statusMeta = getOrderStatusMeta(normalizedStatus);

  const handleStatusClick = (next: OrderStatus) => {
    if (!canChangeStatus) return;
    setStatusError(null);
    if (next === 'order_cancelled') {
      triggerHaptic('warning');
      setSettlementTrigger(null);
      const alreadyShipped =
        normalizedStatus === 'order_shipped' ||
        normalizedStatus === 'partly_delivered' ||
        normalizedStatus === 'order_delivered' ||
        normalizedStatus === 'order_completed' ||
        Boolean(order._wasShipped) ||
        getOrderCancelStage(order) === 'post_courier';
      setCancelStage(alreadyShipped ? 'post_courier' : 'pre_courier');
      setShowCancelPicker((v) => !v);
      return;
    }

    setShowCancelPicker(false);
    if (next === 'order_delivered' && dueAmount > 0) {
      triggerHaptic('light');
      setPartialModeOpen(false);
      setCodInput(codCollected > 0 ? String(codCollected) : '');
      setSettlementTrigger('delivered');
      return;
    }

    if (next === normalizedStatus) return;

    triggerHaptic('light');
    setStatusError(null);
    updateStatus.mutate(
      {
        orderId: order.id,
        status: next,
        expectedUpdatedAt: order._offlinePending ? null : order.updated_at,
      },
      {
        onSuccess: () => {
          setStatusError(null);
          triggerHaptic('success');
          showToast(lang === 'bn' ? 'স্ট্যাটাস আপডেট হয়েছে' : 'Status updated');
        },
        onError: (err) => {
          const msg = (err as Error).message;
          setStatusError(msg);
          showToast(msg, { variant: 'error' });
        },
      },
    );
  };

  const handleConfirmCancel = (reasonLabel: string) => {
    if (!canChangeStatus) return;
    setShowCancelPicker(false);
    setStatusError(null);
    triggerHaptic('warning');
    const taggedReason = tagCancelReasonWithStage(reasonLabel, cancelStage);
    updateStatus.mutate(
      {
        orderId: order.id,
        status: 'order_cancelled',
        cancelReason: taggedReason,
        expectedUpdatedAt: order._offlinePending ? null : order.updated_at,
      },
      {
        onSuccess: () => {
          setStatusError(null);
          showToast(
            lang === 'bn'
              ? `অর্ডার ক্যানসেল (${getCancelStageLabel(cancelStage, lang)})`
              : `Order cancelled (${getCancelStageLabel(cancelStage, lang)})`,
          );
        },
        onError: (err) => {
          const msg = (err as Error).message;
          setStatusError(msg);
          showToast(msg, { variant: 'error' });
        },
      },
    );
  };

  const currentCancelStage =
    normalizedStatus === 'order_cancelled' ? getOrderCancelStage(order) : null;

  const handleToggleCancelStage = () => {
    if (!canChangeStatus || normalizedStatus !== 'order_cancelled') return;
    const nextStage: CancelStage =
      currentCancelStage === 'post_courier' ? 'pre_courier' : 'post_courier';
    const nextReason = tagCancelReasonWithStage(order.cancel_reason || '', nextStage);
    triggerHaptic('light');
    updateStatus.mutate(
      {
        orderId: order.id,
        status: 'order_cancelled',
        cancelReason: nextReason,
        expectedUpdatedAt: order._offlinePending ? null : order.updated_at,
      },
      {
        onSuccess: () => {
          showToast(
            lang === 'bn'
              ? `ক্যানসেলের ধরন আপডেট হয়েছে: ${getCancelStageLabel(nextStage, lang)}`
              : `Updated cancel stage: ${getCancelStageLabel(nextStage, lang)}`,
          );
        },
        onError: (err) => showToast((err as Error).message, { variant: 'error' }),
      },
    );
  };

  // 0ms Optimistic payment click — NEVER blindly copies Grand Total into Advance Paid!
  const handlePaymentStatus = (ps: PaymentStatus) => {
    if (!canEditPayment) return;
    if (ps === 'paid') {
      if (dueAmount === 0 && order.payment_status === 'paid') {
        showToast(lang === 'bn' ? 'ইতিমধ্যে সম্পূর্ণ পরিশোধিত' : 'Already fully paid');
        return;
      }
      triggerHaptic('light');
      setShowCancelPicker(false);
      setPartialModeOpen(false);
      setCodInput(codCollected > 0 ? String(codCollected) : '');
      setSettlementTrigger('paid');
      return;
    }

    if (ps === 'partial') {
      triggerHaptic('light');
      setShowCancelPicker(false);
      setPartialModeOpen(true);
      setCodInput(codCollected > 0 ? String(codCollected) : '');
      setSettlementTrigger('paid');
      return;
    }

    triggerHaptic('light');
    setAdvInput('0');
    setAdvMethod('cod');
    settlePayment.mutate(
      {
        orderId: order.id,
        mode: 'unpaid_reset',
        total: order.total,
        originalAdvance: 0,
        codCollected: 0,
        advanceMethod: 'cod',
      },
      {
        onSuccess: () => showToast(lang === 'bn' ? 'আনপেইড হিসেবে আপডেট হয়েছে' : 'Marked as Unpaid'),
        onError: (err) => showToast((err as Error).message, { variant: 'error' }),
      },
    );
  };

  const handleSettleFullCod = () => {
    if (!canEditPayment) return;
    const markDelivered = settlementTrigger === 'delivered';
    setSettlementTrigger(null);
    setPartialModeOpen(false);
    triggerHaptic('success');
    settlePayment.mutate(
      {
        orderId: order.id,
        mode: 'full_cod',
        total: order.total,
        originalAdvance: advancePaid,
        codCollected: Math.max(0, order.total - advancePaid),
        advanceMethod: advMethod,
        markDelivered,
      },
      {
        onSuccess: () =>
          showToast(
            markDelivered
              ? lang === 'bn'
                ? 'ডেলিভারড ও সম্পূর্ণ COD আদায় সেভ হয়েছে'
                : 'Delivered & Full COD collected!'
              : lang === 'bn'
                ? 'সম্পূর্ণ COD আদায় সেভ হয়েছে'
                : 'Full COD collected!',
          ),
        onError: (err) => showToast((err as Error).message, { variant: 'error' }),
      },
    );
  };

  const handleSettlePartialCod = () => {
    if (!canEditPayment) return;
    const enteredCod = Math.max(0, Number(codInput) || 0);
    if (enteredCod <= 0 && advancePaid <= 0) {
      showToast(
        lang === 'bn' ? 'আদায় হওয়া টাকার পরিমাণ লিখুন' : 'Enter the COD amount collected',
        { variant: 'error' },
      );
      return;
    }
    const maxCod = Math.max(0, order.total - advancePaid);
    const clampedCod = Math.min(enteredCod, maxCod);
    const markDelivered = settlementTrigger === 'delivered';
    setSettlementTrigger(null);
    setPartialModeOpen(false);
    triggerHaptic('success');
    settlePayment.mutate(
      {
        orderId: order.id,
        mode: 'partial_cod',
        total: order.total,
        originalAdvance: advancePaid,
        codCollected: clampedCod,
        advanceMethod: advMethod,
        markDelivered,
      },
      {
        onSuccess: () => showToast(lang === 'bn' ? 'আংশিক পেমেন্ট সেভ হয়েছে' : 'Partial payment saved'),
        onError: (err) => showToast((err as Error).message, { variant: 'error' }),
      },
    );
  };

  const handleSettlePendingDelivery = () => {
    if (!canEditPayment) return;
    const markDelivered = settlementTrigger === 'delivered';
    setSettlementTrigger(null);
    setPartialModeOpen(false);
    triggerHaptic('success');
    settlePayment.mutate(
      {
        orderId: order.id,
        mode: 'pending_settlement',
        total: order.total,
        originalAdvance: advancePaid,
        codCollected: 0,
        advanceMethod: advMethod,
        markDelivered,
      },
      {
        onSuccess: () =>
          showToast(
            markDelivered
              ? lang === 'bn'
                ? 'ডেলিভারড (সেটেলমেন্ট বাকি) সেভ হয়েছে'
                : 'Delivered (payment pending settlement)'
              : lang === 'bn'
                ? 'পেমেন্ট পেন্ডিং সেভ হয়েছে'
                : 'Marked pending settlement',
          ),
        onError: (err) => showToast((err as Error).message, { variant: 'error' }),
      },
    );
  };

  const handleAdvanceSave = (nextAdvRaw: string, nextMethod: string) => {
    setEditingAdv(false);
    if (!canEditPayment) return;
    const num = Math.min(Math.max(0, Number(nextAdvRaw) || 0), order.total);
    setAdvInput(String(num));
    if (num === advancePaid && nextMethod === (order.advance_method || 'cod')) return;
    triggerHaptic('success');
    settlePayment.mutate(
      {
        orderId: order.id,
        mode: 'advance_edit',
        total: order.total,
        originalAdvance: num,
        codCollected,
        advanceMethod: nextMethod,
      },
      {
        onSuccess: () =>
          showToast(lang === 'bn' ? 'অগ্রিম পেমেন্ট আপডেট হয়েছে' : 'Advance payment updated'),
        onError: (err) => showToast((err as Error).message, { variant: 'error' }),
      },
    );
  };

  const nextStepAction: {
    next: OrderStatus;
    labelBn: string;
    labelEn: string;
    btnClass: string;
  } | null = (() => {
    switch (normalizedStatus) {
      case 'order_placed':
      case 'payment_onprocess':
      case 'payment_failed':
        return {
          next: 'order_confirmed',
          labelBn: 'কনফার্ম করুন',
          labelEn: 'Confirm',
          btnClass: 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/20',
        };
      case 'order_confirmed':
        return {
          next: 'order_shipped',
          labelBn: 'শিপড করুন',
          labelEn: 'Shipped',
          btnClass: 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm shadow-indigo-600/20',
        };
      case 'order_shipped':
        return {
          next: 'order_delivered',
          labelBn: 'ডেলিভারড',
          labelEn: 'Delivered',
          btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20',
        };
      case 'partly_delivered':
        return {
          next: 'order_delivered',
          labelBn: 'সম্পূর্ণ ডেলিভারড',
          labelEn: 'Full Delivered',
          btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20',
        };
      case 'order_delivered':
        return {
          next: 'order_completed',
          labelBn: 'সম্পন্ন করুন',
          labelEn: 'Complete',
          btnClass: 'bg-teal-600 hover:bg-teal-700 text-white shadow-sm shadow-teal-600/20',
        };
      default:
        return null;
    }
  })();

  const statusByValue = new Map(ORDER_STATUSES.map((s) => [s.value, s]));
  const msgText = generateConfirmationMessage(order, msgLang);
  const partialCodPreview = Math.min(
    Math.max(0, Number(codInput) || 0),
    Math.max(0, order.total - advancePaid),
  );
  const partialDuePreview = Math.max(0, order.total - (advancePaid + partialCodPreview));

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 flex items-end sm:items-center justify-center"
      onPointerDown={(e) => {
        pointerDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pointerDownOnBackdropRef.current && e.target === e.currentTarget) {
          onClose();
        }
        pointerDownOnBackdropRef.current = false;
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl glass-modal rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Top Handle, Customer Header & Close */}
        <div className="px-4 sm:px-5 pt-2.5 pb-3 border-b border-[var(--border-subtle)] shrink-0 space-y-2">
          <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto sm:hidden" />
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-11 h-11 rounded-2xl bg-[var(--primary)]/14 text-[var(--primary)] font-extrabold text-lg flex items-center justify-center shrink-0">
                {(order.name || '?').trim().charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="font-extrabold text-base text-[var(--text)] leading-snug break-words">
                    {order.name}
                  </span>
                  <span className="text-xs font-extrabold text-[var(--primary)] tabular-nums shrink-0">
                    {order.order_no > 0 ? `#${order.order_no}` : lang === 'bn' ? 'কিউ' : 'Queued'}
                  </span>
                </div>
                <div className="text-[11.5px] text-[var(--text-soft)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                  <span className="tabular-nums">{formatDateTime(order.created_at, lang)}</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10.5px] font-bold shrink-0 whitespace-nowrap leading-tight ${statusMeta.pillClass}`}
                  >
                    {getOrderStatusLabel(normalizedStatus, lang)}
                  </span>
                  {order.created_by_name && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-soft)] truncate max-w-[140px]">
                      <User className="w-3 h-3 text-[var(--primary)] shrink-0" />
                      <span className="truncate">{order.created_by_name}</span>
                    </span>
                  )}
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-soft)]"
                    title={getSourceLabel(order.source, lang)}
                  >
                    <SourceIcon source={order.source} className="w-3.5 h-3.5 shrink-0" />
                    <span>{getSourceLabel(order.source, lang)}</span>
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
              className="w-9 h-9 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer tactile shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Sheet Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-[max(24px,env(safe-area-inset-bottom))] space-y-3">
        {/* Top Quick Actions */}
        {canViewPhone ? (
          <div className="grid grid-cols-3 gap-2">
            <a
              href={getTelHref(order.phone)}
              className="h-10 px-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 tactile shadow-xs"
            >
              <Phone className="w-3.5 h-3.5 shrink-0" />
              <span>{t('call')}</span>
            </a>
            <button
              type="button"
              onClick={() =>
                copy(
                  formatCourierCopyText(order),
                  lang === 'bn' ? 'কুরিয়ার তথ্য কপি হয়েছে!' : 'Courier address copied!',
                )
              }
              className="h-10 px-2.5 rounded-2xl glass-sub text-[var(--text)] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer tactile"
            >
              <Truck className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
              <span className="truncate">{lang === 'bn' ? 'কুরিয়ার কপি' : 'Courier'}</span>
            </button>
            <button
              type="button"
              onClick={() => copy(buildOrderDetailsText(order, 'bn'))}
              className="h-10 px-2.5 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] border border-[var(--primary)]/25 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer tactile"
            >
              <Copy className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('copy_details')}</span>
            </button>
          </div>
        ) : (
          <div className="px-3 py-2 rounded-2xl glass-sub flex items-center gap-2 text-[11px] font-semibold text-[var(--text-soft)]">
            <Lock className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
            <span>
              {lang === 'bn'
                ? 'ফোন নম্বর ও কুরিয়ার কপি দেখার অনুমতি নেই'
                : 'Phone & courier copy access is restricted'}
            </span>
          </div>
        )}

        {/* Clean 3-Tab Switcher */}
        <div
          role="tablist"
          aria-label={lang === 'bn' ? 'অর্ডার সেকশন' : 'Order sections'}
          className="p-1 rounded-2xl glass-sub grid grid-cols-3 gap-1"
        >
          {(
            [
              ['status', lang === 'bn' ? 'স্ট্যাটাস ও পেমেন্ট' : 'Status & Pay'],
              ['details', lang === 'bn' ? 'তথ্য ও আইটেম' : 'Info & Items'],
              ['messages', lang === 'bn' ? 'মেসেজ ও হিস্ট্রি' : 'Msg & Log'],
            ] as const
          ).map(([tabId, label]) => {
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab(tabId);
                }}
                className={`py-2 px-1.5 rounded-xl text-[11.5px] font-bold truncate cursor-pointer tactile ${
                  active
                    ? 'bg-[var(--primary)] text-white shadow-xs'
                    : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {activeTab === 'status' && (
          <>
            {/* Organized Order Status Control Card */}
            <section className="rounded-2xl glass-card p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] font-bold text-[var(--text-soft)]">
                    {lang === 'bn' ? 'অর্ডার স্ট্যাটাস' : 'Order Status'}
                  </span>
                </div>

                {canChangeStatus && nextStepAction ? (
                  <button
                    type="button"
                    onClick={() => handleStatusClick(nextStepAction.next)}
                    className={`h-8 px-3 rounded-xl text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer tactile whitespace-nowrap ${nextStepAction.btnClass}`}
                  >
                    <span>{lang === 'bn' ? nextStepAction.labelBn : nextStepAction.labelEn}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                ) : !canChangeStatus ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full glass-sub text-[10.5px] font-bold text-[var(--text-soft)]">
                    <Lock className="w-3 h-3 text-[var(--primary)]" />
                    <span>{lang === 'bn' ? 'স্ট্যাটাস লক' : 'Locked'}</span>
                  </span>
                ) : null}
              </div>

              {statusError && (
                <div className="p-2.5 rounded-xl bg-red-500/12 border border-red-500/30 text-[11.5px] font-semibold text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="flex-1 break-words">{statusError}</span>
                </div>
              )}

              {/* Primary Lifecycle Flow */}
              <div className="flex flex-wrap gap-1.5">
                {PRIMARY_FLOW_STATUSES.map((slug) => {
                  const st = statusByValue.get(slug);
                  if (!st) return null;
                  const isActive = normalizedStatus === slug;
                  return (
                    <button
                      key={slug}
                      type="button"
                      disabled={!canChangeStatus}
                      onClick={() => handleStatusClick(slug)}
                      className={`h-8 px-2.5 rounded-xl border text-[11.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap ${
                        !canChangeStatus ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer tactile'
                      } ${
                        isActive
                          ? st.activeClass
                          : 'glass-sub text-[var(--text)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {isActive ? (
                        <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.75]" />
                      ) : (
                        <span className={`w-2 h-2 rounded-full shrink-0 ${st.dotClass}`} />
                      )}
                      <span>{lang === 'bn' ? st.labelBn : st.labelEn}</span>
                    </button>
                  );
                })}
              </div>

              {/* Secondary / Payment Hold & Exception States */}
              <div className="pt-2 border-t border-dashed border-[var(--border-subtle)] space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {lang === 'bn' ? 'অন্যান্য ও পেমেন্ট স্ট্যাটাস' : 'Hold, Return & Payment States'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SECONDARY_STATUSES.map((slug) => {
                    const st = statusByValue.get(slug);
                    if (!st) return null;
                    const isActive =
                      normalizedStatus === slug || (slug === 'order_cancelled' && showCancelPicker);
                    return (
                      <button
                        key={slug}
                        type="button"
                        disabled={!canChangeStatus}
                        onClick={() => handleStatusClick(slug)}
                        className={`h-7.5 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap ${
                          !canChangeStatus ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer tactile'
                        } ${
                          isActive
                            ? st.activeClass
                            : 'bg-transparent text-[var(--text-soft)] hover:text-[var(--text)] border-[var(--border-subtle)]'
                        }`}
                      >
                        {isActive ? (
                          <Check className="w-3 h-3 shrink-0 stroke-[2.75]" />
                        ) : (
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dotClass}`} />
                        )}
                        <span>{lang === 'bn' ? st.labelBn : st.labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Current Cancelled Stage Badge & 1-Tap Reclassify */}
              {normalizedStatus === 'order_cancelled' && currentCancelStage && !showCancelPicker && (
                <div className="p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-2)]/60 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10.5px] font-bold shrink-0 ${getCancelStageBadgeClass(currentCancelStage)}`}
                    >
                      {getCancelStageLabel(currentCancelStage, lang)}
                    </span>
                    {order.cancel_reason && (
                      <span className="text-[11px] text-[var(--text-soft)] truncate">
                        {formatCancelReasonClean(order.cancel_reason)}
                      </span>
                    )}
                  </div>
                  {canChangeStatus && (
                    <button
                      type="button"
                      onClick={handleToggleCancelStage}
                      className="text-[10.5px] font-bold text-[var(--primary)] hover:underline cursor-pointer shrink-0"
                    >
                      {currentCancelStage === 'post_courier'
                        ? lang === 'bn'
                          ? 'কুরিয়ারের আগে করুন'
                          : 'Set Pre-Courier'
                        : lang === 'bn'
                          ? 'কুরিয়ারের পর করুন'
                          : 'Set Post-Courier'}
                    </button>
                  )}
                </div>
              )}

              {/* Inline Cancel Stage + Reason Picker */}
              {showCancelPicker && (
                <div
                  ref={cancelPickerRef}
                  className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--danger)]">
                      {t('cancel_reason_title')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCancelPicker(false)}
                      className="text-[11px] font-bold text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer"
                    >
                      {t('cancel')}
                    </button>
                  </div>

                  {/* Pre-Courier vs Post-Courier Stage Selector */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCancelStage('pre_courier')}
                      className={`py-2 px-2 rounded-xl border text-left transition-all cursor-pointer ${
                        cancelStage === 'pre_courier'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                          : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)]'
                      }`}
                    >
                      <div className="text-[11.5px] font-extrabold leading-tight">
                        {lang === 'bn' ? 'কুরিয়ারের আগে' : 'Pre-Courier'}
                      </div>
                      <div className={`text-[9.5px] mt-0.5 ${cancelStage === 'pre_courier' ? 'text-white/85' : 'text-[var(--text-soft)]'}`}>
                        {lang === 'bn' ? 'কোনো কুরিয়ার খরচ নেই' : 'No courier fee'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCancelStage('post_courier')}
                      className={`py-2 px-2 rounded-xl border text-left transition-all cursor-pointer ${
                        cancelStage === 'post_courier'
                          ? 'bg-orange-600 text-white border-orange-600 shadow-sm'
                          : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)]'
                      }`}
                    >
                      <div className="text-[11.5px] font-extrabold leading-tight">
                        {lang === 'bn' ? 'কুরিয়ারের পর' : 'Post-Courier'}
                      </div>
                      <div className={`text-[9.5px] mt-0.5 ${cancelStage === 'post_courier' ? 'text-white/85' : 'text-[var(--text-soft)]'}`}>
                        {lang === 'bn' ? 'কুরিয়ারে দেওয়ার পর বাতিল' : 'Cancelled after handover'}
                      </div>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {CANCEL_REASONS.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleConfirmCancel(t(r.key))}
                        className="py-2 px-2.5 rounded-xl glass-card text-xs font-semibold text-[var(--text)] hover:bg-red-500/10 cursor-pointer tactile"
                      >
                        {t(r.key)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Smart COD Settlement Confirmation Prompt */}
            {settlementTrigger && (
              <div
                ref={settlementRef}
                className="p-3.5 rounded-2xl glass-panel border-[var(--primary)]/40 ring-1 ring-[var(--primary)]/25 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-[var(--primary)]">
                      {settlementTrigger === 'delivered'
                        ? lang === 'bn'
                          ? 'ডেলিভারি ও COD পেমেন্ট নিশ্চিত করুন'
                          : 'Confirm Delivery & Payment Settlement'
                        : lang === 'bn'
                          ? 'পেমেন্ট সেটেলমেন্ট নিশ্চিত করুন'
                          : 'Confirm Payment Settlement'}
                    </div>
                    <div className="text-[11px] text-[var(--text-soft)] tabular-nums mt-0.5">
                      {lang === 'bn' ? 'সর্বমোট' : 'Total'}: {fmtBDT(order.total)} ·{' '}
                      {lang === 'bn' ? 'অগ্রিম' : 'Advance'}: {fmtBDT(advancePaid)} ·{' '}
                      <strong className="text-amber-600 dark:text-amber-400">
                        {lang === 'bn' ? 'বাকি' : 'Due'}: {fmtBDT(dueAmount)}
                      </strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSettlementTrigger(null);
                      setPartialModeOpen(false);
                    }}
                    className="w-7 h-7 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={handleSettleFullCod}
                    className="w-full py-2.5 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-between gap-2 cursor-pointer tactile shadow-sm"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        {lang === 'bn'
                          ? `সম্পূর্ণ COD আদায় (${fmtBDT(Math.max(0, order.total - advancePaid))})`
                          : `Full COD Collected (${fmtBDT(Math.max(0, order.total - advancePaid))})`}
                      </span>
                    </span>
                    <span className="text-[10.5px] opacity-90 font-semibold">
                      {lang === 'bn' ? 'বাকি ৳0' : 'Due ৳0'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPartialModeOpen((v) => !v)}
                    className={`w-full py-2.5 px-3 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 cursor-pointer tactile ${
                      partialModeOpen
                        ? 'bg-amber-500/20 border border-amber-500/45 text-amber-800 dark:text-amber-200'
                        : 'glass-sub text-[var(--text)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Banknote className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>
                        {lang === 'bn' ? 'আংশিক টাকা আদায় হয়েছে' : 'Partial Payment Collected'}
                      </span>
                    </span>
                  </button>

                  {partialModeOpen && (
                    <div className="p-2.5 rounded-2xl glass-sub space-y-2">
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] font-semibold text-[var(--text-soft)] shrink-0">
                          {lang === 'bn' ? 'COD আদায় (৳):' : 'COD Collected (৳):'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, order.total - advancePaid)}
                          value={codInput}
                          onChange={(e) => setCodInput(e.target.value)}
                          placeholder="0"
                          className="flex-1 px-3 py-1.5 rounded-xl glass-input text-sm font-bold tabular-nums text-[var(--text)]"
                        />
                      </div>
                      <div className="text-[11px] text-[var(--text-soft)] tabular-nums flex justify-between">
                        <span>
                          {lang === 'bn' ? 'অগ্রিম + COD:' : 'Advance + COD:'}{' '}
                          <strong>{fmtBDT(advancePaid + partialCodPreview)}</strong>
                        </span>
                        <span>
                          {lang === 'bn' ? 'নতুন বাকি:' : 'New Due:'}{' '}
                          <strong className="text-amber-600 dark:text-amber-400">
                            {fmtBDT(partialDuePreview)}
                          </strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleSettlePartialCod}
                        className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer tactile"
                      >
                        {lang === 'bn' ? 'আংশিক পেমেন্ট সেভ করুন' : 'Save Partial Collection'}
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleSettlePendingDelivery}
                    className="w-full py-2.5 px-3 rounded-2xl glass-sub text-[var(--text-soft)] hover:text-[var(--text)] text-xs font-bold flex items-center gap-1.5 cursor-pointer tactile"
                  >
                    <Clock className="w-4 h-4 text-[var(--text-soft)] shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? 'বাকি / কুরিয়ার সেটেলমেন্ট পেন্ডিং'
                        : 'Unpaid / Pending Settlement'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* Payment & Advance Control Card */}
            <section className="rounded-2xl glass-card p-3.5 space-y-2 text-sm">
              <div className="flex justify-between items-center font-bold text-sm text-[var(--primary)]">
                <span>{t('grand_total')}</span>
                <span className="tabular-nums text-base">{fmtBDT(order.total)}</span>
              </div>

              {/* Separated Advance Paid (editable inline when authorized) */}
              <div className="pt-2 border-t border-dashed border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-soft)] font-semibold">
                  {lang === 'bn' ? 'অগ্রিম (Advance)' : 'Advance Paid'}
                </span>
                {canEditPayment ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-soft)]">৳</span>
                    <input
                      type="number"
                      min={0}
                      max={order.total}
                      value={advInput}
                      onFocus={() => setEditingAdv(true)}
                      onChange={(e) => setAdvInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      onBlur={() => handleAdvanceSave(advInput, advMethod)}
                      className="w-20 px-2 py-1 rounded-xl glass-input text-right font-bold tabular-nums text-[var(--text)]"
                    />
                    <PortalSelect
                      compact
                      menuMinWidth={185}
                      value={advMethod}
                      ariaLabel={t('payment_method')}
                      onChange={(nextM) => {
                        setAdvMethod(nextM);
                        handleAdvanceSave(advInput, nextM);
                      }}
                      options={[
                        {
                          value: 'cod',
                          label: 'COD',
                          dotClass: 'bg-amber-500',
                          activeBgClass: 'bg-amber-50 dark:bg-amber-500/20',
                          activeTextClass: 'text-amber-800 dark:text-amber-200',
                          checkClass: 'text-amber-600 dark:text-amber-400',
                        },
                        {
                          value: 'bkash',
                          label: 'bKash',
                          dotClass: 'bg-pink-600',
                          activeBgClass: 'bg-pink-50 dark:bg-pink-500/20',
                          activeTextClass: 'text-pink-800 dark:text-pink-200',
                          checkClass: 'text-pink-600 dark:text-pink-400',
                        },
                        {
                          value: 'nagad',
                          label: 'Nagad',
                          dotClass: 'bg-orange-500',
                          activeBgClass: 'bg-orange-50 dark:bg-orange-500/20',
                          activeTextClass: 'text-orange-800 dark:text-orange-200',
                          checkClass: 'text-orange-600 dark:text-orange-400',
                        },
                        {
                          value: 'rocket',
                          label: 'Rocket',
                          dotClass: 'bg-purple-600',
                          activeBgClass: 'bg-purple-50 dark:bg-purple-500/20',
                          activeTextClass: 'text-purple-800 dark:text-purple-200',
                          checkClass: 'text-purple-600 dark:text-purple-400',
                        },
                        {
                          value: 'bank',
                          label: 'Bank',
                          dotClass: 'bg-blue-600',
                          activeBgClass: 'bg-blue-50 dark:bg-blue-500/20',
                          activeTextClass: 'text-blue-800 dark:text-blue-200',
                          checkClass: 'text-blue-600 dark:text-blue-400',
                        },
                        {
                          value: 'cash',
                          label: 'Cash',
                          dotClass: 'bg-emerald-600',
                          activeBgClass: 'bg-emerald-50 dark:bg-emerald-500/20',
                          activeTextClass: 'text-emerald-800 dark:text-emerald-200',
                          checkClass: 'text-emerald-600 dark:text-emerald-400',
                        },
                      ]}
                    />
                  </div>
                ) : (
                  <span className="font-bold tabular-nums text-[var(--text)]">
                    {fmtBDT(advancePaid)}
                    {order.advance_method ? ` (${capitalizeMethod(order.advance_method)})` : ''}
                  </span>
                )}
              </div>

              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-soft)] font-semibold">
                  {lang === 'bn' ? 'COD আদায় (ডেলিভারিতে)' : 'COD Collected'}
                </span>
                <span className="tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                  {fmtBDT(codCollected)}
                </span>
              </div>

              <div className="flex justify-between pt-1.5 border-t border-dashed border-[var(--border-subtle)] text-xs font-extrabold">
                <span className="text-[var(--text)]">
                  {lang === 'bn' ? 'বাকি টাকা (Remaining Due)' : 'Remaining Due'}
                </span>
                <span
                  className={`tabular-nums ${
                    dueAmount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {dueAmount > 0 ? fmtBDT(dueAmount) : `৳0 · ${t('fully_paid')}`}
                </span>
              </div>

              {/* Segmented Payment Status Control */}
              {canEditPayment ? (
                <div className="pt-1.5">
                  <div className="p-1 rounded-2xl glass-sub grid grid-cols-3 gap-1">
                    {(['unpaid', 'partial', 'paid'] as PaymentStatus[]).map((ps) => {
                      const active = order.payment_status === ps;
                      return (
                        <button
                          key={ps}
                          type="button"
                          onClick={() => handlePaymentStatus(ps)}
                          className={`py-2 rounded-xl text-xs font-bold cursor-pointer tactile ${
                            active
                              ? ps === 'paid'
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : ps === 'partial'
                                  ? 'bg-amber-500 text-white shadow-xs'
                                  : 'bg-red-600 text-white shadow-xs'
                              : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                          }`}
                        >
                          {t(`pay_${ps}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="pt-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--text-soft)]">
                  <span>{t(`pay_${order.payment_status || 'unpaid'}`)}</span>
                  <span className="inline-flex items-center gap-1">
                    <Lock className="w-3 h-3 text-[var(--primary)]" />
                    <span>{lang === 'bn' ? 'পেমেন্ট এডিট সীমিত' : 'Payment locked'}</span>
                  </span>
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'details' && (
          <>
            {/* Customer Info Section */}
            <section className="rounded-2xl glass-sub px-3.5 divide-y divide-dashed divide-[var(--border-subtle)] text-sm">
              <div className="py-2.5 flex items-center gap-2">
                <span className="w-20 text-xs font-semibold text-[var(--text-soft)] shrink-0">
                  {t('m_phone')}
                </span>
                <span className="flex-1 font-semibold tabular-nums text-[var(--text)] break-all">
                  {canViewPhone ? order.phone : maskPhoneNumber(order.phone)}
                </span>
                {canViewPhone && (
                  <button
                    type="button"
                    onClick={() => copy(order.phone)}
                    className="w-7 h-7 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center cursor-pointer tactile"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="py-2.5 flex items-start gap-2">
                <span className="w-20 text-xs font-semibold text-[var(--text-soft)] shrink-0 pt-0.5">
                  {t('m_address')}
                </span>
                <span className="flex-1 text-xs leading-relaxed text-[var(--text)] break-words">
                  {order.address}
                </span>
                <button
                  type="button"
                  onClick={() => copy(order.address)}
                  className="w-7 h-7 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center cursor-pointer tactile shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="py-2.5 flex items-center gap-2">
                <span className="w-20 text-xs font-semibold text-[var(--text-soft)] shrink-0">
                  {t('m_delivery')}
                </span>
                <span className="text-xs font-medium text-[var(--text)]">
                  {order.location === 'inside' ? t('inside_dhaka') : t('outside_dhaka')}
                </span>
              </div>
              {order.notes && (
                <div className="py-2.5 flex items-start gap-2">
                  <span className="w-20 text-xs font-semibold text-[var(--text-soft)] shrink-0">
                    {t('m_notes')}
                  </span>
                  <span className="text-xs text-[var(--text)] whitespace-pre-wrap">{order.notes}</span>
                </div>
              )}
              {order.receipt_link && (
                <div className="py-2.5 flex items-center gap-2">
                  <span className="w-20 text-xs font-semibold text-[var(--text-soft)] shrink-0">
                    {t('m_receipt')}
                  </span>
                  <a
                    href={order.receipt_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-[var(--primary)] underline inline-flex items-center gap-1"
                  >
                    <span>{t('receipt_view')}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
              {normalizedStatus === 'order_cancelled' && order.cancel_reason && (
                <div className="py-2.5 flex items-center gap-2">
                  <span className="w-20 text-xs font-semibold text-[var(--danger)] shrink-0">
                    {lang === 'bn' ? 'ক্যানসেল কারণ' : 'Cancel Reason'}
                  </span>
                  <span className="text-xs font-semibold text-[var(--danger)]">
                    {order.cancel_reason}
                  </span>
                </div>
              )}
            </section>

            {/* Items */}
            <section className="rounded-2xl glass-sub px-3.5 py-2.5">
              <div className="text-[11.5px] font-bold text-[var(--text-soft)] mb-1">
                {t('order_items')}
              </div>
              <div className="divide-y divide-dashed divide-[var(--border-subtle)]">
                {(order.items || []).map((it, idx) => {
                  const itemSub = getItemSubtotal(it);
                  const unitVal = Number(it.unit_price) || (it.qty > 0 ? itemSub / it.qty : 0);
                  return (
                    <div key={idx} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--text)]">
                          {it.name}
                          {it.variant ? ` (${it.variant})` : ''}
                          {it.kind === 'return' ? (
                            <span className="ml-1.5 text-amber-600 dark:text-amber-400 font-bold">
                              [{lang === 'bn' ? 'ফেরত' : 'Return'}]
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-[var(--text-soft)] tabular-nums">
                          {it.short ? `${it.short} · ` : ''}
                          {t('size')} {it.size} · {it.qty} × {fmtBDT(unitVal)}
                        </div>
                      </div>
                      <div
                        className={`text-xs font-bold tabular-nums shrink-0 ${
                          it.kind === 'return'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-[var(--primary)]'
                        }`}
                      >
                        {it.kind === 'return' ? `− ${fmtBDT(itemSub)}` : fmtBDT(itemSub)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Financial Summary */}
            <section className="rounded-2xl glass-card p-3.5 space-y-2 text-sm">
              {order.is_exchange && exchangeBreakdown ? (
                <>
                  {(exchangeBreakdown.sendTotal > 0 || exchangeBreakdown.returnTotal > 0) && (
                    <>
                      <div className="flex justify-between text-xs text-[var(--text-soft)]">
                        <span>{lang === 'bn' ? 'নতুন পণ্যের মূল্য' : 'New Items Total'}</span>
                        <span className="tabular-nums font-semibold text-[var(--text)]">
                          {fmtBDT(exchangeBreakdown.sendTotal)}
                        </span>
                      </div>
                      <div className="flex justify-between text-xs text-amber-700 dark:text-amber-400">
                        <span>{lang === 'bn' ? 'ফেরত পণ্যের মূল্য' : 'Returned Items Total'}</span>
                        <span className="tabular-nums font-semibold">
                          − {fmtBDT(exchangeBreakdown.returnTotal)}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between text-xs text-[var(--text-soft)]">
                    <span>{lang === 'bn' ? 'মূল্যের পার্থক্য' : 'Price Difference'}</span>
                    <span className="tabular-nums font-bold text-[var(--primary)]">
                      {order.product_total > 0
                        ? fmtBDT(order.product_total)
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
                    {fmtBDT(order.product_total)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-xs text-[var(--text-soft)]">
                <span>{t('delivery_charge')}</span>
                <span className="tabular-nums font-semibold text-[var(--text)]">
                  {order.is_free_delivery ? t('free_delivery') : fmtBDT(order.delivery_charge)}
                </span>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between text-xs text-emerald-600">
                  <span>{t('discount')}</span>
                  <span className="tabular-nums font-semibold">− {fmtBDT(order.discount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-dashed border-[var(--border-strong)] font-bold text-base text-[var(--primary)]">
                <span>{t('grand_total')}</span>
                <span className="tabular-nums">{fmtBDT(order.total)}</span>
              </div>
              {order.advance_method && (
                <div className="flex justify-between text-[11px] text-[var(--text-soft)]">
                  <span>{t('payment_method')}</span>
                  <span className="font-semibold text-[var(--text)]">
                    {capitalizeMethod(order.advance_method)}
                  </span>
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'messages' && (
          <div className="space-y-2.5">
            {/* Confirmation Message Card — directly expanded in Messages Tab */}
            <section className="rounded-2xl glass-card p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--primary)]">
                  <MessageSquareText className="w-3.5 h-3.5" />
                  <span>{t('call_msg_section')}</span>
                </span>
                <div className="flex gap-1 p-0.5 glass-sub rounded-xl">
                  <button
                    type="button"
                    onClick={() => setMsgLang('bn')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      msgLang === 'bn' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-soft)]'
                    }`}
                  >
                    বাংলা
                  </button>
                  <button
                    type="button"
                    onClick={() => setMsgLang('en')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      msgLang === 'en' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-soft)]'
                    }`}
                  >
                    English
                  </button>
                </div>
              </div>

              <pre className="glass-sub rounded-2xl p-2.5 text-xs whitespace-pre-wrap font-sans max-h-44 overflow-y-auto text-[var(--text)]">
                {msgText}
              </pre>

              <button
                type="button"
                onClick={() => copy(msgText)}
                className="w-full py-2.5 rounded-2xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{t('copy_message')}</span>
              </button>

              {/* Status-Aware 1-Tap Quick Replies */}
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
                <div className="text-[10.5px] font-bold text-[var(--text-soft)]">
                  {lang === 'bn' ? 'দ্রুত রিপ্লাই কপি করুন' : 'Quick Reply Copy'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    {
                      label: lang === 'bn' ? 'কনফার্ম' : 'Confirmed',
                      text: `আসসালামু আলাইকুম ${order.name}, আপনার অর্ডার #${order.order_no} (মোট ৳${order.total}) কনফার্ম করা হয়েছে। ধন্যবাদ সাথে থাকার জন্য 🌸`,
                    },
                    {
                      label: lang === 'bn' ? 'পার্সেল প্রেরণ' : 'Dispatched',
                      text: `আসসালামু আলাইকুম ${order.name}, আপনার অর্ডার #${order.order_no} পাঠানো হয়েছে। ডেলিভারি ম্যান কল দিলে অনুগ্রহ করে রিসিভ করবেন (বকেয়া: ৳${dueAmount})। 🌸`,
                    },
                    {
                      label: lang === 'bn' ? 'বকেয়া রিমাইন্ডার' : 'Due Note',
                      text: `প্রিয় ${order.name}, আপনার অর্ডার #${order.order_no}-এর বকেয়া ৳${dueAmount}। অনুগ্রহ করে পেমেন্ট সম্পন্ন হলে আমাদের জানান। ধন্যবাদ 🌸`,
                    },
                    {
                      label: lang === 'bn' ? 'ঠিকানা যাচাই' : 'Check Address',
                      text: `আসসালামু আলাইকুম ${order.name}, আপনার অর্ডার #${order.order_no}-এর ঠিকানাটি একবার যাচাই করবেন: "${order.address}" — কোনো পরিবর্তন থাকলে জানাবেন। 🌸`,
                    },
                  ].map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => copy(q.text)}
                      className="h-7 px-2.5 rounded-xl glass-sub text-[10.5px] font-bold text-[var(--primary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-2.5 h-2.5" />
                      <span>{q.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Order History */}
            <details open className="group rounded-2xl glass-sub px-3.5 py-2">
              <summary className="text-xs font-bold text-[var(--primary)] cursor-pointer flex items-center justify-between gap-2 py-1 list-none">
                <span className="inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  <span>{t('order_history')}</span>
                </span>
                <ChevronDown className="w-3.5 h-3.5 group-open:rotate-180" />
              </summary>
              <div className="pt-2 space-y-1.5 max-h-44 overflow-y-auto text-[11.5px]">
                {events.length === 0 ? (
                  <div className="text-[var(--text-soft)] py-1">
                    {lang === 'bn' ? 'কোনো ইতিহাস নেই' : 'No history yet'}
                  </div>
                ) : (
                  events.map((ev) => {
                    const actionLabels: Record<string, string> =
                      lang === 'bn'
                        ? {
                            created: 'অর্ডার তৈরি হয়েছে',
                            updated: 'অর্ডার আপডেট হয়েছে',
                            status_changed: 'স্ট্যাটাস পরিবর্তন হয়েছে',
                            payment_settled: 'পেমেন্ট সেটেল হয়েছে',
                            payment_changed: 'পেমেন্ট পরিবর্তন হয়েছে',
                            soft_deleted: 'অর্ডার ডিলিট হয়েছে',
                            restored: 'অর্ডার রিস্টোর হয়েছে',
                          }
                        : {
                            created: 'Order created',
                            updated: 'Order updated',
                            status_changed: 'Status changed',
                            payment_settled: 'Payment settled',
                            payment_changed: 'Payment updated',
                            soft_deleted: 'Order deleted',
                            restored: 'Order restored',
                          };
                    const actionLabel = actionLabels[ev.action] || ev.action;
                    const detailEntries = ev.detail ? Object.entries(ev.detail) : [];
                    return (
                      <div
                        key={ev.id}
                        className="flex items-start justify-between gap-2 py-1 border-t border-dashed border-[var(--border-subtle)]"
                      >
                        <div>
                          <span className="font-bold text-[var(--text)]">
                            {ev.staff_name || (lang === 'bn' ? 'সিস্টম' : 'System')}
                          </span>{' '}
                          <span className="text-[var(--text-soft)]">· {actionLabel}</span>
                          {detailEntries.length > 0 && (
                            <div className="text-[10.5px] text-[var(--text-soft)] break-words">
                              {detailEntries
                                .map(([k, v]) => {
                                  const valStr =
                                    ev.action === 'status_changed' && (k === 'from' || k === 'to')
                                      ? getOrderStatusLabel(v, lang)
                                      : String(v);
                                  return `${k}: ${valStr}`;
                                })
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                        <span className="text-[10.5px] text-[var(--text-soft)] tabular-nums shrink-0">
                          {formatDateTime(ev.created_at, lang)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </details>

            {/* Call Guide */}
            <details className="group rounded-2xl glass-sub px-3.5 py-2">
              <summary className="text-xs font-bold text-[var(--primary)] cursor-pointer flex items-center justify-between gap-2 py-1 list-none">
                <span className="inline-flex items-center gap-1.5">
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>{t('call_guide')}</span>
                </span>
                <ChevronDown className="w-3.5 h-3.5 group-open:rotate-180" />
              </summary>
              <ol className="list-decimal ml-4 mt-1.5 space-y-1 text-xs text-[var(--text-soft)] pb-1">
                <li>{t('guide_1')}</li>
                <li>{t('guide_2')}</li>
                <li>{t('guide_3')}</li>
                <li>{t('guide_4')}</li>
                <li>{t('guide_5')}</li>
              </ol>
            </details>
          </div>
        )}

        {/* Clean Bottom Footer — Edit Only When Authorized */}
        {canEditThisOrder ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              onEdit(order);
            }}
            className="w-full h-11 rounded-2xl bg-[var(--primary)]/12 hover:bg-[var(--primary)]/18 text-[var(--primary)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{t('edit')}</span>
          </button>
        ) : (
          <div className="w-full py-2.5 rounded-2xl glass-sub text-[var(--text-soft)] text-xs font-semibold flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[var(--primary)]" />
            <span>
              {lang === 'bn'
                ? 'এই অর্ডার এডিট করার অনুমতি নেই'
                : 'You do not have permission to edit this order'}
            </span>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
