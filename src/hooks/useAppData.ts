import { useEffect, useCallback, useSyncExternalStore } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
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
import { queryClient as globalQueryClient } from '@/lib/queryClient';
import type {
  AppSettings,
  CustomerLookupResult,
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
// Row Mapper (Supports BOTH PostgREST `order_items` and RPC `items`!)
// ============================================================================

function getCachedStaffMap(): Map<string, string> {
  const map = new Map<string, string>();
  const staffList = globalQueryClient.getQueryData<StaffMember[]>(['staff_list']) || [];
  for (const s of staffList) {
    map.set(s.id, s.name);
  }
  return map;
}

function getCachedProductImageMap(): { byId: Map<string, string>; byName: Map<string, string> } {
  const byId = new Map<string, string>();
  const byName = new Map<string, string>();
  const products = globalQueryClient.getQueryData<Product[]>(['products']) || [];
  for (const p of products) {
    if (p.image_path) {
      byId.set(p.id, p.image_path);
      byName.set(p.name.toLowerCase(), p.image_path);
    }
  }
  return { byId, byName };
}

function mapOrderRow(row: Record<string, unknown>): Order {
  const staffMap = getCachedStaffMap();
  const imgMaps = getCachedProductImageMap();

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
    total: Number(row.total) || 0,
    advance_amount: Number(row.advance_amount) || 0,
    advance_method: String(row.advance_method || ''),
    payment_status: (row.payment_status as Order['payment_status']) || 'unpaid',
    status: (row.status as OrderStatus) || 'pending',
    cancel_reason: (row.cancel_reason as string | null) ?? null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    deleted_at: (row.deleted_at as string | null) ?? null,
    items,
  };
}

// Fast, flat join query without fragile constraint hints or 2-level nested joins
const ORDER_SELECT =
  'id, client_id, order_no, legacy_id, source, created_by, updated_by, name, phone, phone_norm, address, notes, receipt_link, location, is_exchange, product_total, delivery_charge, is_free_delivery, discount, total, advance_amount, advance_method, payment_status, status, cancel_reason, created_at, updated_at, deleted_at, order_items(id, order_id, kind, product_id, name, short, variant, size, qty, unit_price, subtotal)';

// ============================================================================
// Core Catalog & Settings Queries (5-minute staleTime for fast tab switching)
// ============================================================================

const CATALOG_STALE_MS = 1000 * 60 * 5;

export function useProducts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['products'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('id, legacy_id, name, short, price, variants, image_path, sort, active')
        .order('sort', { ascending: true })
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as Product[];
    },
  });
}

export function useSizes() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['sizes'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sizes')
        .select('name, sort')
        .order('sort', { ascending: true })
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as SizeOption[];
    },
  });
}

export function useSettings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['settings'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    queryFn: async (): Promise<AppSettings> => {
      const { data, error } = await supabase
        .from('settings')
        .select('id, company, delivery, team_sales_visible')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        return {
          id: 1,
          company: { name: 'SheVeils', address: 'Dhaka, Bangladesh', phone: '', logo_path: '' },
          delivery: { inside: 80, outside: 120 },
          team_sales_visible: false,
        };
      }
      return data as AppSettings;
    },
  });
}

export function useSavedMessages() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['saved_messages'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('saved_messages')
        .select('id, title, body, sort')
        .order('sort', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data || []) as SavedMessage[];
    },
  });
}

export function useStaffList() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['staff_list'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('staff')
        .select('id, name, role, created_at')
        .order('role', { ascending: true })
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as StaffMember[];
    },
  });
}

// OWNER-ONLY Queries (never executed for staff role)
export function useProductCosts() {
  const { isOwner } = useAuth();
  return useQuery({
    queryKey: ['product_costs'],
    enabled: isOwner && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    queryFn: async () => {
      const { data, error } = await supabase.from('product_costs').select('product_id, cost');
      if (error) throw error;
      return (data || []) as ProductCost[];
    },
  });
}

export function useOwnerSettings() {
  const { isOwner } = useAuth();
  return useQuery({
    queryKey: ['owner_settings'],
    enabled: isOwner && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    queryFn: async (): Promise<OwnerSettings> => {
      const { data, error } = await supabase
        .from('owner_settings')
        .select('id, expense')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      return (
        (data as OwnerSettings | null) || {
          id: 1,
          expense: { adDailyUsd: 10, usdRate: 150, wages: [] },
        }
      );
    },
  });
}

// ============================================================================
// Orders Infinite List (30 per page, server-side search & filters)
// ============================================================================

export type DateFilterKind = 'all' | 'today' | 'week' | 'month';

export interface OrdersQueryParams {
  search: string;
  dateFilter: DateFilterKind;
  statusFilter: OrderStatus | 'all';
  sourceFilter: OrderSource | 'all';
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

const PAGE_SIZE = 30;

export function useOrdersInfinite(params: OrdersQueryParams) {
  const { user, staff } = useAuth();
  const normalizedSearch = params.search.trim().toLowerCase();

  return useInfiniteQuery({
    queryKey: ['orders', normalizedSearch, params.dateFilter, params.statusFilter, params.sourceFilter],
    enabled: Boolean(user && staff) && isSupabaseConfigured,
    initialPageParam: 0,
    queryFn: async ({ pageParam = 0 }) => {
      const fromIdx = pageParam * PAGE_SIZE;
      const toIdx = fromIdx + PAGE_SIZE - 1;
      const { from } = getDateRangeIso(params.dateFilter);

      let query = supabase
        .from('orders')
        .select(ORDER_SELECT)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .range(fromIdx, toIdx);

      if (from) query = query.gte('created_at', from);
      if (params.statusFilter !== 'all') query = query.eq('status', params.statusFilter);
      if (params.sourceFilter !== 'all') query = query.eq('source', params.sourceFilter);
      if (normalizedSearch) {
        query = query.ilike('search_text', `%${normalizedSearch}%`);
      }

      const { data, error } = await query;
      if (error) {
        updateSyncSnapshot({ lastError: error.message });
        throw error;
      }

      updateSyncSnapshot({ lastSyncedAt: new Date().toISOString(), lastError: null });
      const items = (data || []).map((r) => mapOrderRow(r as unknown as Record<string, unknown>));
      return {
        items,
        nextPage: items.length === PAGE_SIZE ? pageParam + 1 : undefined,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });
}

// Non-looping reader of pending queue orders from syncSnapshot
export function usePendingQueueOrders() {
  const sync = useSyncStore();
  return {
    queueOrders: sync.pendingOrders.map(pendingPayloadToOptimisticOrder),
  };
}

export function useDeletedOrders(enabled: boolean) {
  const { user, staff } = useAuth();
  return useQuery({
    queryKey: ['deleted_orders'],
    enabled: Boolean(user && staff) && enabled && isSupabaseConfigured,
    queryFn: async () => {
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from('orders')
        .select(ORDER_SELECT)
        .not('deleted_at', 'is', null)
        .gte('deleted_at', cutoff)
        .order('deleted_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data || []).map((r) => mapOrderRow(r as unknown as Record<string, unknown>));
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

export function useCustomerLookup(phone: string) {
  const { user, staff } = useAuth();
  const digits = phone.replace(/\D/g, '');
  const enabled = Boolean(user && staff) && digits.length >= 10 && isSupabaseConfigured;

  return useQuery({
    queryKey: ['customer_lookup', digits],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('customer_lookup', { p_phone: phone });
      if (error) throw error;
      return data as CustomerLookupResult;
    },
  });
}

export function useSalesSummary(pFrom: string | null, pTo: string | null) {
  const { user, staff } = useAuth();
  return useQuery({
    queryKey: ['sales_summary', pFrom, pTo],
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
// Mutations (Optimistic UI + Offline Queue + Row-Level Cache Patching)
// ============================================================================

function patchOrderInInfiniteCaches(
  qc: ReturnType<typeof useQueryClient>,
  updated: Order,
) {
  qc.setQueriesData<InfiniteData<{ items: Order[]; nextPage?: number }>>(
    { queryKey: ['orders'] },
    (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: page.items.map((o) => (o.id === updated.id ? updated : o)),
        })),
      };
    },
  );
}

function removeOrderFromInfiniteCaches(
  qc: ReturnType<typeof useQueryClient>,
  orderId: string,
) {
  qc.setQueriesData<InfiniteData<{ items: Order[]; nextPage?: number }>>(
    { queryKey: ['orders'] },
    (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: page.items.filter((o) => o.id !== orderId),
        })),
      };
    },
  );
}

function prependOrderToDefaultCache(
  qc: ReturnType<typeof useQueryClient>,
  order: Order,
) {
  qc.setQueriesData<InfiniteData<{ items: Order[]; nextPage?: number }>>(
    { queryKey: ['orders'] },
    (old) => {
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
    },
  );
}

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
        // Guarantee items are always populated even if RPC projection omits anything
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
    mutationFn: async (params: {
      orderId: string;
      expectedUpdatedAt: string;
      payload: Record<string, unknown>;
    }) => {
      const { data, error } = await supabase.rpc('update_order', {
        p_order_id: params.orderId,
        p_expected_updated_at: params.expectedUpdatedAt,
        payload: params.payload,
      });
      if (error) throw new Error(error.message);
      const updated = mapOrderRow(data as Record<string, unknown>);
      patchOrderInInfiniteCaches(qc, updated);
      qc.invalidateQueries({ queryKey: ['order_events', params.orderId] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
      return updated;
    },
  });
}

export function useUpdateOrderStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      orderId: string;
      status: OrderStatus;
      cancelReason?: string | null;
      expectedUpdatedAt?: string | null;
    }) => {
      const { data, error } = await supabase.rpc('update_order_status', {
        p_order_id: params.orderId,
        p_status: params.status,
        p_cancel_reason: params.cancelReason ?? null,
        p_expected_updated_at: params.expectedUpdatedAt ?? null,
      });
      if (error) throw new Error(error.message);
      const updated = mapOrderRow(data as Record<string, unknown>);
      patchOrderInInfiniteCaches(qc, updated);
      qc.invalidateQueries({ queryKey: ['order_events', params.orderId] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
      return updated;
    },
  });
}

export function useUpdateOrderPayment() {
  const qc = useQueryClient();
  return useMutation({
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
      const updated = mapOrderRow(data as Record<string, unknown>);
      patchOrderInInfiniteCaches(qc, updated);
      qc.invalidateQueries({ queryKey: ['order_events', params.orderId] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
      return updated;
    },
  });
}

export function useSoftDeleteOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await supabase.rpc('soft_delete_order', { p_order_id: orderId });
      if (error) throw new Error(error.message);
      removeOrderFromInfiniteCaches(qc, orderId);
      qc.invalidateQueries({ queryKey: ['deleted_orders'] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
      return orderId;
    },
  });
}

export function useRestoreOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: string) => {
      const { data, error } = await supabase.rpc('restore_order', { p_order_id: orderId });
      if (error) throw new Error(error.message);
      const restored = mapOrderRow(data as Record<string, unknown>);
      prependOrderToDefaultCache(qc, restored);
      qc.invalidateQueries({ queryKey: ['deleted_orders'] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
      return restored;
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
  const { user, staff } = useAuth();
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

  useEffect(() => {
    if (!user || !staff || !isSupabaseConfigured) return;

    const channel = supabase
      .channel('sheveils-orders-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          const newRow = payload.new as Record<string, unknown> | undefined;
          const actorId = (newRow?.updated_by || newRow?.created_by) as string | undefined;
          const orderNo = (newRow?.order_no as number | undefined) || 0;

          qc.invalidateQueries({ queryKey: ['orders'] });
          qc.invalidateQueries({ queryKey: ['sales_summary'] });
          qc.invalidateQueries({ queryKey: ['profit_summary'] });
          updateSyncSnapshot({ lastSyncedAt: new Date().toISOString() });

          if (actorId && actorId !== user.id && orderNo > 0) {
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
      .subscribe((status) => {
        updateSyncSnapshot({ realtimeConnected: status === 'SUBSCRIBED' });
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc, showToast, staff, t, user]);

  return { syncNow };
}
