import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Maximize2,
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
import { uploadCatalogPhotoHD } from '@/lib/image';
import { copyTextNativeOrWeb, saveOrShareDataUrl } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import {
  DEFAULT_PRODUCT_CATALOG,
  formatAllCatalogForCopy,
  formatCatalogRowForCopy,
} from '@/data/defaultCatalogTable';
import type { AppSettings, Product, ProductCatalogSpec } from '@/types';

const LOCAL_CATALOG_KEY = 'sheveils_catalog_table_v2';
const ATTACHED_CATALOG_IMAGE = '/assets/aistudio/SheVeils-All-Products-Catalog__1__10b7e6e2.png';

type CategoryKey = 'all' | 'niqab' | 'hijab' | 'abaya';

interface EnrichedCatalogRow extends ProductCatalogSpec {
  resolvedImage?: string;
  linkedProduct?: Product;
  displaySku: string;
  category: Exclude<CategoryKey, 'all'> | 'other';
  categoryLabelBn: string;
  categoryLabelEn: string;
}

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

function detectCategory(name: string): {
  key: Exclude<CategoryKey, 'all'> | 'other';
  bn: string;
  en: string;
} {
  const n = name.toLowerCase();
  if (n.includes('niqab') || n.includes('নিকাব')) return { key: 'niqab', bn: 'নিকাব', en: 'Niqab' };
  if (n.includes('hijab') || n.includes('হিজাব')) return { key: 'hijab', bn: 'হিজাব', en: 'Hijab' };
  if (n.includes('abaya') || n.includes('আবায়া') || n.includes('বোরকা')) {
    return { key: 'abaya', bn: 'আবায়া', en: 'Abaya' };
  }
  return { key: 'other', bn: 'কালেকশন', en: 'Collection' };
}

function autoSku(row: ProductCatalogSpec, index: number): string {
  if (row.sku && row.sku.trim()) return row.sku.trim().toUpperCase();
  const n = row.name.toLowerCase();
  if (n.includes('niqab') && n.includes('pendant')) return 'SV-NIQ-02';
  if (n.includes('niqab') && n.includes('bead')) return 'SV-NIQ-03';
  if (n.includes('niqab')) return `SV-NIQ-${String(index + 1).padStart(2, '0')}`;
  if (n.includes('hijab')) return `SV-HIJ-${String(index + 1).padStart(2, '0')}`;
  if (n.includes('abaya')) return `SV-ABA-${String(index + 1).padStart(2, '0')}`;
  return `SV-PRD-${String(index + 1).padStart(2, '0')}`;
}

/**
 * Returns the crisp bundled lossless PNG path for core SheVeils products so
 * older 200px product thumbnails never degrade the catalog lookbook.
 */
function findBundledHdCatalogImage(row: ProductCatalogSpec): string | null {
  const byId = DEFAULT_PRODUCT_CATALOG.find((d) => d.id === row.id);
  if (byId?.image_path) return byId.image_path;

  const n = row.name.toLowerCase();
  if (n.includes('niqab') && n.includes('pendant')) return '/assets/catalog/sv-niq-02.png';
  if (n.includes('niqab') && (n.includes('bead') || n.includes('lace'))) {
    return '/assets/catalog/sv-niq-03.png';
  }
  if (n.includes('saudi niqab') || n.includes('niqab')) return '/assets/catalog/sv-niq-01.png';
  if (n.includes('cherry hijab') || n.includes('hijab')) return '/assets/catalog/sv-hij-01.png';
  if (n.includes('gulnaar') || n.includes('floral abaya') || n.includes('abaya')) {
    return '/assets/catalog/sv-aba-01.png';
  }
  return null;
}

function resolveCatalogImageUrl(
  row: ProductCatalogSpec,
  linkedProduct?: Product,
): string | undefined {
  // 1. Dedicated HD photo uploaded from the catalog manager or explicit URL
  if (
    row.image_path &&
    (row.image_path.startsWith('catalog/') ||
      row.image_path.startsWith('/assets/catalog/') ||
      row.image_path.startsWith('http://') ||
      row.image_path.startsWith('https://') ||
      row.image_path.startsWith('data:'))
  ) {
    return getMediaUrl(row.image_path) || undefined;
  }
  // 2. Bundled crisp 668x522 lossless PNGs for the 5 core SheVeils items
  const bundled = findBundledHdCatalogImage(row);
  if (bundled) return bundled;
  // 3. Explicit custom path on catalog row, then linked product image
  const fallbackPath = row.image_path || linkedProduct?.image_path || undefined;
  return getMediaUrl(fallbackPath) || undefined;
}

async function waitForImagesDecoded(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        });
      }
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => undefined);
      }
    }),
  );
}

async function urlToDataUrl(url: string): Promise<string> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('Failed to fetch image');
  const blob = await resp.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(blob);
  });
}

export const ProductCatalogTable: React.FC = () => {
  const { lang, t } = useI18n();
  const { isOwner } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { data: settings } = useSettings();
  const { data: products = [] } = useProducts();

  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [category, setCategory] = useState<CategoryKey>('all');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingRow, setEditingRow] = useState<ProductCatalogSpec | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [lowResIds, setLowResIds] = useState<Record<string, boolean>>({});
  const [lightboxId, setLightboxId] = useState<string | null>(null);

  const catalogSheetRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  // Modal form state
  const [formSku, setFormSku] = useState('');
  const [formName, setFormName] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formSizes, setFormSizes] = useState('');
  const [formColors, setFormColors] = useState('');
  const [formFabric, setFormFabric] = useState('');
  const [formFeatures, setFormFeatures] = useState('');

  // Merge editorial catalog specs with live public.products
  const baseRows: ProductCatalogSpec[] = useMemo(() => {
    const fromSettings = settings?.company?.product_catalog;
    if (Array.isArray(fromSettings) && fromSettings.length > 0) {
      return fromSettings;
    }
    return readLocalCatalogFallback() || DEFAULT_PRODUCT_CATALOG;
  }, [settings?.company?.product_catalog]);

  const rows: EnrichedCatalogRow[] = useMemo(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    const productByName = new Map(products.map((p) => [normalizeMatchKey(p.name), p]));

    const usedProductIds = new Set<string>();
    const merged: EnrichedCatalogRow[] = baseRows.map((row, idx) => {
      const linked =
        (row.product_id && productById.get(row.product_id)) ||
        productByName.get(normalizeMatchKey(row.name));
      if (linked) usedProductIds.add(linked.id);
      const cat = detectCategory(row.name);
      return {
        ...row,
        product_id: row.product_id || linked?.id || null,
        price: linked && !row.price ? String(linked.price) : row.price,
        resolvedImage: resolveCatalogImageUrl(row, linked),
        linkedProduct: linked,
        displaySku: autoSku(row, idx),
        category: cat.key,
        categoryLabelBn: cat.bn,
        categoryLabelEn: cat.en,
      };
    });

    // Surface active public.products not yet present in editorial catalog
    const activeExtras = products.filter(
      (p) => p.active !== false && !usedProductIds.has(p.id),
    );
    for (const p of activeExtras) {
      const synthetic: ProductCatalogSpec = {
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
      };
      const cat = detectCategory(p.name);
      merged.push({
        ...synthetic,
        resolvedImage: resolveCatalogImageUrl(synthetic, p),
        linkedProduct: p,
        displaySku:
          synthetic.sku || `SV-${String(merged.length + 1).padStart(2, '0')}`,
        category: cat.key,
        categoryLabelBn: cat.bn,
        categoryLabelEn: cat.en,
      });
    }

    return merged;
  }, [baseRows, products]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryKey, number> = {
      all: rows.length,
      niqab: 0,
      hijab: 0,
      abaya: 0,
    };
    for (const r of rows) {
      if (r.category === 'niqab' || r.category === 'hijab' || r.category === 'abaya') {
        counts[r.category] += 1;
      }
    }
    return counts;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (category !== 'all' && r.category !== category) return false;
      if (!q) return true;
      return [r.displaySku, r.name, r.price, r.sizes, r.colors, r.fabric, r.features]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [category, rows, search]);

  const lightboxIndex = useMemo(() => {
    if (!lightboxId) return -1;
    return filteredRows.findIndex((r) => r.id === lightboxId);
  }, [filteredRows, lightboxId]);

  const lightboxRow = lightboxIndex >= 0 ? filteredRows[lightboxIndex] : null;

  useEffect(() => {
    if (!lightboxRow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxId(null);
      else if (e.key === 'ArrowRight' && filteredRows.length > 1) {
        const next = filteredRows[(lightboxIndex + 1) % filteredRows.length];
        setLightboxId(next.id);
      } else if (e.key === 'ArrowLeft' && filteredRows.length > 1) {
        const prev =
          filteredRows[(lightboxIndex - 1 + filteredRows.length) % filteredRows.length];
        setLightboxId(prev.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filteredRows, lightboxIndex, lightboxRow]);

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

  const handleUploadCardPhoto = async (row: EnrichedCatalogRow, file: File) => {
    if (!isOwner || !file) return;
    setUploadingId(row.id);
    try {
      const targetId = row.linkedProduct?.id || row.id;
      const uploadedPath = await uploadCatalogPhotoHD(targetId, file);

      // Update product image_path if linked so both catalog & order picker stay fresh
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

      setLowResIds((prev) => ({ ...prev, [row.id]: false }));
      await persistCatalog(
        nextRows,
        lang === 'bn' ? 'HD প্রোডাক্ট ছবি আপডেট হয়েছে' : 'HD product photo updated',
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
    scale = 3,
  ) => {
    if (!el) return;
    setDownloadingId(key);
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      await waitForImagesDecoded(el);
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(el, {
        scale,
        backgroundColor: '#FAF8F4',
        useCORS: true,
        allowTaint: false,
        imageTimeout: 15000,
        logging: false,
      });
      const dataUrl = canvas.toDataURL('image/png', 1.0);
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
            ? 'HD ক্যাটালগ কার্ড শেয়ারের জন্য প্রস্তুত'
            : 'HD catalog card ready to share'
          : lang === 'bn'
            ? 'HD ক্যাটালগ ছবি ডাউনলোড হয়েছে'
            : 'HD catalog image downloaded',
      );
    } catch (err) {
      showToast((err as Error)?.message || 'Export failed', { variant: 'error' });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadRawPhoto = async (
    url: string,
    fileName: string,
    preferShare: boolean,
    key: string,
  ) => {
    setDownloadingId(key);
    try {
      const dataUrl = await urlToDataUrl(url);
      const mimeType = url.toLowerCase().endsWith('.webp')
        ? 'image/webp'
        : url.toLowerCase().endsWith('.jpg') || url.toLowerCase().endsWith('.jpeg')
          ? 'image/jpeg'
          : 'image/png';
      const result = await saveOrShareDataUrl({
        dataUrl,
        fileName,
        mimeType,
        shareTitle: fileName.replace(/\.[^.]+$/, ''),
        preferShare,
      });
      triggerHaptic('success');
      showToast(
        result === 'shared'
          ? lang === 'bn'
            ? 'মূল HD ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Original HD photo ready to share'
          : lang === 'bn'
            ? 'মূল HD ছবি ডাউনলোড হয়েছে'
            : 'Original HD photo downloaded',
      );
    } catch {
      showToast(lang === 'bn' ? 'ছবি ডাউনলোড করা যায়নি' : 'Failed to download image', {
        variant: 'error',
      });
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
    await persistCatalog(nextRows, lang === 'bn' ? 'মুছে ফেলা হয়েছে' : 'Row removed');
  };

  const handleResetDefault = async () => {
    await persistCatalog(
      DEFAULT_PRODUCT_CATALOG,
      lang === 'bn' ? 'ডিফল্ট HD ক্যাটালগ ফিরিয়ে আনা হয়েছে' : 'Reset to default HD catalog',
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

  const filterTabs: Array<{ key: CategoryKey; bn: string; en: string }> = [
    { key: 'all', bn: 'সব', en: 'All' },
    { key: 'niqab', bn: 'নিকাব', en: 'Niqab' },
    { key: 'hijab', bn: 'হিজাব', en: 'Hijab' },
    { key: 'abaya', bn: 'আবায়া', en: 'Abaya' },
  ];

  return (
    <div className="space-y-3">
      {/* Control Toolbar */}
      <div className="glass-panel rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="text-[13px] font-bold text-[var(--text)] tracking-tight">
              {lang === 'bn' ? 'প্রোডাক্ট ক্যাটালগ' : 'Product Catalog'}
            </h2>
            <p className="text-[11px] text-[var(--text-soft)] mt-0.5 tabular-nums">
              {lang === 'bn'
                ? `${rows.length}টি আইটেম · ছবিতে ট্যাপ করে HD জুম বা শেয়ার করুন`
                : `${rows.length} items · Tap any photo to view or share in HD`}
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[var(--surface-2)] p-0.5 border border-[var(--border-subtle)] shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`h-8 px-3 rounded-[10px] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === 'cards'
                  ? 'bg-[var(--surface)] text-[#164632] dark:text-emerald-400 shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'লুকবুক' : 'Lookbook'}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`h-8 px-3 rounded-[10px] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-[var(--surface)] text-[#164632] dark:text-emerald-400 shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              <TableProperties className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'টেবিল' : 'Table'}</span>
            </button>
          </div>
        </div>

        {/* Search + Category Filter Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'SKU, নাম, সাইজ বা ফেব্রিক খুঁজুন...'
                  : 'Search SKU, name, size, fabric...'
              }
              className="w-full h-9 pl-9 pr-8 rounded-xl glass-input text-xs text-[var(--text)]"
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

          <div
            data-no-swipe="true"
            className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-2)] overflow-x-auto no-scrollbar shrink-0"
          >
            {filterTabs.map((tab) => {
              const active = category === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setCategory(tab.key)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer tabular-nums transition-colors ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                  }`}
                >
                  {lang === 'bn' ? tab.bn : tab.en}
                  {categoryCounts[tab.key] > 0 && (
                    <span className="ml-1 opacity-60">{categoryCounts[tab.key]}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Action Row */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {viewMode === 'cards' && (
            <>
              <button
                type="button"
                disabled={downloadingId !== null || filteredRows.length === 0}
                onClick={() =>
                  void captureElementPng(
                    catalogSheetRef.current,
                    'SheVeils-HD-Catalog.png',
                    false,
                    'all-sheet',
                    2.5,
                  )
                }
                className="h-8 px-3 rounded-xl bg-[#164632] hover:bg-[#113727] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {downloadingId === 'all-sheet' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{lang === 'bn' ? 'HD শিট ডাউনলোড' : 'Download HD Sheet'}</span>
              </button>

              <button
                type="button"
                disabled={downloadingId !== null}
                onClick={() =>
                  void handleDownloadRawPhoto(
                    ATTACHED_CATALOG_IMAGE,
                    'SheVeils-All-Products-Catalog.png',
                    false,
                    'original',
                  )
                }
                className="h-8 px-3 rounded-xl glass-sub text-[var(--text)] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {downloadingId === 'original' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#164632] dark:text-emerald-400" />
                )}
                <span>{lang === 'bn' ? 'মূল ২K ছবি' : 'Original 2K PNG'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleCopyAll}
            className="h-8 px-3 rounded-xl glass-sub text-[var(--text)] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5 text-[var(--primary)]" />
            <span>{lang === 'bn' ? 'সব বিবরণ কপি' : 'Copy All'}</span>
          </button>

          {isOwner && (
            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                onClick={openCreateModal}
                className="h-8 px-3 rounded-xl bg-[var(--primary)] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'যোগ করুন' : 'Add'}</span>
              </button>
              <button
                type="button"
                onClick={handleResetDefault}
                disabled={saving}
                title={lang === 'bn' ? 'ডিফল্ট HD ক্যাটালগ ফিরিয়ে আনুন' : 'Reset to default'}
                className="h-8 w-8 rounded-xl glass-sub text-[var(--text-soft)] hover:text-[var(--text)] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mode 1: Luxury Boutique Editorial Lookbook */}
      {viewMode === 'cards' ? (
        <div
          ref={catalogSheetRef}
          className="rounded-2xl border border-[#E6DFD3] bg-[#FAF8F4] px-4 py-6 sm:px-7 sm:py-8 space-y-6 text-[#1A1916]"
        >
          {/* Editorial Lookbook Masthead */}
          <div className="text-center space-y-2 pb-1">
            <h3
              className="text-3xl sm:text-[42px] font-semibold tracking-tight text-[#141311] leading-none"
              style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
            >
              {settings?.company?.name || 'SheVeils'}
            </h3>
            <div className="flex items-center justify-center gap-3 text-[10.5px] font-medium tracking-[0.2em] text-[#6E675C]">
              <span className="h-px w-8 bg-[#D8D0C2]" aria-hidden="true" />
              <span>Modest Fashion Collection</span>
              <span className="h-px w-8 bg-[#D8D0C2]" aria-hidden="true" />
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#6E675C]">
              {lang === 'bn' ? 'এই ক্যাটাগরিতে কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No matching products'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
              {filteredRows.map((row) => {
                const isCopied = copiedId === row.id;
                const isUploading = uploadingId === row.id;
                const isLowRes = Boolean(lowResIds[row.id]);
                return (
                  <article
                    key={row.id}
                    ref={(el) => {
                      cardRefs.current[row.id] = el;
                    }}
                    className="group rounded-2xl bg-white border border-[#E6DFD3] overflow-hidden flex flex-col transition-transform duration-200 ease-out hover:-translate-y-0.5 shadow-[0_2px_12px_rgba(20,19,17,0.04)]"
                  >
                    {/* Crisp Native Aspect Ratio HD Photo Stage */}
                    <div
                      onClick={() => {
                        if (row.resolvedImage) {
                          triggerHaptic('light');
                          setLightboxId(row.id);
                        }
                      }}
                      className={`relative w-full aspect-[668/522] bg-[#F3EFE8] overflow-hidden ${
                        row.resolvedImage ? 'cursor-zoom-in' : ''
                      }`}
                    >
                      {row.resolvedImage ? (
                        <img
                          src={row.resolvedImage}
                          crossOrigin="anonymous"
                          referrerPolicy="no-referrer"
                          alt={row.name}
                          onLoad={(e) => {
                            const img = e.currentTarget;
                            const low = img.naturalWidth > 0 && img.naturalWidth < 450;
                            setLowResIds((prev) =>
                              prev[row.id] === low ? prev : { ...prev, [row.id]: low },
                            );
                          }}
                          className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.025]"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-5 text-center space-y-1 bg-gradient-to-br from-[#F6F2EA] to-[#ECE6DA]">
                          <div
                            className="text-lg font-semibold text-[#164632]"
                            style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                          >
                            {settings?.company?.name || 'SheVeils'}
                          </div>
                          <div className="text-[11px] text-[#7A7367]">{row.displaySku}</div>
                        </div>
                      )}

                      {/* Subtle Zoom Affordance (hidden during PNG export) */}
                      {row.resolvedImage && (
                        <button
                          type="button"
                          data-html2canvas-ignore="true"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLightboxId(row.id);
                          }}
                          aria-label={lang === 'bn' ? 'HD জুম করুন' : 'Zoom HD photo'}
                          className="w-8 h-8 rounded-lg bg-black/50 hover:bg-black/70 text-white absolute top-2.5 right-2.5 flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Owner HD Photo Upload Trigger (hidden during PNG export) */}
                      {isOwner && (
                        <label
                          data-html2canvas-ignore="true"
                          onClick={(e) => e.stopPropagation()}
                          className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer absolute bottom-2.5 right-2.5 ${
                            isLowRes
                              ? 'bg-amber-600 text-white'
                              : 'bg-black/60 hover:bg-black/75 text-white'
                          }`}
                        >
                          {isUploading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <ImagePlus className="w-3 h-3" />
                          )}
                          <span>
                            {isLowRes
                              ? lang === 'bn'
                                ? 'HD দিন'
                                : 'Upload HD'
                              : lang === 'bn'
                                ? 'ছবি'
                                : 'Photo'}
                          </span>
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

                    {/* Refined Unboxed Editorial Specs */}
                    <div className="p-4 flex-1 flex flex-col gap-2.5">
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-[#7C756A] flex items-center gap-1.5">
                          <span className="font-mono tracking-wide">{row.displaySku}</span>
                          <span aria-hidden="true">·</span>
                          <span>{lang === 'bn' ? row.categoryLabelBn : row.categoryLabelEn}</span>
                        </div>

                        <div className="flex items-start justify-between gap-2.5">
                          <h4 className="text-[15px] font-bold text-[#181715] leading-snug min-w-0">
                            {row.name}
                          </h4>
                          <div className="text-[17px] font-extrabold text-[#164632] tabular-nums whitespace-nowrap shrink-0">
                            ৳{row.price}
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-[#F0EAE0] pt-2.5 space-y-1 text-[11.5px] text-[#3F3B34]">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-[#7C756A] shrink-0">
                            {lang === 'bn' ? 'সাইজ' : 'Sizes'}
                          </span>
                          <span className="font-semibold text-right tabular-nums">{row.sizes}</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-[#7C756A] shrink-0">
                            {lang === 'bn' ? 'কালার' : 'Color'}
                          </span>
                          <span className="font-medium text-right">{row.colors}</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-[#7C756A] shrink-0">
                            {lang === 'bn' ? 'ফেব্রিক' : 'Fabric'}
                          </span>
                          <span className="font-medium text-right">{row.fabric}</span>
                        </div>
                      </div>

                      <p className="text-[11.5px] text-[#645E55] leading-relaxed flex-1 m-0">
                        {row.features}
                      </p>

                      {/* Clean Action Bar (excluded from PNG exports) */}
                      <div
                        data-html2canvas-ignore="true"
                        className="flex items-center gap-1.5 pt-2.5 mt-auto border-t border-[#F0EAE0]"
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
                              3,
                            )
                          }
                          className="flex-1 h-8 px-2.5 rounded-lg bg-[#164632] hover:bg-[#113727] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          {downloadingId === row.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Share2 className="w-3.5 h-3.5" />
                          )}
                          <span>{lang === 'bn' ? 'HD কার্ড শেয়ার' : 'Share HD Card'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyRow(row)}
                          className="h-8 px-2.5 rounded-lg bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#1A1916] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          {isCopied ? (
                            <Check className="w-3.5 h-3.5 text-[#164632]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#5C564D]" />
                          )}
                          <span>{isCopied ? 'OK' : lang === 'bn' ? 'কপি' : 'Copy'}</span>
                        </button>

                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            aria-label={t('edit')}
                            className="w-8 h-8 rounded-lg bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#4C4841] inline-flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Subtle Editorial Footer on Export Sheet */}
          <div className="text-center pt-2 text-[10.5px] text-[#7C756A]">
            {settings?.company?.phone ? `${settings.company.phone} · ` : ''}
            {settings?.company?.address || 'Dhaka, Bangladesh'}
          </div>
        </div>
      ) : (
        /* Mode 2: Compact Smart Table with Crisp Thumbnails */
        <div className="glass-card rounded-2xl overflow-hidden">
          {filteredRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-soft)]">
              {lang === 'bn' ? 'কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No matching products'}
            </div>
          ) : (
            <div data-no-swipe="true" className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[11px] font-bold text-[var(--text-soft)]">
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      {lang === 'bn' ? 'প্রোডাক্ট' : 'Product'}
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap text-right">
                      {lang === 'bn' ? 'মূল্য' : 'Price'}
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
                      {lang === 'bn' ? 'বৈশিষ্ট্য' : 'Key Features'}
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
                      <tr key={row.id} className="hover:bg-[var(--surface-2)]/55 align-middle">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5 min-w-[210px]">
                            <button
                              type="button"
                              onClick={() => row.resolvedImage && setLightboxId(row.id)}
                              className="w-12 aspect-[668/522] rounded-lg overflow-hidden bg-[var(--surface-2)] border border-[var(--border-subtle)] shrink-0 cursor-zoom-in"
                            >
                              {row.resolvedImage ? (
                                <img
                                  src={row.resolvedImage}
                                  referrerPolicy="no-referrer"
                                  alt={row.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="w-full h-full flex items-center justify-center text-[9px] text-[var(--text-soft)]">
                                  N/A
                                </span>
                              )}
                            </button>
                            <div className="min-w-0">
                              <div className="font-bold text-[var(--text)] leading-snug">
                                {row.name}
                              </div>
                              <div className="text-[10.5px] text-[var(--text-soft)] font-mono">
                                {row.displaySku} ·{' '}
                                {lang === 'bn' ? row.categoryLabelBn : row.categoryLabelEn}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-[#164632] dark:text-emerald-400 tabular-nums whitespace-nowrap">
                          ৳{row.price}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text)] whitespace-nowrap tabular-nums">
                          {row.sizes}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-soft)] min-w-[140px]">
                          {row.colors}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-soft)] min-w-[160px]">
                          {row.fabric}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text)] leading-relaxed">
                          {row.features}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopyRow(row)}
                              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                isCopied
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-[var(--primary)]/12 text-[var(--primary)]'
                              }`}
                            >
                              {isCopied ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>
                                {isCopied ? (lang === 'bn' ? 'কপিড' : 'Copied') : t('copy')}
                              </span>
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

      {/* Fullscreen HD Lightbox Modal */}
      {lightboxRow && lightboxRow.resolvedImage && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxId(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-3xl bg-[#FAF8F4] text-[#1A1916] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92dvh]"
          >
            {/* Header */}
            <div className="px-4 py-2.5 border-b border-[#E6DFD3] flex items-center justify-between gap-2 bg-white">
              <div className="min-w-0">
                <div className="text-[11px] font-mono text-[#7C756A]">
                  {lightboxRow.displaySku} ·{' '}
                  {lang === 'bn' ? lightboxRow.categoryLabelBn : lightboxRow.categoryLabelEn}
                </div>
                <div className="text-sm font-bold text-[#181715] truncate">{lightboxRow.name}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-base font-extrabold text-[#164632] tabular-nums">
                  ৳{lightboxRow.price}
                </span>
                <button
                  type="button"
                  onClick={() => setLightboxId(null)}
                  aria-label={t('close')}
                  className="w-8 h-8 rounded-full bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#1A1916] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* HD Image Stage */}
            <div className="relative bg-[#F3EFE8] flex-1 min-h-0 flex items-center justify-center overflow-hidden p-2">
              <img
                src={lightboxRow.resolvedImage}
                referrerPolicy="no-referrer"
                alt={lightboxRow.name}
                className="max-h-[60dvh] w-auto max-w-full object-contain rounded-lg"
              />

              {filteredRows.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const prev =
                        filteredRows[
                          (lightboxIndex - 1 + filteredRows.length) % filteredRows.length
                        ];
                      setLightboxId(prev.id);
                    }}
                    aria-label="Previous product"
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-[#181715] shadow-md flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = filteredRows[(lightboxIndex + 1) % filteredRows.length];
                      setLightboxId(next.id);
                    }}
                    aria-label="Next product"
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-[#181715] shadow-md flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {/* Details + Raw HD Share/Download */}
            <div className="px-4 py-3 bg-white border-t border-[#E6DFD3] space-y-2.5">
              <div className="text-[11.5px] text-[#5C564D] leading-relaxed">
                <span className="font-semibold text-[#1A1916]">
                  {lang === 'bn' ? 'সাইজ:' : 'Sizes:'}
                </span>{' '}
                {lightboxRow.sizes} ·{' '}
                <span className="font-semibold text-[#1A1916]">
                  {lang === 'bn' ? 'কালার:' : 'Color:'}
                </span>{' '}
                {lightboxRow.colors} ·{' '}
                <span className="font-semibold text-[#1A1916]">
                  {lang === 'bn' ? 'ফেব্রিক:' : 'Fabric:'}
                </span>{' '}
                {lightboxRow.fabric}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={downloadingId !== null}
                  onClick={() =>
                    void handleDownloadRawPhoto(
                      lightboxRow.resolvedImage!,
                      `${lightboxRow.displaySku}-${lightboxRow.name.replace(/\s+/g, '_')}.png`,
                      true,
                      `raw-share-${lightboxRow.id}`,
                    )
                  }
                  className="flex-1 min-w-[140px] h-9 px-3 rounded-xl bg-[#164632] hover:bg-[#113727] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'মূল HD ছবি শেয়ার' : 'Share Raw HD'}</span>
                </button>
                <button
                  type="button"
                  disabled={downloadingId !== null}
                  onClick={() =>
                    void handleDownloadRawPhoto(
                      lightboxRow.resolvedImage!,
                      `${lightboxRow.displaySku}-${lightboxRow.name.replace(/\s+/g, '_')}.png`,
                      false,
                      `raw-dl-${lightboxRow.id}`,
                    )
                  }
                  className="h-9 px-3 rounded-xl bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#1A1916] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyRow(lightboxRow)}
                  className="h-9 px-3 rounded-xl bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#1A1916] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'বিবরণ কপি' : 'Copy Text'}</span>
                </button>
              </div>
            </div>
          </div>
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
