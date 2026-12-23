import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Calculator,
  Calendar,
  ChevronRight,
  Clock,
  Copy,
  FileSpreadsheet,
  ImagePlus,
  ListOrdered,
  NotebookPen,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TableProperties,
  Tag,
  TrendingUp,
  User,
  Wallet,
  Wand2,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import {
  filterOrdersLocally,
  getDhakaTodayRange,
  useAllCachedOrders,
  useOrdersInfinite,
  usePendingQueueOrders,
  useSalesSummary,
  useSettings,
  useStaffList,
} from '@/hooks/useAppData';
import {
  getOrderStatusLabel,
  getOrderStatusMeta,
  isExcludedFromRevenueStatus,
  normalizeOrderStatus,
} from '@/lib/orderStatus';
import {
  fmtBDT,
  formatCardItemSummary,
  formatDateShort,
  formatTimeShort,
  getPaymentBreakdown,
} from '@/lib/format';
import {
  evaluateDutyStatus,
  formatDurationShort,
  formatSlotWindow,
  resolveStaffDutySchedule,
  sortTeamEvaluationsSmart,
  useDhakaClock,
} from '@/lib/duty';
import { exportOrdersCSV } from '@/lib/exportData';
import { copyTextNativeOrWeb, isNativeApp } from '@/lib/native';
import { getMediaUrl } from '@/lib/supabase';
import {
  buildOrdersPrintHtml,
  hasNativePrintBridge,
  printOrdersTable,
  shareOrdersPrintSheetNative,
} from '@/lib/printOrders';
import { triggerHaptic } from '@/lib/haptics';
import { SourceIcon } from '@/components/SourceBadge';
import type { Order } from '@/types';

import { OrderDetailModal } from '@/components/OrderDetailModal';
import { QuotationModal } from '@/components/QuotationModal';
import NativePrintPreviewModal from '@/components/NativePrintPreviewModal';
import { DutyStatusModal } from '@/components/DutyStatusModal';
import { setStudioLaunchPayload } from '@/lib/studioBridge';
import { isMirrorReadyForLocalAnalytics } from '@/lib/offlineOrdersStore';

const DEFAULT_COMPANY = {
  name: 'SheVeils',
  address: 'Dhaka, Bangladesh',
  phone: '+8801329205695',
  logo_path: '',
};

export const HomePage: React.FC = () => {
  const { user, staff, isOwner } = useAuth();
  const {
    perms,
    canViewAllOrders,
    positionLabelBn,
    positionLabelEn,
    badgeClass: ownBadgeClass,
  } = usePermissions();
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const { data: settings } = useSettings();
  const company = settings?.company || DEFAULT_COMPANY;

  const { data } = useOrdersInfinite({
    search: '',
    dateFilter: 'all',
    statusFilter: 'all',
    sourceFilter: 'all',
  });
  const { queueOrders } = usePendingQueueOrders();
  const allCachedOrders = useAllCachedOrders();

  const clock = useDhakaClock();
  const dhakaDateKey = useMemo(
    () => getDhakaTodayRange().dateKey,
    [clock.dayOfWeek, clock.hour, clock.minute],
  );

  // Matches prefetched Dhaka-day summary key for instant 0ms hit and midnight rollover
  const todayRange = useMemo(() => getDhakaTodayRange(), [dhakaDateKey]);

  const { data: todaySales } = useSalesSummary(todayRange.startIso, todayRange.endIso);
  const { data: staffList = [] } = useStaffList();

  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [nativePrintHtml, setNativePrintHtml] = useState<string | null>(null);
  const [dutyModalOpen, setDutyModalOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);

  const staffNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of staffList) {
      if (s.id && s.name) m.set(s.id, s.name);
    }
    if (staff?.id && staff?.name) m.set(staff.id, staff.name);
    return m;
  }, [staff?.id, staff?.name, staffList]);

  const teamDutyRows = useMemo(() => {
    const list = staffList.length > 0 ? staffList : staff ? [staff] : [];
    const evals = list.map((member) => {
      const sched = resolveStaffDutySchedule(member, settings);
      const ev = evaluateDutyStatus(sched, clock);
      return { member, sched, ev };
    });
    return sortTeamEvaluationsSmart(evals, settings, isOwner);
  }, [clock, isOwner, settings, staff, staffList]);

  const activeDutyCount = teamDutyRows.filter((x) => x.ev.isOnDuty).length;
  const ownDutyRow = teamDutyRows.find((x) => x.member.id === (user?.id || staff?.id)) || null;

  const allOrders = useMemo(() => {
    const userId = user?.id || '';
    if (queueOrders.length === 0 && allCachedOrders.length > 0) {
      return canViewAllOrders
        ? allCachedOrders
        : allCachedOrders.filter((o) => !o.deleted_at && o.created_by === userId);
    }

    const byId = new Map<string, Order>();
    const clientToId = new Map<string, string>();

    const addOrder = (o: Order) => {
      if (!o?.id || o.deleted_at) return;
      if (o.client_id) {
        const existingId = clientToId.get(o.client_id);
        if (existingId && existingId !== o.id) {
          if (existingId.startsWith('local-') && !o.id.startsWith('local-')) {
            byId.delete(existingId);
            clientToId.set(o.client_id, o.id);
            byId.set(o.id, o);
          } else if (!existingId.startsWith('local-') && o.id.startsWith('local-')) {
            return;
          }
        } else {
          clientToId.set(o.client_id, o.id);
        }
      }
      byId.set(o.id, o);
    };

    for (const o of allCachedOrders) addOrder(o);
    for (const o of (data?.pages || []).flatMap((p) => p.items)) addOrder(o);
    for (const o of queueOrders) addOrder(o);

    return filterOrdersLocally(
      Array.from(byId.values()),
      {
        search: '',
        dateFilter: 'all',
        statusFilter: 'all',
        sourceFilter: 'all',
      },
      { userId, isOwner: canViewAllOrders },
    ).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }, [allCachedOrders, canViewAllOrders, data, queueOrders, user?.id]);

  const activeDetailOrder = useMemo(() => {
    if (!detailOrder) return null;
    return allOrders.find((o) => o.id === detailOrder.id) || detailOrder;
  }, [allOrders, detailOrder]);

  // Compute 0ms local stats across all orders (excluding cancelled/returned from active revenue & due)
  const mirrorFull = isMirrorReadyForLocalAnalytics(user?.id, canViewAllOrders);

  const stats = useMemo(() => {
    let todayCountLocal = 0;
    let todaySalesLocal = 0;
    let todayCancelledCountLocal = 0;
    let todayCancelledAmountLocal = 0;
    let todayReturnedCountLocal = 0;
    let todayReturnedAmountLocal = 0;
    let pendingLocal = 0;
    let totalDueLocal = 0;

    for (const o of allOrders) {
      if (o.deleted_at) continue;
      const st = normalizeOrderStatus(o.status);
      const createdMs = new Date(o.created_at).getTime();
      const isToday =
        !Number.isNaN(createdMs) &&
        createdMs >= todayRange.startMs &&
        createdMs <= todayRange.endMs;

      if (st === 'order_placed') pendingLocal += 1;

      if (isExcludedFromRevenueStatus(st)) {
        if (isToday) {
          if (st === 'order_cancelled') {
            todayCancelledCountLocal += 1;
            todayCancelledAmountLocal += Number(o.total) || 0;
          } else if (st === 'order_returned') {
            todayReturnedCountLocal += 1;
            todayReturnedAmountLocal += Number(o.total) || 0;
          }
        }
      } else {
        totalDueLocal += getPaymentBreakdown(o).dueAmount;
        if (isToday) {
          todayCountLocal += 1;
          todaySalesLocal += Number(o.total) || 0;
        }
      }
    }

    const useLocalExact =
      mirrorFull ||
      queueOrders.length > 0 ||
      !navigator.onLine ||
      !todaySales ||
      (allOrders.length > 0 && allOrders.length < 30);

    return {
      todayOrders: useLocalExact ? todayCountLocal : (todaySales?.totals.total_orders ?? 0),
      pendingOrders: pendingLocal,
      todaySalesAmount: useLocalExact ? todaySalesLocal : (todaySales?.totals.revenue ?? 0),
      totalDueAmount: totalDueLocal,
      todayCancelledCount: useLocalExact
        ? todayCancelledCountLocal
        : (todaySales?.totals.cancelled_orders ?? 0),
      todayCancelledAmount: useLocalExact
        ? todayCancelledAmountLocal
        : (todaySales?.totals.cancelled_amount ?? 0),
      todayReturnedCount: useLocalExact
        ? todayReturnedCountLocal
        : (todaySales?.totals.returned_orders ?? 0),
      todayReturnedAmount: useLocalExact
        ? todayReturnedAmountLocal
        : (todaySales?.totals.returned_amount ?? 0),
    };
  }, [allOrders, mirrorFull, queueOrders.length, todayRange.endMs, todayRange.startMs, todaySales]);

  const recentOrders = useMemo(() => {
    return allOrders.slice(0, 4);
  }, [allOrders]);

  const todayOrdersForActions = useMemo(() => {
    const todays = allOrders.filter((o) => {
      const ms = new Date(o.created_at).getTime();
      return !Number.isNaN(ms) && ms >= todayRange.startMs && ms <= todayRange.endMs;
    });
    return todays.length > 0 ? todays : allOrders.slice(0, 30);
  }, [allOrders, todayRange.endMs, todayRange.startMs]);

  const handleQuickPrint = () => {
    triggerHaptic('light');
    if (todayOrdersForActions.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    const label = allOrders.some((o) => new Date(o.created_at).getTime() >= todayRange.startMs)
      ? t('today')
      : t('all_orders');

    if (isNativeApp() && !hasNativePrintBridge()) {
      setNativePrintHtml(
        buildOrdersPrintHtml({
          orders: todayOrdersForActions,
          company,
          dateFilterLabel: label,
          lang,
          maskPhone: !perms.view_customer_phone,
        }),
      );
      return;
    }

    printOrdersTable({
      orders: todayOrdersForActions,
      company,
      dateFilterLabel: label,
      lang,
      maskPhone: !perms.view_customer_phone,
    });
  };

  const handleQuickExport = async () => {
    triggerHaptic('light');
    if (todayOrdersForActions.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await exportOrdersCSV(
        todayOrdersForActions,
        `sheveils_orders_${stamp}.csv`,
        !perms.view_customer_phone,
      );
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? lang === 'bn'
            ? `${todayOrdersForActions.length}টি অর্ডার Excel ফাইল শেয়ার/সেভের জন্য প্রস্তুত`
            : `Prepared ${todayOrdersForActions.length} order(s) for Excel export`
          : lang === 'bn'
            ? `${todayOrdersForActions.length}টি অর্ডার Excel ফাইল ডাউনলোড হয়েছে`
            : `Exported ${todayOrdersForActions.length} order(s) to Excel CSV`,
      );
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    }
  };

  const handleCopyPhone = async (order: Order, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!order.phone) return;
    const ok = await copyTextNativeOrWeb(order.phone);
    if (ok) {
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? `${order.phone} নম্বর কপি হয়েছে`
          : `Copied ${order.phone}`,
      );
    }
  };

  const firstName = (staff?.name || 'Team').split(' ')[0];

  return (
    <div className="space-y-3 pb-4">
      {/* Meta Business Suite Welcome Header */}
      <section className="glass-panel rounded-2xl px-3.5 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {getMediaUrl(company.logo_path) ? (
            <div className="w-10 h-10 rounded-full bg-[#144530] border border-[#144530] shrink-0 flex items-center justify-center p-1 overflow-hidden">
              <img
                src={getMediaUrl(company.logo_path) || '/assets/catalog/sheveils-logo-light.png'}
                alt={company.name || 'SheVeils'}
                onError={(e) => {
                  const img = e.currentTarget as HTMLImageElement;
                  if (!img.src.endsWith('/assets/catalog/sheveils-logo-light.png')) {
                    img.src = '/assets/catalog/sheveils-logo-light.png';
                  }
                }}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-full bg-[var(--surface-2)] border border-[var(--border)] shrink-0 flex items-center justify-center p-1 overflow-hidden">
              <img
                src="/assets/catalog/sheveils-logo-dark.png"
                alt={company.name || 'SheVeils'}
                className="w-full h-full object-contain dark:hidden"
              />
              <img
                src="/assets/catalog/sheveils-logo-light.png"
                alt={company.name || 'SheVeils'}
                className="w-full h-full object-contain hidden dark:block"
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] sm:text-base font-extrabold text-[var(--text)] tracking-tight truncate">
              {lang === 'bn' ? `স্বাগতম, ${firstName}` : `Welcome, ${firstName}`}
            </h1>
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-soft)] truncate mt-0.5">
              <span className="inline-flex items-center gap-1 text-[var(--primary)] font-semibold">
                <Calendar className="w-3 h-3" />
                <span>{formatDateShort(new Date().toISOString(), lang)}</span>
              </span>
              {isOwner && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[var(--text-soft)]">
                    {lang === 'bn' ? positionLabelBn : positionLabelEn}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {ownDutyRow && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setDutyModalOpen(true);
            }}
            className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
              ownDutyRow.ev.isOnDuty
                ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'glass-sub border-[var(--border-subtle)] text-[var(--text-soft)]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                ownDutyRow.ev.isOnDuty
                  ? 'bg-emerald-500'
                  : 'bg-slate-400 dark:bg-slate-500'
              }`}
            />
            <span>
              {ownDutyRow.ev.isOnDuty
                ? lang === 'bn'
                  ? 'অন ডিউটি'
                  : 'On Duty'
                : lang === 'bn'
                  ? 'অফ ডিউটি'
                  : 'Off Duty'}
            </span>
          </button>
        )}
      </section>

      {/* Compact Single-Line Live Team Duty Strip */}
      {teamDutyRows.length > 0 && (
        <section className="glass-panel rounded-2xl px-3 py-2 flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setDutyModalOpen(true);
            }}
            className="flex items-center gap-1.5 shrink-0 cursor-pointer tactile"
            title={lang === 'bn' ? 'টিম ডিউটি দেখুন ও সেট করুন' : 'View & set team duty'}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                activeDutyCount > 0
                  ? 'bg-emerald-500 shadow-[0_0_6px_1.5px_rgba(16,185,129,0.55)]'
                  : 'bg-slate-400 dark:bg-slate-500'
              }`}
            />
            <span className="text-[11px] font-extrabold text-[var(--text)] whitespace-nowrap tabular-nums">
              {activeDutyCount}/{teamDutyRows.length}
            </span>
          </button>

          <div
            data-no-swipe="true"
            className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0"
          >
            {teamDutyRows.map(({ member, ev }) => {
              const isSelf = member.id === (user?.id || staff?.id);
              const shortName = (member.name || 'Member').split(' ')[0];
              const leftLabel =
                ev.isOnDuty && ev.remainingMinutes !== null
                  ? formatDurationShort(ev.remainingMinutes, lang)
                  : null;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setDutyModalOpen(true);
                  }}
                  title={
                    ev.activeSlot
                      ? `${member.name} · ${formatSlotWindow(ev.activeSlot, lang)}`
                      : member.name
                  }
                  className={`h-7 px-2.5 rounded-full border text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer tactile whitespace-nowrap ${
                    ev.isOnDuty
                      ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
                      : 'glass-sub border-[var(--border-subtle)] text-[var(--text-soft)]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      ev.isOnDuty ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500'
                    }`}
                  />
                  <span>
                    {shortName}
                    {isSelf ? (lang === 'bn' ? '*' : '*') : ''}
                  </span>
                  {leftLabel && (
                    <span className="text-[9.5px] font-semibold opacity-75 tabular-nums">
                      {leftLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setDutyModalOpen(true);
            }}
            className="text-[11px] font-bold text-[var(--primary)] inline-flex items-center gap-0.5 shrink-0 cursor-pointer tactile pl-1"
          >
            <span className="hidden sm:inline">{lang === 'bn' ? 'শিফট' : 'Shift'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* Meta Business Suite Insights Overview Card (Clean 2x2 Hairline Grid) */}
      <section className="glass-card rounded-2xl overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BarChart3 className="w-4 h-4 text-[var(--primary)] shrink-0" />
            <h2 className="text-xs font-extrabold text-[var(--text)] truncate">
              {lang === 'bn' ? 'আজকের ইনসাইটস ও সারসংক্ষেপ' : "Today's Insights"}
            </h2>
          </div>
          {perms.view_analytics && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                navigate('/analytics');
              }}
              className="text-[11px] font-bold text-[var(--primary)] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
            >
              <span>{lang === 'bn' ? 'ব্যবসার পূর্ণ চিত্র' : 'Full Analytics'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 divide-x divide-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              navigate('/orders');
            }}
            className="p-3.5 text-left cursor-pointer border-b border-[var(--border-subtle)] hover:bg-[var(--surface-2)]/40"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-[var(--text-soft)]">
                {lang === 'bn' ? 'আজকের অর্ডার' : "Today's Orders"}
              </span>
              <ShoppingBag className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
            </div>
            <div className="text-2xl font-extrabold text-[var(--text)] tabular-nums mt-1">
              {stats.todayOrders}
            </div>
            {stats.todayCancelledCount > 0 && (
              <div className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5 truncate">
                {lang === 'bn'
                  ? `ক্যানসেল: ${stats.todayCancelledCount}টি (${fmtBDT(stats.todayCancelledAmount)})`
                  : `Cancel: ${stats.todayCancelledCount} (${fmtBDT(stats.todayCancelledAmount)})`}
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              navigate('/orders');
            }}
            className="p-3.5 text-left cursor-pointer border-b border-[var(--border-subtle)] hover:bg-[var(--surface-2)]/40"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-[var(--text-soft)]">
                {lang === 'bn' ? 'পেন্ডিং অর্ডার' : 'Pending Orders'}
              </span>
              <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            </div>
            <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-1">
              {stats.pendingOrders}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              navigate(perms.view_analytics ? '/analytics' : '/orders');
            }}
            className="p-3.5 text-left cursor-pointer hover:bg-[var(--surface-2)]/40"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-[var(--text-soft)]">
                {lang === 'bn' ? 'আজকের বিক্রি' : "Today's Sales"}
              </span>
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
              {fmtBDT(stats.todaySalesAmount)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              navigate('/orders');
            }}
            className="p-3.5 text-left cursor-pointer hover:bg-[var(--surface-2)]/40"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-[var(--text-soft)]">
                {lang === 'bn' ? 'মোট বকেয়া' : 'Total Due'}
              </span>
              <Wallet className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[var(--text)] tabular-nums mt-1">
              {fmtBDT(stats.totalDueAmount)}
            </div>
          </button>
        </div>
      </section>

      {/* Meta Business Suite Quick Tools Strip */}
      <section className="glass-panel rounded-2xl p-2.5">
        <div
          data-no-swipe="true"
          className="flex items-stretch gap-2 overflow-x-auto no-scrollbar"
        >
          {perms.create_orders && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                navigate('/new');
              }}
              className="min-w-[74px] flex-1 rounded-xl py-2 px-1.5 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
            >
              <span className="w-9 h-9 rounded-full bg-[#1877f2] text-white flex items-center justify-center shadow-xs">
                <Plus className="w-4 h-4 stroke-[2.5]" />
              </span>
              <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
                {lang === 'bn' ? 'নতুন অর্ডার' : 'New Order'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              setQuoteOpen(true);
            }}
            className="min-w-[76px] flex-1 rounded-xl py-2 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
          >
            <span className="w-9 h-9 rounded-full bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center">
              <Calculator className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
              {t('quick_quote')}
            </span>
          </button>

          {perms.view_analytics && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                navigate('/analytics');
              }}
              className="min-w-[76px] flex-1 rounded-xl py-2 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
            >
              <span className="w-9 h-9 rounded-full bg-[#1877f2]/12 text-[#1877f2] flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
                {lang === 'bn' ? 'অ্যানালিটিক্স' : 'Analytics'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setStudioLaunchPayload({ startBlank: true, openProducts: true, returnTo: '/' });
              navigate('/studio');
            }}
            className="min-w-[76px] flex-1 rounded-xl py-2 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
          >
            <span className="w-9 h-9 rounded-full bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <TableProperties className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
              {lang === 'bn' ? 'প্রোডাক্ট কার্ড' : 'Product Cards'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setStudioLaunchPayload({ returnTo: '/' });
              navigate('/studio');
            }}
            className="min-w-[76px] flex-1 rounded-xl py-2 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
          >
            <span className="w-9 h-9 rounded-full bg-[#B88435]/15 text-[#9A6B1F] dark:text-[#E8C27A] flex items-center justify-center">
              <Wand2 className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
              {lang === 'bn' ? 'ফটো স্টুডিও' : 'Studio'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              navigate('/messages?tab=notepad');
            }}
            className="min-w-[76px] flex-1 rounded-xl py-2 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
          >
            <span className="w-9 h-9 rounded-full bg-amber-500/14 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <NotebookPen className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
              {lang === 'bn' ? 'নোটপ্যাড' : 'Notepad'}
            </span>
          </button>

          {perms.export_print_orders ? (
            <>
              <button
                type="button"
                onClick={handleQuickPrint}
                className="min-w-[68px] flex-1 rounded-xl py-2 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
              >
                <span className="w-9 h-9 rounded-full glass-sub text-[var(--text)] flex items-center justify-center">
                  <Printer className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
                  {lang === 'bn' ? 'প্রিন্ট' : 'Print'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleQuickExport}
                className="min-w-[68px] flex-1 rounded-xl py-2 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
              >
                <span className="w-9 h-9 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <FileSpreadsheet className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
                  {lang === 'bn' ? 'এক্সেল' : 'Excel'}
                </span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                navigate('/orders');
              }}
              className="min-w-[76px] flex-1 rounded-xl py-2 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer hover:bg-[var(--surface-2)]"
            >
              <span className="w-9 h-9 rounded-full glass-sub text-[var(--primary)] flex items-center justify-center">
                <ListOrdered className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-bold text-[var(--text)] whitespace-nowrap">
                {lang === 'bn' ? 'সব অর্ডার' : 'Orders'}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Compact Photo Studio Quick Shortcuts */}
      <section className="glass-panel rounded-2xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Wand2 className="w-3.5 h-3.5 text-[#9A6B1F] dark:text-[#E8C27A] shrink-0" />
            <h2 className="text-xs font-extrabold text-[var(--text)] truncate">
              {lang === 'bn' ? 'ফটো স্টুডিও শর্টকাট' : 'Photo Studio Shortcuts'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setStudioLaunchPayload({ returnTo: '/' });
              navigate('/studio');
            }}
            className="text-[11px] font-bold text-[var(--primary)] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
          >
            <span>{lang === 'bn' ? 'স্টুডিও খুলুন' : 'Open Studio'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div
          data-no-swipe="true"
          className="grid grid-cols-5 gap-1.5"
        >
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setStudioLaunchPayload({ initialTab: 'templates', startBlank: true, returnTo: '/' });
              navigate('/studio');
            }}
            className="rounded-xl py-2 px-1 glass-sub hover:border-[var(--border-strong)] flex flex-col items-center gap-1 text-center cursor-pointer tactile"
          >
            <Sparkles className="w-4 h-4 text-[#9A6B1F] dark:text-[#E8C27A]" />
            <span className="text-[10px] font-bold text-[var(--text)] leading-tight truncate w-full">
              {lang === 'bn' ? 'টেমপ্লেট' : 'Templates'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setStudioLaunchPayload({ initialTab: 'badge', returnTo: '/' });
              navigate('/studio');
            }}
            className="rounded-xl py-2 px-1 glass-sub hover:border-[var(--border-strong)] flex flex-col items-center gap-1 text-center cursor-pointer tactile"
          >
            <Tag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-[10px] font-bold text-[var(--text)] leading-tight truncate w-full">
              {lang === 'bn' ? 'প্রাইস ব্যাজ' : 'Price Tag'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setStudioLaunchPayload({ initialTab: 'magnifier', returnTo: '/' });
              navigate('/studio');
            }}
            className="rounded-xl py-2 px-1 glass-sub hover:border-[var(--border-strong)] flex flex-col items-center gap-1 text-center cursor-pointer tactile"
          >
            <Search className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span className="text-[10px] font-bold text-[var(--text)] leading-tight truncate w-full">
              {lang === 'bn' ? 'ম্যাগনিফায়ার' : 'Magnifier'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setStudioLaunchPayload({ initialTab: 'image', returnTo: '/' });
              navigate('/studio');
            }}
            className="rounded-xl py-2 px-1 glass-sub hover:border-[var(--border-strong)] flex flex-col items-center gap-1 text-center cursor-pointer tactile"
          >
            <ImagePlus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span className="text-[10px] font-bold text-[var(--text)] leading-tight truncate w-full">
              {lang === 'bn' ? 'BG ও এডিট' : 'BG & Edit'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setStudioLaunchPayload({ initialTab: 'ai-clean', returnTo: '/' });
              navigate('/studio');
            }}
            className="rounded-xl py-2 px-1 glass-sub hover:border-[var(--border-strong)] flex flex-col items-center gap-1 text-center cursor-pointer tactile"
          >
            <ShieldCheck className="w-4 h-4 text-violet-600 dark:text-violet-400" />
            <span className="text-[10px] font-bold text-[var(--text)] leading-tight truncate w-full">
              {lang === 'bn' ? 'AI লেবেল' : 'AI Clean'}
            </span>
          </button>
        </div>
      </section>

      {/* Recent Orders (Latest 3-4 orders) */}
      <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-[var(--text-soft)]">
            {lang === 'bn' ? 'সাম্প্রতিক অর্ডার' : 'Recent Orders'}
          </h2>
          <Link
            to="/orders"
            onClick={() => triggerHaptic('light')}
            className="text-xs font-bold text-[var(--primary)] inline-flex items-center gap-0.5 hover:underline"
          >
            <span>{lang === 'bn' ? 'সব দেখুন' : 'See All'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--text-soft)]">
            {t('no_orders')}
          </div>
        ) : (
          <div className="space-y-2">
            {recentOrders.map((ord) => {
              const firstItems = (ord.items || []).filter((i) => i.kind !== 'return');
              const summary = (firstItems.length > 0 ? firstItems : ord.items || [])
                .map((it) => formatCardItemSummary(it))
                .join(' · ');

              const statusMeta = getOrderStatusMeta(ord.status);
              const creatorName =
                ord.created_by_name || (ord.created_by ? staffNameMap.get(ord.created_by) : '') || '';

              return (
                <div
                  key={ord.id}
                  onClick={() => {
                    triggerHaptic('light');
                    setDetailOrder(ord);
                  }}
                  className="w-full p-2.5 rounded-2xl glass-sub flex items-center justify-between gap-2 text-left cursor-pointer hover:border-[var(--border-strong)] touch-manipulation"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold text-[var(--text)] tabular-nums">
                        {ord.order_no > 0 ? `#${ord.order_no}` : lang === 'bn' ? 'কিউ' : 'Queued'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold leading-none ${statusMeta.pillClass}`}
                      >
                        {getOrderStatusLabel(ord.status, lang)}
                      </span>
                      {creatorName && (
                        <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[var(--text-soft)] truncate max-w-[96px]">
                          <User className="w-2.5 h-2.5 shrink-0 text-[var(--primary)]" />
                          <span className="truncate">{creatorName}</span>
                        </span>
                      )}
                      <SourceIcon source={ord.source} className="w-3.5 h-3.5 shrink-0" />
                    </div>
                    <div className="text-[13px] font-bold text-[var(--text)] leading-snug break-words line-clamp-2">
                      {ord.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-soft)] truncate tabular-nums">
                      {summary ? `${summary} · ` : ''}
                      {formatTimeShort(ord.created_at)}
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex items-center gap-1.5">
                    {ord.phone && perms.view_customer_phone && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => e.stopPropagation()}
                        onClick={(e) => handleCopyPhone(ord, e)}
                        title={lang === 'bn' ? 'নম্বর কপি করুন' : 'Copy phone number'}
                        aria-label={`${t('copy')} ${ord.phone}`}
                        className="h-7 px-2 rounded-xl bg-[var(--primary)]/12 hover:bg-[var(--primary)]/20 border border-[var(--primary)]/20 text-[var(--primary)] text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer tactile shrink-0 tabular-nums"
                      >
                        <Copy className="w-3 h-3 shrink-0" />
                        <span className="hidden sm:inline">{ord.phone}</span>
                      </button>
                    )}
                    <div>
                      <div className="text-xs font-extrabold text-[var(--primary)] tabular-nums">
                        {fmtBDT(ord.total)}
                      </div>
                      <div className="text-[10px] font-semibold text-[var(--text-soft)]">
                        {t(`pay_${ord.payment_status}`)}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text-soft)]" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <OrderDetailModal
        order={activeDetailOrder}
        onClose={() => setDetailOrder(null)}
        onEdit={(o) => navigate('/new', { state: { editOrder: o } })}
      />

      {nativePrintHtml && (
        <NativePrintPreviewModal
          html={nativePrintHtml}
          onClose={() => setNativePrintHtml(null)}
          onShareFallback={async () => {
            await shareOrdersPrintSheetNative({
              orders: todayOrdersForActions,
              company,
              dateFilterLabel: t('today'),
              lang,
              maskPhone: !perms.view_customer_phone,
            });
          }}
        />
      )}

      {dutyModalOpen && (
        <DutyStatusModal
          open={dutyModalOpen}
          onClose={() => setDutyModalOpen(false)}
        />
      )}

      {quoteOpen && (
        <QuotationModal
          open={quoteOpen}
          onClose={() => setQuoteOpen(false)}
        />
      )}
    </div>
  );
};

export default HomePage;
