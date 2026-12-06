import React, { Suspense, lazy, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Lock,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { useOwnerSettings, useProfitSummary, useSalesSummary } from '@/hooks/useAppData';
import { filterExpensesByRange, fmtBDT, formatDateShort, getDhakaTodayStr } from '@/lib/format';
import { ORDER_STATUSES, getOrderStatusLabel } from '@/lib/orderStatus';
import { SourceIcon, getSourceLabel } from '@/components/SourceBadge';

const ExpenseManagerPanel = lazy(() =>
  import('@/components/ExpenseManagerPanel').then((m) => ({ default: m.ExpenseManagerPanel })),
);

type PeriodKind = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';

function getPeriodRange(kind: PeriodKind, customFrom: string, customTo: string) {
  const now = new Date();
  if (kind === 'today') {
    const s = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { pFrom: s.toISOString(), pTo: now.toISOString() };
  }
  if (kind === 'week') {
    const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { pFrom: s.toISOString(), pTo: now.toISOString() };
  }
  if (kind === 'month') {
    const s = new Date(now.getFullYear(), now.getMonth(), 1);
    return { pFrom: s.toISOString(), pTo: now.toISOString() };
  }
  if (kind === 'year') {
    const s = new Date(now.getFullYear(), 0, 1);
    return { pFrom: s.toISOString(), pTo: now.toISOString() };
  }
  if (kind === 'custom') {
    const fromIso = customFrom ? new Date(customFrom + 'T00:00:00').toISOString() : null;
    const toIso = customTo ? new Date(customTo + 'T23:59:59').toISOString() : null;
    return { pFrom: fromIso, pTo: toIso };
  }
  return { pFrom: null, pTo: null };
}

export const AnalyticsPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { isOwner } = useAuth();

  const [period, setPeriod] = useState<PeriodKind>('month');
  const [customFrom, setCustomFrom] = useState(() => getDhakaTodayStr());
  const [customTo, setCustomTo] = useState(() => getDhakaTodayStr());
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null);

  const { pFrom, pTo } = useMemo(
    () => getPeriodRange(period, customFrom, customTo),
    [customFrom, customTo, period],
  );

  const {
    data: sales,
    isLoading: salesLoading,
    isError: salesError,
    error: salesErrObj,
    refetch: refetchSales,
  } = useSalesSummary(pFrom, pTo);
  const { data: profit, isLoading: profitLoading } = useProfitSummary(pFrom, pTo);
  const { data: ownerSettings } = useOwnerSettings();

  const trackedExpensesTotal = useMemo(() => {
    if (!isOwner) return 0;
    const filtered = filterExpensesByRange(ownerSettings?.expense?.entries, pFrom, pTo);
    return filtered.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }, [isOwner, ownerSettings, pFrom, pTo]);

  const adjustedTotalExpense = (profit?.total_expense || 0) + trackedExpensesTotal;
  const adjustedNetProfit = (profit?.net_profit || 0) - trackedExpensesTotal;

  const maxDailyRev = useMemo(() => {
    const arr = sales?.daily_series || [];
    return Math.max(1, ...arr.map((d) => Number(d.revenue) || 0));
  }, [sales]);

  return (
    <div className="space-y-3 pb-4">
      {!isOwner && (
        <div className="glass-panel rounded-2xl px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-soft)]">
          <Lock className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
          <span>
            {lang === 'bn'
              ? 'পার্সোনাল অ্যানালিটিক্স — শুধু আপনার নিজের তৈরি অর্ডার ও বিক্রির হিসাব দেখানো হচ্ছে'
              : 'Personal Analytics — showing orders and sales created by you only'}
          </span>
        </div>
      )}

      {/* Period Selector */}
      <div className="glass-panel rounded-3xl p-3 space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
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
              type="button"
              onClick={() => setPeriod(k)}
              className={`px-3 py-1.5 rounded-full border text-xs font-bold whitespace-nowrap cursor-pointer tactile transition-all ${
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

      {/* Staff & Owner Sales Analytics */}
      {salesLoading ? (
        <div className="h-44 rounded-3xl glass-card animate-pulse" />
      ) : salesError || !sales ? (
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
      ) : (
        <>
          {/* KPI Grid */}
          <section className="glass-panel rounded-3xl p-3.5 space-y-3">
            <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
              {t('sales_analytics')}
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-2xl glass-sub">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {t('total_revenue')}
                </div>
                <div className="text-lg font-extrabold text-[var(--primary)] tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.revenue)}
                </div>
              </div>

              <div className="p-3 rounded-2xl glass-sub">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {t('total_orders')}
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
              </div>

              <div className="p-3 rounded-2xl glass-sub">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {t('advance_collected')}
                </div>
                <div className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.advance_collected)}
                </div>
              </div>

              <div className="p-3 rounded-2xl glass-sub">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {t('outstanding_due')}
                </div>
                <div className="text-lg font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.outstanding_due)}
                </div>
              </div>
            </div>

            {/* Organized Status Breakdown & Dhaka Zone Summary */}
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[11px] font-bold tabular-nums">
                {ORDER_STATUSES.map((st) => {
                  const countMap: Record<string, number> = {
                    order_placed: sales.totals.placed_orders ?? sales.totals.pending_orders ?? 0,
                    order_confirmed: sales.totals.confirmed_orders ?? 0,
                    order_shipped: sales.totals.shipped_orders ?? 0,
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
                    <div
                      key={st.value}
                      className={`px-2.5 py-2 rounded-2xl border flex items-center justify-between gap-2 ${st.pillClass}`}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${st.dotClass}`} />
                        <span className="truncate">{lang === 'bn' ? st.labelBn : st.labelEn}</span>
                      </span>
                      <span className="font-extrabold shrink-0">{count}</span>
                    </div>
                  );
                })}
              </div>

              <div className="px-3 py-2 rounded-2xl glass-sub flex items-center justify-between text-[11px] font-bold text-[var(--text-soft)] tabular-nums">
                <span>{t('inside_short')}: <strong className="text-[var(--text)]">{sales.totals.inside_count}</strong></span>
                <span>{t('outside_short')}: <strong className="text-[var(--text)]">{sales.totals.outside_count}</strong></span>
              </div>
            </div>
          </section>

          {/* Staff Performance Table */}
          <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
            <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
              {t('staff_sales')}
            </h2>

            {!isOwner && (
              <div className="text-[11px] text-[var(--text-soft)] glass-sub rounded-xl px-3 py-1.5">
                {lang === 'bn'
                  ? 'শুধু আপনার নিজের বিক্রির হিসাব দেখানো হচ্ছে'
                  : 'Showing your own sales only'}
              </div>
            )}

            {sales.by_staff.length === 0 ? (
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
                    {sales.by_staff.map((row, idx) => (
                      <tr key={row.staff_id || idx}>
                        <td className="py-2 pr-2 font-bold text-[var(--text)]">
                          {row.staff_name || 'System'}
                        </td>
                        <td className="py-2 px-2 text-right font-semibold">{row.total_orders}</td>
                        <td className="py-2 px-2 text-right text-emerald-600 dark:text-emerald-400">
                          {row.delivered_orders}
                        </td>
                        <td className="py-2 px-2 text-right text-red-600 dark:text-red-400">
                          {row.cancelled_orders}
                        </td>
                        <td className="py-2 pl-2 text-right font-extrabold text-[var(--primary)]">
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
            <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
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
                        onClick={() => setExpandedProduct(open ? null : prod.name)}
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

                      {open && prod.breakdown?.length > 0 && (
                        <div className="px-3 pb-3 pt-1 border-t border-dashed border-[var(--border-subtle)] space-y-1">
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
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Source Breakdown with Official Full-Color SVGs */}
          <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
            <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
              {t('source_sales')}
            </h2>
            {sales.by_source.length === 0 ? (
              <div className="text-xs text-[var(--text-soft)] py-2">{t('no_orders')}</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {sales.by_source.map((src) => (
                  <div
                    key={src.source}
                    className="p-2.5 rounded-2xl glass-sub flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text)]">
                      <SourceIcon source={src.source} className="w-4 h-4" />
                      <span>{getSourceLabel(src.source, lang)}</span>
                    </span>
                    <div className="text-right text-xs tabular-nums">
                      <span className="font-bold text-[var(--text)] mr-2">
                        {src.total_orders}
                      </span>
                      <span className="font-extrabold text-[var(--primary)]">
                        {fmtBDT(src.revenue)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Daily Sales Bar Chart */}
          {sales.daily_series?.length > 0 && (
            <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
              <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
                {t('daily_sales_chart')}
              </h2>
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {sales.daily_series.slice(0, 14).map((dayRow) => {
                  const pct = Math.max(
                    4,
                    Math.round(((Number(dayRow.revenue) || 0) / maxDailyRev) * 100),
                  );
                  return (
                    <div key={dayRow.day} className="space-y-0.5 text-[11px] tabular-nums">
                      <div className="flex justify-between font-semibold">
                        <span className="text-[var(--text-soft)]">
                          {formatDateShort(dayRow.day, lang)} ({dayRow.total_orders})
                        </span>
                        <span className="font-bold text-[var(--text)]">
                          {fmtBDT(dayRow.revenue)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full glass-sub overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--primary)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* OWNER-ONLY Profit & Loss Section */}
      {isOwner && (
        <section className="glass-panel border-2 border-[var(--primary)]/25 rounded-3xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-extrabold text-[var(--primary)] uppercase tracking-wider flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{t('profit_loss_owner')}</span>
            </h2>
          </div>

          <p className="text-[11px] font-medium text-[var(--text-soft)] glass-sub px-3 py-1.5 rounded-xl">
            {t('profit_formula')}
          </p>

          {profitLoading || !profit ? (
            <div className="h-32 rounded-2xl glass-sub animate-pulse" />
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-2xl glass-sub">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('total_revenue')}</div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.revenue)}
                  </div>
                </div>
                <div className="p-2.5 rounded-2xl glass-sub">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('cogs')}</div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.cogs)}
                  </div>
                </div>
                <div className="p-2.5 rounded-2xl glass-sub">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('courier_cost')}</div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.courier_cost)}
                  </div>
                </div>
                <div className="p-2.5 rounded-2xl glass-sub">
                  <div className="text-[11px] text-[var(--text-soft)]">
                    {t('ad_cost')} ({profit.period_days}d)
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.ad_cost)}
                  </div>
                </div>
                <div className="p-2.5 rounded-2xl glass-sub">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('wage_cost')}</div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.wage_cost)}
                  </div>
                </div>
                <div className="p-2.5 rounded-2xl glass-sub">
                  <div className="text-[11px] text-[var(--text-soft)]">
                    {lang === 'bn' ? 'অন্যান্য ও কাস্টম খরচ' : 'Tracked Expenses'}
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(trackedExpensesTotal)}
                  </div>
                </div>
                <div className="p-2.5 rounded-2xl glass-sub col-span-2 sm:col-span-3">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('total_expenses')}</div>
                  <div className="text-sm font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                    {fmtBDT(adjustedTotalExpense)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-2xl glass-sub">
                  <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                    {t('net_income')}
                  </div>
                  <div className="text-base font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.net_income)}
                  </div>
                </div>

                <div
                  className={`p-3 rounded-2xl border flex items-center justify-between ${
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
                </div>
              </div>

              <div className="pt-3 border-t border-dashed border-[var(--border-subtle)]">
                <Suspense fallback={null}>
                  <ExpenseManagerPanel pFrom={pFrom} pTo={pTo} compact />
                </Suspense>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};

export default AnalyticsPage;
