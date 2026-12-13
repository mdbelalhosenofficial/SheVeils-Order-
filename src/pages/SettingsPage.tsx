import React, { Suspense, lazy, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  GitMerge,
  HardDrive,
  ImagePlus,
  Loader2,
  Lock,
  LogOut,
  Moon,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Ruler,
  Save,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sun,
  Trash2,
  Truck,
  Users,
  Vibrate,
  Wallet,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { APP_THEMES, useTheme } from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import {
  isNetworkError,
  refreshPendingQueueStats,
  useMergeAndRemoveStaff,
  useOwnerSettings,
  useProductCosts,
  useProducts,
  useSettings,
  useSizes,
  useStaffList,
  useTeamMembersWithEmail,
  useUpdateStaffDutySchedule,
} from '@/hooks/useAppData';
import { writeLocalJson } from '@/lib/localCache';
import { enqueuePendingAppAction } from '@/lib/offlineQueue';
import {
  DUTY_PRESETS,
  WEEKDAYS,
  evaluateDutyStatus,
  formatDurationShort,
  formatDutyWindow,
  formatSlotWindow,
  getDutySlots,
  getDutySummaryText,
  getSlotDurationMinutes,
  getTotalDutyMinutes,
  normalizeDutySchedule,
  resolveStaffDutySchedule,
  useDhakaClock,
} from '@/lib/duty';
import { getMediaUrl, supabase } from '@/lib/supabase';
import {
  removeMediaPath,
  uploadCompanyLogo,
  uploadProductThumbnail,
} from '@/lib/image';
import { exportFullBackup } from '@/lib/exportData';
import { triggerHaptic, useHapticSetting } from '@/lib/haptics';
import { fmtBDT, formatDateShort, getProductSizes } from '@/lib/format';
import {
  APP_VERSION,
  GITHUB_LATEST_RELEASE_PAGE,
  applyAppUpdate,
  checkForAppUpdate,
  checkForAppUpdateSmart,
  getInstalledAppVersion,
  openLatestReleaseInBrowser,
  readCachedUpdateCheck,
  subscribeNativeUpdateEvents,
  type AppUpdateInfo,
} from '@/lib/appUpdater';
import { isNativeApp } from '@/lib/native';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import type {
  AppSettings,
  DutyManualMode,
  DutySchedule,
  DutySlot,
  OwnerSettings,
  Product,
  WageItem,
} from '@/types';

import { AboutDeveloperModal, DEFAULT_DEVELOPER_PHOTO } from '@/components/AboutDeveloperModal';

const ExpenseManagerPanel = lazy(() =>
  import('@/components/ExpenseManagerPanel').then((m) => ({ default: m.ExpenseManagerPanel })),
);
const DutyStatusModal = lazy(() =>
  import('@/components/DutyStatusModal').then((m) => ({ default: m.DutyStatusModal })),
);

function parseCommaList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );
}

export const SettingsPage: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const { theme, themeId, setThemeId, toggleTheme } = useTheme();
  const { hapticEnabled, toggleHaptic } = useHapticSetting();
  const { user, staff, isOwner, signOut } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const { data: settings } = useSettings();
  const { data: products = [] } = useProducts();
  const { data: sizes = [] } = useSizes();
  const { data: productCosts = [] } = useProductCosts();
  const { data: ownerSettings } = useOwnerSettings();
  const { data: staffList = [] } = useStaffList();
  const { data: teamAdminList } = useTeamMembersWithEmail();
  const updateDuty = useUpdateStaffDutySchedule();
  const mergeRemoveStaff = useMergeAndRemoveStaff();
  const clock = useDhakaClock();

  const [compName, setCompName] = useState('SheVeils');
  const [compAddr, setCompAddr] = useState('Dhaka, Bangladesh');
  const [compPhone, setCompPhone] = useState('');
  const [compLogo, setCompLogo] = useState('');
  const [teamVisible, setTeamVisible] = useState(false);

  const [delInside, setDelInside] = useState(80);
  const [delOutside, setDelOutside] = useState(120);

  const [adDailyUsd, setAdDailyUsd] = useState(10);
  const [usdRate, setUsdRate] = useState(150);
  const [wages, setWages] = useState<WageItem[]>([]);
  const [newWageName, setNewWageName] = useState('');
  const [newWageMonthly, setNewWageMonthly] = useState('');

  // Add Product state
  const [newProdName, setNewProdName] = useState('');
  const [newProdShort, setNewProdShort] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdCost, setNewProdCost] = useState('');
  const [newProdVariants, setNewProdVariants] = useState('');
  const [newProdSizes, setNewProdSizes] = useState('');

  // Edit / Delete Product state
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editProdName, setEditProdName] = useState('');
  const [editProdShort, setEditProdShort] = useState('');
  const [editProdPrice, setEditProdPrice] = useState('');
  const [editProdCost, setEditProdCost] = useState('');
  const [editProdVariants, setEditProdVariants] = useState('');
  const [editProdSizes, setEditProdSizes] = useState('');
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<string | null>(null);

  const [newSizeName, setNewSizeName] = useState('');
  const [busy, setBusy] = useState(false);

  // App Update Checker state (Google/Meta-style cache hydration + background smart check)
  const [currentVersion, setCurrentVersion] = useState<string>(APP_VERSION);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(() =>
    readCachedUpdateCheck(APP_VERSION),
  );
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [updateFallbackModalOpen, setUpdateFallbackModalOpen] = useState(false);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);
  const [dutyModalOpen, setDutyModalOpen] = useState(false);
  const [editingStaffDutyId, setEditingStaffDutyId] = useState<string | null>(null);
  const [staffDutyDraft, setStaffDutyDraft] = useState<DutySchedule>(() =>
    normalizeDutySchedule(null),
  );
  const [removingStaffId, setRemovingStaffId] = useState<string | null>(null);
  const [mergeTargetStaffId, setMergeTargetStaffId] = useState<string>('');
  const [openSection, setOpenSection] = useState<
    'duty' | 'appearance' | 'company' | 'delivery' | 'expenses' | 'products' | 'sizes' | 'backup' | null
  >(null);

  const toggleSection = (
    id: 'duty' | 'appearance' | 'company' | 'delivery' | 'expenses' | 'products' | 'sizes' | 'backup',
  ) => {
    triggerHaptic('light');
    setOpenSection((prev) => (prev === id ? null : id));
  };

  useEffect(() => {
    let mounted = true;
    getInstalledAppVersion().then((ver) => {
      if (!mounted || !ver) return;
      setCurrentVersion(ver);
      const cached = readCachedUpdateCheck(ver);
      if (cached) setUpdateInfo(cached);
      checkForAppUpdateSmart(false).then((smartRes) => {
        if (mounted && smartRes) {
          setCurrentVersion(smartRes.currentVersion);
          setUpdateInfo(smartRes);
        }
      });
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeNativeUpdateEvents((ev) => {
      if (ev.state === 'downloading') {
        setDownloadingUpdate(true);
        setDownloadProgress(ev.progress || 0);
      } else if (ev.state === 'installing') {
        setDownloadingUpdate(false);
        setDownloadProgress(100);
        showToast(
          lang === 'bn'
            ? 'ইনস্টলার খোলা হচ্ছে — "Update" চাপুন'
            : 'Opening installer — tap Update',
        );
      } else if (ev.state === 'permission_required') {
        setDownloadingUpdate(false);
        showToast(
          lang === 'bn'
            ? 'সেটিংস থেকে "Install unknown apps" অনুমতি দিন'
            : 'Please allow "Install unknown apps" to update',
          { variant: 'info', durationMs: 5000 },
        );
      } else if (ev.state === 'error') {
        setDownloadingUpdate(false);
        const rawErr = String(ev.message || '');
        if (rawErr.includes('404')) {
          showToast(
            lang === 'bn'
              ? 'এই রিলিজে APK ফাইল পাওয়া যায়নি (বিল্ড চলতে পারে) — রিলিজ পেজ খুলুন'
              : 'APK not uploaded to this release yet — open GitHub Release',
            { variant: 'error', durationMs: 4500 },
          );
          setUpdateFallbackModalOpen(true);
        } else {
          showToast(rawErr || (lang === 'bn' ? 'আপডেট ডাউনলোড ব্যর্থ' : 'Update download failed'), {
            variant: 'error',
          });
        }
      }
    });
    return unsub;
  }, [lang, showToast]);

  const handleCheckUpdates = async () => {
    triggerHaptic('light');
    setCheckingUpdate(true);
    setUpdateFallbackModalOpen(false);
    try {
      const info = await checkForAppUpdate();
      setCurrentVersion(info.currentVersion);
      setUpdateInfo(info);
      if (info.hasUpdate) {
        triggerHaptic('success');
        showToast(
          lang === 'bn'
            ? `নতুন ভার্সন v${info.latestVersion} পাওয়া গেছে!`
            : `New version v${info.latestVersion} is available!`,
        );
      } else {
        showToast(
          lang === 'bn'
            ? 'আপনি সর্বশেষ ভার্সনটিই ব্যবহার করছেন!'
            : 'You are using the latest version!',
        );
      }
    } catch {
      triggerHaptic('light');
      setUpdateFallbackModalOpen(true);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    triggerHaptic('medium');
    setDownloadingUpdate(true);
    setDownloadProgress(0);
    try {
      const mode = await applyAppUpdate(updateInfo);
      if (mode === 'apk_download') {
        setDownloadingUpdate(false);
        showToast(
          lang === 'bn'
            ? 'APK ডাউনলোড শুরু হয়েছে — ডাউনলোড শেষে ফাইলটি ইনস্টল করুন'
            : 'APK download started — tap downloaded file to update',
        );
      } else if (mode === 'web_reload') {
        setDownloadingUpdate(false);
      }
    } catch (err) {
      setDownloadingUpdate(false);
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    }
  };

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

  const toggleSizeToken = (currentRaw: string, sz: string, setter: (val: string) => void) => {
    const arr = parseCommaList(currentRaw);
    const exists = arr.includes(sz);
    const next = exists ? arr.filter((x) => x !== sz) : [...arr, sz];
    setter(next.join(', '));
  };

  const persistSettingsPatchOffline = async (
    patch: Record<string, unknown>,
    nextSettings: AppSettings,
  ) => {
    qc.setQueryData(['settings'], nextSettings);
    writeLocalJson('settings', nextSettings);
    await enqueuePendingAppAction({
      id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'update_settings',
      patch,
      createdAt: new Date().toISOString(),
    });
    await refreshPendingQueueStats();
  };

  const getCurrentSettingsBase = (): AppSettings =>
    qc.getQueryData<AppSettings>(['settings']) ||
    settings || {
      id: 1,
      company: {
        name: compName.trim() || 'SheVeils',
        address: compAddr.trim(),
        phone: compPhone.trim(),
        logo_path: compLogo,
      },
      delivery: { inside: delInside, outside: delOutside },
      team_sales_visible: teamVisible,
    };

  const saveProductSizesMap = async (nextProductSizes: Record<string, string[]>) => {
    const cur = getCurrentSettingsBase();
    const baseCompany = cur.company || {
      name: compName.trim() || 'SheVeils',
      address: compAddr.trim(),
      phone: compPhone.trim(),
      logo_path: compLogo,
    };
    const nextCompany = {
      ...baseCompany,
      product_sizes: nextProductSizes,
    };
    const nextSettings: AppSettings = { ...cur, company: nextCompany };
    const patch = { company: nextCompany };

    if (!navigator.onLine) {
      await persistSettingsPatchOffline(patch, nextSettings);
      return;
    }

    try {
      const { error } = await supabase.from('settings').update(patch).eq('id', 1);
      if (error) {
        if (isNetworkError(error)) {
          await persistSettingsPatchOffline(patch, nextSettings);
          return;
        }
        throw error;
      }
      qc.setQueryData(['settings'], nextSettings);
      writeLocalJson('settings', nextSettings);
      await qc.invalidateQueries({ queryKey: ['settings'] });
    } catch (err) {
      if (isNetworkError(err)) {
        await persistSettingsPatchOffline(patch, nextSettings);
        return;
      }
      throw err;
    }
  };

  const saveCompanySettings = async () => {
    if (!isOwner) return;
    setBusy(true);
    try {
      const cur = getCurrentSettingsBase();
      const nextCompany = {
        ...(cur.company || {}),
        name: compName.trim() || 'SheVeils',
        address: compAddr.trim(),
        phone: compPhone.trim(),
        logo_path: compLogo,
      };
      const patch = { company: nextCompany, team_sales_visible: teamVisible };
      const nextSettings: AppSettings = {
        ...cur,
        company: nextCompany,
        team_sales_visible: teamVisible,
      };

      if (!navigator.onLine) {
        await persistSettingsPatchOffline(patch, nextSettings);
        showToast(lang === 'bn' ? 'অফলাইনে সেভ হয়েছে' : 'Saved offline');
        return;
      }

      const { error } = await supabase.from('settings').update(patch).eq('id', 1);
      if (error) {
        if (isNetworkError(error)) {
          await persistSettingsPatchOffline(patch, nextSettings);
          showToast(lang === 'bn' ? 'অফলাইনে সেভ হয়েছে' : 'Saved offline');
          return;
        }
        throw error;
      }
      qc.setQueryData(['settings'], nextSettings);
      writeLocalJson('settings', nextSettings);
      await qc.invalidateQueries({ queryKey: ['settings'] });
      showToast(lang === 'bn' ? 'সেটিংস সেভ হয়েছে' : 'Settings saved');
    } catch (err) {
      if (isNetworkError(err)) {
        const cur = getCurrentSettingsBase();
        const nextCompany = {
          ...(cur.company || {}),
          name: compName.trim() || 'SheVeils',
          address: compAddr.trim(),
          phone: compPhone.trim(),
          logo_path: compLogo,
        };
        await persistSettingsPatchOffline(
          { company: nextCompany, team_sales_visible: teamVisible },
          { ...cur, company: nextCompany, team_sales_visible: teamVisible },
        );
        showToast(lang === 'bn' ? 'অফলাইনে সেভ হয়েছে' : 'Saved offline');
      } else {
        showToast((err as Error).message, { variant: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTeamVisible = async (next: boolean) => {
    if (!isOwner) return;
    setTeamVisible(next);
    const cur = getCurrentSettingsBase();
    const patch = { team_sales_visible: next };
    const nextSettings: AppSettings = { ...cur, team_sales_visible: next };
    try {
      if (!navigator.onLine) {
        await persistSettingsPatchOffline(patch, nextSettings);
        showToast(lang === 'bn' ? 'অফলাইনে আপডেট হয়েছে' : 'Updated offline');
        return;
      }
      const { error } = await supabase.from('settings').update(patch).eq('id', 1);
      if (error) {
        if (isNetworkError(error)) {
          await persistSettingsPatchOffline(patch, nextSettings);
          showToast(lang === 'bn' ? 'অফলাইনে আপডেট হয়েছে' : 'Updated offline');
          return;
        }
        throw error;
      }
      qc.setQueryData(['settings'], nextSettings);
      writeLocalJson('settings', nextSettings);
      await qc.invalidateQueries({ queryKey: ['settings'] });
      await qc.invalidateQueries({ queryKey: ['sales_summary'] });
      showToast(lang === 'bn' ? 'আপডেট হয়েছে' : 'Updated');
    } catch (err) {
      if (isNetworkError(err)) {
        await persistSettingsPatchOffline(patch, nextSettings);
        showToast(lang === 'bn' ? 'অফলাইনে আপডেট হয়েছে' : 'Updated offline');
      } else {
        showToast((err as Error).message, { variant: 'error' });
      }
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isOwner) return;
    if (!navigator.onLine) {
      showToast(
        lang === 'bn' ? 'ছবি আপলোড করতে ইন্টারনেট সংযোগ প্রয়োজন' : 'Internet connection required to upload logo',
        { variant: 'error' },
      );
      return;
    }
    setBusy(true);
    try {
      const oldPath = compLogo;
      const newPath = await uploadCompanyLogo(file);
      setCompLogo(newPath);
      const { error } = await supabase
        .from('settings')
        .update({
          company: {
            ...(settings?.company || {}),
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
    const cur = getCurrentSettingsBase();
    const patch = { delivery: { inside: delInside, outside: delOutside } };
    const nextSettings: AppSettings = { ...cur, delivery: { inside: delInside, outside: delOutside } };
    try {
      if (!navigator.onLine) {
        await persistSettingsPatchOffline(patch, nextSettings);
        showToast(lang === 'bn' ? 'ডেলিভারি চার্জ অফলাইনে সেভ হয়েছে' : 'Delivery charges saved offline');
        return;
      }
      const { error } = await supabase.from('settings').update(patch).eq('id', 1);
      if (error) {
        if (isNetworkError(error)) {
          await persistSettingsPatchOffline(patch, nextSettings);
          showToast(lang === 'bn' ? 'ডেলিভারি চার্জ অফলাইনে সেভ হয়েছে' : 'Delivery charges saved offline');
          return;
        }
        throw error;
      }
      qc.setQueryData(['settings'], nextSettings);
      writeLocalJson('settings', nextSettings);
      await qc.invalidateQueries({ queryKey: ['settings'] });
      showToast(lang === 'bn' ? 'ডেলিভারি চার্জ সেভ হয়েছে' : 'Delivery charges saved');
    } catch (err) {
      if (isNetworkError(err)) {
        await persistSettingsPatchOffline(patch, nextSettings);
        showToast(lang === 'bn' ? 'ডেলিভারি চার্জ অফলাইনে সেভ হয়েছে' : 'Delivery charges saved offline');
      } else {
        showToast((err as Error).message, { variant: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveExpenses = async () => {
    if (!isOwner) return;
    setBusy(true);
    const nextExpense = {
      ...(ownerSettings?.expense || {}),
      adDailyUsd,
      usdRate,
      wages,
    };
    const nextOwner: OwnerSettings = { id: 1, expense: nextExpense };

    const queueOfflineExpenses = async () => {
      qc.setQueryData(['owner_settings'], nextOwner);
      writeLocalJson('owner_settings', nextOwner);
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'upsert_owner_settings',
        expense: nextExpense,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
      showToast(lang === 'bn' ? 'খরচের সেটিংস অফলাইনে সেভ হয়েছে' : 'Expense settings saved offline');
    };

    try {
      if (!navigator.onLine) {
        await queueOfflineExpenses();
        return;
      }
      const { error } = await supabase.from('owner_settings').upsert({
        id: 1,
        expense: nextExpense,
      });
      if (error) {
        if (isNetworkError(error)) {
          await queueOfflineExpenses();
          return;
        }
        throw error;
      }
      qc.setQueryData(['owner_settings'], nextOwner);
      writeLocalJson('owner_settings', nextOwner);
      await qc.invalidateQueries({ queryKey: ['owner_settings'] });
      await qc.invalidateQueries({ queryKey: ['profit_summary'] });
      showToast(lang === 'bn' ? 'খরচের সেটিংস সেভ হয়েছে' : 'Expense settings saved');
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOfflineExpenses();
      } else {
        showToast((err as Error).message, { variant: 'error' });
      }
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

  const requireOnlineForCatalog = () => {
    if (navigator.onLine) return true;
    showToast(
      lang === 'bn'
        ? 'প্রোডাক্ট বা সাইজ পরিবর্তন করতে ইন্টারনেট সংযোগ প্রয়োজন'
        : 'Internet connection is required for catalog changes',
      { variant: 'error' },
    );
    return false;
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !newProdName.trim() || !newProdShort.trim()) return;
    if (!requireOnlineForCatalog()) return;
    setBusy(true);
    try {
      const variants = parseCommaList(newProdVariants);
      const customSizes = parseCommaList(newProdSizes);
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

        if (customSizes.length > 0) {
          const curMap = { ...(settings?.company?.product_sizes || {}) };
          curMap[data.id] = customSizes;
          await saveProductSizesMap(curMap);
        }
      }

      setNewProdName('');
      setNewProdShort('');
      setNewProdPrice('');
      setNewProdCost('');
      setNewProdVariants('');
      setNewProdSizes('');
      await qc.invalidateQueries({ queryKey: ['products'] });
      await qc.invalidateQueries({ queryKey: ['product_costs'] });
      showToast(t('added'));
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const startEditProduct = (prod: Product) => {
    setEditingProdId(prod.id);
    setEditProdName(prod.name);
    setEditProdShort(prod.short);
    setEditProdPrice(String(prod.price ?? 0));
    setEditProdCost(String(costMap.get(prod.id) ?? 0));
    setEditProdVariants((prod.variants || []).join(', '));
    const configuredSizes = settings?.company?.product_sizes?.[prod.id] || prod.sizes || [];
    setEditProdSizes(configuredSizes.join(', '));
    setConfirmDeleteProdId(null);
  };

  const handleSaveEditProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !editingProdId || !editProdName.trim() || !editProdShort.trim()) return;
    if (!requireOnlineForCatalog()) return;
    setBusy(true);
    try {
      const variants = parseCommaList(editProdVariants);
      const customSizes = parseCommaList(editProdSizes);

      const { error } = await supabase
        .from('products')
        .update({
          name: editProdName.trim(),
          short: editProdShort.trim().toUpperCase(),
          price: Math.max(0, Number(editProdPrice) || 0),
          variants,
        })
        .eq('id', editingProdId);
      if (error) throw error;

      const { error: costErr } = await supabase.from('product_costs').upsert({
        product_id: editingProdId,
        cost: Math.max(0, Number(editProdCost) || 0),
      });
      if (costErr) throw costErr;

      const nextSizeMap = { ...(settings?.company?.product_sizes || {}) };
      if (customSizes.length > 0) {
        nextSizeMap[editingProdId] = customSizes;
      } else {
        delete nextSizeMap[editingProdId];
      }
      await saveProductSizesMap(nextSizeMap);

      setEditingProdId(null);
      await qc.invalidateQueries({ queryKey: ['products'] });
      await qc.invalidateQueries({ queryKey: ['product_costs'] });
      await qc.invalidateQueries({ queryKey: ['profit_summary'] });
      showToast(lang === 'bn' ? 'প্রোডাক্ট আপডেট হয়েছে' : 'Product updated');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProduct = async (prod: Product) => {
    if (!isOwner) return;
    if (!requireOnlineForCatalog()) return;
    triggerHaptic('warning');
    setBusy(true);
    try {
      const { error } = await supabase.from('products').delete().eq('id', prod.id);
      if (error) throw error;

      if (prod.image_path) {
        await removeMediaPath(prod.image_path);
      }

      if (settings?.company?.product_sizes?.[prod.id]) {
        const nextSizeMap = { ...(settings.company.product_sizes || {}) };
        delete nextSizeMap[prod.id];
        await saveProductSizesMap(nextSizeMap);
      }

      setConfirmDeleteProdId(null);
      if (editingProdId === prod.id) setEditingProdId(null);
      await qc.invalidateQueries({ queryKey: ['products'] });
      await qc.invalidateQueries({ queryKey: ['product_costs'] });
      showToast(lang === 'bn' ? 'প্রোডাক্ট মুছে ফেলা হয়েছে' : 'Product deleted');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleProductImageUpload = async (prod: Product, file: File) => {
    if (!isOwner) return;
    if (!requireOnlineForCatalog()) return;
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

  const handleToggleProductActive = async (prod: Product) => {
    if (!isOwner) return;
    if (!requireOnlineForCatalog()) return;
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
    if (!requireOnlineForCatalog()) return;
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
    if (!requireOnlineForCatalog()) return;
    triggerHaptic('warning');
    try {
      const { error } = await supabase.from('sizes').delete().eq('name', sizeName);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['sizes'] });
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const logoUrl = getMediaUrl(compLogo);
  const devPhotoUrl = getMediaUrl(settings?.company?.developer_photo_path);
  const activeThemeObj = APP_THEMES.find((o) => o.id === themeId) || APP_THEMES[0];

  return (
    <div className="space-y-2.5 pb-4">
      {/* Staff Profile Card */}
      <section className="glass-panel rounded-3xl p-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-[var(--text)] truncate">
            {staff?.name || user?.email}
          </div>
          <div className="text-xs text-[var(--text-soft)] truncate">{user?.email}</div>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-bold shrink-0 ${
            isOwner
              ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
              : 'glass-sub text-[var(--text-soft)]'
          }`}
        >
          {isOwner ? 'Owner' : 'Staff'}
        </span>
      </section>

      {/* Smart App Updater Card (Compact 1-row, auto-expands when update available) */}
      <section className="glass-panel rounded-3xl p-2 space-y-2">
        <button
          type="button"
          disabled={checkingUpdate || downloadingUpdate}
          onClick={handleCheckUpdates}
          className="w-full p-2 rounded-2xl flex items-center justify-between gap-2.5 cursor-pointer tactile disabled:opacity-70 text-left"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span
              className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                updateInfo?.hasUpdate
                  ? 'bg-[var(--primary)]/14 text-[var(--primary)]'
                  : updateInfo && !updateInfo.hasUpdate
                    ? 'bg-emerald-500/14 text-emerald-600 dark:text-emerald-400'
                    : 'bg-[var(--primary)]/12 text-[var(--primary)]'
              }`}
            >
              {checkingUpdate ? (
                <Loader2 className="w-4.5 h-4.5 animate-spin" />
              ) : updateInfo && !updateInfo.hasUpdate ? (
                <ShieldCheck className="w-4.5 h-4.5" />
              ) : (
                <Smartphone className="w-4.5 h-4.5" />
              )}
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
                {lang === 'bn' ? 'অ্যাপ আপডেট ও ভার্সন' : 'App Updates & Version'}
              </span>
              <span className="block text-[11px] text-[var(--text-soft)] truncate tabular-nums">
                {checkingUpdate
                  ? lang === 'bn'
                    ? 'সর্বশেষ ভার্সন যাচাই করা হচ্ছে...'
                    : 'Checking latest release...'
                  : updateInfo?.hasUpdate
                    ? lang === 'bn'
                      ? `নতুন আপডেট v${updateInfo.latestVersion} প্রস্তুত (বর্তমান: v${currentVersion})`
                      : `Update v${updateInfo.latestVersion} available (Current: v${currentVersion})`
                    : updateInfo && !updateInfo.hasUpdate
                      ? lang === 'bn'
                        ? `সর্বশেষ ভার্সনে আছেন · v${currentVersion}`
                        : `Up to date · v${currentVersion}`
                      : lang === 'bn'
                        ? `বর্তমান ভার্সন v${currentVersion} · ট্যাপ করে চেক করুন`
                        : `Installed v${currentVersion} · Tap to check`}
              </span>
            </span>
          </span>

          <span className="inline-flex items-center gap-1.5 shrink-0">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                updateInfo?.hasUpdate
                  ? 'bg-[var(--primary)]/14 text-[var(--primary)] border border-[var(--primary)]/35'
                  : updateInfo && !updateInfo.hasUpdate
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35'
                    : 'bg-[var(--primary)]/12 text-[var(--primary)]'
              }`}
            >
              {updateInfo?.hasUpdate
                ? `New • v${updateInfo.latestVersion}`
                : `v${currentVersion}`}
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--text-soft)]" />
          </span>
        </button>

        {updateInfo?.hasUpdate && (
          <div className="p-3 rounded-2xl glass-sub space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-xs font-extrabold text-emerald-700 dark:text-emerald-300 truncate">
                  {updateInfo.releaseName}
                </span>
                <span className="block text-[10.5px] font-semibold text-[var(--text-soft)] tabular-nums">
                  {lang === 'bn'
                    ? `ইনস্টলড: v${currentVersion} → নতুন: v${updateInfo.latestVersion}`
                    : `Installed: v${currentVersion} → New: v${updateInfo.latestVersion}`}
                </span>
              </div>
              {updateInfo.apkSize && (
                <span className="text-[11px] font-semibold text-[var(--text-soft)] tabular-nums shrink-0">
                  {(updateInfo.apkSize / (1024 * 1024)).toFixed(1)} MB
                </span>
              )}
            </div>

            {updateInfo.releaseNotes && (
              <p className="text-[11px] text-[var(--text-soft)] whitespace-pre-line line-clamp-4 m-0">
                {updateInfo.releaseNotes}
              </p>
            )}

            {downloadingUpdate && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-bold text-[var(--primary)] tabular-nums">
                  <span>{lang === 'bn' ? 'ডাউনলোড হচ্ছে...' : 'Downloading update...'}</span>
                  <span>{downloadProgress}%</span>
                </div>
                <div className="h-2 rounded-full glass-card overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--primary)] transition-all duration-200"
                    style={{ width: `${Math.max(8, downloadProgress)}%` }}
                  />
                </div>
              </div>
            )}

            {isNativeApp() && !updateInfo.apkUrl ? (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 m-0">
                  {lang === 'bn'
                    ? 'রিলিজ তৈরি হয়েছে, তবে APK ফাইল এখনো আপলোড হয়নি (GitHub Actions-এ বিল্ড চলতে পারে)। কয়েক মিনিট পর আবার চেক করুন অথবা রিলিজ পেজ দেখুন।'
                    : 'Release is published, but the APK file is not attached yet (build may still be running). Check again shortly or open the release page.'}
                </p>
                <button
                  type="button"
                  onClick={() => openLatestReleaseInBrowser()}
                  className="w-full py-2.5 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile shadow-sm"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>
                    {lang === 'bn' ? 'GitHub Release পেজ দেখুন' : 'View GitHub Release'}
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={downloadingUpdate}
                onClick={handleInstallUpdate}
                className="w-full py-2.5 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile shadow-sm disabled:opacity-60"
              >
                {downloadingUpdate ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isNativeApp() ? (
                  <Download className="w-4 h-4" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>
                  {downloadingUpdate
                    ? lang === 'bn'
                      ? `ডাউনলোড হচ্ছে (${downloadProgress}%)...`
                      : `Downloading (${downloadProgress}%)...`
                    : isNativeApp()
                      ? lang === 'bn'
                        ? `v${updateInfo.latestVersion} ডাউনলোড ও ইনস্টল করুন`
                        : `Download & Install v${updateInfo.latestVersion}`
                      : lang === 'bn'
                        ? 'এখনই আপডেট ও রিলোড করুন'
                        : 'Update & Reload Now'}
                </span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* 1. Duty Time & Team Schedule (Collapsible) */}
      {(() => {
        const selfMember = staffList.find((m) => m.id === (user?.id || staff?.id)) || staff;
        const selfSched = resolveStaffDutySchedule(selfMember, settings);
        const selfEval = evaluateDutyStatus(selfSched, clock);
        const isOpen = openSection === 'duty';

        return (
          <section className="glass-panel rounded-3xl overflow-hidden">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => toggleSection('duty')}
              className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left tactile"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-9 h-9 rounded-2xl border flex items-center justify-center shrink-0 ${
                    selfEval.isOnDuty
                      ? 'bg-emerald-500/14 border-emerald-500/35'
                      : 'glass-sub border-[var(--border-subtle)]'
                  }`}
                >
                  <span
                    className={`w-3 h-3 rounded-full ${
                      selfEval.isOnDuty
                        ? 'bg-emerald-500 shadow-[0_0_8px_2px_rgba(16,185,129,0.55)] animate-pulse'
                        : 'bg-slate-400 dark:bg-slate-500'
                    }`}
                  />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
                    {lang === 'bn' ? 'ডিউটি টাইম ও টিম শিডিউল' : 'Duty Time & Team Schedule'}
                  </span>
                  <span className="block text-[11px] text-[var(--text-soft)] tabular-nums truncate">
                    {selfSched.enabled ? `${formatDutyWindow(selfSched, lang)} · ` : ''}
                    {getDutySummaryText(selfEval, lang)}
                  </span>
                </span>
              </span>

              <ChevronDown
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
                  isOpen ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {isOpen && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl glass-sub">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text)]">
                      {lang === 'bn' ? 'আপনার নিজের ডিউটি' : 'Your Duty Schedule'}
                    </div>
                    <div className="text-[11px] text-[var(--text-soft)] tabular-nums truncate">
                      {getDutySummaryText(selfEval, lang)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setDutyModalOpen(true);
                    }}
                    className="px-3 py-2 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tactile shrink-0"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'সেট / পরিবর্তন' : 'Manage'}</span>
                  </button>
                </div>

            {isOwner && staffList.length > 0 && (() => {
              const adminEmailMap = new Map(
                (teamAdminList || []).map((m) => [m.id, m]),
              );
              const mergedTeam = staffList.map((m) => ({
                ...m,
                email: adminEmailMap.get(m.id)?.email || m.email || null,
                created_at: adminEmailMap.get(m.id)?.created_at || m.created_at,
              }));
              const nameCounts = new Map<string, number>();
              for (const m of mergedTeam) {
                const key = (m.name || '').trim().toLowerCase();
                nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
              }
              const hasDuplicateNames = Array.from(nameCounts.values()).some((c) => c > 1);

              return (
              <div className="pt-2.5 border-t border-dashed border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between text-[11.5px] font-bold text-[var(--text-soft)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[var(--primary)]" />
                    <span>{lang === 'bn' ? 'টিম শিডিউল ও সদস্য (Owner)' : 'Team Duty & Members'}</span>
                  </span>
                  <span className="tabular-nums text-[10.5px]">
                    {mergedTeam.length} {lang === 'bn' ? 'জন' : 'members'}
                  </span>
                </div>

                {hasDuplicateNames && (
                  <div className="p-2.5 rounded-2xl bg-amber-500/12 border border-amber-500/35 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {lang === 'bn'
                        ? 'একই নামে একাধিক অ্যাকাউন্ট আছে। পুরাতন ডুপ্লিকেট অ্যাকাউন্টের পাশে ডিলিট বাটনে চেপে সব পুরাতন অর্ডার আসল অ্যাকাউন্টে মার্জ করে সরিয়ে ফেলতে পারেন।'
                        : 'Duplicate team names detected. Tap the delete icon on any old duplicate account to merge its orders into the active account and remove it.'}
                    </span>
                  </div>
                )}

                <div className="space-y-1.5">
                  {mergedTeam.map((member) => {
                    const sched = resolveStaffDutySchedule(member, settings);
                    const ev = evaluateDutyStatus(sched, clock);
                    const isEditingMember = editingStaffDutyId === member.id;
                    const isRemovingMember = removingStaffId === member.id;
                    const isSelf = member.id === user?.id;
                    const isDuplicateName = (nameCounts.get((member.name || '').trim().toLowerCase()) || 0) > 1;
                    const otherMembers = mergedTeam.filter((x) => x.id !== member.id);

                    return (
                      <div key={member.id} className="rounded-2xl glass-sub p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                ev.isOnDuty
                                  ? 'bg-emerald-500 shadow-[0_0_8px_2px_rgba(16,185,129,0.6)] animate-pulse'
                                  : 'bg-slate-400 dark:bg-slate-500'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[var(--text)] truncate flex items-center gap-1.5">
                                <span className="truncate">{member.name}</span>
                                <span className="text-[10px] font-semibold text-[var(--text-soft)] shrink-0">
                                  ({member.role === 'owner' ? 'Owner' : 'Staff'})
                                </span>
                                {isSelf && (
                                  <span className="text-[10px] font-extrabold text-[var(--primary)] shrink-0">
                                    · {lang === 'bn' ? 'আপনি' : 'You'}
                                  </span>
                                )}
                              </div>
                              {(member.email || isDuplicateName) && (
                                <div className="text-[10px] font-semibold text-[var(--text-soft)] tabular-nums truncate">
                                  {member.email
                                    ? member.email
                                    : `${member.created_at ? formatDateShort(member.created_at, lang) : ''} · ID: ${member.id.slice(0, 6)}`}
                                </div>
                              )}
                              <div className="text-[10.5px] text-[var(--text-soft)] tabular-nums truncate flex items-center gap-1.5">
                                <span className="truncate">
                                  {sched.enabled
                                    ? `${formatDutyWindow(sched, lang)} · ${getDutySummaryText(ev, lang)}`
                                    : getDutySummaryText(ev, lang)}
                                </span>
                                {sched.enabled && getDutySlots(sched).length > 1 && (
                                  <span className="px-1.5 py-0.2 rounded-md bg-[var(--primary)]/12 text-[var(--primary)] text-[9.5px] font-extrabold shrink-0">
                                    {getDutySlots(sched).length}×
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('light');
                                setRemovingStaffId(null);
                                if (isEditingMember) {
                                  setEditingStaffDutyId(null);
                                } else {
                                  setEditingStaffDutyId(member.id);
                                  setStaffDutyDraft(normalizeDutySchedule(sched));
                                }
                              }}
                              className="px-2.5 py-1 rounded-xl glass-card text-[11px] font-bold text-[var(--primary)] cursor-pointer tactile shrink-0"
                            >
                              {isEditingMember
                                ? t('cancel')
                                : lang === 'bn'
                                  ? 'সময় দিন'
                                  : 'Edit'}
                            </button>

                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('warning');
                                  setEditingStaffDutyId(null);
                                  if (isRemovingMember) {
                                    setRemovingStaffId(null);
                                  } else {
                                    const sameNameMatch = otherMembers.find(
                                      (x) =>
                                        (x.name || '').trim().toLowerCase() ===
                                        (member.name || '').trim().toLowerCase(),
                                    );
                                    setRemovingStaffId(member.id);
                                    setMergeTargetStaffId(sameNameMatch?.id || otherMembers[0]?.id || '');
                                  }
                                }}
                                title={lang === 'bn' ? 'ডুপ্লিকেট সরান / মার্জ' : 'Merge & Remove'}
                                aria-label={lang === 'bn' ? 'ডুপ্লিকেট সরান' : 'Remove member'}
                                className={`w-7 h-7 rounded-xl flex items-center justify-center cursor-pointer tactile shrink-0 ${
                                  isRemovingMember
                                    ? 'bg-red-600 text-white'
                                    : isDuplicateName
                                      ? 'bg-red-500/15 text-[var(--danger)] border border-red-500/30'
                                      : 'bg-red-500/10 text-[var(--danger)]'
                                }`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {isRemovingMember && !isSelf && (
                          <div className="p-2.5 rounded-xl bg-red-500/8 border border-red-500/30 space-y-2">
                            <div className="text-[11px] font-bold text-[var(--danger)] flex items-center gap-1.5">
                              <GitMerge className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {lang === 'bn'
                                  ? `${member.name}-এর এই ডুপ্লিকেট অ্যাকাউন্টটি সরাবেন?`
                                  : `Remove this ${member.name} account?`}
                              </span>
                            </div>

                            {otherMembers.length > 0 && (
                              <div className="space-y-1">
                                <label className="block text-[10.5px] font-semibold text-[var(--text-soft)]">
                                  {lang === 'bn'
                                    ? 'পুরাতন অর্ডারগুলো কোন অ্যাকাউন্টে মার্জ হবে:'
                                    : 'Transfer existing orders to:'}
                                </label>
                                <select
                                  value={mergeTargetStaffId}
                                  onChange={(e) => setMergeTargetStaffId(e.target.value)}
                                  className="w-full px-2.5 py-1.5 rounded-xl glass-input text-xs font-bold text-[var(--text)]"
                                >
                                  {otherMembers.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                      {opt.name} ({opt.role === 'owner' ? 'Owner' : 'Staff'})
                                      {opt.email ? ` · ${opt.email}` : ` · ${opt.id.slice(0, 6)}`}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={mergeRemoveStaff.isPending}
                                onClick={() => {
                                  triggerHaptic('warning');
                                  mergeRemoveStaff.mutate(
                                    {
                                      removeId: member.id,
                                      keepId: mergeTargetStaffId || null,
                                    },
                                    {
                                      onSuccess: () => {
                                        setRemovingStaffId(null);
                                        triggerHaptic('success');
                                        showToast(
                                          lang === 'bn'
                                            ? 'অর্ডার মার্জ করে ডুপ্লিকেট অ্যাকাউন্ট সরানো হয়েছে'
                                            : 'Orders merged and duplicate account removed',
                                        );
                                      },
                                      onError: (err) =>
                                        showToast((err as Error).message, { variant: 'error' }),
                                    },
                                  );
                                }}
                                className="flex-1 py-2 rounded-xl bg-red-600 text-white text-[11px] font-bold cursor-pointer tactile disabled:opacity-60"
                              >
                                {mergeRemoveStaff.isPending
                                  ? '...'
                                  : lang === 'bn'
                                    ? 'মার্জ করে ডিলিট করুন'
                                    : 'Merge & Remove'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRemovingStaffId(null)}
                                className="px-3 py-2 rounded-xl glass-card text-[11px] font-bold text-[var(--text-soft)] cursor-pointer tactile"
                              >
                                {t('cancel')}
                              </button>
                            </div>
                          </div>
                        )}

                        {isEditingMember && (() => {
                          const memberDraftSlots = getDutySlots(staffDutyDraft);
                          const memberTotalMins = getTotalDutyMinutes(memberDraftSlots);
                          const applyMemberSlots = (nextSlots: DutySlot[]) => {
                            const safe =
                              nextSlots.length > 0
                                ? nextSlots.slice(0, 6)
                                : [{ startTime: '08:00', endTime: '15:00' }];
                            setStaffDutyDraft((prev) => ({
                              ...prev,
                              enabled: true,
                              manualMode: 'auto',
                              startTime: safe[0].startTime,
                              endTime: safe[0].endTime,
                              slots: safe,
                            }));
                          };
                          return (
                            <div className="p-2.5 rounded-xl glass-card border border-[var(--primary)]/25 space-y-2.5">
                              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl glass-sub">
                                {(
                                  [
                                    ['auto', lang === 'bn' ? 'অটো' : 'Auto'],
                                    ['on', lang === 'bn' ? 'অন' : 'Force ON'],
                                    ['off', lang === 'bn' ? 'অফ' : 'Force OFF'],
                                  ] as Array<[DutyManualMode, string]>
                                ).map(([m, label]) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() =>
                                      setStaffDutyDraft((prev) => ({
                                        ...prev,
                                        enabled: true,
                                        manualMode: m,
                                      }))
                                    }
                                    className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer tactile ${
                                      staffDutyDraft.manualMode === m
                                        ? m === 'on'
                                          ? 'bg-emerald-600 text-white'
                                          : m === 'off'
                                            ? 'bg-slate-600 text-white'
                                            : 'bg-[var(--primary)] text-white'
                                        : 'text-[var(--text-soft)]'
                                    }`}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>

                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10.5px] font-bold text-[var(--text-soft)]">
                                  {lang === 'bn'
                                    ? 'শিফট ট্যাপ করে যোগ/বাদ দিন:'
                                    : 'Tap to toggle split shifts:'}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-[var(--primary)]/12 text-[var(--primary)] text-[10px] font-extrabold tabular-nums">
                                  {memberDraftSlots.length} {lang === 'bn' ? 'শিফট' : 'shifts'} ·{' '}
                                  {formatDurationShort(memberTotalMins, lang)}
                                </span>
                              </div>

                              <div className="flex flex-wrap gap-1">
                                {DUTY_PRESETS.map((p) => {
                                  const isPresetActive = memberDraftSlots.some(
                                    (s) => s.startTime === p.startTime && s.endTime === p.endTime,
                                  );
                                  return (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onClick={() => {
                                        triggerHaptic('light');
                                        const idx = memberDraftSlots.findIndex(
                                          (s) => s.startTime === p.startTime && s.endTime === p.endTime,
                                        );
                                        if (idx >= 0) {
                                          if (memberDraftSlots.length > 1) {
                                            applyMemberSlots(
                                              memberDraftSlots.filter((_, i) => i !== idx),
                                            );
                                          }
                                          return;
                                        }
                                        const isUntouchedDefault =
                                          !staffDutyDraft.enabled &&
                                          memberDraftSlots.length === 1 &&
                                          memberDraftSlots[0].startTime === '10:00' &&
                                          memberDraftSlots[0].endTime === '22:00' &&
                                          p.id !== 'full_day';
                                        if (isUntouchedDefault || p.id === 'full_day') {
                                          applyMemberSlots([
                                            { startTime: p.startTime, endTime: p.endTime },
                                          ]);
                                        } else if (memberDraftSlots.length < 6) {
                                          applyMemberSlots([
                                            ...memberDraftSlots,
                                            { startTime: p.startTime, endTime: p.endTime },
                                          ]);
                                        }
                                      }}
                                      className={`px-2 py-0.5 rounded-lg border text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer tactile ${
                                        isPresetActive
                                          ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-xs'
                                          : 'bg-white/85 dark:bg-slate-800/75 border-slate-200/90 dark:border-slate-700/80 text-[var(--text)]'
                                      }`}
                                    >
                                      {isPresetActive && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                      <span>{lang === 'bn' ? p.labelBn : p.labelEn}</span>
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="space-y-1.5">
                                {memberDraftSlots.map((slot, sIdx) => (
                                  <div
                                    key={`${sIdx}-${slot.startTime}-${slot.endTime}`}
                                    className="p-2 rounded-xl glass-sub space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[10.5px] font-extrabold text-[var(--text)] tabular-nums">
                                        {lang === 'bn' ? `শিফট ${sIdx + 1}` : `Shift ${sIdx + 1}`} ·{' '}
                                        <span className="font-semibold text-[var(--text-soft)]">
                                          {formatSlotWindow(slot, lang)} (
                                          {formatDurationShort(getSlotDurationMinutes(slot), lang)})
                                        </span>
                                      </span>
                                      {memberDraftSlots.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            triggerHaptic('warning');
                                            applyMemberSlots(
                                              memberDraftSlots.filter((_, i) => i !== sIdx),
                                            );
                                          }}
                                          aria-label={lang === 'bn' ? 'শিফট মুছুন' : 'Remove shift'}
                                          className="w-6 h-6 rounded-lg bg-red-500/12 text-[var(--danger)] flex items-center justify-center cursor-pointer tactile shrink-0"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <input
                                        type="time"
                                        value={slot.startTime}
                                        onChange={(e) => {
                                          const next = memberDraftSlots.map((it, i) =>
                                            i === sIdx
                                              ? { ...it, startTime: e.target.value || '08:00' }
                                              : it,
                                          );
                                          applyMemberSlots(next);
                                        }}
                                        className="px-2.5 py-1.5 rounded-xl glass-input text-xs font-bold tabular-nums"
                                      />
                                      <input
                                        type="time"
                                        value={slot.endTime}
                                        onChange={(e) => {
                                          const next = memberDraftSlots.map((it, i) =>
                                            i === sIdx
                                              ? { ...it, endTime: e.target.value || '15:00' }
                                              : it,
                                          );
                                          applyMemberSlots(next);
                                        }}
                                        className="px-2.5 py-1.5 rounded-xl glass-input text-xs font-bold tabular-nums"
                                      />
                                    </div>
                                  </div>
                                ))}

                                {memberDraftSlots.length < 6 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      triggerHaptic('light');
                                      const last = memberDraftSlots[memberDraftSlots.length - 1];
                                      const nextStart =
                                        last?.endTime === '15:00'
                                          ? '18:00'
                                          : last?.endTime === '18:00'
                                            ? '21:00'
                                            : '18:00';
                                      const nextEnd =
                                        nextStart === '18:00'
                                          ? '21:00'
                                          : nextStart === '21:00'
                                            ? '00:00'
                                            : '21:00';
                                      applyMemberSlots([
                                        ...memberDraftSlots,
                                        { startTime: nextStart, endTime: nextEnd },
                                      ]);
                                    }}
                                    className="w-full py-1.5 rounded-xl border border-dashed border-[var(--primary)]/45 bg-[var(--primary)]/6 hover:bg-[var(--primary)]/12 text-[var(--primary)] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer tactile"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>
                                      {lang === 'bn' ? 'আরেকটি শিফট যোগ করুন' : 'Add Another Shift'}
                                    </span>
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-wrap gap-1">
                                {WEEKDAYS.map((wd) => {
                                  const isOff = (staffDutyDraft.offDays || []).includes(wd.day);
                                  return (
                                    <button
                                      key={wd.day}
                                      type="button"
                                      onClick={() => {
                                        const s = new Set(staffDutyDraft.offDays || []);
                                        if (s.has(wd.day)) s.delete(wd.day);
                                        else s.add(wd.day);
                                        setStaffDutyDraft((prev) => ({
                                          ...prev,
                                          offDays: Array.from(s),
                                        }));
                                      }}
                                      className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold cursor-pointer ${
                                        isOff
                                          ? 'bg-rose-500/16 border-rose-500/40 text-rose-700 dark:text-rose-300'
                                          : 'glass-sub border-[var(--border-subtle)] text-[var(--text-soft)]'
                                      }`}
                                    >
                                      {lang === 'bn' ? wd.bn : wd.en}
                                    </button>
                                  );
                                })}
                              </div>

                              <button
                                type="button"
                                disabled={updateDuty.isPending}
                                onClick={() => {
                                  triggerHaptic('success');
                                  const clean = normalizeDutySchedule({
                                    ...staffDutyDraft,
                                    enabled: true,
                                  });
                                  updateDuty.mutate(
                                    {
                                      staffId: member.id,
                                      schedule: clean,
                                    },
                                    {
                                      onSuccess: () => {
                                        setEditingStaffDutyId(null);
                                        showToast(
                                          lang === 'bn'
                                            ? `${member.name}-এর ডিউটি টাইম সেভ হয়েছে`
                                            : `Saved duty schedule for ${member.name}`,
                                        );
                                      },
                                      onError: (err) =>
                                        showToast((err as Error).message, { variant: 'error' }),
                                    },
                                  );
                                }}
                                className="w-full py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
                              >
                                <Save className="w-3.5 h-3.5" />
                                <span>{t('save')}</span>
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })()}
              </div>
            )}
          </section>
        );
      })()}

      {/* 2. Theme, Language, Haptics & Install (Collapsible) */}
      <section className="glass-panel rounded-3xl overflow-hidden">
        <button
          type="button"
          aria-expanded={openSection === 'appearance'}
          onClick={() => toggleSection('appearance')}
          className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left tactile"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
              <Palette className="w-4.5 h-4.5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
                {t('theme_design')}
              </span>
              <span className="block text-[11px] text-[var(--text-soft)] truncate">
                {lang === 'bn' ? activeThemeObj.nameBn : activeThemeObj.nameEn} ·{' '}
                {lang === 'bn' ? 'বাংলা' : 'EN'} ·{' '}
                {hapticEnabled
                  ? lang === 'bn'
                    ? 'ভাইব্রেশন চালু'
                    : 'Haptics ON'
                  : lang === 'bn'
                    ? 'ভাইব্রেশন বন্ধ'
                    : 'Haptics OFF'}
              </span>
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
              openSection === 'appearance' ? 'rotate-180 text-[var(--primary)]' : ''
            }`}
          />
        </button>

        {openSection === 'appearance' && (
          <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3">

        {/* 6 Curated Color Themes Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {APP_THEMES.map((opt) => {
            const active = themeId === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setThemeId(opt.id);
                }}
                aria-pressed={active}
                className={`px-2.5 py-2 rounded-2xl border flex items-center justify-between gap-2 text-left cursor-pointer tactile transition-all ${
                  active
                    ? 'bg-[var(--primary)]/12 border-[var(--primary)] ring-1 ring-[var(--primary)]/35 shadow-xs'
                    : 'glass-sub border-[var(--border-subtle)] hover:border-[var(--primary)]/40'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-5 h-5 rounded-full shrink-0 border border-white/60 shadow-xs"
                    style={{
                      background: `linear-gradient(135deg, ${opt.primary}, ${opt.accent})`,
                    }}
                  />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold text-[var(--text)] truncate">
                      {lang === 'bn' ? opt.nameBn : opt.nameEn}
                    </span>
                    <span className="block text-[9.5px] font-semibold text-[var(--text-soft)] uppercase">
                      {opt.mode === 'dark'
                        ? lang === 'bn'
                          ? 'ডার্ক'
                          : 'Dark'
                        : lang === 'bn'
                          ? 'লাইট'
                          : 'Light'}
                    </span>
                  </span>
                </span>
                {active && (
                  <Check className="w-3.5 h-3.5 text-[var(--primary)] shrink-0 stroke-[2.75]" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              toggleTheme();
            }}
            className="flex-1 py-2.5 px-3 rounded-2xl glass-sub text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{theme === 'dark' ? t('light_status') : t('dark_status')}</span>
          </button>

          <div className="flex bg-white/80 dark:bg-slate-800/75 border border-slate-200/90 dark:border-slate-700/80 rounded-full p-1">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setLang('bn');
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer tactile ${
                lang === 'bn'
                  ? 'bg-[var(--primary)] text-white shadow-xs'
                  : 'text-[var(--text-soft)] hover:text-[var(--text)]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setLang('en');
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer tactile ${
                lang === 'en'
                  ? 'bg-[var(--primary)] text-white shadow-xs'
                  : 'text-[var(--text-soft)] hover:text-[var(--text)]'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        {/* Haptic Vibration On/Off Toggle */}
        <button
          type="button"
          role="switch"
          aria-checked={hapticEnabled}
          onClick={() => {
            const next = toggleHaptic();
            showToast(
              next
                ? lang === 'bn'
                  ? 'হ্যাপটিক ভাইব্রেশন চালু হয়েছে'
                  : 'Haptic vibration enabled'
                : lang === 'bn'
                  ? 'হ্যাপটিক ভাইব্রেশন বন্ধ হয়েছে'
                  : 'Haptic vibration disabled',
              { durationMs: 1600 },
            );
          }}
          className="w-full py-2.5 px-3.5 rounded-2xl glass-sub flex items-center justify-between gap-3 cursor-pointer tactile"
        >
          <span className="inline-flex items-center gap-2.5 text-xs font-bold text-[var(--text)]">
            <span
              className={`w-7 h-7 rounded-xl flex items-center justify-center ${
                hapticEnabled
                  ? 'bg-[var(--primary)]/14 text-[var(--primary)]'
                  : 'bg-slate-500/12 text-[var(--text-soft)]'
              }`}
            >
              <Vibrate className="w-4 h-4" />
            </span>
            <span>
              {lang === 'bn' ? 'হ্যাপটিক ভাইব্রেশন' : 'Haptic Vibration'}
            </span>
          </span>

          <span className="inline-flex items-center gap-2 shrink-0">
            <span
              className={`text-[11px] font-bold ${
                hapticEnabled ? 'text-[var(--primary)]' : 'text-[var(--text-soft)]'
              }`}
            >
              {hapticEnabled
                ? lang === 'bn'
                  ? 'চালু (ON)'
                  : 'ON'
                : lang === 'bn'
                  ? 'বন্ধ (OFF)'
                  : 'OFF'}
            </span>
            <span
              className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center ${
                hapticEnabled ? 'bg-[var(--primary)] justify-end' : 'bg-slate-400/40 dark:bg-slate-600/60 justify-start'
              }`}
            >
              <span className="w-4.5 h-4.5 rounded-full bg-white shadow-sm" />
            </span>
          </span>
        </button>

        <PWAInstallButton />
          </div>
        )}
      </section>

      {/* 3. Company Info (Collapsible) */}
      <section className="glass-panel rounded-3xl overflow-hidden">
        <button
          type="button"
          aria-expanded={openSection === 'company'}
          onClick={() => toggleSection('company')}
          className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left tactile"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
              <Building2 className="w-4.5 h-4.5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
                {t('company_info')}
              </span>
              <span className="block text-[11px] text-[var(--text-soft)] truncate tabular-nums">
                {compName || 'SheVeils'}
                {compPhone ? ` · ${compPhone}` : compAddr ? ` · ${compAddr}` : ''}
              </span>
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
              openSection === 'company' ? 'rotate-180 text-[var(--primary)]' : ''
            }`}
          />
        </button>

        {openSection === 'company' && (
          <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-2xl glass-sub overflow-hidden flex items-center justify-center shrink-0">
            {logoUrl ? (
              <img src={logoUrl} alt={compName} className="w-full h-full object-contain" />
            ) : (
              <img src="/brand-logo.png" alt={compName} className="w-full h-full object-cover bg-black" />
            )}
          </div>
          {isOwner && (
            <label className="px-3.5 py-2 rounded-2xl glass-sub text-xs font-bold text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer tactile">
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
            className="w-full px-3.5 py-2 rounded-2xl glass-input text-sm text-[var(--text)] disabled:opacity-70"
          />
          <input
            type="text"
            disabled={!isOwner}
            value={compAddr}
            onChange={(e) => setCompAddr(e.target.value)}
            placeholder={t('company_address')}
            className="w-full px-3.5 py-2 rounded-2xl glass-input text-xs text-[var(--text)] disabled:opacity-70"
          />
          <input
            type="text"
            disabled={!isOwner}
            value={compPhone}
            onChange={(e) => setCompPhone(e.target.value)}
            placeholder={t('company_phone')}
            className="w-full px-3.5 py-2 rounded-2xl glass-input text-xs tabular-nums text-[var(--text)] disabled:opacity-70"
          />
          {isOwner && (
            <button
              type="button"
              disabled={busy}
              onClick={saveCompanySettings}
              className="w-full py-2.5 rounded-2xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
            >
              <Save className="w-4 h-4" />
              <span>{t('save_company')}</span>
            </button>
          )}
        </div>
          </div>
        )}
      </section>

      {/* OWNER-ONLY CONTROLS */}
      {isOwner && (
        <>
          {/* 4. Team Visibility + Delivery Charges (Collapsible) */}
          <section className="glass-panel rounded-3xl overflow-hidden">
            <button
              type="button"
              aria-expanded={openSection === 'delivery'}
              onClick={() => toggleSection('delivery')}
              className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left tactile"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Truck className="w-4.5 h-4.5" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--text)] truncate">
                    <span className="truncate">{t('delivery_management')}</span>
                    <Lock className="w-3 h-3 text-[var(--primary)] shrink-0" />
                  </span>
                  <span className="block text-[11px] text-[var(--text-soft)] tabular-nums truncate">
                    {lang === 'bn'
                      ? `ঢাকা ৳${delInside} · বাইরে ৳${delOutside}`
                      : `Dhaka ৳${delInside} · Outside ৳${delOutside}`}
                  </span>
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
                  openSection === 'delivery' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'delivery' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3">

            <label
              className={`flex items-center justify-between gap-2 p-2.5 rounded-2xl border cursor-pointer transition-colors ${
                teamVisible
                  ? 'bg-blue-500/12 border-[var(--primary)]/40 text-[var(--text)]'
                  : 'glass-sub border-[var(--border-subtle)] text-[var(--text)]'
              }`}
            >
              <span className="text-xs font-semibold">
                {t('team_visibility')}
              </span>
              <input
                type="checkbox"
                checked={teamVisible}
                onChange={(e) => handleToggleTeamVisible(e.target.checked)}
                className="w-4 h-4 accent-[var(--primary)]"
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
                  className="w-full px-3 py-2 rounded-2xl glass-input text-sm font-bold tabular-nums"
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
                  className="w-full px-3 py-2 rounded-2xl glass-input text-sm font-bold tabular-nums"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleSaveDelivery}
              className="w-full py-2.5 rounded-2xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
            >
              <Save className="w-4 h-4" />
              <span>{t('save')}</span>
            </button>
              </div>
            )}
          </section>

          {/* 5. Expense Settings (Collapsible) */}
          <section className="glass-panel rounded-3xl overflow-hidden">
            <button
              type="button"
              aria-expanded={openSection === 'expenses'}
              onClick={() => toggleSection('expenses')}
              className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left tactile"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Wallet className="w-4.5 h-4.5" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--text)] truncate">
                    <span className="truncate">{t('expense_settings')}</span>
                    <Lock className="w-3 h-3 text-[var(--primary)] shrink-0" />
                  </span>
                  <span className="block text-[11px] text-[var(--text-soft)] tabular-nums truncate">
                    {lang === 'bn'
                      ? `বুস্ট $${adDailyUsd}/দিন · ${wages.length} বেতন`
                      : `Boost $${adDailyUsd}/day · ${wages.length} wages`}
                  </span>
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
                  openSection === 'expenses' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'expenses' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-4">
            <div className="space-y-3">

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
                    className="w-full px-3 py-2 rounded-2xl glass-input text-sm font-bold tabular-nums"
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
                    className="w-full px-3 py-2 rounded-2xl glass-input text-sm font-bold tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-bold text-[var(--text-soft)]">{t('monthly_wages')}</div>
                {wages.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between px-3 py-2 rounded-2xl glass-sub text-xs"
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
                    className="flex-1 px-3 py-2 rounded-2xl glass-input text-xs"
                  />
                  <input
                    type="number"
                    value={newWageMonthly}
                    onChange={(e) => setNewWageMonthly(e.target.value)}
                    placeholder="৳"
                    className="w-24 px-3 py-2 rounded-2xl glass-input text-xs tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={handleAddWage}
                    className="px-3 rounded-2xl glass-sub text-[var(--primary)] cursor-pointer tactile"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleSaveExpenses}
                className="w-full py-2.5 rounded-2xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
              >
                <Save className="w-4 h-4" />
                <span>{t('save_expenses')}</span>
              </button>
            </div>

            <div className="pt-3 border-t border-dashed border-[var(--border-subtle)]">
              <Suspense fallback={null}>
                <ExpenseManagerPanel compact />
              </Suspense>
            </div>
              </div>
            )}
          </section>

          {/* 6. Product, Variant & Size Management (Collapsible) */}
          <section className="glass-panel rounded-3xl overflow-hidden">
            <button
              type="button"
              aria-expanded={openSection === 'products'}
              onClick={() => toggleSection('products')}
              className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left tactile"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-4.5 h-4.5" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--text)] truncate">
                    <span className="truncate">{t('product_management')}</span>
                    <Lock className="w-3 h-3 text-[var(--primary)] shrink-0" />
                  </span>
                  <span className="block text-[11px] text-[var(--text-soft)] tabular-nums truncate">
                    {products.length} {lang === 'bn' ? 'টি প্রোডাক্ট' : 'products'}
                  </span>
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
                  openSection === 'products' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'products' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3">

            {/* Add New Product Form */}
            <form onSubmit={handleAddProduct} className="space-y-2 p-3 rounded-2xl glass-sub">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder={lang === 'bn' ? 'প্রোডাক্ট নাম' : 'Product name'}
                  className="col-span-2 px-3 py-2 rounded-xl glass-input text-xs"
                />
                <input
                  type="text"
                  required
                  value={newProdShort}
                  onChange={(e) => setNewProdShort(e.target.value)}
                  placeholder="Code (PSN)"
                  className="px-3 py-2 rounded-xl glass-input text-xs uppercase"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  required
                  value={newProdPrice}
                  onChange={(e) => setNewProdPrice(e.target.value)}
                  placeholder={lang === 'bn' ? 'বিক্রয়মূল্য ৳' : 'Price ৳'}
                  className="px-3 py-2 rounded-xl glass-input text-xs tabular-nums"
                />
                <input
                  type="number"
                  value={newProdCost}
                  onChange={(e) => setNewProdCost(e.target.value)}
                  placeholder={lang === 'bn' ? 'ক্রয়মূল্য ৳' : 'Cost ৳'}
                  className="px-3 py-2 rounded-xl glass-input text-xs tabular-nums"
                />
                <input
                  type="text"
                  value={newProdVariants}
                  onChange={(e) => setNewProdVariants(e.target.value)}
                  placeholder={lang === 'bn' ? 'ভেরিয়েন্ট (,)' : 'Variants (,)'}
                  className="px-3 py-2 rounded-xl glass-input text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={newProdSizes}
                  onChange={(e) => setNewProdSizes(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'প্রোডাক্টের সাইজ (কমা দিয়ে: 5", 6", 8" — খালি রাখলে সব সাইজ দেখাবে)'
                      : 'Product sizes (comma: 5", 6", 8" — leave blank for all)'
                  }
                  className="w-full px-3 py-2 rounded-xl glass-input text-xs"
                />
                {sizes.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {sizes.map((sz) => {
                      const active = parseCommaList(newProdSizes).includes(sz.name);
                      return (
                        <button
                          key={sz.name}
                          type="button"
                          onClick={() => toggleSizeToken(newProdSizes, sz.name, setNewProdSizes)}
                          className={`px-2 py-0.5 rounded-full border text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer tactile ${
                            active
                              ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-xs'
                              : 'bg-white/85 dark:bg-slate-800/75 border-slate-200/90 dark:border-slate-700/80 text-[var(--text-soft)]'
                          }`}
                        >
                          {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          <span>{sz.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'নতুন প্রোডাক্ট যোগ করুন' : 'Add Product'}</span>
              </button>
            </form>

            {/* Product List with Edit & Delete */}
            <div className="space-y-2">
              {products.map((prod) => {
                const url = getMediaUrl(prod.image_path);
                const costVal = costMap.get(prod.id) ?? 0;
                const prodSizes = getProductSizes(prod, settings, sizes);
                const isCustomSizes = Boolean(settings?.company?.product_sizes?.[prod.id]?.length);
                const isEditing = editingProdId === prod.id;
                const isConfirmDelete = confirmDeleteProdId === prod.id;

                return (
                  <div key={prod.id} className="p-2.5 rounded-2xl glass-sub space-y-2">
                    <div className="flex items-center gap-2.5">
                      <label className="w-11 h-11 rounded-xl glass-card overflow-hidden flex items-center justify-center shrink-0 cursor-pointer relative">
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
                          {prod.name}{' '}
                          <span className="text-[var(--primary)] font-extrabold">({prod.short})</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-soft)] tabular-nums mt-0.5">
                          {fmtBDT(prod.price)} · {lang === 'bn' ? 'ক্রয়' : 'Cost'} {fmtBDT(costVal)}
                          {prod.variants?.length ? ` · ${prod.variants.join(', ')}` : ''}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-soft)] mt-0.5 truncate">
                          {lang === 'bn' ? 'সাইজ:' : 'Sizes:'}{' '}
                          <span className="font-semibold text-[var(--text)]">
                            {prodSizes.join(', ') || '—'}
                          </span>
                          {!isCustomSizes && (
                            <span className="ml-1 opacity-75">
                              ({lang === 'bn' ? 'ডিফল্ট' : 'default'})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            handleToggleProductActive(prod);
                          }}
                          className={`px-2 py-1 rounded-full text-[10px] font-bold cursor-pointer tactile ${
                            prod.active !== false
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-red-500/15 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {prod.active !== false ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            if (isEditing) setEditingProdId(null);
                            else startEditProduct(prod);
                          }}
                          title={t('edit')}
                          className="w-7 h-7 rounded-xl glass-card text-[var(--primary)] flex items-center justify-center cursor-pointer tactile"
                        >
                          {isEditing ? <X className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('warning');
                            setConfirmDeleteProdId(isConfirmDelete ? null : prod.id);
                          }}
                          title={t('delete')}
                          className="w-7 h-7 rounded-xl bg-red-500/12 text-[var(--danger)] flex items-center justify-center cursor-pointer tactile"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isConfirmDelete && (
                      <div className="p-2 rounded-xl bg-red-500/10 border border-red-500/25 flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--danger)]">
                          {lang === 'bn'
                            ? `"${prod.name}" ডিলিট করবেন?`
                            : `Delete "${prod.name}"?`}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeleteProduct(prod)}
                            className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer tactile"
                          >
                            {t('delete')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteProdId(null)}
                            className="px-2.5 py-1 rounded-lg glass-card text-[11px] font-bold cursor-pointer"
                          >
                            {t('cancel')}
                          </button>
                        </div>
                      </div>
                    )}

                    {isEditing && (
                      <form
                        onSubmit={handleSaveEditProduct}
                        className="p-2.5 rounded-xl glass-card space-y-2 border border-[var(--primary)]/25"
                      >
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="text"
                            required
                            value={editProdName}
                            onChange={(e) => setEditProdName(e.target.value)}
                            placeholder={lang === 'bn' ? 'প্রোডাক্ট নাম' : 'Product name'}
                            className="col-span-2 px-2.5 py-1.5 rounded-xl glass-input text-xs"
                          />
                          <input
                            type="text"
                            required
                            value={editProdShort}
                            onChange={(e) => setEditProdShort(e.target.value)}
                            placeholder="Code"
                            className="px-2.5 py-1.5 rounded-xl glass-input text-xs uppercase"
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] font-semibold text-[var(--text-soft)] mb-0.5">
                              {lang === 'bn' ? 'বিক্রয়মূল্য' : 'Price'}
                            </label>
                            <input
                              type="number"
                              required
                              value={editProdPrice}
                              onChange={(e) => setEditProdPrice(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-xl glass-input text-xs tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-[var(--text-soft)] mb-0.5">
                              {lang === 'bn' ? 'ক্রয়মূল্য' : 'Cost'}
                            </label>
                            <input
                              type="number"
                              value={editProdCost}
                              onChange={(e) => setEditProdCost(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-xl glass-input text-xs tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-[var(--text-soft)] mb-0.5">
                              {lang === 'bn' ? 'ভেরিয়েন্ট (,)' : 'Variants (,)'}
                            </label>
                            <input
                              type="text"
                              value={editProdVariants}
                              onChange={(e) => setEditProdVariants(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-xl glass-input text-xs"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[10px] font-semibold text-[var(--text-soft)]">
                            {lang === 'bn'
                              ? 'এই প্রোডাক্টের নির্দিষ্ট সাইজ (, দিয়ে লিখুন বা নিচে চাপুন)'
                              : 'Product-specific sizes (comma-separated or tap below)'}
                          </label>
                          <input
                            type="text"
                            value={editProdSizes}
                            onChange={(e) => setEditProdSizes(e.target.value)}
                            placeholder='5", 6", 8", 10", 12"'
                            className="w-full px-2.5 py-1.5 rounded-xl glass-input text-xs"
                          />
                          {sizes.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {sizes.map((sz) => {
                                const active = parseCommaList(editProdSizes).includes(sz.name);
                                return (
                                  <button
                                    key={sz.name}
                                    type="button"
                                    onClick={() =>
                                      toggleSizeToken(editProdSizes, sz.name, setEditProdSizes)
                                    }
                                    className={`px-2 py-0.5 rounded-full border text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer tactile ${
                                      active
                                        ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-xs'
                                        : 'bg-white/85 dark:bg-slate-800/75 border-slate-200/90 dark:border-slate-700/80 text-[var(--text-soft)]'
                                    }`}
                                  >
                                    {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                    <span>{sz.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="submit"
                            disabled={busy}
                            className="flex-1 py-1.5 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer tactile"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{t('save')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingProdId(null)}
                            className="px-3 py-1.5 rounded-xl glass-sub text-xs font-bold text-[var(--text-soft)] cursor-pointer"
                          >
                            {t('cancel')}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
              </div>
            )}
          </section>

          {/* 7. Global Size Presets Management (Collapsible) */}
          <section className="glass-panel rounded-3xl overflow-hidden">
            <button
              type="button"
              aria-expanded={openSection === 'sizes'}
              onClick={() => toggleSection('sizes')}
              className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left tactile"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Ruler className="w-4.5 h-4.5" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--text)] truncate">
                    <span className="truncate">{t('size_management')}</span>
                    <Lock className="w-3 h-3 text-[var(--primary)] shrink-0" />
                  </span>
                  <span className="block text-[11px] text-[var(--text-soft)] tabular-nums truncate">
                    {sizes.length} {lang === 'bn' ? 'টি সাইজ' : 'sizes'}
                  </span>
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
                  openSection === 'sizes' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'sizes' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {sizes.map((sz) => (
                <span
                  key={sz.name}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-sub text-xs font-bold"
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
                placeholder={lang === 'bn' ? 'নতুন সাইজ (যেমন: 14")' : 'New size (e.g. 14")'}
                className="flex-1 px-3 py-2 rounded-2xl glass-input text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-2xl bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
              >
                {lang === 'bn' ? 'যোগ' : 'Add'}
              </button>
            </form>
              </div>
            )}
          </section>
        </>
      )}

      {/* 8. Data Export & Backup (Collapsible) */}
      <section className="glass-panel rounded-3xl overflow-hidden">
        <button
          type="button"
          aria-expanded={openSection === 'backup'}
          onClick={() => toggleSection('backup')}
          className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left tactile"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
              <HardDrive className="w-4.5 h-4.5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
                {t('data_backup')}
              </span>
              <span className="block text-[11px] text-[var(--text-soft)] truncate">
                Excel (CSV) · JSON
              </span>
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
              openSection === 'backup' ? 'rotate-180 text-[var(--primary)]' : ''
            }`}
          />
        </button>

        {openSection === 'backup' && (
          <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)]">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await exportFullBackup(isOwner, 'csv');
                showToast(
                  res === 'shared'
                    ? lang === 'bn'
                      ? 'Excel ফাইল শেয়ারের জন্য প্রস্তুত'
                      : 'Excel (CSV) ready to share'
                    : lang === 'bn'
                      ? 'Excel (CSV) ডাউনলোড হয়েছে'
                      : 'Excel (CSV) exported',
                );
              } catch {
                showToast(t('error_generic'), { variant: 'error' });
              }
            }}
            className="py-2.5 rounded-2xl glass-sub text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile text-emerald-700 dark:text-emerald-400"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{t('export_csv')}</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await exportFullBackup(isOwner, 'json');
                showToast(
                  res === 'shared'
                    ? lang === 'bn'
                      ? 'JSON ব্যাকআপ শেয়ারের জন্য প্রস্তুত'
                      : 'JSON backup ready to share'
                    : lang === 'bn'
                      ? 'JSON ব্যাকআপ ডাউনলোড হয়েছে'
                      : 'JSON backup exported',
                );
              } catch {
                showToast(t('error_generic'), { variant: 'error' });
              }
            }}
            className="py-2.5 rounded-2xl glass-sub text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
          >
            <Download className="w-4 h-4 text-[var(--primary)]" />
            <span>{t('export_json')}</span>
          </button>
        </div>
          </div>
        )}
      </section>

      {/* About App & Developer Card */}
      <section className="glass-panel rounded-3xl p-2.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setAboutModalOpen(true);
          }}
          className="w-full p-2 rounded-2xl flex items-center justify-between gap-2.5 cursor-pointer tactile text-left"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-full ring-2 ring-[var(--primary)]/25 overflow-hidden bg-slate-950 shrink-0">
              <img
                src={devPhotoUrl || DEFAULT_DEVELOPER_PHOTO}
                alt="Md Belal Hosen"
                className="w-full h-full object-cover"
              />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-bold text-[var(--text)] truncate">
                {lang === 'bn' ? 'অ্যাপ ও নির্মাতার পরিচিতি' : 'About App & Developer'}
              </span>
              <span className="block text-[11px] text-[var(--text-soft)] truncate">
                Md Belal Hosen · {compName || 'SheVeils'} · v{currentVersion}
              </span>
            </span>
          </span>

          <ChevronRight className="w-4 h-4 text-[var(--text-soft)] shrink-0" />
        </button>
      </section>

      {/* Sign Out */}
      <button
        type="button"
        onClick={signOut}
        className="w-full py-3 rounded-3xl bg-red-500/12 border border-red-500/25 text-[var(--danger)] font-bold text-sm flex items-center justify-center gap-2 cursor-pointer tactile"
      >
        <LogOut className="w-4 h-4" />
        <span>{t('logout')}</span>
      </button>

      <AboutDeveloperModal
        open={aboutModalOpen}
        onClose={() => setAboutModalOpen(false)}
        company={
          settings?.company || {
            name: compName,
            address: compAddr,
            phone: compPhone,
            logo_path: compLogo,
          }
        }
        isOwner={isOwner}
        appVersion={currentVersion}
      />

      {dutyModalOpen && (
        <Suspense fallback={null}>
          <DutyStatusModal
            open={dutyModalOpen}
            onClose={() => setDutyModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Fallback Browser Update Dialog (if both releases.atom & API are blocked/rate-limited) */}
      {updateFallbackModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => setUpdateFallbackModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-11 h-11 rounded-2xl bg-blue-50 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </span>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      {lang === 'bn' ? 'অ্যাপ আপডেট' : 'App Update'}
                    </h3>
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      {lang === 'bn' ? 'বর্তমান ভার্সন:' : 'Current Version:'} v{currentVersion}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUpdateFallbackModalOpen(false)}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer tactile"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 leading-relaxed">
                {lang === 'bn'
                  ? 'নতুন আপডেট চেক করতে নিচের বাটনে ট্যাপ করুন'
                  : 'Tap the button below to check for new updates'}
              </p>

              <div className="space-y-2">
                {typeof window !== 'undefined' &&
                typeof window.AndroidUpdater?.openExternalUrl === 'function' ? (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      openLatestReleaseInBrowser();
                      setUpdateFallbackModalOpen(false);
                    }}
                    className="w-full h-11 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile shadow-md"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>
                      {lang === 'bn' ? 'GitHub Release খুলুন' : 'Open GitHub Release'}
                    </span>
                  </button>
                ) : (
                  <a
                    href={GITHUB_LATEST_RELEASE_PAGE}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      triggerHaptic('light');
                      setUpdateFallbackModalOpen(false);
                    }}
                    className="w-full h-11 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile shadow-md no-underline"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>
                      {lang === 'bn' ? 'GitHub Release খুলুন' : 'Open GitHub Release'}
                    </span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setUpdateFallbackModalOpen(false)}
                  className="w-full h-9 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer tactile"
                >
                  {lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};

export default SettingsPage;
