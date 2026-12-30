import type { CompanySettings, Order, Product, ProductCost, StaffMember } from '@/types';
import type { Lang } from '@/i18n';
import {
  PRESET_CRM_TAGS,
  resolveCustomerNoteKey,
  type CustomerNoteRecord,
} from './customerNotes';
import {
  buildCustomerProfiles,
  detectDistrictFast,
  getCustomerKey,
  type CustomerSegment,
} from './customerCrm';
import { calcDeltaPct } from './analyticsInsights';
import { formatCompactItemCode, getPaymentBreakdown } from './format';
import {
  getCancelStageLabel,
  getOrderCancelStage,
  getOrderStatusLabel,
  normalizeOrderStatus,
} from './orderStatus';
import { maskPhoneNumber } from './permissions';
import { PRINT_LOGO_DARK_DATA_URL } from './printLogo';
import { CATALOG_BRAND_SLOGAN } from './catalogExporter';

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DELIVERED_STATUSES = new Set(['order_delivered', 'order_completed', 'partly_delivered']);
const CANCELLED_OR_RETURNED = new Set(['order_cancelled', 'order_returned']);

const MONTHS_BN = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export interface ClosingSections {
  summary: boolean;
  staff: boolean;
  inventory: boolean;
  districts: boolean;
  risky: boolean;
  customers: boolean;
  signatures: boolean;
}

export const DEFAULT_CLOSING_SECTIONS: ClosingSections = {
  summary: true,
  staff: true,
  inventory: true,
  districts: true,
  risky: true,
  customers: true,
  signatures: true,
};

export interface MonthRangeInfo {
  monthKey: string; // "YYYY-MM"
  year: number;
  monthIndex: number; // 0..11
  startIso: string;
  endIso: string;
  startMs: number;
  endMs: number;
  labelBn: string;
  labelEn: string;
}

export interface ComparisonValue {
  current: number;
  previous: number;
  delta: number;
  deltaPct: number | null;
}

export interface ClosingSummaryMetrics {
  orders: ComparisonValue;
  delivered: ComparisonValue;
  cancelled: ComparisonValue;
  returned: ComparisonValue;
  preCourierCancels: ComparisonValue;
  postCourierCancels: ComparisonValue;
  pcsSold: ComparisonValue;
  revenue: ComparisonValue;
  advanceCollected: ComparisonValue;
  codCollected: ComparisonValue;
  totalDue: ComparisonValue;
  estimatedCogs: ComparisonValue;
  netProfit: ComparisonValue;
  hasAnyCostData: boolean;
  deliveryRatePct: ComparisonValue;
  cancelRatePct: ComparisonValue;
  avgOrderValue: ComparisonValue;
  activeCustomers: ComparisonValue;
  newCustomers: ComparisonValue;
}

export interface ClosingStaffRow {
  staffId: string;
  name: string;
  orders: number;
  prevOrders: number;
  ordersDelta: number;
  delivered: number;
  cancelled: number;
  preCancels: number;
  postCancels: number;
  returned: number;
  pcs: number;
  revenue: number;
  prevRevenue: number;
  revenueDeltaPct: number | null;
  cogs: number;
  profit: number;
  hasCostData: boolean;
  advance: number;
  cod: number;
  due: number;
  cancelRatePct: number;
  deliveryRatePct: number;
  avgOrderValue: number;
}

export interface ClosingProductRow {
  productKey: string;
  code: string;
  name: string;
  soldQty: number;
  prevSoldQty: number;
  qtyDelta: number;
  qtyDeltaPct: number | null;
  returnedQty: number;
  revenue: number;
  prevRevenue: number;
  unitCost: number | null;
  estimatedCogs: number;
  netProfit: number;
  hasCostData: boolean;
  active: boolean;
}

export interface ClosingDistrictRow {
  key: string;
  districtEn: string;
  districtBn: string;
  orders: number;
  prevOrders: number;
  ordersDelta: number;
  delivered: number;
  cancelled: number;
  postCancels: number;
  returned: number;
  returnRatePct: number;
  revenue: number;
  prevRevenue: number;
  revenueDeltaPct: number | null;
  lostAmount: number;
}

export interface ClosingCustomerRow {
  key: string;
  name: string;
  phone: string;
  rawPhone: string;
  districtEn: string;
  districtBn: string;
  address: string;
  ordersInMonth: number;
  deliveredInMonth: number;
  cancelledInMonth: number;
  preCancelsLifetime: number;
  postCancelsLifetime: number;
  cancelledLifetime: number;
  lifetimeOrders: number;
  pcsInMonth: number;
  spendInMonth: number;
  dueInMonth: number;
  lifetimeDue: number;
  cancelRateLifetime: number;
  lastOrderAt: string;
  segment: CustomerSegment;
  isRisky: boolean;
  riskReasonsBn: string[];
  riskReasonsEn: string[];
  crmTagsBn: string[];
  crmTagsEn: string[];
  crmNote: string;
}

export interface MonthlyClosingData {
  month: MonthRangeInfo;
  prevMonth: MonthRangeInfo;
  summary: ClosingSummaryMetrics;
  staffRows: ClosingStaffRow[];
  productRows: ClosingProductRow[];
  districtRows: ClosingDistrictRow[];
  riskyCustomers: ClosingCustomerRow[];
  monthlyCustomers: ClosingCustomerRow[];
  focusedStaffId: string; // 'all' or specific staff id
  focusedStaffName: string;
  focusedStaffOrders: Order[];
  canViewProfit: boolean;
  canViewTeamSales: boolean;
  maskPhone: boolean;
  totalCurrentOrders: number;
  totalPrevOrders: number;
}

export function getCurrentDhakaMonthKey(nowMs = Date.now()): string {
  const d = new Date(nowMs + DHAKA_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getPreviousMonthKey(monthKey: string): string {
  const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return getCurrentDhakaMonthKey();
  let year = Number(m[1]);
  let month = Number(m[2]) - 1; // 1-based prev
  if (month <= 0) {
    year -= 1;
    month = 12;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getMonthRangeDhaka(monthKey: string): MonthRangeInfo {
  const fallback = getCurrentDhakaMonthKey();
  const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  const [yStr, moStr] = m ? [m[1], m[2]] : fallback.split('-');
  const year = Math.max(2000, Math.min(2100, Number(yStr) || 2026));
  const monthIndex = Math.max(0, Math.min(11, (Number(moStr) || 1) - 1));

  const startMs = Date.UTC(year, monthIndex, 1, 0, 0, 0, 0) - DHAKA_OFFSET_MS;
  const endMs = Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999) - DHAKA_OFFSET_MS;
  const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

  return {
    monthKey: key,
    year,
    monthIndex,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    startMs,
    endMs,
    labelBn: `${MONTHS_BN[monthIndex]} ${year}`,
    labelEn: `${MONTHS_EN[monthIndex]} ${year}`,
  };
}

function makeCmp(current: number, previous: number, isRateDelta = false): ComparisonValue {
  const delta = current - previous;
  return {
    current,
    previous,
    delta,
    deltaPct: isRateDelta ? (previous > 0 || current > 0 ? delta : 0) : calcDeltaPct(current, previous),
  };
}

function resolveTagLabels(tagIds: string[]): { bn: string[]; en: string[] } {
  const presetMap = new Map(PRESET_CRM_TAGS.map((t) => [t.id, t]));
  const bn: string[] = [];
  const en: string[] = [];
  for (const id of tagIds || []) {
    const found = presetMap.get(id);
    if (found) {
      bn.push(found.bn);
      en.push(found.en);
    } else if (id.trim()) {
      bn.push(id.trim());
      en.push(id.trim());
    }
  }
  return { bn, en };
}

function isOrderInRange(order: Order, range: MonthRangeInfo): boolean {
  if (!order || order.deleted_at) return false;
  const ms = Date.parse(order.created_at);
  return Number.isFinite(ms) && ms >= range.startMs && ms <= range.endMs;
}

function summarizeOrdersRaw(
  orders: Order[],
  costById: Map<string, number>,
): {
  orders: number;
  delivered: number;
  cancelled: number;
  returned: number;
  preCourierCancels: number;
  postCourierCancels: number;
  pcsSold: number;
  revenue: number;
  advanceCollected: number;
  codCollected: number;
  totalDue: number;
  estimatedCogs: number;
  hasAnyCostData: boolean;
  deliveryRatePct: number;
  cancelRatePct: number;
  avgOrderValue: number;
  customerKeys: Set<string>;
} {
  let delivered = 0;
  let cancelled = 0;
  let returned = 0;
  let preCourierCancels = 0;
  let postCourierCancels = 0;
  let pcsSold = 0;
  let revenue = 0;
  let advanceCollected = 0;
  let codCollected = 0;
  let totalDue = 0;
  let estimatedCogs = 0;
  let hasAnyCostData = false;
  let activeForAov = 0;
  const customerKeys = new Set<string>();

  for (const o of orders) {
    if (!o || o.deleted_at) continue;
    customerKeys.add(getCustomerKey(o));
    const st = normalizeOrderStatus(o.status);

    if (st === 'order_cancelled') {
      cancelled += 1;
      const stage = getOrderCancelStage(o);
      if (stage === 'post_courier') postCourierCancels += 1;
      else preCourierCancels += 1;
      continue;
    }
    if (st === 'order_returned') {
      returned += 1;
      postCourierCancels += 1;
      continue;
    }
    if (DELIVERED_STATUSES.has(st)) delivered += 1;

    activeForAov += 1;
    revenue += Math.max(0, Number(o.total) || 0);
    const pay = getPaymentBreakdown(o);
    advanceCollected += pay.advancePaid;
    codCollected += pay.codCollected;
    totalDue += pay.dueAmount;

    for (const it of o.items || []) {
      if (it.kind === 'return') continue;
      const qty = Math.max(0, Number(it.qty) || 0);
      pcsSold += qty;
      if (it.product_id && costById.has(it.product_id)) {
        estimatedCogs += (costById.get(it.product_id) || 0) * qty;
        hasAnyCostData = true;
      }
    }
  }

  const totalOrders = orders.filter((o) => o && !o.deleted_at).length;
  const totalBad = cancelled + returned;
  const decided = delivered + totalBad;
  const deliveryRatePct = decided > 0 ? Math.round((delivered / decided) * 100) : 0;
  const cancelRatePct = totalOrders > 0 ? Math.round((totalBad / totalOrders) * 100) : 0;
  const avgOrderValue = activeForAov > 0 ? Math.round(revenue / activeForAov) : 0;

  return {
    orders: totalOrders,
    delivered,
    cancelled,
    returned,
    preCourierCancels,
    postCourierCancels,
    pcsSold,
    revenue,
    advanceCollected,
    codCollected,
    totalDue,
    estimatedCogs,
    hasAnyCostData,
    deliveryRatePct,
    cancelRatePct,
    avgOrderValue,
    customerKeys,
  };
}

export function buildMonthlyClosingData(params: {
  monthKey: string;
  currentMonthOrders: Order[];
  prevMonthOrders: Order[];
  allOrdersForHistory?: Order[];
  products: Product[];
  productCosts: ProductCost[];
  staffList: StaffMember[];
  customerNotes: Record<string, CustomerNoteRecord>;
  focusedStaffId?: string;
  canViewProfit: boolean;
  canViewTeamSales: boolean;
  maskPhone: boolean;
  currentUserId?: string;
}): MonthlyClosingData {
  const month = getMonthRangeDhaka(params.monthKey);
  const prevMonthKey = getPreviousMonthKey(month.monthKey);
  const prevMonth = getMonthRangeDhaka(prevMonthKey);

  const staffNameById = new Map<string, string>();
  for (const s of params.staffList || []) {
    if (s.id) staffNameById.set(s.id, s.name || s.email || 'Staff');
  }

  const costById = new Map<string, number>();
  for (const c of params.productCosts || []) {
    if (c.product_id) costById.set(c.product_id, Math.max(0, Number(c.cost) || 0));
  }

  const allCur = params.currentMonthOrders.filter((o) => isOrderInRange(o, month));
  const allPrev = params.prevMonthOrders.filter((o) => isOrderInRange(o, prevMonth));

  const effectiveStaffId =
    !params.canViewTeamSales && params.currentUserId
      ? params.currentUserId
      : params.focusedStaffId && params.focusedStaffId !== 'all'
        ? params.focusedStaffId
        : 'all';

  const curOrders =
    effectiveStaffId === 'all'
      ? allCur
      : allCur.filter((o) => (o.created_by || '__unknown__') === effectiveStaffId);
  const prevOrders =
    effectiveStaffId === 'all'
      ? allPrev
      : allPrev.filter((o) => (o.created_by || '__unknown__') === effectiveStaffId);

  const focusedStaffName =
    effectiveStaffId === 'all'
      ? ''
      : staffNameById.get(effectiveStaffId) ||
        curOrders.find((o) => o.created_by_name)?.created_by_name ||
        prevOrders.find((o) => o.created_by_name)?.created_by_name ||
        'Staff';

  // History pool for lifetime VIP/Risky detection and "new customer" detection
  const historyMap = new Map<string, Order>();
  for (const o of [...(params.allOrdersForHistory || []), ...allPrev, ...allCur]) {
    if (!o || o.deleted_at) continue;
    historyMap.set(o.id, o);
  }
  const historyOrders = Array.from(historyMap.values());
  const firstOrderMsByCustomer = new Map<string, number>();
  for (const o of historyOrders) {
    const ck = getCustomerKey(o);
    const ms = Date.parse(o.created_at);
    if (!Number.isFinite(ms)) continue;
    const prevMs = firstOrderMsByCustomer.get(ck);
    if (prevMs === undefined || ms < prevMs) firstOrderMsByCustomer.set(ck, ms);
  }

  const curSum = summarizeOrdersRaw(curOrders, costById);
  const prevSum = summarizeOrdersRaw(prevOrders, costById);

  let newCustomersCur = 0;
  for (const ck of curSum.customerKeys) {
    const firstMs = firstOrderMsByCustomer.get(ck);
    if (firstMs !== undefined && firstMs >= month.startMs && firstMs <= month.endMs) {
      newCustomersCur += 1;
    }
  }
  let newCustomersPrev = 0;
  for (const ck of prevSum.customerKeys) {
    const firstMs = firstOrderMsByCustomer.get(ck);
    if (firstMs !== undefined && firstMs >= prevMonth.startMs && firstMs <= prevMonth.endMs) {
      newCustomersPrev += 1;
    }
  }

  const curProfit = curSum.hasAnyCostData ? curSum.revenue - curSum.estimatedCogs : 0;
  const prevProfit = prevSum.hasAnyCostData ? prevSum.revenue - prevSum.estimatedCogs : 0;

  const summary: ClosingSummaryMetrics = {
    orders: makeCmp(curSum.orders, prevSum.orders),
    delivered: makeCmp(curSum.delivered, prevSum.delivered),
    cancelled: makeCmp(curSum.cancelled, prevSum.cancelled),
    returned: makeCmp(curSum.returned, prevSum.returned),
    preCourierCancels: makeCmp(curSum.preCourierCancels, prevSum.preCourierCancels),
    postCourierCancels: makeCmp(curSum.postCourierCancels, prevSum.postCourierCancels),
    pcsSold: makeCmp(curSum.pcsSold, prevSum.pcsSold),
    revenue: makeCmp(curSum.revenue, prevSum.revenue),
    advanceCollected: makeCmp(curSum.advanceCollected, prevSum.advanceCollected),
    codCollected: makeCmp(curSum.codCollected, prevSum.codCollected),
    totalDue: makeCmp(curSum.totalDue, prevSum.totalDue),
    estimatedCogs: makeCmp(curSum.estimatedCogs, prevSum.estimatedCogs),
    netProfit: makeCmp(curProfit, prevProfit),
    hasAnyCostData: curSum.hasAnyCostData || prevSum.hasAnyCostData,
    deliveryRatePct: makeCmp(curSum.deliveryRatePct, prevSum.deliveryRatePct, true),
    cancelRatePct: makeCmp(curSum.cancelRatePct, prevSum.cancelRatePct, true),
    avgOrderValue: makeCmp(curSum.avgOrderValue, prevSum.avgOrderValue),
    activeCustomers: makeCmp(curSum.customerKeys.size, prevSum.customerKeys.size),
    newCustomers: makeCmp(newCustomersCur, newCustomersPrev),
  };

  // --- Staff Performance ---
  const staffBuckets = new Map<
    string,
    {
      name: string;
      cur: Order[];
      prev: Order[];
    }
  >();
  const ensureStaff = (id: string, fallbackName: string) => {
    let b = staffBuckets.get(id);
    if (!b) {
      b = { name: staffNameById.get(id) || fallbackName || 'Unknown', cur: [], prev: [] };
      staffBuckets.set(id, b);
    } else if ((!b.name || b.name === 'Unknown') && fallbackName) {
      b.name = fallbackName;
    }
    return b;
  };
  for (const o of curOrders) {
    ensureStaff(o.created_by || '__unknown__', o.created_by_name || '').cur.push(o);
  }
  for (const o of prevOrders) {
    ensureStaff(o.created_by || '__unknown__', o.created_by_name || '').prev.push(o);
  }
  const staffRows: ClosingStaffRow[] = Array.from(staffBuckets.entries())
    .map(([staffId, b]) => {
      const cs = summarizeOrdersRaw(b.cur, costById);
      const ps = summarizeOrdersRaw(b.prev, costById);
      return {
        staffId,
        name: b.name,
        orders: cs.orders,
        prevOrders: ps.orders,
        ordersDelta: cs.orders - ps.orders,
        delivered: cs.delivered,
        cancelled: cs.cancelled,
        preCancels: cs.preCourierCancels,
        postCancels: cs.postCourierCancels,
        returned: cs.returned,
        pcs: cs.pcsSold,
        revenue: cs.revenue,
        prevRevenue: ps.revenue,
        revenueDeltaPct: calcDeltaPct(cs.revenue, ps.revenue),
        cogs: cs.estimatedCogs,
        profit: cs.hasAnyCostData ? cs.revenue - cs.estimatedCogs : 0,
        hasCostData: cs.hasAnyCostData,
        advance: cs.advanceCollected,
        cod: cs.codCollected,
        due: cs.totalDue,
        cancelRatePct: cs.cancelRatePct,
        deliveryRatePct: cs.deliveryRatePct,
        avgOrderValue: cs.avgOrderValue,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders);

  // --- Inventory / Product Audit ---
  const prodBuckets = new Map<
    string,
    {
      code: string;
      name: string;
      soldQty: number;
      prevSoldQty: number;
      returnedQty: number;
      revenue: number;
      prevRevenue: number;
      unitCost: number | null;
      active: boolean;
    }
  >();

  // Seed active catalog products so month-end paper count includes 0-sale items
  if (effectiveStaffId === 'all') {
    for (const p of params.products || []) {
      if (!p.active) continue;
      const key = `id:${p.id}`;
      prodBuckets.set(key, {
        code: p.short || '—',
        name: p.name || p.short || 'Product',
        soldQty: 0,
        prevSoldQty: 0,
        returnedQty: 0,
        revenue: 0,
        prevRevenue: 0,
        unitCost: costById.has(p.id) ? costById.get(p.id)! : null,
        active: true,
      });
    }
  }

  const accumulateProducts = (list: Order[], isCurrent: boolean) => {
    for (const o of list) {
      if (!o || o.deleted_at) continue;
      const st = normalizeOrderStatus(o.status);
      const isBad = CANCELLED_OR_RETURNED.has(st);
      for (const it of o.items || []) {
        const qty = Math.max(0, Number(it.qty) || 0);
        if (qty <= 0) continue;
        const name = String(it.name || it.short || 'Product').trim();
        const key = it.product_id ? `id:${it.product_id}` : `name:${name.toLowerCase()}`;
        const unitCost =
          it.product_id && costById.has(it.product_id) ? costById.get(it.product_id)! : null;
        let row = prodBuckets.get(key);
        if (!row) {
          row = {
            code: it.short || '—',
            name,
            soldQty: 0,
            prevSoldQty: 0,
            returnedQty: 0,
            revenue: 0,
            prevRevenue: 0,
            unitCost,
            active: true,
          };
          prodBuckets.set(key, row);
        }
        if (it.kind === 'return' || (isCurrent && st === 'order_returned')) {
          if (isCurrent) row.returnedQty += qty;
          continue;
        }
        if (isBad) continue;
        const lineRev =
          Number.isFinite(Number(it.subtotal)) && Number(it.subtotal) > 0
            ? Number(it.subtotal)
            : qty * Math.max(0, Number(it.unit_price) || 0);
        if (isCurrent) {
          row.soldQty += qty;
          row.revenue += lineRev;
        } else {
          row.prevSoldQty += qty;
          row.prevRevenue += lineRev;
        }
      }
    }
  };
  accumulateProducts(curOrders, true);
  accumulateProducts(prevOrders, false);

  const productRows: ClosingProductRow[] = Array.from(prodBuckets.entries())
    .map(([productKey, r]) => {
      const hasCostData = r.unitCost !== null;
      const estimatedCogs = hasCostData ? (r.unitCost || 0) * r.soldQty : 0;
      const netProfit = hasCostData ? r.revenue - estimatedCogs : 0;
      return {
        productKey,
        code: r.code,
        name: r.name,
        soldQty: r.soldQty,
        prevSoldQty: r.prevSoldQty,
        qtyDelta: r.soldQty - r.prevSoldQty,
        qtyDeltaPct: calcDeltaPct(r.soldQty, r.prevSoldQty),
        returnedQty: r.returnedQty,
        revenue: r.revenue,
        prevRevenue: r.prevRevenue,
        unitCost: r.unitCost,
        estimatedCogs,
        netProfit,
        hasCostData,
        active: r.active,
      };
    })
    .sort((a, b) => b.soldQty - a.soldQty || b.revenue - a.revenue || a.name.localeCompare(b.name));

  // --- District Breakdown ---
  const distBuckets = new Map<
    string,
    {
      districtEn: string;
      districtBn: string;
      orders: number;
      prevOrders: number;
      delivered: number;
      cancelled: number;
      postCancels: number;
      returned: number;
      revenue: number;
      prevRevenue: number;
      lostAmount: number;
    }
  >();
  const ensureDist = (o: Order) => {
    const loc = o.location === 'inside' ? 'inside' : 'outside';
    const d = detectDistrictFast(o.address || '', loc);
    const key = d.en || (loc === 'inside' ? 'Dhaka' : 'Unknown');
    let b = distBuckets.get(key);
    if (!b) {
      b = {
        districtEn: d.en || (loc === 'inside' ? 'Dhaka' : 'Other'),
        districtBn: d.bn || (loc === 'inside' ? 'ঢাকা' : 'অন্যান্য'),
        orders: 0,
        prevOrders: 0,
        delivered: 0,
        cancelled: 0,
        postCancels: 0,
        returned: 0,
        revenue: 0,
        prevRevenue: 0,
        lostAmount: 0,
      };
      distBuckets.set(key, b);
    }
    return b;
  };
  for (const o of curOrders) {
    const b = ensureDist(o);
    b.orders += 1;
    const st = normalizeOrderStatus(o.status);
    const amt = Math.max(0, Number(o.total) || 0);
    if (st === 'order_cancelled') {
      b.cancelled += 1;
      b.lostAmount += amt;
      if (getOrderCancelStage(o) === 'post_courier') b.postCancels += 1;
    } else if (st === 'order_returned') {
      b.returned += 1;
      b.postCancels += 1;
      b.lostAmount += amt;
    } else {
      if (DELIVERED_STATUSES.has(st)) b.delivered += 1;
      b.revenue += amt;
    }
  }
  for (const o of prevOrders) {
    const b = ensureDist(o);
    b.prevOrders += 1;
    const st = normalizeOrderStatus(o.status);
    if (!CANCELLED_OR_RETURNED.has(st)) {
      b.prevRevenue += Math.max(0, Number(o.total) || 0);
    }
  }

  const districtRows: ClosingDistrictRow[] = Array.from(distBuckets.entries())
    .map(([key, b]) => {
      const bad = b.cancelled + b.returned;
      return {
        key,
        ...b,
        ordersDelta: b.orders - b.prevOrders,
        returnRatePct: b.orders > 0 ? Math.round((bad / b.orders) * 100) : 0,
        revenueDeltaPct: calcDeltaPct(b.revenue, b.prevRevenue),
      };
    })
    .filter((r) => r.orders > 0 || r.prevOrders > 0)
    .sort((a, b) => b.orders - a.orders || b.revenue - a.revenue);

  // --- Customer Directory & Risky Watchlist ---
  const lifetimeProfiles = buildCustomerProfiles(historyOrders, month.endMs);
  const profileByKey = new Map(lifetimeProfiles.map((p) => [p.key, p]));

  const curByCustomer = new Map<string, Order[]>();
  for (const o of curOrders) {
    const ck = getCustomerKey(o);
    const list = curByCustomer.get(ck) || [];
    list.push(o);
    curByCustomer.set(ck, list);
  }

  const toCustomerRow = (ck: string, monthOrders: Order[]): ClosingCustomerRow => {
    const prof = profileByKey.get(ck);
    const sample = monthOrders[0] || prof?.orders[0];
    const rawPhone = prof?.phone || sample?.phone || '';
    const displayPhone = params.maskPhone ? maskPhoneNumber(rawPhone) : rawPhone;
    const noteRec =
      params.customerNotes[resolveCustomerNoteKey(rawPhone)] ||
      params.customerNotes[ck] ||
      params.customerNotes[resolveCustomerNoteKey(sample?.name || '')] ||
      null;
    const tagLabels = resolveTagLabels(noteRec?.tags || []);

    let deliveredInMonth = 0;
    let cancelledInMonth = 0;
    let pcsInMonth = 0;
    let spendInMonth = 0;
    let dueInMonth = 0;
    for (const o of monthOrders) {
      const st = normalizeOrderStatus(o.status);
      if (CANCELLED_OR_RETURNED.has(st)) {
        cancelledInMonth += 1;
        continue;
      }
      if (DELIVERED_STATUSES.has(st)) deliveredInMonth += 1;
      spendInMonth += Math.max(0, Number(o.total) || 0);
      dueInMonth += getPaymentBreakdown(o).dueAmount;
      for (const it of o.items || []) {
        if (it.kind !== 'return') pcsInMonth += Math.max(0, Number(it.qty) || 0);
      }
    }

    const loc = sample?.location === 'inside' ? 'inside' : 'outside';
    const d = detectDistrictFast(prof?.address || sample?.address || '', loc);
    const riskReasonsBn: string[] = [];
    const riskReasonsEn: string[] = [];

    const hasRiskTag = (noteRec?.tags || []).some(
      (t) => t === 'advance_required' || t === 'frequent_return',
    );
    if ((prof?.postCourierCancels || 0) >= 1) {
      riskReasonsBn.push(`কুরিয়ারের পর ক্যানসেল ${prof?.postCourierCancels}টি`);
      riskReasonsEn.push(`${prof?.postCourierCancels} post-courier cancel`);
    }
    if ((prof?.cancelledOrders || 0) >= 2 && (prof?.cancelRate || 0) >= 40) {
      riskReasonsBn.push(`ক্যানসেল রেট ${Math.round(prof?.cancelRate || 0)}%`);
      riskReasonsEn.push(`${Math.round(prof?.cancelRate || 0)}% cancel rate`);
    }
    if (hasRiskTag) {
      riskReasonsBn.push('সতর্কতা ট্যাগ');
      riskReasonsEn.push('Risk CRM tag');
    }
    if (prof?.segment === 'risky' && riskReasonsBn.length === 0) {
      riskReasonsBn.push('ঝুঁকিপূর্ণ প্রোফাইল');
      riskReasonsEn.push('Risky profile');
    }

    const isRisky = prof?.segment === 'risky' || hasRiskTag || (prof?.postCourierCancels || 0) >= 1;

    return {
      key: ck,
      name: prof?.name || sample?.name || 'Customer',
      phone: displayPhone,
      rawPhone,
      districtEn: prof?.district || d.en || (loc === 'inside' ? 'Dhaka' : 'Other'),
      districtBn: prof?.districtBn || d.bn || (loc === 'inside' ? 'ঢাকা' : 'অন্যান্য'),
      address: prof?.address || sample?.address || '',
      ordersInMonth: monthOrders.length,
      deliveredInMonth,
      cancelledInMonth,
      preCancelsLifetime: prof?.preCourierCancels || 0,
      postCancelsLifetime: prof?.postCourierCancels || 0,
      cancelledLifetime: prof?.cancelledOrders || 0,
      lifetimeOrders: prof?.totalOrders || monthOrders.length,
      pcsInMonth,
      spendInMonth,
      dueInMonth,
      lifetimeDue: prof?.totalDue || dueInMonth,
      cancelRateLifetime: Math.round(prof?.cancelRate || 0),
      lastOrderAt: prof?.lastOrderAt || sample?.created_at || '',
      segment: prof?.segment || 'new',
      isRisky,
      riskReasonsBn,
      riskReasonsEn,
      crmTagsBn: tagLabels.bn,
      crmTagsEn: tagLabels.en,
      crmNote: noteRec?.note || '',
    };
  };

  const monthlyCustomers: ClosingCustomerRow[] = Array.from(curByCustomer.entries())
    .map(([ck, list]) => toCustomerRow(ck, list))
    .sort((a, b) => b.spendInMonth - a.spendInMonth || b.ordersInMonth - a.ordersInMonth);

  // Risky watchlist includes risky customers from this month PLUS other high-risk lifetime profiles
  const riskyMap = new Map<string, ClosingCustomerRow>();
  for (const row of monthlyCustomers) {
    if (row.isRisky) riskyMap.set(row.key, row);
  }
  if (effectiveStaffId === 'all') {
    for (const prof of lifetimeProfiles) {
      if (riskyMap.has(prof.key)) continue;
      const noteRec =
        params.customerNotes[resolveCustomerNoteKey(prof.phone)] ||
        params.customerNotes[prof.key] ||
        null;
      const hasRiskTag = (noteRec?.tags || []).some(
        (t) => t === 'advance_required' || t === 'frequent_return',
      );
      if (prof.segment === 'risky' || hasRiskTag || prof.postCourierCancels >= 1) {
        riskyMap.set(prof.key, toCustomerRow(prof.key, []));
      }
    }
  }
  const riskyCustomers = Array.from(riskyMap.values()).sort(
    (a, b) =>
      b.postCancelsLifetime - a.postCancelsLifetime ||
      b.cancelRateLifetime - a.cancelRateLifetime ||
      b.cancelledLifetime - a.cancelledLifetime,
  );

  const focusedStaffOrders = [...curOrders].sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at)),
  );

  return {
    month,
    prevMonth,
    summary,
    staffRows,
    productRows,
    districtRows,
    riskyCustomers,
    monthlyCustomers,
    focusedStaffId: effectiveStaffId,
    focusedStaffName,
    focusedStaffOrders,
    canViewProfit: params.canViewProfit,
    canViewTeamSales: params.canViewTeamSales,
    maskPhone: params.maskPhone,
    totalCurrentOrders: curOrders.length,
    totalPrevOrders: prevOrders.length,
  };
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

function fmtMoney(n: number): string {
  return `৳${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
}

function fmtDiffBadge(
  cmp: ComparisonValue,
  opts?: { money?: boolean; percentPoint?: boolean; lowerIsBetter?: boolean },
): string {
  const diff = Math.round(cmp.delta);
  if (diff === 0 && (cmp.deltaPct === 0 || cmp.deltaPct === null)) {
    return '<span class="delta flat">0 (সমান)</span>';
  }
  const arrow = diff > 0 ? '▲' : '▼';
  const sign = diff > 0 ? '+' : '';
  const good = opts?.lowerIsBetter ? diff < 0 : diff > 0;
  const cls = good ? 'delta up' : 'delta down';
  const diffStr = opts?.money
    ? `${sign}৳${diff.toLocaleString('en-IN')}`
    : opts?.percentPoint
      ? `${sign}${diff}%`
      : `${sign}${diff}`;
  const pctStr =
    !opts?.percentPoint && cmp.deltaPct !== null ? ` (${cmp.deltaPct > 0 ? '+' : ''}${cmp.deltaPct}%)` : '';
  return `<span class="${cls}">${arrow} ${diffStr}${pctStr}</span>`;
}

function segmentLabel(seg: CustomerSegment, isBn: boolean): string {
  if (seg === 'vip') return 'VIP';
  if (seg === 'risky') return isBn ? 'ঝুঁকিপূর্ণ' : 'Risky';
  if (seg === 'repeat') return isBn ? 'রিপিট' : 'Repeat';
  return isBn ? 'নতুন' : 'New';
}

export function buildMonthlyClosingPrintHtml(params: {
  data: MonthlyClosingData;
  company: CompanySettings;
  lang: Lang;
  sections: ClosingSections;
  separatePages: boolean;
}): string {
  const { data, company, lang, sections, separatePages } = params;
  const isBn = lang === 'bn';
  const monthLabel = isBn ? data.month.labelBn : data.month.labelEn;
  const prevLabel = isBn ? data.prevMonth.labelBn : data.prevMonth.labelEn;
  const printedAt = new Date().toLocaleString(isBn ? 'bn-BD' : 'en-GB');
  const isIndividualStaff = data.focusedStaffId !== 'all';
  const sectionBreakClass = separatePages ? 'section page-break' : 'section';
  const logoHtml = `<img src="${PRINT_LOGO_DARK_DATA_URL}" alt="${esc(company.name || 'SheVeils')}" style="height:36px;width:auto;max-width:155px;object-fit:contain;display:block;" />`;

  let renderedCount = 0;
  const nextSectionClass = () => {
    renderedCount += 1;
    return renderedCount === 1 ? 'section' : sectionBreakClass;
  };

  const parts: string[] = [];

  // 1. Summary & MoM Comparison
  if (sections.summary) {
    const s = data.summary;
    const rows: Array<[string, string, string, string]> = [
      [
        isBn ? 'মোট অর্ডার' : 'Total Orders',
        String(s.orders.current),
        String(s.orders.previous),
        fmtDiffBadge(s.orders),
      ],
      [
        isBn ? 'ডেলিভারি সম্পন্ন' : 'Delivered',
        `${s.delivered.current} (${s.deliveryRatePct.current}%)`,
        `${s.delivered.previous} (${s.deliveryRatePct.previous}%)`,
        fmtDiffBadge(s.deliveryRatePct, { percentPoint: true }),
      ],
      [
        isBn ? 'ক্যানসেল (মোট)' : 'Cancelled (Total)',
        `${s.cancelled.current} (${isBn ? 'আগে' : 'Pre'}: ${s.preCourierCancels.current} / ${isBn ? 'কুরিয়ারে' : 'Post'}: ${s.postCourierCancels.current})`,
        `${s.cancelled.previous} (${isBn ? 'আগে' : 'Pre'}: ${s.preCourierCancels.previous} / ${isBn ? 'কুরিয়ারে' : 'Post'}: ${s.postCourierCancels.previous})`,
        fmtDiffBadge(s.cancelled, { lowerIsBetter: true }),
      ],
      [
        isBn ? 'রিটার্ন অর্ডার' : 'Returned Orders',
        String(s.returned.current),
        String(s.returned.previous),
        fmtDiffBadge(s.returned, { lowerIsBetter: true }),
      ],
      [
        isBn ? 'মোট পিস বিক্রি' : 'Total Pcs Sold',
        String(s.pcsSold.current),
        String(s.pcsSold.previous),
        fmtDiffBadge(s.pcsSold),
      ],
      [
        isBn ? 'মোট বিক্রি (Revenue)' : 'Total Revenue',
        fmtMoney(s.revenue.current),
        fmtMoney(s.revenue.previous),
        fmtDiffBadge(s.revenue, { money: true }),
      ],
      [
        isBn ? 'গড় অর্ডার মূল্য (AOV)' : 'Avg Order Value',
        fmtMoney(s.avgOrderValue.current),
        fmtMoney(s.avgOrderValue.previous),
        fmtDiffBadge(s.avgOrderValue, { money: true }),
      ],
      [
        isBn ? 'অগ্রিম আদায়' : 'Advance Collected',
        fmtMoney(s.advanceCollected.current),
        fmtMoney(s.advanceCollected.previous),
        fmtDiffBadge(s.advanceCollected, { money: true }),
      ],
      [
        isBn ? 'COD আদায়' : 'COD Collected',
        fmtMoney(s.codCollected.current),
        fmtMoney(s.codCollected.previous),
        fmtDiffBadge(s.codCollected, { money: true }),
      ],
      [
        isBn ? 'মোট বাকি (Due)' : 'Total Due',
        fmtMoney(s.totalDue.current),
        fmtMoney(s.totalDue.previous),
        fmtDiffBadge(s.totalDue, { money: true, lowerIsBetter: true }),
      ],
      [
        isBn ? 'সক্রিয় / নতুন কাস্টমার' : 'Active / New Customers',
        `${s.activeCustomers.current} (${isBn ? 'নতুন' : 'New'}: ${s.newCustomers.current})`,
        `${s.activeCustomers.previous} (${isBn ? 'নতুন' : 'New'}: ${s.newCustomers.previous})`,
        fmtDiffBadge(s.activeCustomers),
      ],
    ];
    if (data.canViewProfit && s.hasAnyCostData) {
      rows.push(
        [
          isBn ? 'প্রোডাক্ট খরচ (COGS)' : 'Estimated Cost (COGS)',
          fmtMoney(s.estimatedCogs.current),
          fmtMoney(s.estimatedCogs.previous),
          fmtDiffBadge(s.estimatedCogs, { money: true, lowerIsBetter: true }),
        ],
        [
          isBn ? 'আনুমানিক গ্রস লাভ' : 'Estimated Gross Profit',
          fmtMoney(s.netProfit.current),
          fmtMoney(s.netProfit.previous),
          fmtDiffBadge(s.netProfit, { money: true }),
        ],
      );
    }

    parts.push(`<section class="${nextSectionClass()}">
      <h2 class="sec-title">1. ${isBn ? 'মাসিক সারসংক্ষেপ ও গত মাসের সাথে তুলনা' : 'Executive Summary & Month-over-Month Comparison'}</h2>
      <p class="sec-sub">${isBn ? `${monthLabel} বনাম ${prevLabel}` : `${monthLabel} vs ${prevLabel}`}${isIndividualStaff ? ` · ${isBn ? 'স্টাফ:' : 'Staff:'} <strong>${esc(data.focusedStaffName)}</strong>` : ''}</p>
      <div class="kpi-strip">
        <div class="kpi"><div class="kpi-l">${isBn ? 'মোট অর্ডার' : 'Orders'}</div><div class="kpi-v">${s.orders.current}</div><div class="kpi-d">${isBn ? 'গত মাস' : 'Prev'}: ${s.orders.previous}</div></div>
        <div class="kpi"><div class="kpi-l">${isBn ? 'মোট বিক্রি' : 'Revenue'}</div><div class="kpi-v">${fmtMoney(s.revenue.current)}</div><div class="kpi-d">${isBn ? 'গত মাস' : 'Prev'}: ${fmtMoney(s.revenue.previous)}</div></div>
        <div class="kpi"><div class="kpi-l">${isBn ? 'মোট পিস' : 'Pcs Sold'}</div><div class="kpi-v">${s.pcsSold.current}</div><div class="kpi-d">${isBn ? 'গত মাস' : 'Prev'}: ${s.pcsSold.previous}</div></div>
        <div class="kpi"><div class="kpi-l">${isBn ? 'ডেলিভারি রেট' : 'Delivery %'}</div><div class="kpi-v">${s.deliveryRatePct.current}%</div><div class="kpi-d">${isBn ? 'গত মাস' : 'Prev'}: ${s.deliveryRatePct.previous}%</div></div>
        <div class="kpi"><div class="kpi-l">${isBn ? 'ক্যানসেল/রিটার্ন' : 'Cancel/Return'}</div><div class="kpi-v">${s.cancelled.current + s.returned.current}</div><div class="kpi-d">${s.cancelRatePct.current}%</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>${isBn ? 'বিবরণ (Metric)' : 'Metric'}</th>
            <th class="right">${esc(monthLabel)}</th>
            <th class="right">${esc(prevLabel)}</th>
            <th class="right">${isBn ? 'পার্থক্য / পরিবর্তন' : 'Change (Δ / %)'}</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              ([label, cur, prev, diff], idx) =>
                `<tr class="${idx % 2 === 1 ? 'alt' : ''}"><td><strong>${label}</strong></td><td class="right num"><strong>${cur}</strong></td><td class="right num">${prev}</td><td class="right num">${diff}</td></tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </section>`);
  }

  // 2. Staff Performance
  if (sections.staff) {
    const showProfitCol = data.canViewProfit && data.staffRows.some((r) => r.hasCostData);
    parts.push(`<section class="${nextSectionClass()}">
      <h2 class="sec-title">2. ${isBn ? 'স্টাফভিত্তিক বিক্রি ও পারফরম্যান্স' : 'Staff Sales & Performance'}</h2>
      <p class="sec-sub">${isBn ? 'কে কত অর্ডার, পিস, বিক্রি ও ক্যানসেল করেছে এবং গত মাসের সাথে তুলনা' : 'Orders, pcs, revenue, cancellations, and MoM comparison per staff member'}</p>
      ${
        data.staffRows.length === 0
          ? `<div class="empty">${isBn ? 'এই মাসে কোনো অর্ডার পাওয়া যায়নি।' : 'No orders found for this month.'}</div>`
          : `<table>
        <thead>
          <tr>
            <th>${isBn ? 'স্টাফের নাম' : 'Staff Name'}</th>
            <th class="center">${isBn ? 'অর্ডার (গত মাস)' : 'Orders (Prev)'}</th>
            <th class="center">${isBn ? 'ডেলি./ক্যান./রিট.' : 'Del/Can/Ret'}</th>
            <th class="center">${isBn ? 'পিস' : 'Pcs'}</th>
            <th class="right">${isBn ? 'বিক্রি' : 'Revenue'}</th>
            <th class="right">${isBn ? 'গত মাসের সাথে' : 'vs Last Mo.'}</th>
            ${showProfitCol ? `<th class="right">${isBn ? 'লাভ' : 'Profit'}</th>` : ''}
            <th class="right">${isBn ? 'বাকি' : 'Due'}</th>
            <th class="center">${isBn ? 'ক্যান. %' : 'Can %'}</th>
          </tr>
        </thead>
        <tbody>
          ${data.staffRows
            .map(
              (r, i) => `<tr class="${i % 2 === 1 ? 'alt' : ''}">
              <td><strong>${esc(r.name)}</strong></td>
              <td class="center num"><strong>${r.orders}</strong> <span class="sub">(${r.prevOrders})</span></td>
              <td class="center num">${r.delivered} / ${r.cancelled} / ${r.returned}</td>
              <td class="center num">${r.pcs}</td>
              <td class="right num"><strong>${fmtMoney(r.revenue)}</strong></td>
              <td class="right num">${fmtDiffBadge({ current: r.revenue, previous: r.prevRevenue, delta: r.revenue - r.prevRevenue, deltaPct: r.revenueDeltaPct }, { money: true })}</td>
              ${showProfitCol ? `<td class="right num">${r.hasCostData ? fmtMoney(r.profit) : '—'}</td>` : ''}
              <td class="right num">${fmtMoney(r.due)}</td>
              <td class="center num">${r.cancelRatePct}%</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
      }
      ${
        isIndividualStaff && data.focusedStaffOrders.length > 0
          ? `<h3 class="sub-title">${isBn ? `${esc(data.focusedStaffName)}-এর এই মাসের অর্ডার তালিকা (${data.focusedStaffOrders.length}টি)` : `${esc(data.focusedStaffName)}'s Monthly Orders (${data.focusedStaffOrders.length})`}</h3>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${isBn ? 'তারিখ' : 'Date'}</th>
            <th>${isBn ? 'কাস্টমার' : 'Customer'}</th>
            <th>${isBn ? 'কোড' : 'Items'}</th>
            <th class="right">${isBn ? 'বিল' : 'Total'}</th>
            <th class="center">${isBn ? 'স্ট্যাটাস' : 'Status'}</th>
          </tr>
        </thead>
        <tbody>
          ${data.focusedStaffOrders
            .map((o, i) => {
              const dt = new Date(o.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
              const stLabel = getOrderStatusLabel(o.status, lang);
              const stage = normalizeOrderStatus(o.status) === 'order_cancelled' ? getOrderCancelStage(o) : null;
              const displayPhone = data.maskPhone ? maskPhoneNumber(o.phone) : o.phone;
              const codes = (o.items || []).map((it) => formatCompactItemCode(it)).join(' ');
              return `<tr class="${i % 2 === 1 ? 'alt' : ''}">
                <td class="num"><strong>#${o.order_no > 0 ? o.order_no : 'Q'}</strong></td>
                <td class="num">${dt}</td>
                <td><strong>${esc(o.name)}</strong><div class="sub num">${esc(displayPhone)}</div></td>
                <td>${esc(codes || '—')}</td>
                <td class="right num">${fmtMoney(o.total)}</td>
                <td class="center">${esc(stLabel)}${stage ? `<div class="sub">${esc(getCancelStageLabel(stage, lang))}</div>` : ''}</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>`
          : ''
      }
    </section>`);
  }

  // 3. Inventory & Product Sales Audit (with physical count blank columns)
  if (sections.inventory) {
    const showProfitCol = data.canViewProfit && data.productRows.some((r) => r.hasCostData);
    parts.push(`<section class="${nextSectionClass()}">
      <h2 class="sec-title">3. ${isBn ? 'ইনভেন্টরি ও প্রোডাক্ট হিসাব (হাতে গুনে মেলানোর শিট)' : 'Inventory & Product Sales Audit Sheet'}</h2>
      <p class="sec-sub">${isBn ? 'ফটোকপি করে গুদামের প্রকৃত স্টক কলমে লিখে মিলিয়ে নিন' : 'Print & photocopy for month-end physical stock counting'}</p>
      ${
        data.productRows.length === 0
          ? `<div class="empty">${isBn ? 'কোনো প্রোডাক্ট পাওয়া যায়নি।' : 'No products found.'}</div>`
          : `<table>
        <thead>
          <tr>
            <th>${isBn ? 'কোড' : 'Code'}</th>
            <th>${isBn ? 'প্রোডাক্টের নাম' : 'Product'}</th>
            <th class="center">${isBn ? 'বিক্রি (গত মাস)' : 'Sold (Prev)'}</th>
            <th class="center">${isBn ? 'রিট.' : 'Ret'}</th>
            <th class="right">${isBn ? 'আয়' : 'Revenue'}</th>
            ${showProfitCol ? `<th class="right">${isBn ? 'লাভ' : 'Profit'}</th>` : ''}
            <th class="center write-col">${isBn ? 'হাতে গোনা স্টক' : 'Phys. Count'}</th>
            <th class="center write-col">${isBn ? 'মিল / ঘাটতি' : 'Diff'}</th>
            <th class="write-col">${isBn ? 'মন্তব্য' : 'Remarks'}</th>
          </tr>
        </thead>
        <tbody>
          ${data.productRows
            .map(
              (r, i) => `<tr class="${i % 2 === 1 ? 'alt' : ''}">
              <td class="num"><strong>${esc(r.code)}</strong></td>
              <td>${esc(r.name)}</td>
              <td class="center num"><strong>${r.soldQty}</strong> <span class="sub">(${r.prevSoldQty})</span></td>
              <td class="center num">${r.returnedQty || '—'}</td>
              <td class="right num">${fmtMoney(r.revenue)}</td>
              ${showProfitCol ? `<td class="right num">${r.hasCostData ? fmtMoney(r.netProfit) : '—'}</td>` : ''}
              <td class="write-box">&nbsp;</td>
              <td class="write-box">&nbsp;</td>
              <td class="write-box">&nbsp;</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
      }
    </section>`);
  }

  // 4. District Breakdown
  if (sections.districts) {
    parts.push(`<section class="${nextSectionClass()}">
      <h2 class="sec-title">4. ${isBn ? 'জেলাভিত্তিক অর্ডার ও রিটার্ন বিশ্লেষণ' : 'District-wise Sales & Return Breakdown'}</h2>
      <p class="sec-sub">${isBn ? 'কোন জেলায় কত অর্ডার, বিক্রি, ক্যানসেল ও গত মাসের সাথে তুলনা' : 'Orders, revenue, returns, and MoM shift per district'}</p>
      ${
        data.districtRows.length === 0
          ? `<div class="empty">${isBn ? 'জেলাভিত্তিক ডেটা নেই।' : 'No district data available.'}</div>`
          : `<table>
        <thead>
          <tr>
            <th>${isBn ? 'জেলা' : 'District'}</th>
            <th class="center">${isBn ? 'অর্ডার (গত মাস)' : 'Orders (Prev)'}</th>
            <th class="center">${isBn ? 'পার্থক্য' : 'Δ'}</th>
            <th class="center">${isBn ? 'ডেলি./ক্যান./রিট.' : 'Del/Can/Ret'}</th>
            <th class="center">${isBn ? 'রিটার্ন %' : 'Return %'}</th>
            <th class="right">${isBn ? 'মোট বিক্রি' : 'Revenue'}</th>
            <th class="right">${isBn ? 'ক্ষতির অংক' : 'Lost Value'}</th>
          </tr>
        </thead>
        <tbody>
          ${data.districtRows
            .map(
              (r, i) => `<tr class="${i % 2 === 1 ? 'alt' : ''}">
              <td><strong>${esc(isBn ? r.districtBn : r.districtEn)}</strong></td>
              <td class="center num"><strong>${r.orders}</strong> <span class="sub">(${r.prevOrders})</span></td>
              <td class="center num">${r.ordersDelta > 0 ? `+${r.ordersDelta}` : r.ordersDelta}</td>
              <td class="center num">${r.delivered} / ${r.cancelled} / ${r.returned}</td>
              <td class="center num"><strong>${r.returnRatePct}%</strong></td>
              <td class="right num">${fmtMoney(r.revenue)}</td>
              <td class="right num">${r.lostAmount > 0 ? fmtMoney(r.lostAmount) : '—'}</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
      }
    </section>`);
  }

  // 5. Risky Customers Watchlist
  if (sections.risky) {
    parts.push(`<section class="${nextSectionClass()}">
      <h2 class="sec-title">5. ${isBn ? 'ঝুঁকিপূর্ণ কাস্টমার তালিকা (সতর্কতা শিট)' : 'Risky Customers Watchlist'}</h2>
      <p class="sec-sub">${isBn ? 'অর্ডার কনফার্মের আগে এই তালিকা দেখে অ্যাডভান্স নিশ্চিত করুন' : 'Verify advance payment before shipping orders from this watchlist'}</p>
      ${
        data.riskyCustomers.length === 0
          ? `<div class="empty">${isBn ? 'এই মুহূর্তে কোনো ঝুঁকিপূর্ণ কাস্টমার চিহ্নিত নেই।' : 'No risky customers flagged.'}</div>`
          : `<table>
        <thead>
          <tr>
            <th>${isBn ? 'কাস্টমার ও ফোন' : 'Customer & Phone'}</th>
            <th>${isBn ? 'জেলা' : 'District'}</th>
            <th class="center">${isBn ? 'মোট/ক্যান.(কুরিয়ার)' : 'Tot/Can(Post)'}</th>
            <th class="center">${isBn ? 'রেট %' : 'Rate %'}</th>
            <th class="right">${isBn ? 'বাকি' : 'Due'}</th>
            <th>${isBn ? 'কারণ ও CRM নোট' : 'Reason & CRM Note'}</th>
          </tr>
        </thead>
        <tbody>
          ${data.riskyCustomers
            .map((c, i) => {
              const reasons = isBn ? c.riskReasonsBn : c.riskReasonsEn;
              const tags = isBn ? c.crmTagsBn : c.crmTagsEn;
              const notesParts = [...reasons, ...tags, c.crmNote].filter(Boolean);
              return `<tr class="${i % 2 === 1 ? 'alt' : ''}">
              <td><strong>${esc(c.name)}</strong><div class="sub num">${esc(c.phone || '—')}</div></td>
              <td>${esc(isBn ? c.districtBn : c.districtEn)}</td>
              <td class="center num">${c.lifetimeOrders} / ${c.cancelledLifetime} (${c.postCancelsLifetime})</td>
              <td class="center num"><strong>${c.cancelRateLifetime}%</strong></td>
              <td class="right num">${c.lifetimeDue > 0 ? fmtMoney(c.lifetimeDue) : '—'}</td>
              <td>${esc(notesParts.join(' · ') || '—')}</td>
            </tr>`;
            })
            .join('')}
        </tbody>
      </table>`
      }
    </section>`);
  }

  // 6. Complete Monthly Customer Directory
  if (sections.customers) {
    parts.push(`<section class="${nextSectionClass()}">
      <h2 class="sec-title">6. ${isBn ? `মাসিক কাস্টমার তালিকা (${data.monthlyCustomers.length} জন)` : `Monthly Customer Directory (${data.monthlyCustomers.length})`}</h2>
      <p class="sec-sub">${isBn ? `${monthLabel} মাসে অর্ডার করা সকল কাস্টমারের রেকর্ড` : `All customers who placed orders in ${monthLabel}`}</p>
      ${
        data.monthlyCustomers.length === 0
          ? `<div class="empty">${isBn ? 'এই মাসে কোনো কাস্টমার অর্ডার করেনি।' : 'No customers ordered this month.'}</div>`
          : `<table>
        <thead>
          <tr>
            <th>#</th>
            <th>${isBn ? 'কাস্টমার ও ফোন' : 'Customer & Phone'}</th>
            <th>${isBn ? 'জেলা ও ঠিকানা' : 'District & Address'}</th>
            <th class="center">${isBn ? 'অর্ডার/পিস' : 'Ord/Pcs'}</th>
            <th class="right">${isBn ? 'খরচ' : 'Spend'}</th>
            <th class="right">${isBn ? 'বাকি' : 'Due'}</th>
            <th class="center">${isBn ? 'ধরন' : 'Type'}</th>
            <th>${isBn ? 'নোট/ট্যাগ' : 'Note/Tags'}</th>
          </tr>
        </thead>
        <tbody>
          ${data.monthlyCustomers
            .map((c, i) => {
              const tags = isBn ? c.crmTagsBn : c.crmTagsEn;
              const noteStr = [...tags, c.crmNote].filter(Boolean).join(' · ');
              return `<tr class="${i % 2 === 1 ? 'alt' : ''}">
              <td class="num">${i + 1}</td>
              <td><strong>${esc(c.name)}</strong><div class="sub num">${esc(c.phone || '—')}</div></td>
              <td><strong>${esc(isBn ? c.districtBn : c.districtEn)}</strong>${c.address ? `<div class="sub">${esc(c.address.slice(0, 70))}</div>` : ''}</td>
              <td class="center num">${c.ordersInMonth} / ${c.pcsInMonth}</td>
              <td class="right num"><strong>${fmtMoney(c.spendInMonth)}</strong></td>
              <td class="right num">${c.dueInMonth > 0 ? fmtMoney(c.dueInMonth) : '—'}</td>
              <td class="center"><strong>${esc(segmentLabel(c.segment, isBn))}</strong></td>
              <td>${esc(noteStr || '—')}</td>
            </tr>`;
            })
            .join('')}
        </tbody>
      </table>`
      }
    </section>`);
  }

  // 7. Signatures & Approval Block
  if (sections.signatures) {
    parts.push(`<section class="sig-wrap">
      <div class="sig-grid">
        <div class="sig-box"><div class="sig-line"></div><strong>${isBn ? 'প্রস্তুতকারক (Prepared By)' : 'Prepared By'}</strong><div class="sub">${isBn ? 'নাম ও তারিখ' : 'Name & Date'}</div></div>
        <div class="sig-box"><div class="sig-line"></div><strong>${isBn ? 'যাচাইকারী (Checked By)' : 'Checked By'}</strong><div class="sub">${isBn ? 'নাম ও তারিখ' : 'Name & Date'}</div></div>
        <div class="sig-box"><div class="sig-line"></div><strong>${isBn ? 'মালিকের অনুমোদন (Owner Approval)' : 'Owner Approval'}</strong><div class="sub">${isBn ? 'স্বাক্ষর, সিল ও তারিখ' : 'Signature, Stamp & Date'}</div></div>
      </div>
    </section>`);
  }

  const reportTitle = isIndividualStaff
    ? isBn
      ? `মাসিক ব্যক্তিগত রিপোর্ট — ${data.focusedStaffName} (${monthLabel})`
      : `Personal Monthly Sheet — ${data.focusedStaffName} (${monthLabel})`
    : isBn
      ? `মাসিক ক্লোজিং ও ইনভেন্টরি অডিট — ${monthLabel}`
      : `Monthly Closing & Inventory Audit — ${monthLabel}`;

  return `<!doctype html>
  <html lang="${isBn ? 'bn' : 'en'}">
    <head>
      <meta charset="utf-8" />
      <title>${esc(company.name || 'SheVeils')} — ${esc(reportTitle)}</title>
      <style>
        * { box-sizing: border-box; letter-spacing: 0 !important; }
        html, body {
          margin: 0;
          padding: 0;
          background: #ffffff;
          color: #000000;
          font-family: 'Noto Sans Bengali', 'SolaimanLipi', 'Kalpurush', system-ui, sans-serif;
          font-size: 7.9pt;
          line-height: 1.3;
        }
        .sheet { width: 100%; padding: 8px 10px; }
        .top-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 2.5px solid #000;
          padding-bottom: 7px;
          margin-bottom: 10px;
          gap: 10px;
        }
        .brand { display: flex; align-items: center; gap: 10px; }
        .doc-title { font-size: 12pt; font-weight: 800; margin: 0; }
        .doc-meta { text-align: right; font-size: 7.4pt; }
        .section { margin-top: 12px; }
        .sec-title {
          font-size: 9.8pt;
          font-weight: 800;
          margin: 0 0 2px;
          padding: 3px 7px;
          background: #e8e8e8;
          border-left: 3.5px solid #000;
        }
        .sub-title { font-size: 8.6pt; font-weight: 800; margin: 10px 0 4px; }
        .sec-sub { font-size: 7.3pt; color: #222; margin: 2px 0 6px; }
        .kpi-strip {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 6px;
          margin-bottom: 8px;
          break-inside: avoid;
        }
        .kpi {
          border: 1.3px solid #000;
          padding: 5px 6px;
          text-align: center;
          background: #fff;
        }
        .kpi-l { font-size: 6.9pt; font-weight: 700; color: #222; }
        .kpi-v { font-size: 10.5pt; font-weight: 800; margin: 2px 0; font-variant-numeric: tabular-nums; }
        .kpi-d { font-size: 6.8pt; color: #222; }
        table { width: 100%; border-collapse: collapse; table-layout: auto; }
        thead { display: table-header-group; }
        tr { break-inside: avoid; page-break-inside: avoid; }
        th, td {
          border: 1px solid #000;
          padding: 3.5px 5px;
          vertical-align: top;
          text-align: left;
          overflow-wrap: anywhere;
        }
        th {
          background: #ededed;
          font-size: 7.3pt;
          font-weight: 800;
        }
        tr.alt td { background: #f7f7f7; }
        .right { text-align: right; }
        .center { text-align: center; }
        .num { font-variant-numeric: tabular-nums; }
        .sub { font-size: 6.6pt; color: #222; }
        .delta { font-weight: 700; font-size: 7.1pt; white-space: nowrap; }
        .delta.up { color: #000; }
        .delta.down { color: #000; text-decoration: underline; }
        .delta.flat { color: #444; font-weight: 600; }
        .write-col { min-width: 58px; }
        .write-box { height: 20px; background: #fff !important; }
        .empty { border: 1px dashed #666; padding: 8px; text-align: center; font-size: 7.5pt; color: #333; }
        .sig-wrap { margin-top: 22px; break-inside: avoid; page-break-inside: avoid; }
        .sig-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
        .sig-box { text-align: center; font-size: 7.6pt; }
        .sig-line { border-bottom: 1.3px solid #000; height: 28px; margin-bottom: 4px; }
        .footer {
          margin-top: 12px;
          padding-top: 6px;
          border-top: 1px solid #888;
          text-align: center;
          font-size: 6.9pt;
          color: #222;
          font-weight: 700;
        }
        @media print {
          html, body {
            background: #fff !important;
            color: #000 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .sheet { padding: 0; }
          .page-break { page-break-before: always; break-before: page; }
          th { background: #ededed !important; }
          .sec-title { background: #e8e8e8 !important; }
          @page {
            size: A4 portrait;
            margin: 8mm;
            @bottom-right {
              content: "${isBn ? 'পাতা ' : 'Page '}" counter(page) " / " counter(pages);
              font-size: 7pt;
              color: #000;
            }
          }
        }
      </style>
    </head>
    <body>
      <div class="sheet">
        <header class="top-header">
          <div class="brand">
            ${logoHtml}
            <div>
              <h1 class="doc-title">${esc(reportTitle)}</h1>
              <div class="sub">${esc(company.name || 'SheVeils')}${company.phone ? ` · ${esc(company.phone)}` : ''}${company.address ? ` · ${esc(company.address)}` : ''}</div>
            </div>
          </div>
          <div class="doc-meta">
            <div><strong>${isBn ? 'তুলনা:' : 'Compared:'}</strong> ${esc(monthLabel)} vs ${esc(prevLabel)}</div>
            <div><strong>${isBn ? 'প্রিন্ট:' : 'Printed:'}</strong> ${esc(printedAt)}</div>
            <div><strong>${isBn ? 'কপি:' : 'Copy:'}</strong> ${isIndividualStaff ? esc(data.focusedStaffName) : isBn ? 'পূর্ণাঙ্গ অডিট প্যাক' : 'Full Audit Pack'}</div>
          </div>
        </header>

        ${parts.join('\n')}

        <div class="footer">${esc(CATALOG_BRAND_SLOGAN)} · ${isBn ? 'ফটোকপি ও সংরক্ষণযোগ্য মাসিক রেকর্ড' : 'Photocopy-ready Monthly Business Archive'}</div>
      </div>
    </body>
  </html>`;
}
