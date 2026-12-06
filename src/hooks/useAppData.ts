import { useEffect, useCallback, useRef, useState, useSyncExternalStore } from 'react';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { normalizeBdPhone } from '@/lib/phone';
import {
  getOrderStatusLabel,
  normalizeOrderStatus,
  toLegacyStatusFallback,
} from '@/lib/orderStatus';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { useI18n } from '@/i18n';
import {
  enqueuePendingOrder,
  flushPendingOrders,
  getPendingOrders,
  pendingPayloadToOptimisticOrder,
  removePendingOrder,
} from '@/lib/offlineQueue';
import {
  markReviewAskedLocal,
  readCachedOrdersSnapshot,
  readLocalJson,
  readReviewAskedSet,
  writeCachedOrdersSnapshot,
  writeLocalJson,
} from '@/lib/localCache';
import { queryClient as globalQueryClient } from '@/lib/queryClient';
import { writeLocalDutySchedule } from '@/lib/duty';
import type {
  AppSettings,
  CustomerLookupResult,
  DutySchedule,
  Order,
  OrderEvent,
  OrderSource,
  OrderStatus,
  OwnerSettings,
  PendingOrderPayload,
  Product,
  ProductCost,
  ProfitSummary,
  SalesSummary,
  SavedMessage,
  SizeOption,
  StaffMember,
} from '@/types';

// ============================================================================
// Sync & Offline Queue Store (Zero-Loop Snapshot)
// ============================================================================

export type SyncStateKind = 'synced' | 'syncing' | 'offline' | 'error';

interface SyncStoreSnapshot {
  online: boolean;
  realtimeConnected: boolean;
  syncing: boolean;
  pendingOrders: PendingOrderPayload[];
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

let syncSnapshot: SyncStoreSnapshot = {
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  realtimeConnected: false,
  syncing: false,
  pendingOrders: [],
  pendingCount: 0,
  failedCount: 0,
  lastSyncedAt: null,
  lastError: null,
};

const syncListeners = new Set<() => void>();

function updateSyncSnapshot(patch: Partial<SyncStoreSnapshot>) {
  syncSnapshot = { ...syncSnapshot, ...patch };
  syncListeners.forEach((fn) => fn());
}

export function useSyncStore() {
  return useSyncExternalStore(
    (cb) => {
      syncListeners.add(cb);
      return () => {
        syncListeners.delete(cb);
      };
    },
    () => syncSnapshot,
  );
}

export function getSyncStateKind(s: SyncStoreSnapshot): SyncStateKind {
  if (!s.online) return 'offline';
  if (s.lastError || s.failedCount > 0) return 'error';
  if (s.syncing || s.pendingCount > 0) return 'syncing';
  return 'synced';
}

export async function refreshPendingQueueStats(): Promise<PendingOrderPayload[]> {
  const queue = await getPendingOrders();
  updateSyncSnapshot({
    pendingOrders: queue,
    pendingCount: queue.length,
    failedCount: queue.filter((q) => q._failed).length,
  });
  return queue;
}

// ============================================================================
// Row Mapper (Supports BOTH PostgREST `order_items` and RPC `items`)
// ============================================================================

function getCachedStaffMap(): Map<string, string> {
  const map = new Map<string, string>();
  const staffList =
    globalQueryClient.getQueryData<StaffMember[]>(['staff_list']) ||
    readLocalJson<StaffMember[]>('staff') ||
    [];
  for (const s of staffList) {
    map.set(s.id, s.name);
  }
  return map;
}

function getCachedProductImageMap(): { byId: Map<string, string>; byName: Map<string, string> } {
  const byId = new Map<string, string>();
  const byName = new Map<string, string>();
  const products =
    globalQueryClient.getQueryData<Product[]>(['products']) ||
    readLocalJson<Product[]>('products') ||
    [];
  for (const p of products) {
    if (p.image_path) {
      byId.set(p.id, p.image_path);
      byName.set(p.name.toLowerCase(), p.image_path);
    }
  }
  return { byId, byName };
}

interface OrderRowMapperContext {
  staffMap: Map<string, string>;
  imgMaps: { byId: Map<string, string>; byName: Map<string, string> };
  reviewSet: Set<string>;
}

function createOrderRowMapperContext(): OrderRowMapperContext {
  return {
    staffMap: getCachedStaffMap(),
    imgMaps: getCachedProductImageMap(),
    reviewSet: readReviewAskedSet(),
  };
}

function mapOrderRow(
  row: Record<string, unknown>,
  ctx: OrderRowMapperContext = createOrderRowMapperContext(),
): Order {
  const { staffMap, imgMaps } = ctx;

  const rawItems = Array.isArray(row.order_items)
    ? row.order_items
    : Array.isArray(row.items)
      ? row.items
      : [];

  const items = rawItems.map((it: Record<string, unknown>) => {
    const prodId = (it.product_id as string | null) ?? null;
    const itemName = String(it.name || '');
    const joinedImg = (it.products as { image_path?: string | null } | null)?.image_path;
    const resolvedImg =
      joinedImg ||
      (it.image_path as string | null) ||
      (prodId ? imgMaps.byId.get(prodId) : undefined) ||
      imgMaps.byName.get(itemName.toLowerCase()) ||
      null;

    return {
      id: it.id as string | undefined,
      order_id: it.order_id as string | undefined,
      kind: (it.kind as 'new' | 'return') || 'new',
      product_id: prodId,
      name: itemName,
      short: String(it.short || ''),
      variant: String(it.variant || ''),
      size: String(it.size || ''),
      qty: Number(it.qty) || 1,
      unit_price: Number(it.unit_price) || 0,
      subtotal: Number(it.subtotal) || 0,
      image_path: resolvedImg,
    };
  });

  const createdBy = (row.created_by as string | null) ?? null;
  const updatedBy = (row.updated_by as string | null) ?? null;
  const total = Number(row.total) || 0;
  let advAmount = Number(row.advance_amount) || 0;
  let originalAdvance: number | undefined;
  let codCollected: number | undefined;
  const payStatus = (row.payment_status as Order['payment_status']) || 'unpaid';

  const rawEvents = Array.isArray(row.order_events) ? (row.order_events as Array<Record<string, unknown>>) : [];
  if (rawEvents.length > 0) {
    const settledEvents = rawEvents
      .filter((ev) => ev.action === 'payment_settled')
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    const latest = settledEvents[0];
    if (latest && typeof latest.detail === 'object' && latest.detail !== null) {
      const det = latest.detail as Record<string, unknown>;
      const mode = String(det.mode || '');
      if (payStatus === 'partial' && mode === 'partial_cod') {
        const orig = Math.max(0, Number(det.original_advance ?? 0) || 0);
        const cod = Math.max(0, Number(det.cod_collected ?? 0) || 0);
        originalAdvance = orig;
        advAmount = orig;
        codCollected = cod;
      } else if (payStatus === 'paid') {
        const orig = det.original_advance !== undefined ? Math.max(0, Number(det.original_advance) || 0) : advAmount;
        originalAdvance = orig;
        advAmount = orig;
        codCollected = Math.max(0, total - orig);
      } else if (payStatus === 'unpaid') {
        originalAdvance = 0;
        advAmount = 0;
        codCollected = 0;
      }
    }
  }

  if (codCollected === undefined) {
    if (payStatus === 'paid') {
      originalAdvance = advAmount;
      codCollected = Math.max(0, total - advAmount);
    } else if (payStatus === 'partial') {
      originalAdvance = advAmount;
      codCollected = 0;
    } else {
      originalAdvance = 0;
      codCollected = 0;
    }
  }

  const rawMethod = String(row.advance_method || '');
  const resolvedMethod = rawMethod || (advAmount === 0 ? 'cod' : '');

  return {
    id: String(row.id),
    client_id: (row.client_id as string | null) ?? null,
    order_no: Number(row.order_no) || 0,
    legacy_id: (row.legacy_id as number | null) ?? null,
    source: (row.source as OrderSource) || 'other',
    created_by: createdBy,
    created_by_name:
      (row.created_staff as { name?: string } | null)?.name ||
      (row.created_by_name as string | undefined) ||
      (createdBy ? staffMap.get(createdBy) : '') ||
      '',
    updated_by: updatedBy,
    updated_by_name:
      (row.updated_staff as { name?: string } | null)?.name ||
      (row.updated_by_name as string | undefined) ||
      (updatedBy ? staffMap.get(updatedBy) : '') ||
      '',
    name: String(row.name || ''),
    phone: String(row.phone || ''),
    phone_norm: String(row.phone_norm || ''),
    address: String(row.address || ''),
    notes: String(row.notes || ''),
    receipt_link: String(row.receipt_link || ''),
    location: (row.location as 'inside' | 'outside') || 'inside',
    is_exchange: Boolean(row.is_exchange),
    product_total: Number(row.product_total) || 0,
    delivery_charge: Number(row.delivery_charge) || 0,
    is_free_delivery: Boolean(row.is_free_delivery),
    discount: Number(row.discount) || 0,
    total,
    advance_amount: advAmount,
    advance_method: resolvedMethod,
    payment_status: payStatus,
    cod_collected: codCollected,
    original_advance: originalAdvance,
    status: normalizeOrderStatus(row.status),
    cancel_reason: (row.cancel_reason as string | null) ?? null,
    review_requested:
      Boolean(row.review_requested) || ctx.reviewSet.has(String(row.id)),
    review_requested_at: (row.review_requested_at as string | null) ?? null,
    delivered_at: (row.delivered_at as string | null) ?? null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    deleted_at: (row.deleted_at as string | null) ?? null,
    items,
  };
}

function mapOrderRows(rows: unknown[] | null | undefined): Order[] {
  if (!rows || rows.length === 0) return [];
  const ctx = createOrderRowMapperContext();
  return rows.map((r) => mapOrderRow(r as Record<string, unknown>, ctx));
}

const ORDER_SELECT_BASE =
  'id, client_id, order_no, legacy_id, source, created_by, updated_by, name, phone, phone_norm, address, notes, receipt_link, location, is_exchange, product_total, delivery_charge, is_free_delivery, discount, total, advance_amount, advance_method, payment_status, status, cancel_reason, created_at, updated_at, deleted_at, order_items(id, order_id, kind, product_id, name, short, variant, size, qty, unit_price, subtotal), order_events(action, detail, created_at)';

const ORDER_SELECT_EXTENDED =
  'id, client_id, order_no, legacy_id, source, created_by, updated_by, name, phone, phone_norm, address, notes, receipt_link, location, is_exchange, product_total, delivery_charge, is_free_delivery, discount, total, advance_amount, advance_method, payment_status, status, cancel_reason, review_requested, review_requested_at, delivered_at, created_at, updated_at, deleted_at, order_items(id, order_id, kind, product_id, name, short, variant, size, qty, unit_price, subtotal), order_events(action, detail, created_at)';

let supportsReviewColumns = true;

function getOrderSelectColumns(): string {
  return supportsReviewColumns ? ORDER_SELECT_EXTENDED : ORDER_SELECT_BASE;
}

function isMissingReviewColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42703') return true;
  const msg = String(err.message || '');
  return /review_requested|delivered_at|review_requested_at|42703/i.test(msg);
}

// ============================================================================
// Core Catalog & Settings Queries (Instant localStorage hydration + silent sync)
// ============================================================================

const CATALOG_STALE_MS = 1000 * 60 * 5;

async function fetchProductsQuery(): Promise<Product[]> {
  const { data, error } = await supabase
    .from('products')
    .select('id, legacy_id, name, short, price, variants, image_path, sort, active')
    .order('sort', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  const rows = (data || []) as Product[];
  writeLocalJson('products', rows);
  return rows;
}

async function fetchSizesQuery(): Promise<SizeOption[]> {
  const { data, error } = await supabase
    .from('sizes')
    .select('name, sort')
    .order('sort', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  const rows = (data || []) as SizeOption[];
  writeLocalJson('sizes', rows);
  return rows;
}

async function fetchSettingsQuery(): Promise<AppSettings> {
  const { data, error } = await supabase
    .from('settings')
    .select('id, company, delivery, team_sales_visible')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw error;
  const result: AppSettings = data
    ? (data as AppSettings)
    : {
        id: 1,
        company: { name: 'SheVeils', address: 'Dhaka, Bangladesh', phone: '', logo_path: '' },
        delivery: { inside: 80, outside: 120 },
        team_sales_visible: false,
      };
  writeLocalJson('settings', result);
  return result;
}

async function fetchSavedMessagesQuery(): Promise<SavedMessage[]> {
  const { data, error } = await supabase
    .from('saved_messages')
    .select('id, title, body, sort')
    .order('sort', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  const rows = (data || []) as SavedMessage[];
  writeLocalJson('messages', rows);
  return rows;
}

let supportsDutyColumn = true;

async function fetchStaffListQuery(): Promise<StaffMember[]> {
  let rows: StaffMember[] = [];

  if (supportsDutyColumn) {
    const first = await supabase
      .from('staff')
      .select('id, name, role, duty_schedule, created_at')
      .order('role', { ascending: true })
      .order('name', { ascending: true });

    if (
      first.error &&
      (first.error.code === '42703' || /duty_schedule|42703/i.test(String(first.error.message || '')))
    ) {
      supportsDutyColumn = false;
    } else {
      if (first.error) throw first.error;
      rows = (first.data || []) as StaffMember[];
    }
  }

  if (!supportsDutyColumn) {
    const fallback = await supabase
      .from('staff')
      .select('id, name, role, created_at')
      .order('role', { ascending: true })
      .order('name', { ascending: true });
    if (fallback.error) throw fallback.error;
    rows = (fallback.data || []) as StaffMember[];
  }

  for (const row of rows) {
    if (row.duty_schedule && typeof row.duty_schedule === 'object' && Object.keys(row.duty_schedule).length > 0) {
      writeLocalDutySchedule(row.id, row.duty_schedule);
    }
  }
  writeLocalJson('staff', rows);
  return rows;
}

export function useProducts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['products'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<Product[]>('products'),
    initialDataUpdatedAt: 0,
    queryFn: fetchProductsQuery,
  });
}

export function useSizes() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['sizes'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<SizeOption[]>('sizes'),
    initialDataUpdatedAt: 0,
    queryFn: fetchSizesQuery,
  });
}

export function useSettings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['settings'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<AppSettings>('settings'),
    initialDataUpdatedAt: 0,
    queryFn: fetchSettingsQuery,
  });
}

export function useSavedMessages() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['saved_messages'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<SavedMessage[]>('messages'),
    initialDataUpdatedAt: 0,
    queryFn: fetchSavedMessagesQuery,
  });
}

export function useStaffList() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['staff_list'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<StaffMember[]>('staff'),
    initialDataUpdatedAt: 0,
    queryFn: fetchStaffListQuery,
  });
}

export function useProductCosts() {
  const { isOwner } = useAuth();
  return useQuery({
    queryKey: ['product_costs'],
    enabled: isOwner && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<ProductCost[]>('product_costs'),
    initialDataUpdatedAt: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('product_costs').select('product_id, cost');
      if (error) throw error;
      const rows = (data || []) as ProductCost[];
      writeLocalJson('product_costs', rows);
      return rows;
    },
  });
}

export function useOwnerSettings() {
  const { isOwner } = useAuth();
  return useQuery({
    queryKey: ['owner_settings'],
    enabled: isOwner && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<OwnerSettings>('owner_settings'),
    initialDataUpdatedAt: 0,
    queryFn: async (): Promise<OwnerSettings> => {
      const { data, error } = await supabase
        .from('owner_settings')
        .select('id, expense')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      const res: OwnerSettings =
        (data as OwnerSettings | null) || {
          id: 1,
          expense: { adDailyUsd: 10, usdRate: 150, wages: [] },
        };
      writeLocalJson('owner_settings', res);
      return res;
    },
  });
}

// ============================================================================
// Orders Infinite List + Instant Client-Side Filter + Local Snapshot
// ============================================================================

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

export function getDateRangeIso(kind: DateFilterKind): { from?: string; to?: string } {
  const now = new Date();
  if (kind === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { from: start.toISOString() };
  }
  if (kind === 'week') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { from: start.toISOString() };
  }
  if (kind === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: start.toISOString() };
  }
  return {};
}

export function filterOrdersLocally(
  orders: Order[],
  params: OrdersQueryParams,
  authScope?: OrdersAuthScope,
): Order[] {
  const q = params.search.trim().toLowerCase();
  const { from } = getDateRangeIso(params.dateFilter);
  const fromMs = from ? new Date(from).getTime() : 0;

  return orders.filter((o) => {
    if (o.deleted_at) return false;
    if (authScope) {
      if (!authScope.isOwner) {
        if (!authScope.userId || o.created_by !== authScope.userId) return false;
      } else if (params.staffFilter && params.staffFilter !== 'all') {
        if (o.created_by !== params.staffFilter) return false;
      }
    }
    if (params.statusFilter !== 'all' && normalizeOrderStatus(o.status) !== params.statusFilter) return false;
    if (params.sourceFilter !== 'all' && o.source !== params.sourceFilter) return false;
    if (fromMs > 0 && new Date(o.created_at).getTime() < fromMs) return false;
    if (q) {
      const itemsText = (o.items || [])
        .map((it) => `${it.name} ${it.short} ${it.variant} ${it.size}`)
        .join(' ');
      const haystack = `${o.order_no} #${o.order_no} ${o.name} ${o.phone} ${o.phone_norm} ${o.address} ${o.created_by_name} ${itemsText}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

const PAGE_SIZE = 30;

async function fetchOrdersPage(
  params: OrdersQueryParams,
  pageParam: number,
  authScope: OrdersAuthScope,
): Promise<{ items: Order[]; nextPage?: number }> {
  const normalizedSearch = params.search.trim().toLowerCase();
  const fromIdx = pageParam * PAGE_SIZE;
  const toIdx = fromIdx + PAGE_SIZE - 1;
  const { from } = getDateRangeIso(params.dateFilter);

  const buildQuery = (selectCols: string) => {
    let q = supabase
      .from('orders')
      .select(selectCols)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .range(fromIdx, toIdx);

    if (!authScope.isOwner && authScope.userId) {
      q = q.eq('created_by', authScope.userId);
    } else if (authScope.isOwner && params.staffFilter && params.staffFilter !== 'all') {
      q = q.eq('created_by', params.staffFilter);
    }

    if (from) q = q.gte('created_at', from);
    if (params.statusFilter !== 'all') {
      const legacyMatch = toLegacyStatusFallback(params.statusFilter);
      if (legacyMatch) {
        q = q.in('status', [params.statusFilter, legacyMatch]);
      } else {
        q = q.eq('status', params.statusFilter);
      }
    }
    if (params.sourceFilter !== 'all') q = q.eq('source', params.sourceFilter);
    if (normalizedSearch) {
      q = q.ilike('search_text', `%${normalizedSearch}%`);
    }
    return q;
  };

  let { data, error } = await buildQuery(getOrderSelectColumns());
  if (error && supportsReviewColumns && isMissingReviewColumnError(error)) {
    supportsReviewColumns = false;
    const retry = await buildQuery(ORDER_SELECT_BASE);
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    updateSyncSnapshot({ lastError: error.message });
    throw error;
  }

  updateSyncSnapshot({ lastSyncedAt: new Date().toISOString(), lastError: null });
  const items = mapOrderRows(data);

  const isDefaultFirstPage =
    pageParam === 0 &&
    !normalizedSearch &&
    params.dateFilter === 'all' &&
    params.statusFilter === 'all' &&
    params.sourceFilter === 'all' &&
    (!authScope.isOwner || !params.staffFilter || params.staffFilter === 'all');
  if (isDefaultFirstPage && authScope.userId) {
    writeCachedOrdersSnapshot(items, authScope.userId);
  }

  return {
    items,
    nextPage: items.length === PAGE_SIZE ? pageParam + 1 : undefined,
  };
}

export function getDefaultOrdersQueryKey(userId: string, isOwner: boolean) {
  return [
    'orders',
    userId,
    isOwner ? 'owner' : 'staff',
    '',
    'all',
    'all',
    'all',
    isOwner ? 'all' : userId,
  ] as const;
}

export function useOrdersInfinite(params: OrdersQueryParams) {
  const { user, staff, isOwner } = useAuth();
  const userId = user?.id || '';
  const normalizedSearch = params.search.trim().toLowerCase();
  const effectiveStaffFilter = isOwner ? params.staffFilter || 'all' : userId;
  const isDefault =
    !normalizedSearch &&
    params.dateFilter === 'all' &&
    params.statusFilter === 'all' &&
    params.sourceFilter === 'all' &&
    (!isOwner || effectiveStaffFilter === 'all');

  return useInfiniteQuery({
    queryKey: [
      'orders',
      userId,
      isOwner ? 'owner' : 'staff',
      normalizedSearch,
      params.dateFilter,
      params.statusFilter,
      params.sourceFilter,
      effectiveStaffFilter,
    ],
    enabled: Boolean(user && staff) && isSupabaseConfigured,
    initialPageParam: 0,
    staleTime: 30_000,
    initialData: () => {
      if (!isDefault || !userId) return undefined;
      const snap = readCachedOrdersSnapshot(userId);
      if (!snap || snap.length === 0) return undefined;
      const filteredSnap = isOwner ? snap : snap.filter((o) => o.created_by === userId);
      if (filteredSnap.length === 0) return undefined;
      return {
        pages: [{ items: filteredSnap, nextPage: filteredSnap.length >= PAGE_SIZE ? 1 : undefined }],
        pageParams: [0],
      };
    },
    initialDataUpdatedAt: 0,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam = 0 }) =>
      fetchOrdersPage(params, pageParam, { userId, isOwner }),
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });
}

// Prefetch core catalog, default orders, and analytics in parallel immediately on login/app open
let prefetchedForUid: string | null = null;
export function prefetchCriticalData(qc: QueryClient, userId: string, isOwner: boolean): void {
  const scopeKey = `${userId}:${isOwner ? 'owner' : 'staff'}`;
  if (!isSupabaseConfigured || !userId || prefetchedForUid === scopeKey) return;
  prefetchedForUid = scopeKey;

  const defaultParams: OrdersQueryParams = {
    search: '',
    dateFilter: 'all',
    statusFilter: 'all',
    sourceFilter: 'all',
    staffFilter: 'all',
  };

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const nowIso = now.toISOString();

  const tasks: Array<Promise<unknown>> = [
    qc.prefetchQuery({ queryKey: ['products'], queryFn: fetchProductsQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchQuery({ queryKey: ['sizes'], queryFn: fetchSizesQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchQuery({ queryKey: ['settings'], queryFn: fetchSettingsQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchQuery({ queryKey: ['saved_messages'], queryFn: fetchSavedMessagesQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchQuery({ queryKey: ['staff_list'], queryFn: fetchStaffListQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchInfiniteQuery({
      queryKey: [...getDefaultOrdersQueryKey(userId, isOwner)],
      initialPageParam: 0,
      queryFn: ({ pageParam = 0 }) =>
        fetchOrdersPage(defaultParams, Number(pageParam) || 0, { userId, isOwner }),
      getNextPageParam: (lastPage: { nextPage?: number }) => lastPage.nextPage,
      staleTime: 30_000,
    }),
    qc.prefetchQuery({
      queryKey: ['sales_summary', userId, isOwner ? 'owner' : 'staff', monthStart, nowIso],
      queryFn: async () => {
        const { data, error } = await supabase.rpc('sales_summary', {
          p_from: monthStart,
          p_to: nowIso,
        });
        if (error) throw error;
        return data as SalesSummary;
      },
    }),
  ];

  if (isOwner) {
    tasks.push(
      qc.prefetchQuery({
        queryKey: ['product_costs'],
        queryFn: async () => {
          const { data, error } = await supabase.from('product_costs').select('product_id, cost');
          if (error) throw error;
          const rows = (data || []) as ProductCost[];
          writeLocalJson('product_costs', rows);
          return rows;
        },
        staleTime: CATALOG_STALE_MS,
      }),
      qc.prefetchQuery({
        queryKey: ['owner_settings'],
        queryFn: async (): Promise<OwnerSettings> => {
          const { data, error } = await supabase
            .from('owner_settings')
            .select('id, expense')
            .eq('id', 1)
            .maybeSingle();
          if (error) throw error;
          const res: OwnerSettings =
            (data as OwnerSettings | null) || {
              id: 1,
              expense: { adDailyUsd: 10, usdRate: 150, wages: [] },
            };
          writeLocalJson('owner_settings', res);
          return res;
        },
        staleTime: CATALOG_STALE_MS,
      }),
    );
  }

  void Promise.all(tasks);
}

export function resetPrefetchMarker() {
  prefetchedForUid = null;
}

// Non-looping reader of pending queue orders from syncSnapshot (role-scoped)
export function usePendingQueueOrders() {
  const { user, isOwner } = useAuth();
  const sync = useSyncStore();
  const all = sync.pendingOrders.map(pendingPayloadToOptimisticOrder);
  const scoped = isOwner
    ? all
    : all.filter((o) => !o.created_by || (user?.id ? o.created_by === user.id : false));
  return {
    queueOrders: scoped,
  };
}

export function useFollowupOrders() {
  const { user, staff, isOwner } = useAuth();
  const userId = user?.id || '';

  return useQuery({
    queryKey: ['followup_orders', userId, isOwner ? 'owner' : 'staff'],
    enabled: Boolean(user && staff) && isSupabaseConfigured,
    staleTime: 60_000,
    initialData: () => {
      if (!userId) return undefined;
      const snap = readCachedOrdersSnapshot(userId);
      if (!snap || snap.length === 0) return undefined;
      return snap.filter((o) => {
        const st = normalizeOrderStatus(o.status);
        return (
          !o.deleted_at &&
          (st === 'order_placed' || st === 'order_delivered' || st === 'order_completed') &&
          (isOwner || o.created_by === userId)
        );
      });
    },
    initialDataUpdatedAt: 0,
    queryFn: async () => {
      const cutoff = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
      const buildQuery = (selectCols: string) => {
        let q = supabase
          .from('orders')
          .select(selectCols)
          .is('deleted_at', null)
          .in('status', ['order_placed', 'order_delivered', 'order_completed', 'pending', 'delivered'])
          .gte('created_at', cutoff)
          .order('created_at', { ascending: false })
          .limit(150);
        if (!isOwner && userId) {
          q = q.eq('created_by', userId);
        }
        return q;
      };

      let { data, error } = await buildQuery(getOrderSelectColumns());
      if (error && supportsReviewColumns && isMissingReviewColumnError(error)) {
        supportsReviewColumns = false;
        const retry = await buildQuery(ORDER_SELECT_BASE);
        data = retry.data;
        error = retry.error;
      }
      if (error) throw error;
      return mapOrderRows(data);
    },
  });
}

export function useOrderEvents(orderId?: string) {
  const { user, staff } = useAuth();
  return useQuery({
    queryKey: ['order_events', orderId],
    enabled: Boolean(user && staff) && Boolean(orderId) && !String(orderId).startsWith('local-'),
    queryFn: async () => {
      const staffMap = getCachedStaffMap();
      const { data, error } = await supabase
        .from('order_events')
        .select('id, order_id, staff_id, action, detail, created_at')
        .eq('order_id', orderId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []).map((e) => ({
        id: e.id as number,
        order_id: e.order_id as string,
        staff_id: e.staff_id as string | null,
        staff_name: e.staff_id ? staffMap.get(e.staff_id as string) || '' : '',
        action: e.action as string,
        detail: (e.detail as Record<string, unknown>) || {},
        created_at: e.created_at as string,
      })) as OrderEvent[];
    },
  });
}

// ============================================================================
// Customer Lookup & Analytics RPC Hooks
// ============================================================================

function buildLocalCustomerLookup(
  phone: string,
  userId?: string | null,
  isOwner?: boolean,
): CustomerLookupResult | undefined {
  const norm = normalizeBdPhone(phone);
  if (norm.length < 10 || !userId) return undefined;
  const defaultKey = [...getDefaultOrdersQueryKey(userId, Boolean(isOwner))];
  const cachedOrders =
    globalQueryClient.getQueryData<OrdersInfinite>(defaultKey)?.pages.flatMap((p) => p.items) ||
    readCachedOrdersSnapshot(userId) ||
    [];
  const matched = cachedOrders.filter(
    (o) =>
      !o.deleted_at &&
      (isOwner || o.created_by === userId) &&
      (o.phone_norm === norm || normalizeBdPhone(o.phone) === norm),
  );
  if (matched.length === 0) return undefined;

  const sorted = [...matched].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || '')),
  );
  const latest = sorted[0];
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recent7d = sorted
    .filter((o) => new Date(o.created_at).getTime() >= sevenDaysAgo)
    .map((o) => ({
      id: o.id,
      order_no: o.order_no,
      source: o.source,
      status: o.status,
      total: o.total,
      created_at: o.created_at,
      created_by_name: o.created_by_name || '',
    }));

  return {
    found: true,
    phone_norm: norm,
    name: latest.name,
    address: latest.address,
    notes: latest.notes || '',
    total_orders: sorted.length,
    cancelled_orders: sorted.filter((o) => {
      const st = normalizeOrderStatus(o.status);
      return st === 'order_cancelled' || st === 'order_returned';
    }).length,
    recent_7d_orders: recent7d,
  };
}

export function useCustomerLookup(phone: string) {
  const { user, staff, isOwner } = useAuth();
  const [debouncedPhone, setDebouncedPhone] = useState(phone);
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedPhone(phone), 160);
    return () => window.clearTimeout(id);
  }, [phone]);

  const norm = normalizeBdPhone(debouncedPhone);
  const digits = debouncedPhone.replace(/\D/g, '');
  const enabled = Boolean(user && staff) && (digits.length >= 10 || norm.length >= 10) && isSupabaseConfigured;
  const localSnap = buildLocalCustomerLookup(phone, user?.id, isOwner);

  return useQuery({
    queryKey: ['customer_lookup', user?.id || '', isOwner ? 'owner' : 'staff', norm || digits],
    enabled,
    staleTime: 30_000,
    placeholderData: localSnap,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('customer_lookup', { p_phone: debouncedPhone });
      if (error) throw error;
      return data as CustomerLookupResult;
    },
  });
}

export function useSalesSummary(pFrom: string | null, pTo: string | null) {
  const { user, staff, isOwner } = useAuth();
  return useQuery({
    queryKey: ['sales_summary', user?.id || '', isOwner ? 'owner' : 'staff', pFrom, pTo],
    enabled: Boolean(user && staff) && isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('sales_summary', {
        p_from: pFrom,
        p_to: pTo,
      });
      if (error) throw error;
      return data as SalesSummary;
    },
  });
}

export function useProfitSummary(pFrom: string | null, pTo: string | null) {
  const { isOwner } = useAuth();
  return useQuery({
    queryKey: ['profit_summary', pFrom, pTo],
    enabled: isOwner && isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('profit_summary', {
        p_from: pFrom,
        p_to: pTo,
      });
      if (error) throw error;
      return data as ProfitSummary;
    },
  });
}

// ============================================================================
// Cache Patching + Snapshot Persistence Helpers (0ms Optimistic UI)
// ============================================================================

type OrdersInfinite = InfiniteData<{ items: Order[]; nextPage?: number }>;

function syncDefaultOrdersSnapshot(qc: QueryClient) {
  const queries = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });
  for (const [key, data] of queries) {
    // key = ['orders', userId, role, search, date, status, source, staffFilter]
    if (
      Array.isArray(key) &&
      typeof key[1] === 'string' &&
      key[1] &&
      key[3] === '' &&
      key[4] === 'all' &&
      key[5] === 'all' &&
      key[6] === 'all' &&
      (key[2] === 'staff' || key[7] === 'all') &&
      data?.pages
    ) {
      const flattened = data.pages.flatMap((p) => p.items);
      writeCachedOrdersSnapshot(flattened, key[1]);
    }
  }
}

function patchOrderInInfiniteCaches(qc: QueryClient, updated: Order) {
  qc.setQueriesData<OrdersInfinite>({ queryKey: ['orders'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.map((o) => (o.id === updated.id ? updated : o)),
      })),
    };
  });
  qc.setQueriesData<Order[]>({ queryKey: ['followup_orders'] }, (old) => {
    if (!old) return old;
    return old.map((o) => (o.id === updated.id ? updated : o));
  });
  syncDefaultOrdersSnapshot(qc);
}

function patchOrderFieldsInInfiniteCaches(
  qc: QueryClient,
  orderId: string,
  updater: (o: Order) => Order,
) {
  qc.setQueriesData<OrdersInfinite>({ queryKey: ['orders'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.map((o) => (o.id === orderId ? updater(o) : o)),
      })),
    };
  });
  qc.setQueriesData<Order[]>({ queryKey: ['followup_orders'] }, (old) => {
    if (!old) return old;
    return old.map((o) => (o.id === orderId ? updater(o) : o));
  });
  syncDefaultOrdersSnapshot(qc);
}

function removeOrderFromInfiniteCaches(qc: QueryClient, orderId: string) {
  qc.setQueriesData<OrdersInfinite>({ queryKey: ['orders'] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        items: page.items.filter((o) => o.id !== orderId),
      })),
    };
  });
  qc.setQueriesData<Order[]>({ queryKey: ['followup_orders'] }, (old) => {
    if (!old) return old;
    return old.filter((o) => o.id !== orderId);
  });
  syncDefaultOrdersSnapshot(qc);
}

function prependOrderToDefaultCache(qc: QueryClient, order: Order) {
  qc.setQueriesData<OrdersInfinite>({ queryKey: ['orders'] }, (old) => {
    if (!old || old.pages.length === 0) return old;
    const exists = old.pages[0].items.some(
      (o) => o.id === order.id || (order.client_id && o.client_id === order.client_id),
    );
    if (exists) {
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: page.items.map((o) =>
            o.id === order.id || (order.client_id && o.client_id === order.client_id)
              ? order
              : o,
          ),
        })),
      };
    }
    const [first, ...rest] = old.pages;
    return {
      ...old,
      pages: [{ ...first, items: [order, ...first.items] }, ...rest],
    };
  });
  syncDefaultOrdersSnapshot(qc);
}

function rollbackOrdersQueries(
  qc: QueryClient,
  snapshots: Array<[readonly unknown[], OrdersInfinite | undefined]>,
) {
  for (const [key, data] of snapshots) {
    qc.setQueryData(key, data);
  }
  syncDefaultOrdersSnapshot(qc);
}

// ============================================================================
// Mutations (True 0ms Optimistic UI + Rollback on Error + Background Sync)
// ============================================================================

export function useCreateOrder() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (
      payload: PendingOrderPayload,
    ): Promise<{ order: Order; offlineQueued: boolean }> => {
      const optimisticOrder = pendingPayloadToOptimisticOrder(payload);
      prependOrderToDefaultCache(qc, optimisticOrder);

      if (!navigator.onLine) {
        await enqueuePendingOrder(payload);
        await refreshPendingQueueStats();
        return { order: optimisticOrder, offlineQueued: true };
      }

      updateSyncSnapshot({ syncing: true });
      try {
        const rpcPayload = {
          client_id: payload.client_id,
          source: payload.source,
          name: payload.name,
          phone: payload.phone,
          address: payload.address,
          notes: payload.notes,
          receipt_link: payload.receipt_link,
          location: payload.location,
          is_exchange: payload.is_exchange,
          delivery_charge: payload.delivery_charge,
          is_free_delivery: payload.is_free_delivery,
          discount: payload.discount,
          advance_amount: payload.advance_amount,
          advance_method: payload.advance_method,
          items: payload.items,
        };

        const { data, error } = await supabase.rpc('create_order', { payload: rpcPayload });
        if (error) {
          const isValidation =
            error.message.includes('VALIDATION_ERROR') ||
            error.message.includes('INVALID_PHONE') ||
            error.message.includes('INVALID_ADDRESS') ||
            error.message.includes('UNAUTHORIZED');
          if (isValidation) {
            removeOrderFromInfiniteCaches(qc, optimisticOrder.id);
            updateSyncSnapshot({ syncing: false, lastError: error.message });
            throw new Error(error.message);
          }

          await enqueuePendingOrder({ ...payload, _failed: true, _error: error.message });
          await refreshPendingQueueStats();
          updateSyncSnapshot({ syncing: false, lastError: error.message });
          return {
            order: { ...optimisticOrder, _syncFailed: true },
            offlineQueued: true,
          };
        }

        const saved = mapOrderRow(data as Record<string, unknown>);
        if ((!saved.items || saved.items.length === 0) && optimisticOrder.items.length > 0) {
          saved.items = optimisticOrder.items;
        }
        await removePendingOrder(payload.client_id);
        await refreshPendingQueueStats();
        prependOrderToDefaultCache(qc, saved);
        updateSyncSnapshot({
          syncing: false,
          lastSyncedAt: new Date().toISOString(),
          lastError: null,
        });
        qc.invalidateQueries({ queryKey: ['orders'] });
        qc.invalidateQueries({ queryKey: ['followup_orders'] });
        qc.invalidateQueries({ queryKey: ['sales_summary'] });
        qc.invalidateQueries({ queryKey: ['profit_summary'] });
        return { order: saved, offlineQueued: false };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        if (
          msg.includes('VALIDATION_ERROR') ||
          msg.includes('INVALID_PHONE') ||
          msg.includes('INVALID_ADDRESS') ||
          msg.includes('UNAUTHORIZED')
        ) {
          throw err;
        }
        await enqueuePendingOrder({ ...payload, _failed: true, _error: msg });
        await refreshPendingQueueStats();
        updateSyncSnapshot({ syncing: false, lastError: msg });
        return {
          order: { ...optimisticOrder, _syncFailed: true },
          offlineQueued: true,
        };
      }
    },
  });
}

export function useUpdateOrder() {
  const qc = useQueryClient();
  return useMutation({
    onMutate: async (params: {
      orderId: string;
      expectedUpdatedAt: string;
      payload: Record<string, unknown>;
      optimisticOrder?: Partial<Order>;
    }) => {
      await qc.cancelQueries({ queryKey: ['orders'] });
      const snapshots = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });
      if (params.optimisticOrder) {
        patchOrderFieldsInInfiniteCaches(qc, params.orderId, (o) => ({
          ...o,
          ...params.optimisticOrder,
          updated_at: new Date().toISOString(),
        }));
      }
      return { snapshots };
    },
    mutationFn: async (params: {
      orderId: string;
      expectedUpdatedAt: string;
      payload: Record<string, unknown>;
      optimisticOrder?: Partial<Order>;
    }) => {
      const expectedTs = params.expectedUpdatedAt?.trim() || null;
      let { data, error } = await supabase.rpc('update_order', {
        p_order_id: params.orderId,
        p_expected_updated_at: expectedTs,
        payload: params.payload,
      });
      if (
        error &&
        expectedTs &&
        /CONFLICT|22007|invalid input syntax for type timestamp/i.test(String(error.message || ''))
      ) {
        const retry = await supabase.rpc('update_order', {
          p_order_id: params.orderId,
          p_expected_updated_at: null,
          payload: params.payload,
        });
        data = retry.data;
        error = retry.error;
      }
      if (error) throw new Error(error.message);
      return mapOrderRow(data as Record<string, unknown>);
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshots) rollbackOrdersQueries(qc, ctx.snapshots);
    },
    onSuccess: (updated, vars) => {
      patchOrderInInfiniteCaches(qc, updated);
      qc.invalidateQueries({ queryKey: ['followup_orders'] });
      qc.invalidateQueries({ queryKey: ['order_events', vars.orderId] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
    },
  });
}

export function useUpdateOrderStatus() {
  const qc = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    onMutate: async (params: {
      orderId: string;
      status: OrderStatus;
      cancelReason?: string | null;
      expectedUpdatedAt?: string | null;
    }) => {
      await qc.cancelQueries({ queryKey: ['orders'] });
      const snapshots = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });
      patchOrderFieldsInInfiniteCaches(qc, params.orderId, (o) => ({
        ...o,
        status: params.status,
        cancel_reason: params.status === 'order_cancelled' ? (params.cancelReason ?? o.cancel_reason) : null,
        delivered_at:
          params.status === 'order_delivered' || params.status === 'order_completed'
            ? o.delivered_at || new Date().toISOString()
            : o.delivered_at,
        updated_at: new Date().toISOString(),
      }));
      return { snapshots };
    },
    mutationFn: async (params: {
      orderId: string;
      status: OrderStatus;
      cancelReason?: string | null;
      expectedUpdatedAt?: string | null;
    }) => {
      if (params.orderId.startsWith('local-')) {
        throw new Error(
          'অর্ডারটি এখনো সার্ভারে সিঙ্ক হয়নি — ইন্টারনেট সংযোগ পেলে আপডেট করা যাবে।',
        );
      }

      const cleanReason = params.cancelReason?.trim() || null;
      const expectedTs = params.expectedUpdatedAt?.trim() || null;

      const directUpdateStatus = async (targetStatus: string, prevStatus?: string) => {
        const { error: updErr } = await supabase
          .from('orders')
          .update({
            status: targetStatus,
            cancel_reason: targetStatus === 'order_cancelled' || targetStatus === 'cancelled' ? cleanReason : null,
            updated_by: user?.id ?? null,
          })
          .eq('id', params.orderId);
        if (updErr) return { data: null, error: updErr };

        if (user?.id) {
          await supabase.from('order_events').insert({
            order_id: params.orderId,
            staff_id: user.id,
            action: 'status_changed',
            detail: {
              from: prevStatus || '',
              to: targetStatus,
              cancel_reason: cleanReason,
            },
          });
        }

        const fetchFresh = (selectCols: string) =>
          supabase
            .from('orders')
            .select(selectCols)
            .eq('id', params.orderId)
            .single();

        let { data: fresh, error: fetchErr } = await fetchFresh(getOrderSelectColumns());
        if (fetchErr && supportsReviewColumns && isMissingReviewColumnError(fetchErr)) {
          supportsReviewColumns = false;
          const retry = await fetchFresh(ORDER_SELECT_BASE);
          fresh = retry.data;
          fetchErr = retry.error;
        }
        if (fetchErr) return { data: null, error: fetchErr };
        return { data: mapOrderRow(fresh as unknown as Record<string, unknown>), error: null };
      };

      let { data, error } = await supabase.rpc('update_order_status', {
        p_order_id: params.orderId,
        p_status: params.status,
        p_cancel_reason: cleanReason,
        p_expected_updated_at: expectedTs,
      });

      // Stale/optimistic updated_at timestamp conflict or invalid syntax -> retry cleanly without timestamp lock
      if (
        error &&
        expectedTs &&
        /CONFLICT|22007|invalid input syntax for type timestamp/i.test(String(error.message || ''))
      ) {
        const retryNoLock = await supabase.rpc('update_order_status', {
          p_order_id: params.orderId,
          p_status: params.status,
          p_cancel_reason: cleanReason,
          p_expected_updated_at: null,
        });
        data = retryNoLock.data;
        error = retryNoLock.error;
      }

      if (error) {
        const msg = String(error.message || '');
        const isMissingRpc =
          error.code === '42883' ||
          /Could not find the function|function public\.update_order_status|does not exist/i.test(msg);

        if (isMissingRpc || /CONFLICT/i.test(msg)) {
          const direct = await directUpdateStatus(params.status);
          if (!direct.error && direct.data) {
            return direct.data;
          }
          if (direct.error) {
            error = direct.error;
          }
        }

        const errMsg = String(error?.message || '');
        const isConstraintOrValidation =
          error?.code === '23514' ||
          /Invalid status|orders_status_check|23514/i.test(errMsg);

        if (isConstraintOrValidation) {
          const legacyStatus = toLegacyStatusFallback(params.status);
          if (legacyStatus) {
            const retryLegacyRpc = await supabase.rpc('update_order_status', {
              p_order_id: params.orderId,
              p_status: legacyStatus,
              p_cancel_reason: cleanReason,
              p_expected_updated_at: null,
            });
            if (!retryLegacyRpc.error && retryLegacyRpc.data) {
              return mapOrderRow(retryLegacyRpc.data as Record<string, unknown>);
            }
            const directLegacy = await directUpdateStatus(legacyStatus);
            if (!directLegacy.error && directLegacy.data) {
              return directLegacy.data;
            }
            throw new Error(directLegacy.error?.message || retryLegacyRpc.error?.message || errMsg);
          }
          throw new Error(
            `নতুন "${getOrderStatusLabel(params.status, 'bn')}" স্ট্যাটাস চালু করতে Supabase-এ 007_order_statuses_and_profile.sql রান করুন।`,
          );
        }

        throw new Error(errMsg || 'Failed to update status');
      }

      return mapOrderRow(data as Record<string, unknown>);
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshots) rollbackOrdersQueries(qc, ctx.snapshots);
    },
    onSuccess: (updated, vars) => {
      patchOrderInInfiniteCaches(qc, updated);
      qc.invalidateQueries({ queryKey: ['followup_orders'] });
      qc.invalidateQueries({ queryKey: ['order_events', vars.orderId] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
    },
  });
}

export function useMarkReviewRequested() {
  const qc = useQueryClient();
  return useMutation({
    onMutate: async (orderId: string) => {
      markReviewAskedLocal(orderId);
      await qc.cancelQueries({ queryKey: ['orders'] });
      await qc.cancelQueries({ queryKey: ['followup_orders'] });
      const nowIso = new Date().toISOString();
      patchOrderFieldsInInfiniteCaches(qc, orderId, (o) => ({
        ...o,
        review_requested: true,
        review_requested_at: nowIso,
      }));
    },
    mutationFn: async (orderId: string) => {
      if (!isSupabaseConfigured || !navigator.onLine) return orderId;
      const { error: rpcErr } = await supabase.rpc('mark_order_review_requested', {
        p_order_id: orderId,
      });
      if (!rpcErr) return orderId;

      // Fallback if 006_review_followup RPC isn't deployed yet
      const { error: updErr } = await supabase
        .from('orders')
        .update({ review_requested: true, review_requested_at: new Date().toISOString() })
        .eq('id', orderId);
      if (updErr && !isMissingReviewColumnError(updErr)) {
        // Ignore missing RPC (42883) / missing column (42703) gracefully since local asked state is saved
        if (updErr.code !== '42883') {
          throw new Error(updErr.message);
        }
      }
      return orderId;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['followup_orders'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}

export interface PaymentSettlementInput {
  orderId: string;
  mode: 'full_cod' | 'partial_cod' | 'pending_settlement' | 'unpaid_reset' | 'advance_edit';
  total: number;
  originalAdvance: number;
  codCollected: number;
  advanceMethod?: string | null;
  markDelivered?: boolean;
}

export function useSettleOrderPayment() {
  const qc = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    onMutate: async (params: PaymentSettlementInput) => {
      await qc.cancelQueries({ queryKey: ['orders'] });
      const snapshots = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });

      patchOrderFieldsInInfiniteCaches(qc, params.orderId, (o) => {
        const total = Math.max(0, Number(params.total) || Number(o.total) || 0);
        let nextAdv = Math.min(Math.max(0, Number(params.originalAdvance) || 0), total);
        let nextCod = Math.min(Math.max(0, Number(params.codCollected) || 0), Math.max(0, total - nextAdv));
        let nextPayStatus: Order['payment_status'] = o.payment_status;

        if (params.mode === 'full_cod') {
          nextCod = Math.max(0, total - nextAdv);
          nextPayStatus = 'paid';
        } else if (params.mode === 'partial_cod') {
          const sum = nextAdv + nextCod;
          nextPayStatus = total === 0 || sum >= total ? 'paid' : sum > 0 ? 'partial' : 'unpaid';
        } else if (params.mode === 'pending_settlement') {
          nextCod = 0;
          nextPayStatus = nextAdv > 0 ? (nextAdv >= total ? 'paid' : 'partial') : 'unpaid';
        } else if (params.mode === 'unpaid_reset') {
          nextAdv = 0;
          nextCod = 0;
          nextPayStatus = 'unpaid';
        } else if (params.mode === 'advance_edit') {
          const sum = nextAdv + nextCod;
          nextPayStatus = total === 0 || sum >= total ? 'paid' : sum > 0 ? 'partial' : 'unpaid';
        }

        return {
          ...o,
          advance_amount: nextAdv,
          original_advance: nextAdv,
          cod_collected: nextCod,
          advance_method: params.advanceMethod ?? o.advance_method,
          payment_status: nextPayStatus,
          status: params.markDelivered ? 'order_delivered' : o.status,
          cancel_reason: params.markDelivered ? null : o.cancel_reason,
          delivered_at: params.markDelivered ? o.delivered_at || new Date().toISOString() : o.delivered_at,
          updated_at: new Date().toISOString(),
        };
      });

      return { snapshots };
    },
    mutationFn: async (params: PaymentSettlementInput) => {
      const total = Math.max(0, Number(params.total) || 0);
      let origAdv = Math.min(Math.max(0, Number(params.originalAdvance) || 0), total);
      let codCol = Math.min(Math.max(0, Number(params.codCollected) || 0), Math.max(0, total - origAdv));
      let dbAdv = origAdv;
      let nextPayStatus: Order['payment_status'] = 'unpaid';
      let eventMode = params.mode;

      if (params.mode === 'full_cod') {
        codCol = Math.max(0, total - origAdv);
        dbAdv = origAdv; // NEVER overwrite original Advance Paid with Grand Total!
        nextPayStatus = 'paid';
      } else if (params.mode === 'partial_cod') {
        const sum = origAdv + codCol;
        if (total === 0 || sum >= total) {
          codCol = Math.max(0, total - origAdv);
          dbAdv = origAdv;
          nextPayStatus = 'paid';
          eventMode = 'full_cod';
        } else if (sum > 0) {
          dbAdv = sum; // Keeps analytics SQL totals accurate while order_events tracks split
          nextPayStatus = 'partial';
        } else {
          dbAdv = 0;
          nextPayStatus = 'unpaid';
        }
      } else if (params.mode === 'pending_settlement') {
        codCol = 0;
        dbAdv = origAdv;
        nextPayStatus = origAdv >= total && total > 0 ? 'paid' : origAdv > 0 ? 'partial' : 'unpaid';
      } else if (params.mode === 'unpaid_reset') {
        origAdv = 0;
        codCol = 0;
        dbAdv = 0;
        nextPayStatus = 'unpaid';
      } else if (params.mode === 'advance_edit') {
        const sum = origAdv + codCol;
        if (total === 0 || sum >= total) {
          codCol = Math.max(0, total - origAdv);
          dbAdv = origAdv;
          nextPayStatus = 'paid';
          eventMode = 'full_cod';
        } else if (sum > 0) {
          dbAdv = sum;
          nextPayStatus = 'partial';
          eventMode = codCol > 0 ? 'partial_cod' : 'advance_edit';
        } else {
          dbAdv = 0;
          nextPayStatus = 'unpaid';
        }
      }

      const updateFields: Record<string, unknown> = {
        advance_amount: dbAdv,
        payment_status: nextPayStatus,
        updated_by: user?.id ?? null,
      };
      if (params.advanceMethod !== undefined && params.advanceMethod !== null) {
        updateFields.advance_method = params.advanceMethod;
      } else if (origAdv === 0 && codCol === 0) {
        updateFields.advance_method = 'cod';
      }
      if (params.markDelivered) {
        updateFields.status = 'order_delivered';
        updateFields.cancel_reason = null;
      }

      let resolvedStatus = 'order_delivered';
      let { error: updErr } = await supabase
        .from('orders')
        .update(updateFields)
        .eq('id', params.orderId);

      if (
        updErr &&
        params.markDelivered &&
        (updErr.code === '23514' || /orders_status_check|23514/i.test(String(updErr.message || '')))
      ) {
        resolvedStatus = 'delivered';
        const retry = await supabase
          .from('orders')
          .update({ ...updateFields, status: 'delivered' })
          .eq('id', params.orderId);
        updErr = retry.error;
      }
      if (updErr) throw new Error(updErr.message);

      if (user?.id) {
        await supabase.from('order_events').insert({
          order_id: params.orderId,
          staff_id: user.id,
          action: 'payment_settled',
          detail: {
            mode: eventMode,
            original_advance: origAdv,
            cod_collected: codCol,
            payment_status: nextPayStatus,
            ...(params.markDelivered ? { status: resolvedStatus } : {}),
          },
        });
      }

      const fetchFresh = (selectCols: string) =>
        supabase
          .from('orders')
          .select(selectCols)
          .eq('id', params.orderId)
          .single();

      let { data: fresh, error: fetchErr } = await fetchFresh(getOrderSelectColumns());
      if (fetchErr && supportsReviewColumns && isMissingReviewColumnError(fetchErr)) {
        supportsReviewColumns = false;
        const retry = await fetchFresh(ORDER_SELECT_BASE);
        fresh = retry.data;
        fetchErr = retry.error;
      }
      if (fetchErr) throw new Error(fetchErr.message);
      return mapOrderRow(fresh as unknown as Record<string, unknown>);
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshots) rollbackOrdersQueries(qc, ctx.snapshots);
    },
    onSuccess: (updated, vars) => {
      patchOrderInInfiniteCaches(qc, updated);
      qc.invalidateQueries({ queryKey: ['followup_orders'] });
      qc.invalidateQueries({ queryKey: ['order_events', vars.orderId] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
    },
  });
}

export function useUpdateOrderPayment() {
  const qc = useQueryClient();
  return useMutation({
    onMutate: async (params: {
      orderId: string;
      advanceAmount: number;
      advanceMethod?: string | null;
      paymentStatus?: Order['payment_status'] | null;
    }) => {
      await qc.cancelQueries({ queryKey: ['orders'] });
      const snapshots = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });
      patchOrderFieldsInInfiniteCaches(qc, params.orderId, (o) => {
        const adv = Math.max(0, Number(params.advanceAmount) || 0);
        const derivedStatus: Order['payment_status'] =
          params.paymentStatus ||
          (adv <= 0 ? 'unpaid' : adv >= o.total ? 'paid' : 'partial');
        return {
          ...o,
          advance_amount: adv,
          original_advance: adv,
          cod_collected: derivedStatus === 'paid' ? Math.max(0, o.total - adv) : o.cod_collected || 0,
          advance_method: params.advanceMethod ?? o.advance_method,
          payment_status: derivedStatus,
          updated_at: new Date().toISOString(),
        };
      });
      return { snapshots };
    },
    mutationFn: async (params: {
      orderId: string;
      advanceAmount: number;
      advanceMethod?: string | null;
      paymentStatus?: Order['payment_status'] | null;
    }) => {
      const { data, error } = await supabase.rpc('update_order_payment', {
        p_order_id: params.orderId,
        p_advance_amount: params.advanceAmount,
        p_advance_method: params.advanceMethod ?? null,
        p_payment_status: params.paymentStatus ?? null,
      });
      if (error) throw new Error(error.message);
      return mapOrderRow(data as Record<string, unknown>);
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshots) rollbackOrdersQueries(qc, ctx.snapshots);
    },
    onSuccess: (updated, vars) => {
      patchOrderInInfiniteCaches(qc, updated);
      qc.invalidateQueries({ queryKey: ['order_events', vars.orderId] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
    },
  });
}

export function useUpdateStaffDutySchedule() {
  const qc = useQueryClient();
  const { user, isOwner, refreshProfile } = useAuth();

  return useMutation({
    onMutate: async (params: { staffId?: string; schedule: DutySchedule }) => {
      const targetId = params.staffId || user?.id || '';
      if (!targetId) return {};
      const stamped: DutySchedule = {
        ...params.schedule,
        updatedAt: new Date().toISOString(),
      };
      writeLocalDutySchedule(targetId, stamped);

      qc.setQueryData<StaffMember[]>(['staff_list'], (old) => {
        if (!old) return old;
        const next = old.map((s) => (s.id === targetId ? { ...s, duty_schedule: stamped } : s));
        writeLocalJson('staff', next);
        return next;
      });

      qc.setQueryData<AppSettings>(['settings'], (old) => {
        if (!old) return old;
        const next: AppSettings = {
          ...old,
          company: {
            ...old.company,
            duty_schedules: {
              ...(old.company?.duty_schedules || {}),
              [targetId]: stamped,
            },
          },
        };
        writeLocalJson('settings', next);
        return next;
      });

      return { targetId, stamped };
    },
    mutationFn: async (params: { staffId?: string; schedule: DutySchedule }) => {
      const targetId = params.staffId || user?.id || '';
      if (!targetId) throw new Error('Staff ID is missing');
      const stamped: DutySchedule = {
        ...params.schedule,
        updatedAt: new Date().toISOString(),
      };
      writeLocalDutySchedule(targetId, stamped);

      if (!isSupabaseConfigured || !navigator.onLine) {
        return { staffId: targetId, schedule: stamped, syncedToDb: false };
      }

      const { error: rpcErr } = await supabase.rpc('update_staff_duty_schedule', {
        p_staff_id: targetId,
        p_schedule: stamped,
      });

      let syncedToDb = !rpcErr;

      // Mirror into settings.company.duty_schedules when Owner updates (ensures live sync even before 008 migration)
      if (isOwner) {
        const curSettings = qc.getQueryData<AppSettings>(['settings']);
        const baseCompany = curSettings?.company || {
          name: 'SheVeils',
          address: 'Dhaka, Bangladesh',
          phone: '',
        };
        const { error: settingsErr } = await supabase
          .from('settings')
          .update({
            company: {
              ...baseCompany,
              duty_schedules: {
                ...(baseCompany.duty_schedules || {}),
                [targetId]: stamped,
              },
            },
          })
          .eq('id', 1);
        if (!settingsErr) syncedToDb = true;
      }

      if (rpcErr && !syncedToDb) {
        const msg = String(rpcErr.message || '');
        const isMissingMigration =
          rpcErr.code === '42883' ||
          rpcErr.code === '42703' ||
          /update_staff_duty_schedule|duty_schedule|does not exist|Could not find the function/i.test(msg);
        if (!isMissingMigration) {
          throw new Error(msg);
        }
      }

      return { staffId: targetId, schedule: stamped, syncedToDb };
    },
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['staff_list'] });
      if (isOwner) qc.invalidateQueries({ queryKey: ['settings'] });
      if (!vars.staffId || vars.staffId === user?.id) {
        void refreshProfile();
      }
    },
  });
}

export function useTeamMembersWithEmail() {
  const { user, isOwner } = useAuth();
  return useQuery<StaffMember[] | null>({
    queryKey: ['team_admin_list'],
    enabled: Boolean(user) && isOwner && isSupabaseConfigured,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_team_members_with_email');
      if (error) {
        const msg = String(error.message || '');
        if (
          error.code === '42883' ||
          /get_team_members_with_email|Could not find the function|does not exist/i.test(msg)
        ) {
          return null;
        }
        throw new Error(msg);
      }
      return Array.isArray(data) ? (data as StaffMember[]) : null;
    },
  });
}

export function useMergeAndRemoveStaff() {
  const { user, isOwner } = useAuth();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (params: { removeId: string; keepId?: string | null }) => {
      if (!isOwner) throw new Error('Only owner can manage team members');
      if (params.removeId === user?.id) {
        throw new Error('Cannot remove your own active account');
      }

      const { error: rpcErr } = await supabase.rpc('merge_and_remove_staff', {
        p_remove_id: params.removeId,
        p_keep_id: params.keepId || null,
      });

      if (rpcErr) {
        const msg = String(rpcErr.message || '');
        const missingRpc =
          rpcErr.code === '42883' ||
          /merge_and_remove_staff|Could not find the function|does not exist/i.test(msg);
        if (!missingRpc) {
          throw new Error(msg);
        }

        // Direct fallback via Owner RLS if 009 migration hasn't been run yet
        if (params.keepId && params.keepId !== params.removeId) {
          const { error: createdErr } = await supabase
            .from('orders')
            .update({ created_by: params.keepId })
            .eq('created_by', params.removeId);
          if (createdErr) throw createdErr;

          const { error: updatedErr } = await supabase
            .from('orders')
            .update({ updated_by: params.keepId })
            .eq('updated_by', params.removeId);
          if (updatedErr) throw updatedErr;
        }

        const { error: delErr } = await supabase
          .from('staff')
          .delete()
          .eq('id', params.removeId);
        if (delErr) throw delErr;
      }

      return params;
    },
    onSuccess: (res) => {
      qc.setQueryData<StaffMember[]>(['staff_list'], (old) => {
        if (!old) return old;
        const next = old.filter((s) => s.id !== res.removeId);
        writeLocalJson('staff', next);
        return next;
      });
      qc.setQueryData<StaffMember[] | null>(['team_admin_list'], (old) => {
        if (!old) return old;
        return old.filter((s) => s.id !== res.removeId);
      });
      qc.invalidateQueries({ queryKey: ['staff_list'] });
      qc.invalidateQueries({ queryKey: ['team_admin_list'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
    },
  });
}

// ============================================================================
// Global Sync Function + Realtime Hook (mount ONCE in Layout shell only)
// ============================================================================

let activeSyncFn: (() => Promise<void>) | null = null;

export async function triggerSyncNow(): Promise<void> {
  if (activeSyncFn) {
    await activeSyncFn();
  }
}

export function useRealtimeAndOfflineSync() {
  const { user, staff, isOwner, refreshProfile } = useAuth();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { t } = useI18n();

  const syncNow = useCallback(async () => {
    if (!navigator.onLine || !user || !staff || !isSupabaseConfigured) return;
    updateSyncSnapshot({ syncing: true });
    const res = await flushPendingOrders();
    await refreshPendingQueueStats();
    updateSyncSnapshot({
      syncing: false,
      lastSyncedAt: new Date().toISOString(),
      lastError: res.failedCount > 0 ? `${res.failedCount} pending failed` : null,
    });
    if (res.syncedCount > 0) {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['followup_orders'] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
    }
  }, [qc, staff, user]);

  useEffect(() => {
    activeSyncFn = syncNow;
    return () => {
      if (activeSyncFn === syncNow) activeSyncFn = null;
    };
  }, [syncNow]);

  useEffect(() => {
    if (user && staff && isSupabaseConfigured) {
      prefetchCriticalData(qc, user.id, isOwner);
    }
  }, [isOwner, qc, staff, user]);

  useEffect(() => {
    refreshPendingQueueStats();

    const onOnline = () => {
      updateSyncSnapshot({ online: true });
      syncNow();
    };
    const onOffline = () => {
      updateSyncSnapshot({ online: false, realtimeConnected: false });
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    if (navigator.onLine && user && staff && isSupabaseConfigured) {
      syncNow();
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncNow, staff, user]);

  const realtimeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!user || !staff || !isSupabaseConfigured) return;

    const scheduleInvalidation = () => {
      if (realtimeTimerRef.current) window.clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = window.setTimeout(() => {
        qc.invalidateQueries({ queryKey: ['orders'] });
        qc.invalidateQueries({ queryKey: ['followup_orders'] });
        qc.invalidateQueries({ queryKey: ['sales_summary'] });
        qc.invalidateQueries({ queryKey: ['profit_summary'] });
      }, 180);
    };

    const channel = supabase
      .channel('sheveils-orders-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          const newRow = payload.new as Record<string, unknown> | undefined;
          const oldRow = payload.old as Record<string, unknown> | undefined;
          const createdBy = (newRow?.created_by || oldRow?.created_by) as string | undefined;
          const actorId = (newRow?.updated_by || newRow?.created_by) as string | undefined;
          const orderNo = (newRow?.order_no as number | undefined) || 0;

          // Staff members only react to their own orders
          if (!isOwner && createdBy && createdBy !== user.id) {
            return;
          }

          scheduleInvalidation();
          updateSyncSnapshot({ lastSyncedAt: new Date().toISOString() });

          if (isOwner && actorId && actorId !== user.id && orderNo > 0) {
            const staffMap = getCachedStaffMap();
            const staffName = staffMap.get(actorId) || 'Teammate';
            if (payload.eventType === 'INSERT') {
              showToast(t('realtime_new_order', { staff: staffName, no: orderNo }), {
                variant: 'info',
              });
            } else if (payload.eventType === 'UPDATE') {
              showToast(t('realtime_updated_order', { no: orderNo }), { variant: 'info' });
            }
          }
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'staff' },
        (payload) => {
          qc.invalidateQueries({ queryKey: ['staff_list'] });
          qc.invalidateQueries({ queryKey: ['team_admin_list'] });
          const newRow = payload.new as { id?: string } | undefined;
          if (newRow?.id === user.id) {
            void refreshProfile();
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'settings' },
        () => {
          qc.invalidateQueries({ queryKey: ['settings'] });
        },
      )
      .subscribe((status) => {
        updateSyncSnapshot({ realtimeConnected: status === 'SUBSCRIBED' });
      });

    return () => {
      if (realtimeTimerRef.current) {
        window.clearTimeout(realtimeTimerRef.current);
        realtimeTimerRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [isOwner, qc, refreshProfile, showToast, staff, t, user]);

  return { syncNow };
}
