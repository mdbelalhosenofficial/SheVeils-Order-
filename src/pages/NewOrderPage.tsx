import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  FileText,
  History,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import {
  useCreateOrder,
  useCustomerLookup,
  useProducts,
  useSettings,
  useSizes,
  useUpdateOrder,
} from '@/hooks/useAppData';
import {
  checkAddressQuality,
  formatBdPhoneInput,
  isValidBdPhone,
} from '@/lib/phone';
import { fmtBDT, formatDateShort } from '@/lib/format';
import { getMediaUrl } from '@/lib/supabase';
import { ORDER_SOURCES, SourceIcon } from '@/components/SourceBadge';
import { PreSaveSummaryModal } from '@/components/PreSaveSummaryModal';
import { SuccessModal } from '@/components/SuccessModal';
import { QuotationModal } from '@/components/QuotationModal';
import type { Order, OrderLocation, OrderSource, PendingOrderPayload } from '@/types';

interface DraftItem {
  kind: 'new' | 'return';
  product_id: string | null;
  name: string;
  short: string;
  variant: string;
  size: string;
  qty: number;
  unit_price: number;
}

const DEFAULT_DELIVERY = { inside: 80, outside: 120 };

export const NewOrderPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { staff } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const { data: products = [] } = useProducts();
  const { data: sizes = [] } = useSizes();
  const { data: settings } = useSettings();
  const createOrder = useCreateOrder();
  const updateOrder = useUpdateOrder();

  const deliveryCfg = settings?.delivery || DEFAULT_DELIVERY;
  const activeProducts = useMemo(() => products.filter((p) => p.active !== false), [products]);

  // Edit mode state
  const editOrder = (location.state as { editOrder?: Order } | null)?.editOrder ?? null;
  const isEditMode = Boolean(editOrder);

  const [source, setSource] = useState<OrderSource>('messenger');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptLink, setReceiptLink] = useState('');

  const [isExchange, setIsExchange] = useState(false);
  const [exchangeKind, setExchangeKind] = useState<'new' | 'return'>('new');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [selectedVariant, setSelectedVariant] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [itemQty, setItemQty] = useState<number>(1);
  const [cart, setCart] = useState<DraftItem[]>([]);

  const [deliveryLoc, setDeliveryLoc] = useState<OrderLocation>('inside');
  const [deliveryCharge, setDeliveryCharge] = useState<number>(deliveryCfg.inside);
  const [isFreeDelivery, setIsFreeDelivery] = useState(false);
  const [discount, setDiscount] = useState<number>(0);
  const [advanceAmount, setAdvanceAmount] = useState<number>(0);
  const [advanceMethod, setAdvanceMethod] = useState<string>('');

  const [showReview, setShowReview] = useState(false);
  const [showQuote, setShowQuote] = useState(false);
  const [savedModal, setSavedModal] = useState<{
    order: Order;
    offlineQueued?: boolean;
  } | null>(null);

  const [autoFilledPhone, setAutoFilledPhone] = useState<string>('');

  // Select default product & size when catalog loads
  useEffect(() => {
    if (!selectedProductId && activeProducts.length > 0) {
      setSelectedProductId(activeProducts[0].id);
      setSelectedVariant('');
    }
  }, [activeProducts, selectedProductId]);

  useEffect(() => {
    if (!selectedSize && sizes.length > 0) {
      setSelectedSize(sizes[0].name);
    }
  }, [sizes, selectedSize]);

  // Sync delivery charge when settings load (if untouched in new mode)
  useEffect(() => {
    if (!isEditMode) {
      setDeliveryCharge(deliveryLoc === 'inside' ? deliveryCfg.inside : deliveryCfg.outside);
    }
  }, [deliveryCfg.inside, deliveryCfg.outside, deliveryLoc, isEditMode]);

  // Populate form when entering Edit Mode
  useEffect(() => {
    if (!editOrder) return;
    setSource(editOrder.source || 'other');
    setPhone(editOrder.phone || '');
    setName(editOrder.name || '');
    setAddress(editOrder.address || '');
    setNotes(editOrder.notes || '');
    setReceiptLink(editOrder.receipt_link || '');
    setIsExchange(Boolean(editOrder.is_exchange));
    setDeliveryLoc(editOrder.location || 'inside');
    setDeliveryCharge(Number(editOrder.delivery_charge) || 0);
    setIsFreeDelivery(Boolean(editOrder.is_free_delivery));
    setDiscount(Number(editOrder.discount) || 0);
    setAdvanceAmount(Number(editOrder.advance_amount) || 0);
    setAdvanceMethod(editOrder.advance_method || '');
    setCart(
      (editOrder.items || []).map((it) => ({
        kind: it.kind || 'new',
        product_id: it.product_id ?? null,
        name: it.name,
        short: it.short,
        variant: it.variant || '',
        size: it.size || '',
        qty: Number(it.qty) || 1,
        unit_price: Number(it.unit_price) || 0,
      })),
    );
    setAutoFilledPhone(editOrder.phone || '');
  }, [editOrder]);

  // Customer lookup & 7-day duplicate check
  const { data: lookup } = useCustomerLookup(phone);
  useEffect(() => {
    if (isEditMode || !lookup?.found) return;
    if (lookup.phone_norm && lookup.phone_norm === autoFilledPhone) return;
    if (!name.trim() && lookup.name) setName(lookup.name);
    if (!address.trim() && lookup.address) setAddress(lookup.address);
    if (!notes.trim() && lookup.notes) setNotes(lookup.notes);
    setAutoFilledPhone(lookup.phone_norm);
  }, [address, autoFilledPhone, isEditMode, lookup, name, notes]);

  const selectedProduct = useMemo(
    () => activeProducts.find((p) => p.id === selectedProductId) || activeProducts[0],
    [activeProducts, selectedProductId],
  );

  const handleSelectProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    setSelectedVariant('');
    setItemQty(1);
  };

  const handleAddToCart = () => {
    if (!selectedProduct) return;
    const variants = selectedProduct.variants || [];
    if (variants.length > 0 && !selectedVariant) {
      showToast(t('variant_required'), { variant: 'error' });
      return;
    }
    const sizeVal = selectedSize || (sizes[0]?.name ?? 'Free');
    const kind: 'new' | 'return' = isExchange ? exchangeKind : 'new';
    const unitPrice = isExchange ? 0 : Number(selectedProduct.price) || 0;

    setCart((prev) => {
      const idx = prev.findIndex(
        (it) =>
          it.kind === kind &&
          it.name === selectedProduct.name &&
          it.variant === selectedVariant &&
          it.size === sizeVal,
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + itemQty };
        return next;
      }
      return [
        ...prev,
        {
          kind,
          product_id: selectedProduct.id,
          name: selectedProduct.name,
          short: selectedProduct.short,
          variant: selectedVariant,
          size: sizeVal,
          qty: itemQty,
          unit_price: unitPrice,
        },
      ];
    });
    setItemQty(1);
    showToast(t('added'), { durationMs: 1400 });
  };

  const updateCartQty = (idx: number, delta: number) => {
    setCart((prev) => {
      const next = [...prev];
      const newQty = next[idx].qty + delta;
      if (newQty <= 0) {
        next.splice(idx, 1);
      } else {
        next[idx] = { ...next[idx], qty: newQty };
      }
      return next;
    });
  };

  const removeCartItem = (idx: number) => {
    setCart((prev) => prev.filter((_, i) => i !== idx));
  };

  // Calculations
  const productTotal = useMemo(() => {
    if (isExchange) return 0;
    return cart
      .filter((it) => it.kind !== 'return')
      .reduce((sum, it) => sum + it.unit_price * it.qty, 0);
  }, [cart, isExchange]);

  const effectiveDelivery = isFreeDelivery ? 0 : Math.max(0, Number(deliveryCharge) || 0);
  const effectiveDiscount = isExchange ? 0 : Math.max(0, Number(discount) || 0);
  const grandTotal = Math.max(0, productTotal + effectiveDelivery - effectiveDiscount);
  const effectiveAdvance = isExchange ? 0 : Math.min(Math.max(0, Number(advanceAmount) || 0), grandTotal);
  const dueAmount = Math.max(0, grandTotal - effectiveAdvance);

  const phoneTrimmed = phone.trim();
  const phoneInvalid = phoneTrimmed.length > 0 && !isValidBdPhone(phoneTrimmed);
  const addrQuality = checkAddressQuality(address);

  const resetForm = () => {
    setSource('messenger');
    setPhone('');
    setName('');
    setAddress('');
    setNotes('');
    setReceiptLink('');
    setIsExchange(false);
    setExchangeKind('new');
    setCart([]);
    setDeliveryLoc('inside');
    setDeliveryCharge(deliveryCfg.inside);
    setIsFreeDelivery(false);
    setDiscount(0);
    setAdvanceAmount(0);
    setAdvanceMethod('');
    setAutoFilledPhone('');
    setSelectedVariant('');
    setItemQty(1);
  };

  const handleOpenReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidBdPhone(phone)) {
      showToast(t('phone_invalid'), { variant: 'error' });
      return;
    }
    if (!name.trim()) {
      showToast(lang === 'bn' ? 'কাস্টমারের নাম লিখুন' : 'Customer name is required', {
        variant: 'error',
      });
      return;
    }
    if (!addrQuality.valid) {
      showToast(t('address_short_warn'), { variant: 'error' });
      return;
    }
    if (cart.length === 0) {
      showToast(
        lang === 'bn' ? 'অন্তত ১টি প্রোডাক্ট অর্ডারে যোগ করুন' : 'Add at least 1 product item',
        { variant: 'error' },
      );
      return;
    }
    if (isExchange) {
      const hasNew = cart.some((c) => c.kind === 'new');
      const hasRet = cart.some((c) => c.kind === 'return');
      if (!hasNew || !hasRet) {
        showToast(
          lang === 'bn'
            ? 'এক্সচেঞ্জ অর্ডারে অন্তত ১টি নতুন এবং ১টি ফেরত আইটেম যোগ করুন'
            : 'Exchange orders need at least 1 new and 1 returned item',
          { variant: 'error' },
        );
        return;
      }
    }
    setShowReview(true);
  };

  const handleFinalConfirm = async () => {
    const itemsPayload = cart.map((it) => ({
      kind: it.kind,
      product_id: it.product_id,
      name: it.name,
      short: it.short,
      variant: it.variant,
      size: it.size,
      qty: it.qty,
      unit_price: isExchange ? 0 : it.unit_price,
    }));

    if (isEditMode && editOrder) {
      try {
        await updateOrder.mutateAsync({
          orderId: editOrder.id,
          expectedUpdatedAt: editOrder.updated_at,
          payload: {
            source,
            name: name.trim(),
            phone: phone.trim(),
            address: address.trim(),
            notes: notes.trim(),
            receipt_link: receiptLink.trim(),
            location: deliveryLoc,
            is_exchange: isExchange,
            delivery_charge: Math.max(0, Number(deliveryCharge) || 0),
            is_free_delivery: isFreeDelivery,
            discount: effectiveDiscount,
            advance_amount: effectiveAdvance,
            advance_method: effectiveAdvance > 0 ? advanceMethod : '',
            items: itemsPayload,
          },
        });
        setShowReview(false);
        showToast(t('order_updated'));
        navigate('/orders', { replace: true });
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('error_generic');
        if (msg.includes('CONFLICT')) {
          showToast(
            lang === 'bn'
              ? 'অন্য কেউ এই অর্ডার ইতিমধ্যে আপডেট করেছেন। অর্ডার লিস্ট রিফ্রেশ করে আবার চেষ্টা করুন।'
              : 'Another teammate modified this order. Refresh and try again.',
            { variant: 'error', durationMs: 5000 },
          );
        } else {
          showToast(msg, { variant: 'error' });
        }
      }
      return;
    }

    const clientId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `cid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const payload: PendingOrderPayload = {
      client_id: clientId,
      source,
      name: name.trim(),
      phone: phone.trim(),
      address: address.trim(),
      notes: notes.trim(),
      receipt_link: receiptLink.trim(),
      location: deliveryLoc,
      is_exchange: isExchange,
      delivery_charge: Math.max(0, Number(deliveryCharge) || 0),
      is_free_delivery: isFreeDelivery,
      discount: effectiveDiscount,
      advance_amount: effectiveAdvance,
      advance_method: effectiveAdvance > 0 ? advanceMethod : '',
      items: itemsPayload,
      _preview_total: grandTotal,
      _preview_product_total: productTotal,
      _created_at: new Date().toISOString(),
      _created_by_name: staff?.name || '',
    };

    try {
      const res = await createOrder.mutateAsync(payload);
      setShowReview(false);
      setSavedModal(res);
      resetForm();
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('error_generic');
      showToast(msg, { variant: 'error' });
    }
  };

  return (
    <form onSubmit={handleOpenReview} className="space-y-3 pb-4">
      {/* Edit Mode Banner */}
      {isEditMode && editOrder && (
        <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[var(--primary)]">
            {lang === 'bn'
              ? `অর্ডার #${editOrder.order_no} এডিট মোড`
              : `Editing Order #${editOrder.order_no}`}
          </div>
          <button
            type="button"
            onClick={() => {
              resetForm();
              navigate('/', { replace: true, state: null });
            }}
            className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t('cancel_edit')}</span>
          </button>
        </div>
      )}

      {/* Order Source Chips */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5">
        <div className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide mb-2">
          {t('order_source')}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ORDER_SOURCES.map((src) => {
            const active = source === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => setSource(src.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#0866FF] border-[#0866FF] text-white shadow-xs'
                    : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text)]'
                }`}
              >
                <span className={active ? 'text-white' : src.colorClass}>
                  <SourceIcon source={src.id} className="w-3.5 h-3.5" />
                </span>
                <span>{lang === 'bn' ? src.labelBn : src.labelEn}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Customer Info */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
            {t('customer_info')}
          </h2>
          {lookup?.found && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/10 text-[var(--primary)] text-[11px] font-bold">
              <History className="w-3 h-3" />
              {t('customer_history_badge', {
                total: lookup.total_orders,
                cancelled: lookup.cancelled_orders,
              })}
            </span>
          )}
        </div>

        {/* 7-Day Duplicate Order Warning */}
        {!isEditMode && lookup && lookup.recent_7d_orders?.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-0.5">
              <div className="font-bold">{t('duplicate_warning_title')}</div>
              {lookup.recent_7d_orders.slice(0, 3).map((rec) => (
                <div key={rec.id} className="tabular-nums">
                  #{rec.order_no} · {rec.created_by_name || 'Staff'} ·{' '}
                  {formatDateShort(rec.created_at, lang)} · {fmtBDT(rec.total)} ({t(`st_${rec.status}`)})
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
            {t('mobile_label')} *
          </label>
          <input
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(formatBdPhoneInput(e.target.value))}
            placeholder={t('mobile_placeholder')}
            className={`w-full px-3.5 py-2.5 rounded-xl border bg-[var(--input-bg)] text-sm font-semibold tabular-nums text-[var(--text)] focus:outline-none ${
              phoneInvalid
                ? 'border-[var(--danger)]'
                : 'border-[var(--border)] focus:border-[var(--primary)]'
            }`}
          />
          {phoneInvalid && (
            <p className="text-[11px] font-semibold text-[var(--danger)] mt-1">
              {t('phone_invalid')}
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
            {t('name_label')} *
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('name_placeholder')}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
            {t('address_label')} *
          </label>
          <textarea
            rows={2}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder={t('address_placeholder')}
            className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--primary)] resize-none"
          />
          {address.trim().length > 0 && addrQuality.warning && (
            <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400 mt-1">
              {t('address_short_warn')}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
              {t('notes_label')}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('notes_placeholder')}
              className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
              {t('receipt_label')}
            </label>
            <input
              type="url"
              value={receiptLink}
              onChange={(e) => setReceiptLink(e.target.value)}
              placeholder={t('receipt_placeholder')}
              className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>
        </div>
      </section>

      {/* Product Selector & Exchange Mode */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{t('product')}</span>
          </h2>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isExchange}
              onChange={(e) => setIsExchange(e.target.checked)}
              className="w-4 h-4 accent-[#0866FF] rounded"
            />
            <span className="text-xs font-bold text-[var(--text)] inline-flex items-center gap-1">
              <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--primary)]" />
              {t('exchange_order')}
            </span>
          </label>
        </div>

        {isExchange && (
          <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setExchangeKind('new')}
                className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  exchangeKind === 'new'
                    ? 'bg-[#0866FF] text-white'
                    : 'bg-[var(--surface)] text-[var(--text-soft)] border border-[var(--border)]'
                }`}
              >
                {t('exchange_send_new')}
              </button>
              <button
                type="button"
                onClick={() => setExchangeKind('return')}
                className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  exchangeKind === 'return'
                    ? 'bg-amber-600 text-white'
                    : 'bg-[var(--surface)] text-[var(--text-soft)] border border-[var(--border)]'
                }`}
              >
                {t('exchange_receive_old')}
              </button>
            </div>
            <p className="text-[11px] font-medium text-[var(--text-soft)]">
              {exchangeKind === 'new' ? t('exchange_hint') : t('exchange_return_hint')}
            </p>
          </div>
        )}

        {/* Product Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {activeProducts.map((p) => {
            const active = selectedProduct?.id === p.id;
            const imgUrl = getMediaUrl(p.image_path);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectProduct(p.id)}
                className={`p-2.5 rounded-xl border text-left flex items-center gap-3 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#0866FF]/10 border-[#0866FF] ring-1 ring-[#0866FF]'
                    : 'bg-[var(--surface-2)] border-[var(--border)]'
                }`}
              >
                <div className="w-11 h-11 rounded-lg bg-[var(--surface)] border border-[var(--border)] overflow-hidden flex items-center justify-center shrink-0">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={p.name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[11px] font-extrabold text-[var(--primary)]">
                      {p.short}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-bold text-[var(--text)] leading-snug break-words">
                    {p.name}
                  </div>
                  <div className="text-xs font-bold text-[var(--primary)] tabular-nums mt-0.5">
                    {isExchange ? '৳0' : fmtBDT(p.price)}
                    <span className="ml-1.5 text-[10.5px] font-semibold text-[var(--text-soft)]">
                      ({p.short})
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Mandatory Variant Chips */}
        {selectedProduct && selectedProduct.variants?.length > 0 && (
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-soft)] mb-1.5">
              <span>{t('variant')} *</span>
              {!selectedVariant && (
                <span className="text-[11px] text-[var(--danger)] font-bold">
                  {lang === 'bn' ? 'বাধ্যতামূলক' : 'Required'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {selectedProduct.variants.map((vr) => (
                <button
                  key={vr}
                  type="button"
                  onClick={() => setSelectedVariant(vr)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                    selectedVariant === vr
                      ? 'bg-[#0866FF] border-[#0866FF] text-white'
                      : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text)]'
                  }`}
                >
                  {vr}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Size Chips & Qty */}
        <div>
          <div className="text-xs font-semibold text-[var(--text-soft)] mb-1.5">{t('size')}</div>
          <div className="flex flex-wrap gap-1.5">
            {sizes.map((sz) => (
              <button
                key={sz.name}
                type="button"
                onClick={() => setSelectedSize(sz.name)}
                className={`min-w-[44px] min-h-[38px] px-3 rounded-xl border text-xs font-bold tabular-nums cursor-pointer ${
                  selectedSize === sz.name
                    ? 'bg-[#0866FF] border-[#0866FF] text-white'
                    : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text)]'
                }`}
              >
                {sz.name}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <div className="inline-flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-2)]">
            <button
              type="button"
              onClick={() => setItemQty((q) => Math.max(1, q - 1))}
              className="w-10 h-10 flex items-center justify-center text-[var(--text)] cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-8 text-center text-sm font-extrabold tabular-nums">{itemQty}</span>
            <button
              type="button"
              onClick={() => setItemQty((q) => q + 1)}
              className="w-10 h-10 flex items-center justify-center text-[var(--text)] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleAddToCart}
            className={`flex-1 h-10 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              isExchange && exchangeKind === 'return'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-[#0866FF] hover:bg-[#0052CC]'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>
              {isExchange && exchangeKind === 'return' ? t('add_return_item') : t('add_to_order')}
            </span>
          </button>
        </div>

        {/* Cart List */}
        {cart.length > 0 && (
          <div className="pt-2 border-t border-dashed border-[var(--border)] space-y-1.5">
            <div className="text-xs font-bold text-[var(--text-soft)]">
              {t('order_items')} ({cart.length})
            </div>
            {cart.map((it, idx) => (
              <div
                key={`${it.kind}-${it.name}-${it.variant}-${it.size}-${idx}`}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[var(--text)] truncate">
                    {it.name}
                    {it.variant ? ` (${it.variant})` : ''}
                    {it.kind === 'return' && (
                      <span className="ml-1.5 text-amber-600">
                        [{lang === 'bn' ? 'ফেরত' : 'Return'}]
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-soft)] tabular-nums">
                    {t('size')} {it.size} ·{' '}
                    {isExchange || it.kind === 'return'
                      ? '৳0'
                      : `${fmtBDT(it.unit_price)} × ${it.qty} = ${fmtBDT(it.unit_price * it.qty)}`}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateCartQty(idx, -1)}
                    className="w-7 h-7 rounded-lg bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="w-5 text-center text-xs font-bold tabular-nums">{it.qty}</span>
                  <button
                    type="button"
                    onClick={() => updateCartQty(idx, 1)}
                    className="w-7 h-7 rounded-lg bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCartItem(idx)}
                    className="w-7 h-7 rounded-lg bg-red-500/10 text-[var(--danger)] flex items-center justify-center cursor-pointer ml-0.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Delivery & Billing */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
        <div className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
          {t('delivery_bill')}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setDeliveryLoc('inside');
              setDeliveryCharge(deliveryCfg.inside);
            }}
            className={`py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
              deliveryLoc === 'inside'
                ? 'bg-[#0866FF] border-[#0866FF] text-white'
                : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text)]'
            }`}
          >
            {t('inside_dhaka')} ({fmtBDT(deliveryCfg.inside)})
          </button>
          <button
            type="button"
            onClick={() => {
              setDeliveryLoc('outside');
              setDeliveryCharge(deliveryCfg.outside);
            }}
            className={`py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
              deliveryLoc === 'outside'
                ? 'bg-[#0866FF] border-[#0866FF] text-white'
                : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text)]'
            }`}
          >
            {t('outside_dhaka')} ({fmtBDT(deliveryCfg.outside)})
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 items-end">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
              {t('delivery_charge')} (৳)
            </label>
            <input
              type="number"
              min={0}
              disabled={isFreeDelivery}
              value={isFreeDelivery ? 0 : deliveryCharge}
              onChange={(e) => setDeliveryCharge(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-bold tabular-nums text-[var(--text)] disabled:opacity-50"
            />
          </div>

          <label className="h-[38px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isFreeDelivery}
              onChange={(e) => setIsFreeDelivery(e.target.checked)}
              className="w-4 h-4 accent-[#0866FF]"
            />
            <span className="text-xs font-bold text-[var(--text)]">{t('free_delivery')}</span>
          </label>
        </div>

        {!isExchange && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
                {t('discount')} (৳)
              </label>
              <input
                type="number"
                min={0}
                value={discount || ''}
                placeholder="0"
                onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-bold tabular-nums text-[var(--text)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
                {t('advance_payment')} (৳)
              </label>
              <input
                type="number"
                min={0}
                value={advanceAmount || ''}
                placeholder="0"
                onChange={(e) => setAdvanceAmount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-bold tabular-nums text-[var(--text)]"
              />
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
                {t('payment_method')}
              </label>
              <select
                value={advanceMethod}
                disabled={effectiveAdvance <= 0}
                onChange={(e) => setAdvanceMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs font-semibold text-[var(--text)] disabled:opacity-50"
              >
                <option value="">—</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="rocket">Rocket</option>
                <option value="cash">Cash</option>
                <option value="bank">Bank</option>
              </select>
            </div>
          </div>
        )}

        {/* Total Box */}
        <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 space-y-1 text-xs">
          <div className="flex justify-between text-[var(--text-soft)]">
            <span>{t('product_total')}</span>
            <span className="font-bold tabular-nums text-[var(--text)]">{fmtBDT(productTotal)}</span>
          </div>
          <div className="flex justify-between text-[var(--text-soft)]">
            <span>{t('delivery_charge')}</span>
            <span className="font-bold tabular-nums text-[var(--text)]">
              {isFreeDelivery ? t('free_delivery') : fmtBDT(effectiveDelivery)}
            </span>
          </div>
          {effectiveDiscount > 0 && (
            <div className="flex justify-between text-emerald-600">
              <span>{t('discount')}</span>
              <span className="font-bold tabular-nums">− {fmtBDT(effectiveDiscount)}</span>
            </div>
          )}
          <div className="flex justify-between pt-1.5 border-t border-dashed border-[var(--border-strong)] text-base font-extrabold text-[var(--primary)]">
            <span>{t('grand_total')}</span>
            <span className="tabular-nums">{fmtBDT(grandTotal)}</span>
          </div>
          {effectiveAdvance > 0 && (
            <div className="flex justify-between text-amber-600 dark:text-amber-400 font-bold">
              <span>{t('due_amount')}</span>
              <span className="tabular-nums">{fmtBDT(dueAmount)}</span>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex gap-2 pt-1">
          {!isExchange && (
            <button
              type="button"
              onClick={() => setShowQuote(true)}
              className="px-3.5 py-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <FileText className="w-4 h-4 text-[var(--primary)]" />
              <span>{t('quick_quote')}</span>
            </button>
          )}
          <button
            type="submit"
            className="flex-1 py-3 rounded-xl bg-[#0866FF] hover:bg-[#0052CC] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-xs"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {isEditMode
                ? t('update_order')
                : isExchange
                  ? t('confirm_exchange')
                  : t('confirm_order')}
            </span>
          </button>
        </div>
      </section>

      <PreSaveSummaryModal
        open={showReview}
        onClose={() => setShowReview(false)}
        onConfirm={handleFinalConfirm}
        submitting={createOrder.isPending || updateOrder.isPending}
        source={source}
        name={name.trim()}
        phone={phone.trim()}
        address={address.trim()}
        notes={notes.trim()}
        location={deliveryLoc}
        isExchange={isExchange}
        items={cart}
        productTotal={productTotal}
        deliveryCharge={effectiveDelivery}
        isFreeDelivery={isFreeDelivery}
        discount={effectiveDiscount}
        total={grandTotal}
        advanceAmount={effectiveAdvance}
        advanceMethod={advanceMethod}
        lookup={isEditMode ? null : lookup}
      />

      <QuotationModal
        open={showQuote}
        onClose={() => setShowQuote(false)}
        items={cart
          .filter((c) => c.kind !== 'return')
          .map((c) => ({
            name: `${c.name}${c.variant ? ` (${c.variant})` : ''} S${c.size}`,
            qty: c.qty,
            subtotal: c.unit_price * c.qty,
          }))}
        location={deliveryLoc}
        deliveryConfig={deliveryCfg}
        deliveryCharge={effectiveDelivery}
        isFreeDelivery={isFreeDelivery}
        discount={effectiveDiscount}
        advance={effectiveAdvance}
      />

      <SuccessModal
        order={savedModal?.order ?? null}
        offlineQueued={savedModal?.offlineQueued}
        onClose={() => setSavedModal(null)}
      />
    </form>
  );
};

export default NewOrderPage;
