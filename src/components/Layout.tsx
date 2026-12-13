import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { animate, motion, useMotionValue } from 'motion/react';
import {
  Home,
  ShoppingBag,
  BarChart3,
  MessageSquare,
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
import { useToast } from '@/hooks/useToast';
import {
  getSyncStateKind,
  useProducts,
  useRealtimeAndOfflineSync,
  useSettings,
  useSizes,
  useStaffList,
  useSyncStore,
} from '@/hooks/useAppData';
import { useSwipeNavContext, SwipeNavProvider } from '@/hooks/useSwipeNav';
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
  hasDutyNotificationFired,
  markDutyNotificationFired,
  playDutyChime,
  sendDutySystemNotification,
} from '@/lib/dutyNotification';
import { preloadAllRouteModules, preloadRouteModule } from '@/App';

const SyncStatusModal = lazy(() =>
  import('./SyncStatusModal').then((m) => ({ default: m.SyncStatusModal })),
);

const MAIN_TAB_ROUTES = ['/', '/orders', '/analytics', '/messages'] as const;

function getRouteRank(pathname: string): number {
  const idx = MAIN_TAB_ROUTES.indexOf(pathname as (typeof MAIN_TAB_ROUTES)[number]);
  if (idx >= 0) return idx;
  if (pathname === '/new') return 4;
  if (pathname === '/settings') return 5;
  return 0;
}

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

function shouldIgnoreHorizontalSwipe(target: EventTarget | null): boolean {
  if (typeof document !== 'undefined') {
    if (document.querySelector('[role="dialog"], [aria-modal="true"]')) {
      return true;
    }
  }
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('input, textarea, select, [contenteditable="true"], [data-no-swipe]')) {
    return true;
  }

  let el: HTMLElement | null = target;
  while (el && el.tagName !== 'MAIN' && el !== document.body) {
    const style = window.getComputedStyle(el);
    const ox = style.overflowX;
    if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 6) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

const LayoutShell: React.FC = () => {
  const { lang, t } = useI18n();
  const { user, staff } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const outlet = useOutlet();
  const swipeNav = useSwipeNavContext();

  const sync = useSyncStore();
  const { syncNow } = useRealtimeAndOfflineSync();
  useProducts();
  useSizes();
  const { data: settings } = useSettings();
  const { data: staffList = [] } = useStaffList();
  const dhakaClock = useDhakaClock();

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [dutyAlertBanner, setDutyAlertBanner] = useState<{
    title: string;
    body: string;
    kind: 'upcoming' | 'start';
  } | null>(null);

  const blurTimerRef = useRef<number | null>(null);
  const nativeKbRef = useRef(false);
  const focusKbRef = useRef(false);
  const native = isNativeApp();

  const lastMainTabRef = useRef<string>('/');
  useEffect(() => {
    if (MAIN_TAB_ROUTES.includes(location.pathname as (typeof MAIN_TAB_ROUTES)[number])) {
      lastMainTabRef.current = location.pathname;
    }
  }, [location.pathname]);

  const explicitDirRef = useRef<{ path: string; dir: 1 | -1 } | null>(null);
  const routeStateRef = useRef<{ path: string; rank: number; dir: 1 | -1 }>({
    path: location.pathname,
    rank: getRouteRank(location.pathname),
    dir: 1,
  });

  if (routeStateRef.current.path !== location.pathname) {
    const nextRank = getRouteRank(location.pathname);
    const forced =
      explicitDirRef.current && explicitDirRef.current.path === location.pathname
        ? explicitDirRef.current.dir
        : null;
    const computedDir: 1 | -1 =
      forced ?? (nextRank >= routeStateRef.current.rank ? 1 : -1);
    routeStateRef.current = {
      path: location.pathname,
      rank: nextRank,
      dir: computedDir,
    };
    explicitDirRef.current = null;
  }

  const routeDir = routeStateRef.current.dir;
  const dragX = useMotionValue(0);

  // Reset dragX immediately on every route switch so transitions stay crisp and clean
  useEffect(() => {
    dragX.set(0);
  }, [dragX, location.pathname]);

  const swipeRef = useRef({
    active: false,
    locked: 'none' as 'none' | 'horizontal' | 'vertical',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velX: 0,
  });

  const getRouteTargetForSwipe = useCallback(
    (dx: number): { targetPath: string; dir: 1 | -1 } | null => {
      const tabIdx = MAIN_TAB_ROUTES.indexOf(
        location.pathname as (typeof MAIN_TAB_ROUTES)[number],
      );

      if (tabIdx >= 0) {
        if (dx < 0 && tabIdx < MAIN_TAB_ROUTES.length - 1) {
          return { targetPath: MAIN_TAB_ROUTES[tabIdx + 1], dir: 1 };
        }
        if (dx > 0 && tabIdx > 0) {
          return { targetPath: MAIN_TAB_ROUTES[tabIdx - 1], dir: -1 };
        }
        return null;
      }

      if ((location.pathname === '/new' || location.pathname === '/settings') && dx > 0) {
        return { targetPath: '__BACK__', dir: -1 };
      }
      return null;
    },
    [location.pathname],
  );

  const canSwipeCurrentScreen =
    !syncModalOpen &&
    (MAIN_TAB_ROUTES.includes(location.pathname as (typeof MAIN_TAB_ROUTES)[number]) ||
      location.pathname === '/new' ||
      location.pathname === '/settings');

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (!canSwipeCurrentScreen || e.touches.length !== 1) return;
    if (shouldIgnoreHorizontalSwipe(e.target)) return;
    const touch = e.touches[0];
    swipeRef.current = {
      active: true,
      locked: 'none',
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastTime: performance.now(),
      velX: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const st = swipeRef.current;
    if (!st.active || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const dx = touch.clientX - st.startX;
    const dy = touch.clientY - st.startY;
    const now = performance.now();
    const dt = Math.max(8, now - st.lastTime);
    const instantVel = (touch.clientX - st.lastX) / dt;
    st.velX = st.velX * 0.4 + instantVel * 0.6;
    st.lastX = touch.clientX;
    st.lastTime = now;

    if (st.locked === 'none') {
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      if (absDy > 10 && absDy >= absDx * 1.08) {
        st.locked = 'vertical';
        return;
      }
      if (absDx > 16 && absDx > absDy * 1.3) {
        st.locked = 'horizontal';
      } else {
        return;
      }
    }

    if (st.locked !== 'horizontal') return;

    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    const handlesFilterSwipe = Boolean(swipeNav?.handlerRef.current?.canHandle(dir));
    const routeTarget = handlesFilterSwipe ? null : getRouteTargetForSwipe(dx);

    if (!handlesFilterSwipe && !routeTarget) {
      dragX.set(Math.max(-34, Math.min(34, dx * 0.16)));
      return;
    }

    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const maxPull = Math.min(180, Math.round(vw * 0.44));
    dragX.set(Math.max(-maxPull, Math.min(maxPull, dx * 0.72)));
  };

  const navSwipeRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });

  const handleDirectNavTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (!canSwipeCurrentScreen || e.touches.length !== 1) return;
    const touch = e.touches[0];
    navSwipeRef.current = {
      active: true,
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastY: touch.clientY,
    };
  };

  const handleDirectNavTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!navSwipeRef.current.active || e.touches.length !== 1) return;
    navSwipeRef.current.lastX = e.touches[0].clientX;
    navSwipeRef.current.lastY = e.touches[0].clientY;
  };

  const handleDirectNavTouchEnd = () => {
    const st = navSwipeRef.current;
    if (!st.active) return;
    st.active = false;
    const dx = st.lastX - st.startX;
    const dy = st.lastY - st.startY;
    if (Math.abs(dx) < 34 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
    const target = getRouteTargetForSwipe(dx);
    if (!target) return;
    triggerHaptic('light');
    if (target.targetPath === '__BACK__') {
      const fallback = lastMainTabRef.current || '/';
      explicitDirRef.current = { path: fallback, dir: -1 };
      if (window.history.length > 1) navigate(-1);
      else navigate(fallback);
    } else {
      explicitDirRef.current = { path: target.targetPath, dir: target.dir };
      navigate(target.targetPath);
    }
  };

  const handleTouchEnd = () => {
    const st = swipeRef.current;
    if (!st.active) return;
    st.active = false;
    if (st.locked !== 'horizontal') return;

    const dx = st.lastX - st.startX;
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    const handlesFilterSwipe = Boolean(swipeNav?.handlerRef.current?.canHandle(dir));
    const routeTarget = handlesFilterSwipe ? null : getRouteTargetForSwipe(dx);
    const hasAction = handlesFilterSwipe || Boolean(routeTarget);

    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const distThreshold = Math.min(vw * 0.18, 76);
    const committed =
      hasAction &&
      (Math.abs(dx) >= distThreshold ||
        (Math.abs(st.velX) >= 0.34 && Math.abs(dx) > 30 && Math.sign(st.velX) === Math.sign(dx)));

    if (committed) {
      triggerHaptic('light');
      dragX.set(0);
      if (handlesFilterSwipe) {
        swipeNav?.handlerRef.current?.onCommit(dir);
      } else if (routeTarget) {
        if (routeTarget.targetPath === '__BACK__') {
          const fallback = lastMainTabRef.current || '/';
          explicitDirRef.current = { path: fallback, dir: -1 };
          if (window.history.length > 1) navigate(-1);
          else navigate(fallback);
        } else {
          explicitDirRef.current = { path: routeTarget.targetPath, dir: routeTarget.dir };
          navigate(routeTarget.targetPath);
        }
      }
    } else {
      animate(dragX, 0, { duration: 0.15, ease: [0.22, 1, 0.36, 1] });
    }
  };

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
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const preloadTimer = window.setTimeout(() => {
      preloadAllRouteModules();
    }, 280);

    let idleId: number | null = null;
    let updateTimer: number | null = null;

    const runUpdateCheck = () => {
      checkForAppUpdateSmart(false).then((info) => {
        if (!mounted || !info) return;
        const ready = Boolean(info.hasUpdate && (!native || info.apkUrl));
        setUpdateReady(ready);
      });
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runUpdateCheck, { timeout: 2000 });
    } else {
      updateTimer = window.setTimeout(runUpdateCheck, 1200);
    }

    return () => {
      mounted = false;
      window.clearTimeout(preloadTimer);
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (updateTimer !== null) window.clearTimeout(updateTimer);
    };
  }, [native]);

  // Duty shift start & upcoming shift reminder notifier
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
        setDutyAlertBanner({ title, body, kind: 'start' });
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
        setDutyAlertBanner({ title, body, kind: 'upcoming' });
        triggerHaptic('light');
        playDutyChime();
        showToast(`${title} (${windowStr})`, { variant: 'info', durationMs: 5000 });
        void sendDutySystemNotification(title, body);
      }
    }
  }, [dhakaClock, lang, settings, showToast, staff, staffList, user?.id]);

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

  return (
    <div className="min-h-full flex flex-col text-[var(--text)]">
      {/* Sleek Translucent Top Header — Swipeable for instant 1-gesture main tab switch */}
      <header
        onTouchStart={handleDirectNavTouchStart}
        onTouchMove={handleDirectNavTouchMove}
        onTouchEnd={handleDirectNavTouchEnd}
        className={`sticky top-0 z-30 glass-nav border-x-0 border-t-0 rounded-none px-4 pb-2 flex items-center justify-between gap-3 ${
          native
            ? 'pt-[max(env(safe-area-inset-top),28px)]'
            : 'pt-[max(env(safe-area-inset-top),8px)]'
        }`}
      >
        <NavLink
          to="/"
          end
          onClick={() => triggerHaptic('light')}
          className="flex items-center gap-2.5 min-w-0 cursor-pointer shrink-0"
        >
          <img
            src="/brand-logo.png"
            alt="SheVeils"
            className="w-8 h-8 rounded-xl object-cover bg-black border border-white/30 shadow-xs shrink-0"
          />
          <span className="text-[19px] font-extrabold tracking-tight whitespace-nowrap select-none">
            <span className="text-[var(--primary)]">She</span>Veils
          </span>
        </NavLink>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setSyncModalOpen(true);
            }}
            title={t('sync_status_title')}
            aria-label={t('sync_status_title')}
            className={`w-10 h-10 rounded-2xl border flex items-center justify-center relative cursor-pointer tactile ${syncBadge.cls}`}
          >
            <SyncIcon className="w-[18px] h-[18px]" />
            {sync.pendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                {sync.pendingCount}
              </span>
            )}
          </button>

          <NavLink
            to="/settings"
            onPointerEnter={() => preloadRouteModule('/settings')}
            onTouchStart={() => preloadRouteModule('/settings')}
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
              `w-10 h-10 rounded-2xl flex items-center justify-center relative cursor-pointer tactile shrink-0 ${
                isActive
                  ? 'bg-[var(--primary)] text-white shadow-sm'
                  : 'glass-sub text-[var(--text-soft)] hover:text-[var(--text)]'
              }`
            }
          >
            <Settings className="w-[18px] h-[18px]" />
            {updateReady && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900"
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
            className="w-7 h-7 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Canvas with Coordinated Filter-Tab + Nav Swipe */}
      <main
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className={`flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 pt-3 overflow-x-hidden ${
          keyboardOpen ? 'pb-6' : 'pb-[calc(112px+env(safe-area-inset-bottom))]'
        }`}
      >
        <motion.div style={{ x: dragX }} className="w-full will-change-transform">
          <motion.div
            key={location.pathname}
            initial={{ x: routeDir * 44, opacity: 0.94 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            className="w-full"
          >
            <Suspense
              fallback={
                <div className="space-y-3 py-2">
                  <div className="h-24 rounded-3xl glass-card animate-pulse" />
                  <div className="h-44 rounded-3xl glass-card animate-pulse" />
                </div>
              }
            >
              {outlet}
            </Suspense>
          </motion.div>
        </motion.div>
      </main>

      {/* Dual-Part Crystal Liquid Glass Floating Navigation */}
      {!keyboardOpen && (
        <div
          style={{ bottom: 'calc(12px + env(safe-area-inset-bottom))' }}
          className="fixed left-3 right-3 max-w-xl mx-auto z-40 flex items-center gap-2.5"
        >
          <nav
            aria-label="Primary Navigation"
            onTouchStart={handleDirectNavTouchStart}
            onTouchMove={handleDirectNavTouchMove}
            onTouchEnd={handleDirectNavTouchEnd}
            className="flex-1 rounded-full glass-nav px-1.5 py-1.5 grid grid-cols-4 gap-0.5"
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
                  onPointerEnter={() => preloadRouteModule(item.to)}
                  onTouchStart={() => preloadRouteModule(item.to)}
                  onClick={() => {
                    triggerHaptic('light');
                    if (location.pathname === item.to) {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                  className={({ isActive }) =>
                    `flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-full text-[10px] font-bold transition-colors duration-150 tactile ${
                      isActive
                        ? 'bg-[var(--primary)]/14 text-[var(--primary)] ring-1 ring-[var(--primary)]/20'
                        : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={`w-[19px] h-[19px] transition-transform duration-150 ease-out ${
                          isActive ? 'stroke-[2.4] scale-110 -translate-y-[1px]' : 'stroke-[1.9] scale-100'
                        }`}
                      />
                      <span className="truncate max-w-full px-0.5">{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>

          {/* Clean Google Material Floating '+' New Order Button */}
          <NavLink
            to="/new"
            onPointerEnter={() => preloadRouteModule('/new')}
            onTouchStart={() => preloadRouteModule('/new')}
            onClick={() => triggerHaptic('light')}
            title={t('nav_new')}
            aria-label={t('nav_new')}
            className={({ isActive }) =>
              `w-14 h-14 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(26,115,232,0.34)] transition-transform duration-150 tactile ${
                isActive ? 'ring-3 ring-[var(--primary)]/35 scale-105' : ''
              }`
            }
          >
            {({ isActive }) => (
              <Plus
                className={`w-7 h-7 stroke-[2.5] transition-transform duration-150 ease-out ${
                  isActive ? 'rotate-45' : 'rotate-0'
                }`}
              />
            )}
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
    </div>
  );
};

export const Layout: React.FC = () => (
  <SwipeNavProvider>
    <LayoutShell />
  </SwipeNavProvider>
);
