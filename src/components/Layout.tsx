import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { motion, useMotionValue, useTransform } from 'motion/react';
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
import { usePermissions } from '@/hooks/usePermissions';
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
import {
  SwipeNavProvider,
  SwipePreviewContext,
  useSwipeNavContext,
} from '@/hooks/useSwipeNav';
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
import { renderMainTabScreen } from '@/components/MainTabViews';

const SyncStatusModal = lazy(() =>
  import('./SyncStatusModal').then((m) => ({ default: m.SyncStatusModal })),
);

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
  const { perms } = usePermissions();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const outlet = useOutlet();
  const swipeNav = useSwipeNavContext();

  const mainTabs = useMemo(() => {
    const tabs: Array<{ to: string; label: string; icon: typeof Home; end?: boolean }> = [
      { to: '/', label: t('nav_home'), icon: Home, end: true },
      { to: '/orders', label: t('nav_orders'), icon: ShoppingBag },
    ];
    if (perms.view_analytics) {
      tabs.push({ to: '/analytics', label: t('nav_analytics'), icon: BarChart3 });
    }
    tabs.push({ to: '/messages', label: t('nav_messages'), icon: MessageSquare });
    return tabs;
  }, [perms.view_analytics, t]);

  const mainTabRoutes = useMemo(() => mainTabs.map((item) => item.to), [mainTabs]);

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
  const [isRouteSwiping, setIsRouteSwiping] = useState(false);
  const [dutyAlertBanner, setDutyAlertBanner] = useState<{
    title: string;
    body: string;
    kind: 'upcoming' | 'start';
  } | null>(null);

  const nativeKbRef = useRef(false);
  const native = isNativeApp();

  const lastMainTabRef = useRef<string>('/');
  useEffect(() => {
    if (mainTabRoutes.includes(location.pathname)) {
      lastMainTabRef.current = location.pathname;
    }
  }, [location.pathname, mainTabRoutes]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragX = useMotionValue(0);
  const navDragOffset = useMotionValue(0);
  const commitInFlightRef = useRef(false);
  const [peekRoute, setPeekRoute] = useState<{
    targetPath: string;
    resolvedPath: string;
    side: 1 | -1;
    stageWidth: number;
  } | null>(null);

  const peekRouteX = useTransform(dragX, (v) =>
    peekRoute ? v + peekRoute.side * peekRoute.stageWidth : 10000,
  );
  const activeMainTabIdx = mainTabRoutes.indexOf(location.pathname);
  const pillLeftPercent = useTransform(
    navDragOffset,
    (offset) => `${(Math.max(0, activeMainTabIdx) + offset) * 100}%`,
  );

  // Synchronously clear drag & peek state before browser paint on route switch — zero transform layer at rest
  useLayoutEffect(() => {
    dragX.set(0);
    navDragOffset.set(0);
    setPeekRoute(null);
    setIsRouteSwiping(false);
    commitInFlightRef.current = false;
  }, [dragX, location.pathname, navDragOffset]);

  const swipeRef = useRef({
    active: false,
    locked: 'none' as 'none' | 'horizontal' | 'vertical',
    activeOwner: 'none' as 'none' | 'inner' | 'route' | 'edge',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velX: 0,
  });

  const getRouteTargetForSwipe = useCallback(
    (dx: number): { targetPath: string; dir: 1 | -1 } | null => {
      const tabIdx = mainTabRoutes.indexOf(location.pathname);

      if (tabIdx >= 0) {
        if (dx < 0 && tabIdx < mainTabRoutes.length - 1) {
          return { targetPath: mainTabRoutes[tabIdx + 1], dir: 1 };
        }
        if (dx > 0 && tabIdx > 0) {
          return { targetPath: mainTabRoutes[tabIdx - 1], dir: -1 };
        }
        return null;
      }

      if ((location.pathname === '/new' || location.pathname === '/settings') && dx > 0) {
        return { targetPath: '__BACK__', dir: -1 };
      }
      return null;
    },
    [location.pathname, mainTabRoutes],
  );

  const canSwipeCurrentScreen =
    !syncModalOpen &&
    (mainTabRoutes.includes(location.pathname) ||
      location.pathname === '/new' ||
      location.pathname === '/settings');

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (!canSwipeCurrentScreen || commitInFlightRef.current || e.touches.length !== 1) return;
    if (shouldIgnoreHorizontalSwipe(e.target)) return;
    const touch = e.touches[0];
    swipeRef.current = {
      active: true,
      locked: 'none',
      activeOwner: 'none',
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastTime: performance.now(),
      velX: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const st = swipeRef.current;
    if (!st.active || commitInFlightRef.current || e.touches.length !== 1) return;
    if (document.querySelector('[role="dialog"], [aria-modal="true"]')) {
      st.active = false;
      dragX.set(0);
      navDragOffset.set(0);
      setPeekRoute(null);
      return;
    }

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
      if (absDx > 14 && absDx > absDy * 1.25) {
        st.locked = 'horizontal';
      } else {
        return;
      }
    }

    if (st.locked !== 'horizontal') return;

    const stageWidth =
      stageRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 390);
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    const innerHandler = swipeNav?.handlerRef.current;
    const handlesFilterSwipe = Boolean(innerHandler?.canHandle(dir));

    if (handlesFilterSwipe) {
      if (st.activeOwner === 'route' || st.activeOwner === 'edge') {
        dragX.set(0);
        navDragOffset.set(0);
        setPeekRoute(null);
      }
      st.activeOwner = 'inner';
      if (innerHandler?.onDragMove) {
        innerHandler.onDragMove(dx, stageWidth);
      } else {
        dragX.set(Math.max(-160, Math.min(160, dx * 0.65)));
      }
      return;
    }

    if (st.activeOwner === 'inner') {
      innerHandler?.onDragMove?.(0, stageWidth);
    }

    const routeTarget = getRouteTargetForSwipe(dx);
    if (!routeTarget) {
      st.activeOwner = 'edge';
      setIsRouteSwiping(true);
      setPeekRoute(null);
      navDragOffset.set(0);
      dragX.set(Math.max(-28, Math.min(28, dx * 0.16)));
      return;
    }

    st.activeOwner = 'route';
    setIsRouteSwiping(true);
    const clampedDx = Math.max(-stageWidth, Math.min(stageWidth, dx));
    dragX.set(clampedDx);
    if (routeTarget.targetPath !== '__BACK__') {
      navDragOffset.set(-clampedDx / Math.max(1, stageWidth));
    } else {
      navDragOffset.set(0);
    }

    const resolvedPath =
      routeTarget.targetPath === '__BACK__'
        ? lastMainTabRef.current || '/'
        : routeTarget.targetPath;

    setPeekRoute((prev) =>
      prev &&
      prev.targetPath === routeTarget.targetPath &&
      prev.resolvedPath === resolvedPath &&
      prev.side === routeTarget.dir &&
      prev.stageWidth === stageWidth
        ? prev
        : {
            targetPath: routeTarget.targetPath,
            resolvedPath,
            side: routeTarget.dir,
            stageWidth,
          },
    );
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
      if (window.history.length > 1) navigate(-1);
      else navigate(fallback);
    } else {
      navigate(target.targetPath);
    }
  };

  const handleTouchEnd = async () => {
    const st = swipeRef.current;
    if (!st.active) return;
    st.active = false;
    if (st.locked !== 'horizontal') {
      setIsRouteSwiping(false);
      return;
    }

    const dx = st.lastX - st.startX;
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    const stageWidth =
      stageRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 390);
    const distThreshold = Math.min(stageWidth * 0.2, 82);
    const flickVelocity =
      Math.abs(st.velX) >= 0.32 && Math.abs(dx) > 28 && Math.sign(st.velX) === Math.sign(dx);
    const innerHandler = swipeNav?.handlerRef.current;

    if (st.activeOwner === 'inner' && innerHandler?.canHandle(dir)) {
      const committed = Math.abs(dx) >= distThreshold || flickVelocity;
      if (committed) triggerHaptic('light');
      if (innerHandler.onDragEnd) {
        commitInFlightRef.current = true;
        try {
          await innerHandler.onDragEnd(committed, dir, stageWidth);
        } finally {
          commitInFlightRef.current = false;
          setIsRouteSwiping(false);
        }
      } else if (committed) {
        dragX.set(0);
        setIsRouteSwiping(false);
        innerHandler.onCommit(dir);
      } else {
        dragX.set(0);
        setIsRouteSwiping(false);
      }
      return;
    }

    if (st.activeOwner === 'route') {
      const routeTarget = getRouteTargetForSwipe(dx);
      const committed = Boolean(routeTarget) && (Math.abs(dx) >= distThreshold || flickVelocity);
      dragX.set(0);
      navDragOffset.set(0);
      setPeekRoute(null);
      setIsRouteSwiping(false);
      if (committed && routeTarget) {
        triggerHaptic('light');
        if (routeTarget.targetPath === '__BACK__') {
          const fallback = lastMainTabRef.current || '/';
          if (window.history.length > 1) navigate(-1);
          else navigate(fallback);
        } else {
          navigate(routeTarget.targetPath);
        }
      }
      return;
    }

    navDragOffset.set(0);
    setPeekRoute(null);
    dragX.set(0);
    setIsRouteSwiping(false);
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
        (vv?.height ?? window.innerHeight) < window.innerHeight * 0.76;
      setKeyboardOpen(nativeKbRef.current || viewportShrunk);
    };

    const unsubNative = subscribeNativeKeyboard(
      () => {
        nativeKbRef.current = true;
        updateKb();
      },
      () => {
        nativeKbRef.current = false;
        updateKb();
      },
    );

    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateKb);

    return () => {
      unsubNative();
      vv?.removeEventListener('resize', updateKb);
    };
  }, [native]);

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

  // Schedule upcoming Android AlarmManager & PWA background duty shift alerts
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
    <div className="min-h-full flex flex-col text-[var(--text)]">
      {/* Compact Sleek Crystal Glass Top Header — Swipeable for instant 1-gesture main tab switch */}
      <header
        onTouchStart={handleDirectNavTouchStart}
        onTouchMove={handleDirectNavTouchMove}
        onTouchEnd={handleDirectNavTouchEnd}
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
          className="flex items-center gap-2 min-w-0 cursor-pointer shrink-0"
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
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setSyncModalOpen(true);
            }}
            title={t('sync_status_title')}
            aria-label={t('sync_status_title')}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center relative cursor-pointer tactile ${syncBadge.cls}`}
          >
            <SyncIcon className="w-[17px] h-[17px]" />
            {sync.pendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-600 text-white text-[9.5px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                {sync.pendingCount}
              </span>
            )}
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
              `w-9 h-9 rounded-xl flex items-center justify-center relative cursor-pointer tactile shrink-0 ${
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

      {/* Main Content Canvas with 0ms Route Switch & Telegram-Style Edge-Peek Swipe */}
      <main
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 pt-2.5 pb-[calc(96px+env(safe-area-inset-bottom))] overflow-x-clip"
      >
        <div ref={stageRef} className="relative w-full">
          <motion.div
            style={isRouteSwiping ? { x: dragX } : undefined}
            className={`w-full ${isRouteSwiping ? 'will-change-transform' : ''}`}
          >
            {outlet}
          </motion.div>

          {peekRoute && (
            <motion.div
              style={{ x: peekRouteX }}
              aria-hidden="true"
              className={`absolute inset-x-0 top-0 z-10 pointer-events-none select-none bg-[var(--bg-color)] min-h-[65vh] ${
                peekRoute.side === 1
                  ? 'shadow-[-14px_0_28px_-14px_rgba(0,0,0,0.22)]'
                  : 'shadow-[14px_0_28px_-14px_rgba(0,0,0,0.22)]'
              }`}
            >
              <SwipePreviewContext.Provider value={true}>
                {renderMainTabScreen(peekRoute.resolvedPath)}
              </SwipePreviewContext.Provider>
            </motion.div>
          )}
        </div>
      </main>

      {/* Dual-Part Crystal Liquid Glass Floating Navigation */}
      <div
        style={{ bottom: 'calc(12px + env(safe-area-inset-bottom))' }}
        className={`fixed left-3 right-3 max-w-xl mx-auto z-40 flex items-center gap-2.5 ${
          keyboardOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <nav
          aria-label="Primary Navigation"
          onTouchStart={handleDirectNavTouchStart}
          onTouchMove={handleDirectNavTouchMove}
          onTouchEnd={handleDirectNavTouchEnd}
          className={`relative flex-1 rounded-full glass-nav p-1.5 grid ${
            mainTabs.length === 3 ? 'grid-cols-3' : 'grid-cols-4'
          }`}
        >
          {activeMainTabIdx >= 0 && (
            <div className="absolute inset-1.5 pointer-events-none">
              <motion.div
                style={{ x: pillLeftPercent }}
                className={`h-full rounded-full bg-[var(--primary)]/14 ring-1 ring-[var(--primary)]/20 ${
                  mainTabs.length === 3 ? 'w-1/3' : 'w-1/4'
                }`}
              />
            </div>
          )}

          {mainTabs.map((item) => {
            const Icon = item.icon;
            const isPeeked = Boolean(peekRoute && peekRoute.resolvedPath === item.to);
            return (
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
                  `relative z-10 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-full text-[10px] font-bold tactile ${
                    isActive || isPeeked
                      ? 'text-[var(--primary)]'
                      : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`w-[19px] h-[19px] ${
                        isActive || isPeeked
                          ? 'stroke-[2.4]'
                          : 'stroke-[1.9]'
                      }`}
                    />
                    <span className="truncate max-w-full px-0.5">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Crystal Floating '+' New Order Button */}
        {perms.create_orders && (
          <NavLink
            to="/new"
            onClick={() => triggerHaptic('light')}
            title={t('nav_new')}
            aria-label={t('nav_new')}
            className={({ isActive }) =>
              `w-14 h-14 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white flex items-center justify-center shrink-0 shadow-[0_4px_14px_rgba(15,98,254,0.34)] tactile ${
                isActive ? 'ring-3 ring-[var(--primary)]/35' : ''
              }`
            }
          >
            {({ isActive }) => (
              <Plus
                className={`w-7 h-7 stroke-[2.5] ${
                  isActive ? 'rotate-45' : 'rotate-0'
                }`}
              />
            )}
          </NavLink>
        )}
      </div>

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
