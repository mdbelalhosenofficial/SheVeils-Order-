import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Copy,
  FileText,
  History,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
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
import {
  analyzeAddressCompleteness,
  buildMissingAddressMessage,
  parseCustomerOrderMessage,
} from '@/lib/smartParser';
import {
  buildQuotationText,
  computePaymentStatus,
  fmtBDT,
  formatDateShort,
  getProductSizes,
} from '@/lib/format';
import { getMediaUrl } from '@/lib/supabase';
import { copyTextNativeOrWeb } from '@/lib/native';
import { pendingPayloadToOptimisticOrder } from '@/lib/offlineQueue';
import { triggerHaptic } from '@/lib/haptics';
import { ORDER_SOURCES, SourceIcon, getSourceLabel } from '@/components/SourceBadge';
import { PortalSelect, type PortalSelectOption } from '@/components/PortalSelect';
import type { Order, OrderLocation, OrderSource, PendingOrderPayload } from '@/types';

const PreSaveSummaryModal = lazy(() =>
  import('@/components/PreSaveSummaryModal').then((m) => ({ default: m.PreSaveSummaryModal })),
);
const SuccessModal = lazy(() =>
  import('@/components/SuccessModal').then((m) => ({ default: m.SuccessModal })),
);
const QuotationModal = lazy(() =>
  import('@/components/QuotationModal').then((m) => ({ default: m.QuotationModal })),
);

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
  const { user, staff } = useAuth();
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

  const editOrder = (location.state as { editOrder?: Order } | null)?.editOrder ?? null;
  const isEditMode = Boolean(editOrder);

  const [source, setSource] = useState<OrderSource | null>(null);
  const [sourceError, setSourceError] = useState(false);
  const [sourceShake, setSourceShake] = useState(false);
  const sourceSectionRef = useRef<HTMLElement | null>(null);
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
  const [sizeError, setSizeError] = useState(false);
  const [sizeShake, setSizeShake] = useState(false);
  const sizeSectionRef = useRef<HTMLDivElement | null>(null);
  const [itemQty, setItemQty] = useState<number>(1);
  const [cart, setCart] = useState<DraftItem[]>([]);

  const [deliveryLoc, setDeliveryLoc] = useState<OrderLocation>('inside');
  const [deliveryCharge, setDeliveryCharge] = useState<number>(deliveryCfg.inside);
  const [isFreeDelivery, setIsFreeDelivery] = useState(false);
  const [discount, setDiscount] = useState<number>(0);
  const [advanceAmount, setAdvanceAmount] = useState<number>(0);
  const [advanceMethod, setAdvanceMethod] = useState<string>('cod');

  const [showReview, setShowReview] = useState(false);
  const [showQuote, setShowQuote] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const submittingLockRef = useRef(false);
  const [savedModal, setSavedModal] = useState<{
    order: Order;
    offlineQueued?: boolean;
  } | null>(null);

  const [autoFilledPhone, setAutoFilledPhone] = useState<string>('');
  const backfilledEditOrderRef = useRef<string | null>(null);

  const [smartPasteText, setSmartPasteText] = useState('');
  const [smartPhoneHint, setSmartPhoneHint] = useState<{
    kind: 'missing' | 'invalid_length';
    digits: number;
  } | null>(null);
  const [smartResultSummary, setSmartResultSummary] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedProductId && activeProducts.length > 0) {
      setSelectedProductId(activeProducts[0].id);
      setSelectedVariant('');
    }
  }, [activeProducts, selectedProductId]);

  useEffect(() => {
    if (!isEditMode) {
      setDeliveryCharge(deliveryLoc === 'inside' ? deliveryCfg.inside : deliveryCfg.outside);
    }
  }, [deliveryCfg.inside, deliveryCfg.outside, deliveryLoc, isEditMode]);

  useEffect(() => {
    if (!editOrder) return;
    backfilledEditOrderRef.current = null;
    setSource(editOrder.source || 'other');
    setSourceError(false);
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
    setAdvanceMethod(editOrder.advance_method || (Number(editOrder.advance_amount) > 0 ? '' : 'cod'));
    setCart(
      (editOrder.items || []).map((it) => {
        const rawPrice = Number(it.unit_price) || 0;
        const catalogPrice =
          rawPrice > 0
            ? rawPrice
            : editOrder.is_exchange && it.product_id
              ? Number(products.find((p) => p.id === it.product_id)?.price) || 0
              : 0;
        return {
          kind: it.kind || 'new',
          product_id: it.product_id ?? null,
          name: it.name,
          short: it.short,
          variant: it.variant || '',
          size: it.size || '',
          qty: Number(it.qty) || 1,
          unit_price: catalogPrice,
        };
      }),
    );
    setAutoFilledPhone(editOrder.phone || '');
    if (products.length > 0) {
      backfilledEditOrderRef.current = editOrder.id;
    }
  }, [editOrder]);

  useEffect(() => {
    if (!editOrder?.is_exchange || products.length === 0) return;
    if (backfilledEditOrderRef.current === editOrder.id) return;
    backfilledEditOrderRef.current = editOrder.id;
    setCart((prev) =>
      prev.map((it) => {
        if (it.unit_price > 0 || !it.product_id) return it;
        const catalogPrice = Number(products.find((p) => p.id === it.product_id)?.price) || 0;
        return catalogPrice > 0 ? { ...it, unit_price: catalogPrice } : it;
      }),
    );
  }, [editOrder, products]);

  const lastWarnedPhoneRef = useRef<string>('');
  const { data: lookup } = useCustomerLookup(phone);
  useEffect(() => {
    if (isEditMode || !lookup?.found) return;
    if (lookup.phone_norm && lookup.phone_norm === autoFilledPhone) return;
    if (!name.trim() && lookup.name) setName(lookup.name);
    if (!address.trim() && lookup.address) setAddress(lookup.address);
    if (!notes.trim() && lookup.notes) setNotes(lookup.notes);
    setAutoFilledPhone(lookup.phone_norm);
  }, [address, autoFilledPhone, isEditMode, lookup, name, notes]);

  useEffect(() => {
    if (isEditMode || !lookup?.recent_7d_orders?.length) return;
    if (lookup.phone_norm && lastWarnedPhoneRef.current !== lookup.phone_norm) {
      lastWarnedPhoneRef.current = lookup.phone_norm;
      triggerHaptic('warning');
    }
  }, [isEditMode, lookup]);

  const selectedProduct = useMemo(
    () => activeProducts.find((p) => p.id === selectedProductId) || activeProducts[0],
    [activeProducts, selectedProductId],
  );

  const productSizes = useMemo(
    () => getProductSizes(selectedProduct, settings, sizes),
    [selectedProduct, settings, sizes],
  );

  // Keep size unselected if product changes and current size is not in new product's sizes
  useEffect(() => {
    if (selectedSize && productSizes.length > 0 && !productSizes.includes(selectedSize)) {
      setSelectedSize('');
    }
  }, [productSizes, selectedSize]);

  const handleSelectProduct = (prodId: string) => {
    triggerHaptic('light');
    setSelectedProductId(prodId);
    setSelectedVariant('');
    setSelectedSize('');
    setSizeError(false);
    setSizeShake(false);
    setItemQty(1);
  };

  const triggerSizeValidationError = () => {
    setSizeError(true);
    setSizeShake(false);
    window.requestAnimationFrame(() => setSizeShake(true));
    window.setTimeout(() => setSizeShake(false), 650);
    triggerHaptic('warning');
    sizeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast(
      lang === 'bn' ? 'দয়া করে সাইজ সিলেক্ট করুন!' : 'Please select a size!',
      { variant: 'error' },
    );
  };

  const handleAddToCart = () => {
    if (!selectedProduct) return;
    const variants = selectedProduct.variants || [];
    if (variants.length > 0 && !selectedVariant) {
      triggerHaptic('warning');
      showToast(t('variant_required'), { variant: 'error' });
      return;
    }
    if (productSizes.length > 0 && !selectedSize) {
      triggerSizeValidationError();
      return;
    }
    const sizeVal = selectedSize || 'Free';
    const kind: 'new' | 'return' = isExchange ? exchangeKind : 'new';
    const unitPrice = Number(selectedProduct.price) || 0;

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
    setSelectedSize('');
    setSelectedVariant('');
    setSizeError(false);
    setItemQty(1);
    triggerHaptic('success');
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

  const { exchangeSendTotal, exchangeReturnTotal, productTotal } = useMemo(() => {
    const sendSum = cart
      .filter((it) => it.kind !== 'return')
      .reduce((sum, it) => sum + it.unit_price * it.qty, 0);
    const returnSum = cart
      .filter((it) => it.kind === 'return')
      .reduce((sum, it) => sum + it.unit_price * it.qty, 0);
    return {
      exchangeSendTotal: sendSum,
      exchangeReturnTotal: returnSum,
      productTotal: isExchange ? Math.max(0, sendSum - returnSum) : sendSum,
    };
  }, [cart, isExchange]);

  const effectiveDelivery = isFreeDelivery ? 0 : Math.max(0, Number(deliveryCharge) || 0);
  const effectiveDiscount = Math.max(0, Number(discount) || 0);
  const grandTotal = Math.max(0, productTotal + effectiveDelivery - effectiveDiscount);
  const effectiveAdvance = Math.min(Math.max(0, Number(advanceAmount) || 0), grandTotal);
  const dueAmount = Math.max(0, grandTotal - effectiveAdvance);

  // Real-Time Live Quick Quote data (updates instantly when Qty -/+ changes even before Add to Order)
  const liveQuote = useMemo(() => {
    const items: Array<{
      name: string;
      qty: number;
      unitPrice: number;
      subtotal: number;
      kind: 'new' | 'return';
    }> = (isExchange ? cart : cart.filter((c) => c.kind !== 'return')).map((c) => ({
      name: `${c.name}${c.variant ? ` (${c.variant})` : ''}${c.size ? ` · S${c.size}` : ''}`,
      qty: c.qty,
      unitPrice: c.unit_price,
      subtotal: c.unit_price * c.qty,
      kind: c.kind,
    }));

    const pendingKind: 'new' | 'return' = isExchange ? exchangeKind : 'new';
    const hasPendingSelection =
      Boolean(selectedProduct) &&
      (cart.length === 0 || itemQty > 1 || Boolean(selectedSize) || Boolean(selectedVariant));

    if (selectedProduct && hasPendingSelection) {
      const unit = Number(selectedProduct.price) || 0;
      const vr = selectedVariant ? ` (${selectedVariant})` : '';
      const sz = selectedSize ? ` · S${selectedSize}` : '';
      items.push({
        name: `${selectedProduct.name}${vr}${sz}`,
        qty: itemQty,
        unitPrice: unit,
        subtotal: unit * itemQty,
        kind: pendingKind,
      });
    }

    const totalQty = items.reduce((s, it) => s + it.qty, 0);
    const sendTotal = items
      .filter((it) => it.kind !== 'return')
      .reduce((s, it) => s + it.subtotal, 0);
    const returnTotal = items
      .filter((it) => it.kind === 'return')
      .reduce((s, it) => s + it.subtotal, 0);
    const exchangeDiff = Math.max(0, sendTotal - returnTotal);
    const itemsSubtotal = isExchange ? exchangeDiff : sendTotal;
    const freeApplied = isFreeDelivery;
    const baseDelivery = Math.max(0, Number(deliveryCharge) || 0);
    const appliedDelivery = freeApplied ? 0 : baseDelivery;
    const finalTotal = Math.max(0, itemsSubtotal + appliedDelivery - effectiveDiscount);

    return {
      items,
      totalQty,
      sendTotal,
      returnTotal,
      exchangeDiff,
      itemsSubtotal,
      baseDelivery,
      appliedDelivery,
      freeApplied,
      finalTotal,
    };
  }, [
    cart,
    deliveryCharge,
    effectiveDiscount,
    exchangeKind,
    isExchange,
    isFreeDelivery,
    itemQty,
    selectedProduct,
    selectedSize,
    selectedVariant,
  ]);

  const handleCopyLiveQuote = async () => {
    if (liveQuote.items.length === 0) return;
    const text = buildQuotationText({
      items: liveQuote.items.map((it) => ({
        name: it.name,
        qty: it.qty,
        subtotal: it.subtotal,
        kind: it.kind,
      })),
      location: deliveryLoc,
      deliveryConfig: deliveryCfg,
      deliveryCharge: liveQuote.appliedDelivery,
      isFreeDelivery: liveQuote.freeApplied,
      discount: effectiveDiscount,
      advance: effectiveAdvance,
      isExchange,
      lang,
    });
    const ok = await copyTextNativeOrWeb(text);
    if (ok) {
      triggerHaptic('success');
      showToast(
        lang === 'bn' ? 'কুইক কোটেশন কপি হয়েছে!' : 'Quick quotation copied!',
      );
    }
  };

  const phoneTrimmed = phone.trim();
  const phoneInvalid = phoneTrimmed.length > 0 && !isValidBdPhone(phoneTrimmed);
  const addrQuality = checkAddressQuality(address);
  const addrAnalysis = useMemo(() => analyzeAddressCompleteness(address), [address]);

  const handleSmartAutoFill = () => {
    const raw = smartPasteText.trim();
    if (!raw) {
      triggerHaptic('warning');
      showToast(
        lang === 'bn'
          ? 'প্রথমে কাস্টমারের মেসেজটি পেস্ট করুন'
          : 'Please paste a customer message first',
        { variant: 'info' },
      );
      return;
    }

    const parsed = parseCustomerOrderMessage(raw, activeProducts, sizes, settings);

    if (parsed.phone) {
      setPhone(parsed.phone);
      setSmartPhoneHint(null);
    } else if (parsed.phoneWarning === 'invalid_length') {
      const cleanedCand = parsed.rawPhoneCandidate.replace(/[^\d]/g, '');
      if (cleanedCand) setPhone(cleanedCand);
      setSmartPhoneHint({ kind: 'invalid_length', digits: parsed.phoneDigitCount });
    } else {
      setSmartPhoneHint({ kind: 'missing', digits: 0 });
    }

    if (parsed.name) {
      setName(parsed.name);
    }
    if (parsed.address) {
      setAddress(parsed.address);
    }
    if (parsed.suggestedLocation && !isEditMode) {
      setDeliveryLoc(parsed.suggestedLocation);
      setDeliveryCharge(
        parsed.suggestedLocation === 'inside' ? deliveryCfg.inside : deliveryCfg.outside,
      );
    }
    if (parsed.matchedProduct) {
      setSelectedProductId(parsed.matchedProduct.id);
      setSelectedVariant(parsed.matchedVariant || '');
      if (parsed.matchedSize) {
        setSelectedSize(parsed.matchedSize);
        setSizeError(false);
        setSizeShake(false);
      } else {
        setSelectedSize('');
      }
      setItemQty(parsed.matchedQty || 1);
    } else if (parsed.matchedSize) {
      setSelectedSize(parsed.matchedSize);
      setSizeError(false);
      setSizeShake(false);
      setItemQty(parsed.matchedQty || 1);
    }

    const filledCount = parsed.filledFields.length;
    if (parsed.phoneWarning === 'invalid_length') {
      triggerHaptic('warning');
      showToast(
        lang === 'bn'
          ? `নম্বরটি অসম্পূর্ণ (${parsed.phoneDigitCount} ডিজিট) — ১১ ডিজিটের মোবাইল দিন`
          : `Incomplete phone (${parsed.phoneDigitCount} digits) — needs 11 digits`,
        { variant: 'error', durationMs: 4000 },
      );
    } else if (filledCount > 0) {
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? `স্মার্ট অটো-ফিল সম্পন্ন (${filledCount}টি তথ্য পাওয়া গেছে)`
          : `Smart auto-fill complete (${filledCount} fields matched)`,
      );
    } else {
      triggerHaptic('light');
      showToast(
        lang === 'bn'
          ? 'মেসেজ থেকে পরিষ্কার অর্ডার তথ্য পাওয়া যায়নি'
          : 'Could not extract order fields from text',
        { variant: 'info' },
      );
    }

    const parts: string[] = [];
    if (parsed.phone) parts.push(lang === 'bn' ? 'মোবাইল' : 'Phone');
    if (parsed.name) parts.push(lang === 'bn' ? 'নাম' : 'Name');
    if (parsed.address) parts.push(lang === 'bn' ? 'ঠিকানা' : 'Address');
    if (parsed.suggestedLocation) {
      parts.push(
        parsed.suggestedLocation === 'inside'
          ? lang === 'bn'
            ? 'ঢাকার ভিতরে'
            : 'Inside Dhaka'
          : lang === 'bn'
            ? 'ঢাকার বাইরে'
            : 'Outside Dhaka',
      );
    }
    if (parsed.matchedProduct) parts.push(parsed.matchedProduct.short || parsed.matchedProduct.name);
    if (parsed.matchedSize) parts.push(`S${parsed.matchedSize}`);
    setSmartResultSummary(parts.length > 0 ? parts.join(' · ') : null);
  };

  const handleCopyMissingAddressMsg = async () => {
    const msg = buildMissingAddressMessage({
      missingThana: addrAnalysis.missingThana,
      missingDistrict: addrAnalysis.missingDistrict,
      customerName: name,
      lang,
    });
    const ok = await copyTextNativeOrWeb(msg);
    if (ok) {
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? 'থানা/জেলা চাওয়ার মেসেজ কপি হয়েছে!'
          : 'Missing address request message copied!',
      );
    }
  };

  const resetForm = () => {
    setSource(null);
    setSourceError(false);
    setSourceShake(false);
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
    setAdvanceMethod('cod');
    setAutoFilledPhone('');
    setSelectedVariant('');
    setSelectedSize('');
    setSizeError(false);
    setSizeShake(false);
    setItemQty(1);
    setSmartPasteText('');
    setSmartPhoneHint(null);
    setSmartResultSummary(null);
  };

  const handleOpenReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!source) {
      setSourceError(true);
      setSourceShake(false);
      window.requestAnimationFrame(() => setSourceShake(true));
      window.setTimeout(() => setSourceShake(false), 650);
      triggerHaptic('warning');
      sourceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast(
        lang === 'bn'
          ? 'দয়া করে অর্ডার সোর্স সিলেক্ট করুন!'
          : 'Please select an Order Source!',
        { variant: 'error' },
      );
      return;
    }
    if (!isValidBdPhone(phone)) {
      triggerHaptic('warning');
      showToast(t('phone_invalid'), { variant: 'error' });
      return;
    }
    if (!name.trim()) {
      triggerHaptic('warning');
      showToast(lang === 'bn' ? 'কাস্টমারের নাম লিখুন' : 'Customer name is required', {
        variant: 'error',
      });
      return;
    }
    if (!addrQuality.valid) {
      triggerHaptic('warning');
      showToast(t('address_short_warn'), { variant: 'error' });
      return;
    }
    if (cart.length === 0) {
      triggerHaptic('warning');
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
        triggerHaptic('warning');
        showToast(
          lang === 'bn'
            ? 'এক্সচেঞ্জ অর্ডারে অন্তত ১টি নতুন এবং ১টি ফেরত আইটেম যোগ করুন'
            : 'Exchange orders need at least 1 new and 1 returned item',
          { variant: 'error' },
        );
        return;
      }
    }
    submittingLockRef.current = false;
    setIsConfirming(false);
    triggerHaptic('light');
    setShowReview(true);
  };

  const handleFinalConfirm = () => {
    if (!source || submittingLockRef.current) return;
    submittingLockRef.current = true;
    setIsConfirming(true);

    const itemsPayload = cart.map((it) => ({
      kind: it.kind,
      product_id: it.product_id,
      name: it.name,
      short: it.short,
      variant: it.variant,
      size: it.size,
      qty: it.qty,
      unit_price: it.unit_price,
    }));

    // 0ms Optimistic Update Mode
    if (isEditMode && editOrder) {
      const optimisticOrder: Partial<Order> = {
        source,
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        notes: notes.trim(),
        receipt_link: receiptLink.trim(),
        location: deliveryLoc,
        is_exchange: isExchange,
        product_total: productTotal,
        delivery_charge: Math.max(0, Number(deliveryCharge) || 0),
        is_free_delivery: isFreeDelivery,
        discount: effectiveDiscount,
        total: grandTotal,
        advance_amount: effectiveAdvance,
        advance_method: effectiveAdvance > 0 ? advanceMethod : 'cod',
        payment_status: computePaymentStatus(grandTotal, effectiveAdvance),
        items: itemsPayload.map((it) => ({
          ...it,
          subtotal: it.unit_price * it.qty,
        })),
      };

      setShowReview(false);
      submittingLockRef.current = false;
      setIsConfirming(false);
      triggerHaptic('success');
      showToast(t('order_updated'));
      navigate('/orders', { replace: true });

      updateOrder.mutate(
        {
          orderId: editOrder.id,
          expectedUpdatedAt: editOrder.updated_at,
          optimisticOrder,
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
            advance_method: effectiveAdvance > 0 ? advanceMethod : 'cod',
            items: itemsPayload,
          },
        },
        {
          onError: (err) => {
            const msg = err instanceof Error ? err.message : t('error_generic');
            if (msg.includes('CONFLICT')) {
              showToast(
                lang === 'bn'
                  ? 'অন্য কেউ এই অর্ডার আপডেট করেছেন। রিফ্রেশ করে আবার চেষ্টা করুন।'
                  : 'Teammate modified this order. Refresh and retry.',
                { variant: 'error', durationMs: 5000 },
              );
            } else {
              showToast(msg, { variant: 'error' });
            }
          },
        },
      );
      return;
    }

    // 0ms Optimistic Create Mode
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
      advance_method: effectiveAdvance > 0 ? advanceMethod : 'cod',
      items: itemsPayload,
      _preview_total: grandTotal,
      _preview_product_total: productTotal,
      _created_at: new Date().toISOString(),
      _created_by: user?.id ?? null,
      _created_by_name: staff?.name || '',
    };

    const instantOrder = pendingPayloadToOptimisticOrder(payload);
    setShowReview(false);
    triggerHaptic('success');
    setSavedModal({ order: instantOrder, offlineQueued: !navigator.onLine });
    resetForm();
    submittingLockRef.current = false;
    setIsConfirming(false);

    createOrder.mutate(payload, {
      onSuccess: (res) => {
        setSavedModal((cur) => (cur ? res : cur));
      },
      onError: (err) => {
        setSavedModal(null);
        const msg = err instanceof Error ? err.message : t('error_generic');
        showToast(msg, { variant: 'error' });
      },
    });
  };

  return (
    <form onSubmit={handleOpenReview} className="space-y-3 pb-4">
      {/* Edit Mode Banner */}
      {isEditMode && editOrder && (
        <div className="p-3 rounded-2xl glass-panel border-blue-500/35 bg-blue-500/12 flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[var(--primary)]">
            {lang === 'bn'
              ? `অর্ডার #${editOrder.order_no} এডিট মোড`
              : `Editing Order #${editOrder.order_no}`}
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              resetForm();
              navigate('/orders', { replace: true, state: null });
            }}
            className="px-3 py-1.5 rounded-full glass-card text-xs font-semibold text-[var(--text)] flex items-center gap-1 cursor-pointer tactile"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t('cancel_edit')}</span>
          </button>
        </div>
      )}

      {/* Smart Paste (One-Paste Auto-Fill Order) */}
      {!isEditMode && (
        <section className="glass-panel rounded-3xl p-3.5 space-y-2 border border-[var(--primary)]/20 bg-gradient-to-br from-blue-500/[0.06] via-transparent to-indigo-500/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="w-6 h-6 rounded-xl bg-[var(--primary)]/14 text-[var(--primary)] flex items-center justify-center">
                <Sparkles className="w-3.5 h-3.5" />
              </span>
              <span className="text-xs font-extrabold text-[var(--text)]">
                {lang === 'bn' ? 'স্মার্ট পেস্ট (Smart Paste)' : 'Smart Paste Auto-Fill'}
              </span>
            </div>
            {smartPasteText && (
              <button
                type="button"
                onClick={() => {
                  setSmartPasteText('');
                  setSmartResultSummary(null);
                }}
                className="text-[11px] font-bold text-[var(--text-soft)] hover:text-[var(--text)] px-2 py-0.5 rounded-full glass-sub cursor-pointer"
              >
                {lang === 'bn' ? 'ক্লিয়ার' : 'Clear'}
              </button>
            )}
          </div>

          <textarea
            rows={2}
            value={smartPasteText}
            onChange={(e) => setSmartPasteText(e.target.value)}
            placeholder={
              lang === 'bn'
                ? 'মেসেঞ্জার/হোয়াটসঅ্যাপ থেকে কাস্টমারের নাম, নম্বর, ঠিকানা ও প্রোডাক্ট এখানে পেস্ট করুন...'
                : 'Paste messy Messenger/WhatsApp order message here (name, phone, address, product)...'
            }
            className="w-full px-3 py-2 rounded-2xl glass-input text-xs text-[var(--text)] resize-none leading-relaxed"
          />

          <div className="flex items-center justify-between gap-2 flex-wrap">
            {smartResultSummary ? (
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 truncate max-w-[60%]">
                ✓ {smartResultSummary}
              </span>
            ) : (
              <span className="text-[10.5px] font-medium text-[var(--text-soft)]">
                {lang === 'bn'
                  ? 'বাংলা/ইংরেজি নম্বর, ৬৪ জেলা ও প্রোডাক্ট অটো শনাক্ত হবে'
                  : 'Auto-detects BD phone, 64 districts/thanas & DB products'}
              </span>
            )}
            <button
              type="button"
              onClick={handleSmartAutoFill}
              className="h-8 px-3.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[11.5px] font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer tactile shrink-0 ml-auto"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'অটো-ফিল করুন' : 'Auto-Fill'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Order Source — Mandatory Icon-Only Glass Pills (No Default Selected) */}
      <section
        ref={sourceSectionRef}
        className={`glass-panel rounded-3xl p-3.5 transition-all duration-200 ${
          sourceError && !source
            ? 'ring-2 ring-red-500/80 border-red-500/50 bg-red-500/[0.06] shadow-[0_0_24px_-4px_rgba(239,68,68,0.28)]'
            : ''
        } ${sourceShake ? 'animate-shake' : ''}`}
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
            {t('order_source')}
          </span>
          {source ? (
            <span className="text-[11px] font-bold text-[var(--primary)]">
              {getSourceLabel(source, lang)}
            </span>
          ) : (
            <span
              className={`text-[11px] font-bold ${
                sourceError
                  ? 'text-[var(--danger)]'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              Select Source *
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ORDER_SOURCES.map((src) => {
            const active = source === src.id;
            const label = getSourceLabel(src.id, lang);
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setSource(src.id);
                  setSourceError(false);
                  setSourceShake(false);
                }}
                title={label}
                aria-label={label}
                aria-pressed={active}
                className={`w-11 h-11 rounded-2xl flex items-center justify-center cursor-pointer tactile ${
                  active
                    ? 'glass-panel ring-2 ring-[var(--primary)] shadow-md scale-[1.06]'
                    : sourceError
                      ? 'glass-sub border-red-400/50 opacity-90 hover:opacity-100'
                      : 'glass-sub opacity-80 hover:opacity-100'
                }`}
              >
                <SourceIcon source={src.id} className="w-6 h-6" />
              </button>
            );
          })}
        </div>
      </section>

      {/* Customer Info */}
      <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
            {t('customer_info')}
          </h2>
          {lookup?.found && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--primary)]/12 text-[var(--primary)] text-[11px] font-bold">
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
          <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
              {t('mobile_label')} *
            </label>
            <input
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => {
                const next = formatBdPhoneInput(e.target.value);
                setPhone(next);
                if (smartPhoneHint && isValidBdPhone(next)) {
                  setSmartPhoneHint(null);
                }
              }}
              placeholder={t('mobile_placeholder')}
              className={`w-full px-3.5 py-2.5 rounded-2xl glass-input text-sm font-semibold tabular-nums text-[var(--text)] ${
                phoneInvalid || smartPhoneHint ? '!border-[var(--danger)]' : ''
              }`}
            />
            {phoneInvalid ? (
              <p className="text-[11px] font-semibold text-[var(--danger)] mt-1">
                {smartPhoneHint?.kind === 'invalid_length'
                  ? lang === 'bn'
                    ? `নম্বরটি ${smartPhoneHint.digits} ডিজিটের — সঠিক ১১ ডিজিটের নম্বর দিন`
                    : `Phone has ${smartPhoneHint.digits} digits — must be 11 digits`
                  : t('phone_invalid')}
              </p>
            ) : smartPhoneHint?.kind === 'missing' && !phoneTrimmed ? (
              <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 mt-1">
                {lang === 'bn'
                  ? 'মেসেজে মোবাইল নম্বর পাওয়া যায়নি'
                  : 'No mobile number detected in message'}
              </p>
            ) : null}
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
              className="w-full px-3.5 py-2.5 rounded-2xl glass-input text-sm text-[var(--text)]"
            />
          </div>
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
            className="w-full px-3.5 py-2 rounded-2xl glass-input text-sm text-[var(--text)] resize-none"
          />
          {address.trim().length > 0 && addrQuality.warning && (
            <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400 mt-1">
              {t('address_short_warn')}
            </p>
          )}

          {/* Incomplete Thana / District Alert + Auto-Detected Zone Badge */}
          {address.trim().length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {addrAnalysis.suggestedLocation && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                    addrAnalysis.suggestedLocation === 'inside'
                      ? 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300'
                      : 'bg-blue-500/14 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {addrAnalysis.suggestedLocation === 'inside'
                    ? lang === 'bn'
                      ? 'ঢাকার ভিতরে'
                      : 'Inside Dhaka'
                    : lang === 'bn'
                      ? 'ঢাকার বাইরে'
                      : 'Outside Dhaka'}
                  {(addrAnalysis.matchedArea || addrAnalysis.matchedDistrict) &&
                    ` (${
                      lang === 'bn'
                        ? addrAnalysis.matchedArea?.bn || addrAnalysis.matchedDistrict?.bn
                        : addrAnalysis.matchedArea?.en || addrAnalysis.matchedDistrict?.en
                    })`}
                </span>
              )}

              {addrAnalysis.missingThana && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/16 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-[10.5px] font-bold">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>{lang === 'bn' ? 'থানা পাওয়া যায়নি' : 'Thana missing'}</span>
                </span>
              )}

              {addrAnalysis.missingDistrict && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/16 border border-rose-500/35 text-rose-800 dark:text-rose-200 text-[10.5px] font-bold">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>{lang === 'bn' ? 'জেলা উল্লেখ নেই' : 'District missing'}</span>
                </span>
              )}

              {(addrAnalysis.missingThana || addrAnalysis.missingDistrict) && (
                <button
                  type="button"
                  onClick={handleCopyMissingAddressMsg}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--primary)]/14 hover:bg-[var(--primary)]/22 border border-[var(--primary)]/30 text-[var(--primary)] text-[10.5px] font-extrabold cursor-pointer tactile"
                >
                  <Copy className="w-3 h-3" />
                  <span>
                    {lang === 'bn' ? 'তথ্য চাওয়ার মেসেজ কপি' : 'Copy Ask Msg'}
                  </span>
                </button>
              )}
            </div>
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
              className="w-full px-3.5 py-2 rounded-2xl glass-input text-xs text-[var(--text)]"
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
              className="w-full px-3.5 py-2 rounded-2xl glass-input text-xs text-[var(--text)]"
            />
          </div>
        </div>
      </section>

      {/* Product Selector & Exchange Mode */}
      <section className="glass-panel rounded-3xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5 text-[var(--primary)]" />
            <span>{t('product')}</span>
          </h2>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none px-2.5 py-1 rounded-full glass-sub">
            <input
              type="checkbox"
              checked={isExchange}
              onChange={(e) => setIsExchange(e.target.checked)}
              className="w-4 h-4 accent-[var(--primary)] rounded"
            />
            <span className="text-xs font-bold text-[var(--text)] inline-flex items-center gap-1">
              <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--primary)]" />
              {t('exchange_order')}
            </span>
          </label>
        </div>

        {isExchange && (
          <div className="p-2.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setExchangeKind('new')}
                className={`py-2 rounded-full text-xs font-bold cursor-pointer tactile ${
                  exchangeKind === 'new'
                    ? 'bg-[var(--primary)] text-white'
                    : 'glass-card text-[var(--text-soft)]'
                }`}
              >
                {t('exchange_send_new')}
              </button>
              <button
                type="button"
                onClick={() => setExchangeKind('return')}
                className={`py-2 rounded-full text-xs font-bold cursor-pointer tactile ${
                  exchangeKind === 'return'
                    ? 'bg-amber-600 text-white'
                    : 'glass-card text-[var(--text-soft)]'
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
                className={`p-2.5 rounded-2xl text-left flex items-center gap-3 cursor-pointer tactile ${
                  active
                    ? 'glass-panel bg-[var(--primary)]/10 ring-2 ring-[var(--primary)]'
                    : 'glass-sub'
                }`}
              >
                <div className="w-11 h-11 rounded-xl glass-card overflow-hidden flex items-center justify-center shrink-0">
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
                    {fmtBDT(p.price)}
                    <span className="ml-1.5 text-[10.5px] font-semibold text-[var(--text-soft)]">
                      ({p.short})
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Mandatory Variant Pills */}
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
                  onClick={() => {
                    triggerHaptic('light');
                    setSelectedVariant(vr);
                  }}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer tactile ${
                    selectedVariant === vr
                      ? 'bg-[var(--primary)] text-white shadow-sm'
                      : 'glass-sub text-[var(--text)]'
                  }`}
                >
                  {vr}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Size Pills — Unselected by default with mandatory validation */}
        <div
          ref={sizeSectionRef}
          className={`rounded-2xl p-2.5 -mx-1 transition-all duration-200 ${
            sizeError && !selectedSize
              ? 'ring-2 ring-red-500/80 bg-red-500/[0.06] shadow-[0_0_20px_-4px_rgba(239,68,68,0.28)]'
              : ''
          } ${sizeShake ? 'animate-shake' : ''}`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-semibold text-[var(--text-soft)]">
              {t('size')} *
            </span>
            {selectedSize ? (
              <span className="text-[11px] font-bold text-[var(--primary)]">
                {selectedSize}
              </span>
            ) : (
              <span
                className={`text-[11px] font-bold ${
                  sizeError ? 'text-[var(--danger)]' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {lang === 'bn' ? 'সাইজ সিলেক্ট করুন *' : 'Select Size *'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {productSizes.map((szName) => (
              <button
                key={szName}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setSelectedSize(szName);
                  setSizeError(false);
                  setSizeShake(false);
                }}
                aria-pressed={selectedSize === szName}
                className={`min-w-[44px] min-h-[38px] px-3.5 rounded-full text-xs font-bold tabular-nums cursor-pointer tactile ${
                  selectedSize === szName
                    ? 'bg-[var(--primary)] text-white shadow-sm'
                    : sizeError
                      ? 'glass-sub border border-red-400/50 text-[var(--text)]'
                      : 'glass-sub text-[var(--text)]'
                }`}
              >
                {szName}
              </button>
            ))}
          </div>
        </div>

        {/* Qty (- / +) & Add to Order */}
        <div className="flex items-center gap-2.5 pt-1">
          <div className="inline-flex items-center rounded-full glass-sub p-0.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setItemQty((q) => Math.max(1, q - 1));
              }}
              aria-label="Decrease quantity"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text)] cursor-pointer tactile"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-8 text-center text-sm font-extrabold tabular-nums">{itemQty}</span>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setItemQty((q) => q + 1);
              }}
              aria-label="Increase quantity"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text)] cursor-pointer tactile"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleAddToCart}
            className={`flex-1 h-10 rounded-full text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-sm ${
              isExchange && exchangeKind === 'return'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-[var(--primary)] hover:bg-[var(--primary-dark)]'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>
              {isExchange && exchangeKind === 'return' ? t('add_return_item') : t('add_to_order')}
            </span>
          </button>
        </div>

        {/* Real-Time Live Quick Quote Box (updates instantaneously on Qty -/+ and supports Exchange Comparison) */}
        {liveQuote.items.length > 0 && (
          <div className="rounded-2xl glass-sub border border-[var(--primary)]/20 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--primary)]" />
                <span className="text-[11px] font-extrabold text-[var(--primary)] uppercase tracking-wider">
                  {lang === 'bn' ? 'লাইভ কুইক কোট' : 'Live Quick Quote'}
                </span>
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-full glass-card text-[10.5px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setDeliveryLoc('inside');
                    setDeliveryCharge(deliveryCfg.inside);
                  }}
                  className={`px-2 py-0.5 rounded-full cursor-pointer tactile ${
                    deliveryLoc === 'inside'
                      ? 'bg-[var(--primary)] text-white'
                      : 'text-[var(--text-soft)]'
                  }`}
                >
                  {t('inside_short')} ৳{deliveryCfg.inside}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setDeliveryLoc('outside');
                    setDeliveryCharge(deliveryCfg.outside);
                  }}
                  className={`px-2 py-0.5 rounded-full cursor-pointer tactile ${
                    deliveryLoc === 'outside'
                      ? 'bg-[var(--primary)] text-white'
                      : 'text-[var(--text-soft)]'
                  }`}
                >
                  {t('outside_short')} ৳{deliveryCfg.outside}
                </button>
              </div>
            </div>

            <div className="space-y-1 text-xs">
              {liveQuote.items.map((qItem, idx) => (
                <div
                  key={`${qItem.kind}-${qItem.name}-${idx}`}
                  className="flex items-center justify-between gap-2 text-[var(--text)]"
                >
                  <span className="truncate font-medium text-[11.5px]">
                    {qItem.qty}× {qItem.name}
                    {qItem.kind === 'return' && (
                      <span className="ml-1.5 text-amber-600 dark:text-amber-400 font-bold">
                        [{lang === 'bn' ? 'ফেরত' : 'Return'}]
                      </span>
                    )}
                  </span>
                  <span
                    className={`font-bold tabular-nums shrink-0 ${
                      qItem.kind === 'return' ? 'text-amber-600 dark:text-amber-400' : ''
                    }`}
                  >
                    {qItem.kind === 'return' ? `− ${fmtBDT(qItem.subtotal)}` : fmtBDT(qItem.subtotal)}
                  </span>
                </div>
              ))}

              {isExchange && (
                <div className="pt-1 border-t border-dashed border-[var(--border-subtle)] space-y-0.5 text-[11px]">
                  <div className="flex justify-between text-[var(--text-soft)]">
                    <span>{lang === 'bn' ? 'নতুন পণ্যের মূল্য' : 'New Items Value'}</span>
                    <span className="font-bold tabular-nums text-[var(--text)]">
                      {fmtBDT(liveQuote.sendTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-amber-700 dark:text-amber-400">
                    <span>{lang === 'bn' ? 'ফেরত পণ্যের মূল্য' : 'Returned Items Value'}</span>
                    <span className="font-bold tabular-nums">
                      − {fmtBDT(liveQuote.returnTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-[var(--primary)]">
                    <span>{lang === 'bn' ? 'মূল্যের পার্থক্য' : 'Price Difference'}</span>
                    <span className="tabular-nums">
                      {liveQuote.exchangeDiff > 0
                        ? fmtBDT(liveQuote.exchangeDiff)
                        : lang === 'bn'
                          ? '৳0 (সমান মূল্য)'
                          : '৳0 (Equal Price)'}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-soft)] pt-1 border-t border-dashed border-[var(--border-subtle)]">
                <span>
                  {t('delivery_charge')} (
                  {deliveryLoc === 'inside' ? t('inside_short') : t('outside_short')})
                </span>
                <span className="font-bold tabular-nums">
                  {liveQuote.freeApplied ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="line-through opacity-60">{fmtBDT(liveQuote.baseDelivery)}</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">
                        {lang === 'bn' ? 'ফ্রি' : 'FREE'}
                      </span>
                    </span>
                  ) : (
                    fmtBDT(liveQuote.appliedDelivery)
                  )}
                </span>
              </div>

              {/* Manual Optional Controls inside Live Quick Quote (synced with main form) */}
              <div className="grid grid-cols-2 gap-2 pt-1.5">
                <label
                  className={`h-9 px-2.5 rounded-xl border flex items-center gap-2 cursor-pointer select-none transition-colors ${
                    isFreeDelivery
                      ? 'bg-emerald-500/14 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'glass-card border-[var(--border-subtle)] text-[var(--text)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isFreeDelivery}
                    onChange={(e) => {
                      triggerHaptic('light');
                      setIsFreeDelivery(e.target.checked);
                    }}
                    className="w-3.5 h-3.5 accent-emerald-600 rounded shrink-0"
                  />
                  <span className="text-[11px] font-bold truncate">
                    {t('free_delivery')}
                  </span>
                </label>

                <div className="h-9 px-2.5 rounded-xl glass-input flex items-center gap-1.5">
                  <span className="text-[10.5px] font-bold text-[var(--text-soft)] shrink-0">
                    {t('discount')} (৳)
                  </span>
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={discount || ''}
                    placeholder="0"
                    onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
                    aria-label={`${t('discount')} (৳)`}
                    className="w-full min-w-0 bg-transparent text-right text-xs font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                  />
                </div>
              </div>

              {effectiveDiscount > 0 && (
                <div className="flex items-center justify-between text-[11.5px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>{t('discount')}</span>
                  <span className="tabular-nums">− {fmtBDT(effectiveDiscount)}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-dashed border-[var(--border-strong)]">
              <div>
                <div className="text-[10.5px] font-semibold text-[var(--text-soft)]">
                  {t('grand_total')} ({liveQuote.totalQty} {t('pcs_unit')})
                </div>
                <div className="text-base font-extrabold text-[var(--primary)] tabular-nums leading-tight">
                  {fmtBDT(liveQuote.finalTotal)}
                </div>
              </div>

              <button
                type="button"
                onClick={handleCopyLiveQuote}
                className="h-9 px-3.5 rounded-full bg-[var(--primary)]/14 hover:bg-[var(--primary)]/20 border border-[var(--primary)]/30 text-[var(--primary)] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer tactile shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'কোটেশন কপি' : 'Copy Quote'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Cart List */}
        {cart.length > 0 && (
          <div className="pt-2 border-t border-dashed border-[var(--border-subtle)] space-y-1.5">
            <div className="text-xs font-bold text-[var(--text-soft)]">
              {t('order_items')} ({cart.length})
            </div>
            {cart.map((it, idx) => (
              <div
                key={`${it.kind}-${it.name}-${it.variant}-${it.size}-${idx}`}
                className="flex items-center justify-between gap-2 p-2.5 rounded-2xl glass-sub"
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
                    <span className={it.kind === 'return' ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}>
                      {fmtBDT(it.unit_price)} × {it.qty} ={' '}
                      {it.kind === 'return' ? `− ${fmtBDT(it.unit_price * it.qty)}` : fmtBDT(it.unit_price * it.qty)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateCartQty(idx, -1)}
                    className="w-7 h-7 rounded-xl glass-card flex items-center justify-center cursor-pointer tactile"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="w-5 text-center text-xs font-bold tabular-nums">{it.qty}</span>
                  <button
                    type="button"
                    onClick={() => updateCartQty(idx, 1)}
                    className="w-7 h-7 rounded-xl glass-card flex items-center justify-center cursor-pointer tactile"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCartItem(idx)}
                    className="w-7 h-7 rounded-xl bg-red-500/12 text-[var(--danger)] flex items-center justify-center cursor-pointer tactile ml-0.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}

            {isExchange && (
              <div className="p-2.5 rounded-2xl bg-indigo-500/8 border border-indigo-500/20 space-y-1 text-[11.5px]">
                <div className="flex justify-between text-[var(--text-soft)]">
                  <span>{lang === 'bn' ? 'নতুন পণ্যের মূল্য' : 'New Items Total'}</span>
                  <span className="font-bold tabular-nums text-[var(--text)]">
                    {fmtBDT(exchangeSendTotal)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-700 dark:text-amber-400">
                  <span>{lang === 'bn' ? 'ফেরত পণ্যের মূল্য' : 'Returned Items Total'}</span>
                  <span className="font-bold tabular-nums">− {fmtBDT(exchangeReturnTotal)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-dashed border-indigo-500/25 font-extrabold text-[var(--primary)]">
                  <span>{lang === 'bn' ? 'মূল্যের পার্থক্য' : 'Price Difference'}</span>
                  <span className="tabular-nums">
                    {productTotal > 0
                      ? fmtBDT(productTotal)
                      : lang === 'bn'
                        ? '৳0 (সমান মূল্য)'
                        : '৳0 (Equal Price)'}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Delivery & Billing */}
      <section className="glass-panel rounded-3xl p-3.5 space-y-3">
        <div className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
          {t('delivery_bill')}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setDeliveryLoc('inside');
              setDeliveryCharge(deliveryCfg.inside);
            }}
            className={`py-2.5 px-3 rounded-2xl text-xs font-bold cursor-pointer tactile ${
              deliveryLoc === 'inside'
                ? 'bg-[var(--primary)] text-white shadow-sm'
                : 'glass-sub text-[var(--text)]'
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
            className={`py-2.5 px-3 rounded-2xl text-xs font-bold cursor-pointer tactile ${
              deliveryLoc === 'outside'
                ? 'bg-[var(--primary)] text-white shadow-sm'
                : 'glass-sub text-[var(--text)]'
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
              className="w-full px-3.5 py-2 rounded-2xl glass-input text-sm font-bold tabular-nums text-[var(--text)] disabled:opacity-50"
            />
          </div>

          <label className="h-[38px] px-3 rounded-2xl glass-sub flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isFreeDelivery}
              onChange={(e) => setIsFreeDelivery(e.target.checked)}
              className="w-4 h-4 accent-[var(--primary)]"
            />
            <span className="text-xs font-bold text-[var(--text)]">{t('free_delivery')}</span>
          </label>
        </div>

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
              className="w-full px-3.5 py-2 rounded-2xl glass-input text-sm font-bold tabular-nums text-[var(--text)]"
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
              className="w-full px-3.5 py-2 rounded-2xl glass-input text-sm font-bold tabular-nums text-[var(--text)]"
            />
          </div>

          <div className="col-span-2 sm:col-span-1">
            <label className="block text-xs font-semibold text-[var(--text-soft)] mb-1">
              {t('payment_method')}
            </label>
            <PortalSelect
              value={advanceMethod}
              ariaLabel={t('payment_method')}
              onChange={(val) => {
                setAdvanceMethod(val);
                if (val === 'cod') {
                  setAdvanceAmount(0);
                }
              }}
              options={[
                {
                  value: 'cod',
                  label: 'Cash on Delivery (COD)',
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
                  label: 'Bank Transfer',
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
              ] satisfies PortalSelectOption[]}
            />
          </div>
        </div>

        {/* Total Box */}
        <div className="rounded-2xl glass-sub p-3 space-y-1 text-xs">
          {isExchange ? (
            <>
              <div className="flex justify-between text-[var(--text-soft)]">
                <span>{lang === 'bn' ? 'নতুন পণ্যের মূল্য' : 'New Items Total'}</span>
                <span className="font-bold tabular-nums text-[var(--text)]">
                  {fmtBDT(exchangeSendTotal)}
                </span>
              </div>
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>{lang === 'bn' ? 'ফেরত পণ্যের মূল্য' : 'Returned Items Total'}</span>
                <span className="font-bold tabular-nums">− {fmtBDT(exchangeReturnTotal)}</span>
              </div>
              <div className="flex justify-between text-[var(--text-soft)]">
                <span>{lang === 'bn' ? 'মূল্যের পার্থক্য' : 'Price Difference'}</span>
                <span className="font-bold tabular-nums text-[var(--primary)]">
                  {productTotal > 0
                    ? fmtBDT(productTotal)
                    : lang === 'bn'
                      ? '৳0 (সমান মূল্য)'
                      : '৳0 (Equal Price)'}
                </span>
              </div>
            </>
          ) : (
            <div className="flex justify-between text-[var(--text-soft)]">
              <span>{t('product_total')}</span>
              <span className="font-bold tabular-nums text-[var(--text)]">{fmtBDT(productTotal)}</span>
            </div>
          )}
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
            <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-bold">
              <span>{t('advance_payment')}</span>
              <span className="tabular-nums">{fmtBDT(effectiveAdvance)}</span>
            </div>
          )}
          <div className="flex justify-between text-amber-600 dark:text-amber-400 font-bold">
            <span>
              {t('due_amount')}
              {effectiveAdvance === 0 ? ' (COD)' : ''}
            </span>
            <span className="tabular-nums">{fmtBDT(dueAmount)}</span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowQuote(true)}
            className="px-4 py-3 rounded-2xl glass-sub text-[var(--text)] text-xs font-bold flex items-center gap-1.5 cursor-pointer tactile shrink-0"
          >
            <FileText className="w-4 h-4 text-[var(--primary)]" />
            <span>{t('quick_quote')}</span>
          </button>
          <button
            type="submit"
            className="flex-1 py-3 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer tactile shadow-md"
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

      {showReview && (
        <Suspense fallback={null}>
          <PreSaveSummaryModal
            open={showReview}
            onClose={() => setShowReview(false)}
            onConfirm={handleFinalConfirm}
            submitting={isConfirming}
            source={source || 'other'}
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
        </Suspense>
      )}

      {showQuote && (
        <Suspense fallback={null}>
          <QuotationModal
            open={showQuote}
            onClose={() => setShowQuote(false)}
            items={liveQuote.items.map((it) => ({
              name: it.name,
              qty: it.qty,
              subtotal: it.subtotal,
              kind: it.kind,
            }))}
            location={deliveryLoc}
            deliveryConfig={deliveryCfg}
            deliveryCharge={liveQuote.appliedDelivery}
            isFreeDelivery={liveQuote.freeApplied}
            discount={effectiveDiscount}
            advance={effectiveAdvance}
            isExchange={isExchange}
          />
        </Suspense>
      )}

      {savedModal && (
        <Suspense fallback={null}>
          <SuccessModal
            order={savedModal.order}
            offlineQueued={savedModal.offlineQueued}
            onClose={() => setSavedModal(null)}
          />
        </Suspense>
      )}
    </form>
  );
};

export default NewOrderPage;
