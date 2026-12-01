import React, { useEffect, useState } from 'react';
import {
  Download,
  ImagePlus,
  Lock,
  LogOut,
  Moon,
  Plus,
  Save,
  Sun,
  Trash2,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { useTheme } from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import {
  useOwnerSettings,
  useProductCosts,
  useProducts,
  useSettings,
  useSizes,
} from '@/hooks/useAppData';
import { getMediaUrl, supabase } from '@/lib/supabase';
import {
  removeMediaPath,
  uploadCompanyLogo,
  uploadProductThumbnail,
} from '@/lib/image';
import { exportFullBackup } from '@/lib/exportData';
import { fmtBDT } from '@/lib/format';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import type { Product, WageItem } from '@/types';

export const SettingsPage: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { user, staff, isOwner, signOut } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const { data: settings } = useSettings();
  const { data: products = [] } = useProducts();
  const { data: sizes = [] } = useSizes();
  const { data: productCosts = [] } = useProductCosts();
  const { data: ownerSettings } = useOwnerSettings();

  // Company State
  const [compName, setCompName] = useState('SheVeils');
  const [compAddr, setCompAddr] = useState('Dhaka, Bangladesh');
  const [compPhone, setCompPhone] = useState('');
  const [compLogo, setCompLogo] = useState('');
  const [teamVisible, setTeamVisible] = useState(false);

  // Delivery State
  const [delInside, setDelInside] = useState(80);
  const [delOutside, setDelOutside] = useState(120);

  // Owner Expense State
  const [adDailyUsd, setAdDailyUsd] = useState(10);
  const [usdRate, setUsdRate] = useState(150);
  const [wages, setWages] = useState<WageItem[]>([]);
  const [newWageName, setNewWageName] = useState('');
  const [newWageMonthly, setNewWageMonthly] = useState('');

  // Product Form State
  const [newProdName, setNewProdName] = useState('');
  const [newProdShort, setNewProdShort] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdCost, setNewProdCost] = useState('');
  const [newProdVariants, setNewProdVariants] = useState('');

  // Size Form State
  const [newSizeName, setNewSizeName] = useState('');

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (settings) {
      setCompName(settings.company?.name || 'SheVeils');
      setCompAddr(settings.company?.address || '');
      setCompPhone(settings.company?.phone || '');
      setCompLogo(settings.company?.logo_path || '');
      setDelInside(Number(settings.delivery?.inside) || 80);
      setDelOutside(Number(settings.delivery?.outside) || 120);
      setTeamVisible(Boolean(settings.team_sales_visible));
    }
  }, [settings]);

  useEffect(() => {
    if (ownerSettings?.expense) {
      setAdDailyUsd(Number(ownerSettings.expense.adDailyUsd) || 0);
      setUsdRate(Number(ownerSettings.expense.usdRate) || 150);
      setWages(ownerSettings.expense.wages || []);
    }
  }, [ownerSettings]);

  const costMap = new Map(productCosts.map((c) => [c.product_id, Number(c.cost) || 0]));

  const saveCompanySettings = async () => {
    if (!isOwner) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from('settings')
        .update({
          company: {
            name: compName.trim() || 'SheVeils',
            address: compAddr.trim(),
            phone: compPhone.trim(),
            logo_path: compLogo,
          },
          team_sales_visible: teamVisible,
        })
        .eq('id', 1);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['settings'] });
      showToast(lang === 'bn' ? 'সেটিংস সেভ হয়েছে' : 'Settings saved');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTeamVisible = async (next: boolean) => {
    if (!isOwner) return;
    setTeamVisible(next);
    try {
      const { error } = await supabase
        .from('settings')
        .update({ team_sales_visible: next })
        .eq('id', 1);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['settings'] });
      await qc.invalidateQueries({ queryKey: ['sales_summary'] });
      showToast(lang === 'bn' ? 'আপডেট হয়েছে' : 'Updated');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isOwner) return;
    setBusy(true);
    try {
      const oldPath = compLogo;
      const newPath = await uploadCompanyLogo(file);
      setCompLogo(newPath);
      const { error } = await supabase
        .from('settings')
        .update({
          company: {
            name: compName.trim() || 'SheVeils',
            address: compAddr.trim(),
            phone: compPhone.trim(),
            logo_path: newPath,
          },
        })
        .eq('id', 1);
      if (error) throw error;
      if (oldPath) await removeMediaPath(oldPath);
      await qc.invalidateQueries({ queryKey: ['settings'] });
      showToast(lang === 'bn' ? 'লোগো আপলোড হয়েছে' : 'Logo uploaded');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDelivery = async () => {
    if (!isOwner) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from('settings')
        .update({ delivery: { inside: delInside, outside: delOutside } })
        .eq('id', 1);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['settings'] });
      showToast(lang === 'bn' ? 'ডেলিভারি চার্জ সেভ হয়েছে' : 'Delivery charges saved');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveExpenses = async () => {
    if (!isOwner) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from('owner_settings')
        .upsert({
          id: 1,
          expense: { adDailyUsd, usdRate, wages },
        });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['owner_settings'] });
      await qc.invalidateQueries({ queryKey: ['profit_summary'] });
      showToast(lang === 'bn' ? 'খরচের সেটিংস সেভ হয়েছে' : 'Expense settings saved');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddWage = () => {
    if (!newWageName.trim()) return;
    const monthly = Math.max(0, Number(newWageMonthly) || 0);
    setWages((prev) => [
      ...prev,
      { id: `w-${Date.now()}`, name: newWageName.trim(), monthly },
    ]);
    setNewWageName('');
    setNewWageMonthly('');
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !newProdName.trim() || !newProdShort.trim()) return;
    setBusy(true);
    try {
      const variants = newProdVariants
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      const nextSort = products.length > 0 ? Math.max(...products.map((p) => p.sort)) + 1 : 0;
      const { data, error } = await supabase
        .from('products')
        .insert({
          name: newProdName.trim(),
          short: newProdShort.trim().toUpperCase(),
          price: Math.max(0, Number(newProdPrice) || 0),
          variants,
          sort: nextSort,
          active: true,
        })
        .select('id')
        .single();
      if (error) throw error;

      if (data?.id) {
        await supabase.from('product_costs').upsert({
          product_id: data.id,
          cost: Math.max(0, Number(newProdCost) || 0),
        });
      }

      setNewProdName('');
      setNewProdShort('');
      setNewProdPrice('');
      setNewProdCost('');
      setNewProdVariants('');
      await qc.invalidateQueries({ queryKey: ['products'] });
      await qc.invalidateQueries({ queryKey: ['product_costs'] });
      showToast(t('added'));
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleProductImageUpload = async (prod: Product, file: File) => {
    if (!isOwner) return;
    setBusy(true);
    try {
      const oldPath = prod.image_path;
      const newPath = await uploadProductThumbnail(prod.id, file);
      const { error } = await supabase
        .from('products')
        .update({ image_path: newPath })
        .eq('id', prod.id);
      if (error) throw error;
      if (oldPath) await removeMediaPath(oldPath);
      await qc.invalidateQueries({ queryKey: ['products'] });
      showToast(lang === 'bn' ? 'ছবি আপলোড হয়েছে' : 'Thumbnail updated');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateProductCost = async (prodId: string, rawCost: string) => {
    if (!isOwner) return;
    const cost = Math.max(0, Number(rawCost) || 0);
    try {
      const { error } = await supabase
        .from('product_costs')
        .upsert({ product_id: prodId, cost });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['product_costs'] });
      await qc.invalidateQueries({ queryKey: ['profit_summary'] });
      showToast(lang === 'bn' ? 'ক্রয়মূল্য সেভ হয়েছে' : 'Cost saved');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleToggleProductActive = async (prod: Product) => {
    if (!isOwner) return;
    try {
      const { error } = await supabase
        .from('products')
        .update({ active: !prod.active })
        .eq('id', prod.id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['products'] });
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleAddSize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !newSizeName.trim()) return;
    try {
      const nextSort = sizes.length > 0 ? Math.max(...sizes.map((s) => s.sort)) + 1 : 0;
      const { error } = await supabase.from('sizes').insert({
        name: newSizeName.trim(),
        sort: nextSort,
      });
      if (error) throw error;
      setNewSizeName('');
      await qc.invalidateQueries({ queryKey: ['sizes'] });
      showToast(t('added'));
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleDeleteSize = async (sizeName: string) => {
    if (!isOwner) return;
    try {
      const { error } = await supabase.from('sizes').delete().eq('name', sizeName);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['sizes'] });
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const logoUrl = getMediaUrl(compLogo);

  return (
    <div className="space-y-3 pb-4">
      {/* Staff Profile Card */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-[var(--text)] truncate">
            {staff?.name || user?.email}
          </div>
          <div className="text-xs text-[var(--text-soft)] truncate">{user?.email}</div>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
            isOwner
              ? 'bg-[#0866FF]/15 text-[var(--primary)]'
              : 'bg-[var(--surface-2)] text-[var(--text-soft)]'
          }`}
        >
          {isOwner ? 'Owner' : 'Staff'}
        </span>
      </section>

      {/* Theme, Language & Install */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
        <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
          {t('theme_design')}
        </h2>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex-1 py-2.5 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{theme === 'dark' ? t('light_status') : t('dark_status')}</span>
          </button>

          <div className="flex bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-1">
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                lang === 'bn' ? 'bg-[#0866FF] text-white' : 'text-[var(--text-soft)]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                lang === 'en' ? 'bg-[#0866FF] text-white' : 'text-[var(--text-soft)]'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        <PWAInstallButton />
      </section>

      {/* Company Info */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
        <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
          {t('company_info')}
        </h2>

        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] overflow-hidden flex items-center justify-center shrink-0">
            {logoUrl ? (
              <img src={logoUrl} alt={compName} className="w-full h-full object-contain" />
            ) : (
              <span className="text-sm font-extrabold text-[var(--primary)]">SV</span>
            )}
          </div>
          {isOwner && (
            <label className="px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-bold text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer">
              <ImagePlus className="w-4 h-4 text-[var(--primary)]" />
              <span>{t('upload_logo')}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="hidden"
              />
            </label>
          )}
        </div>

        <div className="space-y-2">
          <input
            type="text"
            disabled={!isOwner}
            value={compName}
            onChange={(e) => setCompName(e.target.value)}
            placeholder={t('company_name')}
            className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm text-[var(--text)] disabled:opacity-70"
          />
          <input
            type="text"
            disabled={!isOwner}
            value={compAddr}
            onChange={(e) => setCompAddr(e.target.value)}
            placeholder={t('company_address')}
            className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs text-[var(--text)] disabled:opacity-70"
          />
          <input
            type="text"
            disabled={!isOwner}
            value={compPhone}
            onChange={(e) => setCompPhone(e.target.value)}
            placeholder={t('company_phone')}
            className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs tabular-nums text-[var(--text)] disabled:opacity-70"
          />
          {isOwner && (
            <button
              type="button"
              disabled={busy}
              onClick={saveCompanySettings}
              className="w-full py-2.5 rounded-xl bg-[#0866FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{t('save_company')}</span>
            </button>
          )}
        </div>
      </section>

      {/* OWNER-ONLY CONTROLS */}
      {isOwner && (
        <>
          {/* Team Visibility + Delivery Charges */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
            <h2 className="text-xs font-bold text-[var(--primary)] uppercase tracking-wide flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{t('delivery_management')}</span>
            </h2>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer">
              <span className="text-xs font-semibold text-[var(--text)]">
                {t('team_visibility')}
              </span>
              <input
                type="checkbox"
                checked={teamVisible}
                onChange={(e) => handleToggleTeamVisible(e.target.checked)}
                className="w-4 h-4 accent-[#0866FF]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-soft)] mb-1">
                  {t('inside_dhaka')} (৳)
                </label>
                <input
                  type="number"
                  value={delInside}
                  onChange={(e) => setDelInside(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-soft)] mb-1">
                  {t('outside_dhaka')} (৳)
                </label>
                <input
                  type="number"
                  value={delOutside}
                  onChange={(e) => setDelOutside(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-bold tabular-nums"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleSaveDelivery}
              className="w-full py-2.5 rounded-xl bg-[#0866FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{t('save')}</span>
            </button>
          </section>

          {/* Expense Settings (Ads & Wages) */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
            <h2 className="text-xs font-bold text-[var(--primary)] uppercase tracking-wide flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{t('expense_settings')}</span>
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-soft)] mb-1">
                  {t('daily_fb_boost')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={adDailyUsd}
                  onChange={(e) => setAdDailyUsd(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-soft)] mb-1">
                  {t('usd_rate')}
                </label>
                <input
                  type="number"
                  value={usdRate}
                  onChange={(e) => setUsdRate(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-bold text-[var(--text-soft)]">{t('monthly_wages')}</div>
              {wages.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs"
                >
                  <span className="font-semibold">{w.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-bold tabular-nums">{fmtBDT(w.monthly)}</span>
                    <button
                      type="button"
                      onClick={() => setWages((prev) => prev.filter((item) => item.id !== w.id))}
                      className="text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newWageName}
                  onChange={(e) => setNewWageName(e.target.value)}
                  placeholder={lang === 'bn' ? 'স্টাফের নাম' : 'Staff name'}
                  className="flex-1 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs"
                />
                <input
                  type="number"
                  value={newWageMonthly}
                  onChange={(e) => setNewWageMonthly(e.target.value)}
                  placeholder="৳"
                  className="w-24 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs tabular-nums"
                />
                <button
                  type="button"
                  onClick={handleAddWage}
                  className="px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--primary)] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleSaveExpenses}
              className="w-full py-2.5 rounded-xl bg-[#0866FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{t('save_expenses')}</span>
            </button>
          </section>

          {/* Product Management + Costs + WebP Thumbnails */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
            <h2 className="text-xs font-bold text-[var(--primary)] uppercase tracking-wide flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{t('product_management')}</span>
            </h2>

            <form onSubmit={handleAddProduct} className="space-y-2 p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder={lang === 'bn' ? 'প্রোডাক্ট নাম' : 'Product name'}
                  className="col-span-2 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs"
                />
                <input
                  type="text"
                  required
                  value={newProdShort}
                  onChange={(e) => setNewProdShort(e.target.value)}
                  placeholder="Code (PSN)"
                  className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs uppercase"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  required
                  value={newProdPrice}
                  onChange={(e) => setNewProdPrice(e.target.value)}
                  placeholder={lang === 'bn' ? 'বিক্রয়মূল্য ৳' : 'Price ৳'}
                  className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs tabular-nums"
                />
                <input
                  type="number"
                  value={newProdCost}
                  onChange={(e) => setNewProdCost(e.target.value)}
                  placeholder={lang === 'bn' ? 'ক্রয়মূল্য ৳' : 'Cost ৳'}
                  className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs tabular-nums"
                />
                <input
                  type="text"
                  value={newProdVariants}
                  onChange={(e) => setNewProdVariants(e.target.value)}
                  placeholder={lang === 'bn' ? 'ভেরিয়েন্ট (,)' : 'Variants (,)'}
                  className="px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 rounded-lg bg-[#0866FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'নতুন প্রোডাক্ট যোগ করুন' : 'Add Product'}</span>
              </button>
            </form>

            <div className="space-y-2">
              {products.map((prod) => {
                const url = getMediaUrl(prod.image_path);
                const costVal = costMap.get(prod.id) ?? 0;
                return (
                  <div
                    key={prod.id}
                    className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center gap-2.5"
                  >
                    <label className="w-11 h-11 rounded-lg bg-[var(--surface)] border border-[var(--border)] overflow-hidden flex items-center justify-center shrink-0 cursor-pointer relative">
                      {url ? (
                        <img src={url} alt={prod.name} className="w-full h-full object-cover" />
                      ) : (
                        <ImagePlus className="w-4 h-4 text-[var(--primary)]" />
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleProductImageUpload(prod, f);
                        }}
                        className="hidden"
                      />
                    </label>

                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-bold text-[var(--text)] leading-snug break-words">
                        {prod.name} <span className="text-[var(--text-soft)]">({prod.short})</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-soft)] tabular-nums mt-0.5">
                        {fmtBDT(prod.price)}
                        {prod.variants?.length ? ` · ${prod.variants.join(', ')}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        key={`${prod.id}-${costVal}`}
                        type="number"
                        defaultValue={costVal}
                        onBlur={(e) => handleUpdateProductCost(prod.id, e.target.value)}
                        title={lang === 'bn' ? 'ক্রয়মূল্য' : 'Cost'}
                        className="w-16 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--input-bg)] text-xs font-bold tabular-nums text-right"
                      />
                      <button
                        type="button"
                        onClick={() => handleToggleProductActive(prod)}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                          prod.active !== false
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-red-500/15 text-red-700 dark:text-red-300'
                        }`}
                      >
                        {prod.active !== false ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Size Management */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--primary)] uppercase tracking-wide flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{t('size_management')}</span>
            </h2>

            <div className="flex flex-wrap gap-1.5">
              {sizes.map((sz) => (
                <span
                  key={sz.name}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-xs font-bold"
                >
                  <span>{sz.name}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteSize(sz.name)}
                    className="text-[var(--danger)] cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>

            <form onSubmit={handleAddSize} className="flex gap-2">
              <input
                type="text"
                value={newSizeName}
                onChange={(e) => setNewSizeName(e.target.value)}
                placeholder={lang === 'bn' ? 'নতুন সাইজ (যেমন: 14)' : 'New size'}
                className="flex-1 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0866FF] text-white text-xs font-bold cursor-pointer"
              >
                {t('added').slice(0, 3) === 'যোগ' ? 'যোগ' : 'Add'}
              </button>
            </form>
          </section>
        </>
      )}

      {/* Data Export & Backup */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5">
        <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
          {t('data_backup')}
        </h2>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                await exportFullBackup(isOwner, 'csv');
                showToast(lang === 'bn' ? 'CSV ডাউনলোড হয়েছে' : 'CSV exported');
              } catch {
                showToast(t('error_generic'), { variant: 'error' });
              }
            }}
            className="py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[var(--primary)]" />
            <span>{t('export_csv')}</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await exportFullBackup(isOwner, 'json');
                showToast(lang === 'bn' ? 'JSON ব্যাকআপ ডাউনলোড হয়েছে' : 'JSON backup exported');
              } catch {
                showToast(t('error_generic'), { variant: 'error' });
              }
            }}
            className="py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[var(--primary)]" />
            <span>{t('export_json')}</span>
          </button>
        </div>
      </section>

      {/* Sign Out */}
      <button
        type="button"
        onClick={signOut}
        className="w-full py-3 rounded-2xl bg-red-500/10 border border-red-500/25 text-[var(--danger)] font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
      >
        <LogOut className="w-4 h-4" />
        <span>{t('logout')}</span>
      </button>
    </div>
  );
};

export default SettingsPage;
