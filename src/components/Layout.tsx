import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useOutlet } from 'react-router-dom';
import {
  Settings,
  CloudCheck,
  CloudOff,
  CloudUpload,
  AlertTriangle,
  Bell,
  Plus,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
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
import { triggerHaptic } from '@/lib/haptics';
import { checkForAppUpdateSmart } from '@/lib/appUpdater';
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
  sendDutySystemNotification,
  syncScheduledShiftAlerts,
} from '@/lib/dutyNotification';
import { SyncStatusModal } from './SyncStatusModal';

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
  onUpdateReady: (ready: boolean) => void;
}> = ({ onDutyAlert, onUpdateReady }) => {
  const { lang } = useI18n();
  const { user, staff } = useAuth();
  const { showToast } = useToast();
  const native = isNativeApp();

  useRealtimeAndOfflineSync();
  useProducts();
  useSizes();
  const { data: settings } = useSettings();
  const { data: staffList = [] } = useStaffList();
  const dhakaClock = useDhakaClock();

  useEffect(() => {
    let mounted = true;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    let idleId: number | null = null;
    let updateTimer: number | null = null;

    const runUpdateCheck = () => {
      checkForAppUpdateSmart(false).then((info) => {
        if (!mounted || !info) return;
        const ready = Boolean(info.hasUpdate && (!native || info.apkUrl));
        onUpdateReady(ready);
      });
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runUpdateCheck, { timeout: 2500 });
    } else {
      updateTimer = window.setTimeout(runUpdateCheck, 1500);
    }

    return () => {
      mounted = false;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (updateTimer !== null) window.clearTimeout(updateTimer);
    };
  }, [native, onUpdateReady]);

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
  const location = useLocation();
  const outlet = useOutlet();
  const native = isNativeApp();

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [dutyAlertBanner, setDutyAlertBanner] = useState<DutyAlertState | null>(null);
  const nativeKbRef = useRef(false);

  const mainTabs = useMemo(() => {
    const tabs: Array<{ to: string; label: string; end?: boolean }> = [
      { to: '/', label: t('nav_home'), end: true },
      { to: '/orders', label: t('nav_orders') },
    ];
    if (perms.view_analytics) {
      tabs.push({ to: '/analytics', label: t('nav_analytics') });
    }
    tabs.push({ to: '/messages', label: t('nav_messages') });
    return tabs;
  }, [perms.view_analytics, t]);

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

  return (
    <div className="min-h-full flex flex-col text-[var(--text)]">
      <LayoutWorkers onDutyAlert={setDutyAlertBanner} onUpdateReady={setUpdateReady} />

      {/* Clean Top Bar */}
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
          className="flex items-center gap-2 min-w-0 cursor-pointer shrink-0 touch-manipulation select-none"
        >
          <img
            src="/brand-logo.png"
            alt="SheVeils"
            className="w-7 h-7 rounded-xl object-cover bg-black border border-white/35 shadow-xs shrink-0"
          />
          <span className="text-[17px] font-extrabold tracking-tight whitespace-nowrap select-none">
            <span className="text-[var(--primary)]">She</span>Veils
          </span>
        </NavLink>

        <div className="flex items-center gap-1.5 shrink-0">
          <SyncStatusButton onOpenModal={() => setSyncModalOpen(true)} />

          <NavLink
            to="/settings"
            onClick={() => triggerHaptic('light')}
            title={
              updateReady
                ? lang === 'bn'
                  ? 'সেটিংস (নতুন আপডেট প্রস্তুত)'
                  : 'Settings (Update available)'
                : t('nav_settings')
            }
            aria-label={t('nav_settings')}
            className={({ isActive }) =>
              `w-9 h-9 rounded-xl flex items-center justify-center relative cursor-pointer shrink-0 touch-manipulation select-none ${
                isActive
                  ? 'bg-[var(--primary)] text-white shadow-sm'
                  : 'glass-sub text-[var(--text-soft)] hover:text-[var(--text)]'
              }`
            }
          >
            <Settings className="w-[17px] h-[17px]" />
            {updateReady && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900"
              />
            )}
          </NavLink>
        </div>
      </header>

      <OfflinePendingBanner />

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

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 pt-2.5 pb-[calc(82px+env(safe-area-inset-bottom))] overflow-x-clip">
        <div className="relative w-full">{outlet}</div>
      </main>

      {/* Instant Text-Only Floating Navigation (AI Studio Switcher Style) */}
      {!keyboardOpen && (
        <div
          style={{ bottom: 'calc(12px + env(safe-area-inset-bottom))' }}
          className="fixed left-3 right-3 max-w-xl mx-auto z-40 flex items-center gap-2"
        >
          <nav
            aria-label="Primary Navigation"
            className="relative flex-1 rounded-full glass-nav p-1 grid items-center"
            style={{ gridTemplateColumns: `repeat(${mainTabs.length}, minmax(0, 1fr))` }}
          >
            <span
              aria-hidden="true"
              className={`nav-pill-slider absolute top-1 bottom-1 left-1 rounded-full bg-[var(--surface-pill)] border border-[var(--primary)]/20 pointer-events-none ${
                activeTabIndex >= 0 ? 'opacity-100' : 'opacity-0'
              }`}
              style={{
                width: `calc((100% - 8px) / ${mainTabs.length})`,
                transform: `translate3d(${Math.max(0, activeTabIndex) * 100}%, 0, 0)`,
              }}
            />

            {mainTabs.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => {
                  triggerHaptic('light');
                  if (location.pathname === item.to) {
                    window.scrollTo({ top: 0, behavior: 'auto' });
                  }
                }}
                className={({ isActive }) =>
                  `relative z-10 h-9 px-1.5 rounded-full flex items-center justify-center text-[12px] sm:text-[13px] tracking-tight whitespace-nowrap truncate touch-manipulation select-none cursor-pointer ${
                    isActive
                      ? 'text-[var(--primary)] font-extrabold'
                      : 'text-[var(--text-soft)] hover:text-[var(--text)] font-bold'
                  }`
                }
              >
                <span className="truncate">{item.label}</span>
              </NavLink>
            ))}
          </nav>

          {perms.create_orders && (
            <NavLink
              to="/new"
              onClick={() => triggerHaptic('light')}
              title={t('nav_new')}
              aria-label={t('nav_new')}
              className={({ isActive }) =>
                `w-11 h-11 rounded-full bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white flex items-center justify-center shrink-0 shadow-md touch-manipulation select-none cursor-pointer ${
                  isActive ? 'ring-3 ring-[var(--primary)]/35' : ''
                }`
              }
            >
              {({ isActive }) => (
                <Plus
                  className={`w-6 h-6 stroke-[2.5] transition-transform duration-150 ${
                    isActive ? 'rotate-45' : 'rotate-0'
                  }`}
                />
              )}
            </NavLink>
          )}
        </div>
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
    </div>
  );
};
