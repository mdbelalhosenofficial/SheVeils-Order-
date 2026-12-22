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
  Move,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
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
import {
  copyTextNativeOrWeb,
  hasNativeMediaBridge,
  isNativeApp,
  saveOrShareDataUrl,
} from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import {
  DEFAULT_PRODUCT_CATALOG,
  formatAllCatalogForCopy,
  formatCatalogRowForCopy,
} from '@/data/defaultCatalogTable';
import {
  CATALOG_BRAND_SLOGAN,
  CATALOG_LOGO_DARK_URL,
  CATALOG_WATERMARK_SOFT_URL,
  DEFAULT_PHOTO_FRAMING,
  DEFAULT_WATERMARK_CONFIG,
  exportCatalogSheetPng,
  exportSingleProductCardPng,
  loadCatalogFramingMap,
  loadWatermarkConfig,
  saveCatalogFramingMap,
  saveWatermarkConfig,
  type ExportableCatalogItem,
  type PhotoFramingConfig,
  type WatermarkConfig,
} from '@/lib/catalogExporter';
import type { AppSettings, Product, ProductCatalogSpec } from '@/types';

const LOCAL_CATALOG_KEY = 'sheveils_catalog_table_v3';
const LOGO_DARK_URL = CATALOG_LOGO_DARK_URL;
const WATERMARK_SOFT_URL = CATALOG_WATERMARK_SOFT_URL;
const BRAND_SLOGAN = CATALOG_BRAND_SLOGAN;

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

const WM_QUICK_POSITIONS: Array<{
  id: string;
  labelBn: string;
  labelEn: string;
  x: number;
  y: number;
}> = [
  { id: 'tl', labelBn: 'উপরে বামে', labelEn: 'Top Left', x: 26, y: 24 },
  { id: 'tr', labelBn: 'উপরে ডানে', labelEn: 'Top Right', x: 74, y: 24 },
  { id: 'c', labelBn: 'মাঝে', labelEn: 'Center', x: 50, y: 50 },
  { id: 'bl', labelBn: 'নিচে বামে', labelEn: 'Bottom Left', x: 26, y: 76 },
  { id: 'br', labelBn: 'নিচে ডানে', labelEn: 'Bottom Right', x: 74, y: 76 },
];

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
  const [watermarkConfig, setWatermarkConfig] = useState<WatermarkConfig>(() =>
    loadWatermarkConfig(),
  );
  const [wmPanelOpen, setWmPanelOpen] = useState(false);
  const [framingMap, setFramingMap] = useState<Record<string, PhotoFramingConfig>>(() =>
    loadCatalogFramingMap(),
  );
  const [framingTargetId, setFramingTargetId] = useState<string | null>(null);

  const updateFraming = (rowId: string, patch: Partial<PhotoFramingConfig>) => {
    setFramingMap((prev) => {
      const curr = prev[rowId] || DEFAULT_PHOTO_FRAMING;
      const next = {
        ...prev,
        [rowId]: {
          scale: Math.max(0.6, Math.min(2.0, patch.scale ?? curr.scale)),
          offsetX: Math.max(-40, Math.min(40, patch.offsetX ?? curr.offsetX)),
          offsetY: Math.max(-40, Math.min(40, patch.offsetY ?? curr.offsetY)),
        },
      };
      saveCatalogFramingMap(next);
      return next;
    });
  };

  const resetFraming = (rowId: string) => {
    setFramingMap((prev) => {
      const next = { ...prev };
      delete next[rowId];
      saveCatalogFramingMap(next);
      return next;
    });
  };

  const updateWatermark = (patch: Partial<WatermarkConfig>) => {
    setWatermarkConfig((prev) => {
      const next = { ...prev, ...patch };
      saveWatermarkConfig(next);
      return next;
    });
  };

  const activeWatermarkSrc =
    watermarkConfig.style === 'dark' ? LOGO_DARK_URL : WATERMARK_SOFT_URL;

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
            id: raw.id || def.id,
            name: raw.name !== undefined ? raw.name : def.name,
            price: raw.price !== undefined ? raw.price : def.price,
            sizes: raw.sizes !== undefined ? raw.sizes : def.sizes,
            colors: raw.colors !== undefined ? raw.colors : def.colors,
            fabric: raw.fabric !== undefined ? raw.fabric : def.fabric,
            features: raw.features !== undefined ? raw.features : def.features,
            image_path: raw.image_path || def.image_path,
            variants: Array.isArray(raw.variants) ? raw.variants : def.variants,
          }
        : { ...raw };

      const existing = byCanonical.get(cKey);
      if (!existing || rowRichnessScore(mergedRow) >= rowRichnessScore(existing.row)) {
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

      const customSku = row.sku?.trim();
      if (customSku) {
        displaySku = customSku.toUpperCase();
      } else if (core?.sku) {
        displaySku = core.sku;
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
      const { data, error } = await supabase
        .from('settings')
        .update(patch)
        .eq('id', 1)
        .select('id, company');
      if (error) {
        if (isNetworkError(error)) await queueOffline();
        else throw error;
      } else if (!data || data.length === 0) {
        throw new Error(
          lang === 'bn'
            ? 'ডাটাবেসে আপডেট সংরক্ষণ হয়নি — ওনার অ্যাকাউন্ট দিয়ে লগইন আছেন কিনা দেখুন'
            : 'Update was not saved to database — please confirm owner permissions',
        );
      } else {
        const serverSettings: AppSettings = {
          ...nextSettings,
          company: (data[0] as { company?: AppSettings['company'] })?.company || nextCompany,
        };
        qc.setQueryData<AppSettings>(['settings'], serverSettings);
        writeLocalJson('settings', serverSettings);
        await qc.invalidateQueries({ queryKey: ['settings'] });
      }
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOffline();
      } else {
        qc.setQueryData<AppSettings>(['settings'], curSettings);
        writeLocalJson('settings', curSettings);
        if (Array.isArray(curSettings.company?.product_catalog)) {
          writeLocalCatalogFallback(curSettings.company.product_catalog);
        }
        showToast((err as Error).message, { variant: 'error' });
      }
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

      const targetCanon = getCanonicalProductKey(row.name, row.id);
      const matchesTarget = (r: ProductCatalogSpec) =>
        r.id === row.id ||
        Boolean(row.product_id && r.product_id === row.product_id) ||
        getCanonicalProductKey(r.name, r.id) === targetCanon;

      let replaced = false;
      const nextRows: ProductCatalogSpec[] = [];
      for (const r of baseRows) {
        if (matchesTarget(r)) {
          if (!replaced) {
            nextRows.push({
              ...r,
              product_id: r.product_id || row.product_id || null,
              image_path: uploadedPath,
            });
            replaced = true;
          }
        } else {
          nextRows.push(r);
        }
      }
      if (!replaced) {
        nextRows.push({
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
        });
      }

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

  const toExportable = (row: EnrichedCatalogRow): ExportableCatalogItem => {
    const picked = selectedVariants[row.id];
    const variantText = picked
      ? picked
      : row.variants && row.variants.length > 0
        ? row.variants.join(' · ')
        : '';
    return {
      id: row.id,
      displaySku: row.displaySku,
      categoryLabel: lang === 'bn' ? row.categoryLabelBn : row.categoryLabelEn,
      name: row.name,
      price: row.price,
      sizes: row.sizes,
      colors: row.colors,
      fabric: row.fabric,
      features: row.features,
      variantText,
      resolvedImage: row.resolvedImage,
      framing: framingMap[row.id],
    };
  };

  /**
   * Unified pure Canvas 2D export handler used by EVERY download/share button
   * (single card, table row, lightbox, category, and full catalog).
   */
  const runUnifiedExport = async (params: {
    targetRows: EnrichedCatalogRow[];
    subtitle?: string;
    fileName: string;
    preferShare: boolean;
    key: string;
  }) => {
    if (params.targetRows.length === 0) return;
    setDownloadingId(params.key);
    try {
      const exportItems = params.targetRows.map(toExportable);
      const opts = {
        lang,
        companyName,
        companyPhone,
        companyAddress,
        watermark: watermarkConfig,
        subtitle: params.subtitle,
      };
      const dataUrl =
        exportItems.length === 1
          ? await exportSingleProductCardPng(exportItems[0], opts)
          : await exportCatalogSheetPng(exportItems, opts);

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
          : isNativeApp()
            ? hasNativeMediaBridge()
              ? lang === 'bn'
                ? 'ছবি ফোনের গ্যালারিতে (SheVeils অ্যালবামে) সেভ হয়েছে'
                : 'Saved image to Gallery (SheVeils album)'
              : lang === 'bn'
                ? 'ছবি ফোনের SheVeils ফোল্ডারে সেভ হয়েছে'
                : 'Saved image to SheVeils folder on device'
            : lang === 'bn'
              ? `${params.fileName} ডাউনলোড হয়েছে`
              : `Downloaded ${params.fileName}`,
      );
    } catch (err) {
      showToast(
        (err as Error)?.message ||
          (lang === 'bn' ? 'ছবি তৈরি করা যায়নি' : 'Export failed'),
        { variant: 'error' },
      );
    } finally {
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
    void runUnifiedExport({
      targetRows: list,
      subtitle: meta.collectionTitle,
      fileName: `SheVeils-${meta.fileSlug}-Catalog.png`,
      preferShare: false,
      key: `cat-${cat}`,
    });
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
      sku: formSku.trim() ? formSku.trim().toUpperCase() : undefined,
      name: formName.trim(),
      price: formPrice.trim() || '0',
      sizes: formSizes.trim() || '-',
      colors: formColors.trim() || '-',
      fabric: formFabric.trim() || '-',
      features: formFeatures.trim() || '-',
      image_path: formImagePath || editingRow.image_path || null,
      variants: parsedVariants,
    };

    const editingCanon = getCanonicalProductKey(editingRow.name, editingRow.id);
    const matchesEditing = (r: ProductCatalogSpec) => {
      if (r.id === updated.id) return true;
      if (updated.product_id && r.product_id === updated.product_id) return true;
      const rc = getCanonicalProductKey(r.name, r.id);
      return rc === editingCanon;
    };

    let nextRows: ProductCatalogSpec[];
    if (isCreating) {
      nextRows = [...baseRows, updated];
    } else {
      let replaced = false;
      nextRows = [];
      for (const r of baseRows) {
        if (matchesEditing(r)) {
          if (!replaced) {
            nextRows.push(updated);
            replaced = true;
          }
          // Skip any stale duplicate row matching the same canonical product
        } else {
          nextRows.push(r);
        }
      }
      if (!replaced) {
        nextRows.push(updated);
      }
    }

    if (updated.product_id) {
      const enPrice = Number(
        updated.price
          .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
          .replace(/[^\d.]/g, ''),
      );
      const productPatch: { name: string; price?: number } = { name: updated.name };
      if (Number.isFinite(enPrice) && enPrice > 0) productPatch.price = enPrice;
      void supabase
        .from('products')
        .update(productPatch)
        .eq('id', updated.product_id)
        .then(() => qc.invalidateQueries({ queryKey: ['products'] }));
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
    const target = rows.find((r) => r.id === id);
    const targetCanon = target ? getCanonicalProductKey(target.name, target.id) : '';
    const nextRows = baseRows.filter((r) => {
      if (r.id === id) return false;
      if (target?.product_id && r.product_id === target.product_id) return false;
      if (targetCanon && getCanonicalProductKey(r.name, r.id) === targetCanon) return false;
      return true;
    });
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

        {/* Clean Action Bar: Downloads | Watermark Controls | Copy | Add (no cramped overflow on installed apps) */}
        <div className="space-y-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={downloadingId !== null}
              onClick={() => handleDownloadCategory('all')}
              className="h-9 px-3 rounded-xl bg-[#144530] hover:bg-[#0f3625] text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {downloadingId === 'cat-all' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{lang === 'bn' ? 'সবগুলো ডাউনলোড' : 'Download All'}</span>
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
                  className="h-9 px-2.5 rounded-xl border border-[#144530]/25 bg-[#144530]/8 hover:bg-[#144530]/14 text-[#144530] dark:text-emerald-300 dark:border-emerald-500/30 dark:bg-emerald-500/10 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap tabular-nums"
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
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  updateWatermark({ enabled: !watermarkConfig.enabled });
                }}
                className={`h-8 px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  watermarkConfig.enabled
                    ? 'border-[#144530]/35 bg-[#144530]/10 text-[#144530] dark:border-emerald-500/35 dark:bg-emerald-500/12 dark:text-emerald-300'
                    : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-soft)]'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    watermarkConfig.enabled ? 'bg-[#144530] dark:bg-emerald-400' : 'bg-[var(--text-muted)]'
                  }`}
                />
                <span>
                  {watermarkConfig.enabled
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
                onClick={() => {
                  triggerHaptic('light');
                  setWmPanelOpen((v) => !v);
                }}
                aria-expanded={wmPanelOpen}
                className={`h-8 px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  wmPanelOpen
                    ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{lang === 'bn' ? 'সেটিংস' : 'Adjust'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyAll}
                className="h-8 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3 h-3 text-[var(--primary)]" />
                <span>{lang === 'bn' ? 'টেক্সট কপি' : 'Copy Text'}</span>
              </button>
            </div>

            {isOwner && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="h-8 px-3 rounded-xl bg-[var(--primary)] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'নতুন যোগ' : 'Add'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetDefault}
                  disabled={saving}
                  title={lang === 'bn' ? 'ডিফল্ট তালিকা ফিরিয়ে আনুন' : 'Reset to default'}
                  aria-label={lang === 'bn' ? 'ডিফল্ট তালিকা ফিরিয়ে আনুন' : 'Reset to default'}
                  className="h-8 w-8 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-soft)] hover:text-[var(--text)] inline-flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Interactive Watermark Studio Panel */}
          {wmPanelOpen && (
            <div className="mt-2 p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[var(--text)]">
                    {lang === 'bn' ? 'ওয়াটারমার্ক কন্ট্রোল' : 'Watermark Controls'}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-soft)] mt-0.5">
                    {lang === 'bn'
                      ? 'প্রিভিউ ও সব ডাউনলোডে একই সাথে কাজ করবে'
                      : 'Applies live to previews and all exported images'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateWatermark({ style: 'soft-white' })}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      watermarkConfig.style === 'soft-white'
                        ? 'bg-[#144530] text-white border-[#144530]'
                        : 'bg-[var(--surface)] text-[var(--text-soft)] border-[var(--border)]'
                    }`}
                  >
                    {lang === 'bn' ? 'সাদা' : 'Light'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateWatermark({ style: 'dark' })}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      watermarkConfig.style === 'dark'
                        ? 'bg-[#144530] text-white border-[#144530]'
                        : 'bg-[var(--surface)] text-[var(--text-soft)] border-[var(--border)]'
                    }`}
                  >
                    {lang === 'bn' ? 'ডার্ক' : 'Dark'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      updateWatermark({ ...DEFAULT_WATERMARK_CONFIG });
                    }}
                    className="h-7 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-soft)] hover:text-[var(--text)] text-[11px] font-semibold cursor-pointer"
                  >
                    {lang === 'bn' ? 'রিসেট' : 'Reset'}
                  </button>
                </div>
              </div>

              <div
                className={`grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 transition-opacity ${
                  watermarkConfig.enabled ? 'opacity-100' : 'opacity-45 pointer-events-none'
                }`}
              >
                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text)]">
                    <span>{lang === 'bn' ? 'স্পষ্টতা (কম–বেশি)' : 'Opacity'}</span>
                    <span className="tabular-nums text-[var(--primary)]">
                      {Math.round(watermarkConfig.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={65}
                    step={1}
                    value={Math.round(watermarkConfig.opacity * 100)}
                    onChange={(e) => updateWatermark({ opacity: Number(e.target.value) / 100 })}
                    className="w-full accent-[#144530] cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text)]">
                    <span>{lang === 'bn' ? 'সাইজ (ছোট–বড়)' : 'Size'}</span>
                    <span className="tabular-nums text-[var(--primary)]">
                      {Math.round(watermarkConfig.scale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={65}
                    step={1}
                    value={Math.round(watermarkConfig.scale * 100)}
                    onChange={(e) => updateWatermark({ scale: Number(e.target.value) / 100 })}
                    className="w-full accent-[#144530] cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text)]">
                    <span>{lang === 'bn' ? 'বাম–ডান অবস্থান (X)' : 'Left–Right (X)'}</span>
                    <span className="tabular-nums text-[var(--primary)]">
                      {Math.round(watermarkConfig.x)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={90}
                    step={1}
                    value={Math.round(watermarkConfig.x)}
                    onChange={(e) => updateWatermark({ x: Number(e.target.value) })}
                    className="w-full accent-[#144530] cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text)]">
                    <span>{lang === 'bn' ? 'উপর–নিচ অবস্থান (Y)' : 'Up–Down (Y)'}</span>
                    <span className="tabular-nums text-[var(--primary)]">
                      {Math.round(watermarkConfig.y)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={90}
                    step={1}
                    value={Math.round(watermarkConfig.y)}
                    onChange={(e) => updateWatermark({ y: Number(e.target.value) })}
                    className="w-full accent-[#144530] cursor-pointer"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text)]">
                    <span>{lang === 'bn' ? 'বাঁকানো কোণ (Rotation)' : 'Rotation'}</span>
                    <span className="tabular-nums text-[var(--primary)]">
                      {watermarkConfig.angle}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={watermarkConfig.angle}
                    onChange={(e) => updateWatermark({ angle: Number(e.target.value) })}
                    className="w-full accent-[#144530] cursor-pointer"
                  />
                </label>
              </div>

              <div
                className={`flex flex-wrap items-center gap-1.5 ${
                  watermarkConfig.enabled ? '' : 'opacity-45 pointer-events-none'
                }`}
              >
                <span className="text-[10.5px] font-semibold text-[var(--text-soft)] mr-1">
                  {lang === 'bn' ? 'দ্রুত অবস্থান:' : 'Quick position:'}
                </span>
                {WM_QUICK_POSITIONS.map((pos) => {
                  const active =
                    Math.abs(watermarkConfig.x - pos.x) <= 2 &&
                    Math.abs(watermarkConfig.y - pos.y) <= 2;
                  return (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => updateWatermark({ x: pos.x, y: pos.y })}
                      className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#144530] text-white border-[#144530]'
                          : 'bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:border-[#144530]/40'
                      }`}
                    >
                      {lang === 'bn' ? pos.labelBn : pos.labelEn}
                    </button>
                  );
                })}
              </div>

              <p className="text-[10.5px] text-[var(--text-soft)] leading-relaxed m-0">
                {watermarkConfig.enabled
                  ? lang === 'bn'
                    ? 'উপরের স্লাইডার সরিয়ে ওয়াটারমার্কের স্পষ্টতা, সাইজ ও অবস্থান সরাসরি ছবির ওপর দেখে নিতে পারবেন।'
                    : 'Drag sliders above to preview opacity, size, and position directly on product photos.'
                  : lang === 'bn'
                    ? 'অ্যাপের ওয়াটারমার্ক সম্পূর্ণ বন্ধ আছে—ডাউনলোড ও প্রিভিউয়ে যুক্ত হবে না। (আগে থেকে ছবির ভেতরে থাকা ছোট দাগ শুধু "HD আপলোড" দিয়ে নতুন পরিষ্কার ছবি দিলে যাবে।)'
                    : 'App watermark is completely off for previews and exports. (Tiny marks baked into original source photos can only be removed by uploading a clean photo via HD Upload.)'}
              </p>
            </div>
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
              className={`grid gap-4 sm:gap-5 items-stretch ${
                filteredRows.length === 1
                  ? 'grid-cols-1 max-w-md mx-auto'
                  : filteredRows.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2 max-w-4xl mx-auto'
                    : filteredRows.length === 4
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : filteredRows.length === 5
                        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-6'
                        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {filteredRows.map((row, idx) => {
                const isCopied = copiedId === row.id;
                const isUploading = uploadingId === row.id;
                const isLowRes = Boolean(lowResIds[row.id]);
                const busyDownload = downloadingId === `dl-${row.id}`;
                const busyShare = downloadingId === `sh-${row.id}`;
                const bentoSpanCls =
                  filteredRows.length === 5
                    ? idx < 3
                      ? 'lg:col-span-2'
                      : 'lg:col-span-3'
                    : '';
                const isWideBento = filteredRows.length === 5 && idx >= 3;

                return (
                  <article
                    key={row.id}
                    ref={(el) => {
                      cardRefs.current[row.id] = el;
                    }}
                    className={`group rounded-2xl bg-white border border-[#DFD5C3] overflow-hidden flex flex-col transition-transform duration-200 ease-out hover:-translate-y-0.5 shadow-[0_4px_18px_rgba(20,32,26,0.06)] ${bentoSpanCls}`}
                  >
                    {/* Crisp Uncropped 1:1 Square / Balanced Hero Photo Stage (ZERO slicing) */}
                    <div
                      onClick={() => {
                        if (row.resolvedImage) {
                          triggerHaptic('light');
                          setLightboxId(row.id);
                        }
                      }}
                      className={`relative w-full bg-[#FAF8F4] overflow-hidden flex items-center justify-center ${
                        isWideBento ? 'aspect-[4/3]' : 'aspect-square'
                      } ${row.resolvedImage ? 'cursor-zoom-in' : ''}`}
                    >
                      {row.resolvedImage ? (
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
                          style={(() => {
                            const f = framingMap[row.id];
                            if (!f) return undefined;
                            return {
                              transform: `translate(${f.offsetX}%, ${f.offsetY}%) scale(${f.scale})`,
                            };
                          })()}
                          className="relative z-[1] w-full h-full object-contain object-center transition-transform duration-200 ease-out"
                        />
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

                      {row.resolvedImage && watermarkConfig.enabled && (
                        <img
                          src={activeWatermarkSrc}
                          alt=""
                          aria-hidden="true"
                          style={{
                            left: `${watermarkConfig.x}%`,
                            top: `${watermarkConfig.y}%`,
                            width: `${watermarkConfig.scale * 100}%`,
                            opacity: watermarkConfig.opacity,
                            transform: `translate(-50%, -50%) rotate(${watermarkConfig.angle}deg)`,
                          }}
                          className="absolute z-[2] h-auto pointer-events-none select-none"
                        />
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
                            void runUnifiedExport({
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

                        {row.resolvedImage && (
                          <button
                            type="button"
                            onClick={() => setFramingTargetId(row.id)}
                            aria-label={lang === 'bn' ? 'ছবির সাইজ ও পজিশন ঠিক করুন' : 'Adjust photo size & position'}
                            title={lang === 'bn' ? 'ছবি বড়-ছোট ও পজিশন' : 'Photo Size & Position'}
                            className={`h-8 w-8 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0 ${
                              framingMap[row.id]
                                ? 'bg-[#144530]/16 text-[#144530] ring-1 ring-[#144530]/35'
                                : 'bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#49433B]'
                            }`}
                          >
                            <Move className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={downloadingId !== null}
                          onClick={() =>
                            void runUnifiedExport({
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
                              className="w-12 h-12 rounded-lg overflow-hidden bg-white border border-[var(--border-subtle)] shrink-0 cursor-zoom-in flex items-center justify-center"
                            >
                              {row.resolvedImage ? (
                                <img
                                  src={row.resolvedImage}
                                  referrerPolicy="no-referrer"
                                  alt={row.name}
                                  className="w-full h-full object-contain"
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
                                void runUnifiedExport({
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
                {watermarkConfig.enabled && (
                  <img
                    src={activeWatermarkSrc}
                    alt=""
                    aria-hidden="true"
                    style={{
                      left: `${watermarkConfig.x}%`,
                      top: `${watermarkConfig.y}%`,
                      width: `${watermarkConfig.scale * 100}%`,
                      opacity: watermarkConfig.opacity,
                      transform: `translate(-50%, -50%) rotate(${watermarkConfig.angle}deg)`,
                    }}
                    className="absolute h-auto pointer-events-none select-none"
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
                    void runUnifiedExport({
                      targetRows: [lightboxRow],
                      fileName: `${lightboxRow.displaySku}-${lightboxRow.name.replace(/\s+/g, '_')}.png`,
                      preferShare: false,
                      key: `lb-dl-${lightboxRow.id}`,
                    })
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
                    void runUnifiedExport({
                      targetRows: [lightboxRow],
                      fileName: `${lightboxRow.displaySku}-${lightboxRow.name.replace(/\s+/g, '_')}.png`,
                      preferShare: true,
                      key: `lb-sh-${lightboxRow.id}`,
                    })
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
                {lightboxRow.resolvedImage && (
                  <button
                    type="button"
                    onClick={() => setFramingTargetId(lightboxRow.id)}
                    className="h-9 px-3 rounded-xl bg-[#F2EEE7] hover:bg-[#E7E1D6] text-[#1A1916] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Move className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'পজিশন' : 'Position'}</span>
                  </button>
                )}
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

      {/* Interactive Photo Size & Position Control Modal */}
      {(() => {
        const targetRow = framingTargetId
          ? rows.find((r) => r.id === framingTargetId)
          : null;
        if (!targetRow || !targetRow.resolvedImage) return null;
        const f = framingMap[targetRow.id] || DEFAULT_PHOTO_FRAMING;
        return (
          <div
            className="fixed inset-0 z-[72] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => setFramingTargetId(null)}
          >
            <div
              className="w-full max-w-md bg-white sm:rounded-2xl rounded-t-2xl overflow-hidden shadow-2xl border border-[#DFD5C3]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 bg-[#144530] text-white flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold truncate">
                    {lang === 'bn' ? 'ছবির সাইজ ও পজিশন ঠিক করুন' : 'Photo Size & Position'}
                  </div>
                  <div className="text-[10.5px] text-white/80 truncate">{targetRow.name}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setFramingTargetId(null)}
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3.5">
                {/* Live 1:1 Poster Preview Box */}
                <div className="mx-auto w-full max-w-[260px] aspect-square rounded-2xl bg-[#FAF8F4] border-2 border-dashed border-[#D6CBB8] overflow-hidden relative flex items-center justify-center">
                  <img
                    src={targetRow.resolvedImage}
                    alt={targetRow.name}
                    draggable={false}
                    style={{
                      transform: `translate(${f.offsetX}%, ${f.offsetY}%) scale(${f.scale})`,
                    }}
                    className="w-full h-full object-contain pointer-events-none select-none"
                  />
                  {/* Subtle center crosshair guide */}
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-25">
                    <div className="w-full h-px bg-[#144530]" />
                  </div>
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-25">
                    <div className="h-full w-px bg-[#144530]" />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[11.5px] font-bold text-[#2B2823]">
                      <span>{lang === 'bn' ? 'বড় / ছোট (Zoom)' : 'Size (Zoom)'}</span>
                      <span className="tabular-nums text-[#144530]">
                        {Math.round(f.scale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={60}
                      max={200}
                      step={2}
                      value={Math.round(f.scale * 100)}
                      onChange={(e) =>
                        updateFraming(targetRow.id, { scale: Number(e.target.value) / 100 })
                      }
                      className="w-full accent-[#144530]"
                    />
                  </label>

                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[11.5px] font-bold text-[#2B2823]">
                      <span>{lang === 'bn' ? 'বাম – ডান (X)' : 'Left – Right (X)'}</span>
                      <span className="tabular-nums text-[#144530]">
                        {f.offsetX > 0 ? `+${f.offsetX}` : f.offsetX}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={f.offsetX}
                      onChange={(e) =>
                        updateFraming(targetRow.id, { offsetX: Number(e.target.value) })
                      }
                      className="w-full accent-[#144530]"
                    />
                  </label>

                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[11.5px] font-bold text-[#2B2823]">
                      <span>{lang === 'bn' ? 'উপর – নিচ (Y)' : 'Up – Down (Y)'}</span>
                      <span className="tabular-nums text-[#144530]">
                        {f.offsetY > 0 ? `+${f.offsetY}` : f.offsetY}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={f.offsetY}
                      onChange={(e) =>
                        updateFraming(targetRow.id, { offsetY: Number(e.target.value) })
                      }
                      className="w-full accent-[#144530]"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-1 pb-[max(4px,env(safe-area-inset-bottom))]">
                  <button
                    type="button"
                    onClick={() => resetFraming(targetRow.id)}
                    className="h-9 px-3 rounded-xl border border-[#D8CEBC] bg-[#F8F5EF] text-[#4C463D] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={downloadingId !== null}
                    onClick={() => {
                      const r = targetRow;
                      setFramingTargetId(null);
                      void runUnifiedExport({
                        targetRows: [r],
                        subtitle: `${r.displaySku} · ${r.categoryLabelEn}`,
                        fileName: `${r.displaySku}-${r.name.replace(/\s+/g, '_')}.png`,
                        preferShare: false,
                        key: `dl-${r.id}`,
                      });
                    }}
                    className="flex-1 h-9 px-3 rounded-xl bg-[#144530] hover:bg-[#0f3625] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'ডাউনলোড করুন' : 'Download'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFramingTargetId(null)}
                    className="h-9 px-3.5 rounded-xl bg-[#B88435] text-white text-xs font-bold cursor-pointer"
                  >
                    {lang === 'bn' ? 'হয়েছে' : 'Done'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default ProductCatalogTable;
