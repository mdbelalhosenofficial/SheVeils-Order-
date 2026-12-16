import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { isNetworkError, refreshPendingQueueStats, useSettings } from '@/hooks/useAppData';
import { writeLocalJson } from '@/lib/localCache';
import { enqueuePendingAppAction } from '@/lib/offlineQueue';
import { supabase } from '@/lib/supabase';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import {
  DEFAULT_PRODUCT_CATALOG,
  formatAllCatalogForCopy,
  formatCatalogRowForCopy,
} from '@/data/defaultCatalogTable';
import type { AppSettings, ProductCatalogSpec } from '@/types';

const LOCAL_CATALOG_KEY = 'sheveils_catalog_table_v1';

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

export const ProductCatalogTable: React.FC = () => {
  const { lang, t } = useI18n();
  const { isOwner } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { data: settings } = useSettings();

  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingRow, setEditingRow] = useState<ProductCatalogSpec | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Modal form state
  const [formName, setFormName] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formSizes, setFormSizes] = useState('');
  const [formColors, setFormColors] = useState('');
  const [formFabric, setFormFabric] = useState('');
  const [formFeatures, setFormFeatures] = useState('');

  const rows: ProductCatalogSpec[] = useMemo(() => {
    const fromSettings = settings?.company?.product_catalog;
    if (Array.isArray(fromSettings) && fromSettings.length > 0) {
      return fromSettings;
    }
    return readLocalCatalogFallback() || DEFAULT_PRODUCT_CATALOG;
  }, [settings?.company?.product_catalog]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.name, r.price, r.sizes, r.colors, r.fabric, r.features]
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
        company: {
          name: 'SheVeils',
          address: '',
          phone: '',
        },
        delivery: { inside: 80, outside: 120 },
        team_sales_visible: false,
      };

    const nextCompany = {
      ...(curSettings.company || { name: 'SheVeils', address: '', phone: '' }),
      product_catalog: nextRows,
    };
    const nextSettings: AppSettings = {
      ...curSettings,
      company: nextCompany,
    };
    const patch = { company: nextCompany };

    // 0ms optimistic update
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
        if (isNetworkError(error)) {
          await queueOffline();
        } else {
          throw error;
        }
      } else {
        await qc.invalidateQueries({ queryKey: ['settings'] });
      }
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOffline();
      } else {
        showToast((err as Error).message, { variant: 'error' });
      }
    } finally {
      setSaving(false);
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
      name: formName.trim(),
      price: formPrice.trim() || '০',
      sizes: formSizes.trim() || '-',
      colors: formColors.trim() || '-',
      fabric: formFabric.trim() || '-',
      features: formFeatures.trim() || '-',
    };

    const nextRows = isCreating
      ? [...rows, updated]
      : rows.map((r) => (r.id === updated.id ? updated : r));

    setEditingRow(null);
    await persistCatalog(
      nextRows,
      isCreating
        ? lang === 'bn'
          ? 'প্রোডাক্ট টেবিলে যোগ হয়েছে'
          : 'Product added to table'
        : lang === 'bn'
          ? 'প্রোডাক্ট তথ্য আপডেট হয়েছে'
          : 'Product row updated',
    );
  };

  const handleDeleteRow = async (id: string) => {
    setConfirmDeleteId(null);
    const nextRows = rows.filter((r) => r.id !== id);
    await persistCatalog(
      nextRows,
      lang === 'bn' ? 'সারি মুছে ফেলা হয়েছে' : 'Row removed',
    );
  };

  const handleResetDefault = async () => {
    await persistCatalog(
      DEFAULT_PRODUCT_CATALOG,
      lang === 'bn' ? 'ডিফল্ট টেবিল রিসেট হয়েছে' : 'Reset to default table',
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
      <div className="glass-panel rounded-3xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider">
              {lang === 'bn' ? 'প্রোডাক্ট বিবরণী টেবিল' : 'Product Specifications Table'}
            </h2>
            <p className="text-[11px] text-[var(--text-soft)]">
              {lang === 'bn'
                ? `${rows.length}টি প্রোডাক্ট · ১-ট্যাপে কাস্টমারকে পাঠানোর জন্য কপি করুন`
                : `${rows.length} products · 1-tap copy for fast customer replies`}
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={handleCopyAll}
              className="h-8 px-2.5 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'সব কপি' : 'Copy All'}</span>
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
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              lang === 'bn'
                ? 'প্রোডাক্ট, সাইজ, কালার বা ফেব্রিক খুঁজুন...'
                : 'Search product, size, color, fabric...'
            }
            className="w-full pl-9 pr-8 py-2 rounded-2xl glass-input text-xs text-[var(--text)]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label={t('close')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Structured Scrollable Data Table */}
      <div className="glass-card rounded-3xl overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="p-6 text-center space-y-1.5">
            <div className="text-xs font-bold text-[var(--text)]">
              {lang === 'bn' ? 'কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No matching products'}
            </div>
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-xs font-bold text-[var(--primary)] cursor-pointer"
              >
                {lang === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
              </button>
            )}
          </div>
        ) : (
          <div data-no-swipe="true" className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left border-collapse">
              <thead>
                <tr className="bg-[var(--surface-2)] border-b border-[var(--border)] text-[11px] font-extrabold text-[var(--text-soft)] uppercase tracking-wide">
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
                  <th className="py-2.5 px-3 min-w-[230px]">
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
                    <tr
                      key={row.id}
                      className="hover:bg-[var(--surface-2)]/60 align-top"
                    >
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
                            {isCopied ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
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

      {/* Add / Edit Row Modal (Owner) */}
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
            className="w-full max-w-md glass-modal rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-2.5 max-h-[88dvh] overflow-y-auto"
          >
            <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto mb-1 sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text)]">
                {isCreating
                  ? lang === 'bn'
                    ? 'নতুন প্রোডাক্ট যোগ করুন'
                    : 'Add Product Row'
                  : lang === 'bn'
                    ? 'প্রোডাক্ট তথ্য এডিট করুন'
                    : 'Edit Product Row'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="w-8 h-8 rounded-full glass-sub flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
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
              className="w-full h-10 rounded-2xl bg-[var(--primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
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
