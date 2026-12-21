import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  TableProperties,
  Trash2,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import {
  isNetworkError,
  refreshPendingQueueStats,
  useProducts,
  useSettings,
} from '@/hooks/useAppData';
import { writeLocalJson } from '@/lib/localCache';
import { enqueuePendingAppAction } from '@/lib/offlineQueue';
import { getMediaUrl, supabase } from '@/lib/supabase';
import { uploadProductThumbnail } from '@/lib/image';
import { copyTextNativeOrWeb, saveOrShareDataUrl } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import {
  DEFAULT_PRODUCT_CATALOG,
  formatAllCatalogForCopy,
  formatCatalogRowForCopy,
} from '@/data/defaultCatalogTable';
import type { AppSettings, Product, ProductCatalogSpec } from '@/types';

const LOCAL_CATALOG_KEY = 'sheveils_catalog_table_v1';
const ATTACHED_CATALOG_IMAGE = '/assets/aistudio/SheVeils-All-Products-Catalog__1__10b7e6e2.png';

function readLocalCatalogFallback(): ProductCatalogSpec[] | null {
  try {
    const raw = localStorage.getItem(LOCAL_CATALOG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as ProductCatalogSpec[]) : null;
  } catch {
    return null;
  }
}

function writeLocalCatalogFallback(rows: ProductCatalogSpec[]): void {
  try {
    localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(rows));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeMatchKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ').trim();
}

function autoSku(row: ProductCatalogSpec, index: number): string {
  if (row.sku && row.sku.trim()) return row.sku.trim().toUpperCase();
  const n = row.name.toLowerCase();
  if (n.includes('niqab')) return `SV-NIQ-${String(index + 1).padStart(2, '0')}`;
  if (n.includes('hijab')) return `SV-HIJ-${String(index + 1).padStart(2, '0')}`;
  if (n.includes('abaya')) return `SV-ABA-${String(index + 1).padStart(2, '0')}`;
  return `SV-PRD-${String(index + 1).padStart(2, '0')}`;
}

export const ProductCatalogTable: React.FC = () => {
  const { lang, t } = useI18n();
  const { isOwner } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { data: settings } = useSettings();
  const { data: products = [] } = useProducts();

  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingRow, setEditingRow] = useState<ProductCatalogSpec | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const catalogSheetRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Modal form state
  const [formSku, setFormSku] = useState('');
  const [formName, setFormName] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formSizes, setFormSizes] = useState('');
  const [formColors, setFormColors] = useState('');
  const [formFabric, setFormFabric] = useState('');
  const [formFeatures, setFormFeatures] = useState('');

  // Merge catalog editorial specs with live public.products as single source of truth
  const baseRows: ProductCatalogSpec[] = useMemo(() => {
    const fromSettings = settings?.company?.product_catalog;
    if (Array.isArray(fromSettings) && fromSettings.length > 0) {
      return fromSettings;
    }
    return readLocalCatalogFallback() || DEFAULT_PRODUCT_CATALOG;
  }, [settings?.company?.product_catalog]);

  const rows: Array<ProductCatalogSpec & { resolvedImage?: string; linkedProduct?: Product; displaySku: string }> =
    useMemo(() => {
      const productById = new Map(products.map((p) => [p.id, p]));
      const productByName = new Map(
        products.map((p) => [normalizeMatchKey(p.name), p]),
      );

      const usedProductIds = new Set<string>();
      const merged = baseRows.map((row, idx) => {
        const linked =
          (row.product_id && productById.get(row.product_id)) ||
          productByName.get(normalizeMatchKey(row.name));
        if (linked) usedProductIds.add(linked.id);
        const liveImage = getMediaUrl(row.image_path || linked?.image_path || undefined);
        return {
          ...row,
          product_id: row.product_id || linked?.id || null,
          price: linked && !row.price ? String(linked.price) : row.price,
          resolvedImage: liveImage || undefined,
          linkedProduct: linked,
          displaySku: autoSku(row, idx),
        };
      });

      // Automatically surface active public.products not yet represented in editorial catalog
      const activeExtras = products.filter(
        (p) => p.active !== false && !usedProductIds.has(p.id),
      );
      for (const p of activeExtras) {
        merged.push({
          id: `prod-${p.id}`,
          product_id: p.id,
          sku: p.short ? `SV-${p.short.toUpperCase().slice(0, 8)}` : undefined,
          name: p.name,
          price: String(p.price || 0),
          sizes: (p.sizes || []).join(', ') || 'Free',
          colors: (p.variants || []).join(', ') || '-',
          fabric: '-',
          features: '-',
          image_path: p.image_path || null,
          resolvedImage: getMediaUrl(p.image_path || undefined) || undefined,
          linkedProduct: p,
          displaySku: p.short ? `SV-${p.short.toUpperCase().slice(0, 8)}` : `SV-${merged.length + 1}`,
        });
      }

      return merged;
    }, [baseRows, products]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.displaySku, r.name, r.price, r.sizes, r.colors, r.fabric, r.features]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [rows, search]);

  const persistCatalog = async (nextRows: ProductCatalogSpec[], toastMsg: string) => {
    if (!isOwner) return;
    setSaving(true);
    const curSettings: AppSettings = qc.getQueryData<AppSettings>(['settings']) ||
      settings || {
        id: 1,
        company: { name: 'SheVeils', address: '', phone: '' },
        delivery: { inside: 80, outside: 120 },
        team_sales_visible: false,
      };

    const nextCompany = {
      ...(curSettings.company || { name: 'SheVeils', address: '', phone: '' }),
      product_catalog: nextRows,
    };
    const nextSettings: AppSettings = { ...curSettings, company: nextCompany };
    const patch = { company: nextCompany };

    qc.setQueryData<AppSettings>(['settings'], nextSettings);
    writeLocalJson('settings', nextSettings);
    writeLocalCatalogFallback(nextRows);
    triggerHaptic('success');
    showToast(toastMsg);

    const queueOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'update_settings',
        patch,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine) {
      await queueOffline();
      setSaving(false);
      return;
    }

    try {
      const { error } = await supabase.from('settings').update(patch).eq('id', 1);
      if (error) {
        if (isNetworkError(error)) await queueOffline();
        else throw error;
      } else {
        await qc.invalidateQueries({ queryKey: ['settings'] });
      }
    } catch (err) {
      if (isNetworkError(err)) await queueOffline();
      else showToast((err as Error).message, { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleUploadCardPhoto = async (
    row: ProductCatalogSpec & { linkedProduct?: Product },
    file: File,
  ) => {
    if (!isOwner || !file) return;
    setUploadingId(row.id);
    try {
      const targetId = row.linkedProduct?.id || row.id;
      const uploadedPath = await uploadProductThumbnail(targetId, file);

      if (row.linkedProduct) {
        await supabase
          .from('products')
          .update({ image_path: uploadedPath })
          .eq('id', row.linkedProduct.id);
        await qc.invalidateQueries({ queryKey: ['products'] });
      }

      const exists = baseRows.some((r) => r.id === row.id);
      const nextRows: ProductCatalogSpec[] = exists
        ? baseRows.map((r) => (r.id === row.id ? { ...r, image_path: uploadedPath } : r))
        : [
            ...baseRows,
            {
              id: row.id,
              product_id: row.product_id || null,
              sku: row.sku,
              name: row.name,
              price: row.price,
              sizes: row.sizes,
              colors: row.colors,
              fabric: row.fabric,
              features: row.features,
              image_path: uploadedPath,
            },
          ];

      await persistCatalog(
        nextRows,
        lang === 'bn' ? 'প্রোডাক্ট ছবি আপডেট হয়েছে' : 'Product photo updated',
      );
    } catch (err) {
      showToast((err as Error)?.message || 'Upload failed', { variant: 'error' });
    } finally {
      setUploadingId(null);
    }
  };

  const captureElementPng = async (
    el: HTMLElement | null,
    fileName: string,
    preferShare: boolean,
    key: string,
  ) => {
    if (!el) return;
    setDownloadingId(key);
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(el, {
        scale: 2.5,
        backgroundColor: '#FAF8F4',
        useCORS: true,
        logging: false,
      });
      const dataUrl = canvas.toDataURL('image/png');
      const result = await saveOrShareDataUrl({
        dataUrl,
        fileName,
        mimeType: 'image/png',
        shareTitle: fileName.replace(/\.png$/i, ''),
        preferShare,
      });
      triggerHaptic('success');
      showToast(
        result === 'shared'
          ? lang === 'bn'
            ? 'ক্যাটালগ ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Catalog image ready to share'
          : lang === 'bn'
            ? 'ক্যাটালগ ছবি ডাউনলোড হয়েছে'
            : 'Catalog image downloaded',
      );
    } catch (err) {
      showToast((err as Error)?.message || 'Export failed', { variant: 'error' });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadOriginalCatalog = async () => {
    setDownloadingId('original');
    try {
      const resp = await fetch(ATTACHED_CATALOG_IMAGE);
      const blob = await resp.blob();
      const reader = new FileReader();
      reader.onloadend = async () => {
        const dataUrl = String(reader.result || '');
        if (!dataUrl) return;
        await saveOrShareDataUrl({
          dataUrl,
          fileName: 'SheVeils-All-Products-Catalog.png',
          mimeType: 'image/png',
          shareTitle: 'SheVeils All Products Catalog',
          preferShare: false,
        });
        showToast(lang === 'bn' ? 'মূল ক্যাটালগ ছবি ডাউনলোড হয়েছে' : 'Original catalog downloaded');
      };
      reader.readAsDataURL(blob);
    } catch {
      showToast(lang === 'bn' ? 'ছবি ডাউনলোড করা যায়নি' : 'Failed to download', { variant: 'error' });
    } finally {
      setDownloadingId(null);
    }
  };

  const openCreateModal = () => {
    setIsCreating(true);
    setEditingRow({
      id: `cat-${Date.now()}`,
      name: '',
      price: '',
      sizes: '',
      colors: '',
      fabric: '',
      features: '',
    });
    setFormSku('');
    setFormName('');
    setFormPrice('');
    setFormSizes('');
    setFormColors('');
    setFormFabric('');
    setFormFeatures('');
  };

  const openEditModal = (row: ProductCatalogSpec) => {
    setIsCreating(false);
    setEditingRow(row);
    setFormSku(row.sku || '');
    setFormName(row.name);
    setFormPrice(row.price);
    setFormSizes(row.sizes);
    setFormColors(row.colors);
    setFormFabric(row.fabric);
    setFormFeatures(row.features);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow || !formName.trim() || saving) return;

    const updated: ProductCatalogSpec = {
      id: editingRow.id,
      product_id: editingRow.product_id || null,
      sku: formSku.trim() || undefined,
      name: formName.trim(),
      price: formPrice.trim() || '০',
      sizes: formSizes.trim() || '-',
      colors: formColors.trim() || '-',
      fabric: formFabric.trim() || '-',
      features: formFeatures.trim() || '-',
      image_path: editingRow.image_path || null,
    };

    const exists = baseRows.some((r) => r.id === updated.id);
    const nextRows =
      isCreating || !exists
        ? [...baseRows, updated]
        : baseRows.map((r) => (r.id === updated.id ? updated : r));

    // Also sync numeric price back to linked public.products row when present
    if (updated.product_id) {
      const enPrice = Number(
        updated.price
          .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
          .replace(/[^\d.]/g, ''),
      );
      if (enPrice > 0) {
        void supabase
          .from('products')
          .update({ name: updated.name, price: enPrice })
          .eq('id', updated.product_id)
          .then(() => qc.invalidateQueries({ queryKey: ['products'] }));
      }
    }

    setEditingRow(null);
    await persistCatalog(
      nextRows,
      isCreating
        ? lang === 'bn'
          ? 'প্রোডাক্ট ক্যাটালগে যোগ হয়েছে'
          : 'Product added to catalog'
        : lang === 'bn'
          ? 'প্রোডাক্ট তথ্য আপডেট হয়েছে'
          : 'Product updated',
    );
  };

  const handleDeleteRow = async (id: string) => {
    setConfirmDeleteId(null);
    const nextRows = baseRows.filter((r) => r.id !== id);
    await persistCatalog(
      nextRows,
      lang === 'bn' ? 'মুছে ফেলা হয়েছে' : 'Row removed',
    );
  };

  const handleResetDefault = async () => {
    await persistCatalog(
      DEFAULT_PRODUCT_CATALOG,
      lang === 'bn' ? 'ডিফল্ট তালিকা রিসেট হয়েছে' : 'Reset to default catalog',
    );
  };

  const handleCopyRow = async (row: ProductCatalogSpec) => {
    const ok = await copyTextNativeOrWeb(formatCatalogRowForCopy(row, lang));
    if (ok) {
      triggerHaptic('light');
      setCopiedId(row.id);
      showToast(t('copied'));
      setTimeout(() => setCopiedId((cur) => (cur === row.id ? null : cur)), 1400);
    }
  };

  const handleCopyAll = async () => {
    const target = filteredRows.length > 0 ? filteredRows : rows;
    const ok = await copyTextNativeOrWeb(formatAllCatalogForCopy(target, lang));
    if (ok) {
      triggerHaptic('light');
      showToast(
        lang === 'bn' ? 'সব প্রোডাক্টের বিবরণ কপি হয়েছে' : 'All product specs copied',
      );
    }
  };

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="glass-panel rounded-2xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider">
              {lang === 'bn' ? 'প্রোডাক্ট ক্যাটালগ ও বিবরণী' : 'Product Catalog'}
            </h2>
            <p className="text-[11px] text-[var(--text-soft)]">
              {lang === 'bn'
                ? `${rows.length}টি প্রোডাক্ট · ছবি ডাউনলোড বা ১-ট্যাপ কপি করে কাস্টমারকে দিন`
                : `${rows.length} products · Download image cards or 1-tap copy`}
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[var(--surface-2)] p-0.5 border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'কার্ড' : 'Cards'}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              <TableProperties className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'টেবিল' : 'Table'}</span>
            </button>
          </div>
        </div>

        {/* Action Buttons Row */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {viewMode === 'cards' && (
            <>
              <button
                type="button"
                disabled={downloadingId !== null || filteredRows.length === 0}
                onClick={() =>
                  void captureElementPng(
                    catalogSheetRef.current,
                    'SheVeils-All-Products-Catalog.png',
                    false,
                    'all-sheet',
                  )
                }
                className="h-8 px-3 rounded-xl bg-[#1F5E43] hover:bg-[#174833] text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {downloadingId === 'all-sheet' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{lang === 'bn' ? 'পুরো ক্যাটালগ ছবি' : 'Full Catalog PNG'}</span>
              </button>

              <button
                type="button"
                disabled={downloadingId !== null}
                onClick={() => void handleDownloadOriginalCatalog()}
                className="h-8 px-2.5 rounded-xl glass-sub text-[var(--text)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-[#1F5E43]" />
                <span>{lang === 'bn' ? 'মূল ছবি' : 'Original'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleCopyAll}
            className="h-8 px-2.5 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'সব টেক্সট কপি' : 'Copy All'}</span>
          </button>

          {isOwner && (
            <>
              <button
                type="button"
                onClick={openCreateModal}
                className="h-8 px-2.5 rounded-xl bg-[var(--primary)] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'নতুন' : 'Add'}</span>
              </button>
              <button
                type="button"
                onClick={handleResetDefault}
                disabled={saving}
                title={lang === 'bn' ? 'ডিফল্ট তালিকা ফিরিয়ে আনুন' : 'Reset to default'}
                className="h-8 w-8 rounded-xl glass-sub text-[var(--text-soft)] hover:text-[var(--text)] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              lang === 'bn'
                ? 'কোড, প্রোডাক্ট, সাইজ বা ফেব্রিক খুঁজুন...'
                : 'Search SKU, product, size, fabric...'
            }
            className="w-full pl-9 pr-8 py-2 rounded-xl glass-input text-xs text-[var(--text)]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label={t('close')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-soft)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Mode 1: Cream & Emerald Editorial Visual Product Catalog (Matches uploaded SheVeils catalog!) */}
      {viewMode === 'cards' ? (
        <div
          ref={catalogSheetRef}
          className="rounded-2xl border border-[#E7E1D6] bg-[#FAF8F4] p-4 sm:p-6 space-y-5 text-[#1F1F1B]"
        >
          {/* Editorial Brand Header */}
          <div className="text-center space-y-1 pt-1">
            <h3 className="text-3xl sm:text-4xl font-serif font-semibold tracking-tight text-[#141412]">
              {settings?.company?.name || 'SheVeils'}
            </h3>
            <p className="text-[10.5px] font-semibold tracking-[0.22em] text-[#7A7469] uppercase">
              OUR COLLECTION · MODEST FASHION
            </p>
          </div>

          {filteredRows.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#7A7469]">
              {lang === 'bn' ? 'কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No matching products'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredRows.map((row) => {
                const isCopied = copiedId === row.id;
                const isUploading = uploadingId === row.id;
                return (
                  <div
                    key={row.id}
                    ref={(el) => {
                      cardRefs.current[row.id] = el;
                    }}
                    className="rounded-2xl bg-white border border-[#E7E1D6] overflow-hidden flex flex-col shadow-[0_2px_10px_rgba(20,20,18,0.03)]"
                  >
                    {/* Product Image Area */}
                    <div className="relative aspect-[4/3] bg-[#F2EFE8] flex items-center justify-center overflow-hidden">
                      {row.resolvedImage ? (
                        <img
                          src={row.resolvedImage}
                          crossOrigin="anonymous"
                          alt={row.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center p-4 space-y-1">
                          <div className="text-xs font-serif font-bold tracking-wider text-[#1F5E43]">
                            {settings?.company?.name || 'SheVeils'}
                          </div>
                          <div className="text-[10.5px] text-[#8B8478]">
                            {row.displaySku}
                          </div>
                        </div>
                      )}

                      {isOwner && (
                        <label
                          data-html2canvas-ignore="true"
                          className="absolute bottom-2 right-2 h-7 px-2.5 rounded-lg bg-black/65 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {isUploading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <ImagePlus className="w-3 h-3" />
                          )}
                          <span>{lang === 'bn' ? 'ছবি' : 'Photo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) void handleUploadCardPhoto(row, f);
                            }}
                          />
                        </label>
                      )}
                    </div>

                    {/* Product Details */}
                    <div className="p-3.5 space-y-1.5 flex-1 flex flex-col">
                      <div className="text-[10px] font-semibold tracking-wider text-[#8C857A] uppercase">
                        {row.displaySku}
                      </div>
                      <h4 className="text-[15px] font-extrabold text-[#161614] leading-snug">
                        {row.name}
                      </h4>
                      <div className="text-[19px] font-extrabold text-[#1F5E43] tabular-nums">
                        ৳ {row.price}
                      </div>
                      <div className="text-[11px] text-[#6E6960]">
                        {row.colors} · {lang === 'bn' ? 'সাইজ' : 'Size'}: {row.sizes}
                      </div>
                      <div className="text-[11px] font-bold text-[#3D3A34]">
                        {lang === 'bn' ? 'ফেব্রিক:' : 'Fabric:'} {row.fabric}
                      </div>
                      <p className="text-[11px] text-[#6E6960] leading-relaxed flex-1 m-0">
                        {row.features}
                      </p>

                      {/* Action Strip (hidden during PNG export via data-html2canvas-ignore) */}
                      <div
                        data-html2canvas-ignore="true"
                        className="flex items-center gap-1.5 pt-2.5 mt-auto border-t border-[#EFEAE0]"
                      >
                        <button
                          type="button"
                          disabled={downloadingId !== null}
                          onClick={() =>
                            void captureElementPng(
                              cardRefs.current[row.id],
                              `${row.displaySku}-${row.name.replace(/\s+/g, '_')}.png`,
                              true,
                              row.id,
                            )
                          }
                          className="flex-1 h-8 px-2.5 rounded-lg bg-[#1F5E43] text-white text-[10.5px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {downloadingId === row.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Share2 className="w-3 h-3" />
                          )}
                          <span>{lang === 'bn' ? 'ছবি দিন' : 'Share PNG'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyRow(row)}
                          className="h-8 px-2.5 rounded-lg bg-[#F2EFE8] text-[#1F5E43] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{isCopied ? 'OK' : lang === 'bn' ? 'কপি' : 'Copy'}</span>
                        </button>

                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            aria-label={t('edit')}
                            className="w-8 h-8 rounded-lg bg-[#F2EFE8] text-[#4C4841] inline-flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Mode 2: Compact Scrollable Data Table */
        <div className="glass-card rounded-2xl overflow-hidden">
          {filteredRows.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-soft)]">
              {lang === 'bn' ? 'কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No matching products'}
            </div>
          ) : (
            <div data-no-swipe="true" className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[11px] font-extrabold text-[var(--text-soft)] uppercase tracking-wide">
                    <th className="py-2.5 px-3 whitespace-nowrap">SKU</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">
                      {lang === 'bn' ? 'প্রোডাক্টের নাম' : 'Product Name'}
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap text-right">
                      {lang === 'bn' ? 'মূল্য (BDT)' : 'Price (BDT)'}
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      {lang === 'bn' ? 'সাইজ' : 'Sizes'}
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      {lang === 'bn' ? 'কালার' : 'Colors'}
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      {lang === 'bn' ? 'ফেব্রিক' : 'Fabric'}
                    </th>
                    <th className="py-2.5 px-3 min-w-[210px]">
                      {lang === 'bn' ? 'মূল বৈশিষ্ট্য' : 'Key Features'}
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap text-right">
                      {lang === 'bn' ? 'অ্যাকশন' : 'Action'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                  {filteredRows.map((row) => {
                    const isCopied = copiedId === row.id;
                    return (
                      <tr key={row.id} className="hover:bg-[var(--surface-2)]/60 align-top">
                        <td className="py-3 px-3 text-[10.5px] font-mono text-[var(--text-soft)] whitespace-nowrap">
                          {row.displaySku}
                        </td>
                        <td className="py-3 px-3.5 font-bold text-[var(--text)] whitespace-nowrap">
                          {row.name}
                        </td>
                        <td className="py-3 px-3 text-right font-extrabold text-[var(--primary)] tabular-nums whitespace-nowrap">
                          ৳{row.price}
                        </td>
                        <td className="py-3 px-3 text-[var(--text)] whitespace-nowrap">
                          {row.sizes}
                        </td>
                        <td className="py-3 px-3 text-[var(--text-soft)] whitespace-nowrap">
                          {row.colors}
                        </td>
                        <td className="py-3 px-3 text-[var(--text-soft)] min-w-[165px]">
                          {row.fabric}
                        </td>
                        <td className="py-3 px-3 text-[var(--text)] leading-relaxed">
                          {row.features}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopyRow(row)}
                              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                isCopied
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-[var(--primary)]/12 text-[var(--primary)]'
                              }`}
                            >
                              {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{isCopied ? (lang === 'bn' ? 'কপিড' : 'Copied') : t('copy')}</span>
                            </button>

                            {isOwner &&
                              (confirmDeleteId === row.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRow(row.id)}
                                    className="h-7 px-2 rounded-lg bg-red-600 text-white text-[10.5px] font-bold cursor-pointer"
                                  >
                                    {lang === 'bn' ? 'মুছুন' : 'Del'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="h-7 px-2 rounded-lg glass-sub text-[10.5px] font-bold text-[var(--text-soft)] cursor-pointer"
                                  >
                                    {t('cancel')}
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(row)}
                                    aria-label={t('edit')}
                                    className="w-7 h-7 rounded-lg glass-sub text-[var(--text-soft)] hover:text-[var(--primary)] inline-flex items-center justify-center cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(row.id)}
                                    aria-label={t('delete')}
                                    className="w-7 h-7 rounded-lg bg-red-500/10 text-[var(--danger)] inline-flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Modal */}
      {editingRow && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingRow(null)}
        >
          <form
            onSubmit={handleSaveModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md glass-modal rounded-t-2xl sm:rounded-2xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-2.5 max-h-[88dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text)]">
                {isCreating
                  ? lang === 'bn'
                    ? 'নতুন প্রোডাক্ট যোগ করুন'
                    : 'Add Product'
                  : lang === 'bn'
                    ? 'প্রোডাক্ট তথ্য এডিট করুন'
                    : 'Edit Product'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="w-8 h-8 rounded-full glass-sub flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[var(--text-soft)]">SKU</label>
                <input
                  type="text"
                  value={formSku}
                  onChange={(e) => setFormSku(e.target.value)}
                  placeholder="SV-NIQ-01"
                  className="w-full px-3 py-2 rounded-xl glass-input text-xs font-mono text-[var(--text)]"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <label className="text-[11px] font-bold text-[var(--text-soft)]">
                  {lang === 'bn' ? 'প্রোডাক্টের নাম *' : 'Product Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Premium Saudi Niqab"
                  className="w-full px-3 py-2 rounded-xl glass-input text-xs font-semibold text-[var(--text)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[var(--text-soft)]">
                  {lang === 'bn' ? 'মূল্য (BDT)' : 'Price (BDT)'}
                </label>
                <input
                  type="text"
                  value={formPrice}
                  onChange={(e) => setFormPrice(e.target.value)}
                  placeholder="৩৫০"
                  className="w-full px-3 py-2 rounded-xl glass-input text-xs font-semibold text-[var(--text)]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[var(--text-soft)]">
                  {lang === 'bn' ? 'সাইজ' : 'Sizes'}
                </label>
                <input
                  type="text"
                  value={formSizes}
                  onChange={(e) => setFormSizes(e.target.value)}
                  placeholder="৫০, ৫২, ৫৪, ৫৬"
                  className="w-full px-3 py-2 rounded-xl glass-input text-xs text-[var(--text)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[var(--text-soft)]">
                  {lang === 'bn' ? 'কালার' : 'Colors'}
                </label>
                <input
                  type="text"
                  value={formColors}
                  onChange={(e) => setFormColors(e.target.value)}
                  placeholder="Pure Black"
                  className="w-full px-3 py-2 rounded-xl glass-input text-xs text-[var(--text)]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[var(--text-soft)]">
                  {lang === 'bn' ? 'ফেব্রিক' : 'Fabric'}
                </label>
                <input
                  type="text"
                  value={formFabric}
                  onChange={(e) => setFormFabric(e.target.value)}
                  placeholder="Dubai Cherry Fabric"
                  className="w-full px-3 py-2 rounded-xl glass-input text-xs text-[var(--text)]"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-[var(--text-soft)]">
                {lang === 'bn' ? 'মূল বৈশিষ্ট্য' : 'Key Features'}
              </label>
              <textarea
                rows={3}
                value={formFeatures}
                onChange={(e) => setFormFeatures(e.target.value)}
                placeholder={lang === 'bn' ? 'হালকা ও ব্রিদেবল...' : 'Soft, comfortable...'}
                className="w-full px-3 py-2 rounded-xl glass-input text-xs text-[var(--text)] resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full h-10 rounded-xl bg-[var(--primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {t('save')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default ProductCatalogTable;
