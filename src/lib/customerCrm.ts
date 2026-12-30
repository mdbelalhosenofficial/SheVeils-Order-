import { BD_DISTRICTS, normalizeLocationText } from './bdLocations';
import { getDueAmount } from './format';
import { normalizeSearchInput, normalizeBdPhoneFragment } from './orderSearch';
import { getOrderCancelStage, normalizeOrderStatus } from './orderStatus';
import { normalizeBdPhone } from './phone';
import type { Order, OrderLocation, OrderSource } from '@/types';

export type CustomerSegment = 'vip' | 'repeat' | 'new' | 'risky';
export type CustomerSortBy = 'spent' | 'orders' | 'recent' | 'cancel_rate';

export interface CustomerProfile {
  key: string;
  name: string;
  phone: string;
  phoneNorm: string;
  address: string;
  district: string;
  districtBn: string;
  location: OrderLocation;
  sources: OrderSource[];
  totalOrders: number;
  deliveredOrders: number;
  activeOrders: number;
  cancelledOrders: number;
  preCourierCancels: number;
  postCourierCancels: number;
  totalSpent: number;
  deliveredSpent: number;
  totalDue: number;
  avgOrderValue: number;
  successRate: number | null; // null if no delivered or cancelled orders yet
  cancelRate: number;
  firstOrderAt: string;
  lastOrderAt: string;
  daysSinceLastOrder: number;
  segment: CustomerSegment;
  orders: Order[];
}

export interface CrmSummary {
  totalCustomers: number;
  vipCount: number;
  repeatCount: number;
  newCount: number;
  riskyCount: number;
  totalLtv: number;
  totalDue: number;
  repeatRate: number;
}

const DELIVERED_SET = new Set(['order_delivered', 'order_completed', 'partly_delivered']);
const CANCELLED_SET = new Set(['order_cancelled', 'order_returned']);

// Build fast exact district alias index once (avoids slow fuzzy matching across thousands of orders).
const DISTRICT_ALIAS_LIST: Array<{ en: string; bn: string; aliasNorm: string }> = (() => {
  const out: Array<{ en: string; bn: string; aliasNorm: string }> = [];
  for (const d of BD_DISTRICTS) {
    const names = new Set<string>([d.en, d.bn, ...(d.aliases || [])]);
    for (const raw of names) {
      const norm = normalizeLocationText(raw);
      if (norm.length >= 3) {
        out.push({ en: d.en, bn: d.bn, aliasNorm: norm });
      }
    }
  }
  // Longer aliases match first (e.g., "cox's bazar" before "bazar").
  out.sort((a, b) => b.aliasNorm.length - a.aliasNorm.length);
  return out;
})();

export function detectDistrictFast(
  address: string,
  location: OrderLocation,
): { en: string; bn: string } {
  const norm = normalizeLocationText(address || '');
  if (norm) {
    const tokens = new Set(
      norm
        .replace(/[,.;:/()\[\]{}|\\!?\-–—\n\r]+/g, ' ')
        .split(/\s+/)
        .filter(Boolean),
    );
    for (const entry of DISTRICT_ALIAS_LIST) {
      if (entry.aliasNorm.includes(' ')) {
        if (norm.includes(entry.aliasNorm)) return { en: entry.en, bn: entry.bn };
      } else if (tokens.has(entry.aliasNorm)) {
        return { en: entry.en, bn: entry.bn };
      }
    }
  }
  if (location === 'inside') {
    return { en: 'Dhaka', bn: 'ঢাকা' };
  }
  return { en: '', bn: '' };
}

export function classifyCustomerSegment(stats: {
  deliveredOrders: number;
  cancelledOrders: number;
  postCourierCancels: number;
  nonCancelledOrders: number;
  totalOrders: number;
  totalSpent: number;
}): CustomerSegment {
  const cancelRate = stats.totalOrders > 0 ? (stats.cancelledOrders / stats.totalOrders) * 100 : 0;

  const isRisky =
    (stats.postCourierCancels >= 1 && stats.deliveredOrders === 0) ||
    (stats.cancelledOrders >= 2 && cancelRate >= 50) ||
    (stats.postCourierCancels >= 2 && stats.cancelledOrders >= stats.deliveredOrders);

  if (isRisky) return 'risky';

  const isVip =
    stats.deliveredOrders >= 3 ||
    (stats.totalSpent >= 5000 && stats.nonCancelledOrders >= 2) ||
    (stats.deliveredOrders >= 2 && stats.totalSpent >= 3500);

  if (isVip) return 'vip';

  if (stats.nonCancelledOrders >= 2) return 'repeat';

  return 'new';
}

export function getCustomerKey(order: Pick<Order, 'phone' | 'phone_norm' | 'name'>): string {
  const normPhone = normalizeBdPhone(order.phone_norm || order.phone || '');
  if (normPhone && normPhone.length >= 8) return `p:${normPhone}`;
  const cleanName = normalizeSearchInput(order.name || '');
  return cleanName ? `n:${cleanName}` : 'u:unknown';
}

export function buildCustomerProfiles(orders: Order[], nowMs = Date.now()): CustomerProfile[] {
  const buckets = new Map<string, Order[]>();
  const seenOrderIds = new Set<string>();

  for (const order of orders) {
    if (!order || order.deleted_at) continue;
    if (order.id) {
      if (seenOrderIds.has(order.id)) continue;
      seenOrderIds.add(order.id);
    }
    const key = getCustomerKey(order);
    const list = buckets.get(key);
    if (list) list.push(order);
    else buckets.set(key, [order]);
  }

  const profiles: CustomerProfile[] = [];

  for (const [key, group] of buckets.entries()) {
    group.sort((a, b) =>
      String(b.created_at || '').localeCompare(String(a.created_at || '')),
    );

    const latest = group[0];
    const oldest = group[group.length - 1];

    const name =
      group.find((o) => String(o.name || '').trim())?.name?.trim() || 'Unknown Customer';
    const phone =
      group.find((o) => String(o.phone || '').trim())?.phone?.trim() || '';
    const phoneNorm = normalizeBdPhone(latest.phone_norm || phone);
    const address =
      group.find((o) => String(o.address || '').trim())?.address?.trim() || '';
    const location: OrderLocation = latest.location === 'inside' ? 'inside' : 'outside';
    const dist = detectDistrictFast(address, location);

    const sourceCounts = new Map<OrderSource, number>();
    let deliveredOrders = 0;
    let activeOrders = 0;
    let cancelledOrders = 0;
    let preCourierCancels = 0;
    let postCourierCancels = 0;
    let totalSpent = 0;
    let deliveredSpent = 0;
    let totalDue = 0;

    for (const o of group) {
      if (o.source) {
        sourceCounts.set(o.source, (sourceCounts.get(o.source) || 0) + 1);
      }
      const st = normalizeOrderStatus(o.status);
      const orderTotal = Math.max(0, Number(o.total) || 0);

      if (DELIVERED_SET.has(st)) {
        deliveredOrders += 1;
        totalSpent += orderTotal;
        deliveredSpent += orderTotal;
        totalDue += getDueAmount(o);
      } else if (CANCELLED_SET.has(st)) {
        cancelledOrders += 1;
        const stage = getOrderCancelStage(o);
        if (stage === 'post_courier') postCourierCancels += 1;
        else preCourierCancels += 1;
      } else {
        activeOrders += 1;
        totalSpent += orderTotal;
        totalDue += getDueAmount(o);
      }
    }

    const totalOrders = group.length;
    const nonCancelledOrders = totalOrders - cancelledOrders;
    const finalizedCount = deliveredOrders + cancelledOrders;
    const successRate =
      finalizedCount > 0 ? Math.round((deliveredOrders / finalizedCount) * 100) : null;
    const cancelRate =
      totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 100) : 0;
    const avgOrderValue =
      nonCancelledOrders > 0 ? Math.round(totalSpent / nonCancelledOrders) : 0;

    const lastMs = Date.parse(latest.created_at || '');
    const daysSinceLastOrder = Number.isFinite(lastMs)
      ? Math.max(0, Math.floor((nowMs - lastMs) / 86_400_000))
      : 0;

    const sources = Array.from(sourceCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([src]) => src);

    const segment = classifyCustomerSegment({
      deliveredOrders,
      cancelledOrders,
      postCourierCancels,
      nonCancelledOrders,
      totalOrders,
      totalSpent,
    });

    profiles.push({
      key,
      name,
      phone,
      phoneNorm,
      address,
      district: dist.en,
      districtBn: dist.bn,
      location,
      sources,
      totalOrders,
      deliveredOrders,
      activeOrders,
      cancelledOrders,
      preCourierCancels,
      postCourierCancels,
      totalSpent,
      deliveredSpent,
      totalDue,
      avgOrderValue,
      successRate,
      cancelRate,
      firstOrderAt: oldest.created_at || '',
      lastOrderAt: latest.created_at || '',
      daysSinceLastOrder,
      segment,
      orders: group,
    });
  }

  return profiles;
}

export function computeCrmSummary(customers: CustomerProfile[]): CrmSummary {
  let vipCount = 0;
  let repeatCount = 0;
  let newCount = 0;
  let riskyCount = 0;
  let totalLtv = 0;
  let totalDue = 0;

  for (const c of customers) {
    if (c.segment === 'vip') vipCount += 1;
    else if (c.segment === 'repeat') repeatCount += 1;
    else if (c.segment === 'risky') riskyCount += 1;
    else newCount += 1;
    totalLtv += c.totalSpent;
    totalDue += c.totalDue;
  }

  const totalCustomers = customers.length;
  const repeatRate =
    totalCustomers > 0
      ? Math.round(((vipCount + repeatCount) / totalCustomers) * 100)
      : 0;

  return {
    totalCustomers,
    vipCount,
    repeatCount,
    newCount,
    riskyCount,
    totalLtv,
    totalDue,
    repeatRate,
  };
}

export function filterAndSortCustomers(
  customers: CustomerProfile[],
  opts: {
    search?: string;
    segment?: 'all' | CustomerSegment;
    sortBy?: CustomerSortBy;
  },
): CustomerProfile[] {
  const seg = opts.segment || 'all';
  const sortBy = opts.sortBy || 'spent';
  const rawSearch = normalizeSearchInput(opts.search || '');
  const phoneDigits = normalizeBdPhoneFragment(rawSearch);
  const isPhoneLike = /^[\d+\-()\s]+$/.test(rawSearch) && phoneDigits.length > 0;
  const tokens = rawSearch ? rawSearch.split(/\s+/).filter(Boolean) : [];

  const filtered = customers.filter((c) => {
    if (seg !== 'all' && c.segment !== seg) return false;
    if (!rawSearch) return true;

    if (isPhoneLike) {
      return (
        c.phoneNorm.includes(phoneDigits) ||
        normalizeBdPhoneFragment(c.phone).includes(phoneDigits)
      );
    }

    const haystack = normalizeSearchInput(
      `${c.name} ${c.phone} ${c.phoneNorm} ${c.district} ${c.districtBn} ${c.address}`,
    );
    return tokens.every((t) => haystack.includes(t));
  });

  filtered.sort((a, b) => {
    if (sortBy === 'orders') {
      if (b.totalOrders !== a.totalOrders) return b.totalOrders - a.totalOrders;
      return b.totalSpent - a.totalSpent;
    }
    if (sortBy === 'recent') {
      return String(b.lastOrderAt || '').localeCompare(String(a.lastOrderAt || ''));
    }
    if (sortBy === 'cancel_rate') {
      if (b.cancelRate !== a.cancelRate) return b.cancelRate - a.cancelRate;
      return b.cancelledOrders - a.cancelledOrders;
    }
    // default: spent (LTV)
    if (b.totalSpent !== a.totalSpent) return b.totalSpent - a.totalSpent;
    return b.totalOrders - a.totalOrders;
  });

  return filtered;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCustomersCsv(
  customers: CustomerProfile[],
  phoneFormatter: (phone: string) => string = (p) => p,
): string {
  const headers = [
    'Name',
    'Phone',
    'Segment',
    'District',
    'Address',
    'Total Orders',
    'Delivered',
    'Pre-Courier Cancel',
    'Post-Courier Cancel',
    'Success Rate %',
    'Total Spent (BDT)',
    'Due (BDT)',
    'Last Order Date',
  ];
  const rows = customers.map((c) => [
    c.name,
    phoneFormatter(c.phone),
    c.segment.toUpperCase(),
    c.district || c.districtBn || '',
    c.address,
    c.totalOrders,
    c.deliveredOrders,
    c.preCourierCancels,
    c.postCourierCancels,
    c.successRate ?? '',
    c.totalSpent,
    c.totalDue,
    c.lastOrderAt ? c.lastOrderAt.slice(0, 10) : '',
  ]);
  return (
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n')
  );
}
