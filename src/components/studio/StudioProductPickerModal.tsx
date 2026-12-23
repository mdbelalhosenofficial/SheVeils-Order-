import React, { useMemo, useState } from 'react';
import { Check, ImagePlus, LayoutTemplate, Search, ShoppingBag, Tag, X } from 'lucide-react';
import type { Lang } from '@/i18n';
import type { Product } from '@/types';
import { getMediaUrl } from '@/lib/supabase';
import { DEFAULT_PRODUCT_CATALOG } from '@/data/defaultCatalogTable';

export interface StudioProductSelection {
  name: string;
  price: string;
  imageUrl?: string;
  sizes?: string;
  variants?: string[];
  details?: string;
  mode: 'card' | 'photo-only' | 'price-only';
}

interface StudioProductPickerModalProps {
  open: boolean;
  lang: Lang;
  products: Product[];
  productSizesMap?: Record<string, string[]>;
  onClose: () => void;
  onSelect: (item: StudioProductSelection) => void;
}

const CATALOG_IMAGE_BY_NAME: Array<{ match: RegExp; img: string; fabric: string; features: string; sizes: string }> = [
  { match: /pendant/i, img: '/assets/catalog/sv-niq-02.webp', fabric: 'Original BMW Fabric (Saudi Imported)', features: 'Elegant Pendant · Two-Part', sizes: '5, 6, 7, 8, 10, 12' },
  { match: /bead/i, img: '/assets/catalog/sv-niq-03.webp', fabric: 'Original Saudi BMW Fabric', features: 'Black Beads Lace · Lightweight', sizes: '5, 6, 7, 8' },
  { match: /niqab/i, img: '/assets/catalog/sv-niq-01.webp', fabric: 'Original BMW Fabric (Saudi Imported)', features: 'Breathable · Two-Part · Premium Finish', sizes: '5, 6, 7, 8, 10, 12' },
  { match: /hijab|cherry/i, img: '/assets/catalog/sv-hij-01.webp', fabric: 'Dubai Cherry Fabric', features: 'Soft & Comfortable · Graceful Drape', sizes: '80 × 30 in' },
  { match: /abaya|gulnaar/i, img: '/assets/catalog/sv-aba-01.webp', fabric: 'Premium Dubai Cherry Fabric', features: 'Floral & Sequence Embroidery', sizes: '50, 52, 54, 56' },
];

function resolveFallbackCatalogMeta(name: string) {
  return CATALOG_IMAGE_BY_NAME.find((entry) => entry.match.test(name));
}

export const StudioProductPickerModal: React.FC<StudioProductPickerModalProps> = ({
  open,
  lang,
  products,
  productSizesMap = {},
  onClose,
  onSelect,
}) => {
  const [query, setQuery] = useState('');
  const [insertMode, setInsertMode] = useState<'card' | 'photo-only' | 'price-only'>('card');

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{
      id: string;
      name: string;
      short?: string;
      price: string;
      imageUrl?: string;
      sizes?: string;
      variants?: string[];
      details?: string;
      source: 'db' | 'template';
    }> = [];

    for (const p of products) {
      if (!p.active) continue;
      const meta = resolveFallbackCatalogMeta(p.name);
      const customSizes = productSizesMap[p.id] || p.sizes || [];
      const sizesText = customSizes.length > 0 ? customSizes.join(', ') : meta?.sizes || '';
      const imgUrl = p.image_path ? getMediaUrl(p.image_path) : meta?.img;
      list.push({
        id: p.id,
        name: p.name,
        short: p.short,
        price: String(p.price ?? 0),
        imageUrl: imgUrl || undefined,
        sizes: sizesText || undefined,
        variants: p.variants || [],
        details: meta ? `${meta.fabric} · ${meta.features}` : undefined,
        source: 'db',
      });
    }

    // Add starter catalog items only if not already present by name in live products
    const existingNames = new Set(list.map((i) => i.name.toLowerCase()));
    for (const cat of DEFAULT_PRODUCT_CATALOG) {
      if (existingNames.has(cat.name.toLowerCase())) continue;
      list.push({
        id: cat.id,
        name: cat.name,
        short: cat.sku,
        price: cat.price,
        imageUrl: cat.image_path || undefined,
        sizes: cat.sizes,
        variants: cat.variants,
        details: `${cat.fabric} · ${cat.features}`,
        source: 'template',
      });
    }

    if (!q) return list;
    return list.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        (it.short || '').toLowerCase().includes(q) ||
        (it.variants || []).join(' ').toLowerCase().includes(q),
    );
  }, [productSizesMap, products, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[86dvh] bg-[var(--st-surface)] border border-[var(--st-border-strong)] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--st-border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShoppingBag className="w-4 h-4 text-[#2D70E8] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[var(--st-text)] truncate">
                {lang === 'bn' ? 'প্রোডাক্ট ও ক্যাটালগ টেমপ্লেট' : 'Products & Catalog Templates'}
              </h3>
              <p className="text-[10.5px] text-[var(--st-text-muted)] truncate">
                {lang === 'bn'
                  ? 'প্রোডাক্ট ম্যানেজমেন্ট থেকে সরাসরি আপডেট করা তালিকা'
                  : 'Always synced with Product Management'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            className="w-8 h-8 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-muted)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search + Insert Mode */}
        <div className="px-4 py-2.5 border-b border-[var(--st-border)] space-y-2 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--st-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={lang === 'bn' ? 'প্রোডাক্ট খুঁজুন...' : 'Search products...'}
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-xs text-[var(--st-text)] placeholder:text-[var(--st-text-muted)] focus:outline-none focus:border-[#2D70E8]"
            />
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            {(
              [
                { id: 'card', bn: 'রেডি কার্ড', en: 'Full Card', Icon: LayoutTemplate },
                { id: 'photo-only', bn: 'শুধু ছবি', en: 'Photo Only', Icon: ImagePlus },
                { id: 'price-only', bn: 'শুধু প্রাইস ট্যাগ', en: 'Price Tag', Icon: Tag },
              ] as const
            ).map(({ id, bn, en, Icon }) => {
              const active = insertMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setInsertMode(id)}
                  className={`h-8 px-2 rounded-lg border font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#2D70E8] border-[#2D70E8] text-white'
                      : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:text-[var(--st-text)]'
                  }`}
                >
                  {active ? <Check className="w-3 h-3 shrink-0" /> : <Icon className="w-3 h-3 shrink-0" />}
                  <span className="truncate">{lang === 'bn' ? bn : en}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {items.length === 0 ? (
            <div className="col-span-full py-12 text-center text-xs text-[var(--st-text-muted)]">
              {lang === 'bn' ? 'কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No products found'}
            </div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelect({
                    name: item.name,
                    price: item.price,
                    imageUrl: item.imageUrl,
                    sizes: item.sizes,
                    variants: item.variants,
                    details: item.details,
                    mode: insertMode,
                  });
                  onClose();
                }}
                className="group rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] hover:border-[#2D70E8] overflow-hidden text-left flex flex-col cursor-pointer transition-colors"
              >
                <div className="h-28 bg-white flex items-center justify-center overflow-hidden p-2 relative">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="max-h-full max-w-full object-contain transition-transform duration-150 group-hover:scale-105"
                      loading="lazy"
                    />
                  ) : (
                    <ShoppingBag className="w-8 h-8 text-neutral-300" />
                  )}
                  <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#114A31] text-white text-[10px] font-bold tabular-nums">
                    ৳{item.price}
                  </span>
                </div>
                <div className="p-2.5 space-y-0.5 border-t border-[var(--st-border)]">
                  <div className="text-[11.5px] font-semibold text-[var(--st-text)] line-clamp-1">
                    {item.name}
                  </div>
                  <div className="text-[10px] text-[var(--st-text-muted)] truncate">
                    {item.sizes
                      ? `${lang === 'bn' ? 'সাইজ' : 'Sizes'}: ${item.sizes}`
                      : item.short || (item.source === 'db' ? (lang === 'bn' ? 'প্রোডাক্ট' : 'Live') : (lang === 'bn' ? 'টেমপ্লেট' : 'Template'))}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default StudioProductPickerModal;
