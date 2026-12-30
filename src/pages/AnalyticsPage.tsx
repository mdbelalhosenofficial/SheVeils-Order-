import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  FileText,
  Lock,
  MapPin,
  Megaphone,
  Package,
  Printer,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { triggerHaptic } from '@/lib/haptics';
import {
  filterOrdersLocally,
  getDhakaTodayRange,
  useAllCachedOrders,
  useOrdersInRange,
  useOwnerSettings,
  usePendingQueueOrders,
  useProductCosts,
  useProducts,
  useProfitSummary,
  useSalesSummary,
  useSettings,
  useStaffList,
} from '@/hooks/useAppData';
import { buildAutoAdGuide } from '@/lib/adGuide';
import { filterExpensesByRange, fmtBDT, formatDateShort, getDhakaTodayStr } from '@/lib/format';
import {
  ORDER_STATUSES,
  getOrderCancelStage,
  getOrderStatusLabel,
  normalizeOrderStatus,
} from '@/lib/orderStatus';
import { SourceIcon, getSourceLabel } from '@/components/SourceBadge';
import {
  AnalyticsDrilldownModal,
  type AnalyticsDrilldownTarget,
} from '@/components/AnalyticsDrilldownModal';
import { OrderDetailModal } from '@/components/OrderDetailModal';
import { ExpenseManagerPanel } from '@/components/ExpenseManagerPanel';
import { CustomerDistrictAnalytics } from '@/components/CustomerDistrictAnalytics';
import { AnalyticsInsightsCards } from '@/components/AnalyticsInsightsCards';
import { MonthlyClosingModal } from '@/components/MonthlyClosingModal';
import type { Order } from '@/types';

type PeriodKind = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

function getPeriodRange(kind: PeriodKind, customFrom: string, customTo: string) {
  const todayRange = getDhakaTodayRange();
  const stableEnd = todayRange.endIso;
  const dhakaNow = new Date(Date.now() + DHAKA_OFFSET_MS);
  const y = dhakaNow.getUTCFullYear();
  const m = dhakaNow.getUTCMonth();
  const d = dhakaNow.getUTCDate();

  if (kind === 'today') {
    return { pFrom: todayRange.startIso, pTo: stableEnd };
  }
  if (kind === 'week') {
    const s = new Date(Date.UTC(y, m, d - 6, 0, 0, 0, 0) - DHAKA_OFFSET_MS);
    return { pFrom: s.toISOString(), pTo: stableEnd };
  }
  if (kind === 'month') {
    const s = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0) - DHAKA_OFFSET_MS);
    return { pFrom: s.toISOString(), pTo: stableEnd };
  }
  if (kind === 'year') {
    const s = new Date(Date.UTC(y, 0, 1, 0, 0, 0, 0) - DHAKA_OFFSET_MS);
    return { pFrom: s.toISOString(), pTo: stableEnd };
  }
  if (kind === 'custom') {
    const fromIso = customFrom ? new Date(customFrom + 'T00:00:00+06:00').toISOString() : null;
    const toIso = customTo ? new Date(customTo + 'T23:59:59.999+06:00').toISOString() : null;
    return { pFrom: fromIso, pTo: toIso };
  }
  return { pFrom: null, pTo: null };
}

export const AnalyticsPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { user, staff } = useAuth();
  const { perms, canViewAllOrders, isOwner } = usePermissions();
  const canViewAnalytics = isOwner || perms.view_analytics;
  const canSeeTeamSales = isOwner || perms.view_team_sales;
  const canViewProfit = isOwner || perms.view_profit_loss;
  const canManageExpenses = isOwner || perms.manage_expenses;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [period, setPeriod] = useState<PeriodKind>('month');
  const [customFrom, setCustomFrom] = useState(() => getDhakaTodayStr());
  const [customTo, setCustomTo] = useState(() => getDhakaTodayStr());
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState<AnalyticsDrilldownTarget | null>(null);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [monthlyClosingOpen, setMonthlyClosingOpen] = useState(false);
  const periodChipRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const periodScrollRef = useRef<HTMLDivElement | null>(null);
  const periodChangedRef = useRef(false);

  useEffect(() => {
    if (searchParams.get('action') === 'monthly-closing') {
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
      setMonthlyClosingOpen(true);
    }
  }, [searchParams, setSearchParams]);

  const selectPeriod = useCallback(
    (next: PeriodKind) => {
      if (next === period) return;
      periodChangedRef.current = true;
      setPeriod(next);
    },
    [period],
  );

  useEffect(() => {
    const container = periodScrollRef.current;
    const el = periodChipRefs.current[period];
    if (!container || !el) return;
    const targetLeft = el.offsetLeft - container.clientWidth / 2 + el.offsetWidth / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'auto',
    });
  }, [period]);

  const { pFrom, pTo } = useMemo(
    () => getPeriodRange(period, customFrom, customTo),
    [customFrom, customTo, period],
  );

  const periodLabel = useMemo(() => {
    if (period === 'today') return t('today');
    if (period === 'week') return t('last_7_days');
    if (period === 'month') return t('this_month');
    if (period === 'year') return t('this_year');
    if (period === 'custom') return `${customFrom} → ${customTo}`;
    return t('all_orders');
  }, [customFrom, customTo, period, t]);

  const {
    data: sales,
    isLoading: salesLoading,
    isError: salesError,
    error: salesErrObj,
    refetch: refetchSales,
  } = useSalesSummary(pFrom, pTo);
  const { data: profit, isLoading: profitLoading } = useProfitSummary(pFrom, pTo);
  const { data: ownerSettings } = useOwnerSettings();
  const { data: settings } = useSettings();
  const { data: products = [] } = useProducts();
  const { data: productCosts = [] } = useProductCosts();
  const { data: staffList = [] } = useStaffList();
  const { data: rangeOrdersData } = useOrdersInRange(pFrom, pTo);
  const allCachedOrders = useAllCachedOrders();
  const { queueOrders } = usePendingQueueOrders();

  const staffNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of staffList) {
      if (s.id && s.name) m.set(s.id, s.name);
    }
    if (staff?.id && staff?.name) m.set(staff.id, staff.name);
    return m;
  }, [staff?.id, staff?.name, staffList]);

  const ordersPool = useMemo(() => {
    const userId = user?.id || '';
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
    for (const o of rangeOrdersData || []) addOrder(o);
    for (const o of queueOrders) addOrder(o);

    const scoped = filterOrdersLocally(
      Array.from(byId.values()),
      { search: '', dateFilter: 'all', statusFilter: 'all', sourceFilter: 'all' },
      { userId, isOwner: canViewAllOrders },
    );
    return scoped.map((o) =>
      o.created_by_name || !o.created_by
        ? o
        : { ...o, created_by_name: staffNameMap.get(o.created_by) || o.created_by_name },
    );
  }, [allCachedOrders, canViewAllOrders, queueOrders, rangeOrdersData, staffNameMap, user?.id]);

  const rangedOrders = useMemo(() => {
    const fromMs = pFrom ? new Date(pFrom).getTime() : null;
    const toMs = pTo ? new Date(pTo).getTime() : null;
    return ordersPool.filter((o) => {
      if (o.deleted_at) return false;
      const ms = new Date(o.created_at).getTime();
      if (Number.isNaN(ms)) return false;
      if (fromMs !== null && ms < fromMs) return false;
      if (toMs !== null && ms > toMs) return false;
      return true;
    });
  }, [ordersPool, pFrom, pTo]);

  const activeDetailOrder = useMemo(() => {
    if (!detailOrder) return null;
    return ordersPool.find((o) => o.id === detailOrder.id) || detailOrder;
  }, [detailOrder, ordersPool]);

  const openDrilldown = useCallback((next: AnalyticsDrilldownTarget) => {
    triggerHaptic('light');
    setDrilldown(next);
  }, []);

  const adGuide = useMemo(() => {
    if (!sales) return null;
    return buildAutoAdGuide({
      sales,
      profit: canViewProfit ? profit : null,
      orders: ordersPool,
      pFrom,
      pTo,
      lang,
    });
  }, [canViewProfit, lang, ordersPool, pFrom, pTo, profit, sales]);

  const trackedExpensesTotal = useMemo(() => {
    if (!canViewProfit) return 0;
    const filtered = filterExpensesByRange(ownerSettings?.expense?.entries, pFrom, pTo);
    return filtered.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }, [canViewProfit, ownerSettings, pFrom, pTo]);

  const adjustedTotalExpense = (profit?.total_expense || 0) + trackedExpensesTotal;
  const adjustedNetProfit = (profit?.net_profit || 0) - trackedExpensesTotal;

  const recentDailySeries = useMemo(() => {
    return [...(sales?.daily_series || [])]
      .sort((a, b) => b.day.localeCompare(a.day))
      .slice(0, 14);
  }, [sales?.daily_series]);

  const maxDailyRev = useMemo(() => {
    return Math.max(1, ...recentDailySeries.map((d) => Number(d.revenue) || 0));
  }, [recentDailySeries]);

  const visibleStaffSales = useMemo(() => {
    const rows = sales?.by_staff || [];
    if (canSeeTeamSales) return rows;
    if (!user?.id) return [];
    return rows.filter((r) => r.staff_id === user.id);
  }, [canSeeTeamSales, sales?.by_staff, user?.id]);

  const cancelledTotals = useMemo(() => {
    let localCancelCnt = 0;
    let localCancelAmt = 0;
    let preCancelCnt = 0;
    let preCancelAmt = 0;
    let postCancelCnt = 0;
    let postCancelAmt = 0;
    let localReturnCnt = 0;
    let localReturnAmt = 0;
    for (const o of rangedOrders) {
      const st = normalizeOrderStatus(o.status);
      const amt = Number(o.total) || 0;
      if (st === 'order_cancelled') {
        localCancelCnt += 1;
        localCancelAmt += amt;
        if (getOrderCancelStage(o) === 'post_courier') {
          postCancelCnt += 1;
          postCancelAmt += amt;
        } else {
          preCancelCnt += 1;
          preCancelAmt += amt;
        }
      } else if (st === 'order_returned') {
        localReturnCnt += 1;
        localReturnAmt += amt;
      }
    }
    return {
      cancelledCount: sales?.totals.cancelled_orders ?? localCancelCnt,
      cancelledAmount: sales?.totals.cancelled_amount ?? localCancelAmt,
      preCancelledCount: preCancelCnt,
      preCancelledAmount: preCancelAmt,
      postCancelledCount: postCancelCnt,
      postCancelledAmount: postCancelAmt,
      returnedCount: sales?.totals.returned_orders ?? localReturnCnt,
      returnedAmount: sales?.totals.returned_amount ?? localReturnAmt,
    };
  }, [
    rangedOrders,
    sales?.totals.cancelled_amount,
    sales?.totals.cancelled_orders,
    sales?.totals.returned_amount,
    sales?.totals.returned_orders,
  ]);

  if (!canViewAnalytics) {
    return (
      <div className="glass-panel rounded-3xl p-7 text-center space-y-3 my-4">
        <div className="w-12 h-12 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-extrabold text-[var(--text)]">
          {lang === 'bn' ? 'অ্যানালিটিক্স দেখার অনুমতি নেই' : 'Analytics Access Restricted'}
        </h2>
        <p className="text-xs text-[var(--text-soft)] max-w-sm mx-auto">
          {lang === 'bn'
            ? 'এই অ্যাকাউন্টের জন্য অ্যানালিটিক্স ও সেলস রিপোর্ট সীমিত রাখা হয়েছে।'
            : 'Analytics and sales reports are restricted for this account.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-5 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
        >
          {lang === 'bn' ? 'হোমে ফিরে যান' : 'Back to Home'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-4">
      {!canViewAllOrders && (
        <div className="glass-panel rounded-2xl px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-soft)]">
          <Lock className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
          <span>
            {lang === 'bn'
              ? 'পার্সোনাল অ্যানালিটিক্স — শুধু আপনার নিজের তৈরি অর্ডার ও বিক্রির হিসাব দেখানো হচ্ছে'
              : 'Personal Analytics — showing orders and sales created by you only'}
          </span>
        </div>
      )}

      {/* Smart Period Selector (Direct Horizontal Touch-Scroll) */}
      <div data-no-swipe="true" className="glass-panel rounded-3xl p-2 space-y-2.5">
        <div
          ref={periodScrollRef}
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x py-0.5 px-0.5"
        >
          {(
            [
              ['today', t('today')],
              ['week', t('last_7_days')],
              ['month', t('this_month')],
              ['year', t('this_year')],
              ['all', t('all_orders')],
              ['custom', t('custom_range')],
            ] as Array<[PeriodKind, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              ref={(el) => {
                periodChipRefs.current[k] = el;
              }}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                selectPeriod(k);
              }}
              className={`px-3.5 py-1.5 rounded-full border text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                period === k
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-sm ring-2 ring-[var(--primary)]/20'
                  : 'bg-white/85 dark:bg-slate-800/75 border-slate-200/90 dark:border-slate-700/80 text-[var(--text-soft)] hover:text-[var(--text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {period === 'custom' && (
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="px-3 py-2 rounded-2xl glass-input text-xs font-semibold text-[var(--text)]"
            />
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="px-3 py-2 rounded-2xl glass-input text-xs font-semibold text-[var(--text)]"
            />
          </div>
        )}
      </div>

      {/* Staff & Owner Sales Analytics (0ms Instant Update) */}
      <div className="space-y-3">
      {salesLoading && !sales ? (
        <div className="h-44 rounded-3xl glass-card" />
      ) : salesError && !sales ? (
        <div className="glass-panel border-red-500/30 rounded-3xl p-6 text-center space-y-2.5">
          <div className="text-sm font-bold text-[var(--danger)]">
            {lang === 'bn' ? 'অ্যানালিটিক্স লোড করতে সমস্যা হয়েছে' : 'Failed to load analytics'}
          </div>
          <div className="text-xs text-[var(--text-soft)] break-words">
            {(salesErrObj as Error)?.message || t('error_generic')}
          </div>
          <button
            type="button"
            onClick={() => refetchSales()}
            className="px-4 py-2 rounded-full bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
          >
            {t('retry')}
          </button>
        </div>
      ) : !sales ? null : (
        <>
          {/* KPI Grid */}
          <section className="glass-panel rounded-3xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-[var(--text-soft)]">
                {t('sales_analytics')}
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => openDrilldown({ kind: 'kpi', metric: 'revenue' })}
                className="p-3 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[var(--text-soft)]">
                  <span>{t('total_revenue')}</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </div>
                <div className="text-lg font-extrabold text-[var(--primary)] tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.revenue)}
                </div>
              </button>

              <button
                type="button"
                onClick={() => openDrilldown({ kind: 'kpi', metric: 'orders' })}
                className="p-3 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[var(--text-soft)]">
                  <span>{t('total_orders')}</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </div>
                <div className="text-lg font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                  {sales.totals.total_orders}
                </div>
                <div className="text-[10.5px] text-[var(--text-soft)] tabular-nums">
                  {getOrderStatusLabel('order_cancelled', lang)}: {sales.totals.cancelled_orders}
                  {(sales.totals.returned_orders || 0) > 0
                    ? ` · ${getOrderStatusLabel('order_returned', lang)}: ${sales.totals.returned_orders}`
                    : ''}
                </div>
              </button>

              <button
                type="button"
                onClick={() => openDrilldown({ kind: 'kpi', metric: 'advance' })}
                className="p-3 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[var(--text-soft)]">
                  <span>{t('advance_collected')}</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </div>
                <div className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.advance_collected)}
                </div>
              </button>

              <button
                type="button"
                onClick={() => openDrilldown({ kind: 'kpi', metric: 'due' })}
                className="p-3 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[var(--text-soft)]">
                  <span>{t('outstanding_due')}</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </div>
                <div className="text-lg font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.outstanding_due)}
                </div>
              </button>
            </div>

            {/* Pre-Courier Cancel vs Post-Courier Cancel vs Returned Strip */}
            {(cancelledTotals.cancelledCount > 0 || cancelledTotals.returnedCount > 0) && (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openDrilldown({
                        kind: 'status',
                        status: 'order_cancelled',
                        count: cancelledTotals.cancelledCount,
                      })
                    }
                    className="px-3 py-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/8 hover:border-rose-500/50 flex items-center justify-between gap-2 text-left cursor-pointer tactile"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                        {lang === 'bn'
                          ? `কুরিয়ারের আগে (${cancelledTotals.preCancelledCount}টি)`
                          : `Pre-Courier (${cancelledTotals.preCancelledCount})`}
                      </div>
                      <div className="text-[10px] text-[var(--text-soft)]">
                        {lang === 'bn' ? 'কোনো কুরিয়ার খরচ নেই' : 'No courier fee'}
                      </div>
                    </div>
                    <span className="text-sm font-extrabold text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
                      {fmtBDT(cancelledTotals.preCancelledAmount)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openDrilldown({
                        kind: 'status',
                        status: 'order_cancelled',
                        count: cancelledTotals.cancelledCount,
                      })
                    }
                    className="px-3 py-2.5 rounded-2xl border border-orange-500/35 bg-orange-500/10 hover:border-orange-500/55 flex items-center justify-between gap-2 text-left cursor-pointer tactile"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-orange-700 dark:text-orange-300">
                        {lang === 'bn'
                          ? `কুরিয়ারের পর (${cancelledTotals.postCancelledCount}টি)`
                          : `Post-Courier (${cancelledTotals.postCancelledCount})`}
                      </div>
                      <div className="text-[10px] text-[var(--text-soft)]">
                        {lang === 'bn' ? 'কুরিয়ারে যাওয়ার পর বাতিল' : 'Cancelled after handover'}
                      </div>
                    </div>
                    <span className="text-sm font-extrabold text-orange-600 dark:text-orange-400 tabular-nums shrink-0">
                      {fmtBDT(cancelledTotals.postCancelledAmount)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openDrilldown({
                        kind: 'status',
                        status: 'order_returned',
                        count: cancelledTotals.returnedCount,
                      })
                    }
                    className="px-3 py-2.5 rounded-2xl border border-[var(--border-subtle)] glass-sub hover:border-[var(--primary)]/40 flex items-center justify-between gap-2 text-left cursor-pointer tactile"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-[var(--text)]">
                        {lang === 'bn'
                          ? `রিটার্ন (${cancelledTotals.returnedCount}টি)`
                          : `Returned (${cancelledTotals.returnedCount})`}
                      </div>
                      <div className="text-[10px] text-[var(--text-soft)]">
                        {lang === 'bn' ? 'বিক্রি ও লাভে যুক্ত নয়' : 'Excluded from sales'}
                      </div>
                    </div>
                    <span className="text-sm font-extrabold text-[var(--text)] tabular-nums shrink-0">
                      {fmtBDT(cancelledTotals.returnedAmount)}
                    </span>
                  </button>
                </div>

                {(cancelledTotals.postCancelledCount > 0 || cancelledTotals.returnedCount > 0) && (
                  <div className="px-2 text-[10.5px] font-semibold text-orange-700 dark:text-orange-300 tabular-nums">
                    {lang === 'bn'
                      ? `কুরিয়ার-প্রভাবিত মোট (পরের ক্যানসেল + রিটার্ন): ${cancelledTotals.postCancelledCount + cancelledTotals.returnedCount}টি · ${fmtBDT(cancelledTotals.postCancelledAmount + cancelledTotals.returnedAmount)}`
                      : `Courier-affected total (Post-Courier + Returned): ${cancelledTotals.postCancelledCount + cancelledTotals.returnedCount} · ${fmtBDT(cancelledTotals.postCancelledAmount + cancelledTotals.returnedAmount)}`}
                  </div>
                )}
              </div>
            )}

            {/* Organized Status Breakdown & Dhaka Zone Summary */}
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[11px] font-bold tabular-nums">
                {ORDER_STATUSES.map((st) => {
                  const countMap: Record<string, number> = {
                    order_placed: sales.totals.placed_orders ?? sales.totals.pending_orders ?? 0,
                    order_confirmed: sales.totals.confirmed_orders ?? 0,
                    order_shipped: sales.totals.shipped_orders ?? 0,
                    partly_delivered: sales.totals.partly_delivered_orders ?? 0,
                    order_delivered: sales.totals.delivered_orders ?? 0,
                    order_completed: sales.totals.completed_orders ?? 0,
                    order_cancelled: sales.totals.cancelled_orders ?? 0,
                    order_returned: sales.totals.returned_orders ?? 0,
                    on_hold: sales.totals.on_hold_orders ?? 0,
                    payment_onprocess: sales.totals.payment_onprocess_orders ?? 0,
                    payment_failed: sales.totals.payment_failed_orders ?? 0,
                  };
                  const count = countMap[st.value] || 0;
                  return (
                    <button
                      key={st.value}
                      type="button"
                      onClick={() => openDrilldown({ kind: 'status', status: st.value, count })}
                      className={`px-2.5 py-2 rounded-2xl border flex items-center justify-between gap-2 text-left cursor-pointer tactile ${st.pillClass}`}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${st.dotClass}`} />
                        <span className="truncate">{lang === 'bn' ? st.labelBn : st.labelEn}</span>
                      </span>
                      <span className="font-extrabold shrink-0">{count}</span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] font-bold text-[var(--text-soft)] tabular-nums">
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'zone', zone: 'inside' })}
                  className="px-3 py-2 rounded-2xl glass-sub hover:border-[var(--primary)]/45 flex items-center justify-between cursor-pointer tactile"
                >
                  <span>
                    {t('inside_short')}: <strong className="text-[var(--text)]">{sales.totals.inside_count}</strong>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'zone', zone: 'outside' })}
                  className="px-3 py-2 rounded-2xl glass-sub hover:border-[var(--primary)]/45 flex items-center justify-between cursor-pointer tactile"
                >
                  <span>
                    {t('outside_short')}: <strong className="text-[var(--text)]">{sales.totals.outside_count}</strong>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </button>
              </div>
            </div>
          </section>

          {/* Staff Performance Table */}
          <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--text-soft)]">
              {t('staff_sales')}
            </h2>

            {!canSeeTeamSales && (
              <div className="text-[11px] text-[var(--text-soft)] glass-sub rounded-xl px-3 py-1.5 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-[var(--primary)] shrink-0" />
                <span>
                  {lang === 'bn'
                    ? 'শুধু আপনার নিজের বিক্রির হিসাব দেখানো হচ্ছে'
                    : 'Showing your own sales only'}
                </span>
              </div>
            )}

            {visibleStaffSales.length === 0 ? (
              <div className="text-xs text-[var(--text-soft)] py-2">{t('no_orders')}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[var(--text-soft)] border-b border-[var(--border-subtle)]">
                      <th className="py-2 pr-2 font-semibold">{t('name_label')}</th>
                      <th className="py-2 px-2 text-right font-semibold">{t('all_orders')}</th>
                      <th className="py-2 px-2 text-right font-semibold">
                        {getOrderStatusLabel('order_delivered', lang)}
                      </th>
                      <th className="py-2 px-2 text-right font-semibold">
                        {getOrderStatusLabel('order_cancelled', lang)}
                      </th>
                      <th className="py-2 pl-2 text-right font-semibold">{t('total_revenue')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                    {visibleStaffSales.map((row, idx) => (
                      <tr
                        key={row.staff_id || idx}
                        onClick={() =>
                          openDrilldown({
                            kind: 'staff',
                            staffId: row.staff_id || null,
                            staffName: row.staff_name || 'System',
                          })
                        }
                        className="cursor-pointer hover:bg-[var(--surface-2)]/70"
                      >
                        <td className="py-2.5 pr-2 font-bold text-[var(--text)]">
                          <span className="inline-flex items-center gap-1">
                            <span>{row.staff_name || 'System'}</span>
                            <ChevronRight className="w-3 h-3 opacity-50 shrink-0" />
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-semibold">{row.total_orders}</td>
                        <td className="py-2.5 px-2 text-right text-emerald-600 dark:text-emerald-400">
                          {row.delivered_orders}
                        </td>
                        <td className="py-2.5 px-2 text-right text-red-600 dark:text-red-400">
                          <div>{row.cancelled_orders}</div>
                          {(row.cancelled_amount || 0) > 0 && (
                            <div className="text-[10px] opacity-80">
                              {fmtBDT(row.cancelled_amount)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-extrabold text-[var(--primary)]">
                          {fmtBDT(row.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Product-Wise Ranked Sales */}
          <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--text-soft)]">
              {t('product_sales')}
            </h2>

            {sales.by_product.length === 0 ? (
              <div className="text-xs text-[var(--text-soft)] py-2">{t('no_orders')}</div>
            ) : (
              <div className="space-y-2">
                {sales.by_product.map((prod) => {
                  const open = expandedProduct === prod.name;
                  return (
                    <div key={prod.name} className="rounded-2xl glass-sub overflow-hidden">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setExpandedProduct(open ? null : prod.name);
                        }}
                        className="w-full p-3 flex items-center justify-between gap-2 text-left cursor-pointer tactile"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[var(--text)] truncate">
                            {prod.name}
                          </div>
                          <div className="text-[11px] text-[var(--text-soft)] tabular-nums">
                            {prod.total_qty} {t('pcs_unit')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-extrabold text-[var(--primary)] tabular-nums">
                            {fmtBDT(prod.total_revenue)}
                          </span>
                          {open ? (
                            <ChevronUp className="w-4 h-4 text-[var(--text-soft)]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[var(--text-soft)]" />
                          )}
                        </div>
                      </button>

                      {open && (
                        <div className="px-3 pb-3 pt-2 border-t border-[var(--border-subtle)] space-y-2">
                          {prod.breakdown?.length > 0 && (
                            <div className="space-y-1">
                              {prod.breakdown.map((b, i) => (
                                <div
                                  key={i}
                                  className="flex items-center justify-between text-[11px] text-[var(--text-soft)] tabular-nums"
                                >
                                  <span>
                                    {b.variant ? `${b.variant} · ` : ''}
                                    {t('size')} {b.size}
                                  </span>
                                  <span className="font-semibold text-[var(--text)]">
                                    {b.qty} {t('pcs_unit')} · {fmtBDT(b.revenue)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => openDrilldown({ kind: 'product', productName: prod.name })}
                            className="w-full py-1.5 px-3 rounded-xl bg-[var(--primary)]/10 text-[var(--primary)] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer tactile"
                          >
                            <span>
                              {lang === 'bn' ? 'সংশ্লিষ্ট অর্ডার ও বিস্তারিত দেখুন' : 'View matching orders & details'}
                            </span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Source Breakdown with Official Full-Color SVGs */}
          <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--text-soft)]">
              {t('source_sales')}
            </h2>
            {sales.by_source.length === 0 ? (
              <div className="text-xs text-[var(--text-soft)] py-2">{t('no_orders')}</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {sales.by_source.map((src) => (
                  <button
                    key={src.source}
                    type="button"
                    onClick={() => openDrilldown({ kind: 'source', source: src.source })}
                    className="p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 flex items-center justify-between gap-2 text-left cursor-pointer tactile"
                  >
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text)]">
                        <SourceIcon source={src.source} className="w-4 h-4 shrink-0" />
                        <span className="truncate">{getSourceLabel(src.source, lang)}</span>
                      </span>
                      {(src.cancelled_amount || 0) > 0 && (
                        <div className="text-[10px] text-rose-600 dark:text-rose-400 tabular-nums pl-6">
                          {lang === 'bn' ? 'ক্যানসেল' : 'Cancel'}: {src.cancelled_orders} ({fmtBDT(src.cancelled_amount)})
                        </div>
                      )}
                    </div>
                    <div className="text-right text-xs tabular-nums flex items-center gap-1.5 shrink-0">
                      <span className="font-bold text-[var(--text)]">
                        {src.total_orders}
                      </span>
                      <span className="font-extrabold text-[var(--primary)]">
                        {fmtBDT(src.revenue)}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Daily Sales Bar Chart (Most Recent 14 Days, Newest First) */}
          {recentDailySeries.length > 0 && (
            <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
              <h2 className="text-xs font-bold text-[var(--text-soft)]">
                {t('daily_sales_chart')}
              </h2>
              <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
                {recentDailySeries.map((dayRow) => {
                  const pct =
                    (Number(dayRow.revenue) || 0) > 0
                      ? Math.max(
                          4,
                          Math.round(((Number(dayRow.revenue) || 0) / maxDailyRev) * 100),
                        )
                      : 0;
                  return (
                    <button
                      key={dayRow.day}
                      type="button"
                      onClick={() => openDrilldown({ kind: 'day', day: dayRow.day })}
                      className="w-full p-1.5 rounded-xl hover:bg-[var(--surface-2)] space-y-1 text-[11px] tabular-nums text-left cursor-pointer"
                    >
                      <div className="flex justify-between gap-2 font-semibold">
                        <span className="text-[var(--text-soft)] truncate">
                          {formatDateShort(dayRow.day, lang)} ({dayRow.total_orders})
                          {(dayRow.cancelled_orders || 0) > 0 && (
                            <span className="ml-1.5 text-[10px] text-rose-600 dark:text-rose-400">
                              · {lang === 'bn' ? 'বাতিল' : 'Cancel'} {dayRow.cancelled_orders}
                            </span>
                          )}
                        </span>
                        <span className="font-bold text-[var(--text)] inline-flex items-center gap-1 shrink-0">
                          <span>{fmtBDT(dayRow.revenue)}</span>
                          <ChevronRight className="w-3 h-3 opacity-50 shrink-0" />
                        </span>
                      </div>
                      <div className="h-2 rounded-full glass-sub overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--primary)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Automatic Data-Driven Ad Running Guide */}
          {adGuide && (
            <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                    <Compass className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-xs font-extrabold text-[var(--text)] truncate">
                      {lang === 'bn' ? 'অটোমেটিক অ্যাড গাইড' : 'Auto Ad Campaign Guide'}
                    </h2>
                    <p className="text-[11px] text-[var(--text-soft)] truncate">
                      {adGuide.summaryLine}
                    </p>
                  </div>
                </div>
              </div>

              {!adGuide.hasEnoughData ? (
                <div className="p-3 rounded-2xl glass-sub text-xs text-[var(--text-soft)]">
                  {adGuide.summaryLine}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {adGuide.cards.map((card) => {
                    const CardIcon =
                      card.id === 'product'
                        ? Package
                        : card.id === 'platform'
                          ? Megaphone
                          : card.id === 'location'
                            ? MapPin
                            : card.id === 'schedule'
                              ? Clock
                              : Wallet;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => openDrilldown({ kind: 'ad_guide', cardId: card.id })}
                        className={`p-3 rounded-2xl glass-sub hover:border-[var(--primary)]/45 space-y-1.5 text-left cursor-pointer tactile ${
                          card.id === 'budget' && adGuide.cards.length % 2 === 1
                            ? 'sm:col-span-2'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-soft)]">
                            <CardIcon className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                            <span>{card.label}</span>
                          </span>
                          {card.metricBadge && (
                            <span className="text-[10.5px] font-bold text-[var(--primary)] tabular-nums shrink-0 inline-flex items-center gap-0.5">
                              <span>{card.metricBadge}</span>
                              <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                            </span>
                          )}
                        </div>
                        <div className="text-xs sm:text-[13px] font-extrabold text-[var(--text)]">
                          {card.headline}
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-[var(--text-soft)]">
                          {card.detail}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Month-End Closing & Photocopy Audit Pack CTA */}
      {(canViewAnalytics || perms.export_print_orders) && (
        <section className="glass-panel rounded-3xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border border-[var(--primary)]/20">
          <div className="min-w-0">
            <h2 className="text-xs sm:text-[13px] font-extrabold text-[var(--text)] flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[var(--primary)] shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'মাসিক ক্লোজিং ও প্রিন্ট রিপোর্ট (A4)'
                  : 'Monthly Closing & Print Audit (A4)'}
              </span>
            </h2>
            <p className="text-[11px] text-[var(--text-soft)] mt-0.5 leading-snug">
              {lang === 'bn'
                ? 'গত মাসের সাথে তুলনা, স্টাফ বিক্রি, ইনভেন্টরি স্টক শিট, জেলা হিসাব, ঝুঁকিপূর্ণ ও সব কাস্টমার তালিকা একসাথে বা আলাদা পাতায় প্রিন্ট/ফটোকপি করুন।'
                : 'MoM comparison, staff sales, physical inventory sheet, districts, risky watchlist & full customer directory ready for photocopy.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setMonthlyClosingOpen(true);
            }}
            className="shrink-0 h-9 px-4 rounded-full bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-md"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'মাসিক রিপোর্ট তৈরি' : 'Open Closing Pack'}</span>
          </button>
        </section>
      )}

      {/* Growth vs Previous Period, District Return Rates & Product Net Profit Ranking */}
      <AnalyticsInsightsCards
        lang={lang}
        pFrom={pFrom}
        pTo={pTo}
        rangedOrders={rangedOrders}
        allOrders={ordersPool}
        productCosts={productCosts}
        canViewProfit={canViewProfit}
      />

      {/* District Sales, Customer Extremes, Cancelled & Repeat Customers Pie Charts */}
      <CustomerDistrictAnalytics
        orders={rangedOrders}
        lang={lang}
        periodLabel={periodLabel}
        onOpenOrder={(ord) => setDetailOrder(ord)}
      />

      {/* Authorized Profit & Loss Section */}
      {canViewProfit && (
        <section className="glass-panel border-2 border-[var(--primary)]/25 rounded-3xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold text-[var(--primary)] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{t('profit_loss_owner')}</span>
            </h2>
          </div>

          <p className="text-[11px] font-medium text-[var(--text-soft)] glass-sub px-3 py-1.5 rounded-xl">
            {t('profit_formula')}
            {(cancelledTotals.cancelledCount > 0 || cancelledTotals.returnedCount > 0) &&
              ` · ${
                lang === 'bn'
                  ? `ক্যানসেল (${cancelledTotals.cancelledCount}টি · ${fmtBDT(cancelledTotals.cancelledAmount)}) বাদ`
                  : `Cancelled (${cancelledTotals.cancelledCount} · ${fmtBDT(cancelledTotals.cancelledAmount)}) excluded`
              }`}
          </p>

          {profitLoading && !profit ? (
            <div className="h-32 rounded-2xl glass-sub" />
          ) : !profit ? null : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'revenue' })}
                  className="p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-soft)]">
                    <span>{t('total_revenue')}</span>
                    <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.revenue)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'cogs' })}
                  className="p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-soft)]">
                    <span>{t('cogs')}</span>
                    <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.cogs)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'courier_cost' })}
                  className="p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-soft)]">
                    <span>{t('courier_cost')}</span>
                    <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.courier_cost)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'ad_cost' })}
                  className="p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-soft)]">
                    <span>
                      {t('ad_cost')} ({profit.period_days}d)
                    </span>
                    <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.ad_cost)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'wage_cost' })}
                  className="p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-soft)]">
                    <span>{t('wage_cost')}</span>
                    <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.wage_cost)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'tracked_expenses' })}
                  className="p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-soft)]">
                    <span className="truncate">
                      {lang === 'bn' ? 'অন্যান্য ও কাস্টম খরচ' : 'Tracked Expenses'}
                    </span>
                    <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(trackedExpensesTotal)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'total_expenses' })}
                  className="p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 col-span-2 sm:col-span-3 text-left cursor-pointer tactile"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-soft)]">
                    <span>{t('total_expenses')}</span>
                    <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  </div>
                  <div className="text-sm font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                    {fmtBDT(adjustedTotalExpense)}
                  </div>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'net_income' })}
                  className="p-3 rounded-2xl glass-sub hover:border-[var(--primary)]/45 text-left cursor-pointer tactile"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[var(--text-soft)]">
                    <span>{t('net_income')}</span>
                    <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  </div>
                  <div className="text-base font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.net_income)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => openDrilldown({ kind: 'profit', metric: 'net_profit' })}
                  className={`p-3 rounded-2xl border flex items-center justify-between text-left cursor-pointer tactile ${
                    adjustedNetProfit >= 0
                      ? 'bg-emerald-500/14 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-500/14 border-red-500/40 text-red-700 dark:text-red-300'
                  }`}
                >
                  <div>
                    <div className="text-[11px] font-bold">{t('net_profit')}</div>
                    <div className="text-xl font-extrabold tabular-nums mt-0.5">
                      {fmtBDT(adjustedNetProfit)}
                    </div>
                  </div>
                  {adjustedNetProfit >= 0 ? (
                    <TrendingUp className="w-6 h-6 shrink-0" />
                  ) : (
                    <TrendingDown className="w-6 h-6 shrink-0" />
                  )}
                </button>
              </div>

              {canManageExpenses ? (
                <div className="pt-3 border-t border-[var(--border-subtle)]">
                  <ExpenseManagerPanel pFrom={pFrom} pTo={pTo} compact />
                </div>
              ) : (
                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-soft)]">
                  <Lock className="w-3 h-3 text-[var(--primary)] shrink-0" />
                  <span>
                    {lang === 'bn'
                      ? 'খরচ যোগ বা এডিট করার অনুমতি নেই'
                      : 'Adding or editing expenses is restricted'}
                  </span>
                </div>
              )}
            </>
          )}
        </section>
      )}
      </div>

      {sales && (
        <AnalyticsDrilldownModal
          target={drilldown}
          onClose={() => setDrilldown(null)}
          onOpenOrder={(ord) => setDetailOrder(ord)}
          lang={lang}
          periodLabel={periodLabel}
          pFrom={pFrom}
          pTo={pTo}
          sales={sales}
          profit={canViewProfit ? profit : null}
          orders={rangedOrders}
          ownerSettings={ownerSettings}
          settings={settings}
          productCosts={productCosts}
          isOwner={canViewProfit}
        />
      )}

      <OrderDetailModal
        order={activeDetailOrder}
        onClose={() => setDetailOrder(null)}
        onEdit={(o) => navigate('/new', { state: { editOrder: o } })}
      />

      {settings && (
        <MonthlyClosingModal
          open={monthlyClosingOpen}
          onClose={() => setMonthlyClosingOpen(false)}
          company={settings.company}
          allOrders={ordersPool}
          products={products}
          productCosts={productCosts}
          staffList={staffList}
          canViewAllOrders={canViewAllOrders}
          canViewTeamSales={canSeeTeamSales}
          canViewProfit={canViewProfit}
          maskPhone={!perms.view_customer_phone}
          currentUserId={staff?.id || user?.id}
        />
      )}
    </div>
  );
};

export default AnalyticsPage;
