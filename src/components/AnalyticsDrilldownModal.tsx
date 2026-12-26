import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  Calendar,
  ChevronRight,
  Clock,
  Compass,
  MapPin,
  Package,
  Search,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Order,
  OrderSource,
  OrderStatus,
  OwnerSettings,
  ProductCost,
  ProfitSummary,
  SalesSummary,
} from '@/types';
import type { Lang } from '@/i18n';
import type { AdGuideCard } from '@/lib/adGuide';
import { filterAndSortOrdersBySearch } from '@/lib/orderSearch';
import {
  filterExpensesByRange,
  fmtBDT,
  formatDateShort,
  formatTimeShort,
  getPaymentBreakdown,
} from '@/lib/format';
import {
  getOrderStatusLabel,
  getOrderStatusMeta,
  isExcludedFromRevenueStatus,
  normalizeOrderStatus,
} from '@/lib/orderStatus';
import { SourceIcon, getSourceLabel } from './SourceBadge';
import { triggerHaptic } from '@/lib/haptics';
import { computeProratedWages } from '@/lib/localAnalytics';

export type AnalyticsDrilldownTarget =
  | { kind: 'kpi'; metric: 'revenue' | 'orders' | 'advance' | 'due' }
  | { kind: 'status'; status: OrderStatus; count: number }
  | { kind: 'zone'; zone: 'inside' | 'outside' | 'all' }
  | { kind: 'staff'; staffId: string | null; staffName: string }
  | { kind: 'product'; productName: string }
  | { kind: 'source'; source: OrderSource }
  | { kind: 'day'; day: string }
  | { kind: 'ad_guide'; cardId: AdGuideCard['id'] }
  | {
      kind: 'profit';
      metric:
        | 'revenue'
        | 'cogs'
        | 'courier_cost'
        | 'ad_cost'
        | 'wage_cost'
        | 'tracked_expenses'
        | 'total_expenses'
        | 'net_income'
        | 'net_profit';
    };

interface AnalyticsDrilldownModalProps {
  target: AnalyticsDrilldownTarget | null;
  onClose: () => void;
  onOpenOrder: (order: Order) => void;
  lang: Lang;
  periodLabel: string;
  pFrom: string | null;
  pTo: string | null;
  sales: SalesSummary;
  profit?: ProfitSummary | null;
  orders: Order[];
  ownerSettings?: OwnerSettings | null;
  settings?: AppSettings | null;
  productCosts?: ProductCost[];
  isOwner: boolean;
}

const METHOD_LABELS: Record<string, string> = {
  bkash: 'bKash',
  nagad: 'Nagad',
  rocket: 'Rocket',
  bank: 'Bank',
  cash: 'Cash',
  cod: 'COD',
};

function getDhakaDayStr(iso: string): string {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const dhaka = new Date(ms + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 10);
}

function getDhakaHour(iso: string): number | null {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return null;
  return new Date(ms + 6 * 60 * 60 * 1000).getUTCHours();
}

export const AnalyticsDrilldownModal: React.FC<AnalyticsDrilldownModalProps> = ({
  target,
  onClose,
  onOpenOrder,
  lang,
  periodLabel,
  pFrom,
  pTo,
  sales,
  profit,
  orders,
  ownerSettings,
  settings,
  productCosts = [],
  isOwner,
}) => {
  if (typeof document === 'undefined' || !target) return null;

  return createPortal(
    <DrilldownSheet
      target={target}
      onClose={onClose}
      onOpenOrder={onOpenOrder}
      lang={lang}
      periodLabel={periodLabel}
      pFrom={pFrom}
      pTo={pTo}
      sales={sales}
      profit={profit}
      orders={orders}
      ownerSettings={ownerSettings}
      settings={settings}
      productCosts={productCosts}
      isOwner={isOwner}
    />,
    document.body,
  );
};

const DrilldownSheet: React.FC<
  Omit<AnalyticsDrilldownModalProps, 'target'> & { target: AnalyticsDrilldownTarget }
> = ({
  target,
  onClose,
  onOpenOrder,
  lang,
  periodLabel,
  pFrom,
  pTo,
  sales,
  profit,
  orders,
  ownerSettings,
  settings,
  productCosts = [],
  isOwner,
}) => {
  const isBn = lang === 'bn';
  const [showAllOrders, setShowAllOrders] = useState(false);
  const [orderQuery, setOrderQuery] = useState('');

  useEffect(() => {
    setShowAllOrders(false);
    setOrderQuery('');
  }, [target]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const costMap = useMemo(
    () => new Map(productCosts.map((c) => [c.product_id, Number(c.cost) || 0])),
    [productCosts],
  );

  const trackedEntries = useMemo(
    () => (isOwner ? filterExpensesByRange(ownerSettings?.expense?.entries, pFrom, pTo) : []),
    [isOwner, ownerSettings?.expense?.entries, pFrom, pTo],
  );
  const trackedTotal = useMemo(
    () => trackedEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0),
    [trackedEntries],
  );

  // Build view data depending on tapped section
  const model = useMemo(() => {
    const totalOrdersAll = Math.max(1, sales.totals.total_orders || orders.length);
    const activeOrders = orders.filter((o) => !isExcludedFromRevenueStatus(o.status));

    const stats: Array<{ label: string; value: string; tone?: 'primary' | 'success' | 'warn' | 'danger' }> = [];
    const breakdownRows: Array<{ label: string; sub?: string; value: string; pct?: number }> = [];
    let note = '';
    let matchingOrders: Order[] = [];
    let title = '';
    let subtitle = periodLabel;
    let HeaderIcon: React.ComponentType<{ className?: string }> = BarChart3;

    if (target.kind === 'kpi') {
      if (target.metric === 'revenue') {
        HeaderIcon = TrendingUp;
        title = isBn ? 'মোট বিক্রির বিস্তারিত' : 'Revenue Breakdown';
        const totalCollected = sales.totals.advance_collected || 0;
        const due = sales.totals.outstanding_due || 0;
        const rawAdvPaid = activeOrders.reduce((s, o) => s + getPaymentBreakdown(o).advancePaid, 0);
        const rawCodCol = activeOrders.reduce((s, o) => s + getPaymentBreakdown(o).codCollected, 0);
        const rawSum = rawAdvPaid + rawCodCol;
        const codCollected =
          rawSum > 0 ? Math.round((totalCollected * rawCodCol) / rawSum) : 0;
        const advPaid = Math.max(0, totalCollected - codCollected);
        const aov = activeOrders.length > 0 ? Math.round(sales.totals.revenue / activeOrders.length) : 0;
        stats.push(
          { label: isBn ? 'মোট বিক্রি' : 'Total Revenue', value: fmtBDT(sales.totals.revenue), tone: 'primary' },
          { label: isBn ? 'গড় অর্ডার (AOV)' : 'Avg Order', value: fmtBDT(aov) },
          { label: isBn ? 'মোট আদায় (অগ্রিম + COD)' : 'Total Collected', value: fmtBDT(totalCollected), tone: 'success' },
          { label: isBn ? 'বকেয়া (Due)' : 'Outstanding Due', value: fmtBDT(due), tone: 'warn' },
        );
        const revDenom = Math.max(1, sales.totals.revenue);
        breakdownRows.push(
          { label: isBn ? 'অগ্রিম আদায়' : 'Advance Paid', value: fmtBDT(advPaid), pct: Math.round((advPaid / revDenom) * 100) },
          { label: isBn ? 'ডেলিভারিতে COD আদায়' : 'COD Collected', value: fmtBDT(codCollected), pct: Math.round((codCollected / revDenom) * 100) },
          { label: isBn ? 'বকেয়া পাওনা' : 'Remaining Due', value: fmtBDT(due), pct: Math.round((due / revDenom) * 100) },
        );
        matchingOrders = [...activeOrders].sort((a, b) => Number(b.total) - Number(a.total));
      } else if (target.metric === 'orders') {
        HeaderIcon = Package;
        title = isBn ? 'মোট অর্ডার বিশ্লেষণ' : 'Orders Breakdown';
        const activeCnt = sales.totals.total_orders || 0;
        const cancelled = sales.totals.cancelled_orders || 0;
        const returned = sales.totals.returned_orders || 0;
        const cancelledAmt =
          sales.totals.cancelled_amount ??
          orders
            .filter((o) => normalizeOrderStatus(o.status) === 'order_cancelled')
            .reduce((s, o) => s + (Number(o.total) || 0), 0);
        const allPlacedTotal = activeCnt + cancelled + returned;
        const cancelPct = allPlacedTotal > 0 ? Math.round((cancelled / allPlacedTotal) * 100) : 0;
        stats.push(
          { label: isBn ? 'সক্রিয় অর্ডার' : 'Active Orders', value: String(activeCnt), tone: 'success' },
          { label: isBn ? 'সর্বমোট (ক্যানসেলসহ)' : 'All Incl. Cancel', value: String(allPlacedTotal) },
          {
            label: isBn ? 'ক্যানসেল' : 'Cancelled',
            value: `${cancelled} (${cancelPct}%) · ${fmtBDT(cancelledAmt)}`,
            tone: 'danger',
          },
          { label: isBn ? 'এক্সচেঞ্জ' : 'Exchange', value: String(activeOrders.filter((o) => o.is_exchange).length) },
        );
        const zoneDenom = Math.max(1, (sales.totals.inside_count || 0) + (sales.totals.outside_count || 0));
        breakdownRows.push(
          {
            label: isBn ? 'ঢাকার ভেতরে (সক্রিয়)' : 'Inside Dhaka (Active)',
            value: String(sales.totals.inside_count || 0),
            pct: Math.round(((sales.totals.inside_count || 0) / zoneDenom) * 100),
          },
          {
            label: isBn ? 'ঢাকার বাইরে (সক্রিয়)' : 'Outside Dhaka (Active)',
            value: String(sales.totals.outside_count || 0),
            pct: Math.round(((sales.totals.outside_count || 0) / zoneDenom) * 100),
          },
        );
        matchingOrders = orders;
      } else if (target.metric === 'advance') {
        HeaderIcon = Wallet;
        title = isBn ? 'অগ্রিম আদায়ের বিস্তারিত' : 'Advance Collected Breakdown';
        const advOrders = activeOrders.filter((o) => getPaymentBreakdown(o).totalPaid > 0);
        const byMethod = new Map<string, { amount: number; count: number }>();
        for (const o of advOrders) {
          const bd = getPaymentBreakdown(o);
          const m = (o.advance_method || 'cod').toLowerCase();
          const cur = byMethod.get(m) || { amount: 0, count: 0 };
          byMethod.set(m, { amount: cur.amount + bd.totalPaid, count: cur.count + 1 });
        }
        stats.push(
          { label: isBn ? 'মোট আদায়' : 'Total Collected', value: fmtBDT(sales.totals.advance_collected), tone: 'success' },
          { label: isBn ? 'পরিশোধিত অর্ডার' : 'Paid Orders', value: String(advOrders.length) },
        );
        const denom = Math.max(1, sales.totals.advance_collected);
        for (const [m, val] of Array.from(byMethod.entries()).sort((a, b) => b[1].amount - a[1].amount)) {
          breakdownRows.push({
            label: METHOD_LABELS[m] || m.toUpperCase(),
            sub: `${val.count} ${isBn ? 'টি অর্ডার' : 'orders'}`,
            value: fmtBDT(val.amount),
            pct: Math.round((val.amount / denom) * 100),
          });
        }
        matchingOrders = advOrders.sort(
          (a, b) => getPaymentBreakdown(b).totalPaid - getPaymentBreakdown(a).totalPaid,
        );
      } else {
        HeaderIcon = Wallet;
        title = isBn ? 'বকেয়া পাওনার তালিকা' : 'Outstanding Due Breakdown';
        const dueOrders = activeOrders.filter((o) => getPaymentBreakdown(o).dueAmount > 0);
        const deliveredDue = dueOrders.filter(
          (o) => normalizeOrderStatus(o.status) === 'order_delivered',
        );
        const deliveredDueSum = deliveredDue.reduce((s, o) => s + getPaymentBreakdown(o).dueAmount, 0);
        stats.push(
          { label: isBn ? 'মোট বকেয়া' : 'Total Due', value: fmtBDT(sales.totals.outstanding_due), tone: 'warn' },
          { label: isBn ? 'বকেয়া অর্ডার' : 'Due Orders', value: String(dueOrders.length) },
          { label: isBn ? 'ডেলিভারির পরও বকেয়া' : 'Delivered & Unsettled', value: `${deliveredDue.length} (${fmtBDT(deliveredDueSum)})`, tone: 'danger' },
        );
        note = isBn
          ? 'নিচের যেকোনো অর্ডারে ট্যাপ করে সরাসরি পেমেন্ট সেটেল করতে পারবেন।'
          : 'Tap any order below to collect or settle its COD balance.';
        matchingOrders = dueOrders.sort(
          (a, b) => getPaymentBreakdown(b).dueAmount - getPaymentBreakdown(a).dueAmount,
        );
      }
    } else if (target.kind === 'status') {
      HeaderIcon = Package;
      const stLabel = getOrderStatusLabel(target.status, lang);
      title = isBn ? `স্ট্যাটাস: ${stLabel}` : `Status: ${stLabel}`;
      matchingOrders = orders.filter((o) => normalizeOrderStatus(o.status) === target.status);
      const valSum = matchingOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
      const allCountInclCancel =
        (sales.totals.total_orders || 0) +
        (sales.totals.cancelled_orders || 0) +
        (sales.totals.returned_orders || 0);
      const pct = Math.round(((target.count || matchingOrders.length) / Math.max(1, allCountInclCancel || orders.length)) * 100);
      const isCancelledOrReturned = isExcludedFromRevenueStatus(target.status);

      if (isCancelledOrReturned) {
        const prePaidSum = matchingOrders.reduce((s, o) => s + getPaymentBreakdown(o).totalPaid, 0);
        stats.push(
          { label: isBn ? 'অর্ডার সংখ্যা' : 'Count', value: `${matchingOrders.length} (${pct}%)`, tone: 'danger' },
          {
            label: target.status === 'order_cancelled'
              ? (isBn ? 'ক্যানসেল মূল্য' : 'Cancelled Value')
              : (isBn ? 'রিটার্ন মূল্য' : 'Returned Value'),
            value: fmtBDT(valSum),
            tone: 'danger',
          },
        );
        if (prePaidSum > 0) {
          stats.push({
            label: isBn ? 'পূর্ব-আদায়কৃত' : 'Pre-Paid Before Cancel',
            value: fmtBDT(prePaidSum),
            tone: 'warn',
          });
        }
        note = isBn
          ? 'এই অর্ডারগুলো মোট বিক্রি, বকেয়া এবং লাভ-ক্ষতির হিসাবে যুক্ত হয়নি।'
          : 'These orders are excluded from active revenue, due, and profit calculations.';
      } else {
        const dueSum = matchingOrders.reduce((s, o) => s + getPaymentBreakdown(o).dueAmount, 0);
        stats.push(
          { label: isBn ? 'অর্ডার সংখ্যা' : 'Count', value: `${target.count} (${pct}%)`, tone: 'primary' },
          { label: isBn ? 'মোট মূল্য' : 'Total Value', value: fmtBDT(valSum) },
          { label: isBn ? 'বকেয়া' : 'Due', value: fmtBDT(dueSum), tone: dueSum > 0 ? 'warn' : 'success' },
        );
      }

      if (target.status === 'order_cancelled') {
        const reasonCounts = new Map<string, number>();
        for (const o of matchingOrders) {
          const r = (o.cancel_reason || (isBn ? 'কারণ উল্লেখ নেই' : 'No reason')).trim();
          reasonCounts.set(r, (reasonCounts.get(r) || 0) + 1);
        }
        const denom = Math.max(1, matchingOrders.length);
        for (const [reason, cnt] of Array.from(reasonCounts.entries()).sort((a, b) => b[1] - a[1])) {
          breakdownRows.push({
            label: reason,
            value: `${cnt} ${isBn ? 'টি' : 'orders'}`,
            pct: Math.round((cnt / denom) * 100),
          });
        }
      }
    } else if (target.kind === 'zone') {
      HeaderIcon = MapPin;
      title =
        target.zone === 'inside'
          ? isBn
            ? 'ঢাকার ভেতরের অর্ডার'
            : 'Inside Dhaka Orders'
          : target.zone === 'outside'
            ? isBn
              ? 'ঢাকার বাইরের অর্ডার'
              : 'Outside Dhaka Orders'
            : isBn
              ? 'ঢাকা বনাম বাইরে তুলনা'
              : 'Inside vs Outside Dhaka';

      const inOrders = activeOrders.filter((o) => o.location === 'inside');
      const outOrders = activeOrders.filter((o) => o.location === 'outside');
      const inRev = inOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
      const outRev = outOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
      const zoneTotal = Math.max(1, (sales.totals.inside_count || 0) + (sales.totals.outside_count || 0));

      stats.push(
        {
          label: isBn ? 'ঢাকার ভেতরে' : 'Inside Dhaka',
          value: `${sales.totals.inside_count || inOrders.length} (${fmtBDT(inRev)})`,
          tone: 'primary',
        },
        {
          label: isBn ? 'ঢাকার বাইরে' : 'Outside Dhaka',
          value: `${sales.totals.outside_count || outOrders.length} (${fmtBDT(outRev)})`,
        },
      );
      breakdownRows.push(
        {
          label: isBn ? 'ঢাকার ভেতরে শেয়ার' : 'Inside Dhaka Share',
          sub: isBn ? `গড় বিল ${fmtBDT(inOrders.length ? Math.round(inRev / inOrders.length) : 0)}` : `AOV ${fmtBDT(inOrders.length ? Math.round(inRev / inOrders.length) : 0)}`,
          value: `${sales.totals.inside_count || inOrders.length}`,
          pct: Math.round(((sales.totals.inside_count || 0) / zoneTotal) * 100),
        },
        {
          label: isBn ? 'ঢাকার বাইরে শেয়ার' : 'Outside Dhaka Share',
          sub: isBn ? `গড় বিল ${fmtBDT(outOrders.length ? Math.round(outRev / outOrders.length) : 0)}` : `AOV ${fmtBDT(outOrders.length ? Math.round(outRev / outOrders.length) : 0)}`,
          value: `${sales.totals.outside_count || outOrders.length}`,
          pct: Math.round(((sales.totals.outside_count || 0) / zoneTotal) * 100),
        },
      );
      matchingOrders =
        target.zone === 'all'
          ? orders
          : orders.filter((o) => o.location === target.zone);
    } else if (target.kind === 'staff') {
      HeaderIcon = User;
      title = target.staffName || 'System';
      const row = sales.by_staff.find(
        (s) => (s.staff_id || null) === target.staffId && (s.staff_name || 'System') === title,
      );
      matchingOrders = orders.filter((o) =>
        target.staffId ? o.created_by === target.staffId : !o.created_by,
      );
      const totalOrd = row?.total_orders ?? matchingOrders.filter((o) => !isExcludedFromRevenueStatus(o.status)).length;
      const deliveredOrd = row?.delivered_orders ?? 0;
      const cancelledOrd = row?.cancelled_orders ?? matchingOrders.filter((o) => isExcludedFromRevenueStatus(o.status)).length;
      const cancelledAmt =
        row?.cancelled_amount ??
        matchingOrders
          .filter((o) => isExcludedFromRevenueStatus(o.status))
          .reduce((s, o) => s + (Number(o.total) || 0), 0);
      const rev = row?.revenue ?? matchingOrders.filter((o) => !isExcludedFromRevenueStatus(o.status)).reduce((s, o) => s + Number(o.total || 0), 0);
      const adv = matchingOrders.filter((o) => !isExcludedFromRevenueStatus(o.status)).reduce((s, o) => s + getPaymentBreakdown(o).totalPaid, 0);
      const due = matchingOrders.filter((o) => !isExcludedFromRevenueStatus(o.status)).reduce((s, o) => s + getPaymentBreakdown(o).dueAmount, 0);
      const staffPlaced = totalOrd + cancelledOrd;
      const cancelRate = staffPlaced > 0 ? Math.round((cancelledOrd / staffPlaced) * 100) : 0;

      stats.push(
        { label: isBn ? 'মোট বিক্রি' : 'Revenue', value: fmtBDT(rev), tone: 'primary' },
        { label: isBn ? 'সক্রিয় / ডেলিভার্ড' : 'Active / Deliv', value: `${totalOrd} / ${deliveredOrd}`, tone: 'success' },
        {
          label: isBn ? 'ক্যানসেল' : 'Cancelled',
          value: cancelledAmt > 0 ? `${cancelledOrd} (${cancelRate}%) · ${fmtBDT(cancelledAmt)}` : `${cancelledOrd} (${cancelRate}%)`,
          tone: cancelRate >= 20 ? 'danger' : undefined,
        },
        { label: isBn ? 'আদায় / বকেয়া' : 'Paid / Due', value: `${fmtBDT(adv)} / ${fmtBDT(due)}`, tone: 'warn' },
      );

      // Top products handled by this staff
      const prodCounts = new Map<string, { qty: number; rev: number }>();
      for (const o of matchingOrders) {
        if (isExcludedFromRevenueStatus(o.status)) continue;
        for (const it of o.items || []) {
          if (it.kind === 'return') continue;
          const cur = prodCounts.get(it.name) || { qty: 0, rev: 0 };
          prodCounts.set(it.name, {
            qty: cur.qty + (Number(it.qty) || 0),
            rev: cur.rev + (Number(it.subtotal) || Number(it.unit_price) * Number(it.qty) || 0),
          });
        }
      }
      const maxQ = Math.max(1, ...Array.from(prodCounts.values()).map((v) => v.qty));
      for (const [pName, val] of Array.from(prodCounts.entries()).sort((a, b) => b[1].qty - a[1].qty).slice(0, 5)) {
        breakdownRows.push({
          label: pName,
          sub: `${val.qty} ${isBn ? 'পিস' : 'pcs'}`,
          value: fmtBDT(val.rev),
          pct: Math.round((val.qty / maxQ) * 100),
        });
      }
    } else if (target.kind === 'product') {
      HeaderIcon = Package;
      title = target.productName;
      const pRow = sales.by_product.find((p) => p.name === target.productName);
      matchingOrders = orders.filter((o) =>
        (o.items || []).some((it) => it.kind !== 'return' && it.name === target.productName),
      );
      const totalQty = pRow?.total_qty ?? 0;
      const totalRev = pRow?.total_revenue ?? 0;
      stats.push(
        { label: isBn ? 'মোট পিস' : 'Total Qty', value: `${totalQty} ${isBn ? 'পিস' : 'pcs'}`, tone: 'primary' },
        { label: isBn ? 'মোট বিক্রি' : 'Revenue', value: fmtBDT(totalRev), tone: 'success' },
        { label: isBn ? 'মোট অর্ডার' : 'Matching Orders', value: String(matchingOrders.length) },
      );
      const denom = Math.max(1, totalQty);
      for (const b of [...(pRow?.breakdown || [])].sort((a, b) => b.qty - a.qty)) {
        breakdownRows.push({
          label: `${b.variant ? `${b.variant} · ` : ''}${isBn ? 'সাইজ' : 'Size'} ${b.size}`,
          sub: `${b.qty} ${isBn ? 'পিস' : 'pcs'}`,
          value: fmtBDT(b.revenue),
          pct: Math.round((b.qty / denom) * 100),
        });
      }
    } else if (target.kind === 'source') {
      HeaderIcon = Compass;
      const srcLabel = getSourceLabel(target.source, lang);
      title = isBn ? `সোর্স: ${srcLabel}` : `Source: ${srcLabel}`;
      const srcRow = sales.by_source.find((s) => s.source === target.source);
      matchingOrders = orders.filter((o) => o.source === target.source);
      const activeCnt = srcRow?.total_orders ?? matchingOrders.filter((o) => !isExcludedFromRevenueStatus(o.status)).length;
      const canc = srcRow?.cancelled_orders ?? matchingOrders.filter((o) => isExcludedFromRevenueStatus(o.status)).length;
      const cancAmt =
        srcRow?.cancelled_amount ??
        matchingOrders
          .filter((o) => isExcludedFromRevenueStatus(o.status))
          .reduce((s, o) => s + (Number(o.total) || 0), 0);
      const rev = srcRow?.revenue ?? 0;
      const srcPlacedTotal = activeCnt + canc;
      const share = Math.round((activeCnt / totalOrdersAll) * 100);
      const cancelRate = srcPlacedTotal > 0 ? Math.round((canc / srcPlacedTotal) * 100) : 0;
      stats.push(
        { label: isBn ? 'সক্রিয় অর্ডার' : 'Active Orders', value: `${activeCnt} (${share}%)`, tone: 'primary' },
        { label: isBn ? 'মোট বিক্রি' : 'Revenue', value: fmtBDT(rev), tone: 'success' },
        { label: isBn ? 'গড় অর্ডার' : 'Avg Order', value: fmtBDT(activeCnt > 0 ? Math.round(rev / activeCnt) : 0) },
        {
          label: isBn ? 'ক্যানসেল' : 'Cancelled',
          value: cancAmt > 0 ? `${canc} (${cancelRate}%) · ${fmtBDT(cancAmt)}` : `${canc} (${cancelRate}%)`,
          tone: cancelRate >= 20 ? 'danger' : undefined,
        },
      );
    } else if (target.kind === 'day') {
      HeaderIcon = Calendar;
      const dayLabel = formatDateShort(target.day, lang);
      title = isBn ? `${dayLabel}-এর বিস্তারিত` : `Daily Breakdown: ${dayLabel}`;
      subtitle = target.day;
      const dayRow = sales.daily_series?.find((d) => d.day === target.day);
      matchingOrders = orders.filter((o) => getDhakaDayStr(o.created_at) === target.day);
      const dayActive = matchingOrders.filter((o) => !isExcludedFromRevenueStatus(o.status));
      const dayExcluded = matchingOrders.filter((o) => isExcludedFromRevenueStatus(o.status));
      const dayAdv = dayActive.reduce((s, o) => s + getPaymentBreakdown(o).totalPaid, 0);
      const dayDue = dayActive.reduce((s, o) => s + getPaymentBreakdown(o).dueAmount, 0);
      const dayRev = dayRow?.revenue ?? dayActive.reduce((s, o) => s + Number(o.total || 0), 0);
      const dayTotalOrd = dayRow?.total_orders ?? dayActive.length;
      const dayCancelOrd = dayRow?.cancelled_orders ?? dayExcluded.length;
      const dayCancelAmt =
        dayRow?.cancelled_amount ??
        dayExcluded.reduce((s, o) => s + (Number(o.total) || 0), 0);
      stats.push(
        { label: isBn ? 'সক্রিয় অর্ডার' : 'Active Orders', value: String(dayTotalOrd) },
        { label: isBn ? 'বিক্রি' : 'Revenue', value: fmtBDT(dayRev), tone: 'primary' },
        { label: isBn ? 'মোট আদায়' : 'Collected', value: fmtBDT(dayAdv), tone: 'success' },
        { label: isBn ? 'বকেয়া' : 'Due', value: fmtBDT(dayDue), tone: dayDue > 0 ? 'warn' : undefined },
      );
      breakdownRows.push(
        {
          label: isBn ? 'ঢাকার ভেতরে (সক্রিয়)' : 'Inside Dhaka (Active)',
          value: String(dayRow?.inside_count ?? dayActive.filter((o) => o.location === 'inside').length),
        },
        {
          label: isBn ? 'ঢাকার বাইরে (সক্রিয়)' : 'Outside Dhaka (Active)',
          value: String(dayRow?.outside_count ?? dayActive.filter((o) => o.location === 'outside').length),
        },
        {
          label: isBn ? 'ক্যানসেল / রিটার্ন (বাদ)' : 'Cancelled / Returned (Excl.)',
          value: dayCancelAmt > 0 ? `${dayCancelOrd} · ${fmtBDT(dayCancelAmt)}` : String(dayCancelOrd),
        },
      );
    } else if (target.kind === 'ad_guide') {
      HeaderIcon = Compass;
      if (target.cardId === 'product') {
        title = isBn ? 'প্রোডাক্ট অনুযায়ী বুস্ট বিশ্লেষণ' : 'Product Ad Demand Details';
        const maxR = Math.max(1, ...sales.by_product.map((p) => p.total_revenue));
        for (const p of sales.by_product.slice(0, 8)) {
          breakdownRows.push({
            label: p.name,
            sub: `${p.total_qty} ${isBn ? 'পিস' : 'pcs'}`,
            value: fmtBDT(p.total_revenue),
            pct: Math.round((p.total_revenue / maxR) * 100),
          });
        }
        note = isBn
          ? 'সবচেয়ে বেশি চাহিদা ও বিক্রি হওয়া উপরের ১–২টি প্রোডাক্ট দিয়ে মেইন অ্যাড চালান।'
          : 'Lead your primary video or carousel ad with the top 1–2 products above.';
      } else if (target.cardId === 'platform') {
        title = isBn ? 'প্ল্যাটফর্ম পারফরম্যান্স তুলনা' : 'Channel Comparison for Ads';
        for (const s of [...sales.by_source].sort((a, b) => b.revenue - a.revenue)) {
          const totalSrc = s.total_orders + s.cancelled_orders;
          const share = Math.round((s.total_orders / totalOrdersAll) * 100);
          const cancelR = totalSrc > 0 ? Math.round((s.cancelled_orders / totalSrc) * 100) : 0;
          breakdownRows.push({
            label: getSourceLabel(s.source, lang),
            sub: `${s.total_orders} ${isBn ? 'অর্ডার' : 'orders'} · ${isBn ? 'ক্যানসেল' : 'Cancel'} ${cancelR}%`,
            value: fmtBDT(s.revenue),
            pct: share,
          });
        }
      } else if (target.cardId === 'location') {
        title = isBn ? 'লোকেশন টার্গেটিং ডাটা' : 'Geographic Targeting Data';
        const zoneTotal = Math.max(1, (sales.totals.inside_count || 0) + (sales.totals.outside_count || 0));
        const inOrders = activeOrders.filter((o) => o.location === 'inside');
        const outOrders = activeOrders.filter((o) => o.location === 'outside');
        const inRev = inOrders.reduce((s, o) => s + Number(o.total || 0), 0);
        const outRev = outOrders.reduce((s, o) => s + Number(o.total || 0), 0);
        breakdownRows.push(
          {
            label: isBn ? 'ঢাকা সিটি (ভেতরে)' : 'Inside Dhaka',
            sub: fmtBDT(inRev),
            value: `${sales.totals.inside_count || 0} ${isBn ? 'অর্ডার' : 'orders'}`,
            pct: Math.round(((sales.totals.inside_count || 0) / zoneTotal) * 100),
          },
          {
            label: isBn ? 'ঢাকার বাইরে (সারা দেশ)' : 'Outside Dhaka',
            sub: fmtBDT(outRev),
            value: `${sales.totals.outside_count || 0} ${isBn ? 'অর্ডার' : 'orders'}`,
            pct: Math.round(((sales.totals.outside_count || 0) / zoneTotal) * 100),
          },
        );
      } else if (target.cardId === 'schedule') {
        HeaderIcon = Clock;
        title = isBn ? 'সময় অনুযায়ী অর্ডারের প্রবণতা' : 'Order Time Distribution';
        const buckets = [
          { bn: 'সকাল ৮টা – দুপুর ১২টা', en: '8 AM – 12 PM', count: 0 },
          { bn: 'দুপুর ১২টা – বিকাল ৪টা', en: '12 PM – 4 PM', count: 0 },
          { bn: 'বিকাল ৪টা – রাত ৮টা', en: '4 PM – 8 PM', count: 0 },
          { bn: 'রাত ৮টা – রাত ১২টা', en: '8 PM – 12 AM', count: 0 },
          { bn: 'রাত ১২টা – সকাল ৮টা', en: '12 AM – 8 AM', count: 0 },
        ];
        for (const o of orders) {
          const h = getDhakaHour(o.created_at);
          if (h === null) continue;
          if (h >= 8 && h < 12) buckets[0].count += 1;
          else if (h >= 12 && h < 16) buckets[1].count += 1;
          else if (h >= 16 && h < 20) buckets[2].count += 1;
          else if (h >= 20 && h < 24) buckets[3].count += 1;
          else buckets[4].count += 1;
        }
        const denom = Math.max(1, orders.length);
        for (const b of buckets) {
          breakdownRows.push({
            label: isBn ? b.bn : b.en,
            value: `${b.count} ${isBn ? 'টি' : 'orders'}`,
            pct: Math.round((b.count / denom) * 100),
          });
        }
      } else {
        HeaderIcon = Wallet;
        title = isBn ? 'বাজেট ও CPA হিসাব' : 'Budget & CPA Math';
        const validCnt = Math.max(1, sales.totals.total_orders || activeOrders.length || 1);
        const aov = Math.round((sales.totals.revenue || 0) / validCnt);
        stats.push(
          { label: isBn ? 'গড় অর্ডার ভ্যালু' : 'AOV', value: fmtBDT(aov), tone: 'primary' },
          { label: isBn ? 'সক্রিয় অর্ডার' : 'Active Orders', value: String(sales.totals.total_orders || activeOrders.length) },
        );
        if (profit) {
          const gross = profit.revenue - profit.cogs - profit.courier_cost;
          const perOrderMargin = Math.max(0, Math.round(gross / validCnt));
          stats.push(
            { label: isBn ? 'অর্ডারপ্রতি মার্জিন' : 'Margin / Order', value: fmtBDT(perOrderMargin), tone: 'success' },
            { label: isBn ? 'মোট অ্যাড খরচ' : 'Ad Spend', value: fmtBDT(profit.ad_cost), tone: 'warn' },
          );
        }
        note = isBn
          ? 'ক্যানসেল রেট কম রাখতে অ্যাড কপি ও মেসেজে দাম এবং ডেলিভারি চার্জ শুরুতেই স্পষ্ট রাখুন।'
          : 'Keep prices & delivery rates clear upfront to minimize cancellations and improve ROAS.';
      }
    } else if (target.kind === 'profit' && profit) {
      HeaderIcon = profit.net_profit - trackedTotal >= 0 ? TrendingUp : TrendingDown;
      const metricTitles: Record<typeof target.metric, [string, string]> = {
        revenue: ['মোট বিক্রি (Revenue)', 'Total Revenue'],
        cogs: ['পণ্যের ক্রয়মূল্য (COGS)', 'Cost of Goods Sold'],
        courier_cost: ['কুরিয়ার খরচ', 'Courier Cost'],
        ad_cost: ['ফেসবুক অ্যাড খরচ', 'Ad Spend Breakdown'],
        wage_cost: ['স্টাফ বেতন খরচ', 'Staff Wage Breakdown'],
        tracked_expenses: ['অন্যান্য ও কাস্টম খরচ', 'Tracked Expense Entries'],
        total_expenses: ['মোট খরচ (All Expenses)', 'Total Expenses'],
        net_income: ['নেট আয় (Gross - Courier)', 'Net Income Formula'],
        net_profit: ['নিট লাভ / ক্ষতি (Net Profit)', 'Net Profit Waterfall'],
      };
      title = isBn ? metricTitles[target.metric][0] : metricTitles[target.metric][1];

      if (target.metric === 'cogs') {
        stats.push({ label: isBn ? 'মোট COGS' : 'Total COGS', value: fmtBDT(profit.cogs), tone: 'warn' });
        const itemCostRows = new Map<string, { qty: number; unitCost: number; totalCost: number }>();
        for (const o of activeOrders) {
          for (const it of o.items || []) {
            if (it.kind === 'return') continue;
            const unitCost = it.product_id ? costMap.get(it.product_id) ?? 0 : 0;
            const qty = Number(it.qty) || 0;
            const cur = itemCostRows.get(it.name) || { qty: 0, unitCost, totalCost: 0 };
            itemCostRows.set(it.name, {
              qty: cur.qty + qty,
              unitCost: unitCost || cur.unitCost,
              totalCost: cur.totalCost + unitCost * qty,
            });
          }
        }
        for (const [pName, val] of Array.from(itemCostRows.entries()).sort((a, b) => b[1].totalCost - a[1].totalCost)) {
          breakdownRows.push({
            label: pName,
            sub: `${val.qty} × ${fmtBDT(val.unitCost)}`,
            value: fmtBDT(val.totalCost),
          });
        }
      } else if (target.metric === 'courier_cost') {
        const insideCharge = settings?.delivery?.inside ?? 80;
        const outsideCharge = settings?.delivery?.outside ?? 120;
        const insideOrd = sales.totals.inside_count || 0;
        const outsideOrd = sales.totals.outside_count || 0;
        stats.push(
          { label: isBn ? 'মোট কুরিয়ার খরচ' : 'Courier Cost', value: fmtBDT(profit.courier_cost), tone: 'warn' },
          { label: isBn ? 'ঢাকা / বাইরে' : 'Inside / Out', value: `${insideOrd} / ${outsideOrd}` },
        );
        breakdownRows.push(
          {
            label: isBn ? 'ঢাকার ভেতরে ডেলিভারি' : 'Inside Dhaka Charge',
            sub: `${insideOrd} × ${fmtBDT(insideCharge)}`,
            value: fmtBDT(insideOrd * insideCharge),
          },
          {
            label: isBn ? 'ঢাকার বাইরে ডেলিভারি' : 'Outside Dhaka Charge',
            sub: `${outsideOrd} × ${fmtBDT(outsideCharge)}`,
            value: fmtBDT(outsideOrd * outsideCharge),
          },
        );
      } else if (target.metric === 'ad_cost') {
        const dailyUsd = ownerSettings?.expense?.adDailyUsd ?? 0;
        const usdRate = ownerSettings?.expense?.usdRate ?? 150;
        const days = profit.period_days || 1;
        stats.push(
          { label: isBn ? 'মোট অ্যাড খরচ' : 'Ad Cost', value: fmtBDT(profit.ad_cost), tone: 'warn' },
          { label: isBn ? 'সময়কাল' : 'Period Days', value: `${days} ${isBn ? 'দিন' : 'days'}` },
        );
        breakdownRows.push(
          { label: isBn ? 'দৈনিক বাজেট (USD)' : 'Daily Ad Budget', value: `$${dailyUsd}/day` },
          { label: isBn ? 'ডলার রেট' : 'USD Rate', value: `৳${usdRate}` },
          {
            label: isBn ? 'দৈনিক খরচ (৳)' : 'Daily Spend (BDT)',
            sub: `$${dailyUsd} × ৳${usdRate}`,
            value: fmtBDT(dailyUsd * usdRate),
          },
          {
            label: isBn ? `${days} দিনের হিসাব` : `${days}-Day Total`,
            value: fmtBDT(profit.ad_cost),
          },
        );
      } else if (target.metric === 'wage_cost') {
        const wages = ownerSettings?.expense?.wages || [];
        const days = profit.period_days || 1;
        const startYmd = profit.start_date || getDhakaDayStr(pFrom || new Date().toISOString());
        const endYmd = profit.end_date || getDhakaDayStr(pTo || new Date().toISOString());
        stats.push(
          { label: isBn ? 'মোট বেতন খরচ' : 'Wage Cost', value: fmtBDT(profit.wage_cost), tone: 'warn' },
          { label: isBn ? 'স্টাফ সংখ্যা' : 'Staff Count', value: String(wages.length) },
        );
        for (const w of wages) {
          const prorated = computeProratedWages([{ monthly: Number(w.monthly || 0) }], startYmd, endYmd);
          breakdownRows.push({
            label: w.name,
            sub: `${fmtBDT(w.monthly)}/${isBn ? 'মাস' : 'mo'} · ${days}d`,
            value: fmtBDT(prorated),
          });
        }
      } else if (target.metric === 'tracked_expenses') {
        stats.push(
          { label: isBn ? 'অন্যান্য খরচ' : 'Tracked Total', value: fmtBDT(trackedTotal), tone: 'warn' },
          { label: isBn ? 'এন্ট্রি সংখ্যা' : 'Entries', value: String(trackedEntries.length) },
        );
        for (const e of trackedEntries) {
          breakdownRows.push({
            label: e.note || e.category,
            sub: `${formatDateShort(e.date, lang)} · ${e.category}`,
            value: fmtBDT(e.amount),
          });
        }
      } else {
        const totalExp = (profit.total_expense || 0) + trackedTotal;
        const netProf = (profit.net_profit || 0) - trackedTotal;
        stats.push(
          { label: isBn ? 'মোট বিক্রি' : 'Revenue', value: fmtBDT(profit.revenue), tone: 'primary' },
          { label: isBn ? 'মোট খরচ' : 'Total Expense', value: fmtBDT(totalExp), tone: 'warn' },
          {
            label: isBn ? 'নিট লাভ' : 'Net Profit',
            value: fmtBDT(netProf),
            tone: netProf >= 0 ? 'success' : 'danger',
          },
        );
        breakdownRows.push(
          { label: isBn ? '(+) মোট বিক্রি' : '(+) Revenue', value: fmtBDT(profit.revenue) },
          { label: isBn ? '(-) পণ্যের ক্রয়মূল্য (COGS)' : '(-) COGS', value: `- ${fmtBDT(profit.cogs)}` },
          { label: isBn ? '(-) কুরিয়ার খরচ' : '(-) Courier Cost', value: `- ${fmtBDT(profit.courier_cost)}` },
          { label: isBn ? '(=) নেট আয়' : '(=) Net Income', value: fmtBDT(profit.net_income) },
          { label: isBn ? '(-) ফেসবুক অ্যাড' : '(-) Ad Spend', value: `- ${fmtBDT(profit.ad_cost)}` },
          { label: isBn ? '(-) স্টাফ বেতন' : '(-) Staff Wages', value: `- ${fmtBDT(profit.wage_cost)}` },
          { label: isBn ? '(-) অন্যান্য খরচ' : '(-) Tracked Expenses', value: `- ${fmtBDT(trackedTotal)}` },
          { label: isBn ? '(=) চূড়ান্ত নিট লাভ' : '(=) Final Net Profit', value: fmtBDT(netProf) },
        );
      }
    }

    return {
      title,
      subtitle,
      HeaderIcon,
      stats,
      breakdownRows,
      note,
      matchingOrders,
    };
  }, [
    costMap,
    isBn,
    lang,
    orders,
    periodLabel,
    profit,
    sales,
    settings?.delivery?.inside,
    settings?.delivery?.outside,
    ownerSettings?.expense?.adDailyUsd,
    ownerSettings?.expense?.usdRate,
    ownerSettings?.expense?.wages,
    target,
    trackedEntries,
    trackedTotal,
  ]);

  const filteredMatchingOrders = useMemo(() => {
    if (!orderQuery.trim()) return model.matchingOrders;
    return filterAndSortOrdersBySearch(model.matchingOrders, orderQuery);
  }, [model.matchingOrders, orderQuery]);

  const visibleOrders =
    showAllOrders || orderQuery.trim().length > 0
      ? filteredMatchingOrders
      : filteredMatchingOrders.slice(0, 15);
  const Icon = model.HeaderIcon;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl glass-modal rounded-t-3xl sm:rounded-3xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Pinned Header (stays visible while scrolling long lists) */}
        <div className="px-4 sm:px-5 pt-2.5 pb-3 border-b border-[var(--border-subtle)] shrink-0 space-y-2.5">
          <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto sm:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-[var(--text)] truncate">
                  {model.title}
                </h3>
                <p className="text-[11px] font-medium text-[var(--text-soft)] truncate">
                  {model.subtitle}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
              }}
              aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
              className="w-9 h-9 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer tactile shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-[max(24px,env(safe-area-inset-bottom))] space-y-3.5">
          {/* Summary Stat Tiles */}
          {model.stats.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {model.stats.map((st, idx) => (
                <div key={idx} className="p-2.5 rounded-2xl glass-sub">
                  <div className="text-[10.5px] font-semibold text-[var(--text-soft)] truncate">
                    {st.label}
                  </div>
                  <div
                    className={`text-sm font-extrabold tabular-nums mt-0.5 truncate ${
                      st.tone === 'primary'
                        ? 'text-[var(--primary)]'
                        : st.tone === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : st.tone === 'warn'
                            ? 'text-amber-600 dark:text-amber-400'
                            : st.tone === 'danger'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-[var(--text)]'
                    }`}
                  >
                    {st.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Contextual Breakdown Rows */}
          {model.breakdownRows.length > 0 && (
            <div className="rounded-2xl glass-sub divide-y divide-[var(--border-subtle)] overflow-hidden">
              {model.breakdownRows.map((row, idx) => (
                <div key={idx} className="px-3 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-bold text-[var(--text)] block truncate">{row.label}</span>
                      {row.sub && (
                        <span className="text-[10.5px] text-[var(--text-soft)] tabular-nums block truncate">
                          {row.sub}
                        </span>
                      )}
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="font-extrabold text-[var(--text)]">{row.value}</span>
                      {typeof row.pct === 'number' && (
                        <span className="ml-1.5 text-[10.5px] font-semibold text-[var(--text-soft)]">
                          ({row.pct}%)
                        </span>
                      )}
                    </div>
                  </div>
                  {typeof row.pct === 'number' && (
                    <div className="h-1.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--primary)]"
                        style={{ width: `${Math.max(3, Math.min(100, row.pct))}%` }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {model.note && (
            <p className="text-[11.5px] text-[var(--text-soft)] px-1 leading-relaxed">
              {model.note}
            </p>
          )}

          {/* Matching Orders List */}
          {model.matchingOrders.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5 text-[11px] font-bold text-[var(--text-soft)]">
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-[var(--primary)]" />
                  <span>
                    {isBn
                      ? `সংশ্লিষ্ট অর্ডার (${filteredMatchingOrders.length})`
                      : `Matching Orders (${filteredMatchingOrders.length})`}
                  </span>
                </span>
                <span className="text-[10.5px]">
                  {isBn ? 'ট্যাপ করে বিস্তারিত দেখুন' : 'Tap to inspect'}
                </span>
              </div>

              {model.matchingOrders.length > 5 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    inputMode="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={orderQuery}
                    onChange={(e) => setOrderQuery(e.target.value)}
                    placeholder={
                      isBn ? '#অর্ডার, নাম বা ফোন খুঁজুন...' : 'Filter #order, name or phone...'
                    }
                    className="w-full pl-8 pr-8 py-2 rounded-2xl glass-input text-xs text-[var(--text)]"
                  />
                  {orderQuery && (
                    <button
                      type="button"
                      onClick={() => setOrderQuery('')}
                      aria-label={isBn ? 'মুছুন' : 'Clear'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {visibleOrders.length === 0 ? (
                <div className="py-5 text-center text-xs text-[var(--text-soft)] rounded-2xl glass-sub">
                  {isBn ? 'এই নামে কোনো অর্ডার পাওয়া যায়নি' : 'No matching orders found'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {visibleOrders.map((ord) => {
                    const stMeta = getOrderStatusMeta(ord.status);
                    const bd = getPaymentBreakdown(ord);
                    const ordLabel =
                      ord.order_no > 0
                        ? `#${ord.order_no}`
                        : isBn
                          ? 'কিউ'
                          : 'Queued';
                    return (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          onOpenOrder(ord);
                        }}
                        className="w-full p-2.5 rounded-2xl glass-sub hover:border-[var(--primary)]/45 flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-extrabold text-[var(--text)] tabular-nums">
                              {ordLabel}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-bold leading-none ${stMeta.pillClass}`}
                            >
                              {getOrderStatusLabel(ord.status, lang)}
                            </span>
                            {ord.created_by_name && (
                              <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[var(--text-soft)] truncate max-w-[85px]">
                                <User className="w-2.5 h-2.5 text-[var(--primary)] shrink-0" />
                                <span className="truncate">{ord.created_by_name}</span>
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-soft)] truncate flex items-center gap-1.5">
                            <SourceIcon source={ord.source} className="w-3 h-3 shrink-0" />
                            <span className="font-semibold text-[var(--text)] truncate">{ord.name}</span>
                            <span>·</span>
                            <span className="tabular-nums shrink-0">
                              {formatDateShort(ord.created_at, lang)} {formatTimeShort(ord.created_at)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="text-right tabular-nums">
                            <div className="text-xs font-extrabold text-[var(--primary)]">
                              {fmtBDT(ord.total)}
                            </div>
                            {bd.dueAmount > 0 && (
                              <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                {isBn ? 'বাকি' : 'Due'} {fmtBDT(bd.dueAmount)}
                              </div>
                            )}
                          </div>
                          <ChevronRight className="w-4 h-4 text-[var(--text-soft)]" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredMatchingOrders.length > 15 && !showAllOrders && !orderQuery.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setShowAllOrders(true);
                  }}
                  className="w-full py-2 rounded-2xl glass-sub text-xs font-bold text-[var(--primary)] cursor-pointer tactile"
                >
                  {isBn
                    ? `আরো ${filteredMatchingOrders.length - 15}টি অর্ডার দেখুন`
                    : `Show ${filteredMatchingOrders.length - 15} more orders`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
