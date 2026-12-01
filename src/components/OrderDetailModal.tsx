import React, { useEffect, useState } from 'react';
import {
  Phone,
  Copy,
  X,
  Image as ImageIcon,
  FileText,
  Printer,
  Pencil,
  Trash2,
  ExternalLink,
  History,
} from 'lucide-react';
import type { CompanySettings, Order, OrderStatus, PaymentStatus } from '@/types';
import { useI18n, type Lang } from '@/i18n';
import {
  buildOrderDetailsText,
  computePaymentStatus,
  fmtBDT,
  formatDateTime,
  generateConfirmationMessage,
  getDueAmount,
  getPaidAmount,
} from '@/lib/format';
import { getTelHref } from '@/lib/phone';
import { copyTextNativeOrWeb, isNativeApp } from '@/lib/native';
import {
  downloadReceiptImage,
  downloadReceiptPdf,
  printSingleReceipt,
} from '@/lib/receipt';
import {
  useOrderEvents,
  useUpdateOrderPayment,
  useUpdateOrderStatus,
} from '@/hooks/useAppData';
import { useToast } from '@/hooks/useToast';
import { SourceLabelInline } from './SourceBadge';

interface OrderDetailModalProps {
  order: Order | null;
  company: CompanySettings;
  onClose: () => void;
  onEdit: (order: Order) => void;
  onDelete: (order: Order) => void;
}

const CANCEL_REASONS = [
  { id: 'customer_declined', key: 'reason_customer_declined' },
  { id: 'wrong_entry', key: 'reason_wrong_entry' },
  { id: 'duplicate', key: 'reason_duplicate' },
  { id: 'other', key: 'reason_other' },
];

export const OrderDetailModal: React.FC<OrderDetailModalProps> = ({
  order,
  company,
  onClose,
  onEdit,
  onDelete,
}) => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const updateStatus = useUpdateOrderStatus();
  const updatePayment = useUpdateOrderPayment();
  const { data: events = [] } = useOrderEvents(order?.id);

  const [msgLang, setMsgLang] = useState<Lang>(lang);
  const [advInput, setAdvInput] = useState<string>('0');
  const [advMethod, setAdvMethod] = useState<string>('');
  const [showCancelPicker, setShowCancelPicker] = useState(false);
  const [busyReceipt, setBusyReceipt] = useState<'img' | 'pdf' | null>(null);

  useEffect(() => {
    if (order) {
      setAdvInput(String(getPaidAmount(order)));
      setAdvMethod(order.advance_method || '');
      setShowCancelPicker(false);
    }
  }, [order]);

  if (!order) return null;

  const paid = getPaidAmount(order);
  const due = getDueAmount(order);

  const copy = async (text: string) => {
    const ok = await copyTextNativeOrWeb(text);
    if (ok) showToast(t('copied'));
  };

  const handleStatusClick = async (next: OrderStatus) => {
    if (next === 'cancelled') {
      setShowCancelPicker(true);
      return;
    }
    try {
      await updateStatus.mutateAsync({
        orderId: order.id,
        status: next,
        expectedUpdatedAt: order.updated_at,
      });
      showToast(lang === 'bn' ? 'স্ট্যাটাস আপডেট হয়েছে' : 'Status updated');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleConfirmCancel = async (reasonLabel: string) => {
    try {
      await updateStatus.mutateAsync({
        orderId: order.id,
        status: 'cancelled',
        cancelReason: reasonLabel,
        expectedUpdatedAt: order.updated_at,
      });
      setShowCancelPicker(false);
      showToast(lang === 'bn' ? 'অর্ডার ক্যানসেল হয়েছে' : 'Order cancelled');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handlePaymentStatus = async (ps: PaymentStatus) => {
    const currentPaid = getPaidAmount(order);
    if (ps === 'partial' && (currentPaid <= 0 || currentPaid >= order.total)) {
      showToast(
        lang === 'bn' ? 'প্রথমে নিচে অগ্রিম টাকার পরিমাণ লিখুন' : 'Enter advance amount first',
        { variant: 'error' },
      );
      return;
    }
    try {
      await updatePayment.mutateAsync({
        orderId: order.id,
        advanceAmount:
          ps === 'unpaid' ? 0 : ps === 'paid' ? order.total : currentPaid,
        advanceMethod: advMethod,
        paymentStatus: ps,
      });
      showToast(lang === 'bn' ? 'পেমেন্ট আপডেট হয়েছে' : 'Payment updated');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleAdvanceSave = async (nextAdvRaw: string, nextMethod: string) => {
    const num = Math.max(0, Number(nextAdvRaw) || 0);
    const nextPayStatus = computePaymentStatus(order.total, num);
    try {
      await updatePayment.mutateAsync({
        orderId: order.id,
        advanceAmount: num,
        advanceMethod: nextMethod,
        paymentStatus: nextPayStatus,
      });
      showToast(lang === 'bn' ? 'অগ্রিম আপডেট হয়েছে' : 'Advance updated');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleReceiptImg = async () => {
    setBusyReceipt('img');
    try {
      await downloadReceiptImage(order, company, lang, isNativeApp());
      showToast(lang === 'bn' ? 'রিসিপ্ট ছবি তৈরি হয়েছে' : 'Receipt image ready');
    } catch {
      showToast(t('error_generic'), { variant: 'error' });
    } finally {
      setBusyReceipt(null);
    }
  };

  const handleReceiptPdf = async () => {
    setBusyReceipt('pdf');
    try {
      await downloadReceiptPdf(order, company, lang, isNativeApp());
      showToast(lang === 'bn' ? 'রিসিপ্ট PDF তৈরি হয়েছে' : 'Receipt PDF ready');
    } catch {
      showToast(t('error_generic'), { variant: 'error' });
    } finally {
      setBusyReceipt(null);
    }
  };

  const statusBadgeColors: Record<OrderStatus, string> = {
    pending: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    confirmed: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
    delivered: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    cancelled: 'bg-red-500/15 text-red-700 dark:text-red-300',
  };

  const msgText = generateConfirmationMessage(order, msgLang);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[var(--surface)] rounded-t-2xl sm:rounded-2xl border border-[var(--border)] p-4 sm:p-5 max-h-[92vh] overflow-y-auto shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center text-[var(--text-soft)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto mb-3 sm:hidden" />

        {/* Header */}
        <div className="flex items-center gap-3 pr-10 mb-3.5">
          <div className="w-11 h-11 rounded-full bg-[#0866FF]/12 text-[var(--primary)] font-extrabold text-lg flex items-center justify-center shrink-0">
            {(order.name || '?').trim().charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-extrabold text-base text-[var(--text)] truncate">
                {order.name}
              </span>
              <span className="text-xs font-extrabold text-[var(--primary)] tabular-nums">
                #{order.order_no}
              </span>
            </div>
            <div className="text-[11.5px] text-[var(--text-soft)] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
              <span>{formatDateTime(order.created_at, lang)}</span>
              <span>·</span>
              <SourceLabelInline source={order.source} lang={lang} />
              {order.created_by_name && (
                <>
                  <span>·</span>
                  <span>{order.created_by_name}</span>
                </>
              )}
            </div>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${statusBadgeColors[order.status]}`}
          >
            {t(`st_${order.status}`)}
          </span>
        </div>

        {/* Top Call & Copy Actions */}
        <div className="grid grid-cols-2 gap-2 mb-3">
          <a
            href={getTelHref(order.phone)}
            className="py-2.5 px-3 rounded-xl bg-[#2E7D32] text-white font-bold text-sm flex items-center justify-center gap-2"
          >
            <Phone className="w-4 h-4" />
            <span>{t('call')}</span>
          </a>
          <button
            type="button"
            onClick={() => copy(buildOrderDetailsText(order, lang))}
            className="py-2.5 px-3 rounded-xl bg-[#0866FF]/10 text-[var(--primary)] border border-[#0866FF]/25 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Copy className="w-4 h-4" />
            <span>{t('copy_details')}</span>
          </button>
        </div>

        {/* Customer Info Section */}
        <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3.5 divide-y divide-dashed divide-[var(--border)] text-sm mb-3">
          <div className="py-2.5 flex items-center gap-2">
            <span className="w-20 text-xs font-semibold text-[var(--text-soft)] shrink-0">
              {t('m_phone')}
            </span>
            <span className="flex-1 font-semibold tabular-nums text-[var(--text)] break-all">
              {order.phone}
            </span>
            <button
              type="button"
              onClick={() => copy(order.phone)}
              className="w-7 h-7 rounded-lg bg-[#0866FF]/10 text-[var(--primary)] flex items-center justify-center cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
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
              className="w-7 h-7 rounded-lg bg-[#0866FF]/10 text-[var(--primary)] flex items-center justify-center cursor-pointer shrink-0"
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
          {order.status === 'cancelled' && order.cancel_reason && (
            <div className="py-2.5 flex items-center gap-2">
              <span className="w-20 text-xs font-semibold text-[var(--danger)] shrink-0">
                {lang === 'bn' ? 'ক্যানসেল কারণ' : 'Cancel Reason'}
              </span>
              <span className="text-xs font-semibold text-[var(--danger)]">
                {order.cancel_reason}
              </span>
            </div>
          )}
        </div>

        {/* Items */}
        <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3.5 py-2 mb-3">
          <div className="text-xs font-bold text-[var(--text-soft)] mb-1">{t('order_items')}</div>
          <div className="divide-y divide-dashed divide-[var(--border)]">
            {(order.items || []).map((it, idx) => (
              <div key={idx} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {it.name}
                    {it.variant ? ` (${it.variant})` : ''}
                    {it.kind === 'return' ? (
                      <span className="ml-1.5 text-amber-600 font-bold">
                        [{lang === 'bn' ? 'ফেরত' : 'Return'}]
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11px] text-[var(--text-soft)] tabular-nums">
                    {t('size')} {it.size} · {it.qty} × {fmtBDT(it.unit_price)}
                  </div>
                </div>
                <div className="text-xs font-bold text-[var(--primary)] tabular-nums">
                  {fmtBDT(it.subtotal)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Billing + Inline Advance Edit */}
        <div className="rounded-xl border border-[var(--border)] p-3.5 space-y-1.5 text-sm mb-3">
          <div className="flex justify-between text-xs text-[var(--text-soft)]">
            <span>{t('product_total')}</span>
            <span className="tabular-nums font-semibold text-[var(--text)]">
              {fmtBDT(order.product_total)}
            </span>
          </div>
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

          <div className="pt-2 border-t border-dashed border-[var(--border)] flex items-center justify-between gap-2 text-xs">
            <span className="text-[var(--text-soft)] font-semibold">{t('advance_payment')}</span>
            <div className="flex items-center gap-1.5">
              <span>৳</span>
              <input
                type="number"
                min={0}
                value={advInput}
                onChange={(e) => setAdvInput(e.target.value)}
                onBlur={() => handleAdvanceSave(advInput, advMethod)}
                className="w-20 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-right font-bold tabular-nums text-[var(--text)]"
              />
              {Number(advInput) > 0 && (
                <select
                  value={advMethod}
                  onChange={(e) => {
                    setAdvMethod(e.target.value);
                    handleAdvanceSave(advInput, e.target.value);
                  }}
                  className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs font-semibold text-[var(--text)]"
                >
                  <option value="">—</option>
                  <option value="bkash">bKash</option>
                  <option value="nagad">Nagad</option>
                  <option value="rocket">Rocket</option>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                </select>
              )}
            </div>
          </div>

          {paid > 0 && (
            <div className="flex justify-between text-xs font-bold">
              <span className="text-[var(--text-soft)]">
                {due > 0 ? t('due_amount') : t('paid_status')}
              </span>
              <span
                className={`tabular-nums ${
                  due > 0 ? 'text-amber-600' : 'text-emerald-600'
                }`}
              >
                {due > 0 ? fmtBDT(due) : t('fully_paid')}
              </span>
            </div>
          )}
        </div>

        {/* Order Status Buttons (4 states including delivered!) */}
        <div className="grid grid-cols-4 gap-1.5 mb-2">
          {(['pending', 'confirmed', 'delivered', 'cancelled'] as OrderStatus[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => handleStatusClick(st)}
              className={`py-2 px-1 rounded-lg border text-[11.5px] font-bold cursor-pointer transition-colors ${
                order.status === st
                  ? st === 'pending'
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300'
                    : st === 'confirmed'
                      ? 'bg-blue-500/15 border-blue-500/50 text-blue-700 dark:text-blue-300'
                      : st === 'delivered'
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-500/15 border-red-500/50 text-red-700 dark:text-red-300'
                  : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-soft)]'
              }`}
            >
              {t(`st_${st}`)}
            </button>
          ))}
        </div>

        {/* Mandatory Cancel Reason Picker */}
        {showCancelPicker && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 mb-3">
            <div className="text-xs font-bold text-[var(--danger)] mb-2">
              {t('cancel_reason_title')}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {CANCEL_REASONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleConfirmCancel(t(r.key))}
                  className="py-2 px-2.5 rounded-lg bg-[var(--surface)] border border-red-500/30 text-xs font-semibold text-[var(--text)] hover:bg-red-500/10 cursor-pointer"
                >
                  {t(r.key)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Payment Status Buttons */}
        <div className="grid grid-cols-3 gap-1.5 mb-3">
          {(['unpaid', 'partial', 'paid'] as PaymentStatus[]).map((ps) => (
            <button
              key={ps}
              type="button"
              onClick={() => handlePaymentStatus(ps)}
              className={`py-2 rounded-lg border text-xs font-bold cursor-pointer ${
                order.payment_status === ps
                  ? ps === 'paid'
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                    : ps === 'partial'
                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300'
                      : 'bg-red-500/15 border-red-500/50 text-red-700 dark:text-red-300'
                  : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-soft)]'
              }`}
            >
              {t(`pay_${ps}`)}
            </button>
          ))}
        </div>

        {/* Order Audit History */}
        <details className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3.5 py-2 mb-2.5">
          <summary className="text-xs font-bold text-[var(--primary)] cursor-pointer flex items-center gap-1.5 py-1">
            <History className="w-3.5 h-3.5" />
            <span>{t('order_history')}</span>
          </summary>
          <div className="pt-2 space-y-1.5 max-h-40 overflow-y-auto text-[11.5px]">
            {events.length === 0 ? (
              <div className="text-[var(--text-soft)] py-1">
                {lang === 'bn' ? 'কোনো ইতিহাস নেই' : 'No history yet'}
              </div>
            ) : (
              events.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-2 py-1 border-t border-dashed border-[var(--border)]"
                >
                  <div>
                    <span className="font-bold text-[var(--text)]">
                      {ev.staff_name || 'System'}
                    </span>{' '}
                    <span className="text-[var(--text-soft)]">· {ev.action}</span>
                    {ev.detail && Object.keys(ev.detail).length > 0 && (
                      <div className="text-[10.5px] text-[var(--text-soft)]">
                        {JSON.stringify(ev.detail)}
                      </div>
                    )}
                  </div>
                  <span className="text-[10.5px] text-[var(--text-soft)] tabular-nums shrink-0">
                    {formatDateTime(ev.created_at, lang)}
                  </span>
                </div>
              ))
            )}
          </div>
        </details>

        {/* Call Guide */}
        <details className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3.5 py-2 mb-2.5">
          <summary className="text-xs font-bold text-[var(--primary)] cursor-pointer py-1">
            {t('call_guide')}
          </summary>
          <ol className="list-decimal ml-4 mt-1.5 space-y-1 text-xs text-[var(--text-soft)] pb-1">
            <li>{t('guide_1')}</li>
            <li>{t('guide_2')}</li>
            <li>{t('guide_3')}</li>
            <li>{t('guide_4')}</li>
            <li>{t('guide_5')}</li>
          </ol>
        </details>

        {/* Customer Message */}
        <details className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3.5 py-2 mb-3">
          <summary className="text-xs font-bold text-[var(--primary)] cursor-pointer py-1">
            {t('call_msg_section')}
          </summary>
          <div className="mt-2">
            <div className="flex gap-1.5 p-1 bg-[var(--surface)] border border-[var(--border)] rounded-lg mb-2">
              <button
                type="button"
                onClick={() => setMsgLang('bn')}
                className={`flex-1 py-1 rounded text-xs font-semibold cursor-pointer ${
                  msgLang === 'bn' ? 'bg-[#0866FF] text-white' : 'text-[var(--text-soft)]'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => setMsgLang('en')}
                className={`flex-1 py-1 rounded text-xs font-semibold cursor-pointer ${
                  msgLang === 'en' ? 'bg-[#0866FF] text-white' : 'text-[var(--text-soft)]'
                }`}
              >
                English
              </button>
            </div>
            <pre className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-2.5 text-xs whitespace-pre-wrap font-sans max-h-40 overflow-y-auto text-[var(--text)] mb-2">
              {msgText}
            </pre>
            <button
              type="button"
              onClick={() => copy(msgText)}
              className="w-full py-2 rounded-lg bg-[#0866FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{t('copy_message')}</span>
            </button>
          </div>
        </details>

        {/* Receipt & Edit/Delete Footer */}
        <div className="grid grid-cols-3 gap-2 mb-2">
          <button
            type="button"
            disabled={busyReceipt !== null}
            onClick={handleReceiptImg}
            className="py-2.5 rounded-xl bg-[#0866FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>{busyReceipt === 'img' ? '...' : t('receipt_img')}</span>
          </button>
          <button
            type="button"
            disabled={busyReceipt !== null}
            onClick={handleReceiptPdf}
            className="py-2.5 rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{busyReceipt === 'pdf' ? '...' : 'PDF'}</span>
          </button>
          <button
            type="button"
            onClick={() => printSingleReceipt(order, company, lang)}
            className="py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t('print_list')}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onEdit(order);
            }}
            className="py-2.5 rounded-xl bg-blue-500/10 text-[var(--primary)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{t('edit')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onDelete(order);
            }}
            className="py-2.5 rounded-xl bg-red-500/10 text-[var(--danger)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t('delete')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
