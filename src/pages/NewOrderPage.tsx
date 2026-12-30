import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  History,
  Lock,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import {
  useAllCachedOrders,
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
  normalizeBdPhone,
} from '@/lib/phone';
import { buildCustomerProfiles } from '@/lib/customerCrm';
import {
  CUSTOMER_NOTES_EVENT,
  readCustomerNote,
  type CustomerNoteRecord,
} from '@/lib/customerNotes';
import { triggerSmartNotification } from '@/lib/smartAlerts';
import {
  analyzeAddressCompleteness,
  buildMissingAddressMessage,
  parseCustomerOrderMessage,
} from '@/lib/smartParser';
import { getOrderStatusLabel } from '@/lib/orderStatus';
import {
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

import { PreSaveSummaryModal } from '@/components/PreSaveSummaryModal';
import { SuccessModal } from '@/components/SuccessModal';
import { InlineQuoteCard } from '@/components/InlineQuoteCard';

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
  const { perms, canEditOrder } = usePermissions();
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
  const rawOrderText =
    (location.state as { rawOrderText?: string } | null)?.rawOrderText ?? null;
  const isEditMode = Boolean(editOrder);
  const canSubmitOrder = isEditMode ? canEditOrder(editOrder) : perms.create_orders;
  const [pasteBoxText, setPasteBoxText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const appliedRawTextRef = useRef<string | null>(null);

  const [source, setSource] = useState<OrderSource | null>(() =>
    editOrder ? editOrder.source || 'other' : null,
  );
  const [sourceError, setSourceError] = useState(false);
  const sourceSectionRef = useRef<HTMLElement | null>(null);
  const [phone, setPhone] = useState(() => editOrder?.phone || '');
  const [name, setName] = useState(() => editOrder?.name || '');
  const [address, setAddress] = useState(() => editOrder?.address || '');
  const [notes, setNotes] = useState(() => editOrder?.notes || '');
  const [receiptLink, setReceiptLink] = useState(() => editOrder?.receipt_link || '');

  const [isExchange, setIsExchange] = useState(() =>
    editOrder ? Boolean(editOrder.is_exchange) : false,
  );
  const [exchangeKind, setExchangeKind] = useState<'new' | 'return'>('new');
  const [selectedProductId, setSelectedProductId] = useState<string>(
    () => activeProducts[0]?.id || '',
  );
  const [selectedVariant, setSelectedVariant] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [sizeError, setSizeError] = useState(false);
  const sizeSectionRef = useRef<HTMLDivElement | null>(null);
  const [itemQty, setItemQty] = useState<number>(1);
  const [cart, setCart] = useState<DraftItem[]>(() => {
    if (editOrder) {
      return (editOrder.items || []).map((it) => {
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
      });
    }
    return [];
  });

  const [deliveryLoc, setDeliveryLoc] = useState<OrderLocation>(() =>
    editOrder ? editOrder.location || 'inside' : 'inside',
  );
  const [deliveryCharge, setDeliveryCharge] = useState<number>(() =>
    editOrder ? Number(editOrder.delivery_charge) || 0 : deliveryCfg.inside,
  );
  const [isFreeDelivery, setIsFreeDelivery] = useState(() =>
    editOrder ? Boolean(editOrder.is_free_delivery) : false,
  );
  const [discount, setDiscount] = useState<number>(() =>
    editOrder ? Number(editOrder.discount) || 0 : 0,
  );
  const [advanceAmount, setAdvanceAmount] = useState<number>(() =>
    editOrder ? Number(editOrder.advance_amount) || 0 : 0,
  );
  const [advanceMethod, setAdvanceMethod] = useState<string>(() =>
    editOrder
      ? editOrder.advance_method || (Number(editOrder.advance_amount) > 0 ? '' : 'cod')
      : 'cod',
  );

  const [showReview, setShowReview] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const submittingLockRef = useRef(false);
  const [savedModal, setSavedModal] = useState<{
    order: Order;
    offlineQueued?: boolean;
  } | null>(null);

  const [autoFilledPhone, setAutoFilledPhone] = useState<string>(() => editOrder?.phone || '');
  const backfilledEditOrderRef = useRef<string | null>(
    editOrder && products.length > 0 ? editOrder.id : null,
  );
  const syncedEditOrderIdRef = useRef<string | null>(editOrder?.id || null);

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

  // Apply pasted raw order form text (from DailyNotepad or Smart Paste box)
  const applyParsedOrderText = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const parsed = parseCustomerOrderMessage(clean, activeProducts, sizes, settings);
    let filled = 0;
    if (parsed.phone) {
      setPhone(formatBdPhoneInput(parsed.phone));
      filled += 1;
    }
    if (parsed.name) {
      setName(parsed.name);
      filled += 1;
    }
    if (parsed.address) {
      setAddress(parsed.address);
      filled += 1;
    }
    if (parsed.suggestedLocation) {
      setDeliveryLoc(parsed.suggestedLocation);
      setDeliveryCharge(
        parsed.suggestedLocation === 'inside' ? deliveryCfg.inside : deliveryCfg.outside,
      );
      filled += 1;
    }
    if (parsed.matchedProduct) {
      setSelectedProductId(parsed.matchedProduct.id);
      if (parsed.matchedVariant) setSelectedVariant(parsed.matchedVariant);
      if (parsed.matchedSize) setSelectedSize(parsed.matchedSize);
      if (parsed.matchedQty > 0) setItemQty(parsed.matchedQty);
      filled += 1;
    }
    if (filled > 0) {
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? `স্মার্ট পার্সার ${filled}টি তথ্য অটো-ফিল করেছে!`
          : `Auto-filled ${filled} field(s) from message!`,
      );
      setPasteBoxText('');
      setShowPasteBox(false);
    } else {
      showToast(
        lang === 'bn'
          ? 'তথ্য শনাক্ত করা যায়নি — দয়া করে ফোন/নাম/ঠিকানা যাচাই করুন'
          : 'Could not detect order fields — please verify text',
        { variant: 'info' },
      );
    }
  };

  useEffect(() => {
    if (isEditMode || !rawOrderText || appliedRawTextRef.current === rawOrderText) return;
    if (activeProducts.length === 0) return;
    appliedRawTextRef.current = rawOrderText;
    applyParsedOrderText(rawOrderText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditMode, rawOrderText, activeProducts.length]);

  useEffect(() => {
    if (!editOrder || syncedEditOrderIdRef.current === editOrder.id) return;
    syncedEditOrderIdRef.current = editOrder.id;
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
  }, [editOrder, products]);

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
  const allCachedOrders = useAllCachedOrders();
  const { data: lookup } = useCustomerLookup(phone);
  const [crmNoteVersion, setCrmNoteVersion] = useState(0);

  useEffect(() => {
    const onNotesChange = () => setCrmNoteVersion((v) => v + 1);
    window.addEventListener(CUSTOMER_NOTES_EVENT, onNotesChange);
    return () => window.removeEventListener(CUSTOMER_NOTES_EVENT, onNotesChange);
  }, []);

  const normTypedPhone = useMemo(() => normalizeBdPhone(phone), [phone]);
  const matchedCustomerProfile = useMemo(() => {
    if (!normTypedPhone || normTypedPhone.length < 10) return null;
    const profiles = buildCustomerProfiles(allCachedOrders);
    return profiles.find((p) => p.phoneNorm === normTypedPhone) || null;
  }, [allCachedOrders, normTypedPhone]);

  const savedCrmNote: CustomerNoteRecord | null = useMemo(() => {
    if (!normTypedPhone || normTypedPhone.length < 10) return null;
    void crmNoteVersion;
    return readCustomerNote(normTypedPhone);
  }, [crmNoteVersion, normTypedPhone]);

  const duplicate24hOrders = useMemo(() => {
    if (isEditMode || !lookup?.recent_7d_orders?.length) return [];
    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    return lookup.recent_7d_orders.filter((rec) => {
      const ms = Date.parse(rec.created_at || '');
      return Number.isFinite(ms) && ms >= cutoffMs;
    });
  }, [isEditMode, lookup?.recent_7d_orders]);

  const duplicateOlder7dOrders = useMemo(() => {
    if (isEditMode || !lookup?.recent_7d_orders?.length) return [];
    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    return lookup.recent_7d_orders.filter((rec) => {
      const ms = Date.parse(rec.created_at || '');
      return !Number.isFinite(ms) || ms < cutoffMs;
    });
  }, [isEditMode, lookup?.recent_7d_orders]);

  useEffect(() => {
    if (isEditMode || !lookup?.found) return;
    if (lookup.phone_norm && lookup.phone_norm === autoFilledPhone) return;
    if (!name.trim() && lookup.name) setName(lookup.name);
    if (!address.trim() && lookup.address) {
      setAddress(lookup.address);
      const analysis = analyzeAddressCompleteness(lookup.address);
      if (analysis.suggestedLocation === 'inside') {
        setDeliveryLoc('inside');
        setDeliveryCharge(deliveryCfg.inside);
      } else if (analysis.suggestedLocation === 'outside') {
        setDeliveryLoc('outside');
        setDeliveryCharge(deliveryCfg.outside);
      }
    }
    if (!notes.trim() && lookup.notes) setNotes(lookup.notes);
    setAutoFilledPhone(lookup.phone_norm);
  }, [address, autoFilledPhone, deliveryCfg.inside, deliveryCfg.outside, isEditMode, lookup, name, notes]);

  useEffect(() => {
    if (isEditMode) return;
    const isRisky =
      matchedCustomerProfile?.segment === 'risky' ||
      (lookup?.cancelled_orders ?? 0) >= 2 ||
      duplicate24hOrders.length > 0;
    if (!isRisky) return;
    const key = lookup?.phone_norm || normTypedPhone;
    if (key && lastWarnedPhoneRef.current !== key) {
      lastWarnedPhoneRef.current = key;
      triggerHaptic('warning');
      if (matchedCustomerProfile?.segment === 'risky') {
        triggerSmartNotification(
          'highRiskOrder',
          lang === 'bn' ? 'হাই-রিস্ক কাস্টমার সতর্কতা' : 'High-Risk Customer Alert',
          lang === 'bn'
            ? `${matchedCustomerProfile.name} (${normTypedPhone}) — আগে ${matchedCustomerProfile.cancelledOrders}টি ক্যানসেল/রিটার্ন রয়েছে।`
            : `${matchedCustomerProfile.name} (${normTypedPhone}) has ${matchedCustomerProfile.cancelledOrders} past cancels/returns.`,
        );
      }
    }
  }, [duplicate24hOrders.length, isEditMode, lang, lookup?.cancelled_orders, lookup?.phone_norm, matchedCustomerProfile, normTypedPhone]);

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
    setItemQty(1);
  };

  const handleAddToCart = () => {
    if (!selectedProduct) return;
    const sizeVal = productSizes.length === 0 ? selectedSize || 'Free' : selectedSize;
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

  const quoteSeedItems = useMemo(() => {
    if (cart.length > 0) {
      return cart.map((c) => ({
        name: c.name,
        productId: c.product_id,
        short: c.short,
        variant: c.variant,
        size: c.size,
        qty: c.qty,
        unitPrice: c.unit_price,
        subtotal: c.unit_price * c.qty,
        kind: c.kind,
      }));
    }
    if (selectedProduct) {
      const unit = Number(selectedProduct.price) || 0;
      return [
        {
          name: selectedProduct.name,
          productId: selectedProduct.id,
          short: selectedProduct.short,
          variant: selectedVariant,
          size: selectedSize,
          qty: itemQty,
          unitPrice: unit,
          subtotal: unit * itemQty,
          kind: 'new' as const,
        },
      ];
    }
    return [];
  }, [cart, itemQty, selectedProduct, selectedSize, selectedVariant]);

  const phoneTrimmed = phone.trim();
  const phoneInvalid = phoneTrimmed.length > 0 && !isValidBdPhone(phoneTrimmed);
  const addrQuality = checkAddressQuality(address);
  const addrAnalysis = useMemo(() => analyzeAddressCompleteness(address), [address]);

  const handleAddressChange = (nextAddress: string) => {
    setAddress(nextAddress);
    if (isEditMode) return;
    const analysis = analyzeAddressCompleteness(nextAddress);
    if (analysis.suggestedLocation === 'inside') {
      setDeliveryLoc('inside');
      setDeliveryCharge(deliveryCfg.inside);
    } else if (analysis.suggestedLocation === 'outside') {
      setDeliveryLoc('outside');
      setDeliveryCharge(deliveryCfg.outside);
    }
  };

  const handleCopyMissingAddressMsg = async () => {
    const msg = buildMissingAddressMessage({
      missingThana: addrAnalysis.missingThana,
      missingDistrict: addrAnalysis.missingDistrict,
      customerName: name,
      lang: 'bn',
    });
    const ok = await copyTextNativeOrWeb(msg);
    if (ok) {
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? 'থানা/জেলা চাওয়ার বাংলা মেসেজ কপি হয়েছে!'
          : 'Bangla missing address message copied!',
      );
    }
  };

  const resetForm = () => {
    setSource(null);
    setSourceError(false);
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
    setItemQty(1);
  };

  const handleOpenReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitOrder) return;
    if (!source) {
      setSourceError(true);
      triggerHaptic('warning');
      sourceSectionRef.current?.scrollIntoView({ behavior: 'auto', block: 'center' });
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
    const itemMissingVariant = cart.find((it) => {
      const prod = products.find((p) => (it.product_id ? p.id === it.product_id : p.name === it.name));
      return Boolean(prod && (prod.variants?.length || 0) > 0 && !it.variant);
    });
    if (itemMissingVariant) {
      triggerHaptic('warning');
      showToast(
        lang === 'bn'
          ? `অর্ডার কনফার্ম করতে "${itemMissingVariant.name}"-এর ভেরিয়েন্ট/রঙ সিলেক্ট করে আবার যোগ করুন`
          : `Please select a variant for "${itemMissingVariant.name}" before confirming`,
        { variant: 'error' },
      );
      return;
    }
    const itemMissingSize = cart.find((it) => {
      const prod = products.find((p) => (it.product_id ? p.id === it.product_id : p.name === it.name));
      const pSizes = prod ? getProductSizes(prod, settings, sizes) : sizes.map((s) => s.name);
      return pSizes.length > 0 && !it.size;
    });
    if (itemMissingSize) {
      setSizeError(true);
      triggerHaptic('warning');
      showToast(
        lang === 'bn'
          ? `অর্ডার কনফার্ম করতে "${itemMissingSize.name}"-এর সাইজ সিলেক্ট করে আবার যোগ করুন`
          : `Please select a size for "${itemMissingSize.name}" before confirming`,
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

  if (!canSubmitOrder) {
    return (
      <div className="glass-panel rounded-3xl p-7 text-center space-y-3 my-4">
        <div className="w-12 h-12 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-extrabold text-[var(--text)]">
          {isEditMode
            ? lang === 'bn'
              ? 'এই অর্ডার এডিট করার অনুমতি নেই'
              : 'Edit Access Restricted'
            : lang === 'bn'
              ? 'নতুন অর্ডার তৈরির অনুমতি নেই'
              : 'Create Order Access Restricted'}
        </h2>
        <p className="text-xs text-[var(--text-soft)] max-w-sm mx-auto">
          {isEditMode
            ? lang === 'bn'
              ? 'আপনার রোলের জন্য অন্যের বা এই অর্ডার এডিট করা সীমিত রাখা হয়েছে।'
              : 'Your role does not allow editing this order.'
            : lang === 'bn'
              ? 'আপনার রোলের জন্য নতুন অর্ডার এন্ট্রি করার অনুমতি বন্ধ রাখা হয়েছে।'
              : 'Your role does not allow creating new orders.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/orders', { replace: true })}
          className="px-5 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
        >
          {lang === 'bn' ? 'অর্ডার তালিকায় যান' : 'Go to Orders'}
        </button>
      </div>
    );
  }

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

      {/* Compact Top Header Strip */}
      {!isEditMode && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h1 className="text-sm font-extrabold text-[var(--text)] tracking-tight">
              {t('nav_new')}
            </h1>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setShowPasteBox((v) => !v);
              }}
              className={`h-9 px-3 rounded-2xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer tactile ${
                showPasteBox
                  ? 'bg-[#1877f2] text-white'
                  : 'glass-panel text-[#1877f2]'
              }`}
            >
              <span>{lang === 'bn' ? 'ফর্ম পেস্ট' : 'Smart Paste'}</span>
            </button>
          </div>

          {showPasteBox && (
            <div className="glass-panel rounded-2xl p-3 space-y-2 border border-[#1877f2]/35">
              <textarea
                rows={4}
                value={pasteBoxText}
                onChange={(e) => setPasteBoxText(e.target.value)}
                placeholder={
                  lang === 'bn'
                    ? 'কাস্টমারের পুরো অর্ডার ফর্ম বা মেসেজ এখানে পেস্ট করুন (নাম, ফোন, ঠিকানা, প্রোডাক্ট)...'
                    : 'Paste full customer order message here to auto-fill...'
                }
                className="w-full px-3 py-2 rounded-xl glass-input text-xs leading-relaxed text-[var(--text)] resize-y"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPasteBoxText('');
                    setShowPasteBox(false);
                  }}
                  className="h-8 px-3 rounded-xl glass-sub text-xs font-bold text-[var(--text-soft)] cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={!pasteBoxText.trim()}
                  onClick={() => applyParsedOrderText(pasteBoxText)}
                  className="h-8 px-3.5 rounded-xl bg-[#1877f2] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                >
                  {lang === 'bn' ? 'অটো-ফিল করুন' : 'Auto-Fill'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Order Source — Mandatory Icon-Only Glass Pills (No Default Selected) */}
      <section
        ref={sourceSectionRef}
        className={`glass-panel rounded-3xl p-3.5 ${
          sourceError && !source
            ? 'ring-2 ring-red-500/80 border-red-500/50 bg-red-500/[0.06] shadow-[0_0_24px_-4px_rgba(239,68,68,0.28)]'
            : ''
        }`}
      >
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
            {t('order_source')}
          </span>
          {source ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--primary)] text-white text-[11px] font-bold shadow-xs">
              <Check className="w-3 h-3 stroke-[3]" />
              <span>{getSourceLabel(source, lang)}</span>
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
        <div className="flex flex-wrap items-center gap-2.5">
          {ORDER_SOURCES.map((src) => {
            const active = source === src.id;
            const hasSelection = Boolean(source);
            const label = getSourceLabel(src.id, lang);
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setSource(src.id);
                  setSourceError(false);
                }}
                title={label}
                aria-label={label}
                aria-pressed={active}
                className={`relative w-12 h-12 rounded-2xl flex items-center justify-center cursor-pointer tactile ${
                  active
                    ? 'bg-blue-500/18 dark:bg-blue-500/28 border-2 border-[var(--primary)] ring-2 ring-[var(--primary)]/25 shadow-[0_6px_16px_-4px_rgba(10,102,255,0.36)] opacity-100'
                    : hasSelection
                      ? 'bg-white/65 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60 opacity-50 grayscale-[25%] hover:opacity-90 hover:grayscale-0'
                      : sourceError
                        ? 'bg-red-500/10 border border-red-400/70 opacity-95 hover:opacity-100'
                        : 'bg-white/90 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700/80 shadow-xs opacity-95 hover:opacity-100 hover:border-[var(--primary)]/45'
                }`}
              >
                <SourceIcon source={src.id} className="w-6 h-6" />
                {active && (
                  <span className="absolute -top-1.5 -right-1.5 w-[18px] h-[18px] rounded-full bg-[var(--primary)] text-white flex items-center justify-center shadow-xs border-2 border-white dark:border-slate-900">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Customer Info */}
      <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
            {t('customer_info')}
          </h2>
          <div className="flex items-center gap-1.5 flex-wrap">
            {matchedCustomerProfile && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-extrabold border ${
                  matchedCustomerProfile.segment === 'vip'
                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35'
                    : matchedCustomerProfile.segment === 'risky'
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35'
                      : matchedCustomerProfile.segment === 'repeat'
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25'
                }`}
              >
                {matchedCustomerProfile.segment === 'vip'
                  ? 'VIP'
                  : matchedCustomerProfile.segment === 'risky'
                    ? lang === 'bn' ? 'ঝুঁকিপূর্ণ' : 'Risky'
                    : matchedCustomerProfile.segment === 'repeat'
                      ? lang === 'bn' ? 'রিপিট' : 'Repeat'
                      : lang === 'bn' ? 'নতুন' : 'New'}
                {matchedCustomerProfile.totalOrders > 0 && ` · ${matchedCustomerProfile.totalOrders}`}
              </span>
            )}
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
        </div>

        {/* Saved Private CRM Note & Tags Warning */}
        {!isEditMode && savedCrmNote && (savedCrmNote.tags.length > 0 || savedCrmNote.note) && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-rose-900 dark:text-rose-200 text-xs space-y-1">
            <div className="font-extrabold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{lang === 'bn' ? 'কাস্টমার CRM নোট ও ট্যাগ' : 'Customer CRM Note & Tags'}</span>
            </div>
            {savedCrmNote.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 text-[10.5px] font-bold">
                {savedCrmNote.tags.map((tag) => (
                  <span key={tag} className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30">
                    {tag}
                  </span>
                ))}
              </div>
            )}
            {savedCrmNote.note && (
              <div className="text-[11.5px] opacity-95 leading-snug">{savedCrmNote.note}</div>
            )}
          </div>
        )}

        {/* Cancel / Return Risk Warning with Pre vs Post Courier Breakdown */}
        {!isEditMode &&
          ((lookup && lookup.cancelled_orders > 0) ||
            (matchedCustomerProfile && matchedCustomerProfile.cancelledOrders > 0)) && (
            <div className="p-3 rounded-2xl bg-rose-500/12 border border-rose-500/40 text-rose-900 dark:text-rose-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="space-y-0.5">
                <div className="font-extrabold">
                  {lang === 'bn'
                    ? `সতর্কতা: এই নম্বরে আগে ${Math.max(lookup?.cancelled_orders || 0, matchedCustomerProfile?.cancelledOrders || 0)}টি ক্যানসেল/রিটার্ন অর্ডার আছে!`
                    : `Warning: ${Math.max(lookup?.cancelled_orders || 0, matchedCustomerProfile?.cancelledOrders || 0)} previous cancelled/returned order(s)!`}
                </div>
                <div className="text-[11px] opacity-90 tabular-nums">
                  {matchedCustomerProfile
                    ? lang === 'bn'
                      ? `মোট ${matchedCustomerProfile.totalOrders}টি · কুরিয়ারের আগে: ${matchedCustomerProfile.preCourierCancels}টি · কুরিয়ারের পর: ${matchedCustomerProfile.postCourierCancels}টি${matchedCustomerProfile.successRate !== null ? ` · সাফল্য ${matchedCustomerProfile.successRate}%` : ''}`
                      : `Total ${matchedCustomerProfile.totalOrders} · Pre-courier: ${matchedCustomerProfile.preCourierCancels} · Post-courier: ${matchedCustomerProfile.postCourierCancels}${matchedCustomerProfile.successRate !== null ? ` · Success ${matchedCustomerProfile.successRate}%` : ''}`
                    : lang === 'bn'
                      ? `মোট পূর্বের অর্ডার: ${lookup?.total_orders || 0}টি — কনফার্ম করার আগে কল করে বা অগ্রিম নিশ্চিত করুন।`
                      : `Total past orders: ${lookup?.total_orders || 0} — confirm carefully or request advance.`}
                </div>
              </div>
            </div>
          )}

        {/* Prominent 24-Hour Duplicate Order Alert */}
        {!isEditMode && duplicate24hOrders.length > 0 && (
          <div className="p-3 rounded-2xl bg-red-600/15 border border-red-500/50 text-red-900 dark:text-red-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <div className="space-y-0.5">
              <div className="font-extrabold">
                {lang === 'bn'
                  ? `ডুপ্লিকেট সতর্কতা: গত ২৪ ঘণ্টার মধ্যে এই নম্বরে ${duplicate24hOrders.length}টি অর্ডার হয়েছে!`
                  : `Duplicate Alert: ${duplicate24hOrders.length} order(s) placed within the last 24 hours!`}
              </div>
              {duplicate24hOrders.slice(0, 3).map((rec) => (
                <div key={rec.id} className="tabular-nums text-[11px]">
                  #{rec.order_no} · {rec.created_by_name || (lang === 'bn' ? 'সদস্য' : 'Member')} ·{' '}
                  {formatDateShort(rec.created_at, lang)} · {fmtBDT(rec.total)} (
                  {getOrderStatusLabel(rec.status, lang)})
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Older 7-Day Duplicate Order Warning */}
        {!isEditMode && duplicateOlder7dOrders.length > 0 && (
          <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-0.5">
              <div className="font-bold">{t('duplicate_warning_title')}</div>
              {duplicateOlder7dOrders.slice(0, 3).map((rec) => (
                <div key={rec.id} className="tabular-nums">
                  #{rec.order_no} · {rec.created_by_name || (lang === 'bn' ? 'সদস্য' : 'Member')} ·{' '}
                  {formatDateShort(rec.created_at, lang)} · {fmtBDT(rec.total)} (
                  {getOrderStatusLabel(rec.status, lang)})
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
              onChange={(e) => setPhone(formatBdPhoneInput(e.target.value))}
              placeholder={t('mobile_placeholder')}
              className={`w-full px-3.5 py-2.5 rounded-2xl glass-input text-sm font-semibold tabular-nums text-[var(--text)] ${
                phoneInvalid ? '!border-[var(--danger)]' : ''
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
            onChange={(e) => handleAddressChange(e.target.value)}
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

          <label
            className={`inline-flex items-center gap-2 cursor-pointer select-none px-2.5 py-1 rounded-full border ${
              isExchange
                ? 'bg-indigo-500/15 border-indigo-500/45 text-indigo-700 dark:text-indigo-300 shadow-xs'
                : 'bg-white/85 dark:bg-slate-800/75 border-slate-200/90 dark:border-slate-700/80 text-[var(--text)]'
            }`}
          >
            <input
              type="checkbox"
              checked={isExchange}
              onChange={(e) => setIsExchange(e.target.checked)}
              className="w-4 h-4 accent-[var(--primary)] rounded"
            />
            <span className="text-xs font-bold inline-flex items-center gap-1">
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
                className={`py-2 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile ${
                  exchangeKind === 'new'
                    ? 'bg-[var(--primary)] text-white shadow-sm ring-2 ring-[var(--primary)]/20'
                    : 'bg-white/85 dark:bg-slate-800/75 border border-slate-200/90 dark:border-slate-700/80 text-[var(--text-soft)]'
                }`}
              >
                {exchangeKind === 'new' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                <span>{t('exchange_send_new')}</span>
              </button>
              <button
                type="button"
                onClick={() => setExchangeKind('return')}
                className={`py-2 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile ${
                  exchangeKind === 'return'
                    ? 'bg-amber-600 text-white shadow-sm ring-2 ring-amber-500/25'
                    : 'bg-white/85 dark:bg-slate-800/75 border border-slate-200/90 dark:border-slate-700/80 text-[var(--text-soft)]'
                }`}
              >
                {exchangeKind === 'return' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                <span>{t('exchange_receive_old')}</span>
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
                aria-pressed={active}
                onClick={() => handleSelectProduct(p.id)}
                className={`p-2.5 rounded-2xl text-left flex items-center gap-3 cursor-pointer tactile ${
                  active
                    ? 'bg-blue-50/95 dark:bg-blue-500/20 border-2 border-[var(--primary)] ring-3 ring-[var(--primary)]/20 shadow-[0_6px_20px_-6px_rgba(10,102,255,0.35)] opacity-100'
                    : 'bg-white/85 dark:bg-slate-900/55 border border-slate-200/90 dark:border-slate-700/75 hover:border-[var(--primary)]/45 opacity-90 hover:opacity-100'
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl overflow-hidden flex items-center justify-center shrink-0 ${
                    active
                      ? 'border-2 border-[var(--primary)]/50 bg-white dark:bg-slate-900 shadow-xs'
                      : 'border border-slate-200/80 dark:border-slate-700/70 bg-white/90 dark:bg-slate-800/80'
                  }`}
                >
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
                  <div
                    className={`text-[13.5px] font-bold leading-snug break-words ${
                      active ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                    }`}
                  >
                    {p.name}
                  </div>
                  <div className="text-xs font-bold text-[var(--primary)] tabular-nums mt-0.5">
                    {fmtBDT(p.price)}
                    <span className="ml-1.5 text-[10.5px] font-semibold text-[var(--text-soft)]">
                      ({p.short})
                    </span>
                  </div>
                </div>
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-[var(--primary)] text-white shadow-xs'
                      : 'border-2 border-slate-300/80 dark:border-slate-600/80 bg-white/60 dark:bg-slate-800/50'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Variant Pills (optional for price quote, required for confirming order) */}
        {selectedProduct && selectedProduct.variants?.length > 0 && (
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-soft)] mb-1.5">
              <span>{t('variant')}</span>
              {selectedVariant ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--primary)] text-white text-[10.5px] font-bold shadow-xs">
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                  <span>{selectedVariant}</span>
                </span>
              ) : (
                <span className="text-[11px] text-[var(--text-soft)] font-semibold">
                  {lang === 'bn' ? 'দাম জানাতে ঐচ্ছিক' : 'Optional for quote'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {selectedProduct.variants.map((vr) => {
                const isVarActive = selectedVariant === vr;
                return (
                  <button
                    key={vr}
                    type="button"
                    aria-pressed={isVarActive}
                    onClick={() => {
                      triggerHaptic('light');
                      setSelectedVariant(vr);
                    }}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tactile ${
                      isVarActive
                        ? 'bg-[var(--primary)] text-white border border-[var(--primary)] shadow-sm ring-2 ring-[var(--primary)]/25'
                        : 'bg-white/85 dark:bg-slate-800/75 border border-slate-200/90 dark:border-slate-700/80 text-[var(--text)] hover:border-[var(--primary)]/45'
                    }`}
                  >
                    {isVarActive && <Check className="w-3 h-3 stroke-[3] shrink-0" />}
                    <span>{vr}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Size Pills (optional for price quote, required for confirming order) */}
        <div
          ref={sizeSectionRef}
          className={`rounded-2xl p-2.5 -mx-1 ${
            sizeError && !selectedSize
              ? 'ring-2 ring-red-500/80 bg-red-500/[0.06] shadow-[0_0_20px_-4px_rgba(239,68,68,0.28)]'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-semibold text-[var(--text-soft)]">
              {t('size')}
            </span>
            {selectedSize ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--primary)] text-white text-[10.5px] font-bold shadow-xs">
                <Check className="w-2.5 h-2.5 stroke-[3]" />
                <span>{selectedSize}</span>
              </span>
            ) : (
              <span
                className={`text-[11px] font-semibold ${
                  sizeError ? 'text-[var(--danger)] font-bold' : 'text-[var(--text-soft)]'
                }`}
              >
                {sizeError
                  ? lang === 'bn'
                    ? 'অর্ডার কনফার্মে সাইজ লাগবে'
                    : 'Size required to confirm'
                  : lang === 'bn'
                    ? 'দাম জানাতে ঐচ্ছিক'
                    : 'Optional for quote'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {productSizes.map((szName) => {
              const isSizeActive = selectedSize === szName;
              return (
                <button
                  key={szName}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setSelectedSize(szName);
                    setSizeError(false);
                  }}
                  aria-pressed={isSizeActive}
                  className={`min-w-[46px] min-h-[38px] px-3.5 rounded-full text-xs font-bold tabular-nums inline-flex items-center justify-center gap-1 cursor-pointer tactile ${
                    isSizeActive
                      ? 'bg-[var(--primary)] text-white border border-[var(--primary)] shadow-sm ring-2 ring-[var(--primary)]/25'
                      : sizeError
                        ? 'bg-red-500/8 border border-red-400/70 text-[var(--text)]'
                        : 'bg-white/85 dark:bg-slate-800/75 border border-slate-200/90 dark:border-slate-700/80 text-[var(--text)] hover:border-[var(--primary)]/45'
                  }`}
                >
                  {isSizeActive && <Check className="w-3 h-3 stroke-[3] shrink-0" />}
                  <span>{szName}</span>
                </button>
              );
            })}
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
                  <div className="text-[11px] text-[var(--text-soft)] tabular-nums flex items-center gap-1 flex-wrap">
                    {it.size ? (
                      <span>
                        {t('size')} {it.size} ·
                      </span>
                    ) : (
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        {lang === 'bn' ? 'সাইজ বাকি' : 'No size'} ·
                      </span>
                    )}
                    {!it.variant &&
                      (products.find((p) => (it.product_id ? p.id === it.product_id : p.name === it.name))?.variants?.length || 0) > 0 && (
                        <span className="text-amber-600 dark:text-amber-400 font-semibold">
                          {lang === 'bn' ? 'রঙ বাকি' : 'No variant'} ·
                        </span>
                      )}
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
            aria-pressed={deliveryLoc === 'inside'}
            onClick={() => {
              triggerHaptic('light');
              setDeliveryLoc('inside');
              setDeliveryCharge(deliveryCfg.inside);
            }}
            className={`py-2.5 px-3 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile ${
              deliveryLoc === 'inside'
                ? 'bg-[var(--primary)] text-white border-2 border-[var(--primary)] shadow-md ring-2 ring-[var(--primary)]/20'
                : 'bg-white/85 dark:bg-slate-800/75 border border-slate-200/90 dark:border-slate-700/80 text-[var(--text)] hover:border-[var(--primary)]/45'
            }`}
          >
            {deliveryLoc === 'inside' && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" />}
            <span>
              {t('inside_dhaka')} ({fmtBDT(deliveryCfg.inside)})
            </span>
          </button>
          <button
            type="button"
            aria-pressed={deliveryLoc === 'outside'}
            onClick={() => {
              triggerHaptic('light');
              setDeliveryLoc('outside');
              setDeliveryCharge(deliveryCfg.outside);
            }}
            className={`py-2.5 px-3 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile ${
              deliveryLoc === 'outside'
                ? 'bg-[var(--primary)] text-white border-2 border-[var(--primary)] shadow-md ring-2 ring-[var(--primary)]/20'
                : 'bg-white/85 dark:bg-slate-800/75 border border-slate-200/90 dark:border-slate-700/80 text-[var(--text)] hover:border-[var(--primary)]/45'
            }`}
          >
            {deliveryLoc === 'outside' && <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" />}
            <span>
              {t('outside_dhaka')} ({fmtBDT(deliveryCfg.outside)})
            </span>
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

          <label
            className={`h-[38px] px-3 rounded-2xl border flex items-center gap-2 cursor-pointer select-none ${
              isFreeDelivery
                ? 'bg-emerald-500/16 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 shadow-xs'
                : 'bg-white/85 dark:bg-slate-800/75 border-slate-200/90 dark:border-slate-700/80 text-[var(--text)]'
            }`}
          >
            <input
              type="checkbox"
              checked={isFreeDelivery}
              onChange={(e) => {
                triggerHaptic('light');
                setIsFreeDelivery(e.target.checked);
              }}
              className="w-4 h-4 accent-emerald-600 rounded shrink-0"
            />
            <span className="text-xs font-bold">{t('free_delivery')}</span>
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

        {/* Inline Live Quote Card (No Popup) */}
        <InlineQuoteCard
          items={quoteSeedItems}
          location={deliveryLoc}
          deliveryConfig={deliveryCfg}
          deliveryCharge={effectiveDelivery}
          isFreeDelivery={isFreeDelivery}
          discount={effectiveDiscount}
          advance={effectiveAdvance}
          isExchange={isExchange}
        />

        {/* Primary Confirm CTA */}
        <button
          type="submit"
          className="w-full h-12 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer tactile shadow-md"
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
      </section>

      {showReview && (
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
      )}

      {savedModal && (
        <SuccessModal
          order={savedModal.order}
          offlineQueued={savedModal.offlineQueued}
          onClose={() => setSavedModal(null)}
        />
      )}
    </form>
  );
};

export default NewOrderPage;
