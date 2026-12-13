import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Copy,
  Minus,
  Package,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n, type Lang } from '@/i18n';
import type { DeliverySettings, Product } from '@/types';
import { buildQuotationText, fmtBDT, getProductSizes } from '@/lib/format';
import { getMediaUrl } from '@/lib/supabase';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import { useProducts, useSettings, useSizes } from '@/hooks/useAppData';
import { useToast } from '@/hooks/useToast';

export interface QuoteSeedItem {
  name: string;
  productId?: string | null;
  short?: string;
  variant?: string;
  size?: string;
  qty: number;
  unitPrice?: number;
  subtotal: number;
  kind?: 'new' | 'return';
}

export interface QuoteToOrderPrefill {
  items: Array<{
    kind: 'new' | 'return';
    product_id: string | null;
    name: string;
    short: string;
    variant: string;
    size: string;
    qty: number;
    unit_price: number;
  }>;
  location: 'inside' | 'outside';
  deliveryCharge: number;
  isFreeDelivery: boolean;
  discount: number;
  advance: number;
  isExchange: boolean;
}

interface QuotationModalProps {
  open: boolean;
  onClose: () => void;
  items?: QuoteSeedItem[];
  location?: 'inside' | 'outside';
  deliveryConfig?: DeliverySettings;
  deliveryCharge?: number;
  isFreeDelivery?: boolean;
  discount?: number;
  advance?: number;
  isExchange?: boolean;
  enableCreateOrder?: boolean;
}

interface InternalQuoteItem {
  id: string;
  productId: string | null;
  productName: string;
  short: string;
  variant: string;
  size: string;
  displayLabel: string;
  qty: number;
  unitPrice: number;
  kind: 'new' | 'return';
}

const DEFAULT_DELIVERY: DeliverySettings = { inside: 80, outside: 120 };

function formatQuoteSize(rawSize: string): string {
  const clean = rawSize.trim();
  if (!clean) return '';
  return /^\d+(\.\d+)?$/.test(clean) ? `${clean}"` : clean;
}

function buildDisplayLabel(name: string, variant: string, size: string): string {
  const vr = variant.trim() ? ` (${variant.trim()})` : '';
  const sz = formatQuoteSize(size);
  return `${name}${vr}${sz ? ` · ${sz}` : ''}`;
}

export const QuotationModal: React.FC<QuotationModalProps> = ({
  open,
  onClose,
  items: seedItems,
  location: initialLocation = 'inside',
  deliveryConfig: propDeliveryConfig,
  deliveryCharge: initialDeliveryCharge,
  isFreeDelivery: initialFreeDelivery = false,
  discount: initialDiscount = 0,
  advance: initialAdvance = 0,
  isExchange: initialExchange = false,
  enableCreateOrder = true,
}) => {
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { data: products = [] } = useProducts();
  const { data: sizes = [] } = useSizes();
  const { data: settings } = useSettings();

  const deliveryConfig = propDeliveryConfig || settings?.delivery || DEFAULT_DELIVERY;
  const activeProducts = useMemo(() => products.filter((p) => p.active !== false), [products]);

  // Always default customer quotation message language to Bangla regardless of UI language
  const [quoteLang, setQuoteLang] = useState<Lang>('bn');
  const [productQuery, setProductQuery] = useState('');
  const [quoteItems, setQuoteItems] = useState<InternalQuoteItem[]>([]);
  const [selectedProdId, setSelectedProdId] = useState<string>('');
  const [selectedVariant, setSelectedVariant] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [isExchangeMode, setIsExchangeMode] = useState(false);
  const [itemKind, setItemKind] = useState<'new' | 'return'>('new');
  const [quoteLoc, setQuoteLoc] = useState<'inside' | 'outside'>('inside');
  const [deliveryChargeInput, setDeliveryChargeInput] = useState<number>(DEFAULT_DELIVERY.inside);
  const [isFreeDelivery, setIsFreeDelivery] = useState(false);
  const [discount, setDiscount] = useState(0);
  const [advance, setAdvance] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuoteLang('bn');
    setProductQuery('');
    setQuoteLoc(initialLocation);
    const defaultDel =
      typeof initialDeliveryCharge === 'number'
        ? Math.max(0, initialDeliveryCharge)
        : initialLocation === 'inside'
          ? deliveryConfig.inside
          : deliveryConfig.outside;
    setDeliveryChargeInput(defaultDel);
    setIsFreeDelivery(initialFreeDelivery);
    setDiscount(Math.max(0, Number(initialDiscount) || 0));
    setAdvance(Math.max(0, Number(initialAdvance) || 0));
    setIsExchangeMode(Boolean(initialExchange));
    setItemKind('new');
    setSelectedVariant('');
    setSelectedSize('');

    if (seedItems && seedItems.length > 0) {
      setQuoteItems(
        seedItems.map((it, idx) => {
          const qty = Math.max(1, Number(it.qty) || 1);
          const sub = Math.max(0, Number(it.subtotal) || 0);
          const unit = it.unitPrice ?? (qty > 0 ? Math.round(sub / qty) : sub);
          const variant = it.variant || '';
          const size = it.size || '';
          const displayLabel =
            it.productId || variant || size
              ? buildDisplayLabel(it.name, variant, size)
              : it.name;
          return {
            id: `seed-${idx}-${it.name}-${it.kind || 'new'}`,
            productId: it.productId ?? null,
            productName: it.name,
            short: it.short || '',
            variant,
            size,
            displayLabel,
            qty,
            unitPrice: unit,
            kind: it.kind || 'new',
          };
        }),
      );
    } else {
      setQuoteItems([]);
    }
  }, [
    open,
    seedItems,
    initialLocation,
    initialDeliveryCharge,
    initialFreeDelivery,
    initialDiscount,
    initialAdvance,
    initialExchange,
    deliveryConfig.inside,
    deliveryConfig.outside,
  ]);

  useEffect(() => {
    if (!selectedProdId && activeProducts.length > 0) {
      setSelectedProdId(activeProducts[0].id);
    }
  }, [activeProducts, selectedProdId]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return activeProducts;
    return activeProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.short || '').toLowerCase().includes(q) ||
        (p.variants || []).some((v) => v.toLowerCase().includes(q)),
    );
  }, [activeProducts, productQuery]);

  const selectedProduct: Product | undefined = useMemo(
    () => activeProducts.find((p) => p.id === selectedProdId) || filteredProducts[0] || activeProducts[0],
    [activeProducts, filteredProducts, selectedProdId],
  );

  const productVariants = selectedProduct?.variants || [];
  const productSizes = useMemo(
    () => getProductSizes(selectedProduct, settings, sizes),
    [selectedProduct, settings, sizes],
  );

  const addProductToQuote = (
    prod: Product,
    opts?: { variant?: string; size?: string; kind?: 'new' | 'return' },
  ) => {
    const variants = prod.variants || [];
    const vr = (opts?.variant ?? selectedVariant).trim();
    const sz = (opts?.size ?? selectedSize).trim();
    const kind: 'new' | 'return' = opts?.kind ?? (isExchangeMode ? itemKind : 'new');

    if (variants.length > 0 && !vr) {
      triggerHaptic('warning');
      showToast(
        lang === 'bn' ? 'প্রথমে একটি ভ্যারিয়েন্ট বা কালার সিলেক্ট করুন' : 'Please select a variant first',
        { variant: 'info' },
      );
      return;
    }

    triggerHaptic('light');
    const displayLabel = buildDisplayLabel(prod.name, vr, sz);
    const unitPrice = Number(prod.price) || 0;

    setQuoteItems((prev) => {
      const idx = prev.findIndex(
        (it) =>
          it.kind === kind &&
          it.productName === prod.name &&
          it.variant === vr &&
          it.size === sz,
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          id: `${prod.id}-${kind}-${vr || 'novar'}-${sz || 'any'}-${Date.now()}`,
          productId: prod.id,
          productName: prod.name,
          short: prod.short || '',
          variant: vr,
          size: sz,
          displayLabel,
          qty: 1,
          unitPrice,
          kind,
        },
      ];
    });
  };

  const updateItemQty = (id: string, delta: number) => {
    triggerHaptic('light');
    setQuoteItems((prev) =>
      prev
        .map((it) => (it.id === id ? { ...it, qty: it.qty + delta } : it))
        .filter((it) => it.qty > 0),
    );
  };

  const effectiveDeliveryCharge = isFreeDelivery ? 0 : Math.max(0, Number(deliveryChargeInput) || 0);

  const calculated = useMemo(() => {
    const sendSum = quoteItems
      .filter((i) => i.kind !== 'return')
      .reduce((s, i) => s + i.unitPrice * i.qty, 0);
    const retSum = quoteItems
      .filter((i) => i.kind === 'return')
      .reduce((s, i) => s + i.unitPrice * i.qty, 0);
    const productSub = isExchangeMode ? Math.max(0, sendSum - retSum) : sendSum;
    const grandTotal = Math.max(0, productSub + effectiveDeliveryCharge - discount);
    const effectiveAdv = Math.min(advance, grandTotal);
    const due = Math.max(0, grandTotal - effectiveAdv);
    return { sendSum, retSum, productSub, grandTotal, effectiveAdv, due };
  }, [advance, discount, effectiveDeliveryCharge, isExchangeMode, quoteItems]);

  if (!open || typeof document === 'undefined') return null;

  const text = buildQuotationText({
    items: quoteItems.map((it) => ({
      name: it.displayLabel,
      qty: it.qty,
      subtotal: it.unitPrice * it.qty,
      kind: it.kind,
    })),
    location: quoteLoc,
    deliveryConfig,
    deliveryCharge: effectiveDeliveryCharge,
    isFreeDelivery,
    discount,
    advance,
    isExchange: isExchangeMode,
    lang: quoteLang,
  });

  const handleCopy = async () => {
    if (quoteItems.length === 0) {
      showToast(lang === 'bn' ? 'প্রথমে অন্তত ১টি প্রোডাক্ট যোগ করুন' : 'Add at least 1 product first', {
        variant: 'info',
      });
      return;
    }
    const ok = await copyTextNativeOrWeb(text);
    if (ok) {
      triggerHaptic('success');
      showToast(t('copied'));
      onClose();
    }
  };

  const handleCreateOrderFromQuote = () => {
    if (quoteItems.length === 0) {
      showToast(lang === 'bn' ? 'প্রথমে অন্তত ১টি প্রোডাক্ট যোগ করুন' : 'Add at least 1 product first', {
        variant: 'info',
      });
      return;
    }
    triggerHaptic('light');
    const prefill: QuoteToOrderPrefill = {
      items: quoteItems.map((it) => ({
        kind: it.kind,
        product_id: it.productId,
        name: it.productName,
        short: it.short,
        variant: it.variant,
        size: it.size || 'Free',
        qty: it.qty,
        unit_price: it.unitPrice,
      })),
      location: quoteLoc,
      deliveryCharge: Math.max(0, Number(deliveryChargeInput) || 0),
      isFreeDelivery,
      discount: Math.max(0, Number(discount) || 0),
      advance: Math.max(0, Number(advance) || 0),
      isExchange: isExchangeMode,
    };
    onClose();
    navigate('/new', { state: { quotePrefill: prefill } });
  };

  const handleReset = () => {
    triggerHaptic('light');
    setQuoteItems([]);
    setSelectedVariant('');
    setSelectedSize('');
    setIsExchangeMode(false);
    setItemKind('new');
    setQuoteLoc('inside');
    setDeliveryChargeInput(deliveryConfig.inside);
    setIsFreeDelivery(false);
    setDiscount(0);
    setAdvance(0);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg glass-modal rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 pb-[max(20px,env(safe-area-inset-bottom))] max-h-[92vh] overflow-y-auto space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto sm:hidden" />

        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-[var(--text)]">{t('quick_quote')}</h3>
            <p className="text-[11px] text-[var(--text-soft)] truncate">
              {lang === 'bn'
                ? 'দাম হিসাব, কাস্টমার কোটেশন ও সরাসরি অর্ডার'
                : 'Price calculator, Bangla quote & direct order'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setIsExchangeMode((v) => !v);
                setItemKind('new');
              }}
              className={`h-8 px-2.5 rounded-full border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer tactile transition-colors ${
                isExchangeMode
                  ? 'bg-indigo-500/15 border-indigo-500/45 text-indigo-700 dark:text-indigo-300'
                  : 'glass-sub border-[var(--border-subtle)] text-[var(--text-soft)] hover:text-[var(--text)]'
              }`}
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>{lang === 'bn' ? 'এক্সচেঞ্জ' : 'Exchange'}</span>
            </button>
            {quoteItems.length > 0 && (
              <button
                type="button"
                onClick={handleReset}
                title={lang === 'bn' ? 'রিসেট' : 'Reset'}
                aria-label={lang === 'bn' ? 'রিসেট' : 'Reset'}
                className="w-8 h-8 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer tactile"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('close')}
              className="w-8 h-8 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer tactile"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Product Search & Selector */}
        {activeProducts.length > 0 && (
          <div className="space-y-2">
            {activeProducts.length > 4 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder={lang === 'bn' ? 'প্রোডাক্ট খুঁজুন...' : 'Search product...'}
                  className="w-full h-8 pl-8 pr-7 rounded-xl glass-input text-xs text-[var(--text)]"
                />
                {productQuery && (
                  <button
                    type="button"
                    onClick={() => setProductQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-soft)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {filteredProducts.map((p) => {
                const isSel = selectedProduct?.id === p.id;
                const imgUrl = p.image_path ? getMediaUrl(p.image_path) : '';
                const hasVariants = (p.variants || []).length > 0;
                const pSizes = getProductSizes(p, settings, sizes);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedProdId(p.id);
                      setSelectedVariant('');
                      setSelectedSize('');
                      if (!hasVariants && pSizes.length === 0) {
                        addProductToQuote(p, { variant: '', size: '' });
                      } else {
                        triggerHaptic('light');
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-2xl border text-left shrink-0 cursor-pointer tactile transition-colors flex items-center gap-2 ${
                      isSel
                        ? 'bg-[var(--primary)]/14 border-[var(--primary)]/50 text-[var(--primary)]'
                        : 'glass-sub border-[var(--border-subtle)] text-[var(--text)]'
                    }`}
                  >
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={p.name}
                        className="w-7 h-7 rounded-lg object-cover shrink-0 border border-white/30"
                      />
                    ) : (
                      <span className="w-7 h-7 rounded-lg bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                        <Package className="w-3.5 h-3.5" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold whitespace-nowrap">{p.name}</div>
                      <div className="text-[10px] font-extrabold tabular-nums text-[var(--primary)]">
                        {fmtBDT(p.price)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedProduct && (
              <div className="p-2.5 rounded-2xl glass-sub space-y-2">
                {isExchangeMode && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setItemKind('new');
                      }}
                      className={`h-7 rounded-xl text-[11px] font-bold cursor-pointer tactile ${
                        itemKind === 'new'
                          ? 'bg-[var(--primary)] text-white'
                          : 'glass-card text-[var(--text-soft)]'
                      }`}
                    >
                      {lang === 'bn' ? 'নতুন পণ্য (পাঠাবো)' : 'New Item (Send)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setItemKind('return');
                      }}
                      className={`h-7 rounded-xl text-[11px] font-bold cursor-pointer tactile ${
                        itemKind === 'return'
                          ? 'bg-amber-600 text-white'
                          : 'glass-card text-[var(--text-soft)]'
                      }`}
                    >
                      {lang === 'bn' ? 'ফেরত পণ্য (আসবে)' : 'Returned Item'}
                    </button>
                  </div>
                )}

                {productVariants.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <span className="text-[10.5px] font-bold text-[var(--text-soft)] shrink-0">
                      {lang === 'bn' ? 'কালার/ভ্যারিয়েন্ট:' : 'Variant:'}
                    </span>
                    {productVariants.map((vr) => (
                      <button
                        key={vr}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setSelectedVariant(vr);
                        }}
                        className={`h-7 px-2.5 rounded-full border text-[11px] font-bold shrink-0 cursor-pointer tactile ${
                          selectedVariant === vr
                            ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                            : 'glass-card text-[var(--text)] border-[var(--border-subtle)]'
                        }`}
                      >
                        {vr}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  {productSizes.length > 0 ? (
                    <div className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      <span className="text-[10.5px] font-bold text-[var(--text-soft)] shrink-0">
                        {t('size')}:
                      </span>
                      {productSizes.map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => {
                            setSelectedSize(sz);
                            addProductToQuote(selectedProduct, {
                              variant: selectedVariant,
                              size: sz,
                            });
                          }}
                          className={`h-7 px-2.5 rounded-full border text-[11px] font-bold tabular-nums shrink-0 cursor-pointer tactile ${
                            selectedSize === sz
                              ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                              : 'glass-card text-[var(--text)] border-[var(--border-subtle)]'
                          }`}
                        >
                          + {formatQuoteSize(sz)}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] font-semibold text-[var(--text-soft)] truncate">
                      {selectedProduct.name} · {fmtBDT(selectedProduct.price)}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => addProductToQuote(selectedProduct)}
                    className="h-7 px-2.5 rounded-xl bg-[var(--primary)] text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer tactile shadow-xs"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'যোগ' : 'Add'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Selected Quote Items */}
        {quoteItems.length > 0 && (
          <div className="space-y-1.5">
            {quoteItems.map((it) => (
              <div
                key={it.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl glass-sub"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[var(--text)] truncate">
                    {it.displayLabel}
                    {it.kind === 'return' && (
                      <span className="ml-1.5 text-amber-600 dark:text-amber-400">
                        [{lang === 'bn' ? 'ফেরত' : 'Return'}]
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-soft)] tabular-nums">
                    {fmtBDT(it.unitPrice)} × {it.qty} ={' '}
                    <strong className="text-[var(--primary)]">
                      {fmtBDT(it.unitPrice * it.qty)}
                    </strong>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateItemQty(it.id, -1)}
                    aria-label="Decrease quantity"
                    className="w-7 h-7 rounded-xl glass-card flex items-center justify-center cursor-pointer tactile"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="w-5 text-center text-xs font-bold tabular-nums">{it.qty}</span>
                  <button
                    type="button"
                    onClick={() => updateItemQty(it.id, 1)}
                    aria-label="Increase quantity"
                    className="w-7 h-7 rounded-xl glass-card flex items-center justify-center cursor-pointer tactile"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateItemQty(it.id, -it.qty)}
                    aria-label="Remove item"
                    className="w-7 h-7 rounded-xl bg-red-500/12 text-[var(--danger)] flex items-center justify-center cursor-pointer tactile ml-0.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Zone, Delivery Charge, Free Delivery, Discount & Advance Controls */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setQuoteLoc('inside');
                setDeliveryChargeInput(deliveryConfig.inside);
              }}
              className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 cursor-pointer tactile ${
                quoteLoc === 'inside'
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                  : 'glass-sub text-[var(--text)] border-[var(--border-subtle)]'
              }`}
            >
              {quoteLoc === 'inside' && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
              <span>
                {t('inside_short')} ({fmtBDT(deliveryConfig.inside)})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setQuoteLoc('outside');
                setDeliveryChargeInput(deliveryConfig.outside);
              }}
              className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 cursor-pointer tactile ${
                quoteLoc === 'outside'
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                  : 'glass-sub text-[var(--text)] border-[var(--border-subtle)]'
              }`}
            >
              {quoteLoc === 'outside' && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
              <span>
                {t('outside_short')} ({fmtBDT(deliveryConfig.outside)})
              </span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label
              className={`h-9 px-2.5 rounded-xl border flex items-center gap-1.5 cursor-pointer select-none ${
                isFreeDelivery
                  ? 'bg-emerald-500/14 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'glass-sub border-[var(--border-subtle)] text-[var(--text)]'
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
              <span className="text-[11px] font-bold truncate">{t('free_delivery')}</span>
            </label>

            <div className="h-9 px-2.5 rounded-xl glass-input flex items-center gap-1">
              <span className="text-[10.5px] font-bold text-[var(--text-soft)] shrink-0">
                {lang === 'bn' ? 'ডেলিভারি' : 'Del'}
              </span>
              <input
                type="number"
                min={0}
                disabled={isFreeDelivery}
                inputMode="numeric"
                value={isFreeDelivery ? 0 : deliveryChargeInput || ''}
                placeholder="0"
                onChange={(e) => setDeliveryChargeInput(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-w-0 bg-transparent text-right text-xs font-extrabold tabular-nums text-[var(--text)] focus:outline-none disabled:opacity-50"
              />
            </div>

            <div className="h-9 px-2.5 rounded-xl glass-input flex items-center gap-1">
              <span className="text-[10.5px] font-bold text-[var(--text-soft)] shrink-0">
                {lang === 'bn' ? 'ডিসকাউন্ট' : 'Discount'}
              </span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={discount || ''}
                placeholder="0"
                onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-w-0 bg-transparent text-right text-xs font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
              />
            </div>

            <div className="h-9 px-2.5 rounded-xl glass-input flex items-center gap-1">
              <span className="text-[10.5px] font-bold text-[var(--text-soft)] shrink-0">
                {lang === 'bn' ? 'অগ্রিম' : 'Advance'}
              </span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={advance || ''}
                placeholder="0"
                onChange={(e) => setAdvance(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-w-0 bg-transparent text-right text-xs font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Clean Cost Breakdown Grid */}
        {quoteItems.length > 0 && (
          <div className="rounded-2xl glass-sub px-3 py-2.5 space-y-1 text-xs tabular-nums">
            {isExchangeMode ? (
              <>
                <div className="flex justify-between text-[var(--text-soft)]">
                  <span>{lang === 'bn' ? 'নতুন পণ্যের মূল্য' : 'New Items'}</span>
                  <span className="font-bold text-[var(--text)]">{fmtBDT(calculated.sendSum)}</span>
                </div>
                <div className="flex justify-between text-amber-700 dark:text-amber-400">
                  <span>{lang === 'bn' ? 'ফেরত পণ্যের মূল্য' : 'Returned Items'}</span>
                  <span className="font-bold">− {fmtBDT(calculated.retSum)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-[var(--text-soft)]">
                <span>{t('product_total')}</span>
                <span className="font-bold text-[var(--text)]">{fmtBDT(calculated.productSub)}</span>
              </div>
            )}
            <div className="flex justify-between text-[var(--text-soft)]">
              <span>{t('delivery_charge')}</span>
              <span className="font-bold text-[var(--text)]">
                {isFreeDelivery ? t('free_delivery') : fmtBDT(effectiveDeliveryCharge)}
              </span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>{t('discount')}</span>
                <span className="font-bold">− {fmtBDT(discount)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 border-t border-dashed border-[var(--border-strong)] text-sm font-extrabold text-[var(--primary)]">
              <span>{t('grand_total')}</span>
              <span>{fmtBDT(calculated.grandTotal)}</span>
            </div>
            {calculated.effectiveAdv > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-bold">
                <span>{t('advance_payment')}</span>
                <span>{fmtBDT(calculated.effectiveAdv)}</span>
              </div>
            )}
            <div className="flex justify-between text-amber-600 dark:text-amber-400 font-bold">
              <span>
                {t('due_amount')}
                {calculated.effectiveAdv === 0 ? ' (COD)' : ''}
              </span>
              <span>{fmtBDT(calculated.due)}</span>
            </div>
          </div>
        )}

        {/* Language Selector (Bangla Default) */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-[var(--text-soft)]">
            {lang === 'bn' ? 'কোটেশন ভাষা' : 'Message Language'}
          </span>
          <div className="flex gap-1 p-1 glass-sub rounded-full">
            <button
              type="button"
              onClick={() => setQuoteLang('bn')}
              className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer tactile ${
                quoteLang === 'bn' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-soft)]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setQuoteLang('en')}
              className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer tactile ${
                quoteLang === 'en' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-soft)]'
              }`}
            >
              English
            </button>
          </div>
        </div>

        {/* Quotation Message Preview */}
        <pre className="glass-sub rounded-2xl p-3.5 text-[13px] leading-relaxed whitespace-pre-wrap font-sans max-h-[24vh] overflow-y-auto text-[var(--text)] select-all">
          {text}
        </pre>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 py-3 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-md"
          >
            <Copy className="w-4 h-4 shrink-0" />
            <span className="truncate">{quoteLang === 'bn' ? 'বাংলা কোটেশন কপি' : t('copy')}</span>
          </button>
          {enableCreateOrder && (
            <button
              type="button"
              onClick={handleCreateOrderFromQuote}
              className="flex-1 py-3 rounded-2xl glass-sub border border-[var(--primary)]/35 text-[var(--primary)] font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer tactile"
            >
              <span className="truncate">
                {lang === 'bn' ? 'অর্ডার তৈরি করুন' : 'Create Order'}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
