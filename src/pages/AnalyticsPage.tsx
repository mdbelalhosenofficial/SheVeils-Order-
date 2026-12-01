import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Lock,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { useProfitSummary, useSalesSummary } from '@/hooks/useAppData';
import { fmtBDT, formatDateShort } from '@/lib/format';
import { SourceLabelInline } from '@/components/SourceBadge';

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
  const [customFrom, setCustomFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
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
  // Owner-only hook (never runs for staff accounts)
  const { data: profit, isLoading: profitLoading } = useProfitSummary(pFrom, pTo);

  const maxDailyRev = useMemo(() => {
    const arr = sales?.daily_series || [];
    return Math.max(1, ...arr.map((d) => Number(d.revenue) || 0));
  }, [sales]);

  return (
    <div className="space-y-3 pb-4">
      {/* Period Selector */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3 space-y-2.5">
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
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border cursor-pointer ${
                period === k
                  ? 'bg-[#0866FF] border-[#0866FF] text-white'
                  : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--text-soft)]'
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
              className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs font-semibold text-[var(--text)]"
            />
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs font-semibold text-[var(--text)]"
            />
          </div>
        )}
      </div>

      {/* Staff & Owner Sales Analytics */}
      {salesLoading ? (
        <div className="h-44 rounded-2xl bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
      ) : salesError || !sales ? (
        <div className="bg-[var(--surface)] border border-red-500/30 rounded-2xl p-6 text-center space-y-2.5">
          <div className="text-sm font-bold text-[var(--danger)]">
            {lang === 'bn' ? 'অ্যানালিটিক্স লোড করতে সমস্যা হয়েছে' : 'Failed to load analytics'}
          </div>
          <div className="text-xs text-[var(--text-soft)] break-words">
            {(salesErrObj as Error)?.message || t('error_generic')}
          </div>
          <button
            type="button"
            onClick={() => refetchSales()}
            className="px-4 py-2 rounded-xl bg-[#0866FF] text-white text-xs font-bold cursor-pointer"
          >
            {t('retry')}
          </button>
        </div>
      ) : (
        <>
          {/* KPI Grid */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-3">
            <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
              {t('sales_analytics')}
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {t('total_revenue')}
                </div>
                <div className="text-lg font-extrabold text-[var(--primary)] tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.revenue)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {t('total_orders')}
                </div>
                <div className="text-lg font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                  {sales.totals.total_orders}
                </div>
                <div className="text-[10.5px] text-[var(--text-soft)] tabular-nums">
                  {t('st_cancelled')}: {sales.totals.cancelled_orders}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {t('advance_collected')}
                </div>
                <div className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.advance_collected)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                  {t('outstanding_due')}
                </div>
                <div className="text-lg font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                  {fmtBDT(sales.totals.outstanding_due)}
                </div>
              </div>
            </div>

            {/* Status & Dhaka Split Chips */}
            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold tabular-nums">
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300">
                {t('st_pending')}: {sales.totals.pending_orders}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300">
                {t('st_confirmed')}: {sales.totals.confirmed_orders}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                {t('st_delivered')}: {sales.totals.delivered_orders}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-soft)]">
                {t('inside_short')}: {sales.totals.inside_count} · {t('outside_short')}:{' '}
                {sales.totals.outside_count}
              </span>
            </div>
          </section>

          {/* Staff Performance Table */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
              {t('staff_sales')}
            </h2>

            {!sales.is_owner && !sales.team_sales_visible && (
              <div className="text-[11px] text-[var(--text-soft)] bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-3 py-1.5">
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
                    <tr className="text-left text-[var(--text-soft)] border-b border-[var(--border)]">
                      <th className="py-2 pr-2 font-semibold">{t('name_label')}</th>
                      <th className="py-2 px-2 text-right font-semibold">{t('all_orders')}</th>
                      <th className="py-2 px-2 text-right font-semibold">{t('st_delivered')}</th>
                      <th className="py-2 px-2 text-right font-semibold">{t('st_cancelled')}</th>
                      <th className="py-2 pl-2 text-right font-semibold">{t('total_revenue')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)] tabular-nums">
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

          {/* Product-Wise Ranked Sales with Variant + Size Drilldown */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
              {t('product_sales')}
            </h2>

            {sales.by_product.length === 0 ? (
              <div className="text-xs text-[var(--text-soft)] py-2">{t('no_orders')}</div>
            ) : (
              <div className="space-y-2">
                {sales.by_product.map((prod) => {
                  const open = expandedProduct === prod.name;
                  return (
                    <div
                      key={prod.name}
                      className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedProduct(open ? null : prod.name)}
                        className="w-full p-3 flex items-center justify-between gap-2 text-left cursor-pointer"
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
                        <div className="px-3 pb-3 pt-1 border-t border-dashed border-[var(--border)] space-y-1">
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

          {/* Source Breakdown */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
              {t('source_sales')}
            </h2>
            {sales.by_source.length === 0 ? (
              <div className="text-xs text-[var(--text-soft)] py-2">{t('no_orders')}</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {sales.by_source.map((src) => (
                  <div
                    key={src.source}
                    className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-between gap-2"
                  >
                    <SourceLabelInline source={src.source} lang={lang} />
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
            <section className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5">
              <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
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
                      <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0866FF]"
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
        <section className="bg-[var(--surface)] border-2 border-[#0866FF]/25 rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold text-[var(--primary)] uppercase tracking-wide flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{t('profit_loss_owner')}</span>
            </h2>
          </div>

          <p className="text-[11px] font-medium text-[var(--text-soft)] bg-[var(--surface-2)] px-3 py-1.5 rounded-lg border border-[var(--border)]">
            {t('profit_formula')}
          </p>

          {profitLoading || !profit ? (
            <div className="h-32 rounded-xl bg-[var(--surface-2)] animate-pulse" />
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('total_revenue')}</div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.revenue)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('cogs')}</div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.cogs)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('courier_cost')}</div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.courier_cost)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-soft)]">
                    {t('ad_cost')} ({profit.period_days}d)
                  </div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.ad_cost)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('wage_cost')}</div>
                  <div className="text-sm font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.wage_cost)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                  <div className="text-[11px] text-[var(--text-soft)]">{t('total_expenses')}</div>
                  <div className="text-sm font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                    {fmtBDT(profit.total_expense)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                  <div className="text-[11px] font-semibold text-[var(--text-soft)]">
                    {t('net_income')}
                  </div>
                  <div className="text-base font-extrabold text-[var(--text)] tabular-nums mt-0.5">
                    {fmtBDT(profit.net_income)}
                  </div>
                </div>

                <div
                  className={`p-3 rounded-xl border flex items-center justify-between ${
                    profit.net_profit >= 0
                      ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-500/12 border-red-500/40 text-red-700 dark:text-red-300'
                  }`}
                >
                  <div>
                    <div className="text-[11px] font-bold">{t('net_profit')}</div>
                    <div className="text-xl font-extrabold tabular-nums mt-0.5">
                      {fmtBDT(profit.net_profit)}
                    </div>
                  </div>
                  {profit.net_profit >= 0 ? (
                    <TrendingUp className="w-6 h-6 shrink-0" />
                  ) : (
                    <TrendingDown className="w-6 h-6 shrink-0" />
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};

export default AnalyticsPage;
