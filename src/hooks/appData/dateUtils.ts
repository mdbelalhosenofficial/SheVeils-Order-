import { filterAndSortOrdersBySearch } from '@/lib/orderSearch';
import { normalizeOrderStatus } from '@/lib/orderStatus';
import type { Order, OrderSource, OrderStatus } from '@/types';

export type DateFilterKind = 'all' | 'today' | 'week' | 'month';

export interface OrdersQueryParams {
  search: string;
  dateFilter: DateFilterKind;
  statusFilter: OrderStatus | 'all';
  sourceFilter: OrderSource | 'all';
  staffFilter?: string | 'all';
}

export interface OrdersAuthScope {
  userId?: string | null;
  isOwner: boolean;
}

export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export function getDhakaTodayRange(nowMs = Date.now()): {
  dateKey: string;
  startIso: string;
  endIso: string;
  startMs: number;
  endMs: number;
} {
  const dhaka = new Date(nowMs + DHAKA_OFFSET_MS);
  const y = dhaka.getUTCFullYear();
  const m = dhaka.getUTCMonth();
  const d = dhaka.getUTCDate();
  const startMs = Date.UTC(y, m, d, 0, 0, 0, 0) - DHAKA_OFFSET_MS;
  const endMs = Date.UTC(y, m, d, 23, 59, 59, 999) - DHAKA_OFFSET_MS;
  const dateKey = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return {
    dateKey,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    startMs,
    endMs,
  };
}

export function getDateRangeIso(kind: DateFilterKind): { from?: string; to?: string } {
  const dhaka = new Date(Date.now() + DHAKA_OFFSET_MS);
  const y = dhaka.getUTCFullYear();
  const m = dhaka.getUTCMonth();
  const d = dhaka.getUTCDate();
  if (kind === 'today') {
    const start = new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - DHAKA_OFFSET_MS);
    return { from: start.toISOString() };
  }
  if (kind === 'week') {
    const start = new Date(Date.UTC(y, m, d - 6, 0, 0, 0, 0) - DHAKA_OFFSET_MS);
    return { from: start.toISOString() };
  }
  if (kind === 'month') {
    const start = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0) - DHAKA_OFFSET_MS);
    return { from: start.toISOString() };
  }
  return {};
}

export function filterOrdersLocally(
  orders: Order[],
  params: OrdersQueryParams,
  authScope?: OrdersAuthScope,
): Order[] {
  const { from } = getDateRangeIso(params.dateFilter);
  const fromMs = from ? new Date(from).getTime() : 0;

  const base = orders.filter((o) => {
    if (o.deleted_at) return false;
    if (authScope) {
      if (!authScope.isOwner) {
        if (!authScope.userId || o.created_by !== authScope.userId) return false;
      } else if (params.staffFilter && params.staffFilter !== 'all') {
        if (o.created_by !== params.staffFilter) return false;
      }
    }
    if (params.statusFilter !== 'all' && normalizeOrderStatus(o.status) !== params.statusFilter) {
      return false;
    }
    if (params.sourceFilter !== 'all' && o.source !== params.sourceFilter) return false;
    if (fromMs > 0 && new Date(o.created_at).getTime() < fromMs) return false;
    return true;
  });

  if (!params.search.trim()) return base;
  return filterAndSortOrdersBySearch(base, params.search);
}

export function getStableTodayEndIso(): string {
  return getDhakaTodayRange().endIso;
}
