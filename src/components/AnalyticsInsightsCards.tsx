import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  Minus,
  TrendingUp,
} from 'lucide-react';
import {
  computeDistrictReturnRates,
  computePeriodGrowth,
  computeProductNetProfitRanking,
  getPreviousPeriodRange,
  summarizeOrdersPeriod,
} from '@/lib/analyticsInsights';
import { fmtBDT } from '@/lib/format';
import type { Order, ProductCost } from '@/types';

interface AnalyticsInsightsCardsProps {
  lang: 'bn' | 'en';
  pFrom: string | null;
  pTo: string | null;
  rangedOrders: Order[];
  allOrders: Order[];
  productCosts: ProductCost[];
  canViewProfit: boolean;
}

function DeltaTag({
  value,
  suffix = '%',
  isBn,
}: {
  value: number | null;
  suffix?: string;
  isBn: boolean;
}) {
  if (value === null) {
    return (
      <span className="text-[10.5px] font-semibold text-[var(--text-muted)]">
        {isBn ? 'তুলনা নেই' : 'No baseline'}
      </span>
    );
  }
  if (value === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[var(--text-soft)] tabular-nums">
        <Minus className="w-3 h-3" />
        <span>0{suffix}</span>
      </span>
    );
  }
  const positive = value > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-extrabold tabular-nums ${
        positive
          ? 'text-emerald-700 dark:text-emerald-300'
          : 'text-rose-600 dark:text-rose-400'
      }`}
    >
      {positive ? (
        <ArrowUpRight className="w-3.5 h-3.5" />
      ) : (
        <ArrowDownRight className="w-3.5 h-3.5" />
      )}
      <span>
        {positive ? '+' : ''}
        {value}
        {suffix}
      </span>
    </span>
  );
}

export const AnalyticsInsightsCards: React.FC<AnalyticsInsightsCardsProps> = ({
  lang,
  pFrom,
  pTo,
  rangedOrders,
  allOrders,
  productCosts,
  canViewProfit,
}) => {
  const isBn = lang === 'bn';

  const growth = useMemo(() => {
    const prevRange = getPreviousPeriodRange(pFrom, pTo);
    if (!prevRange) return null;
    const prevFromMs = Date.parse(prevRange.prevFrom);
    const prevToMs = Date.parse(prevRange.prevTo);
    const prevOrders = allOrders.filter((o) => {
      if (!o || o.deleted_at) return false;
      const ms = Date.parse(o.created_at || '');
      return Number.isFinite(ms) && ms >= prevFromMs && ms <= prevToMs;
    });
    const currentSnap = summarizeOrdersPeriod(rangedOrders, canViewProfit ? productCosts : []);
    const previousSnap = summarizeOrdersPeriod(prevOrders, canViewProfit ? productCosts : []);
    return computePeriodGrowth(currentSnap, previousSnap);
  }, [allOrders, canViewProfit, pFrom, pTo, productCosts, rangedOrders]);

  const districtReturns = useMemo(
    () => computeDistrictReturnRates(rangedOrders, 1).slice(0, 8),
    [rangedOrders],
  );

  const profitRanking = useMemo(
    () => (canViewProfit ? computeProductNetProfitRanking(rangedOrders, productCosts).slice(0, 8) : []),
    [canViewProfit, productCosts, rangedOrders],
  );

  if (!growth && districtReturns.length === 0 && profitRanking.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {/* Previous Period Growth Comparison */}
      {growth && (
        <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold text-[var(--text)] flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-[var(--primary)]" />
              <span>
                {isBn ? 'পূর্ববর্তী সময়ের সাথে গ্রোথ তুলনা' : 'Growth vs Previous Period'}
              </span>
            </h2>
            <span className="text-[10.5px] text-[var(--text-muted)]">
              {isBn ? 'সমান সময়কাল' : 'Same span'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-2xl glass-sub space-y-1">
              <div className="text-[10.5px] font-semibold text-[var(--text-soft)]">
                {isBn ? 'বিক্রি' : 'Revenue'}
              </div>
              <div className="text-[14px] font-extrabold tabular-nums text-[var(--text)]">
                {fmtBDT(growth.revenue.current)}
              </div>
              <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                <span className="truncate">{fmtBDT(growth.revenue.previous)}</span>
                <DeltaTag value={growth.revenue.deltaPct} isBn={isBn} />
              </div>
            </div>

            <div className="p-2.5 rounded-2xl glass-sub space-y-1">
              <div className="text-[10.5px] font-semibold text-[var(--text-soft)]">
                {isBn ? 'অর্ডার' : 'Orders'}
              </div>
              <div className="text-[14px] font-extrabold tabular-nums text-[var(--text)]">
                {growth.orders.current}
              </div>
              <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                <span>{growth.orders.previous}</span>
                <DeltaTag value={growth.orders.deltaPct} isBn={isBn} />
              </div>
            </div>

            <div className="p-2.5 rounded-2xl glass-sub space-y-1">
              <div className="text-[10.5px] font-semibold text-[var(--text-soft)]">
                {isBn ? 'ডেলিভারি হার' : 'Delivery Rate'}
              </div>
              <div className="text-[14px] font-extrabold tabular-nums text-[var(--text)]">
                {growth.deliveryRate.current}%
              </div>
              <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                <span>{growth.deliveryRate.previous}%</span>
                <DeltaTag value={growth.deliveryRate.deltaPct} suffix="pt" isBn={isBn} />
              </div>
            </div>

            {growth.netProfit && (
              <div className="p-2.5 rounded-2xl glass-sub space-y-1">
                <div className="text-[10.5px] font-semibold text-[var(--text-soft)]">
                  {isBn ? 'আনু. নিট লাভ' : 'Est. Profit'}
                </div>
                <div className="text-[14px] font-extrabold tabular-nums text-[var(--text)]">
                  {fmtBDT(growth.netProfit.current)}
                </div>
                <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                  <span className="truncate">{fmtBDT(growth.netProfit.previous)}</span>
                  <DeltaTag value={growth.netProfit.deltaPct} isBn={isBn} />
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* District-Wise Return / Cancel Rate Chart */}
      {districtReturns.length > 0 && (
        <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold text-[var(--text)] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
              <span>
                {isBn ? 'জেলাভিত্তিক রিটার্ন ও ক্যানসেল হার' : 'Return & Cancel Rate by District'}
              </span>
            </h2>
            <span className="text-[10.5px] text-[var(--text-muted)]">
              {isBn ? 'বেশি থেকে কম' : 'Highest first'}
            </span>
          </div>

          <div className="space-y-2">
            {districtReturns.map((row) => (
              <div key={row.district} className="space-y-1 text-[11.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--text)] truncate">
                    {isBn ? row.districtBn : row.district}
                    <span className="font-normal text-[var(--text-muted)] ml-1.5 text-[10.5px] tabular-nums">
                      {row.problemOrders}/{row.totalOrders}
                    </span>
                  </span>
                  <span className="font-extrabold text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
                    {row.returnRatePct}%
                    <span className="font-medium text-[var(--text-muted)] ml-1 text-[10px]">
                      · {fmtBDT(row.lostAmount)}
                    </span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      row.returnRatePct >= 40
                        ? 'bg-rose-500'
                        : row.returnRatePct >= 20
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                    }`}
                    style={{ width: `${Math.max(4, Math.min(100, row.returnRatePct))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Top Products by Estimated Net Profit */}
      {canViewProfit && profitRanking.length > 0 && (
        <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold text-[var(--text)] flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>
                {isBn ? 'প্রোডাক্টভিত্তিক নিট লাভ র‍্যাংকিং' : 'Top Products by Net Profit'}
              </span>
            </h2>
            <span className="text-[10.5px] text-[var(--text-muted)]">
              {isBn ? 'ক্রয়মূল্য বাদে আনুমানিক' : 'Est. rev minus COGS'}
            </span>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {profitRanking.map((row, idx) => (
              <div
                key={row.productKey}
                className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-[var(--surface-2)] text-[11px] font-extrabold text-[var(--text-soft)] flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--text)] truncate">{row.name}</div>
                    <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums truncate">
                      {row.qtySold} {isBn ? 'পিস' : 'pcs'} · {isBn ? 'বিক্রি' : 'Rev'} {fmtBDT(row.revenue)}
                      {row.hasCostData
                        ? ` · ${isBn ? 'কেনা' : 'COGS'} ${fmtBDT(row.estimatedCogs)}`
                        : isBn ? ' · ক্রয়মূল্য নেই' : ' · no cost set'}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0 tabular-nums">
                  <div
                    className={`font-extrabold ${
                      row.netProfit >= 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {fmtBDT(row.netProfit)}
                  </div>
                  <div className="text-[10px] font-semibold text-[var(--text-muted)]">
                    {row.hasCostData ? `${row.marginPct}% ${isBn ? 'মার্জিন' : 'margin'}` : isBn ? 'মোট বিক্রি' : 'gross'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
