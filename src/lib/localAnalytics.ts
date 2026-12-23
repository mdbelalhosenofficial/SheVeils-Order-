import type {
  AppSettings,
  Order,
  OrderSource,
  OwnerSettings,
  PendingOrderPayload,
  ProductCost,
  ProfitSummary,
  SalesSummary,
  StaffMember,
} from '@/types';
import { getDhakaTodayStr, getPaymentBreakdown } from './format';
import { isExcludedFromRevenueStatus, normalizeOrderStatus } from './orderStatus';
import { pendingPayloadToOptimisticOrder } from './offlineQueue';

function toDhakaDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const dhakaMs = d.getTime() + 6 * 60 * 60 * 1000;
  return new Date(dhakaMs).toISOString().slice(0, 10);
}

function getEffectiveOrderRevenue(o: Order): number {
  const st = normalizeOrderStatus(o.status);
  if (isExcludedFromRevenueStatus(st)) return 0;
  const total = Math.max(0, Number(o.total) || 0);
  if (st === 'partly_delivered') {
    const paid = getPaymentBreakdown(o).totalPaid;
    return Math.min(total, Math.max(0, paid));
  }
  return total;
}

export function mergeOrdersWithPendingQueue(
  cachedOrders: Order[],
  pendingOrders: PendingOrderPayload[],
  userId: string,
  canViewAll: boolean,
): Order[] {
  const byId = new Map<string, Order>();
  const clientIds = new Set<string>();

  for (const o of cachedOrders) {
    if (!o || o.deleted_at) continue;
    if (!canViewAll && o.created_by !== userId) continue;
    byId.set(o.id, o);
    if (o.client_id) clientIds.add(o.client_id);
  }

  for (const p of pendingOrders) {
    if (p.client_id && clientIds.has(p.client_id)) continue;
    const opt = pendingPayloadToOptimisticOrder(p);
    if (!canViewAll && opt.created_by && opt.created_by !== userId) continue;
    if (!byId.has(opt.id)) {
      byId.set(opt.id, opt);
    }
  }

  return Array.from(byId.values());
}

export function filterOrdersByDateRange(
  orders: Order[],
  pFrom: string | null,
  pTo: string | null,
): Order[] {
  const fromMs = pFrom ? new Date(pFrom).getTime() : null;
  const toMs = pTo ? new Date(pTo).getTime() : null;
  return orders.filter((o) => {
    if (!o || o.deleted_at) return false;
    const ms = new Date(o.created_at).getTime();
    if (Number.isNaN(ms)) return false;
    if (fromMs !== null && !Number.isNaN(fromMs) && ms < fromMs) return false;
    if (toMs !== null && !Number.isNaN(toMs) && ms > toMs) return false;
    return true;
  });
}

export function computeLocalSalesSummary(params: {
  orders: Order[];
  pendingOrders?: PendingOrderPayload[];
  pFrom: string | null;
  pTo: string | null;
  userId: string;
  isOwner: boolean;
  teamSalesVisible?: boolean;
  canViewTeamSales?: boolean;
  canViewAllOrders?: boolean;
  staffList?: StaffMember[];
}): SalesSummary {
  const {
    orders,
    pendingOrders = [],
    pFrom,
    pTo,
    userId,
    isOwner,
    teamSalesVisible = false,
    canViewTeamSales = false,
    canViewAllOrders,
    staffList = [],
  } = params;

  const staffMap = new Map<string, string>();
  for (const s of staffList) {
    if (s.id && s.name) staffMap.set(s.id, s.name);
  }

  const combined = mergeOrdersWithPendingQueue(
    orders,
    pendingOrders,
    userId,
    canViewAllOrders ?? isOwner,
  );
  const ranged = filterOrdersByDateRange(combined, pFrom, pTo);

  let totalOrders = 0;
  let placedOrders = 0;
  let confirmedOrders = 0;
  let shippedOrders = 0;
  let partlyDeliveredOrders = 0;
  let deliveredOrders = 0;
  let completedOrders = 0;
  let cancelledOrders = 0;
  let returnedOrders = 0;
  let onHoldOrders = 0;
  let paymentOnprocessOrders = 0;
  let paymentFailedOrders = 0;

  let revenue = 0;
  let advanceCollected = 0;
  let outstandingDue = 0;
  let cancelledAmount = 0;
  let returnedAmount = 0;
  let insideCount = 0;
  let outsideCount = 0;

  const staffBuckets = new Map<
    string,
    {
      staff_id: string | null;
      staff_name: string;
      total_orders: number;
      confirmed_orders: number;
      delivered_orders: number;
      cancelled_orders: number;
      cancelled_amount: number;
      revenue: number;
    }
  >();

  const productBuckets = new Map<
    string,
    {
      name: string;
      total_qty: number;
      total_revenue: number;
      breakdownMap: Map<string, { variant: string; size: string; qty: number; revenue: number }>;
    }
  >();

  const sourceBuckets = new Map<
    OrderSource,
    {
      source: OrderSource;
      total_orders: number;
      cancelled_orders: number;
      cancelled_amount: number;
      revenue: number;
    }
  >();

  const dailyBuckets = new Map<
    string,
    {
      day: string;
      total_orders: number;
      cancelled_orders: number;
      cancelled_amount: number;
      revenue: number;
      inside_count: number;
      outside_count: number;
    }
  >();

  for (const o of ranged) {
    const st = normalizeOrderStatus(o.status);
    const excluded = isExcludedFromRevenueStatus(st);
    const total = Number(o.total) || 0;
    const effectiveRev = getEffectiveOrderRevenue(o);
    const payBd = getPaymentBreakdown(o);

    if (st === 'order_placed') placedOrders++;
    else if (st === 'order_confirmed') confirmedOrders++;
    else if (st === 'order_shipped') shippedOrders++;
    else if (st === 'partly_delivered') partlyDeliveredOrders++;
    else if (st === 'order_delivered') deliveredOrders++;
    else if (st === 'order_completed') completedOrders++;
    else if (st === 'order_cancelled') {
      cancelledOrders++;
      cancelledAmount += total;
    } else if (st === 'order_returned') {
      returnedOrders++;
      returnedAmount += total;
    } else if (st === 'on_hold') onHoldOrders++;
    else if (st === 'payment_onprocess') paymentOnprocessOrders++;
    else if (st === 'payment_failed') paymentFailedOrders++;

    if (!excluded) {
      totalOrders++;
      revenue += effectiveRev;
      advanceCollected += payBd.totalPaid;
      outstandingDue += st === 'partly_delivered' ? 0 : payBd.dueAmount;
      if (o.location === 'inside') insideCount++;
      else if (o.location === 'outside') outsideCount++;
    }

    // Staff aggregation
    const sid = o.created_by || null;
    const sKey = sid || '__unassigned__';
    const sName =
      o.created_by_name || (sid ? staffMap.get(sid) : '') || 'Unassigned';
    const curStaff = staffBuckets.get(sKey) || {
      staff_id: sid,
      staff_name: sName,
      total_orders: 0,
      confirmed_orders: 0,
      delivered_orders: 0,
      cancelled_orders: 0,
      cancelled_amount: 0,
      revenue: 0,
    };
    if (!excluded) {
      curStaff.total_orders++;
      curStaff.revenue += effectiveRev;
    }
    if (
      st === 'order_confirmed' ||
      st === 'order_shipped' ||
      st === 'partly_delivered' ||
      st === 'order_delivered' ||
      st === 'order_completed'
    ) {
      curStaff.confirmed_orders++;
    }
    if (st === 'order_delivered' || st === 'order_completed') {
      curStaff.delivered_orders++;
    }
    if (excluded) {
      curStaff.cancelled_orders++;
      curStaff.cancelled_amount += total;
    }
    staffBuckets.set(sKey, curStaff);

    // Product aggregation (active orders, kind === 'new')
    if (!excluded) {
      for (const it of o.items || []) {
        if (it.kind === 'return') continue;
        const prodName = (it.name || 'Item').trim();
        const qty = Math.max(1, Number(it.qty) || 1);
        const rawSub = Number(it.subtotal);
        const sub =
          Number.isFinite(rawSub) && rawSub > 0
            ? rawSub
            : (Number(it.unit_price) || 0) * qty;
        const variant = String(it.variant || '');
        const size = String(it.size || '');

        let pBucket = productBuckets.get(prodName);
        if (!pBucket) {
          pBucket = {
            name: prodName,
            total_qty: 0,
            total_revenue: 0,
            breakdownMap: new Map(),
          };
          productBuckets.set(prodName, pBucket);
        }
        pBucket.total_qty += qty;
        pBucket.total_revenue += sub;

        const bKey = `${variant}::${size}`;
        const curB = pBucket.breakdownMap.get(bKey) || {
          variant,
          size,
          qty: 0,
          revenue: 0,
        };
        curB.qty += qty;
        curB.revenue += sub;
        pBucket.breakdownMap.set(bKey, curB);
      }
    }

    // Source aggregation
    const src = (o.source || 'other') as OrderSource;
    const curSrc = sourceBuckets.get(src) || {
      source: src,
      total_orders: 0,
      cancelled_orders: 0,
      cancelled_amount: 0,
      revenue: 0,
    };
    if (!excluded) {
      curSrc.total_orders++;
      curSrc.revenue += effectiveRev;
    } else {
      curSrc.cancelled_orders++;
      curSrc.cancelled_amount += total;
    }
    sourceBuckets.set(src, curSrc);

    // Daily series (Asia/Dhaka)
    const dayKey = toDhakaDateKey(o.created_at);
    const curDay = dailyBuckets.get(dayKey) || {
      day: dayKey,
      total_orders: 0,
      cancelled_orders: 0,
      cancelled_amount: 0,
      revenue: 0,
      inside_count: 0,
      outside_count: 0,
    };
    if (!excluded) {
      curDay.total_orders++;
      curDay.revenue += effectiveRev;
      if (o.location === 'inside') curDay.inside_count++;
      else if (o.location === 'outside') curDay.outside_count++;
    } else {
      curDay.cancelled_orders++;
      curDay.cancelled_amount += total;
    }
    dailyBuckets.set(dayKey, curDay);
  }

  const round2 = (v: number) => Math.round(v * 100) / 100;

  return {
    team_sales_visible: Boolean(canViewTeamSales || (isOwner && teamSalesVisible)),
    is_owner: isOwner,
    totals: {
      total_orders: totalOrders,
      pending_orders: placedOrders,
      placed_orders: placedOrders,
      confirmed_orders: confirmedOrders,
      shipped_orders: shippedOrders,
      partly_delivered_orders: partlyDeliveredOrders,
      delivered_orders: deliveredOrders,
      completed_orders: completedOrders,
      cancelled_orders: cancelledOrders,
      cancelled_amount: round2(cancelledAmount),
      returned_orders: returnedOrders,
      returned_amount: round2(returnedAmount),
      on_hold_orders: onHoldOrders,
      payment_onprocess_orders: paymentOnprocessOrders,
      payment_failed_orders: paymentFailedOrders,
      revenue: round2(revenue),
      advance_collected: round2(advanceCollected),
      outstanding_due: round2(outstandingDue),
      inside_count: insideCount,
      outside_count: outsideCount,
    },
    by_staff: Array.from(staffBuckets.values())
      .map((s) => ({
        ...s,
        cancelled_amount: round2(s.cancelled_amount),
        revenue: round2(s.revenue),
      }))
      .sort((a, b) => b.revenue - a.revenue),
    by_product: Array.from(productBuckets.values())
      .map((p) => ({
        name: p.name,
        total_qty: p.total_qty,
        total_revenue: round2(p.total_revenue),
        breakdown: Array.from(p.breakdownMap.values())
          .map((b) => ({ ...b, revenue: round2(b.revenue) }))
          .sort((a, b) => b.qty - a.qty),
      }))
      .sort((a, b) => b.total_qty - a.total_qty),
    by_source: Array.from(sourceBuckets.values())
      .map((s) => ({
        ...s,
        cancelled_amount: round2(s.cancelled_amount),
        revenue: round2(s.revenue),
      }))
      .sort((a, b) => b.total_orders - a.total_orders),
    daily_series: Array.from(dailyBuckets.values())
      .map((d) => ({
        ...d,
        cancelled_amount: round2(d.cancelled_amount),
        revenue: round2(d.revenue),
      }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}

function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const [y, m, d] = ymd.split('-').map((n) => Number(n) || 1);
  return { y, m, d };
}

function diffDaysInclusive(startYmd: string, endYmd: string): number {
  const s = parseYmd(startYmd);
  const e = parseYmd(endYmd);
  const sMs = Date.UTC(s.y, s.m - 1, s.d);
  const eMs = Date.UTC(e.y, e.m - 1, e.d);
  return Math.max(1, Math.round((eMs - sMs) / 86_400_000) + 1);
}

export function computeProratedWages(
  wages: Array<{ monthly: number }>,
  startYmd: string,
  endYmd: string,
): number {
  const s = parseYmd(startYmd);
  const e = parseYmd(endYmd);
  const startUtc = Date.UTC(s.y, s.m - 1, s.d);
  const endUtc = Date.UTC(e.y, e.m - 1, e.d);
  let total = 0;

  for (const w of wages) {
    const monthly = Math.max(0, Number(w.monthly) || 0);
    if (monthly === 0) continue;

    let cy = s.y;
    let cm = s.m;
    while (cy < e.y || (cy === e.y && cm <= e.m)) {
      const daysInMonth = new Date(Date.UTC(cy, cm, 0)).getUTCDate();
      const monthStartUtc = Date.UTC(cy, cm - 1, 1);
      const monthEndUtc = Date.UTC(cy, cm - 1, daysInMonth);
      const covFrom = Math.max(startUtc, monthStartUtc);
      const covTo = Math.min(endUtc, monthEndUtc);
      const covDays = covTo >= covFrom ? Math.round((covTo - covFrom) / 86_400_000) + 1 : 0;
      total += (monthly * covDays) / daysInMonth;

      cm++;
      if (cm > 12) {
        cm = 1;
        cy++;
      }
    }
  }

  return Math.round(total * 100) / 100;
}

export function computeLocalProfitSummary(params: {
  orders: Order[];
  pendingOrders?: PendingOrderPayload[];
  pFrom: string | null;
  pTo: string | null;
  userId: string;
  isOwner?: boolean;
  ownerSettings?: OwnerSettings | null;
  settings?: AppSettings | null;
  productCosts?: ProductCost[];
}): ProfitSummary {
  const {
    orders,
    pendingOrders = [],
    pFrom,
    pTo,
    userId,
    isOwner = true,
    ownerSettings,
    settings,
    productCosts = [],
  } = params;

  const combined = mergeOrdersWithPendingQueue(orders, pendingOrders, userId, isOwner);
  const ranged = filterOrdersByDateRange(combined, pFrom, pTo);

  const endDate = pTo ? toDhakaDateKey(pTo) : getDhakaTodayStr();
  let startDate: string;
  if (pFrom) {
    startDate = toDhakaDateKey(pFrom);
  } else {
    const days = combined
      .filter((o) => !o.deleted_at)
      .map((o) => toDhakaDateKey(o.created_at))
      .sort();
    startDate = days[0] || endDate;
  }
  if (startDate > endDate) startDate = endDate;

  const periodDays = diffDaysInclusive(startDate, endDate);
  const expenseCfg = ownerSettings?.expense || { adDailyUsd: 10, usdRate: 150, wages: [], entries: [] };
  const adDaily =
    Math.max(0, Number(expenseCfg.adDailyUsd) || 0) *
    Math.max(0, Number(expenseCfg.usdRate) || 0);
  const adCost = Math.round(adDaily * periodDays * 100) / 100;

  const wages = Array.isArray(expenseCfg.wages) ? expenseCfg.wages : [];
  const wageCost = computeProratedWages(wages, startDate, endDate);

  // Include custom expense entries matching SQL profit_summary
  const entries = Array.isArray(expenseCfg.entries) ? expenseCfg.entries : [];
  const entryByDay = new Map<string, number>();
  let entriesCostRaw = 0;
  for (const entry of entries) {
    const dt = typeof entry?.date === 'string' ? entry.date.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
    const amt = Math.max(0, Number(entry?.amount) || 0);
    if (amt <= 0) continue;
    entryByDay.set(dt, (entryByDay.get(dt) || 0) + amt);
    if (dt >= startDate && dt <= endDate) {
      entriesCostRaw += amt;
    }
  }
  const entriesCost = Math.round(entriesCostRaw * 100) / 100;
  const operatingCost = Math.round((adCost + wageCost + entriesCost) * 100) / 100;

  const costMap = new Map<string, number>();
  for (const pc of productCosts) {
    if (pc.product_id) costMap.set(pc.product_id, Math.max(0, Number(pc.cost) || 0));
  }

  const rawInside = settings?.delivery?.inside;
  const rawOutside = settings?.delivery?.outside;
  const insideCost = Math.max(0, rawInside !== undefined && rawInside !== null ? Number(rawInside) : 80);
  const outsideCost = Math.max(0, rawOutside !== undefined && rawOutside !== null ? Number(rawOutside) : 120);

  let revenue = 0;
  let cogs = 0;
  let courierCost = 0;

  const dailyMap = new Map<
    string,
    {
      day: string;
      revenue: number;
      cogs: number;
      courier_cost: number;
    }
  >();

  for (const o of ranged) {
    const st = normalizeOrderStatus(o.status);
    // Cancelled orders are excluded completely; returned orders still incur courier_cost (matching SQL)
    if (st === 'order_cancelled') continue;

    const orderCourier = o.location === 'inside' ? insideCost : outsideCost;
    const excludedFromSales = st === 'order_returned';
    const fullTotal = Math.max(0, Number(o.total) || 0);
    const rev = excludedFromSales ? 0 : getEffectiveOrderRevenue(o);

    let fullCogs = 0;
    if (!excludedFromSales) {
      for (const it of o.items || []) {
        if (it.kind === 'return') continue;
        const unitCost = it.product_id ? costMap.get(it.product_id) || 0 : 0;
        fullCogs += unitCost * Math.max(1, Number(it.qty) || 1);
      }
    }
    const orderCogs =
      st === 'partly_delivered'
        ? fullTotal > 0
          ? fullCogs * (rev / fullTotal)
          : 0
        : fullCogs;

    revenue += rev;
    cogs += orderCogs;
    courierCost += orderCourier;

    const dayKey = toDhakaDateKey(o.created_at);
    const cur = dailyMap.get(dayKey) || {
      day: dayKey,
      revenue: 0,
      cogs: 0,
      courier_cost: 0,
    };
    cur.revenue += rev;
    cur.cogs += orderCogs;
    cur.courier_cost += orderCourier;
    dailyMap.set(dayKey, cur);
  }

  const totalExpense = Math.round((cogs + courierCost + operatingCost) * 100) / 100;
  const netIncome = Math.round((revenue - cogs - courierCost) * 100) / 100;
  const netProfit = Math.round((revenue - totalExpense) * 100) / 100;

  const dailySeries = Array.from(dailyMap.values())
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((d) => {
      const dayWage = computeProratedWages(wages, d.day, d.day);
      const dayEntries = entryByDay.get(d.day) || 0;
      const dayOpCost = Math.round((adDaily + dayWage + dayEntries) * 100) / 100;
      return {
        day: d.day,
        revenue: Math.round(d.revenue * 100) / 100,
        cogs: Math.round(d.cogs * 100) / 100,
        courier_cost: Math.round(d.courier_cost * 100) / 100,
        operating_cost: dayOpCost,
        net_profit: Math.round((d.revenue - d.cogs - d.courier_cost - dayOpCost) * 100) / 100,
      };
    });

  return {
    period_days: periodDays,
    start_date: startDate,
    end_date: endDate,
    revenue: Math.round(revenue * 100) / 100,
    cogs: Math.round(cogs * 100) / 100,
    courier_cost: Math.round(courierCost * 100) / 100,
    ad_cost: adCost,
    wage_cost: wageCost,
    operating_cost: operatingCost,
    total_expense: totalExpense,
    net_income: netIncome,
    net_profit: netProfit,
    daily_series: dailySeries,
  };
}
