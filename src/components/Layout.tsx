import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Outlet, NavLink } from 'react-router-dom';
import {
  Home,
  ShoppingBag,
  BarChart3,
  MessageSquare,
  Settings,
  RefreshCw,
  CloudCheck,
  CloudOff,
  CloudUpload,
  AlertTriangle,
  Plus,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import {
  getSyncStateKind,
  useProducts,
  useRealtimeAndOfflineSync,
  useSettings,
  useSizes,
  useStaffList,
  useSyncStore,
} from '@/hooks/useAppData';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { isNativeApp, subscribeNativeKeyboard } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import {
  evaluateDutyStatus,
  resolveStaffDutySchedule,
  useDhakaClock,
} from '@/lib/duty';
import { checkForAppUpdateSmart } from '@/lib/appUpdater';

const SyncStatusModal = lazy(() =>
  import('./SyncStatusModal').then((m) => ({ default: m.SyncStatusModal })),
);
const DutyStatusModal = lazy(() =>
  import('./DutyStatusModal').then((m) => ({ default: m.DutyStatusModal })),
);

function isTextInputElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type?.toLowerCase() || 'text';
    return !['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'range', 'color'].includes(
      type,
    );
  }
  return false;
}

export const Layout: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const sync = useSyncStore();
  const { syncNow } = useRealtimeAndOfflineSync();
  // Warm up core catalog & staff caches globally in 0ms
  useProducts();
  useSizes();
  const { data: settings } = useSettings();
  const { data: staffList = [] } = useStaffList();
  const { user, staff } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [dutyModalOpen, setDutyModalOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const clock = useDhakaClock();

  const currentMember =
    staffList.find((m) => m.id === (user?.id || staff?.id)) || staff || null;
  const ownDuty = evaluateDutyStatus(
    resolveStaffDutySchedule(currentMember, settings),
    clock,
  );

  const blurTimerRef = useRef<number | null>(null);
  const nativeKbRef = useRef(false);
  const focusKbRef = useRef(false);
  const native = isNativeApp();

  useEffect(() => {
    const updateKb = () => {
      const vv = window.visualViewport;
      const isCoarse =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches;
      const viewportShrunk =
        Boolean(vv) &&
        (native || isCoarse) &&
        (vv?.height ?? window.innerHeight) < window.innerHeight * 0.78;
      setKeyboardOpen(nativeKbRef.current || focusKbRef.current || viewportShrunk);
    };

    const unsubNative = subscribeNativeKeyboard(
      () => {
        nativeKbRef.current = true;
        updateKb();
      },
      () => {
        nativeKbRef.current = false;
        focusKbRef.current = isTextInputElement(document.activeElement);
        updateKb();
      },
    );

    const onFocusIn = (e: FocusEvent) => {
      if (isTextInputElement(e.target)) {
        if (blurTimerRef.current) {
          window.clearTimeout(blurTimerRef.current);
          blurTimerRef.current = null;
        }
        focusKbRef.current = true;
        updateKb();
      }
    };

    const onFocusOut = () => {
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = window.setTimeout(() => {
        focusKbRef.current = isTextInputElement(document.activeElement);
        updateKb();
      }, 120);
    };

    const vv = window.visualViewport;
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    vv?.addEventListener('resize', updateKb);

    return () => {
      unsubNative();
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      vv?.removeEventListener('resize', updateKb);
    };
  }, [native]);

  useEffect(() => {
    let mounted = true;
    checkForAppUpdateSmart(false).then((info) => {
      if (!mounted || !info) return;
      const ready = Boolean(info.hasUpdate && (!native || info.apkUrl));
      setUpdateReady(ready);
    });
    return () => {
      mounted = false;
    };
  }, [native]);

  const syncKind = getSyncStateKind(sync);
  const syncBadge = {
    synced: {
      cls: 'text-emerald-600 dark:text-emerald-400 border-emerald-500/25 bg-emerald-500/10',
      Icon: CloudCheck,
    },
    syncing: {
      cls: 'text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/12 animate-sync-pulse',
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

  const handleRefresh = async () => {
    triggerHaptic('light');
    await syncNow();
    await qc.invalidateQueries();
    showToast(lang === 'bn' ? 'রিফ্রেশ হয়েছে' : 'Refreshed');
  };

  return (
    <div className="min-h-full flex flex-col text-[var(--text)]">
      {/* Liquid Glass Top Header with Settings Gear Button & Native Safe-Area Top Padding */}
      <header
        className={`sticky top-0 z-30 glass-panel border-x-0 border-t-0 rounded-none px-3.5 pb-2 flex items-center justify-between gap-2 ${
          native
            ? 'pt-[max(env(safe-area-inset-top),28px)]'
            : 'pt-[max(env(safe-area-inset-top),8px)]'
        }`}
      >
        <NavLink
          to="/"
          end
          onClick={() => triggerHaptic('light')}
          className="flex items-center gap-2 min-w-0 cursor-pointer"
        >
          <img
            src="/brand-logo.png"
            alt="SheVeils"
            className="w-8 h-8 rounded-xl object-cover bg-black border border-white/20 shadow-xs shrink-0"
          />
          <span className="text-[20px] font-extrabold tracking-tight whitespace-nowrap select-none">
            <span className="text-[var(--primary)]">She</span>Veils
          </span>
        </NavLink>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Live Duty Green Indicator Button (সবুজ বাতি) */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setDutyModalOpen(true);
            }}
            title={
              ownDuty.isOnDuty
                ? lang === 'bn'
                  ? 'অন ডিউটি (সবুজ বাতি চালু)'
                  : 'On Duty (Live)'
                : lang === 'bn'
                  ? 'ডিউটি টাইম সেট করুন'
                  : 'Set Duty Time'
            }
            aria-label={lang === 'bn' ? 'ডিউটি স্ট্যাটাস' : 'Duty Status'}
            className={`h-9 px-2.5 rounded-2xl border flex items-center gap-1.5 cursor-pointer tactile shrink-0 transition-colors ${
              ownDuty.isOnDuty
                ? 'border-emerald-500/40 bg-emerald-500/14 text-emerald-700 dark:text-emerald-300'
                : 'glass-sub border-[var(--border-subtle)] text-[var(--text-soft)]'
            }`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 transition-all ${
                ownDuty.isOnDuty
                  ? 'bg-emerald-500 shadow-[0_0_8px_2px_rgba(16,185,129,0.65)] animate-pulse'
                  : 'bg-slate-400 dark:bg-slate-500'
              }`}
            />
            <span className="hidden sm:inline text-[11px] font-extrabold whitespace-nowrap">
              {ownDuty.isOnDuty
                ? lang === 'bn'
                  ? 'অন ডিউটি'
                  : 'On Duty'
                : lang === 'bn'
                  ? 'ডিউটি'
                  : 'Duty'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setSyncModalOpen(true);
            }}
            title={t('sync_status_title')}
            aria-label={t('sync_status_title')}
            className={`w-9 h-9 rounded-2xl border flex items-center justify-center relative cursor-pointer tactile ${syncBadge.cls}`}
          >
            <SyncIcon className="w-4 h-4" />
            {sync.pendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                {sync.pendingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            title="Refresh"
            aria-label="Refresh"
            className="w-9 h-9 rounded-2xl glass-sub text-[var(--text-soft)] flex items-center justify-center cursor-pointer tactile"
          >
            <RefreshCw className={`w-4 h-4 ${sync.syncing ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setLang(lang === 'en' ? 'bn' : 'en');
            }}
            title={lang === 'en' ? 'বাংলায় পরিবর্তন করুন' : 'Switch to English'}
            aria-label={lang === 'en' ? 'Switch language to Bangla' : 'Switch language to English'}
            className="h-9 min-w-[42px] px-2.5 rounded-2xl glass-sub text-xs font-extrabold text-[var(--primary)] flex items-center justify-center cursor-pointer tactile shrink-0 tracking-wide"
          >
            {lang === 'en' ? 'BN' : 'EN'}
          </button>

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
              `w-9 h-9 rounded-2xl flex items-center justify-center relative cursor-pointer tactile shrink-0 ${
                isActive
                  ? 'bg-[var(--primary)] text-white shadow-sm'
                  : 'glass-sub text-[var(--text-soft)] hover:text-[var(--text)]'
              }`
            }
          >
            <Settings className="w-4 h-4" />
            {updateReady && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900 animate-pulse"
              />
            )}
          </NavLink>
        </div>
      </header>

      {/* Offline / Pending Banner */}
      {(!sync.online || sync.pendingCount > 0) && (
        <div className="bg-amber-500/15 backdrop-blur-md border-b border-amber-500/30 px-3.5 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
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
              onClick={syncNow}
              className="px-2.5 py-1 rounded-full bg-amber-600 text-white text-[11px] font-bold shrink-0 cursor-pointer tactile"
            >
              {t('retry')}
            </button>
          )}
        </div>
      )}

      {/* Main Responsive Content Canvas */}
      <main
        className={`flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 pt-3 ${
          keyboardOpen ? 'pb-6' : 'pb-[calc(112px+env(safe-area-inset-bottom))]'
        }`}
      >
        <Outlet />
      </main>

      {/* Dual-Part Floating Navigation (Left 4-Tab Pill + Right Floating Circular '+' Button) */}
      {!keyboardOpen && (
        <div
          style={{ bottom: 'calc(12px + env(safe-area-inset-bottom))' }}
          className="fixed left-3 right-3 max-w-xl mx-auto z-40 flex items-center gap-2.5"
        >
          <nav
            aria-label="Primary Navigation"
            className="flex-1 rounded-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/90 dark:border-slate-700/85 shadow-[0_8px_28px_-6px_rgba(15,23,42,0.14)] px-1.5 py-1.5 grid grid-cols-4 gap-0.5"
          >
            {[
              { to: '/', label: t('nav_home'), icon: Home, end: true },
              { to: '/orders', label: t('nav_orders'), icon: ShoppingBag },
              { to: '/analytics', label: t('nav_analytics'), icon: BarChart3 },
              { to: '/messages', label: t('nav_messages'), icon: MessageSquare },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => triggerHaptic('light')}
                  className={({ isActive }) =>
                    `flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-full text-[10px] font-bold tactile ${
                      isActive
                        ? 'bg-[var(--primary)]/16 text-[var(--primary)] ring-1 ring-[var(--primary)]/25'
                        : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={`w-[19px] h-[19px] ${
                          isActive ? 'stroke-[2.4]' : 'stroke-[1.9]'
                        }`}
                      />
                      <span className="truncate max-w-full px-0.5">{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>

          {/* Standalone Floating Circular '+' New Order Button */}
          <NavLink
            to="/new"
            onClick={() => triggerHaptic('light')}
            title={t('nav_new')}
            aria-label={t('nav_new')}
            style={{
              background: 'linear-gradient(135deg, var(--primary), var(--accent-indigo))',
            }}
            className={({ isActive }) =>
              `w-14 h-14 rounded-full text-white flex items-center justify-center shrink-0 shadow-lg border border-white/30 tactile ${
                isActive ? 'ring-3 ring-[var(--primary)]/45 scale-105' : ''
              }`
            }
          >
            <Plus className="w-7 h-7 stroke-[2.5]" />
          </NavLink>
        </div>
      )}

      {syncModalOpen && (
        <Suspense fallback={null}>
          <SyncStatusModal
            open={syncModalOpen}
            onClose={() => setSyncModalOpen(false)}
            onSyncNow={syncNow}
          />
        </Suspense>
      )}

      {dutyModalOpen && (
        <Suspense fallback={null}>
          <DutyStatusModal
            open={dutyModalOpen}
            onClose={() => setDutyModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};
