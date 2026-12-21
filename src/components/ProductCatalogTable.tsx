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

const LOCAL_CATALOG_KEY = 'sheveils_catalog_table_v3';
const ATTACHED_CATALOG_IMAGE = '/assets/aistudio/SheVeils-All-Products-Catalog__1__10b7e6e2.png';
const LOGO_DARK_URL = '/assets/catalog/sheveils-logo-dark.png';
const WATERMARK_SOFT_URL = '/assets/catalog/sheveils-watermark-soft.png';
const BRAND_SLOGAN = 'Experience Elegance';

type CategoryKey = 'all' | 'niqab' | 'hijab' | 'abaya';

interface EnrichedCatalogRow extends ProductCatalogSpec {
  resolvedImage?: string;
  linkedProduct?: Product;
  displaySku: string;
  category: Exclude<CategoryKey, 'all'> | 'other';
  categoryLabelBn: string;
  categoryLabelEn: string;
}

const CORE_SKU_BY_CANONICAL: Record<string, { sku: string; image: string }> = {
  saudi_niqab: { sku: 'SV-NIQ-01', image: '/assets/catalog/sv-niq-01.png' },
  saudi_niqab_pendant: { sku: 'SV-NIQ-02', image: '/assets/catalog/sv-niq-02.png' },
  saudi_niqab_beads: { sku: 'SV-NIQ-03', image: '/assets/catalog/sv-niq-03.png' },
  dubai_cherry_hijab: { sku: 'SV-HIJ-01', image: '/assets/catalog/sv-hij-01.png' },
  gulnaar_floral_abaya: { sku: 'SV-ABA-01', image: '/assets/catalog/sv-aba-01.png' },
};

const CATEGORY_META: Record<
  CategoryKey,
  {
    bn: string;
    en: string;
    collectionTitle: string;
    collectionTitleBn: string;
    fileSlug: string;
  }
> = {
  all: {
    bn: 'সব',
    en: 'All',
    collectionTitle: '',
    collectionTitleBn: 'সম্পূর্ণ কালেকশন',
    fileSlug: 'All-Products',
  },
  niqab: {
    bn: 'নিকাব',
    en: 'Niqab',
    collectionTitle: 'Premium Saudi Niqab Collection',
    collectionTitleBn: 'নিকাব কালেকশন',
    fileSlug: 'Niqab',
  },
  hijab: {
    bn: 'হিজাব',
    en: 'Hijab',
    collectionTitle: 'Dubai Cherry Hijab Collection',
    collectionTitleBn: 'হিজাব কালেকশন',
    fileSlug: 'Hijab',
  },
  abaya: {
    bn: 'আবায়া',
    en: 'Abaya',
    collectionTitle: 'Abaya Collection',
    collectionTitleBn: 'আবায়া কালেকশন',
    fileSlug: 'Abaya',
  },
};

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

/**
 * Canonical deduplication key prevents duplicate rows when database products
 * use shorter or slightly different naming (e.g. "Saudi Niqab" vs "Premium Saudi Niqab").
 */
function getCanonicalProductKey(name: string, id?: string): string {
  if (id === 'cat-saudi-niqab') return 'saudi_niqab';
  if (id === 'cat-saudi-niqab-pendant') return 'saudi_niqab_pendant';
  if (id === 'cat-saudi-niqab-beads') return 'saudi_niqab_beads';
  if (id === 'cat-dubai-cherry-hijab') return 'dubai_cherry_hijab';
  if (id === 'cat-gulnaar-floral-abaya') return 'gulnaar_floral_abaya';

  const n = name.toLowerCase();
  const isNiqab = n.includes('niqab') || n.includes('নিকাব');
  if (isNiqab) {
    if (n.includes('pendant') || n.includes('পেন্ডেন্ট') || n.includes('pookie') || n.includes('moon')) {
      return 'saudi_niqab_pendant';
    }
    if (
      n.includes('bead') ||
      n.includes('lace') ||
      n.includes('বিড') ||
      n.includes('পুঁতি') ||
      n.includes('লেস')
    ) {
      return 'saudi_niqab_beads';
    }
    return 'saudi_niqab';
  }
  if (
    (n.includes('hijab') || n.includes('হিজাব')) &&
    (n.includes('cherry') || n.includes('dubai') || !n.includes('abaya'))
  ) {
    return 'dubai_cherry_hijab';
  }
  if (
    n.includes('gulnaar') ||
    n.includes('floral abaya') ||
    n.includes('abaya') ||
    n.includes('আবায়া') ||
    n.includes('বোরকা')
  ) {
    return 'gulnaar_floral_abaya';
  }
  return normalizeMatchKey(name);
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

function isPlaceholder(val?: string | null): boolean {
  const v = String(val || '').trim();
  return !v || v === '-' || v === '—';
}

function rowRichnessScore(row: ProductCatalogSpec): number {
  let score = 0;
  if (!isPlaceholder(row.price)) score += 1;
  if (!isPlaceholder(row.sizes)) score += 1;
  if (!isPlaceholder(row.colors)) score += 1;
  if (!isPlaceholder(row.fabric)) score += 2;
  if (!isPlaceholder(row.features)) score += 2;
  if (row.image_path) score += 2;
  if (row.name.length > 14) score += 1;
  return score;
}

function resolveCatalogImageUrl(
  row: ProductCatalogSpec,
  canonicalKey: string,
  linkedProduct?: Product,
): string | undefined {
  // 1. Dedicated HD image uploaded via catalog manager or explicit URL
  if (
    row.image_path &&
    (row.image_path.startsWith('catalog/') ||
      row.image_path.startsWith('products/') ||
      row.image_path.startsWith('http://') ||
      row.image_path.startsWith('https://') ||
      row.image_path.startsWith('data:'))
  ) {
    return getMediaUrl(row.image_path) || undefined;
  }
  // 2. Newly uploaded HD photo on the linked product (from Settings -> Products)
  if (
    linkedProduct?.image_path &&
    (linkedProduct.image_path.startsWith('catalog/') ||
      linkedProduct.image_path.startsWith('products/') ||
      linkedProduct.image_path.startsWith('http://') ||
      linkedProduct.image_path.startsWith('https://'))
  ) {
    return getMediaUrl(linkedProduct.image_path) || undefined;
  }
  // 3. Lossless bundled HD photography for the 5 core SheVeils products
  const core = CORE_SKU_BY_CANONICAL[canonicalKey];
  if (core?.image) return core.image;
  // 4. Fallback for owner-added new products
  return getMediaUrl(row.image_path || linkedProduct?.image_path || undefined) || undefined;
}

function isAspectNearCard(ratio?: number): boolean {
  if (!ratio || !Number.isFinite(ratio)) return true;
  return ratio >= 0.96 && ratio <= 1.7;
}

function getNaturalAspect(src: string): Promise<number> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || 0;
      const h = img.naturalHeight || 0;
      resolve(w > 0 && h > 0 ? w / h : 668 / 522);
    };
    img.onerror = () => resolve(668 / 522);
    img.src = src;
  });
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

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

/**
 * Applies a single tasteful, whisper-soft centered watermark onto standalone
 * product photos so they stay clear and elegant when zoomed while remaining branded.
 */
async function bakeWatermarkOntoImage(imageUrl: string): Promise<string> {
  const baseSrc = imageUrl.startsWith('data:') ? imageUrl : await urlToDataUrl(imageUrl);
  const wmSrc = await urlToDataUrl(WATERMARK_SOFT_URL);
  const [baseImg, wmImg] = await Promise.all([loadImage(baseSrc), loadImage(wmSrc)]);

  const w = baseImg.naturalWidth || baseImg.width;
  const h = baseImg.naturalHeight || baseImg.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return baseSrc;

  ctx.drawImage(baseImg, 0, 0, w, h);

  const wmRatio = (wmImg.naturalHeight || 1) / (wmImg.naturalWidth || 1);
  const centerW = w * 0.42;
  const centerH = centerW * wmRatio;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((-12 * Math.PI) / 180);
  ctx.globalAlpha = 0.24;
  ctx.drawImage(wmImg, -centerW / 2, -centerH / 2, centerW, centerH);
  ctx.restore();

  return canvas.toDataURL('image/png', 1.0);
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
  const [aspectById, setAspectById] = useState<Record<string, number>>({});
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [lightboxDims, setLightboxDims] = useState<{ w: number; h: number } | null>(null);
  const [watermarkEnabled, setWatermarkEnabled] = useState<boolean>(true);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  // Modal form state
  const [formSku, setFormSku] = useState('');
  const [formName, setFormName] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formSizes, setFormSizes] = useState('');
  const [formColors, setFormColors] = useState('');
  const [formFabric, setFormFabric] = useState('');
  const [formFeatures, setFormFeatures] = useState('');
  const [formVariants, setFormVariants] = useState('');
  const [formImagePath, setFormImagePath] = useState<string | null>(null);
  const [modalUploading, setModalUploading] = useState(false);

  const companyName = settings?.company?.name || 'SheVeils';
  const companyPhone = settings?.company?.phone || '';
  const companyAddress = settings?.company?.address || 'Dhaka, Bangladesh';

  const baseRows: ProductCatalogSpec[] = useMemo(() => {
    const fromSettings = settings?.company?.product_catalog;
    if (Array.isArray(fromSettings) && fromSettings.length > 0) {
      return fromSettings;
    }
    return readLocalCatalogFallback() || DEFAULT_PRODUCT_CATALOG;
  }, [settings?.company?.product_catalog]);

  /**
   * Smart deduplication + per-category sequential SKU assignment:
   * - Collapses duplicate Niqab/Hijab/Abaya entries from both settings & products
   * - Guarantees exact SKUs: SV-NIQ-01, SV-NIQ-02, SV-NIQ-03, SV-HIJ-01, SV-ABA-01
   */
  const rows: EnrichedCatalogRow[] = useMemo(() => {
    const defaultByCanonical = new Map(
      DEFAULT_PRODUCT_CATALOG.map((d) => [getCanonicalProductKey(d.name, d.id), d]),
    );

    const byCanonical = new Map<
      string,
      { row: ProductCatalogSpec; linkedProduct?: Product }
    >();

    // Seed with baseRows deduplicated by canonical key (keeping richest entry)
    for (const raw of baseRows) {
      const cKey = getCanonicalProductKey(raw.name, raw.id);
      const def = defaultByCanonical.get(cKey);
      const mergedRow: ProductCatalogSpec = def
        ? {
            ...def,
            ...raw,
            id: def.id,
            name: isPlaceholder(raw.name) ? def.name : raw.name,
            price: isPlaceholder(raw.price) ? def.price : raw.price,
            sizes: isPlaceholder(raw.sizes) ? def.sizes : raw.sizes,
            colors: isPlaceholder(raw.colors) ? def.colors : raw.colors,
            fabric: isPlaceholder(raw.fabric) ? def.fabric : raw.fabric,
            features: isPlaceholder(raw.features) ? def.features : raw.features,
            image_path: raw.image_path || def.image_path,
            variants:
              Array.isArray(raw.variants) && raw.variants.length > 0
                ? raw.variants
                : def.variants,
          }
        : { ...raw };

      const existing = byCanonical.get(cKey);
      if (!existing || rowRichnessScore(mergedRow) > rowRichnessScore(existing.row)) {
        byCanonical.set(cKey, { row: mergedRow });
      }
    }

    // Ensure all 5 canonical defaults exist if settings missed any core item
    if (baseRows.length === 0) {
      for (const def of DEFAULT_PRODUCT_CATALOG) {
        const cKey = getCanonicalProductKey(def.name, def.id);
        if (!byCanonical.has(cKey)) byCanonical.set(cKey, { row: def });
      }
    }

    // Link active public.products without creating duplicate Niqab/Hijab/Abaya rows
    for (const p of products) {
      if (p.active === false) continue;
      const pNameNorm = normalizeMatchKey(p.name);
      const pCanon = getCanonicalProductKey(p.name);

      // Find exact product_id match first, then canonical key, then normalized name
      let matchedEntry: { row: ProductCatalogSpec; linkedProduct?: Product } | undefined;
      for (const entry of byCanonical.values()) {
        if (entry.row.product_id === p.id) {
          matchedEntry = entry;
          break;
        }
      }
      if (!matchedEntry) matchedEntry = byCanonical.get(pCanon);
      if (!matchedEntry) {
        for (const entry of byCanonical.values()) {
          if (normalizeMatchKey(entry.row.name) === pNameNorm) {
            matchedEntry = entry;
            break;
          }
        }
      }

      if (matchedEntry) {
        matchedEntry.linkedProduct = p;
        matchedEntry.row = {
          ...matchedEntry.row,
          product_id: matchedEntry.row.product_id || p.id,
          price: isPlaceholder(matchedEntry.row.price)
            ? String(p.price || 0)
            : matchedEntry.row.price,
        };
      } else {
        byCanonical.set(pCanon || `prod-${p.id}`, {
          row: {
            id: `prod-${p.id}`,
            product_id: p.id,
            sku: undefined,
            name: p.name,
            price: String(p.price || 0),
            sizes: (p.sizes || []).join(', ') || 'Free',
            colors: (p.variants || []).join(', ') || '-',
            fabric: '-',
            features: '-',
            image_path: p.image_path || null,
          },
          linkedProduct: p,
        });
      }
    }

    // Sort cleanly by category order: Niqab → Hijab → Abaya → Other
    const catOrder: Record<string, number> = { niqab: 1, hijab: 2, abaya: 3, other: 4 };
    const entries = Array.from(byCanonical.entries()).sort(([ak, av], [bk, bv]) => {
      const aCat = detectCategory(av.row.name).key;
      const bCat = detectCategory(bv.row.name).key;
      if (catOrder[aCat] !== catOrder[bCat]) return catOrder[aCat] - catOrder[bCat];
      const aCore = CORE_SKU_BY_CANONICAL[ak]?.sku || 'ZZZ';
      const bCore = CORE_SKU_BY_CANONICAL[bk]?.sku || 'ZZZ';
      return aCore.localeCompare(bCore);
    });

    // Assign deterministic per-category sequential SKU codes
    const usedSkus = new Set<string>();
    const catCounters: Record<string, number> = { niqab: 3, hijab: 1, abaya: 1, other: 0 };

    return entries.map(([cKey, { row, linkedProduct }]) => {
      const cat = detectCategory(row.name);
      const core = CORE_SKU_BY_CANONICAL[cKey];
      let displaySku = '';

      if (core?.sku) {
        displaySku = core.sku;
      } else if (row.sku && row.sku.trim() && !/^SV-(PRD|SN|\d+$)/i.test(row.sku.trim())) {
        displaySku = row.sku.trim().toUpperCase();
      } else {
        const prefix =
          cat.key === 'niqab'
            ? 'NIQ'
            : cat.key === 'hijab'
              ? 'HIJ'
              : cat.key === 'abaya'
                ? 'ABA'
                : 'PRD';
        catCounters[cat.key] = (catCounters[cat.key] || 0) + 1;
        displaySku = `SV-${prefix}-${String(catCounters[cat.key]).padStart(2, '0')}`;
      }

      // Guarantee zero colliding SKUs
      if (usedSkus.has(displaySku)) {
        const prefix = displaySku.replace(/-\d+$/, '');
        let n = 2;
        while (usedSkus.has(`${prefix}-${String(n).padStart(2, '0')}`)) n += 1;
        displaySku = `${prefix}-${String(n).padStart(2, '0')}`;
      }
      usedSkus.add(displaySku);

      const cleanColors = String(row.colors || '').includes('নিচে বিস্তারিত')
        ? '১০টি কালার (Jet Black থেকে Burgundy)'
        : row.colors;

      return {
        ...row,
        colors: cleanColors,
        sku: displaySku,
        displaySku,
        resolvedImage: resolveCatalogImageUrl(row, cKey, linkedProduct),
        linkedProduct,
        category: cat.key,
        categoryLabelBn: cat.bn,
        categoryLabelEn: cat.en,
      };
    });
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
      return [
        r.displaySku,
        r.name,
        r.price,
        r.sizes,
        r.colors,
        r.fabric,
        r.features,
        (r.variants || []).join(' '),
      ]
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

  useEffect(() => {
    setLightboxDims(null);
  }, [lightboxId]);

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
              sku: row.displaySku,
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

  /**
   * Renders a crisp offscreen desktop-width HD editorial poster (fixed designer layout,
   * never squished to phone width) for ANY category or single product card.
   */
  const exportStyledCatalogPng = async (params: {
    targetRows: EnrichedCatalogRow[];
    subtitle: string;
    fileName: string;
    preferShare: boolean;
    key: string;
  }) => {
    if (params.targetRows.length === 0) return;
    setDownloadingId(params.key);
    let host: HTMLDivElement | null = null;
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const count = params.targetRows.length;
      const cols = count === 1 ? 1 : count === 2 ? 2 : 3;
      const widthPx = cols === 1 ? 560 : cols === 2 ? 900 : 1220;

      // Pre-convert images + official logo + soft watermark to data URLs so html2canvas renders razor sharp
      const [logoDarkDataUrl, wmSoftDataUrl, prepared] = await Promise.all([
        urlToDataUrl(LOGO_DARK_URL).catch(() => LOGO_DARK_URL),
        watermarkEnabled && cols === 1
          ? urlToDataUrl(WATERMARK_SOFT_URL).catch(() => WATERMARK_SOFT_URL)
          : Promise.resolve(''),
        Promise.all(
          params.targetRows.map(async (r) => {
            let src = '';
            let aspect = 668 / 522;
            if (r.resolvedImage) {
              try {
                src = r.resolvedImage.startsWith('data:')
                  ? r.resolvedImage
                  : await urlToDataUrl(r.resolvedImage);
                aspect = await getNaturalAspect(src);
              } catch {
                src = r.resolvedImage;
              }
            }
            return { ...r, dataSrc: src, aspect };
          }),
        ),
      ]);

      host = document.createElement('div');
      host.style.position = 'relative';
      host.style.overflow = 'hidden';
      host.style.width = `${widthPx}px`;
      host.style.background = '#FAF8F4';
      host.style.padding = cols === 1 ? '34px 28px 28px' : '48px 36px 34px';
      host.style.boxSizing = 'border-box';
      host.style.fontFamily = "'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      host.style.color = '#1A1916';

      const wrapper = document.createElement('div');
      wrapper.style.position = 'fixed';
      wrapper.style.left = '-9999px';
      wrapper.style.top = '0';
      wrapper.appendChild(host);

      const cardsHtml = prepared
        .map((r) => {
          const nearCard = isAspectNearCard(r.aspect);
          const pickedVar = selectedVariants[r.id];
          const varList = pickedVar ? pickedVar : r.variants?.join(' · ') || '';
          const imageHtml = r.dataSrc
            ? nearCard
              ? `<img src="${r.dataSrc}" style="width:100%;height:100%;object-fit:cover;object-position:center;display:block;" alt="${escapeHtml(r.name)}" />`
              : `<img src="${r.dataSrc}" style="max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;display:block;" alt="${escapeHtml(r.name)}" />`
            : `<img src="${logoDarkDataUrl}" style="width:55%;height:auto;opacity:0.7;display:block;" alt="${escapeHtml(companyName)}" />`;
          return `
          <div style="position:relative;z-index:2;background:#FFFFFF;border:1px solid #E5DDD0;border-radius:18px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 4px 16px rgba(20,19,17,0.04);">
            <div style="position:relative;width:100%;aspect-ratio:668/522;background:#F3EFE8;overflow:hidden;display:flex;align-items:center;justify-content:center;">
              ${imageHtml}
              ${
                cols === 1 && watermarkEnabled && wmSoftDataUrl && r.dataSrc
                  ? `<img src="${wmSoftDataUrl}" alt="" style="position:absolute;z-index:2;left:50%;top:50%;width:42%;height:auto;transform:translate(-50%,-50%) rotate(-12deg);opacity:0.24;pointer-events:none;" />`
                  : ''
              }
            </div>
            <div style="padding:18px 20px 20px;display:flex;flex-direction:column;gap:10px;flex:1;">
              <div>
                <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;letter-spacing:0.08em;color:#7C756A;margin-bottom:4px;">
                  ${escapeHtml(r.displaySku)} · ${escapeHtml(lang === 'bn' ? r.categoryLabelBn : r.categoryLabelEn)}
                </div>
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;">
                  <div style="font-size:17px;font-weight:700;color:#181715;line-height:1.3;">${escapeHtml(r.name)}</div>
                  <div style="font-size:21px;font-weight:800;color:#144530;white-space:nowrap;">৳${escapeHtml(r.price)}</div>
                </div>
              </div>
              <div style="border-top:1px solid #EFE9DF;padding-top:10px;display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:#3E3A33;">
                <div style="display:flex;justify-content:space-between;gap:12px;">
                  <span style="color:#7C756A;">${lang === 'bn' ? 'সাইজ' : 'Sizes'}</span>
                  <span style="font-weight:600;text-align:right;">${escapeHtml(r.sizes)}</span>
                </div>
                <div style="display:flex;justify-content:space-between;gap:12px;">
                  <span style="color:#7C756A;">${lang === 'bn' ? 'কালার' : 'Color'}</span>
                  <span style="font-weight:500;text-align:right;">${escapeHtml(r.colors)}</span>
                </div>
                ${
                  varList
                    ? `<div style="display:flex;justify-content:space-between;gap:12px;">
                        <span style="color:#7C756A;">${lang === 'bn' ? 'ভেরিয়েন্ট' : 'Variants'}</span>
                        <span style="font-weight:600;color:#144530;text-align:right;">${escapeHtml(varList)}</span>
                      </div>`
                    : ''
                }
                <div style="display:flex;justify-content:space-between;gap:12px;">
                  <span style="color:#7C756A;">${lang === 'bn' ? 'ফেব্রিক' : 'Fabric'}</span>
                  <span style="font-weight:500;text-align:right;">${escapeHtml(r.fabric)}</span>
                </div>
              </div>
              <div style="font-size:12px;color:#635D54;line-height:1.55;margin-top:2px;">
                ${escapeHtml(r.features)}
              </div>
            </div>
          </div>
        `;
        })
        .join('');

      const cleanSubtitle = params.subtitle.trim();
      host.innerHTML = `
        <div style="position:relative;z-index:2;text-align:center;margin-bottom:${cols === 1 ? '22px' : '32px'};">
          <img src="${logoDarkDataUrl}" alt="${escapeHtml(companyName)} — ${BRAND_SLOGAN}" style="height:${cols === 1 ? '88px' : '116px'};width:auto;margin:0 auto;display:block;" />
          ${
            cleanSubtitle
              ? `<div style="margin-top:10px;display:flex;align-items:center;justify-content:center;gap:12px;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#6E675C;">
                  <span style="display:inline-block;width:32px;height:1px;background:#D6CEC0;"></span>
                  <span>${escapeHtml(cleanSubtitle)}</span>
                  <span style="display:inline-block;width:32px;height:1px;background:#D6CEC0;"></span>
                </div>`
              : ''
          }
        </div>
        <div style="position:relative;z-index:2;display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:20px;align-items:stretch;">
          ${cardsHtml}
        </div>
        <div style="position:relative;z-index:2;text-align:center;margin-top:${cols === 1 ? '18px' : '28px'};font-size:11.5px;color:#7C756A;">
          ${companyPhone ? `${escapeHtml(companyPhone)} · ` : ''}${escapeHtml(companyAddress)}
        </div>
        ${
          cols > 1 && watermarkEnabled
            ? `<img src="${logoDarkDataUrl}" alt="" style="position:absolute;left:50%;top:54%;width:66%;height:auto;transform:translate(-50%,-50%) rotate(-14deg);opacity:0.08;pointer-events:none;z-index:3;" />`
            : ''
        }
      `;

      // Replace host reference so finally block removes the outer wrapper cleanly
      document.body.appendChild(wrapper);
      const captureNode = host;
      host = wrapper;

      await waitForImagesDecoded(captureNode);

      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(captureNode, {
        scale: cols === 1 ? 2.6 : 2.1,
        backgroundColor: '#FAF8F4',
        useCORS: true,
        allowTaint: false,
        logging: false,
      });

      const dataUrl = canvas.toDataURL('image/png', 1.0);
      const result = await saveOrShareDataUrl({
        dataUrl,
        fileName: params.fileName,
        mimeType: 'image/png',
        shareTitle: params.fileName.replace(/\.png$/i, ''),
        preferShare: params.preferShare,
      });

      triggerHaptic('success');
      showToast(
        result === 'shared'
          ? lang === 'bn'
            ? 'HD ক্যাটালগ ছবি শেয়ারের জন্য প্রস্তুত'
            : 'HD catalog ready to share'
          : lang === 'bn'
            ? `${params.fileName} ডাউনলোড হয়েছে`
            : `Downloaded ${params.fileName}`,
      );
    } catch (err) {
      showToast((err as Error)?.message || 'Export failed', { variant: 'error' });
    } finally {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      setDownloadingId(null);
    }
  };

  const handleDownloadCategory = (cat: CategoryKey) => {
    const list = cat === 'all' ? rows : rows.filter((r) => r.category === cat);
    if (list.length === 0) {
      showToast(lang === 'bn' ? 'এই ক্যাটাগরিতে কোনো প্রোডাক্ট নেই' : 'No products in category', {
        variant: 'info',
      });
      return;
    }
    const meta = CATEGORY_META[cat];
    void exportStyledCatalogPng({
      targetRows: list,
      subtitle: meta.collectionTitle,
      fileName: `SheVeils-${meta.fileSlug}-Catalog.png`,
      preferShare: false,
      key: `cat-${cat}`,
    });
  };

  const handleDownloadRawPhoto = async (
    url: string,
    fileName: string,
    preferShare: boolean,
    key: string,
    applyWatermark = false,
  ) => {
    setDownloadingId(key);
    try {
      const dataUrl =
        applyWatermark && watermarkEnabled
          ? await bakeWatermarkOntoImage(url)
          : await urlToDataUrl(url);
      const mimeType =
        applyWatermark && watermarkEnabled
          ? 'image/png'
          : url.toLowerCase().endsWith('.webp')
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
            ? 'ওয়াটারমার্কযুক্ত HD ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Watermarked HD photo ready to share'
          : lang === 'bn'
            ? `${fileName} ডাউনলোড হয়েছে`
            : `Downloaded ${fileName}`,
      );
    } catch {
      showToast(lang === 'bn' ? 'ছবি ডাউনলোড করা যায়নি' : 'Failed to download image', {
        variant: 'error',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const exportLightboxCardPng = async (
    row: EnrichedCatalogRow,
    preferShare: boolean,
    key: string,
  ) => {
    if (!row.resolvedImage) return;
    setDownloadingId(key);
    try {
      if (document.fonts?.ready) await document.fonts.ready;

      const [photoSrc, wmSoftSrc] = await Promise.all([
        row.resolvedImage.startsWith('data:')
          ? Promise.resolve(row.resolvedImage)
          : urlToDataUrl(row.resolvedImage).catch(() => row.resolvedImage!),
        watermarkEnabled
          ? urlToDataUrl(WATERMARK_SOFT_URL).catch(() => WATERMARK_SOFT_URL)
          : Promise.resolve(''),
      ]);

      const [photoImg, wmImg] = await Promise.all([
        loadImage(photoSrc),
        wmSoftSrc ? loadImage(wmSoftSrc).catch(() => null) : Promise.resolve(null),
      ]);

      const natW = photoImg.naturalWidth || photoImg.width || 1336;
      const natH = photoImg.naturalHeight || photoImg.height || 1040;

      // Render directly at high native HD resolution (up to 2400px, zero html2canvas CSS blur)
      const canvasW = Math.max(1440, Math.min(2400, Math.round(natW)));
      const s = canvasW / 720;
      const fontFamily =
        "'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      const monoFamily =
        "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

      const categoryLabel = lang === 'bn' ? row.categoryLabelBn : row.categoryLabelEn;
      const sizeLabel = lang === 'bn' ? 'সাইজ:' : 'Sizes:';
      const colorLabel = lang === 'bn' ? 'কালার:' : 'Color:';
      const fabricLabel = lang === 'bn' ? 'ফেব্রিক:' : 'Fabric:';
      const fileName = `${row.displaySku}-${row.name.replace(/\s+/g, '_')}.png`;

      const measureCanvas = document.createElement('canvas');
      const mctx = measureCanvas.getContext('2d');
      if (!mctx) throw new Error('Canvas not supported');

      const wrapPlainText = (
        ctx: CanvasRenderingContext2D,
        text: string,
        maxWidth: number,
        font: string,
      ): string[] => {
        ctx.font = font;
        const clean = String(text || '').trim();
        if (!clean) return [];
        const words = clean.split(/\s+/);
        const lines: string[] = [];
        let current = '';
        for (const word of words) {
          const candidate = current ? `${current} ${word}` : word;
          if (ctx.measureText(candidate).width <= maxWidth) {
            current = candidate;
          } else {
            if (current) lines.push(current);
            current = word;
          }
        }
        if (current) lines.push(current);
        return lines;
      };

      type SpecToken = { text: string; bold: boolean; color: string };
      const buildSpecLines = (
        ctx: CanvasRenderingContext2D,
        segments: { label: string; value: string }[],
        maxWidth: number,
        fontSize: number,
      ): SpecToken[][] => {
        const regularFont = `400 ${fontSize}px ${fontFamily}`;
        const boldFont = `700 ${fontSize}px ${fontFamily}`;
        const tokens: SpecToken[] = [];

        segments.forEach((seg, idx) => {
          if (idx > 0) {
            tokens.push({ text: ' · ', bold: false, color: '#9E9689' });
          }
          tokens.push({ text: `${seg.label} `, bold: true, color: '#1A1916' });
          const valWords = String(seg.value || '').trim().split(/\s+/).filter(Boolean);
          valWords.forEach((w, wi) => {
            tokens.push({
              text: wi < valWords.length - 1 ? `${w} ` : w,
              bold: false,
              color: '#5C564D',
            });
          });
        });

        const lines: SpecToken[][] = [];
        let line: SpecToken[] = [];
        let lineW = 0;

        for (const tok of tokens) {
          ctx.font = tok.bold ? boldFont : regularFont;
          const tw = ctx.measureText(tok.text).width;
          if (line.length > 0 && lineW + tw > maxWidth) {
            lines.push(line);
            const trimmed = tok.text.replace(/^\s*·?\s*/, '');
            if (!trimmed) {
              line = [];
              lineW = 0;
              continue;
            }
            const newTok = { ...tok, text: trimmed };
            line = [newTok];
            lineW = ctx.measureText(newTok.text).width;
          } else {
            line.push(tok);
            lineW += tw;
          }
        }
        if (line.length > 0) lines.push(line);
        return lines;
      };

      const padX = Math.round(24 * s);
      const innerW = canvasW - padX * 2;

      // Header measurements
      const skuFont = `600 ${Math.round(13 * s)}px ${monoFamily}`;
      const nameFont = `700 ${Math.round(21 * s)}px ${fontFamily}`;
      const priceFont = `800 ${Math.round(28 * s)}px ${fontFamily}`;
      const priceText = `৳${row.price}`;
      mctx.font = priceFont;
      const priceW = mctx.measureText(priceText).width;
      const nameMaxW = Math.max(200 * s, innerW - priceW - 20 * s);
      const nameLines = wrapPlainText(mctx, row.name, nameMaxW, nameFont);
      const nameLineH = Math.round(27 * s);
      const skuLineH = Math.round(18 * s);
      const headerPadY = Math.round(17 * s);
      const headerH =
        headerPadY * 2 + skuLineH + Math.round(3 * s) + nameLines.length * nameLineH;

      // Full-bleed edge-to-edge photo (zero padding on any side)
      const photoH = Math.round(canvasW * (natH / natW));

      // Footer measurements (specs + optional variants + balanced description filling the button-row area)
      const pickedVariant = selectedVariants[row.id];
      const variantText = pickedVariant
        ? pickedVariant
        : row.variants && row.variants.length > 0
          ? row.variants.join(' · ')
          : '';
      const specSegments: { label: string; value: string }[] = [
        { label: sizeLabel, value: row.sizes },
        { label: colorLabel, value: row.colors },
        { label: fabricLabel, value: row.fabric },
      ];
      if (variantText) {
        specSegments.push({
          label: lang === 'bn' ? 'ভেরিয়েন্ট:' : 'Variants:',
          value: variantText,
        });
      }

      const specFontSize = Math.round(13.5 * s);
      const specLines = buildSpecLines(mctx, specSegments, innerW, specFontSize);
      const specLineH = Math.round(21 * s);

      const descText = String(row.features || '').trim() || BRAND_SLOGAN;
      const descFontSize = Math.round(13.5 * s);
      const descFont = `400 ${descFontSize}px ${fontFamily}`;
      const descLines = wrapPlainText(mctx, descText, innerW, descFont);
      const descLineH = Math.round(21 * s);

      const footerPadTop = Math.round(16 * s);
      const footerPadBottom = Math.round(18 * s);
      const dividerGapTop = Math.round(12 * s);
      const dividerGapBottom = Math.round(12 * s);
      // Guarantee generous balanced space matching the on-screen action button bar
      const descBlockH = Math.max(Math.round(36 * s), descLines.length * descLineH);
      const footerH =
        footerPadTop +
        specLines.length * specLineH +
        dividerGapTop +
        dividerGapBottom +
        descBlockH +
        footerPadBottom;

      const totalH = headerH + photoH + footerH;
      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = totalH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // White card base
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvasW, totalH);

      // 1. Top Header
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#7C756A';
      ctx.font = skuFont;
      ctx.fillText(`${row.displaySku} · ${categoryLabel}`, padX, headerPadY);

      ctx.fillStyle = '#181715';
      ctx.font = nameFont;
      let ny = headerPadY + skuLineH + Math.round(3 * s);
      for (const line of nameLines) {
        ctx.fillText(line, padX, ny);
        ny += nameLineH;
      }

      ctx.fillStyle = '#144530';
      ctx.font = priceFont;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(priceText, canvasW - padX, headerH / 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      // Crisp 1px header hairline
      ctx.fillStyle = '#E5DDD0';
      ctx.fillRect(0, headerH - Math.max(1, Math.round(s)), canvasW, Math.max(1, Math.round(s)));

      // 2. Full-bleed edge-to-edge HD Photo
      ctx.drawImage(photoImg, 0, headerH, canvasW, photoH);

      // Single soft centered watermark (only when enabled)
      if (watermarkEnabled && wmImg) {
        const wmRatio = (wmImg.naturalHeight || 1) / (wmImg.naturalWidth || 1);
        const wmW = canvasW * 0.42;
        const wmH = wmW * wmRatio;
        ctx.save();
        ctx.translate(canvasW / 2, headerH + photoH / 2);
        ctx.rotate((-12 * Math.PI) / 180);
        ctx.globalAlpha = 0.24;
        ctx.drawImage(wmImg, -wmW / 2, -wmH / 2, wmW, wmH);
        ctx.restore();
      }

      // 3. Bottom Footer
      const footerTop = headerH + photoH;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, footerTop, canvasW, footerH);

      // Crisp 1px footer hairline
      ctx.fillStyle = '#E5DDD0';
      ctx.fillRect(0, footerTop, canvasW, Math.max(1, Math.round(s)));

      // Specs line (rich bold labels + muted values)
      let sy = footerTop + footerPadTop;
      const regularSpecFont = `400 ${specFontSize}px ${fontFamily}`;
      const boldSpecFont = `700 ${specFontSize}px ${fontFamily}`;
      for (const tokens of specLines) {
        let sx = padX;
        for (const tok of tokens) {
          ctx.font = tok.bold ? boldSpecFont : regularSpecFont;
          ctx.fillStyle = tok.color;
          ctx.fillText(tok.text, sx, sy);
          sx += ctx.measureText(tok.text).width;
        }
        sy += specLineH;
      }

      // Subtle inner divider matching the button-row separator in the modal
      const divY = sy + dividerGapTop;
      ctx.fillStyle = '#EFEAE0';
      ctx.fillRect(padX, divY, innerW, Math.max(1, Math.round(s)));

      // Description filling the button-row area
      const descAreaTop = divY + dividerGapBottom;
      const actualDescTextH = descLines.length * descLineH;
      let dy = descAreaTop + Math.max(0, Math.round((descBlockH - actualDescTextH) / 2));
      ctx.font = descFont;
      ctx.fillStyle = '#4B463F';
      for (const line of descLines) {
        ctx.fillText(line, padX, dy);
        dy += descLineH;
      }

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
            ? 'ডিজাইনসহ HD ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Framed HD photo ready to share'
          : lang === 'bn'
            ? `${fileName} ডাউনলোড হয়েছে`
            : `Downloaded ${fileName}`,
      );
    } catch (err) {
      showToast(
        (err as Error)?.message ||
          (lang === 'bn' ? 'ছবি ডাউনলোড করা যায়নি' : 'Failed to download image'),
        { variant: 'error' },
      );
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
    setFormVariants('');
    setFormImagePath(null);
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
    setFormVariants((row.variants || []).join(', '));
    setFormImagePath(row.image_path || null);
  };

  const handleUploadModalPhoto = async (file: File) => {
    if (!isOwner || !editingRow || !file) return;
    setModalUploading(true);
    try {
      const targetId = editingRow.product_id || editingRow.id;
      const uploadedPath = await uploadCatalogPhotoHD(targetId, file);
      setFormImagePath(uploadedPath);
      setEditingRow((prev) => (prev ? { ...prev, image_path: uploadedPath } : prev));
      setLowResIds((prev) => ({ ...prev, [editingRow.id]: false }));
      if (editingRow.product_id) {
        await supabase
          .from('products')
          .update({ image_path: uploadedPath })
          .eq('id', editingRow.product_id);
        await qc.invalidateQueries({ queryKey: ['products'] });
      }
      showToast(
        lang === 'bn'
          ? 'HD ছবি আপলোড হয়েছে — সেভ চাপুন'
          : 'HD photo uploaded — tap Save to apply',
      );
    } catch (err) {
      showToast((err as Error)?.message || 'Upload failed', { variant: 'error' });
    } finally {
      setModalUploading(false);
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow || !formName.trim() || saving) return;

    const parsedVariants = formVariants
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);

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
      image_path: formImagePath || editingRow.image_path || null,
      variants: parsedVariants.length > 0 ? parsedVariants : undefined,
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

  const handleCopyRow = async (row: EnrichedCatalogRow) => {
    const picked = selectedVariants[row.id];
    const text = `[${row.displaySku}] ${formatCatalogRowForCopy(row, lang, picked)}`;
    const ok = await copyTextNativeOrWeb(text);
    if (ok) {
      triggerHaptic('light');
      setCopiedId(row.id);
      showToast(
        picked
          ? lang === 'bn'
            ? `${picked} সহ কপি হয়েছে`
            : `Copied with ${picked}`
          : t('copied'),
      );
      setTimeout(() => setCopiedId((cur) => (cur === row.id ? null : cur)), 1400);
    }
  };

  const handleCopyCode = async (sku: string) => {
    const ok = await copyTextNativeOrWeb(sku);
    if (ok) {
      triggerHaptic('light');
      showToast(lang === 'bn' ? `কোড ${sku} কপি হয়েছে` : `Copied ${sku}`);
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

  const activeCategoryMeta = CATEGORY_META[category];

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
                ? `${rows.length}টি ইউনিক আইটেম · প্রতিটি প্রোডাক্ট ও ক্যাটাগরি আলাদা ডাউনলোডযোগ্য`
                : `${rows.length} unique items · Download individually or by category`}
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[var(--surface-2)] p-0.5 border border-[var(--border-subtle)] shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`h-8 px-3 rounded-[10px] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === 'cards'
                  ? 'bg-[var(--surface)] text-[#144530] dark:text-emerald-400 shadow-xs'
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
                  ? 'bg-[var(--surface)] text-[#144530] dark:text-emerald-400 shadow-xs'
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
                  ? 'কোড (SV-NIQ-01), নাম, সাইজ বা ফেব্রিক খুঁজুন...'
                  : 'Search code (SV-NIQ-01), name, size, fabric...'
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
            {(['all', 'niqab', 'hijab', 'abaya'] as CategoryKey[]).map((key) => {
              const active = category === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategory(key)}
                  className={`h-7 px-3 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer tabular-nums transition-colors ${
                    active
                      ? 'bg-[#144530] text-white shadow-xs'
                      : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                  }`}
                >
                  {lang === 'bn' ? CATEGORY_META[key].bn : CATEGORY_META[key].en}
                  <span className="ml-1 opacity-75">{categoryCounts[key]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dedicated 1-Tap Category Download Strip */}
        <div
          data-no-swipe="true"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5"
        >
          <button
            type="button"
            disabled={downloadingId !== null}
            onClick={() => handleDownloadCategory('all')}
            className="h-8 px-3 rounded-xl bg-[#144530] hover:bg-[#0f3625] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {downloadingId === 'cat-all' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{lang === 'bn' ? 'সবগুলো একসাথে' : 'All Catalog PNG'}</span>
          </button>

          {(['niqab', 'hijab', 'abaya'] as CategoryKey[]).map((cat) => {
            if (categoryCounts[cat] === 0) return null;
            const meta = CATEGORY_META[cat];
            const busy = downloadingId === `cat-${cat}`;
            return (
              <button
                key={cat}
                type="button"
                disabled={downloadingId !== null}
                onClick={() => handleDownloadCategory(cat)}
                className="h-8 px-2.5 rounded-xl border border-[#144530]/25 bg-[#144530]/8 hover:bg-[#144530]/14 text-[#144530] dark:text-emerald-300 dark:border-emerald-500/30 dark:bg-emerald-500/10 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {busy ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                <span>
                  {lang === 'bn'
                    ? `${meta.bn} (${categoryCounts[cat]})`
                    : `${meta.en} (${categoryCounts[cat]})`}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setWatermarkEnabled((v) => !v)}
            className={`h-8 px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
              watermarkEnabled
                ? 'border-[#144530]/35 bg-[#144530]/10 text-[#144530] dark:border-emerald-500/35 dark:bg-emerald-500/12 dark:text-emerald-300'
                : 'border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-soft)]'
            }`}
          >
            <Check className={`w-3 h-3 ${watermarkEnabled ? 'opacity-100' : 'opacity-30'}`} />
            <span>
              {watermarkEnabled
                ? lang === 'bn'
                  ? 'ওয়াটারমার্ক চালু'
                  : 'Watermark On'
                : lang === 'bn'
                  ? 'ওয়াটারমার্ক বন্ধ'
                  : 'Watermark Off'}
            </span>
          </button>

          <button
            type="button"
            disabled={downloadingId !== null}
            onClick={() =>
              void handleDownloadRawPhoto(
                ATTACHED_CATALOG_IMAGE,
                'SheVeils-Original-2K-Catalog.png',
                false,
                'original',
                true,
              )
            }
            className="h-8 px-2.5 rounded-xl glass-sub text-[var(--text)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {downloadingId === 'original' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Download className="w-3 h-3 text-[var(--primary)]" />
            )}
            <span>{lang === 'bn' ? 'মূল ২K' : 'Original 2K'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyAll}
            className="h-8 px-2.5 rounded-xl glass-sub text-[var(--text)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Copy className="w-3 h-3 text-[var(--primary)]" />
            <span>{lang === 'bn' ? 'টেক্সট কপি' : 'Copy Text'}</span>
          </button>

          {isOwner && (
            <>
              <button
                type="button"
                onClick={openCreateModal}
                className="h-8 px-2.5 rounded-xl bg-[var(--primary)] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ml-auto"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'নতুন' : 'Add'}</span>
              </button>
              <button
                type="button"
                onClick={handleResetDefault}
                disabled={saving}
                title={lang === 'bn' ? 'ডিফল্ট তালিকা ফিরিয়ে আনুন' : 'Reset to default'}
                className="h-8 w-8 rounded-xl glass-sub text-[var(--text-soft)] hover:text-[var(--text)] inline-flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mode 1: Luxury Modest Fashion Editorial Lookbook */}
      {viewMode === 'cards' ? (
        <div className="rounded-2xl border border-[#E5DDD0] bg-[#FAF8F4] px-4 py-6 sm:px-7 sm:py-8 space-y-6 text-[#1A1916]">
          {/* Official Brand Logo & Slogan Masthead (Enlarged, Clean) */}
          <div className="text-center space-y-2.5">
            <img
              src={LOGO_DARK_URL}
              alt={`${companyName} — ${BRAND_SLOGAN}`}
              className="h-20 sm:h-[98px] w-auto mx-auto object-contain select-none"
            />
            {category !== 'all' && activeCategoryMeta.collectionTitle && (
              <div className="flex items-center justify-center gap-3 text-[10.5px] font-medium tracking-[0.18em] uppercase text-[#6E675C]">
                <span className="h-px w-8 bg-[#D8D0C2]" aria-hidden="true" />
                <span>{activeCategoryMeta.collectionTitle}</span>
                <span className="h-px w-8 bg-[#D8D0C2]" aria-hidden="true" />
              </div>
            )}
          </div>

          {filteredRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#6E675C]">
              {lang === 'bn' ? 'এই ক্যাটাগরিতে কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No matching products'}
            </div>
          ) : (
            <div
              className={`grid gap-5 items-stretch ${
                filteredRows.length === 1
                  ? 'grid-cols-1 max-w-md mx-auto'
                  : filteredRows.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2 max-w-3xl mx-auto'
                    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {filteredRows.map((row) => {
                const isCopied = copiedId === row.id;
                const isUploading = uploadingId === row.id;
                const isLowRes = Boolean(lowResIds[row.id]);
                const busyDownload = downloadingId === `dl-${row.id}`;
                const busyShare = downloadingId === `sh-${row.id}`;

                return (
                  <article
                    key={row.id}
                    ref={(el) => {
                      cardRefs.current[row.id] = el;
                    }}
                    className="group rounded-2xl bg-white border border-[#E5DDD0] overflow-hidden flex flex-col transition-transform duration-200 ease-out hover:-translate-y-0.5 shadow-[0_3px_14px_rgba(20,19,17,0.04)]"
                  >
                    {/* Native Aspect Ratio HD Photo Stage */}
                    <div
                      onClick={() => {
                        if (row.resolvedImage) {
                          triggerHaptic('light');
                          setLightboxId(row.id);
                        }
                      }}
                      className={`relative w-full aspect-[668/522] bg-[#F3EFE8] overflow-hidden flex items-center justify-center ${
                        row.resolvedImage ? 'cursor-zoom-in' : ''
                      }`}
                    >
                      {row.resolvedImage ? (
                        (() => {
                          const nearCard = isAspectNearCard(aspectById[row.id]);
                          return (
                            <>
                              {!nearCard && (
                                <img
                                  src={row.resolvedImage}
                                  alt=""
                                  aria-hidden="true"
                                  className="absolute inset-0 w-full h-full object-cover blur-xl scale-115 opacity-35 pointer-events-none select-none"
                                />
                              )}
                              <img
                                src={row.resolvedImage}
                                crossOrigin="anonymous"
                                referrerPolicy="no-referrer"
                                alt={row.name}
                                onLoad={(e) => {
                                  const img = e.currentTarget;
                                  const nw = img.naturalWidth;
                                  const nh = img.naturalHeight;
                                  const low = nw > 0 && nw < 450;
                                  setLowResIds((prev) =>
                                    prev[row.id] === low ? prev : { ...prev, [row.id]: low },
                                  );
                                  if (nw > 0 && nh > 0) {
                                    const r = nw / nh;
                                    setAspectById((prev) =>
                                      prev[row.id] && Math.abs(prev[row.id] - r) < 0.01
                                        ? prev
                                        : { ...prev, [row.id]: r },
                                    );
                                  }
                                }}
                                className={
                                  nearCard
                                    ? 'relative z-[1] w-full h-full object-cover object-center transition-transform duration-300 ease-out group-hover:scale-[1.02]'
                                    : 'relative z-[1] max-w-full max-h-full w-auto h-auto object-contain transition-transform duration-300 ease-out group-hover:scale-[1.02]'
                                }
                              />
                            </>
                          );
                        })()
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-5 text-center space-y-1 bg-gradient-to-br from-[#F6F2EA] to-[#ECE6DA]">
                          <img
                            src={LOGO_DARK_URL}
                            alt={`${companyName} — ${BRAND_SLOGAN}`}
                            className="w-[54%] h-auto opacity-75"
                          />
                          <div className="text-[11px] font-mono text-[#7A7367]">{row.displaySku}</div>
                        </div>
                      )}

                      {row.resolvedImage && (
                        <button
                          type="button"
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

                      {isOwner && (
                        <label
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
                                ? 'HD আপলোড'
                                : 'HD Photo'}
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

                    {/* Refined Editorial Specs */}
                    <div className="p-4 flex-1 flex flex-col gap-2.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#7C756A]">
                          <button
                            type="button"
                            onClick={() => void handleCopyCode(row.displaySku)}
                            title={lang === 'bn' ? 'কোড কপি করুন' : 'Copy code'}
                            className="font-mono font-semibold tracking-wider text-[#5A544B] hover:text-[#144530] cursor-pointer inline-flex items-center gap-1"
                          >
                            <span>{row.displaySku}</span>
                          </button>
                          <span>{lang === 'bn' ? row.categoryLabelBn : row.categoryLabelEn}</span>
                        </div>

                        <div className="flex items-start justify-between gap-2.5">
                          <h4 className="text-[15px] font-bold text-[#181715] leading-snug min-w-0">
                            {row.name}
                          </h4>
                          <div className="text-[18px] font-extrabold text-[#144530] tabular-nums whitespace-nowrap shrink-0">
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
                        {row.variants && row.variants.length > 0 && (
                          <div className="pt-1.5 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#7C756A]">
                              <span>
                                {lang === 'bn'
                                  ? `ভেরিয়েন্ট / ডিজাইন (${row.variants.length}টি)`
                                  : `Variants (${row.variants.length})`}
                              </span>
                              {selectedVariants[row.id] && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedVariants((prev) => {
                                      const next = { ...prev };
                                      delete next[row.id];
                                      return next;
                                    })
                                  }
                                  className="text-[#144530] font-semibold cursor-pointer hover:underline"
                                >
                                  {lang === 'bn' ? 'সব দেখান' : 'Show all'}
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              {row.variants.map((variant) => {
                                const active = selectedVariants[row.id] === variant;
                                return (
                                  <button
                                    key={variant}
                                    type="button"
                                    onClick={() => {
                                      triggerHaptic('light');
                                      setSelectedVariants((prev) => {
                                        if (prev[row.id] === variant) {
                                          const next = { ...prev };
                                          delete next[row.id];
                                          return next;
                                        }
                                        return { ...prev, [row.id]: variant };
                                      });
                                    }}
                                    className={`h-7 px-2 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer truncate ${
                                      active
                                        ? 'bg-[#144530] text-white border-[#144530]'
                                        : 'bg-[#F8F5EF] text-[#3F3B34] border-[#E5DDD0] hover:border-[#144530]/40'
                                    }`}
                                  >
                                    {variant}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      <p className="text-[11.5px] text-[#645E55] leading-relaxed flex-1 m-0">
                        {row.features}
                      </p>

                      {/* Distinct Individual Actions: Download | Share | Copy | Edit */}
                      <div className="flex items-center gap-1.5 pt-2.5 mt-auto border-t border-[#F0EAE0]">
                        <button
                          type="button"
                          disabled={downloadingId !== null}
                          onClick={() =>
                            void exportStyledCatalogPng({
                              targetRows: [row],
                              subtitle: `${row.displaySku} · ${row.categoryLabelEn}`,
                              fileName: `${row.displaySku}-${row.name.replace(/\s+/g, '_')}.png`,
                              preferShare: false,
                              key: `dl-${row.id}`,
                            })
                          }
                          className="flex-1 h-8 px-2.5 rounded-lg bg-[#144530] hover:bg-[#0f3625] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          {busyDownload ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={downloadingId !== null}
                          onClick={() =>
                            void exportStyledCatalogPng({
                              targetRows: [row],
                              subtitle: `${row.displaySku} · ${row.categoryLabelEn}`,
                              fileName: `${row.displaySku}-${row.name.replace(/\s+/g, '_')}.png`,
                              preferShare: true,
                              key: `sh-${row.id}`,
                            })
                          }
                          aria-label={lang === 'bn' ? 'শেয়ার করুন' : 'Share card'}
                          className="h-8 w-8 rounded-lg bg-[#E9F1ED] hover:bg-[#D9E7DF] text-[#144530] inline-flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          {busyShare ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Share2 className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyRow(row)}
                          aria-label={lang === 'bn' ? 'কপি করুন' : 'Copy specs'}
                          className="h-8 px-2.5 rounded-lg bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#1A1916] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {isCopied ? (
                            <Check className="w-3.5 h-3.5 text-[#144530]" />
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

          <div className="text-center pt-1 text-[10.5px] text-[#7C756A]">
            {BRAND_SLOGAN}
            {companyPhone ? ` · ${companyPhone}` : ''} · {companyAddress}
          </div>
        </div>
      ) : (
        /* Mode 2: Smart Table with Crisp Mini Thumbnails & Separate Downloads */
        <div className="glass-card rounded-2xl overflow-hidden">
          {filteredRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-soft)]">
              {lang === 'bn' ? 'কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No matching products'}
            </div>
          ) : (
            <div data-no-swipe="true" className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[11px] font-bold text-[var(--text-soft)]">
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      {lang === 'bn' ? 'প্রোডাক্ট ও কোড' : 'Product & Code'}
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
                    <th className="py-2.5 px-3 min-w-[200px]">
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
                          <div className="flex items-center gap-2.5 min-w-[220px]">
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
                              {row.variants && row.variants.length > 0 && (
                                <div className="text-[10.5px] font-semibold text-[#144530] dark:text-emerald-400 leading-tight mt-0.5">
                                  {row.variants.join(' · ')}
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleCopyCode(row.displaySku)}
                                className="text-[10.5px] text-[var(--text-soft)] hover:text-[var(--primary)] font-mono cursor-pointer"
                              >
                                {row.displaySku} ·{' '}
                                {lang === 'bn' ? row.categoryLabelBn : row.categoryLabelEn}
                              </button>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-[#144530] dark:text-emerald-400 tabular-nums whitespace-nowrap">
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
                              disabled={downloadingId !== null}
                              onClick={() =>
                                void exportStyledCatalogPng({
                                  targetRows: [row],
                                  subtitle: `${row.displaySku} · ${row.categoryLabelEn}`,
                                  fileName: `${row.displaySku}-${row.name.replace(/\s+/g, '_')}.png`,
                                  preferShare: false,
                                  key: `dl-${row.id}`,
                                })
                              }
                              title={lang === 'bn' ? 'HD কার্ড ডাউনলোড' : 'Download HD card'}
                              className="w-7 h-7 rounded-lg bg-[#144530]/12 text-[#144530] dark:text-emerald-300 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                            >
                              {downloadingId === `dl-${row.id}` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Download className="w-3 h-3" />
                              )}
                            </button>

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
            className="relative w-full max-w-[672px] bg-white text-[#1A1916] rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92dvh]"
          >
            <div className="px-4 py-2.5 border-b border-[#E5DDD0] flex items-center justify-between gap-2 bg-white">
              <div className="min-w-0">
                <div className="text-[11px] font-mono font-semibold text-[#7C756A]">
                  {lightboxRow.displaySku} ·{' '}
                  {lang === 'bn' ? lightboxRow.categoryLabelBn : lightboxRow.categoryLabelEn}
                  {lightboxDims ? ` · ${lightboxDims.w}×${lightboxDims.h} HD` : ''}
                </div>
                <div className="text-sm font-bold text-[#181715] truncate">{lightboxRow.name}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-base font-extrabold text-[#144530] tabular-nums">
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

            <div className="relative bg-white flex-1 min-h-0 flex items-center justify-center overflow-hidden p-0">
              <div className="relative w-full flex items-center justify-center">
                <img
                  src={lightboxRow.resolvedImage}
                  referrerPolicy="no-referrer"
                  alt={lightboxRow.name}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setLightboxDims({ w: img.naturalWidth, h: img.naturalHeight });
                    }
                  }}
                  className="w-full h-auto max-h-[64dvh] object-contain block"
                />
                {watermarkEnabled && (
                  <img
                    src={WATERMARK_SOFT_URL}
                    alt=""
                    aria-hidden="true"
                    className="absolute left-1/2 top-1/2 w-[42%] h-auto -translate-x-1/2 -translate-y-1/2 -rotate-12 opacity-25 pointer-events-none select-none"
                  />
                )}
              </div>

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

            <div className="px-4 py-3 bg-white border-t border-[#E5DDD0] space-y-2.5">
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

              {lightboxRow.variants && lightboxRow.variants.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-[#7C756A] mr-0.5">
                    {lang === 'bn' ? 'ডিজাইন:' : 'Variants:'}
                  </span>
                  {lightboxRow.variants.map((variant) => {
                    const active = selectedVariants[lightboxRow.id] === variant;
                    return (
                      <button
                        key={variant}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setSelectedVariants((prev) => {
                            if (prev[lightboxRow.id] === variant) {
                              const next = { ...prev };
                              delete next[lightboxRow.id];
                              return next;
                            }
                            return { ...prev, [lightboxRow.id]: variant };
                          });
                        }}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#144530] text-white border-[#144530]'
                            : 'bg-[#F8F5EF] text-[#3F3B34] border-[#E5DDD0] hover:border-[#144530]/40'
                        }`}
                      >
                        {variant}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={downloadingId !== null}
                  onClick={() =>
                    void exportLightboxCardPng(lightboxRow, false, `lb-dl-${lightboxRow.id}`)
                  }
                  className="flex-1 min-w-[130px] h-9 px-3 rounded-xl bg-[#144530] hover:bg-[#0f3625] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {downloadingId === `lb-dl-${lightboxRow.id}` ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  disabled={downloadingId !== null}
                  onClick={() =>
                    void exportLightboxCardPng(lightboxRow, true, `lb-sh-${lightboxRow.id}`)
                  }
                  className="h-9 px-3 rounded-xl bg-[#E9F1ED] hover:bg-[#D9E7DF] text-[#144530] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {downloadingId === `lb-sh-${lightboxRow.id}` ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5" />
                  )}
                  <span>{lang === 'bn' ? 'শেয়ার' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyRow(lightboxRow)}
                  className="h-9 px-3 rounded-xl bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#1A1916] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'কপি' : 'Copy'}</span>
                </button>
                {isOwner && (
                  <label className="h-9 px-3 rounded-xl bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#144530] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    {uploadingId === lightboxRow.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" />
                    )}
                    <span>{lang === 'bn' ? 'HD আপলোড' : 'HD Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleUploadCardPhoto(lightboxRow, f);
                      }}
                    />
                  </label>
                )}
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

            {/* Dedicated HD Photo Upload Box */}
            {(() => {
              const modalPreview =
                getMediaUrl(formImagePath || editingRow.image_path || undefined) ||
                rows.find((r) => r.id === editingRow.id)?.resolvedImage ||
                '';
              return (
                <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] flex items-center gap-3">
                  <div className="w-16 h-16 rounded-xl bg-[#F3EFE8] border border-[var(--border)] overflow-hidden flex items-center justify-center shrink-0">
                    {modalPreview ? (
                      <img
                        src={modalPreview}
                        alt={formName || 'Product'}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <ImagePlus className="w-5 h-5 text-[var(--text-muted)]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <label className="h-8 px-3 rounded-lg bg-[#144530] hover:bg-[#0f3625] text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      {modalUploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {modalUploading
                          ? lang === 'bn'
                            ? 'আপলোড হচ্ছে...'
                            : 'Uploading...'
                          : lang === 'bn'
                            ? 'HD ছবি আপলোড করুন'
                            : 'Upload HD Photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={modalUploading}
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void handleUploadModalPhoto(f);
                        }}
                      />
                    </label>
                    <div className="text-[10px] text-[var(--text-soft)] leading-tight">
                      {lang === 'bn'
                        ? 'যেকোনো সাইজের ছবিই সর্বোচ্চ ২৪০০px HD-তে স্বয়ংক্রিয়ভাবে অপ্টিমাইজ হয়ে সেভ হবে'
                        : 'Any photo size auto-optimized to crisp HD (up to 2400px)'}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[var(--text-soft)]">
                  {lang === 'bn' ? 'কোড (SKU)' : 'Code (SKU)'}
                </label>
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
                {lang === 'bn' ? 'ভেরিয়েন্ট / ডিজাইন (কমা দিয়ে লিখুন)' : 'Variants (comma separated)'}
              </label>
              <input
                type="text"
                value={formVariants}
                onChange={(e) => setFormVariants(e.target.value)}
                placeholder="Pookie, Moon, Talwar, Only Corner"
                className="w-full px-3 py-2 rounded-xl glass-input text-xs text-[var(--text)]"
              />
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
