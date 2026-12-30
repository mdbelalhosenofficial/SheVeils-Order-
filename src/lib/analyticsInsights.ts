import { detectDistrictFast } from './customerCrm';
import { normalizeOrderStatus } from './orderStatus';
import type { Order, ProductCost } from '@/types';

const CANCELLED_OR_RETURNED = new Set(['order_cancelled', 'order_returned']);
const DELIVERED_STATUSES = new Set(['order_delivered', 'order_completed', 'partly_delivered']);

export interface PeriodSnapshot {
  revenue: number;
  orders: number;
  delivered: number;
  cancelled: number;
  netProfit?: number;
}

export interface PeriodGrowthMetric {
  current: number;
  previous: number;
  deltaPct: number | null; // null if previous is 0 and current is 0, or undefined baseline
}

export interface PeriodGrowthSummary {
  revenue: PeriodGrowthMetric;
  orders: PeriodGrowthMetric;
  deliveryRate: PeriodGrowthMetric;
  netProfit: PeriodGrowthMetric | null;
}

export interface DistrictReturnStat {
  district: string;
  districtBn: string;
  totalOrders: number;
  cancelledOrders: number;
  returnedOrders: number;
  problemOrders: number;
  returnRatePct: number;
  lostAmount: number;
}

export interface ProductNetProfitRow {
  productKey: string;
  name: string;
  qtySold: number;
  revenue: number;
  estimatedCogs: number;
  netProfit: number;
  marginPct: number;
  hasCostData: boolean;
}

export function getPreviousPeriodRange(
  pFrom: string | null,
  pTo: string | null,
): { prevFrom: string; prevTo: string } | null {
  if (!pFrom || !pTo) return null;
  const fromMs = Date.parse(pFrom);
  const toMs = Date.parse(pTo);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return null;
  const spanMs = Math.max(86_400_000, toMs - fromMs + 1);
  const prevToMs = fromMs - 1;
  const prevFromMs = prevToMs - spanMs + 1;
  return {
    prevFrom: new Date(prevFromMs).toISOString(),
    prevTo: new Date(prevToMs).toISOString(),
  };
}

export function calcDeltaPct(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) {
    if (current === 0) return 0;
    return null;
  }
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

export function computePeriodGrowth(
  current: PeriodSnapshot,
  previous: PeriodSnapshot,
): PeriodGrowthSummary {
  const curFinal = current.delivered + current.cancelled;
  const prevFinal = previous.delivered + previous.cancelled;
  const curRate = curFinal > 0 ? Math.round((current.delivered / curFinal) * 100) : 0;
  const prevRate = prevFinal > 0 ? Math.round((previous.delivered / prevFinal) * 100) : 0;

  return {
    revenue: {
      current: current.revenue,
      previous: previous.revenue,
      deltaPct: calcDeltaPct(current.revenue, previous.revenue),
    },
    orders: {
      current: current.orders,
      previous: previous.orders,
      deltaPct: calcDeltaPct(current.orders, previous.orders),
    },
    deliveryRate: {
      current: curRate,
      previous: prevRate,
      deltaPct: prevFinal > 0 ? curRate - prevRate : null,
    },
    netProfit:
      typeof current.netProfit === 'number' && typeof previous.netProfit === 'number'
        ? {
            current: current.netProfit,
            previous: previous.netProfit,
            deltaPct: calcDeltaPct(current.netProfit, previous.netProfit),
          }
        : null,
  };
}

export function summarizeOrdersPeriod(
  orders: Order[],
  productCosts: ProductCost[] = [],
): PeriodSnapshot {
  const costMap = new Map<string, number>();
  for (const c of productCosts) {
    if (c.product_id) costMap.set(c.product_id, Math.max(0, Number(c.cost) || 0));
  }

  let revenue = 0;
  let totalOrders = 0;
  let delivered = 0;
  let cancelled = 0;
  let totalCogs = 0;
  let hasAnyCost = false;

  for (const o of orders) {
    if (!o || o.deleted_at) continue;
    totalOrders += 1;
    const st = normalizeOrderStatus(o.status);
    if (CANCELLED_OR_RETURNED.has(st)) {
      cancelled += 1;
      continue;
    }
    if (DELIVERED_STATUSES.has(st)) delivered += 1;
    const total = Math.max(0, Number(o.total) || 0);
    revenue += total;
    for (const item of o.items || []) {
      if (item.kind === 'return') continue;
      if (item.product_id && costMap.has(item.product_id)) {
        totalCogs += (costMap.get(item.product_id) || 0) * Math.max(0, Number(item.qty) || 0);
        hasAnyCost = true;
      }
    }
  }

  return {
    revenue,
    orders: totalOrders,
    delivered,
    cancelled,
    netProfit: hasAnyCost ? revenue - totalCogs : undefined,
  };
}

export function computeDistrictReturnRates(
  orders: Order[],
  minOrders = 1,
): DistrictReturnStat[] {
  const map = new Map<
    string,
    {
      district: string;
      districtBn: string;
      totalOrders: number;
      cancelledOrders: number;
      returnedOrders: number;
      lostAmount: number;
    }
  >();

  for (const o of orders) {
    if (!o || o.deleted_at) continue;
    const loc = o.location === 'inside' ? 'inside' : 'outside';
    const dist = detectDistrictFast(o.address || '', loc);
    const key = dist.en || (loc === 'inside' ? 'Dhaka' : 'Unknown');
    const enLabel = dist.en || (loc === 'inside' ? 'Dhaka' : 'Other / Unspecified');
    const bnLabel = dist.bn || (loc === 'inside' ? 'ঢাকা' : 'অন্যান্য / অনির্দিষ্ট');

    let row = map.get(key);
    if (!row) {
      row = {
        district: enLabel,
        districtBn: bnLabel,
        totalOrders: 0,
        cancelledOrders: 0,
        returnedOrders: 0,
        lostAmount: 0,
      };
      map.set(key, row);
    }

    row.totalOrders += 1;
    const st = normalizeOrderStatus(o.status);
    if (st === 'order_cancelled') {
      row.cancelledOrders += 1;
      row.lostAmount += Math.max(0, Number(o.total) || 0);
    } else if (st === 'order_returned') {
      row.returnedOrders += 1;
      row.lostAmount += Math.max(0, Number(o.total) || 0);
    }
  }

  const out: DistrictReturnStat[] = [];
  for (const row of map.values()) {
    const problemOrders = row.cancelledOrders + row.returnedOrders;
    if (row.totalOrders < minOrders || problemOrders === 0) continue;
    const returnRatePct = Math.round((problemOrders / row.totalOrders) * 100);
    out.push({
      ...row,
      problemOrders,
      returnRatePct,
    });
  }

  out.sort((a, b) => {
    if (b.returnRatePct !== a.returnRatePct) return b.returnRatePct - a.returnRatePct;
    return b.problemOrders - a.problemOrders;
  });

  return out;
}

export function computeProductNetProfitRanking(
  orders: Order[],
  productCosts: ProductCost[],
): ProductNetProfitRow[] {
  const costById = new Map<string, number>();
  for (const c of productCosts || []) {
    if (c.product_id) costById.set(c.product_id, Math.max(0, Number(c.cost) || 0));
  }

  const bucket = new Map<
    string,
    {
      name: string;
      qtySold: number;
      revenue: number;
      estimatedCogs: number;
      hasCostData: boolean;
    }
  >();

  for (const o of orders) {
    if (!o || o.deleted_at) continue;
    const st = normalizeOrderStatus(o.status);
    if (CANCELLED_OR_RETURNED.has(st)) continue;

    for (const item of o.items || []) {
      if (item.kind === 'return') continue;
      const qty = Math.max(0, Number(item.qty) || 0);
      if (qty <= 0) continue;
      const lineRev =
        Number.isFinite(Number(item.subtotal)) && Number(item.subtotal) > 0
          ? Number(item.subtotal)
          : qty * Math.max(0, Number(item.unit_price) || 0);
      const name = String(item.name || item.short || 'Product').trim();
      const key = item.product_id ? `id:${item.product_id}` : `name:${name.toLowerCase()}`;
      const unitCost = item.product_id && costById.has(item.product_id) ? costById.get(item.product_id)! : null;

      let row = bucket.get(key);
      if (!row) {
        row = {
          name,
          qtySold: 0,
          revenue: 0,
          estimatedCogs: 0,
          hasCostData: false,
        };
        bucket.set(key, row);
      }

      row.qtySold += qty;
      row.revenue += lineRev;
      if (unitCost !== null) {
        row.estimatedCogs += unitCost * qty;
        row.hasCostData = true;
      }
    }
  }

  const rows: ProductNetProfitRow[] = [];
  for (const [productKey, row] of bucket.entries()) {
    const netProfit = row.hasCostData ? row.revenue - row.estimatedCogs : row.revenue;
    const marginPct = row.revenue > 0 ? Math.round((netProfit / row.revenue) * 100) : 0;
    rows.push({
      productKey,
      name: row.name,
      qtySold: row.qtySold,
      revenue: row.revenue,
      estimatedCogs: row.estimatedCogs,
      netProfit,
      marginPct,
      hasCostData: row.hasCostData,
    });
  }

  rows.sort((a, b) => {
    if (b.netProfit !== a.netProfit) return b.netProfit - a.netProfit;
    return b.revenue - a.revenue;
  });

  return rows;
}
