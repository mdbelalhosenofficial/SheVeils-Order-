import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  Clock,
  FileSpreadsheet,
  ListOrdered,
  Printer,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import {
  filterOrdersLocally,
  useOrdersInfinite,
  usePendingQueueOrders,
  useRestoreOrder,
  useSalesSummary,
  useSettings,
  useSoftDeleteOrder,
} from '@/hooks/useAppData';
import { readCachedOrdersSnapshot } from '@/lib/localCache';
import {
  fmtBDT,
  formatCardItemSummary,
  formatDateShort,
  formatTimeShort,
  getPaymentBreakdown,
} from '@/lib/format';
import { exportOrdersCSV } from '@/lib/exportData';
import { isNativeApp } from '@/lib/native';
import {
  buildOrdersPrintHtml,
  hasNativePrintBridge,
  printOrdersTable,
} from '@/lib/printOrders';
import { triggerHaptic } from '@/lib/haptics';
import { SourceIcon } from '@/components/SourceBadge';
import type { Order } from '@/types';

const OrderDetailModal = lazy(() =>
  import('@/components/OrderDetailModal').then((m) => ({ default: m.OrderDetailModal })),
);
const NativePrintPreviewModal = lazy(() => import('@/components/NativePrintPreviewModal'));

const DEFAULT_COMPANY = {
  name: 'SheVeils',
  address: 'Dhaka, Bangladesh',
  phone: '+8801329205695',
  logo_path: '',
};

function getTodayRangeIso() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return {
    startIso: start.toISOString(),
    endIso: now.toISOString(),
    startMs: start.getTime(),
  };
}

export const HomePage: React.FC = () => {
  const { lang, t } = useI18n();
  const { user, staff, isOwner } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const { data: settings } = useSettings();
  const company = settings?.company || DEFAULT_COMPANY;

  const { queueOrders } = usePendingQueueOrders();
  const { data } = useOrdersInfinite({
    search: '',
    dateFilter: 'all',
    statusFilter: 'all',
    sourceFilter: 'all',
  });

  // Stable date boundary per render session for today's summary query
  const todayRange = useMemo(() => {
    const { startIso, startMs } = getTodayRangeIso();
    // Round endIso to current minute so queryKey remains stable across rapid re-renders
    const rounded = new Date();
    rounded.setSeconds(0, 0);
    return {
      startIso,
      endIso: new Date(rounded.getTime() + 60_000).toISOString(),
      startMs,
    };
  }, []);

  const { data: todaySales } = useSalesSummary(todayRange.startIso, todayRange.endIso);
  const softDeleteOrder = useSoftDeleteOrder();
  const restoreOrder = useRestoreOrder();

  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [nativePrintHtml, setNativePrintHtml] = useState<string | null>(null);

  const orders = useMemo(() => {
    const userId = user?.id || '';
    const serverItems = (data?.pages || []).flatMap((p) => p.items);
    const pool = serverItems.length > 0 ? serverItems : readCachedOrdersSnapshot(userId) || [];
    return filterOrdersLocally(
      pool,
      {
        search: '',
        dateFilter: 'all',
        statusFilter: 'all',
        sourceFilter: 'all',
      },
      { userId, isOwner },
    );
  }, [data, isOwner, user?.id]);

  const activeDetailOrder = useMemo(() => {
    if (!detailOrder) return null;
    return orders.find((o) => o.id === detailOrder.id) || detailOrder;
  }, [detailOrder, orders]);

  // Compute 0ms local stats + seamlessly blend with server todaySales RPC
  const stats = useMemo(() => {
    let todayCountLocal = 0;
    let todaySalesLocal = 0;
    let pendingLocal = 0;
    let totalDueLocal = 0;

    for (const o of orders) {
      if (o.deleted_at) continue;
      if (o.status === 'pending') pendingLocal += 1;
      if (o.status !== 'cancelled') {
        totalDueLocal += getPaymentBreakdown(o).dueAmount;
        const createdMs = new Date(o.created_at).getTime();
        if (createdMs >= todayRange.startMs) {
          todayCountLocal += 1;
          todaySalesLocal += Number(o.total) || 0;
        }
      }
    }

    // Prefer accurate server today revenue & count once loaded, keep 0ms local fallback immediately
    return {
      todayOrders: todaySales ? Math.max(0, todaySales.totals.total_orders - todaySales.totals.cancelled_orders) : todayCountLocal,
      pendingOrders: pendingLocal,
      todaySalesAmount: todaySales ? todaySales.totals.revenue : todaySalesLocal,
      totalDueAmount: totalDueLocal,
    };
  }, [orders, todayRange.startMs, todaySales]);

  const recentOrders = useMemo(() => {
    const merged = [...queueOrders, ...orders];
    return merged.slice(0, 4);
  }, [orders, queueOrders]);

  const todayOrdersForActions = useMemo(() => {
    const todays = orders.filter((o) => new Date(o.created_at).getTime() >= todayRange.startMs);
    return todays.length > 0 ? todays : orders.slice(0, 30);
  }, [orders, todayRange.startMs]);

  const handleQuickPrint = () => {
    triggerHaptic('light');
    if (todayOrdersForActions.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    const label = orders.some((o) => new Date(o.created_at).getTime() >= todayRange.startMs)
      ? t('today')
      : t('all_orders');

    if (isNativeApp() && !hasNativePrintBridge()) {
      setNativePrintHtml(
        buildOrdersPrintHtml({
          orders: todayOrdersForActions,
          company,
          dateFilterLabel: label,
          lang,
        }),
      );
      return;
    }

    printOrdersTable({
      orders: todayOrdersForActions,
      company,
      dateFilterLabel: label,
      lang,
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
      const res = await exportOrdersCSV(todayOrdersForActions, `sheveils_orders_${stamp}.csv`);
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

  const handleDeleteOrder = (order: Order) => {
    triggerHaptic('warning');
    softDeleteOrder.mutate(order.id, {
      onError: (err) => showToast((err as Error).message, { variant: 'error' }),
    });
    showToast(
      lang === 'bn'
        ? `অর্ডার #${order.order_no} মুছে ফেলা হয়েছে`
        : `Order #${order.order_no} deleted`,
      {
        variant: 'info',
        durationMs: 6000,
        actionLabel: t('undo'),
        onAction: () => {
          restoreOrder.mutate(order.id, {
            onSuccess: () => showToast(lang === 'bn' ? 'অর্ডার ফিরিয়ে আনা হয়েছে' : 'Order restored'),
          });
        },
      },
    );
  };

  const firstName = (staff?.name || 'Team').split(' ')[0];

  return (
    <div className="space-y-3 pb-4">
      {/* Greeting Banner */}
      <section className="glass-panel rounded-3xl p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--primary)] uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{formatDateShort(new Date().toISOString(), lang)}</span>
          </div>
          <h1 className="text-lg sm:text-xl font-extrabold text-[var(--text)] tracking-tight truncate mt-0.5">
            {lang === 'bn' ? `স্বাগতম, ${firstName}` : `Welcome, ${firstName}`}
          </h1>
          <p className="text-xs text-[var(--text-soft)]">
            {lang === 'bn'
              ? 'আজকের অর্ডার ও ব্যবসার সারসংক্ষেপ'
              : "Today's orders & business overview"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/new');
          }}
          className="px-3.5 py-2 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-xs font-bold shadow-md shadow-blue-600/20 cursor-pointer tactile shrink-0"
        >
          + {t('nav_new')}
        </button>
      </section>

      {/* 2x2 Frosted Glass Today Summary Grid */}
      <section className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/orders');
          }}
          className="glass-card rounded-3xl p-3.5 text-left cursor-pointer tactile"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-soft)]">
              {lang === 'bn' ? 'আজকের অর্ডার' : "Today's Orders"}
            </span>
            <span className="w-7 h-7 rounded-xl bg-blue-500/12 text-[var(--primary)] flex items-center justify-center">
              <ShoppingBag className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-[var(--text)] tabular-nums mt-1.5">
            {stats.todayOrders}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/orders');
          }}
          className="glass-card rounded-3xl p-3.5 text-left cursor-pointer tactile"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-soft)]">
              {lang === 'bn' ? 'পেন্ডিং অর্ডার' : 'Pending Orders'}
            </span>
            <span className="w-7 h-7 rounded-xl bg-amber-500/14 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Clock className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-1.5">
            {stats.pendingOrders}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/analytics');
          }}
          className="glass-card rounded-3xl p-3.5 text-left cursor-pointer tactile"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-soft)]">
              {lang === 'bn' ? 'আজকের বিক্রি' : "Today's Sales"}
            </span>
            <span className="w-7 h-7 rounded-xl bg-emerald-500/14 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <TrendingUp className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1.5">
            {fmtBDT(stats.todaySalesAmount)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/orders');
          }}
          className="glass-card rounded-3xl p-3.5 text-left cursor-pointer tactile"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-soft)]">
              {lang === 'bn' ? 'মোট বকেয়া' : 'Total Due'}
            </span>
            <span className="w-7 h-7 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <Wallet className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-[var(--text)] tabular-nums mt-1.5">
            {fmtBDT(stats.totalDueAmount)}
          </div>
        </button>
      </section>

      {/* Quick Action Shortcuts */}
      <section className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/orders');
          }}
          className="glass-panel rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer tactile"
        >
          <span className="w-8 h-8 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center">
            <ListOrdered className="w-4 h-4" />
          </span>
          <span className="text-[11.5px] font-bold text-[var(--text)] leading-tight">
            {lang === 'bn' ? 'অর্ডার লিস্ট' : 'Order List'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleQuickPrint}
          className="glass-panel rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer tactile"
        >
          <span className="w-8 h-8 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <Printer className="w-4 h-4" />
          </span>
          <span className="text-[11.5px] font-bold text-[var(--text)] leading-tight">
            {lang === 'bn' ? 'রিপোর্ট প্রিন্ট' : 'Print Report'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleQuickExport}
          className="glass-panel rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer tactile"
        >
          <span className="w-8 h-8 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <FileSpreadsheet className="w-4 h-4" />
          </span>
          <span className="text-[11.5px] font-bold text-[var(--text)] leading-tight">
            {lang === 'bn' ? 'এক্সেল এক্সপোর্ট' : 'Export Excel'}
          </span>
        </button>
      </section>

      {/* Recent Orders (Latest 3-4 orders) */}
      <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider">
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

              const statusColor = {
                pending: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                confirmed: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
                delivered: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                cancelled: 'bg-red-500/15 text-red-700 dark:text-red-300',
              }[ord.status];

              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    if (!ord._offlinePending) setDetailOrder(ord);
                    else navigate('/orders');
                  }}
                  className="w-full p-2.5 rounded-2xl glass-sub flex items-center justify-between gap-2 text-left cursor-pointer tactile"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold text-[var(--text)] tabular-nums">
                        {ord.order_no > 0 ? `#${ord.order_no}` : lang === 'bn' ? 'কিউ' : 'Queued'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold leading-none ${statusColor}`}>
                        {t(`st_${ord.status}`)}
                      </span>
                      <SourceIcon source={ord.source} className="w-3.5 h-3.5 shrink-0" />
                      <span className="text-xs font-bold text-[var(--text)] truncate">
                        {ord.name}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-soft)] truncate tabular-nums">
                      {summary ? `${summary} · ` : ''}
                      {formatTimeShort(ord.created_at)}
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex items-center gap-1.5">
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
                </button>
              );
            })}
          </div>
        )}
      </section>

      {activeDetailOrder && (
        <Suspense fallback={null}>
          <OrderDetailModal
            order={activeDetailOrder}
            onClose={() => setDetailOrder(null)}
            onEdit={(o) => navigate('/new', { state: { editOrder: o } })}
            onDelete={handleDeleteOrder}
          />
        </Suspense>
      )}

      {nativePrintHtml && (
        <Suspense fallback={null}>
          <NativePrintPreviewModal
            html={nativePrintHtml}
            onClose={() => setNativePrintHtml(null)}
            onShareFallback={async () => {
              const { shareOrdersPrintSheetNative } = await import('@/lib/printOrders');
              await shareOrdersPrintSheetNative({
                orders: todayOrdersForActions,
                company,
                dateFilterLabel: t('today'),
                lang,
              });
            }}
          />
        </Suspense>
      )}
    </div>
  );
};

export default HomePage;
