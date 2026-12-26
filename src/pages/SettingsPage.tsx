import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  GitMerge,
  Globe,
  HardDrive,
  ImagePlus,
  Loader2,
  Lock,
  LogOut,
  Moon,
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
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { useTheme } from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import {
  isNetworkError,
  refreshPendingQueueStats,
  useMergeAndRemoveStaff,
  useOwnerActivityLogs,
  useOwnerSettings,
  useProductCosts,
  useProducts,
  useSettings,
  useSizes,
  useStaffList,
  useTeamMembersWithEmail,
  useUpdateStaffAccess,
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
  sortTeamEvaluationsSmart,
  useDhakaClock,
} from '@/lib/duty';
import {
  ASSIGNABLE_PRESET_IDS,
  PERMISSION_DEFINITIONS,
  POSITION_PRESETS,
  getDefaultPermissionsForPreset,
  normalizePermissions,
  resolveStaffProfile,
} from '@/lib/permissions';
import { getMediaUrl, supabase } from '@/lib/supabase';
import {
  removeMediaPath,
  uploadCatalogPhotoHD,
  uploadCompanyLogo,
} from '@/lib/image';
import { exportFullBackup } from '@/lib/exportData';
import { triggerHaptic, useHapticSetting, useSoundSetting } from '@/lib/haptics';
import { fmtBDT, formatDateShort, formatDateTime, getProductSizes } from '@/lib/format';
import {
  APP_VERSION,
  GITHUB_LATEST_RELEASE_PAGE,
  applyAppUpdate,
  canInstallPendingApkForVersion,
  checkForAppUpdate,
  checkForAppUpdateSmart,
  getInstalledAppVersion,
  getInstalledVersionCode,
  openInstallPermissionSettingsNative,
  openLatestReleaseInBrowser,
  readCachedUpdateCheck,
  subscribeNativeUpdateEvents,
  type AppUpdateInfo,
} from '@/lib/appUpdater';
import { isNativeApp } from '@/lib/native';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { ExpenseManagerPanel } from '@/components/ExpenseManagerPanel';
import { DutyStatusModal } from '@/components/DutyStatusModal';
import { AboutDeveloperModal, DEFAULT_DEVELOPER_PHOTO } from '@/components/AboutDeveloperModal';
import type {
  AppSettings,
  DutyManualMode,
  DutySchedule,
  DutySlot,
  OwnerSettings,
  PositionPresetId,
  Product,
  StaffPermissions,
  WageItem,
} from '@/types';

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

const SwitchPill: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span
    className={`w-10 h-5.5 rounded-full p-0.5 flex items-center shrink-0 ${
      checked
        ? 'bg-[var(--primary)] justify-end'
        : 'bg-slate-300 dark:bg-slate-600 justify-start'
    }`}
  >
    <span className="w-4.5 h-4.5 rounded-full bg-white shadow-xs" />
  </span>
);

export const SettingsPage: React.FC<{ topSlot?: React.ReactNode }> = ({ topSlot }) => {
  const { lang, setLang, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { hapticEnabled, toggleHaptic } = useHapticSetting();
  const { soundEnabled, toggleSound } = useSoundSetting();
  const { user, staff, isOwner, signOut } = useAuth();
  const ownAccess = usePermissions();
  const canManageDuty = isOwner || ownAccess.perms.manage_team_duty;
  const canManageExpenses = isOwner || ownAccess.perms.manage_expenses;
  const canManageProducts = isOwner || ownAccess.perms.manage_products;
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [openSection, setOpenSection] = useState<
    'duty' | 'delivery' | 'expenses' | 'products' | 'sizes' | 'backup' | 'audit' | null
  >(null);

  const { data: settings } = useSettings();
  const { data: products = [] } = useProducts();
  const { data: sizes = [] } = useSizes();
  const { data: productCosts = [] } = useProductCosts();
  const { data: ownerSettings } = useOwnerSettings();
  const { data: staffList = [] } = useStaffList();
  const { data: teamAdminList } = useTeamMembersWithEmail(isOwner && openSection === 'duty');
  const {
    data: auditLogs = [],
    isFetching: auditFetching,
    refetch: refetchAuditLogs,
  } = useOwnerActivityLogs(60, isOwner && openSection === 'audit');
  const updateDuty = useUpdateStaffDutySchedule();
  const updateStaffAccess = useUpdateStaffAccess();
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

  // App Update Checker state
  const [currentVersion, setCurrentVersion] = useState<string>(APP_VERSION);
  const [currentVersionCode, setCurrentVersionCode] = useState<number>(() =>
    getInstalledVersionCode(),
  );
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(() =>
    readCachedUpdateCheck(APP_VERSION),
  );
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [verifyingUpdate, setVerifyingUpdate] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [downloadBytesLabel, setDownloadBytesLabel] = useState<string>('');
  const [updateFallbackModalOpen, setUpdateFallbackModalOpen] = useState(false);
  const [updateIssueReason, setUpdateIssueReason] = useState<string | null>(null);
  const [pendingApkCached, setPendingApkCached] = useState(false);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);
  const [dutyModalOpen, setDutyModalOpen] = useState(false);
  const [editingStaffDutyId, setEditingStaffDutyId] = useState<string | null>(null);
  const [memberEditorTab, setMemberEditorTab] = useState<'duty' | 'access'>('access');
  const [staffDutyDraft, setStaffDutyDraft] = useState<DutySchedule>(() =>
    normalizeDutySchedule(null),
  );
  const [accessPresetDraft, setAccessPresetDraft] = useState<PositionPresetId>('moderator');
  const [accessTitleDraft, setAccessTitleDraft] = useState<string>('');
  const [accessPermsDraft, setAccessPermsDraft] = useState<StaffPermissions>(() =>
    getDefaultPermissionsForPreset('moderator'),
  );
  const [orgDetailsOpen, setOrgDetailsOpen] = useState(false);
  const [showMyPerms, setShowMyPerms] = useState(false);
  const [removingStaffId, setRemovingStaffId] = useState<string | null>(null);
  const [mergeTargetStaffId, setMergeTargetStaffId] = useState<string>('');

  const toggleSection = (
    id: 'duty' | 'delivery' | 'expenses' | 'products' | 'sizes' | 'backup' | 'audit',
  ) => {
    triggerHaptic('light');
    setOpenSection((prev) => (prev === id ? null : id));
  };

  useEffect(() => {
    let mounted = true;
    getInstalledAppVersion().then((ver) => {
      if (!mounted || !ver) return;
      setCurrentVersion(ver);
      setCurrentVersionCode(getInstalledVersionCode());
      const cached = readCachedUpdateCheck(ver);
      if (cached) {
        setUpdateInfo(cached);
        setPendingApkCached(cached.hasUpdate && canInstallPendingApkForVersion(cached.latestVersion));
      }
      checkForAppUpdateSmart(false).then((smartRes) => {
        if (mounted && smartRes) {
          setCurrentVersion(smartRes.currentVersion);
          setCurrentVersionCode(getInstalledVersionCode());
          setUpdateInfo(smartRes);
          setPendingApkCached(
            smartRes.hasUpdate && canInstallPendingApkForVersion(smartRes.latestVersion),
          );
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
        setVerifyingUpdate(false);
        setDownloadingUpdate(true);
        setDownloadProgress(ev.progress || 0);
        if (ev.downloadedBytes && ev.totalBytes && ev.totalBytes > 0) {
          const dMb = (ev.downloadedBytes / (1024 * 1024)).toFixed(1);
          const tMb = (ev.totalBytes / (1024 * 1024)).toFixed(1);
          setDownloadBytesLabel(`${dMb} / ${tMb} MB`);
        } else {
          setDownloadBytesLabel('');
        }
      } else if (ev.state === 'verifying') {
        setDownloadingUpdate(true);
        setVerifyingUpdate(true);
        setDownloadProgress(100);
        setDownloadBytesLabel('');
      } else if (ev.state === 'installing') {
        setVerifyingUpdate(false);
        setDownloadingUpdate(false);
        setDownloadProgress(100);
        setDownloadBytesLabel('');
        setPendingApkCached(true);
        setUpdateIssueReason(null);
        showToast(
          lang === 'bn'
            ? 'ইনস্টলার খোলা হচ্ছে — "Update" চাপুন'
            : 'Opening installer — tap Update',
        );
      } else if (ev.state === 'installed') {
        setVerifyingUpdate(false);
        setDownloadingUpdate(false);
        setDownloadProgress(100);
        setDownloadBytesLabel('');
        setPendingApkCached(false);
        setUpdateIssueReason(null);
        showToast(lang === 'bn' ? 'আপডেট সম্পন্ন হয়েছে!' : 'Update installed!', {
          variant: 'success',
        });
      } else if (ev.state === 'cancelled') {
        setVerifyingUpdate(false);
        setDownloadingUpdate(false);
        setDownloadBytesLabel('');
        setPendingApkCached(true);
        showToast(
          lang === 'bn'
            ? 'ডাউনলোড করা আছে — চাইলে আবার এক ট্যাপেই ইনস্টল করতে পারবেন'
            : 'Update kept ready — tap Install anytime without re-downloading',
          { variant: 'info' },
        );
      } else if (ev.state === 'permission_required') {
        setVerifyingUpdate(false);
        setDownloadingUpdate(false);
        setDownloadBytesLabel('');
        setPendingApkCached(true);
        setUpdateIssueReason('permission_required');
        showToast(
          lang === 'bn'
            ? 'সেটিংস থেকে "Install unknown apps" চালু করে ফিরলেই আপডেট শুরু হবে'
            : 'Enable "Install unknown apps" and return — install resumes automatically',
          { variant: 'info', durationMs: 5500 },
        );
      } else if (ev.state === 'signature_mismatch') {
        setVerifyingUpdate(false);
        setDownloadingUpdate(false);
        setDownloadBytesLabel('');
        setUpdateIssueReason('signature_mismatch');
        showToast(
          lang === 'bn'
            ? 'পুরোনো অ্যাপের সিগনেচার আলাদা — একবার আনইনস্টল করে নতুনটি ইনস্টল করুন (ডেটা নিরাপদ আছে)'
            : 'Installed build uses a different signing key — uninstall once and reinstall cleanly',
          { variant: 'error', durationMs: 6000 },
        );
      } else if (ev.state === 'error') {
        setVerifyingUpdate(false);
        setDownloadingUpdate(false);
        setDownloadBytesLabel('');
        const rawErr = String(ev.message || '');
        const msg = rawErr.includes('404')
          ? lang === 'bn'
            ? 'এই রিলিজে APK ফাইল এখনো যুক্ত হয়নি, কয়েক মিনিট পর আবার চেষ্টা করুন'
            : 'APK file is not ready on this release yet — please retry shortly'
          : rawErr || (lang === 'bn' ? 'আপডেট ডাউনলোড ব্যর্থ হয়েছে' : 'Update download failed');
        setUpdateIssueReason(msg);
        showToast(msg, { variant: 'error', durationMs: 4500 });
      }
    });
    return unsub;
  }, [lang, showToast]);

  const handleCheckUpdates = async () => {
    triggerHaptic('light');
    setCheckingUpdate(true);
    setUpdateIssueReason(null);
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
      showToast(
        lang === 'bn'
          ? 'আপডেট যাচাই করা যায়নি — ইন্টারনেট সংযোগ দেখে আবার ট্যাপ করুন'
          : 'Could not check for updates — verify internet and try again',
        { variant: 'error' },
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    triggerHaptic('medium');
    setUpdateIssueReason(null);
    setDownloadingUpdate(true);
    setDownloadProgress(0);
    try {
      const mode = await applyAppUpdate(updateInfo);
      if (mode === 'native_cached') {
        setDownloadingUpdate(false);
        setDownloadProgress(100);
        showToast(
          lang === 'bn'
            ? 'ডাউনলোড করা APK ইনস্টল শুরু হচ্ছে...'
            : 'Launching downloaded update installer...',
          { variant: 'success' },
        );
      } else if (mode === 'apk_download') {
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
        lang === 'bn'
          ? 'ছবি আপলোড করতে ইন্টারনেট সংযোগ প্রয়োজন'
          : 'Internet connection required to upload logo',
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
        showToast(
          lang === 'bn' ? 'ডেলিভারি চার্জ অফলাইনে সেভ হয়েছে' : 'Delivery charges saved offline',
        );
        return;
      }
      const { error } = await supabase.from('settings').update(patch).eq('id', 1);
      if (error) {
        if (isNetworkError(error)) {
          await persistSettingsPatchOffline(patch, nextSettings);
          showToast(
            lang === 'bn' ? 'ডেলিভারি চার্জ অফলাইনে সেভ হয়েছে' : 'Delivery charges saved offline',
          );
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
        showToast(
          lang === 'bn' ? 'ডেলিভারি চার্জ অফলাইনে সেভ হয়েছে' : 'Delivery charges saved offline',
        );
      } else {
        showToast((err as Error).message, { variant: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveExpenses = async () => {
    if (!canManageExpenses) return;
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
      showToast(
        lang === 'bn' ? 'খরচের সেটিংস অফলাইনে সেভ হয়েছে' : 'Expense settings saved offline',
      );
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

  const syncProductsEverywhere = async (nextProducts: Product[]) => {
    qc.setQueryData<Product[]>(['products'], nextProducts);
    writeLocalJson('products', nextProducts);

    // Keep any legacy local catalog snapshot synchronized with live product updates
    try {
      const rawCat = localStorage.getItem('sheveils_catalog_table_v3');
      if (rawCat) {
        const parsed = JSON.parse(rawCat);
        if (Array.isArray(parsed)) {
          const byId = new Map(nextProducts.map((p) => [p.id, p]));
          const byName = new Map(nextProducts.map((p) => [p.name.trim().toLowerCase(), p]));
          const patched = parsed.map((row: Record<string, unknown>) => {
            const linked =
              (typeof row.product_id === 'string' && byId.get(row.product_id)) ||
              byName.get(String(row.name || '').trim().toLowerCase());
            if (!linked) return row;
            const sizesArr =
              settings?.company?.product_sizes?.[linked.id] || linked.sizes || [];
            return {
              ...row,
              product_id: linked.id,
              name: linked.name,
              price: String(linked.price ?? 0),
              variants: linked.variants || row.variants,
              sizes: sizesArr.length > 0 ? sizesArr.join(', ') : row.sizes,
              image_path: linked.image_path || row.image_path,
            };
          });
          localStorage.setItem('sheveils_catalog_table_v3', JSON.stringify(patched));
        }
      }
    } catch {
      // ignore local catalog sync errors
    }

    await Promise.all([
      qc.invalidateQueries({ queryKey: ['products'] }),
      qc.invalidateQueries({ queryKey: ['product_costs'] }),
      qc.invalidateQueries({ queryKey: ['sales_summary'] }),
      qc.invalidateQueries({ queryKey: ['profit_summary'] }),
      qc.invalidateQueries({ queryKey: ['settings'] }),
    ]);
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageProducts || !newProdName.trim() || !newProdShort.trim()) return;
    if (!requireOnlineForCatalog()) return;
    setBusy(true);
    try {
      const variants = parseCommaList(newProdVariants);
      const customSizes = parseCommaList(newProdSizes);
      const nextSort = products.length > 0 ? Math.max(...products.map((p) => p.sort)) + 1 : 0;
      const cleanName = newProdName.trim();
      const cleanShort = newProdShort.trim().toUpperCase();
      const cleanPrice = Math.max(0, Number(newProdPrice) || 0);
      const { data, error } = await supabase
        .from('products')
        .insert({
          name: cleanName,
          short: cleanShort,
          price: cleanPrice,
          variants,
          sort: nextSort,
          active: true,
        })
        .select('id')
        .single();
      if (error) throw error;

      const addedProd: Product | null = data?.id
        ? {
            id: data.id,
            name: cleanName,
            short: cleanShort,
            price: cleanPrice,
            variants,
            sizes: customSizes,
            sort: nextSort,
            active: true,
          }
        : null;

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
      await syncProductsEverywhere(addedProd ? [...products, addedProd] : products);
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
    if (!canManageProducts || !editingProdId || !editProdName.trim() || !editProdShort.trim()) return;
    if (!requireOnlineForCatalog()) return;
    setBusy(true);
    try {
      const variants = parseCommaList(editProdVariants);
      const customSizes = parseCommaList(editProdSizes);
      const cleanName = editProdName.trim();
      const cleanShort = editProdShort.trim().toUpperCase();
      const cleanPrice = Math.max(0, Number(editProdPrice) || 0);
      const cleanCost = Math.max(0, Number(editProdCost) || 0);

      const { error } = await supabase
        .from('products')
        .update({
          name: cleanName,
          short: cleanShort,
          price: cleanPrice,
          variants,
        })
        .eq('id', editingProdId);
      if (error) throw error;

      const { error: costErr } = await supabase.from('product_costs').upsert({
        product_id: editingProdId,
        cost: cleanCost,
      });
      if (costErr) throw costErr;

      const nextSizeMap = { ...(settings?.company?.product_sizes || {}) };
      if (customSizes.length > 0) {
        nextSizeMap[editingProdId] = customSizes;
      } else {
        delete nextSizeMap[editingProdId];
      }
      await saveProductSizesMap(nextSizeMap);

      const nextProducts = products.map((p) =>
        p.id === editingProdId
          ? { ...p, name: cleanName, short: cleanShort, price: cleanPrice, variants, sizes: customSizes }
          : p,
      );
      setEditingProdId(null);
      await syncProductsEverywhere(nextProducts);
      showToast(lang === 'bn' ? 'প্রোডাক্ট সব জায়গায় আপডেট হয়েছে' : 'Product updated everywhere');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProduct = async (prod: Product) => {
    if (!canManageProducts) return;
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
      await syncProductsEverywhere(products.filter((p) => p.id !== prod.id));
      showToast(lang === 'bn' ? 'প্রোডাক্ট মুছে ফেলা হয়েছে' : 'Product deleted');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleProductImageUpload = async (prod: Product, file: File) => {
    if (!canManageProducts) return;
    if (!requireOnlineForCatalog()) return;
    setBusy(true);
    try {
      const oldPath = prod.image_path;
      const newPath = await uploadCatalogPhotoHD(prod.id, file);
      const { error } = await supabase
        .from('products')
        .update({ image_path: newPath })
        .eq('id', prod.id);
      if (error) throw error;
      if (oldPath) await removeMediaPath(oldPath);
      await syncProductsEverywhere(
        products.map((p) => (p.id === prod.id ? { ...p, image_path: newPath } : p)),
      );
      showToast(lang === 'bn' ? 'HD ছবি আপলোড হয়েছে' : 'HD photo uploaded');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleProductActive = async (prod: Product) => {
    if (!canManageProducts) return;
    if (!requireOnlineForCatalog()) return;
    try {
      const nextActive = !prod.active;
      const { error } = await supabase
        .from('products')
        .update({ active: nextActive })
        .eq('id', prod.id);
      if (error) throw error;
      await syncProductsEverywhere(
        products.map((p) => (p.id === prod.id ? { ...p, active: nextActive } : p)),
      );
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleAddSize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageProducts || !newSizeName.trim()) return;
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
    if (!canManageProducts) return;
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

  const devPhotoUrl = getMediaUrl(settings?.company?.developer_photo_path);
  const selfMember = staffList.find((m) => m.id === (user?.id || staff?.id)) || staff;
  const selfSched = resolveStaffDutySchedule(selfMember, settings);
  const selfEval = evaluateDutyStatus(selfSched, clock);

  return (
    <div className="space-y-3 pb-6">
      {/* 1. Organization Logo Header (Tap logo or header to expand Organization & Account Details) */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
        <div className="p-3.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setOrgDetailsOpen((prev) => !prev);
            }}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 flex-wrap">
              {(!compName || compName.trim().toLowerCase() === 'sheveils') ? (
                <>
                  <img
                    src="/assets/catalog/sheveils-logo-dark.png"
                    alt="SheVeils"
                    className="h-6 w-auto object-contain dark:hidden"
                  />
                  <img
                    src="/assets/catalog/sheveils-logo-light.png"
                    alt="SheVeils"
                    className="h-6 w-auto object-contain hidden dark:block"
                  />
                </>
              ) : (
                <span className="text-[15px] font-extrabold text-[var(--text)] truncate">
                  {compName}
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${ownAccess.badgeClass}`}
              >
                {lang === 'bn' ? ownAccess.positionLabelBn : ownAccess.positionLabelEn}
              </span>
            </div>
            <div className="text-xs font-semibold text-[var(--text-soft)] truncate mt-0.5">
              {staff?.name || user?.email}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
              {compPhone || compAddr || user?.email}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setOrgDetailsOpen((prev) => !prev);
            }}
            aria-label={lang === 'bn' ? 'বিস্তারিত' : 'Details'}
            className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--text-soft)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronDown
              className={`w-4 h-4 ${orgDetailsOpen ? 'rotate-180 text-[var(--primary)]' : ''}`}
            />
          </button>
        </div>

        {orgDetailsOpen && (
          <div className="px-3.5 pb-3.5 pt-3 border-t border-[var(--border-subtle)] space-y-3 bg-[var(--surface-2)]/40">
            {/* Organization Details & Logo Editor */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--text)]">
                {t('company_info')}
              </span>
              {isOwner && (
                <label className="px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer tactile">
                  <ImagePlus className="w-3.5 h-3.5 text-[var(--primary)]" />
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
                className="w-full px-3 py-2 rounded-xl glass-input text-sm text-[var(--text)] disabled:opacity-70"
              />
              <input
                type="text"
                disabled={!isOwner}
                value={compAddr}
                onChange={(e) => setCompAddr(e.target.value)}
                placeholder={t('company_address')}
                className="w-full px-3 py-2 rounded-xl glass-input text-xs text-[var(--text)] disabled:opacity-70"
              />
              <input
                type="text"
                disabled={!isOwner}
                value={compPhone}
                onChange={(e) => setCompPhone(e.target.value)}
                placeholder={t('company_phone')}
                className="w-full px-3 py-2 rounded-xl glass-input text-xs tabular-nums text-[var(--text)] disabled:opacity-70"
              />
              {isOwner && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={saveCompanySettings}
                  className="w-full py-2.5 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
                >
                  <Save className="w-4 h-4" />
                  <span>{t('save_company')}</span>
                </button>
              )}
            </div>

            {/* Logged-in Account & Permissions */}
            <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text)] truncate">
                    {staff?.name || user?.email}
                  </div>
                  <div className="text-[11px] text-[var(--text-soft)] truncate">{user?.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setShowMyPerms((prev) => !prev);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)] inline-flex items-center gap-1 shrink-0 cursor-pointer tactile"
                >
                  <BadgeCheck className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'আমার অনুমতি' : 'My Access'}</span>
                  <ChevronDown className={`w-3 h-3 ${showMyPerms ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {showMyPerms && (() => {
                const allowedView = PERMISSION_DEFINITIONS.filter(
                  (d) => d.group === 'view' && ownAccess.perms[d.key],
                );
                const allowedEdit = PERMISSION_DEFINITIONS.filter(
                  (d) => d.group === 'edit' && ownAccess.perms[d.key],
                );
                return (
                  <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] space-y-2">
                    <div>
                      <div className="text-[10.5px] font-bold text-[var(--text-soft)] flex items-center gap-1 mb-1">
                        <Eye className="w-3 h-3 text-[var(--primary)]" />
                        <span>
                          {lang === 'bn'
                            ? `দেখার অনুমতি (${allowedView.length}/6)`
                            : `View Access (${allowedView.length}/6)`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {PERMISSION_DEFINITIONS.filter((d) => d.group === 'view').map((d) => {
                          const ok = ownAccess.perms[d.key];
                          return (
                            <span
                              key={d.key}
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                                ok
                                  ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-500/8 border-slate-300/60 dark:border-slate-700 text-slate-400 line-through'
                              }`}
                            >
                              {lang === 'bn' ? d.labelBn : d.labelEn}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10.5px] font-bold text-[var(--text-soft)] flex items-center gap-1 mb-1">
                        <Pencil className="w-3 h-3 text-[var(--primary)]" />
                        <span>
                          {lang === 'bn'
                            ? `এডিট ও কন্ট্রোল অনুমতি (${allowedEdit.length}/10)`
                            : `Edit & Control Access (${allowedEdit.length}/10)`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {PERMISSION_DEFINITIONS.filter((d) => d.group === 'edit').map((d) => {
                          const ok = ownAccess.perms[d.key];
                          return (
                            <span
                              key={d.key}
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                                ok
                                  ? 'bg-[var(--primary)]/12 border-[var(--primary)]/30 text-[var(--primary)]'
                                  : 'bg-slate-500/8 border-slate-300/60 dark:border-slate-700 text-slate-400 line-through'
                              }`}
                            >
                              {lang === 'bn' ? d.labelBn : d.labelEn}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </section>

      {topSlot}

      {/* 2. Preferences Group (Clean List Rows: Dark Mode, Language, Sound, Haptics, Install) */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
        {/* Dark Mode Switch */}
        <button
          type="button"
          role="switch"
          aria-checked={theme === 'dark'}
          onClick={() => {
            triggerHaptic('light');
            toggleTheme();
          }}
          className="w-full min-h-[52px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
              {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[var(--text)]">
                {lang === 'bn' ? 'ডার্ক মোড' : 'Dark Mode'}
              </span>
              <span className="block text-[11px] text-[var(--text-soft)]">
                {theme === 'dark' ? t('dark_status') : t('light_status')}
              </span>
            </span>
          </span>
          <SwitchPill checked={theme === 'dark'} />
        </button>

        {/* Language Toggle Row */}
        <div className="w-full min-h-[52px] px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold text-[var(--text)]">
                {lang === 'bn' ? 'ভাষা' : 'Language'}
              </div>
              <div className="text-[11px] text-[var(--text-soft)]">
                {lang === 'bn' ? 'বাংলা' : 'English'}
              </div>
            </div>
          </div>

          <div className="flex bg-[var(--surface-2)] border border-[var(--border)] rounded-full p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setLang('bn');
              }}
              className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer ${
                lang === 'bn'
                  ? 'bg-[var(--primary)] text-white'
                  : 'text-[var(--text-soft)]'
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
              className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer ${
                lang === 'en'
                  ? 'bg-[var(--primary)] text-white'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        {/* Touch & Action Sounds */}
        <button
          type="button"
          role="switch"
          aria-checked={soundEnabled}
          onClick={() => {
            const next = toggleSound();
            showToast(
              next
                ? lang === 'bn'
                  ? 'টাচ সাউন্ড চালু হয়েছে'
                  : 'Touch sound enabled'
                : lang === 'bn'
                  ? 'টাচ সাউন্ড বন্ধ হয়েছে'
                  : 'Touch sound disabled',
              { durationMs: 1600 },
            );
          }}
          className="w-full min-h-[52px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
              <Volume2 className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[var(--text)]">
                {lang === 'bn' ? 'টাচ ও অ্যাকশন সাউন্ড' : 'Touch & Action Sounds'}
              </span>
            </span>
          </span>
          <SwitchPill checked={soundEnabled} />
        </button>

        {/* Haptic Vibration */}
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
          className="w-full min-h-[52px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
              <Vibrate className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[var(--text)]">
                {lang === 'bn' ? 'হ্যাপটিক ভাইব্রেশন' : 'Haptic Vibration'}
              </span>
            </span>
          </span>
          <SwitchPill checked={hapticEnabled} />
        </button>

        {/* PWA Install Row (only renders if browser can install or iOS) */}
        <div className="empty:hidden px-3.5 py-2.5">
          <PWAInstallButton />
        </div>
      </section>

      {/* 3. Workspace & Operations Group */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
        {/* Duty Time & Team Schedule */}
        <div>
          <button
            type="button"
            aria-expanded={openSection === 'duty'}
            onClick={() => toggleSection('duty')}
            className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span
                className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                  selfEval.isOnDuty
                    ? 'bg-emerald-500/14 border-emerald-500/35'
                    : 'bg-[var(--surface-2)] border-[var(--border-subtle)]'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    selfEval.isOnDuty ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500'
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
              className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
                openSection === 'duty' ? 'rotate-180 text-[var(--primary)]' : ''
              }`}
            />
          </button>

          {openSection === 'duty' && (
            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3 bg-[var(--surface-2)]/35">
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)]">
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
                  className="px-3 py-1.5 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tactile shrink-0"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'সেট / পরিবর্তন' : 'Manage'}</span>
                </button>
              </div>

              {canManageDuty && staffList.length > 0 && (() => {
                const adminEmailMap = new Map((teamAdminList || []).map((m) => [m.id, m]));
                const rawMerged = staffList.map((m) => ({
                  ...m,
                  email: adminEmailMap.get(m.id)?.email || m.email || null,
                  created_at: adminEmailMap.get(m.id)?.created_at || m.created_at,
                }));
                const sortedEvals = sortTeamEvaluationsSmart(
                  rawMerged.map((member) => {
                    const sched = resolveStaffDutySchedule(member, settings);
                    const ev = evaluateDutyStatus(sched, clock);
                    return { member, sched, ev };
                  }),
                  settings,
                  isOwner,
                );
                const mergedTeam = sortedEvals.map((x) => x.member);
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
                        <span>
                          {isOwner
                            ? lang === 'bn'
                              ? 'টিম পদবী, অনুমতি ও ডিউটি'
                              : 'Team Positions, Access & Duty'
                            : lang === 'bn'
                              ? 'টিম ডিউটি শিডিউল'
                              : 'Team Duty Schedule'}
                        </span>
                      </span>
                      <span className="tabular-nums text-[10.5px]">
                        {mergedTeam.length} {lang === 'bn' ? 'জন' : 'members'}
                      </span>
                    </div>

                    {isOwner && hasDuplicateNames && (
                      <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          {lang === 'bn'
                            ? 'একই নামে একাধিক অ্যাকাউন্ট আছে। পুরাতন ডুপ্লিকেট অ্যাকাউন্টের পাশে ডিলিট বাটনে চেপে সব পুরাতন অর্ডার আসল অ্যাকাউন্টে মার্জ করে সরিয়ে ফেলতে পারেন।'
                            : 'Duplicate team names detected. Tap the delete icon on any old duplicate account to merge its orders into the active account and remove it.'}
                        </span>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {sortedEvals.map(({ member, sched, ev }) => {
                        const memberProf = resolveStaffProfile(member, settings);
                        const isEditingMember = editingStaffDutyId === member.id;
                        const isRemovingMember = removingStaffId === member.id;
                        const isSelf = member.id === user?.id;
                        const isDuplicateName =
                          (nameCounts.get((member.name || '').trim().toLowerCase()) || 0) > 1;
                        const otherMembers = mergedTeam.filter((x) => x.id !== member.id);

                        const openMemberEditor = (tab: 'access' | 'duty') => {
                          triggerHaptic('light');
                          setRemovingStaffId(null);
                          if (isEditingMember && (!isOwner || memberEditorTab === tab)) {
                            setEditingStaffDutyId(null);
                          } else {
                            setEditingStaffDutyId(member.id);
                            setMemberEditorTab(isOwner ? tab : 'duty');
                            setStaffDutyDraft(normalizeDutySchedule(sched));
                            setAccessPresetDraft(memberProf.presetId);
                            setAccessTitleDraft(member.position || '');
                            setAccessPermsDraft(memberProf.permissions);
                          }
                        };

                        return (
                          <div
                            key={member.id}
                            className="rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] p-2.5 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                    ev.isOnDuty
                                      ? 'bg-emerald-500'
                                      : 'bg-slate-400 dark:bg-slate-500'
                                  }`}
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-[var(--text)] flex items-center gap-1.5 flex-wrap">
                                    <span className="truncate">{member.name}</span>
                                    {isOwner && (
                                      <span
                                        className={`px-1.5 py-0.2 rounded-full border text-[9.5px] font-bold shrink-0 ${memberProf.badgeClass}`}
                                      >
                                        {lang === 'bn'
                                          ? memberProf.positionLabelBn
                                          : memberProf.positionLabelEn}
                                      </span>
                                    )}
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
                                {isOwner && member.role !== 'owner' && (
                                  <button
                                    type="button"
                                    onClick={() => openMemberEditor('access')}
                                    className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer tactile shrink-0 ${
                                      isEditingMember && memberEditorTab === 'access'
                                        ? 'bg-[var(--primary)] text-white'
                                        : 'bg-[var(--surface-2)] text-[var(--primary)]'
                                    }`}
                                  >
                                    {lang === 'bn' ? 'পদবী ও অনুমতি' : 'Access'}
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => openMemberEditor('duty')}
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer tactile shrink-0 ${
                                    isEditingMember && memberEditorTab === 'duty'
                                      ? 'bg-[var(--primary)] text-white'
                                      : 'bg-[var(--surface-2)] text-[var(--text)]'
                                  }`}
                                >
                                  {isEditingMember && memberEditorTab === 'duty'
                                    ? t('cancel')
                                    : lang === 'bn'
                                      ? 'শিফট'
                                      : 'Shift'}
                                </button>

                                {isOwner && !isSelf && (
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
                                        setMergeTargetStaffId(
                                          sameNameMatch?.id || otherMembers[0]?.id || '',
                                        );
                                      }
                                    }}
                                    title={lang === 'bn' ? 'ডুপ্লিকেট সরান / মার্জ' : 'Merge & Remove'}
                                    aria-label={lang === 'bn' ? 'ডুপ্লিকেট সরান' : 'Remove member'}
                                    className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer tactile shrink-0 ${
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

                            {isOwner && isRemovingMember && !isSelf && (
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
                                    className="px-3 py-2 rounded-xl bg-[var(--surface-2)] text-[11px] font-bold text-[var(--text-soft)] cursor-pointer tactile"
                                  >
                                    {t('cancel')}
                                  </button>
                                </div>
                              </div>
                            )}

                            {isEditingMember && isOwner && memberEditorTab === 'access' && (
                              <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--primary)]/25 space-y-3">
                                {member.role === 'owner' ? (
                                  <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                    {lang === 'bn'
                                      ? 'ওনার অ্যাকাউন্টে সবকিছু দেখা ও এডিট করার পূর্ণ অনুমতি সবসময় সক্রিয় থাকে।'
                                      : 'Owner account always has full view & edit access across the app.'}
                                  </div>
                                ) : (
                                  <>
                                    <div className="space-y-1.5">
                                      <div className="text-[10.5px] font-bold text-[var(--text-soft)]">
                                        {lang === 'bn'
                                          ? 'পদবী ও রোল প্রিসেট বেছে নিন:'
                                          : 'Choose Position Preset:'}
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {ASSIGNABLE_PRESET_IDS.map((pid) => {
                                          const def = POSITION_PRESETS[pid];
                                          const active = accessPresetDraft === pid;
                                          return (
                                            <button
                                              key={pid}
                                              type="button"
                                              onClick={() => {
                                                triggerHaptic('light');
                                                setAccessPresetDraft(pid);
                                                setAccessPermsDraft(
                                                  getDefaultPermissionsForPreset(pid),
                                                );
                                              }}
                                              className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold cursor-pointer tactile ${
                                                active
                                                  ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                                                  : 'bg-[var(--surface)] border-[var(--border-subtle)] text-[var(--text)]'
                                              }`}
                                            >
                                              {lang === 'bn' ? def.labelBn : def.labelEn}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>

                                    <div className="space-y-1">
                                      <label className="block text-[10.5px] font-bold text-[var(--text-soft)]">
                                        {lang === 'bn'
                                          ? 'কাস্টম পদবীর নাম (ঐচ্ছিক)'
                                          : 'Custom Position Title (Optional)'}
                                      </label>
                                      <input
                                        type="text"
                                        value={accessTitleDraft}
                                        onChange={(e) => setAccessTitleDraft(e.target.value)}
                                        placeholder={
                                          lang === 'bn'
                                            ? POSITION_PRESETS[accessPresetDraft]?.labelBn
                                            : POSITION_PRESETS[accessPresetDraft]?.labelEn
                                        }
                                        className="w-full px-3 py-1.5 rounded-xl glass-input text-xs font-bold text-[var(--text)]"
                                      />
                                    </div>

                                    <div className="space-y-1.5">
                                      <div className="text-[11px] font-extrabold text-[var(--text)] flex items-center gap-1.5">
                                        <Eye className="w-3.5 h-3.5 text-[var(--primary)]" />
                                        <span>
                                          {lang === 'bn'
                                            ? 'কে কী দেখতে পারবে (View)'
                                            : 'What They Can View'}
                                        </span>
                                      </div>
                                      <div className="space-y-1">
                                        {PERMISSION_DEFINITIONS.filter((d) => d.group === 'view').map(
                                          (def) => {
                                            const enabled = Boolean(accessPermsDraft[def.key]);
                                            return (
                                              <label
                                                key={def.key}
                                                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border cursor-pointer ${
                                                  enabled
                                                    ? 'bg-emerald-500/8 border-emerald-500/30'
                                                    : 'bg-[var(--surface)] border-[var(--border-subtle)] opacity-85'
                                                }`}
                                              >
                                                <span className="min-w-0">
                                                  <span className="block text-[11.5px] font-bold text-[var(--text)]">
                                                    {lang === 'bn' ? def.labelBn : def.labelEn}
                                                  </span>
                                                  <span className="block text-[10px] text-[var(--text-soft)] leading-tight">
                                                    {lang === 'bn' ? def.hintBn : def.hintEn}
                                                  </span>
                                                </span>
                                                <input
                                                  type="checkbox"
                                                  checked={enabled}
                                                  onChange={(e) => {
                                                    triggerHaptic('light');
                                                    const checked = e.target.checked;
                                                    setAccessPermsDraft((prev) =>
                                                      normalizePermissions(accessPresetDraft, {
                                                        ...prev,
                                                        [def.key]: checked,
                                                      }),
                                                    );
                                                  }}
                                                  className="w-4 h-4 accent-emerald-600 shrink-0"
                                                />
                                              </label>
                                            );
                                          },
                                        )}
                                      </div>
                                    </div>

                                    <div className="space-y-1.5">
                                      <div className="text-[11px] font-extrabold text-[var(--text)] flex items-center gap-1.5">
                                        <Pencil className="w-3.5 h-3.5 text-[var(--primary)]" />
                                        <span>
                                          {lang === 'bn'
                                            ? 'কে কী এডিট ও নিয়ন্ত্রণ করতে পারবে (Edit)'
                                            : 'What They Can Edit & Control'}
                                        </span>
                                      </div>
                                      <div className="space-y-1">
                                        {PERMISSION_DEFINITIONS.filter((d) => d.group === 'edit').map(
                                          (def) => {
                                            const enabled = Boolean(accessPermsDraft[def.key]);
                                            return (
                                              <label
                                                key={def.key}
                                                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border cursor-pointer ${
                                                  enabled
                                                    ? 'bg-[var(--primary)]/8 border-[var(--primary)]/30'
                                                    : 'bg-[var(--surface)] border-[var(--border-subtle)] opacity-85'
                                                }`}
                                              >
                                                <span className="min-w-0">
                                                  <span className="block text-[11.5px] font-bold text-[var(--text)]">
                                                    {lang === 'bn' ? def.labelBn : def.labelEn}
                                                  </span>
                                                  <span className="block text-[10px] text-[var(--text-soft)] leading-tight">
                                                    {lang === 'bn' ? def.hintBn : def.hintEn}
                                                  </span>
                                                </span>
                                                <input
                                                  type="checkbox"
                                                  checked={enabled}
                                                  onChange={(e) => {
                                                    triggerHaptic('light');
                                                    const checked = e.target.checked;
                                                    setAccessPermsDraft((prev) =>
                                                      normalizePermissions(accessPresetDraft, {
                                                        ...prev,
                                                        [def.key]: checked,
                                                      }),
                                                    );
                                                  }}
                                                  className="w-4 h-4 accent-[var(--primary)] shrink-0"
                                                />
                                              </label>
                                            );
                                          },
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-2 pt-1">
                                      <button
                                        type="button"
                                        disabled={updateStaffAccess.isPending}
                                        onClick={() => {
                                          triggerHaptic('success');
                                          updateStaffAccess.mutate(
                                            {
                                              staffId: member.id,
                                              position: accessTitleDraft.trim() || null,
                                              positionPreset: accessPresetDraft,
                                              permissions: accessPermsDraft,
                                            },
                                            {
                                              onSuccess: () => {
                                                setEditingStaffDutyId(null);
                                                showToast(
                                                  lang === 'bn'
                                                    ? `${member.name}-এর পদবী ও অনুমতি সেভ হয়েছে`
                                                    : `Updated position & access for ${member.name}`,
                                                );
                                              },
                                              onError: (err) =>
                                                showToast((err as Error).message, {
                                                  variant: 'error',
                                                }),
                                            },
                                          );
                                        }}
                                        className="flex-1 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile disabled:opacity-60"
                                      >
                                        <Save className="w-3.5 h-3.5" />
                                        <span>
                                          {lang === 'bn' ? 'পদবী ও অনুমতি সেভ করুন' : 'Save Access'}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingStaffDutyId(null)}
                                        className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-bold text-[var(--text-soft)] cursor-pointer"
                                      >
                                        {t('cancel')}
                                      </button>
                                    </div>
                                  </>
                                )}
                              </div>
                            )}

                            {isEditingMember && memberEditorTab === 'duty' && (() => {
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
                                <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--primary)]/25 space-y-2.5">
                                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--surface)]">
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
                                      {memberDraftSlots.length}{' '}
                                      {lang === 'bn' ? 'শিফট' : 'shifts'} ·{' '}
                                      {formatDurationShort(memberTotalMins, lang)}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap gap-1">
                                    {DUTY_PRESETS.map((p) => {
                                      const isPresetActive = memberDraftSlots.some(
                                        (s) =>
                                          s.startTime === p.startTime && s.endTime === p.endTime,
                                      );
                                      return (
                                        <button
                                          key={p.id}
                                          type="button"
                                          onClick={() => {
                                            triggerHaptic('light');
                                            const idx = memberDraftSlots.findIndex(
                                              (s) =>
                                                s.startTime === p.startTime &&
                                                s.endTime === p.endTime,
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
                                              ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                                              : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text)]'
                                          }`}
                                        >
                                          {isPresetActive && (
                                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                                          )}
                                          <span>{lang === 'bn' ? p.labelBn : p.labelEn}</span>
                                        </button>
                                      );
                                    })}
                                  </div>

                                  <div className="space-y-1.5">
                                    {memberDraftSlots.map((slot, sIdx) => (
                                      <div
                                        key={`${sIdx}-${slot.startTime}-${slot.endTime}`}
                                        className="p-2 rounded-xl bg-[var(--surface)] space-y-1.5"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="text-[10.5px] font-extrabold text-[var(--text)] tabular-nums">
                                            {lang === 'bn' ? `শিফট ${sIdx + 1}` : `Shift ${sIdx + 1}`}{' '}
                                            ·{' '}
                                            <span className="font-semibold text-[var(--text-soft)]">
                                              {formatSlotWindow(slot, lang)} (
                                              {formatDurationShort(
                                                getSlotDurationMinutes(slot),
                                                lang,
                                              )}
                                              )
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
                                              aria-label={
                                                lang === 'bn' ? 'শিফট মুছুন' : 'Remove shift'
                                              }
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
                                          const last =
                                            memberDraftSlots[memberDraftSlots.length - 1];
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
                                        className="w-full py-1.5 rounded-xl border border-dashed border-[var(--primary)]/45 bg-[var(--primary)]/6 text-[var(--primary)] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer tactile"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>
                                          {lang === 'bn'
                                            ? 'আরেকটি শিফট যোগ করুন'
                                            : 'Add Another Shift'}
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
                                              : 'bg-[var(--surface)] border-[var(--border-subtle)] text-[var(--text-soft)]'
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
                                            showToast((err as Error).message, {
                                              variant: 'error',
                                            }),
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
        </div>

        {/* Delivery Management (Owner Only) */}
        {isOwner && (
          <div>
            <button
              type="button"
              aria-expanded={openSection === 'delivery'}
              onClick={() => toggleSection('delivery')}
              className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Truck className="w-4 h-4" />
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
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
                  openSection === 'delivery' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'delivery' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3 bg-[var(--surface-2)]/35">
                <label
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border cursor-pointer ${
                    teamVisible
                      ? 'bg-blue-500/10 border-[var(--primary)]/40 text-[var(--text)]'
                      : 'bg-[var(--surface)] border-[var(--border-subtle)] text-[var(--text)]'
                  }`}
                >
                  <span className="text-xs font-semibold">{t('team_visibility')}</span>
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
                      className="w-full px-3 py-2 rounded-xl glass-input text-sm font-bold tabular-nums"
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
                      className="w-full px-3 py-2 rounded-xl glass-input text-sm font-bold tabular-nums"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveDelivery}
                  className="w-full py-2.5 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
                >
                  <Save className="w-4 h-4" />
                  <span>{t('save')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Expenses & Ad Spend */}
        {canManageExpenses && (
          <div>
            <button
              type="button"
              aria-expanded={openSection === 'expenses'}
              onClick={() => toggleSection('expenses')}
              className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Wallet className="w-4 h-4" />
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
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
                  openSection === 'expenses' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'expenses' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-4 bg-[var(--surface-2)]/35">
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
                        className="w-full px-3 py-2 rounded-xl glass-input text-sm font-bold tabular-nums"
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
                        className="w-full px-3 py-2 rounded-xl glass-input text-sm font-bold tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-[var(--text-soft)]">{t('monthly_wages')}</div>
                    {wages.map((w) => (
                      <div
                        key={w.id}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] text-xs"
                      >
                        <span className="font-semibold">{w.name}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-bold tabular-nums">{fmtBDT(w.monthly)}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setWages((prev) => prev.filter((item) => item.id !== w.id))
                            }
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
                        className="flex-1 px-3 py-2 rounded-xl glass-input text-xs"
                      />
                      <input
                        type="number"
                        value={newWageMonthly}
                        onChange={(e) => setNewWageMonthly(e.target.value)}
                        placeholder="৳"
                        className="w-24 px-3 py-2 rounded-xl glass-input text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={handleAddWage}
                        className="px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--primary)] cursor-pointer tactile"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveExpenses}
                    className="w-full py-2.5 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
                  >
                    <Save className="w-4 h-4" />
                    <span>{t('save_expenses')}</span>
                  </button>
                </div>

                <div className="pt-3 border-t border-dashed border-[var(--border-subtle)]">
                  <ExpenseManagerPanel compact />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Products & Catalog */}
        {canManageProducts && (
          <div>
            <button
              type="button"
              aria-expanded={openSection === 'products'}
              onClick={() => toggleSection('products')}
              className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-4 h-4" />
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
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
                  openSection === 'products' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'products' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3 bg-[var(--surface-2)]/35">
                <form
                  onSubmit={handleAddProduct}
                  className="space-y-2 p-3 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)]"
                >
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
                                  ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                                  : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-soft)]'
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

                <div className="space-y-2">
                  {products.map((prod) => {
                    const url = getMediaUrl(prod.image_path);
                    const costVal = costMap.get(prod.id) ?? 0;
                    const prodSizes = getProductSizes(prod, settings, sizes);
                    const isCustomSizes = Boolean(settings?.company?.product_sizes?.[prod.id]?.length);
                    const isEditing = editingProdId === prod.id;
                    const isConfirmDelete = confirmDeleteProdId === prod.id;

                    return (
                      <div
                        key={prod.id}
                        className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] space-y-2"
                      >
                        <div className="flex items-center gap-2.5">
                          <label
                            title={lang === 'bn' ? 'HD ছবি আপলোড করুন' : 'Upload HD photo'}
                            className="w-12 h-12 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center shrink-0 cursor-pointer relative group"
                          >
                            {url ? (
                              <img src={url} alt={prod.name} className="w-full h-full object-cover" />
                            ) : (
                              <ImagePlus className="w-4 h-4 text-[var(--primary)]" />
                            )}
                            <span className="absolute inset-x-0 bottom-0 bg-black/60 text-white text-[8px] font-bold tracking-wider text-center leading-tight py-[1px]">
                              HD
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void handleProductImageUpload(prod, f);
                              }}
                              className="hidden"
                            />
                          </label>

                          <div className="flex-1 min-w-0">
                            <div className="text-[13px] font-bold text-[var(--text)] leading-snug break-words">
                              {prod.name}{' '}
                              <span className="text-[var(--primary)] font-extrabold">
                                ({prod.short})
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--text-soft)] tabular-nums mt-0.5">
                              {fmtBDT(prod.price)} · {lang === 'bn' ? 'ক্রয়' : 'Cost'}{' '}
                              {fmtBDT(costVal)}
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
                              className="w-7 h-7 rounded-lg bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center cursor-pointer tactile"
                            >
                              {isEditing ? (
                                <X className="w-3.5 h-3.5" />
                              ) : (
                                <Pencil className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('warning');
                                setConfirmDeleteProdId(isConfirmDelete ? null : prod.id);
                              }}
                              title={t('delete')}
                              className="w-7 h-7 rounded-lg bg-red-500/12 text-[var(--danger)] flex items-center justify-center cursor-pointer tactile"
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
                                className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] text-[11px] font-bold cursor-pointer"
                              >
                                {t('cancel')}
                              </button>
                            </div>
                          </div>
                        )}

                        {isEditing && (
                          <form
                            onSubmit={handleSaveEditProduct}
                            className="p-2.5 rounded-xl bg-[var(--surface-2)] space-y-2 border border-[var(--primary)]/25"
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
                                            ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                                            : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-soft)]'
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
                                className="px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-bold text-[var(--text-soft)] cursor-pointer"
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
          </div>
        )}

        {/* Global Sizes */}
        {canManageProducts && (
          <div>
            <button
              type="button"
              aria-expanded={openSection === 'sizes'}
              onClick={() => toggleSection('sizes')}
              className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Ruler className="w-4 h-4" />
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
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
                  openSection === 'sizes' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'sizes' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5 bg-[var(--surface-2)]/35">
                <div className="flex flex-wrap gap-1.5">
                  {sizes.map((sz) => (
                    <span
                      key={sz.name}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-bold"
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
                    className="flex-1 px-3 py-2 rounded-xl glass-input text-xs"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
                  >
                    {lang === 'bn' ? 'যোগ' : 'Add'}
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* Data Export & Backup */}
        {(isOwner || ownAccess.perms.export_print_orders) && (
          <div>
            <button
              type="button"
              aria-expanded={openSection === 'backup'}
              onClick={() => toggleSection('backup')}
              className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
                  <HardDrive className="w-4 h-4" />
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
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
                  openSection === 'backup' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'backup' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-2)]/35">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await exportFullBackup(
                          isOwner,
                          'csv',
                          !ownAccess.perms.view_customer_phone,
                        );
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
                    className="py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile text-emerald-700 dark:text-emerald-400"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>{t('export_csv')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await exportFullBackup(
                          isOwner,
                          'json',
                          !ownAccess.perms.view_customer_phone,
                        );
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
                    className="py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
                  >
                    <Download className="w-4 h-4 text-[var(--primary)]" />
                    <span>{t('export_json')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Team Activity & Audit Log */}
        {isOwner && (
          <div>
            <button
              type="button"
              aria-expanded={openSection === 'audit'}
              onClick={() => toggleSection('audit')}
              className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--text)] truncate">
                    <span className="truncate">
                      {lang === 'bn' ? 'টিম অ্যাক্টিভিটি ও অডিট লগ' : 'Team Activity & Audit Log'}
                    </span>
                    <Lock className="w-3 h-3 text-[var(--primary)] shrink-0" />
                  </span>
                  <span className="block text-[11px] text-[var(--text-soft)] truncate">
                    {lang === 'bn'
                      ? 'অর্ডার, স্ট্যাটাস, পেমেন্ট ও রুলস পরিবর্তন'
                      : 'Orders, status updates, duty & permission changes'}
                  </span>
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
                  openSection === 'audit' ? 'rotate-180 text-[var(--primary)]' : ''
                }`}
              />
            </button>

            {openSection === 'audit' && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5 bg-[var(--surface-2)]/35">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--text-soft)]">
                    {lang === 'bn'
                      ? `সর্বশেষ ${auditLogs.length}টি কার্যক্রম`
                      : `Latest ${auditLogs.length} activities`}
                  </span>
                  <button
                    type="button"
                    disabled={auditFetching}
                    onClick={() => {
                      triggerHaptic('light');
                      void refetchAuditLogs();
                    }}
                    className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)] inline-flex items-center gap-1 cursor-pointer tactile disabled:opacity-60"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
                  </button>
                </div>

                {auditLogs.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] text-center text-xs text-[var(--text-soft)]">
                    {auditFetching
                      ? lang === 'bn'
                        ? 'লোড হচ্ছে...'
                        : 'Loading...'
                      : lang === 'bn'
                        ? 'এখনো কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি'
                        : 'No activity logs recorded yet'}
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-80 overflow-y-auto pr-0.5">
                    {auditLogs.map((log) => {
                      const actionLabels: Record<string, [string, string]> = {
                        created: ['নতুন অর্ডার', 'New Order'],
                        updated: ['অর্ডার এডিট', 'Order Edited'],
                        status_changed: ['স্ট্যাটাস পরিবর্তন', 'Status Changed'],
                        payment_settled: ['পেমেন্ট আপডেট', 'Payment Updated'],
                        deleted: ['অর্ডার ডিলিট', 'Order Deleted'],
                        access_changed: ['অ্যাক্সেস পরিবর্তন', 'Access Updated'],
                        duty_changed: ['ডিউটি শিফট', 'Duty Updated'],
                        staff_merged: ['টিম মার্জ/রিমুভ', 'Member Merged'],
                      };
                      const [bnLbl, enLbl] = actionLabels[log.action] || [log.action, log.action];
                      return (
                        <div
                          key={log.id}
                          className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] flex items-start justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-[var(--text)]">{log.actor_name}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border ${
                                  log.category === 'team'
                                    ? 'bg-violet-500/12 border-violet-500/25 text-violet-700 dark:text-violet-300'
                                    : 'bg-[var(--primary)]/10 border-[var(--primary)]/25 text-[var(--primary)]'
                                }`}
                              >
                                {lang === 'bn' ? bnLbl : enLbl}
                              </span>
                              {log.order_no ? (
                                <span className="text-[11px] font-extrabold text-[var(--text)] tabular-nums">
                                  #{log.order_no}
                                </span>
                              ) : null}
                            </div>
                            {log.target_name && (
                              <div className="text-[11px] text-[var(--text-soft)] truncate">
                                {log.target_name}
                              </div>
                            )}
                          </div>
                          <span className="text-[10px] font-medium text-[var(--text-muted)] tabular-nums shrink-0 whitespace-nowrap">
                            {formatDateTime(log.created_at, lang)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. App & Account Group (Updates, About, Sign Out) */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
        {/* App Updates Row */}
        <div>
          <button
            type="button"
            disabled={checkingUpdate || downloadingUpdate}
            onClick={handleCheckUpdates}
            className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer disabled:opacity-70 text-left"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  updateInfo?.hasUpdate
                    ? 'bg-[var(--primary)]/14 text-[var(--primary)]'
                    : updateInfo && !updateInfo.hasUpdate
                      ? 'bg-emerald-500/14 text-emerald-600 dark:text-emerald-400'
                      : 'bg-[var(--surface-2)] text-[var(--primary)]'
                }`}
              >
                {checkingUpdate ? (
                  <Loader2 className="w-4 h-4" />
                ) : updateInfo && !updateInfo.hasUpdate ? (
                  <ShieldCheck className="w-4 h-4" />
                ) : (
                  <Smartphone className="w-4 h-4" />
                )}
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
                  {lang === 'bn' ? 'অ্যাপ আপডেট ও ভার্সন' : 'App Updates & Version'}
                </span>
                <span className="block text-[11px] text-[var(--text-soft)] truncate tabular-nums">
                  {checkingUpdate
                    ? lang === 'bn'
                      ? 'যাচাই করা হচ্ছে...'
                      : 'Checking latest release...'
                    : updateInfo?.hasUpdate
                      ? lang === 'bn'
                        ? `নতুন আপডেট v${updateInfo.latestVersion} প্রস্তুত`
                        : `Update v${updateInfo.latestVersion} available`
                      : `v${currentVersion}${currentVersionCode > 0 ? ` (${currentVersionCode})` : ''}`}
                </span>
              </span>
            </span>

            <span className="inline-flex items-center gap-1.5 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                  updateInfo?.hasUpdate
                    ? 'bg-[var(--primary)]/14 text-[var(--primary)] border border-[var(--primary)]/35'
                    : 'bg-[var(--surface-2)] text-[var(--text-soft)]'
                }`}
              >
                {updateInfo?.hasUpdate ? `New · v${updateInfo.latestVersion}` : `v${currentVersion}`}
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-soft)]" />
            </span>
          </button>

          {updateInfo?.hasUpdate && (
            <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-2)]/35 space-y-2.5">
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
                    <span>
                      {verifyingUpdate
                        ? lang === 'bn'
                          ? 'APK যাচাই করা হচ্ছে...'
                          : 'Verifying APK...'
                        : lang === 'bn'
                          ? `অ্যাপের ভেতরেই ডাউনলোড হচ্ছে${downloadBytesLabel ? ` (${downloadBytesLabel})` : '...'}`
                          : `Downloading in app${downloadBytesLabel ? ` (${downloadBytesLabel})` : '...'}`}
                    </span>
                    <span>{downloadProgress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--primary)] transition-all duration-150"
                      style={{ width: `${Math.max(8, downloadProgress)}%` }}
                    />
                  </div>
                </div>
              )}

              {updateIssueReason && !downloadingUpdate && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200 space-y-2">
                  <p className="m-0 leading-relaxed">
                    {updateIssueReason === 'signature_mismatch'
                      ? lang === 'bn'
                        ? 'ফোনের পুরোনো অ্যাপের সিগনেচার ও নতুন APK-এর সিগনেচার আলাদা। অ্যান্ড্রয়েডের নিয়মে আলাদা সিগনেচারে ওভাররাইট করা যায় না—তাই শুধু একবার পুরোনো অ্যাপটি আনইনস্টল করে নতুনটি ইনস্টল করুন (আপনার সব অর্ডার ও ডেটা ক্লাউডে ১০০% নিরাপদ আছে)। এরপর থেকে সব আপডেট সরাসরি অ্যাপ থেকেই ইনস্টল হবে।'
                        : 'Installed build uses a different signing key than the new APK. Uninstall once and install the new build cleanly (all orders & data stay 100% safe in the cloud).'
                      : updateIssueReason === 'permission_required'
                        ? lang === 'bn'
                          ? 'APK ডাউনলোড সম্পন্ন হয়েছে! নিচের বাটনে চাপ দিয়ে "Install unknown apps" চালু করুন—ফিরে এলেই আপডেট সরাসরি ইনস্টল হবে।'
                          : 'APK is downloaded! Enable "Install unknown apps" below and return to install automatically.'
                        : updateIssueReason}
                  </p>
                  {updateIssueReason === 'permission_required' && (
                    <button
                      type="button"
                      onClick={() => openInstallPermissionSettingsNative()}
                      className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer tactile"
                    >
                      {lang === 'bn' ? 'অনুমতি সেটিংস খুলুন' : 'Open Permission Settings'}
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={downloadingUpdate}
                onClick={handleInstallUpdate}
                className="w-full py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile disabled:opacity-60"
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
                    ? verifyingUpdate
                      ? lang === 'bn'
                        ? 'যাচাই করা হচ্ছে...'
                        : 'Verifying APK...'
                      : lang === 'bn'
                        ? `ডাউনলোড হচ্ছে (${downloadProgress}%)...`
                        : `Downloading (${downloadProgress}%)...`
                    : pendingApkCached && isNativeApp()
                      ? lang === 'bn'
                        ? `এখনই ইনস্টল করুন (v${updateInfo.latestVersion} প্রস্তুত)`
                        : `Install Now (v${updateInfo.latestVersion} ready)`
                      : updateIssueReason
                        ? lang === 'bn'
                          ? `আবার চেষ্টা করুন (v${updateInfo.latestVersion})`
                          : `Retry In-App Update (v${updateInfo.latestVersion})`
                        : isNativeApp()
                          ? lang === 'bn'
                            ? `v${updateInfo.latestVersion} ডাউনলোড ও ইনস্টল করুন`
                            : `Download & Install v${updateInfo.latestVersion}`
                          : lang === 'bn'
                            ? 'এখনই আপডেট ও রিলোড করুন'
                            : 'Update & Reload Now'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* About App & Developer Row */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setAboutModalOpen(true);
          }}
          className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer text-left"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-full border border-[var(--border)] overflow-hidden bg-slate-950 shrink-0">
              <img
                src={devPhotoUrl || DEFAULT_DEVELOPER_PHOTO}
                alt="Md Belal Hosen"
                className="w-full h-full object-cover"
              />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
                {lang === 'bn' ? 'অ্যাপ ও নির্মাতার পরিচিতি' : 'About App & Developer'}
              </span>
              <span className="block text-[11px] text-[var(--text-soft)] truncate">
                Md Belal Hosen · {compName || 'SheVeils'} · v{currentVersion}
              </span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-[var(--text-soft)] shrink-0" />
        </button>

        {/* Log Out Row */}
        <button
          type="button"
          onClick={signOut}
          className="w-full min-h-[50px] px-3.5 py-2.5 text-[var(--danger)] font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>{t('logout')}</span>
        </button>
      </section>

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
        <DutyStatusModal open={dutyModalOpen} onClose={() => setDutyModalOpen(false)} />
      )}

      {updateFallbackModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => setUpdateFallbackModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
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
                {updateIssueReason === 'signature_mismatch'
                  ? lang === 'bn'
                    ? 'ফোনে থাকা অ্যাপ ও নতুন APK-এর সিগনেচার এক নয়। নিচের বাটন থেকে নতুন APK ব্রাউজারে ডাউনলোড করুন এবং ফোনের পুরোনো SheVeils অ্যাপটি একবার আনইনস্টল করে নতুনটি ইনস্টল করুন (অর্ডার ডেটা ক্লাউডে নিরাপদ আছে)।'
                    : 'The new APK uses a different signing key than your installed version. Download the APK in your browser below, uninstall the old app once, and install the new one (your cloud data stays safe).'
                  : updateIssueReason
                    ? lang === 'bn'
                      ? `ইন-অ্যাপ ইনস্টল সমস্যা (${updateIssueReason})। সরাসরি ব্রাউজার থেকে APK ডাউনলোড করে ইনস্টল করুন:`
                      : `In-app install failed (${updateIssueReason}). Download and install directly from the browser:`
                    : lang === 'bn'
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
                      openLatestReleaseInBrowser(updateInfo?.apkUrl || GITHUB_LATEST_RELEASE_PAGE);
                      setUpdateFallbackModalOpen(false);
                    }}
                    className="w-full h-11 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>
                      {updateInfo?.apkUrl
                        ? lang === 'bn'
                          ? 'ব্রাউজারে APK ডাউনলোড করুন'
                          : 'Download APK in Browser'
                        : lang === 'bn'
                          ? 'রিলিজ পেজ খুলুন'
                          : 'Open Release Page'}
                    </span>
                  </button>
                ) : (
                  <a
                    href={updateInfo?.apkUrl || GITHUB_LATEST_RELEASE_PAGE}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      triggerHaptic('light');
                      setUpdateFallbackModalOpen(false);
                    }}
                    className="w-full h-11 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer tactile no-underline"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>
                      {updateInfo?.apkUrl
                        ? lang === 'bn'
                          ? 'ব্রাউজারে APK ডাউনলোড করুন'
                          : 'Download APK in Browser'
                        : lang === 'bn'
                          ? 'রিলিজ পেজ খুলুন'
                          : 'Open Release Page'}
                    </span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setUpdateFallbackModalOpen(false)}
                  className="w-full h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer tactile"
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
