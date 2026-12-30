import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Download,
  Home,
  Layers,
  Loader2,
  Menu,
  MessageCircle,
  Plus,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import { useTeamMessages } from '@/hooks/useTeamChat';
import {
  getSyncStateKind,
  triggerSyncNow,
  useProducts,
  useRealtimeAndOfflineSync,
  useSettings,
  useSizes,
  useStaffList,
  useSyncStore,
} from '@/hooks/useAppData';
import { isNativeApp, subscribeNativeKeyboard } from '@/lib/native';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { isBelalAccount } from '@/lib/permissions';
import { triggerHaptic } from '@/lib/haptics';
import {
  applyAppUpdate,
  checkForAppUpdateSmart,
  subscribeNativeUpdateEvents,
  type AppUpdateInfo,
} from '@/lib/appUpdater';
import {
  evaluateDutyStatus,
  formatSlotWindow,
  resolveStaffDutySchedule,
  useDhakaClock,
} from '@/lib/duty';
import {
  areDutyAlertsEnabled,
  clearScheduledShiftAlerts,
  hasDutyNotificationFired,
  markDutyNotificationFired,
  playDutyChime,
  sendAppUpdateSystemNotification,
  sendDutySystemNotification,
  sendTeamMessageNotification,
  syncScheduledShiftAlerts,
} from '@/lib/dutyNotification';
import { preloadAllRouteModules } from '@/App';
import { startStaffDeviceTracking, stopStaffDeviceTracking } from '@/lib/deviceTracker';
import { SyncStatusModal } from './SyncStatusModal';
import { NotificationPermissionPrompt } from './NotificationPermissionPrompt';

interface DutyAlertState {
  title: string;
  body: string;
  kind: 'upcoming' | 'start';
}

function isEditableElementFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  if (active.isContentEditable) return true;
  if (active.tagName === 'TEXTAREA' || active.tagName === 'SELECT') return true;
  if (active.tagName === 'INPUT') {
    const type = ((active as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file'].includes(type);
  }
  return false;
}

const LayoutWorkers: React.FC<{
  onDutyAlert: (alert: DutyAlertState) => void;
  onUpdateFound: (info: AppUpdateInfo | null) => void;
  onUnreadChange: (count: number) => void;
}> = ({ onDutyAlert, onUpdateFound, onUnreadChange }) => {
  const { lang } = useI18n();
  const { user, staff } = useAuth();
  const { showToast } = useToast();
  const native = isNativeApp();

  useRealtimeAndOfflineSync();
  const { unreadCounts } = useTeamMessages({ notifyOnIncoming: true });
  useProducts();
  useSizes();
  const { data: settings } = useSettings();
  const { data: staffList = [] } = useStaffList();
  const dhakaClock = useDhakaClock();
  const isBelal = isBelalAccount(user, staff);

  useEffect(() => {
    onUnreadChange(unreadCounts.total || 0);
  }, [onUnreadChange, unreadCounts.total]);

  // Track active staff device in Realtime Presence (+ persistent DB heartbeat when migration 022 is applied)
  useEffect(() => {
    if (!user?.id) {
      stopStaffDeviceTracking();
      return;
    }
    startStaffDeviceTracking({
      userId: user.id,
      staffName: staff?.name || '',
    });
    return () => {
      stopStaffDeviceTracking();
    };
  }, [staff?.name, user?.id]);

  // Warm core tab modules during idle time so tab switches feel native-instant
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (win.requestIdleCallback) {
      const id = win.requestIdleCallback(() => preloadAllRouteModules(), { timeout: 2500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => preloadAllRouteModules(), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  // Global realtime listener so complaints & suggestions notify ONLY Belal immediately
  useEffect(() => {
    const uid = user?.id || '';
    if (!isBelal || !uid || !isSupabaseConfigured) return;
    let active = true;
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ch = supabase
      .channel(`app_feedback_belal_global_${uid}_${suffix}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'app_feedback' },
        (payload) => {
          if (!active) return;
          const row = payload.new as {
            id?: string;
            staff_id?: string;
            staff_name?: string;
            title?: string;
          };
          if (!row?.id || row.staff_id === uid) return;
          const sender = row.staff_name || 'Member';
          const title = row.title || '';
          showToast(
            lang === 'bn'
              ? `${sender} থেকে নতুন অভিযোগ/পরামর্শ: ${title}`
              : `New feedback from ${sender}: ${title}`,
            { variant: 'info', durationMs: 5000 },
          );
          void sendTeamMessageNotification(
            sender,
            title,
            lang === 'bn' ? 'নতুন অভিযোগ/পরামর্শ' : 'New App Feedback',
            `sheveils-fb-${row.id}`,
          );
        },
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(ch);
    };
  }, [isBelal, lang, showToast, user?.id]);

  const langRef = useRef(lang);
  langRef.current = lang;
  const lastUpdateCheckAtRef = useRef(0);

  useEffect(() => {
    if (!native) {
      onUpdateFound(null);
      return;
    }
    let mounted = true;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    let idleId: number | null = null;
    let updateTimer: number | null = null;

    const runUpdateCheck = () => {
      const now = Date.now();
      if (now - lastUpdateCheckAtRef.current < 60_000) return;
      lastUpdateCheckAtRef.current = now;
      checkForAppUpdateSmart(false).then((info) => {
        if (!mounted || !info) return;
        onUpdateFound(info.hasUpdate ? info : null);
        if (info.hasUpdate) {
          void sendAppUpdateSystemNotification(
            info.latestVersion,
            info.releaseNotes || '',
            langRef.current,
          );
        }
      });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runUpdateCheck();
      }
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runUpdateCheck, { timeout: 2200 });
    } else {
      updateTimer = window.setTimeout(runUpdateCheck, 1200);
    }
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (updateTimer !== null) window.clearTimeout(updateTimer);
    };
  }, [native, onUpdateFound]);

  useEffect(() => {
    const currentMember =
      staffList.find((m) => m.id === (user?.id || staff?.id)) || staff || null;
    if (!currentMember || !areDutyAlertsEnabled()) return;

    const sched = resolveStaffDutySchedule(currentMember, settings);
    if (!sched.enabled || sched.manualMode !== 'auto') return;

    const ev = evaluateDutyStatus(sched, dhakaClock);
    if (ev.isOnDuty && ev.reason === 'scheduled_active' && ev.activeSlot) {
      const slotKey = `${ev.activeSlot.startTime}-${ev.activeSlot.endTime}`;
      if (!hasDutyNotificationFired(currentMember.id, 'start', slotKey)) {
        markDutyNotificationFired(currentMember.id, 'start', slotKey);
        const windowStr = formatSlotWindow(ev.activeSlot, lang);
        const title =
          lang === 'bn'
            ? `${currentMember.name}, আপনার ডিউটি শুরু হয়েছে`
            : `${currentMember.name}, your shift has started`;
        const body =
          lang === 'bn' ? `শিফট সময়: ${windowStr}` : `Shift window: ${windowStr}`;
        onDutyAlert({ title, body, kind: 'start' });
        triggerHaptic('success');
        playDutyChime();
        showToast(title, { variant: 'success', durationMs: 5000 });
        void sendDutySystemNotification(title, body);
      }
    } else if (
      !ev.isOnDuty &&
      ev.nextSlot &&
      ev.minutesUntilStart !== null &&
      ev.minutesUntilStart > 0 &&
      ev.minutesUntilStart <= 5
    ) {
      const slotKey = `${ev.nextSlot.startTime}-${ev.nextSlot.endTime}`;
      if (!hasDutyNotificationFired(currentMember.id, 'upcoming', slotKey)) {
        markDutyNotificationFired(currentMember.id, 'upcoming', slotKey);
        const windowStr = formatSlotWindow(ev.nextSlot, lang);
        const title =
          lang === 'bn'
            ? `${ev.minutesUntilStart} মিনিট পর ডিউটি শুরু`
            : `Shift starts in ${ev.minutesUntilStart}m`;
        const body = `${currentMember.name} · ${windowStr}`;
        onDutyAlert({ title, body, kind: 'upcoming' });
        triggerHaptic('light');
        playDutyChime();
        showToast(`${title} (${windowStr})`, { variant: 'info', durationMs: 5000 });
        void sendDutySystemNotification(title, body);
      }
    }
  }, [dhakaClock, lang, onDutyAlert, settings, showToast, staff, staffList, user?.id]);

  useEffect(() => {
    const currentMember =
      staffList.find((m) => m.id === (user?.id || staff?.id)) || staff || null;
    if (!currentMember || !areDutyAlertsEnabled()) {
      clearScheduledShiftAlerts();
      return;
    }
    const sched = resolveStaffDutySchedule(currentMember, settings);
    syncScheduledShiftAlerts(currentMember.name, sched, lang);
    return () => {
      clearScheduledShiftAlerts();
    };
  }, [lang, settings, staff, staffList, user?.id]);

  return null;
};

const SyncStatusButton: React.FC<{ onOpenModal: () => void }> = ({ onOpenModal }) => {
  const { t } = useI18n();
  const sync = useSyncStore();
  const syncKind = getSyncStateKind(sync);

  const syncBadge = {
    synced: {
      cls: 'text-emerald-600 dark:text-emerald-400 border-emerald-500/25 bg-emerald-500/10',
      Icon: CloudCheck,
    },
    syncing: {
      cls: 'text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/12',
      Icon: CloudUpload,
    },
    offline: {
      cls: 'text-[var(--text-soft)] border-[var(--border-subtle)] bg-[var(--surface-2)]',
      Icon: CloudOff,
    },
    error: {
      cls: 'text-red-600 dark:text-red-400 border-red-500/30 bg-red-500/12',
      Icon: AlertTriangle,
    },
  }[syncKind];
  const SyncIcon = syncBadge.Icon;

  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('light');
        onOpenModal();
      }}
      title={t('sync_status_title')}
      aria-label={t('sync_status_title')}
      className={`w-9 h-9 rounded-xl border flex items-center justify-center relative cursor-pointer touch-manipulation select-none ${syncBadge.cls}`}
    >
      <SyncIcon className="w-[17px] h-[17px]" />
      {sync.pendingCount > 0 && (
        <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-600 text-white text-[9.5px] font-bold flex items-center justify-center tabular-nums shadow-sm">
          {sync.pendingCount}
        </span>
      )}
    </button>
  );
};

const OfflinePendingBanner: React.FC = () => {
  const { lang, t } = useI18n();
  const sync = useSyncStore();

  if (sync.online && sync.pendingCount === 0) return null;

  return (
    <div className="bg-amber-50 dark:bg-amber-950/90 border-b border-amber-200 dark:border-amber-800 px-3.5 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
      <span>
        {!sync.online
          ? lang === 'bn'
            ? 'অফলাইন মোড — অর্ডার ফোনে জমা হবে, নেট এলে সিঙ্ক হবে'
            : 'Offline — orders saved locally and will sync automatically'
          : lang === 'bn'
            ? `${sync.pendingCount}টি অর্ডার সিঙ্কের অপেক্ষায়`
            : `${sync.pendingCount} order(s) waiting to sync`}
      </span>
      {sync.online && sync.pendingCount > 0 && (
        <button
          type="button"
          onClick={() => {
            void triggerSyncNow();
          }}
          className="px-2.5 py-1 rounded-full bg-amber-600 text-white text-[11px] font-bold shrink-0 cursor-pointer touch-manipulation"
        >
          {t('retry')}
        </button>
      )}
    </div>
  );
};

export const Layout: React.FC = () => {
  const { lang, t } = useI18n();
  const { perms } = usePermissions();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const outlet = useOutlet();
  const native = isNativeApp();

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [updateBannerDismissedVersion, setUpdateBannerDismissedVersion] = useState<string>(() => {
    try {
      const raw = localStorage.getItem('sheveils_update_banner_dismissed_v2');
      if (raw) {
        const parsed = JSON.parse(raw) as { version?: string; at?: number };
        if (parsed.version && Date.now() - (Number(parsed.at) || 0) < 24 * 60 * 60 * 1000) {
          return parsed.version;
        }
      }
      return '';
    } catch {
      return '';
    }
  });
  const [bannerDownloading, setBannerDownloading] = useState(false);
  const [bannerProgress, setBannerProgress] = useState(0);
  const [dutyAlertBanner, setDutyAlertBanner] = useState<DutyAlertState | null>(null);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const nativeKbRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const { data: settings } = useSettings();
  const sync = useSyncStore();
  const updateReady = Boolean(availableUpdate);
  const updateBannerDismissed = Boolean(
    availableUpdate && updateBannerDismissedVersion === availableUpdate.latestVersion,
  );

  useEffect(() => {
    const unsub = subscribeNativeUpdateEvents((ev) => {
      if (ev.state === 'downloading') {
        setBannerDownloading(true);
        setBannerProgress(Math.max(0, Math.min(100, Number(ev.progress || 0))));
      } else if (ev.state === 'verifying') {
        setBannerDownloading(true);
        setBannerProgress(100);
      } else if (ev.state === 'installing' || ev.state === 'installed') {
        setBannerDownloading(false);
        setBannerProgress(100);
      } else if (ev.state === 'cancelled' || ev.state === 'error' || ev.state === 'signature_mismatch' || ev.state === 'permission_required') {
        setBannerDownloading(false);
        setBannerProgress(0);
      }
    });
    return unsub;
  }, []);

  const handleDismissUpdateBanner = () => {
    if (!availableUpdate) return;
    setUpdateBannerDismissedVersion(availableUpdate.latestVersion);
    try {
      localStorage.setItem(
        'sheveils_update_banner_dismissed_v2',
        JSON.stringify({ version: availableUpdate.latestVersion, at: Date.now() }),
      );
    } catch {
      // ignore
    }
  };

  const handleQuickBannerUpdate = async () => {
    if (!availableUpdate || bannerDownloading) return;
    triggerHaptic('medium');
    setBannerDownloading(true);
    setBannerProgress(5);
    try {
      const mode = await applyAppUpdate(availableUpdate);
      if (mode === 'native_cached') {
        setBannerDownloading(false);
        setBannerProgress(100);
        showToast(
          lang === 'bn'
            ? 'ইনস্টলার খোলা হচ্ছে — "Update" চাপুন'
            : 'Opening installer — tap Update',
          { variant: 'success' },
        );
      } else if (mode === 'native_bridge') {
        showToast(
          lang === 'bn'
            ? 'অ্যাপের ভেতরেই আপডেট ডাউনলোড হচ্ছে — কাজ চালিয়ে যেতে পারেন'
            : 'Downloading update inside app — keep working normally',
          { variant: 'info' },
        );
      } else if (mode === 'apk_download') {
        setBannerDownloading(false);
        showToast(
          lang === 'bn' ? 'APK ডাউনলোড শুরু হয়েছে' : 'APK download started',
          { variant: 'info' },
        );
      }
    } catch (err) {
      setBannerDownloading(false);
      showToast(
        (err as Error)?.message ||
          (lang === 'bn' ? 'আপডেট শুরু করা যায়নি' : 'Update failed to start'),
        { variant: 'error' },
      );
    }
  };

  const mainTabs = useMemo(
    () => [
      { to: '/', label: lang === 'bn' ? 'হোম' : 'Home', end: true },
      { to: '/orders', label: lang === 'bn' ? 'অর্ডার' : 'Orders' },
      { to: '/messages', label: lang === 'bn' ? 'মেসেজ' : 'Inbox' },
      { to: '/more', label: lang === 'bn' ? 'আরও' : 'More' },
    ],
    [lang],
  );

  const activeTabIndex = useMemo(
    () =>
      mainTabs.findIndex((item) =>
        item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
      ),
    [location.pathname, mainTabs],
  );

  // Reset stuck keyboard state on route change and guard against stale visualViewport state after login
  useEffect(() => {
    if (!isEditableElementFocused()) {
      nativeKbRef.current = false;
      setKeyboardOpen(false);
    }
  }, [location.pathname]);

  useEffect(() => {
    const updateKb = () => {
      if (!isEditableElementFocused()) {
        nativeKbRef.current = false;
        setKeyboardOpen(false);
        return;
      }
      const vv = window.visualViewport;
      const isCoarse =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches;
      const viewportShrunk =
        Boolean(vv) &&
        (native || isCoarse) &&
        (vv?.height ?? window.innerHeight) < window.innerHeight * 0.76;
      setKeyboardOpen(nativeKbRef.current || viewportShrunk);
    };

    const handleFocusOut = () => {
      window.setTimeout(() => {
        if (!isEditableElementFocused()) {
          nativeKbRef.current = false;
          setKeyboardOpen(false);
        }
      }, 60);
    };

    const unsubNative = subscribeNativeKeyboard(
      () => {
        nativeKbRef.current = true;
        updateKb();
      },
      () => {
        nativeKbRef.current = false;
        setKeyboardOpen(false);
      },
    );

    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateKb);
    document.addEventListener('focusin', updateKb);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      unsubNative();
      vv?.removeEventListener('resize', updateKb);
      document.removeEventListener('focusin', updateKb);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, [native]);

  const updateSummaryText = useMemo(() => {
    const raw = availableUpdate?.releaseNotes || '';
    const cleaned = raw
      .split('\n')
      .map((l) => l.replace(/^[-*•#\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' · ');
    return (
      cleaned ||
      (lang === 'bn'
        ? 'পারফরম্যান্স উন্নতি ও বাগ ফিক্স যুক্ত হয়েছে'
        : 'Performance improvements and bug fixes included')
    );
  }, [availableUpdate?.releaseNotes, lang]);

  return (
    <div className="min-h-full flex flex-col text-[var(--text)]">
      <LayoutWorkers
        onDutyAlert={setDutyAlertBanner}
        onUpdateFound={setAvailableUpdate}
        onUnreadChange={setUnreadMessagesCount}
      />

      {/* Clean Top Bar (Logo + Brand left, Sync right) */}
      <header
        className={`sticky top-0 z-30 glass-nav border-x-0 border-t-0 rounded-none px-3 sm:px-4 pb-1.5 flex items-center justify-between gap-2.5 ${
          native
            ? 'pt-[max(env(safe-area-inset-top),18px)]'
            : 'pt-[max(env(safe-area-inset-top),6px)]'
        }`}
      >
        <NavLink
          to="/"
          end
          onClick={() => triggerHaptic('light')}
          className="flex items-center min-w-0 cursor-pointer shrink-0 touch-manipulation select-none"
        >
          <img
            src="/assets/catalog/sheveils-logo-dark.png"
            alt={settings?.company?.name || 'SheVeils'}
            className="h-[34px] sm:h-[38px] w-auto object-contain select-none shrink-0 dark:hidden"
          />
          <img
            src="/assets/catalog/sheveils-logo-light.png"
            alt={settings?.company?.name || 'SheVeils'}
            className="h-[34px] sm:h-[38px] w-auto object-contain select-none shrink-0 hidden dark:block"
          />
        </NavLink>

        <div className="flex items-center gap-1.5 shrink-0">
          <SyncStatusButton onOpenModal={() => setSyncModalOpen(true)} />
        </div>
      </header>

      <OfflinePendingBanner />

      {/* Slim Non-Blocking Floating Update Strip */}
      {availableUpdate && !updateBannerDismissed && (
        <div
          role="status"
          className="fixed bottom-[calc(66px+env(safe-area-inset-bottom))] right-2.5 left-2.5 sm:left-auto sm:w-[340px] z-35 bg-[var(--surface)] border border-[var(--primary)]/35 rounded-xl shadow-[var(--glass-shadow)] px-2.5 py-2 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="w-6 h-6 rounded-lg bg-[#1877f2]/12 text-[#1877f2] flex items-center justify-center shrink-0">
              {bannerDownloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-[11.5px] font-extrabold text-[var(--text)] truncate">
                {lang === 'bn'
                  ? `আপডেট v${availableUpdate.latestVersion}`
                  : `Update v${availableUpdate.latestVersion}`}
              </div>
              <div className="text-[10px] text-[var(--text-soft)] truncate">
                {updateSummaryText}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={bannerDownloading}
              onClick={handleQuickBannerUpdate}
              className="h-7 px-2.5 rounded-lg bg-[#1877f2] hover:bg-[#0866ff] text-white text-[10.5px] font-bold inline-flex items-center cursor-pointer disabled:opacity-70 whitespace-nowrap"
            >
              {bannerDownloading
                ? `${bannerProgress}%`
                : lang === 'bn'
                  ? 'আপডেট'
                  : 'Update'}
            </button>
            <button
              type="button"
              onClick={handleDismissUpdateBanner}
              aria-label={t('close')}
              className="w-6 h-6 rounded-md hover:bg-[var(--surface-2)] text-[var(--text-soft)] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Duty Shift Start / Reminder Alert Banner */}
      {dutyAlertBanner && (
        <div
          role="status"
          className={`border-b px-3.5 py-2 text-xs flex items-center justify-between gap-2.5 ${
            dutyAlertBanner.kind === 'start'
              ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-900 dark:text-emerald-200'
              : 'bg-[var(--primary)]/10 border-[var(--primary)]/25 text-[var(--text)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 shrink-0 text-[var(--primary)]" />
            <div className="min-w-0">
              <div className="font-bold truncate">{dutyAlertBanner.title}</div>
              <div className="text-[11px] opacity-85 truncate tabular-nums">
                {dutyAlertBanner.body}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDutyAlertBanner(null)}
            aria-label={t('close')}
            className="w-7 h-7 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer touch-manipulation"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Canvas with Smart Horizontal Tab Swipe */}
      <main
        onTouchStart={(e) => {
          if (activeTabIndex < 0 || e.touches.length !== 1) {
            swipeStartRef.current = null;
            return;
          }
          const target = e.target as HTMLElement | null;
          if (target) {
            if (target.closest('[data-no-swipe="true"], input, textarea, select, [role="dialog"]')) {
              swipeStartRef.current = null;
              return;
            }
            let cur: HTMLElement | null = target;
            while (cur && cur !== e.currentTarget) {
              if (cur.scrollWidth > cur.clientWidth + 6) {
                const style = window.getComputedStyle(cur);
                if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
                  swipeStartRef.current = null;
                  return;
                }
              }
              cur = cur.parentElement;
            }
          }
          const touch = e.touches[0];
          swipeStartRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
        }}
        onTouchEnd={(e) => {
          const start = swipeStartRef.current;
          swipeStartRef.current = null;
          if (!start || activeTabIndex < 0 || e.changedTouches.length !== 1) return;
          const touch = e.changedTouches[0];
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          const dt = Date.now() - start.time;
          if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
          if (dt > 520 && Math.abs(dx) < 96) return;
          const nextIdx = dx < 0 ? activeTabIndex + 1 : activeTabIndex - 1;
          if (nextIdx >= 0 && nextIdx < mainTabs.length) {
            triggerHaptic('light');
            navigate(mainTabs[nextIdx].to);
          }
        }}
        className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 pt-2.5 pb-[calc(74px+env(safe-area-inset-bottom))] overflow-x-clip"
      >
        <div className="relative w-full">{outlet}</div>
      </main>

      {/* Meta Business Suite Style 5-Slot Bottom Navigation Bar */}
      {!keyboardOpen && (
        <nav
          aria-label="Primary Navigation"
          className="fixed bottom-0 left-0 right-0 z-40 bg-[var(--nav-glass)] border-t border-[var(--border)] shadow-[0_-2px_10px_rgba(0,0,0,0.04)] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="max-w-3xl mx-auto h-[58px] px-1 grid grid-cols-5 items-center">
            {/* Slot 1: Home (Circular Brand Avatar) */}
            <NavLink
              to="/"
              end
              onClick={() => {
                triggerHaptic('light');
                if (location.pathname === '/') {
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }
              }}
              className="h-full flex flex-col items-center justify-center gap-0.5 touch-manipulation select-none cursor-pointer"
            >
              {({ isActive }) => (
                <>
                  <Home
                    className={`w-[22px] h-[22px] ${
                      isActive ? 'text-[var(--primary)] stroke-[2.3]' : 'text-[var(--text-soft)]'
                    }`}
                  />
                  <span
                    className={`text-[11px] leading-none whitespace-nowrap ${
                      isActive
                        ? 'text-[var(--primary)] font-bold'
                        : 'text-[var(--text-soft)] font-medium'
                    }`}
                  >
                    {lang === 'bn' ? 'হোম' : 'Home'}
                  </span>
                </>
              )}
            </NavLink>

            {/* Slot 2: Orders (Meta Content stacked icon) */}
            <NavLink
              to="/orders"
              onClick={() => {
                triggerHaptic('light');
                if (location.pathname === '/orders') {
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }
              }}
              className="h-full flex flex-col items-center justify-center gap-0.5 touch-manipulation select-none cursor-pointer"
            >
              {({ isActive }) => (
                <>
                  <Layers
                    className={`w-[22px] h-[22px] ${
                      isActive ? 'text-[var(--primary)] stroke-[2.3]' : 'text-[var(--text-soft)] stroke-[1.9]'
                    }`}
                  />
                  <span
                    className={`text-[11px] leading-none whitespace-nowrap ${
                      isActive
                        ? 'text-[var(--primary)] font-bold'
                        : 'text-[var(--text-soft)] font-medium'
                    }`}
                  >
                    {lang === 'bn' ? 'অর্ডার' : 'Orders'}
                  </span>
                </>
              )}
            </NavLink>

            {/* Slot 3: Center Raised Rounded-Square Meta Blue "+" Button */}
            <div className="h-full flex items-center justify-center">
              <NavLink
                to={perms.create_orders ? '/new' : '/studio'}
                onClick={() => triggerHaptic('medium')}
                title={t('nav_new')}
                aria-label={t('nav_new')}
                className="touch-manipulation select-none cursor-pointer"
              >
                {({ isActive }) => (
                  <span
                    className={`w-[48px] h-[44px] -mt-3 rounded-[14px] bg-[#1877f2] hover:bg-[#0866ff] text-white flex items-center justify-center shadow-[0_4px_14px_rgba(24,119,242,0.36)] ${
                      isActive ? 'ring-3 ring-[#1877f2]/30' : ''
                    }`}
                  >
                    <Plus
                      className={`w-6 h-6 stroke-[2.5] transition-transform duration-150 ${
                        isActive ? 'rotate-45' : 'rotate-0'
                      }`}
                    />
                  </span>
                )}
              </NavLink>
            </div>

            {/* Slot 4: Inbox / Messages */}
            <NavLink
              to="/messages"
              onClick={() => {
                triggerHaptic('light');
                if (location.pathname === '/messages') {
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }
              }}
              className="h-full flex flex-col items-center justify-center gap-0.5 touch-manipulation select-none cursor-pointer"
            >
              {({ isActive }) => (
                <>
                  <span className="relative inline-flex">
                    <MessageCircle
                      className={`w-[22px] h-[22px] ${
                        isActive ? 'text-[var(--primary)] stroke-[2.3]' : 'text-[var(--text-soft)] stroke-[1.9]'
                      }`}
                    />
                    {unreadMessagesCount > 0 ? (
                      <span
                        aria-label={`${unreadMessagesCount} unread`}
                        className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#e41e3f] text-white text-[9.5px] font-bold flex items-center justify-center tabular-nums ring-2 ring-[var(--nav-glass)]"
                      >
                        {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                      </span>
                    ) : (
                      sync.pendingCount > 0 && (
                        <span
                          aria-hidden="true"
                          className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#e41e3f] ring-2 ring-[var(--nav-glass)]"
                        />
                      )
                    )}
                  </span>
                  <span
                    className={`text-[11px] leading-none whitespace-nowrap ${
                      isActive
                        ? 'text-[var(--primary)] font-bold'
                        : 'text-[var(--text-soft)] font-medium'
                    }`}
                  >
                    {lang === 'bn' ? 'মেসেজ' : 'Inbox'}
                  </span>
                </>
              )}
            </NavLink>

            {/* Slot 5: More (3-line Hamburger Menu) */}
            <NavLink
              to="/more"
              onClick={() => {
                triggerHaptic('light');
                if (location.pathname === '/more') {
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }
              }}
              className="h-full flex flex-col items-center justify-center gap-0.5 touch-manipulation select-none cursor-pointer"
            >
              {({ isActive }) => (
                <>
                  <span className="relative inline-flex">
                    <Menu
                      className={`w-[22px] h-[22px] ${
                        isActive ? 'text-[var(--primary)] stroke-[2.4]' : 'text-[var(--text-soft)] stroke-[2]'
                      }`}
                    />
                    {updateReady && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#e41e3f] ring-2 ring-[var(--nav-glass)]"
                      />
                    )}
                  </span>
                  <span
                    className={`text-[11px] leading-none whitespace-nowrap ${
                      isActive
                        ? 'text-[var(--primary)] font-bold'
                        : 'text-[var(--text-soft)] font-medium'
                    }`}
                  >
                    {lang === 'bn' ? 'আরও' : 'More'}
                  </span>
                </>
              )}
            </NavLink>
          </div>
        </nav>
      )}

      {syncModalOpen && (
        <SyncStatusModal
          open={syncModalOpen}
          onClose={() => setSyncModalOpen(false)}
          onSyncNow={() => {
            void triggerSyncNow();
          }}
        />
      )}

      <NotificationPermissionPrompt />
    </div>
  );
};
