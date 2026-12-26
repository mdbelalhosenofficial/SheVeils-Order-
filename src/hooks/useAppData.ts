import { useEffect, useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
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
  hasShippedEvent,
  normalizeOrderStatus,
  resolveEffectiveOrderStatus,
  toLegacyStatusFallback,
} from '@/lib/orderStatus';
import {
  filterAndSortOrdersBySearch,
  normalizeSearchInput,
  parseOrderSearch,
  sanitizePostgrestToken,
} from '@/lib/orderSearch';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { useI18n } from '@/i18n';
import {
  applyPendingActionsToOrders,
  enqueuePendingAction,
  enqueuePendingAppAction,
  enqueuePendingOrder,
  flushPendingActions,
  flushPendingAppActions,
  flushPendingOrders,
  getPendingActions,
  getPendingAppActions,
  getPendingOrders,
  patchPendingOrder,
  pendingPayloadToOptimisticOrder,
  removePendingOrder,
  type PendingAppAction,
  type PendingOrderAction,
} from '@/lib/offlineQueue';
import {
  getLastMirrorMutationTs,
  getOrdersMirrorSnapshot,
  isMirrorReadyForLocalAnalytics,
  mergePageIntoOrdersMirror,
  patchOrderInMirror,
  removeOrderFromMirror,
  setOrdersMirror,
  upsertOrderInMirror,
  useOrdersMirror,
} from '@/lib/offlineOrdersStore';
import {
  computeLocalProfitSummary,
  computeLocalSalesSummary,
  filterOrdersByDateRange,
  mergeOrdersWithPendingQueue,
} from '@/lib/localAnalytics';
import {
  markReviewAskedLocal,
  readCachedOrdersSnapshot,
  readLocalJson,
  readReviewAskedSet,
  writeCachedOrdersSnapshot,
  writeLocalJson,
} from '@/lib/localCache';
import {
  getPrefetchedScope,
  queryClient as globalQueryClient,
  setPrefetchedScope,
} from '@/lib/queryClient';
import { writeLocalDutySchedule } from '@/lib/duty';
import { resolveCurrentPermissions, writeLocalStaffProfile } from '@/lib/permissions';
import type {
  AppSettings,
  CustomerLookupResult,
  DutySchedule,
  Order,
  OrderEvent,
  OrderSource,
  OrderStatus,
  OwnerActivityLog,
  OwnerSettings,
  PendingOrderPayload,
  PositionPresetId,
  Product,
  ProductCost,
  ProfitSummary,
  SalesSummary,
  SavedMessage,
  SizeOption,
  StaffMember,
  StaffPermissions,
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
  pendingActions: PendingOrderAction[];
  pendingAppActions: PendingAppAction[];
  pendingOrdersCount: number;
  pendingActionsCount: number;
  pendingAppActionsCount: number;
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
  pendingActions: [],
  pendingAppActions: [],
  pendingOrdersCount: 0,
  pendingActionsCount: 0,
  pendingAppActionsCount: 0,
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
  const [queue, actions, appActions] = await Promise.all([
    getPendingOrders(),
    getPendingActions(),
    getPendingAppActions(),
  ]);
  updateSyncSnapshot({
    pendingOrders: queue,
    pendingActions: actions,
    pendingAppActions: appActions,
    pendingOrdersCount: queue.length,
    pendingActionsCount: actions.length,
    pendingAppActionsCount: appActions.length,
    pendingCount: queue.length + actions.length + appActions.length,
    failedCount:
      queue.filter((q) => q._failed).length +
      actions.filter((a) => a._failed).length +
      appActions.filter((a) => a._failed).length,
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
    status: resolveEffectiveOrderStatus(row.status, rawEvents),
    cancel_reason: (row.cancel_reason as string | null) ?? null,
    _wasShipped: hasShippedEvent(rawEvents),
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
  if (!navigator.onLine) {
    const cached = readLocalJson<Product[]>('products');
    if (cached) return cached;
  }
  try {
    const { data, error } = await supabase
      .from('products')
      .select('id, legacy_id, name, short, price, variants, image_path, sort, active')
      .order('sort', { ascending: true })
      .order('name', { ascending: true });
    if (error) throw error;
    const rows = (data || []) as Product[];
    writeLocalJson('products', rows);
    return rows;
  } catch (err) {
    const cached = readLocalJson<Product[]>('products');
    if (cached && isNetworkError(err)) return cached;
    throw err;
  }
}

async function fetchSizesQuery(): Promise<SizeOption[]> {
  if (!navigator.onLine) {
    const cached = readLocalJson<SizeOption[]>('sizes');
    if (cached) return cached;
  }
  try {
    const { data, error } = await supabase
      .from('sizes')
      .select('name, sort')
      .order('sort', { ascending: true })
      .order('name', { ascending: true });
    if (error) throw error;
    const rows = (data || []) as SizeOption[];
    writeLocalJson('sizes', rows);
    return rows;
  } catch (err) {
    const cached = readLocalJson<SizeOption[]>('sizes');
    if (cached && isNetworkError(err)) return cached;
    throw err;
  }
}

function getCachedAuthContext(): { userId: string | null; isOwner: boolean } {
  try {
    const raw = localStorage.getItem('sheveils_staff_profile_v1');
    if (!raw) return { userId: null, isOwner: false };
    const parsed = JSON.parse(raw) as { id?: unknown; role?: unknown };
    return {
      userId: typeof parsed?.id === 'string' ? parsed.id : null,
      isOwner: parsed?.role === 'owner',
    };
  } catch {
    return { userId: null, isOwner: false };
  }
}

function sanitizeSettingsForViewer(
  settings: AppSettings,
  auth: { userId: string | null; isOwner: boolean },
): AppSettings {
  if (auth.isOwner || !settings.company?.staff_profiles) return settings;
  const profiles = settings.company.staff_profiles;
  const nextCompany = { ...settings.company };
  if (auth.userId && profiles[auth.userId]) {
    nextCompany.staff_profiles = { [auth.userId]: profiles[auth.userId] };
  } else {
    delete nextCompany.staff_profiles;
  }
  return {
    ...settings,
    company: nextCompany,
  };
}

function sanitizeStaffRowsForViewer(
  rows: StaffMember[],
  auth: { userId: string | null; isOwner: boolean },
): StaffMember[] {
  if (auth.isOwner) return rows;
  return rows
    .map((row): StaffMember => {
      if (auth.userId && row.id === auth.userId) return row;
      return {
        id: row.id,
        name: row.name,
        duty_schedule: row.duty_schedule,
        created_at: row.created_at,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function fetchSettingsQuery(): Promise<AppSettings> {
  const auth = getCachedAuthContext();
  if (!navigator.onLine) {
    const cached = readLocalJson<AppSettings>('settings');
    if (cached) return sanitizeSettingsForViewer(cached, auth);
  }
  try {
    let raw: AppSettings | null = null;
    const rpcRes = await supabase.rpc('get_app_settings');
    const rpcErr = rpcRes.error;
    if (!rpcErr && rpcRes.data && typeof rpcRes.data === 'object') {
      raw = rpcRes.data as AppSettings;
    } else {
      const msg = String(rpcErr?.message || '');
      const missingRpc =
        !rpcErr ||
        rpcErr.code === '42883' ||
        /get_app_settings|Could not find the function|does not exist/i.test(msg);
      if (!missingRpc) throw rpcErr;

      const { data, error } = await supabase
        .from('settings')
        .select('id, company, delivery, team_sales_visible')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      raw = (data as AppSettings | null) || null;
    }

    const baseResult: AppSettings = raw || {
      id: 1,
      company: { name: 'SheVeils', address: 'Dhaka, Bangladesh', phone: '', logo_path: '' },
      delivery: { inside: 80, outside: 120 },
      team_sales_visible: false,
    };
    const sanitized = sanitizeSettingsForViewer(baseResult, auth);
    writeLocalJson('settings', sanitized);
    return sanitized;
  } catch (err) {
    const cached = readLocalJson<AppSettings>('settings');
    if (cached && isNetworkError(err)) return sanitizeSettingsForViewer(cached, auth);
    throw err;
  }
}

async function fetchSavedMessagesQuery(): Promise<SavedMessage[]> {
  if (!navigator.onLine) {
    const cached = readLocalJson<SavedMessage[]>('messages');
    if (cached) return cached;
  }
  try {
    const { data, error } = await supabase
      .from('saved_messages')
      .select('id, title, body, sort')
      .order('sort', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    const rows = (data || []) as SavedMessage[];
    writeLocalJson('messages', rows);
    return rows;
  } catch (err) {
    const cached = readLocalJson<SavedMessage[]>('messages');
    if (cached && isNetworkError(err)) return cached;
    throw err;
  }
}

let supportsDutyColumn = true;
let supportsProfileColumns = true;

async function fetchStaffListQuery(): Promise<StaffMember[]> {
  const auth = getCachedAuthContext();
  if (!navigator.onLine) {
    const cached = readLocalJson<StaffMember[]>('staff');
    if (cached) return sanitizeStaffRowsForViewer(cached, auth);
  }
  try {
    let rows: StaffMember[] = [];
    let resolved = false;

    const rosterRpc = await supabase.rpc('get_team_roster');
    if (!rosterRpc.error && Array.isArray(rosterRpc.data)) {
      rows = rosterRpc.data as StaffMember[];
      resolved = true;
    } else if (rosterRpc.error) {
      const rMsg = String(rosterRpc.error.message || '');
      const missingRpc =
        rosterRpc.error.code === '42883' ||
        /get_team_roster|Could not find the function|does not exist/i.test(rMsg);
      if (!missingRpc) throw rosterRpc.error;
    }

    if (!resolved && supportsProfileColumns && supportsDutyColumn) {
      const full = await supabase
        .from('staff')
        .select('id, name, role, position, position_preset, permissions, duty_schedule, created_at')
        .order('role', { ascending: true })
        .order('name', { ascending: true });

      if (
        full.error &&
        (full.error.code === '42703' ||
          /position|position_preset|permissions|duty_schedule|42703/i.test(String(full.error.message || '')))
      ) {
        if (/position|position_preset|permissions/i.test(String(full.error.message || ''))) {
          supportsProfileColumns = false;
        }
        if (/duty_schedule/i.test(String(full.error.message || ''))) {
          supportsDutyColumn = false;
        }
      } else {
        if (full.error) throw full.error;
        rows = (full.data || []) as StaffMember[];
        resolved = true;
      }
    }

    if (!resolved && supportsDutyColumn) {
      const mid = await supabase
        .from('staff')
        .select('id, name, role, duty_schedule, created_at')
        .order('role', { ascending: true })
        .order('name', { ascending: true });

      if (
        mid.error &&
        (mid.error.code === '42703' || /duty_schedule|42703/i.test(String(mid.error.message || '')))
      ) {
        supportsDutyColumn = false;
      } else {
        if (mid.error) throw mid.error;
        rows = (mid.data || []) as StaffMember[];
        resolved = true;
      }
    }

    if (!resolved) {
      const fallback = await supabase
        .from('staff')
        .select('id, name, role, created_at')
        .order('role', { ascending: true })
        .order('name', { ascending: true });
      if (fallback.error) throw fallback.error;
      rows = (fallback.data || []) as StaffMember[];
    }

    const sanitized = sanitizeStaffRowsForViewer(rows, auth);
    for (const row of sanitized) {
      if (row.duty_schedule && typeof row.duty_schedule === 'object' && Object.keys(row.duty_schedule).length > 0) {
        writeLocalDutySchedule(row.id, row.duty_schedule);
      }
      const canPersistProfile = auth.isOwner || (auth.userId && row.id === auth.userId);
      if (
        canPersistProfile &&
        (row.position ||
          row.position_preset ||
          (row.permissions && typeof row.permissions === 'object' && Object.keys(row.permissions).length > 0))
      ) {
        writeLocalStaffProfile(row.id, {
          position: row.position ?? null,
          position_preset: row.position_preset ?? null,
          permissions: row.permissions ?? null,
        });
      }
    }
    writeLocalJson('staff', sanitized);
    return sanitized;
  } catch (err) {
    const cached = readLocalJson<StaffMember[]>('staff');
    if (cached && isNetworkError(err)) return sanitizeStaffRowsForViewer(cached, auth);
    throw err;
  }
}

function getCatalogInitialUpdatedAt(): number {
  return getPrefetchedScope() ? Date.now() - 30_000 : 0;
}

export function useProducts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['products'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<Product[]>('products'),
    initialDataUpdatedAt: getCatalogInitialUpdatedAt,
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
    initialDataUpdatedAt: getCatalogInitialUpdatedAt,
    queryFn: fetchSizesQuery,
  });
}

export function useSettings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['settings'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => {
      const cached = readLocalJson<AppSettings>('settings');
      return cached ? sanitizeSettingsForViewer(cached, getCachedAuthContext()) : undefined;
    },
    initialDataUpdatedAt: getCatalogInitialUpdatedAt,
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
    initialDataUpdatedAt: getCatalogInitialUpdatedAt,
    queryFn: fetchSavedMessagesQuery,
  });
}

export function useStaffList() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['staff_list'],
    enabled: Boolean(user) && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => {
      const cached = readLocalJson<StaffMember[]>('staff');
      return cached ? sanitizeStaffRowsForViewer(cached, getCachedAuthContext()) : undefined;
    },
    initialDataUpdatedAt: getCatalogInitialUpdatedAt,
    queryFn: fetchStaffListQuery,
  });
}

function useResolvedAccess() {
  const { user, staff, isOwner, refreshProfile } = useAuth();
  const { data: staffList = [] } = useStaffList();
  const { data: settings } = useSettings();
  return useMemo(() => {
    const resolved = resolveCurrentPermissions(staff, staffList, settings);
    return {
      user,
      staff,
      refreshProfile,
      staffList,
      settings,
      ...resolved,
      isOwner: isOwner || resolved.isOwner,
    };
  }, [user, staff, isOwner, refreshProfile, staffList, settings]);
}

export function useProductCosts() {
  const { isOwner, perms } = useResolvedAccess();
  const canReadCosts = isOwner || perms.view_profit_loss || perms.manage_expenses || perms.manage_products;
  return useQuery({
    queryKey: ['product_costs'],
    enabled: canReadCosts && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<ProductCost[]>('product_costs'),
    initialDataUpdatedAt: getCatalogInitialUpdatedAt,
    queryFn: async () => {
      if (!navigator.onLine) {
        const cached = readLocalJson<ProductCost[]>('product_costs');
        if (cached) return cached;
      }
      try {
        const { data, error } = await supabase.from('product_costs').select('product_id, cost');
        if (error) throw error;
        const rows = (data || []) as ProductCost[];
        writeLocalJson('product_costs', rows);
        return rows;
      } catch (err) {
        const cached = readLocalJson<ProductCost[]>('product_costs');
        if (cached && isNetworkError(err)) return cached;
        throw err;
      }
    },
  });
}

export function useOwnerSettings() {
  const { isOwner, perms } = useResolvedAccess();
  const canReadExpense = isOwner || perms.view_profit_loss || perms.manage_expenses;
  return useQuery({
    queryKey: ['owner_settings'],
    enabled: canReadExpense && isSupabaseConfigured,
    staleTime: CATALOG_STALE_MS,
    initialData: () => readLocalJson<OwnerSettings>('owner_settings'),
    initialDataUpdatedAt: getCatalogInitialUpdatedAt,
    queryFn: async (): Promise<OwnerSettings> => {
      if (!navigator.onLine) {
        const cached = readLocalJson<OwnerSettings>('owner_settings');
        if (cached) return cached;
      }
      try {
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
      } catch (err) {
        const cached = readLocalJson<OwnerSettings>('owner_settings');
        if (cached && isNetworkError(err)) return cached;
        throw err;
      }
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

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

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
    if (params.statusFilter !== 'all' && normalizeOrderStatus(o.status) !== params.statusFilter) return false;
    if (params.sourceFilter !== 'all' && o.source !== params.sourceFilter) return false;
    if (fromMs > 0 && new Date(o.created_at).getTime() < fromMs) return false;
    return true;
  });

  if (!params.search.trim()) return base;
  return filterAndSortOrdersBySearch(base, params.search);
}

const PAGE_SIZE = 30;
const MIRROR_BATCH_SIZE = 500;
const MIRROR_MAX_ORDERS = 5000;

export function getStableTodayEndIso(): string {
  return getDhakaTodayRange().endIso;
}

export function useAllCachedOrders(): Order[] {
  const { user, canViewAllOrders } = useResolvedAccess();
  return useOrdersMirror(user?.id || null, canViewAllOrders);
}

const mirrorSyncInFlight = new Set<string>();

export async function syncFullOrdersMirror(
  userId: string,
  isOwner: boolean,
): Promise<Order[]> {
  const scopeKey = `${userId}:${isOwner ? 'owner' : 'staff'}`;
  if (!isSupabaseConfigured || !userId || !navigator.onLine) {
    return getOrdersMirrorSnapshot(userId, isOwner);
  }
  if (mirrorSyncInFlight.has(scopeKey)) {
    return getOrdersMirrorSnapshot(userId, isOwner);
  }

  mirrorSyncInFlight.add(scopeKey);
  try {
    const allRows: Order[] = [];
    let offset = 0;
    let hadError = false;

    while (offset < MIRROR_MAX_ORDERS) {
      const buildBatch = (selectCols: string) => {
        let q = supabase
          .from('orders')
          .select(selectCols)
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .range(offset, offset + MIRROR_BATCH_SIZE - 1);
        if (!isOwner && userId) {
          q = q.eq('created_by', userId);
        }
        return q;
      };

      let { data, error } = await buildBatch(getOrderSelectColumns());
      if (error && supportsReviewColumns && isMissingReviewColumnError(error)) {
        supportsReviewColumns = false;
        const retry = await buildBatch(ORDER_SELECT_BASE);
        data = retry.data;
        error = retry.error;
      }
      if (error) {
        hadError = true;
        break;
      }

      const mapped = mapOrderRows(data);
      if (mapped.length === 0) break;

      allRows.push(...mapped);

      // Flush first batch immediately so Status Counts & Analytics become 100% exact within ~100ms
      if (offset === 0 && mapped.length === MIRROR_BATCH_SIZE) {
        const withPending = applyPendingActionsToOrders(mapped, syncSnapshot.pendingActions);
        mergePageIntoOrdersMirror(userId, isOwner, withPending);
      }

      if (mapped.length < MIRROR_BATCH_SIZE) break;
      offset += MIRROR_BATCH_SIZE;
      // Yield 16ms to keep touch/UI 60fps responsive between large batches
      await new Promise((r) => window.setTimeout(r, 16));
    }

    if (!hadError) {
      if (allRows.length > 0) {
        const withPending = applyPendingActionsToOrders(allRows, syncSnapshot.pendingActions);
        return setOrdersMirror(userId, isOwner, withPending);
      }
      if (offset === 0) {
        return setOrdersMirror(userId, isOwner, []);
      }
    }
    if (allRows.length > 0) {
      const withPending = applyPendingActionsToOrders(allRows, syncSnapshot.pendingActions);
      mergePageIntoOrdersMirror(userId, isOwner, withPending);
    }
    return getOrdersMirrorSnapshot(userId, isOwner);
  } finally {
    mirrorSyncInFlight.delete(scopeKey);
  }
}

function getLocalFilteredOrdersPage(
  params: OrdersQueryParams,
  pageParam: number,
  authScope: OrdersAuthScope,
): { items: Order[]; nextPage?: number } {
  const userId = authScope.userId || '';
  const mirror = getOrdersMirrorSnapshot(userId, authScope.isOwner);
  const combined = mergeOrdersWithPendingQueue(
    mirror,
    syncSnapshot.pendingOrders,
    userId,
    authScope.isOwner,
  );
  const withPendingActions = applyPendingActionsToOrders(combined, syncSnapshot.pendingActions);
  const filtered = filterOrdersLocally(withPendingActions, params, authScope).sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || '')),
  );
  const start = pageParam * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);
  return {
    items: slice,
    nextPage: start + PAGE_SIZE < filtered.length ? pageParam + 1 : undefined,
  };
}

async function fetchOrdersPage(
  params: OrdersQueryParams,
  pageParam: number,
  authScope: OrdersAuthScope,
): Promise<{ items: Order[]; nextPage?: number }> {
  const parsedSearch = parseOrderSearch(params.search);
  const fromIdx = pageParam * PAGE_SIZE;
  const toIdx = fromIdx + PAGE_SIZE - 1;
  const { from } = getDateRangeIso(params.dateFilter);

  if (!navigator.onLine) {
    return getLocalFilteredOrdersPage(params, pageParam, authScope);
  }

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
      if (params.statusFilter === 'partly_delivered') {
        q = q.in('status', ['partly_delivered', 'order_delivered', 'order_shipped', 'delivered']);
      } else {
        const legacyMatch = toLegacyStatusFallback(params.statusFilter);
        if (legacyMatch) {
          q = q.in('status', [params.statusFilter, legacyMatch]);
        } else {
          q = q.eq('status', params.statusFilter);
        }
      }
    }
    if (params.sourceFilter !== 'all') q = q.eq('source', params.sourceFilter);
    if (parsedSearch.kind === 'order_no') {
      q = q.eq('order_no', parsedSearch.orderNo);
    } else if (parsedSearch.kind === 'digits') {
      if (parsedSearch.digits.length >= 4) {
        const d = sanitizePostgrestToken(parsedSearch.digits);
        q = q.or(`order_no.eq.${parsedSearch.num},phone_norm.ilike.%${d}%,phone.ilike.%${d}%`);
      } else {
        q = q.eq('order_no', parsedSearch.num);
      }
    } else if (parsedSearch.kind === 'phone') {
      const p = sanitizePostgrestToken(parsedSearch.digits);
      if (p) {
        q = q.or(`phone_norm.ilike.%${p}%,phone.ilike.%${p}%`);
      }
    } else if (parsedSearch.kind === 'text') {
      for (const tok of parsedSearch.tokens) {
        const safeTok = sanitizePostgrestToken(tok);
        if (safeTok) {
          q = q.ilike('search_text', `%${safeTok}%`);
        }
      }
    }
    return q;
  };

  try {
    let { data, error } = await buildQuery(getOrderSelectColumns());
    if (error && supportsReviewColumns && isMissingReviewColumnError(error)) {
      supportsReviewColumns = false;
      const retry = await buildQuery(ORDER_SELECT_BASE);
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      if (isNetworkError(error)) {
        return getLocalFilteredOrdersPage(params, pageParam, authScope);
      }
      updateSyncSnapshot({ lastError: error.message });
      throw error;
    }

    updateSyncSnapshot({ lastSyncedAt: new Date().toISOString(), lastError: null });
    const rawItems = mapOrderRows(data);
    const itemsWithPending = applyPendingActionsToOrders(rawItems, syncSnapshot.pendingActions);

    if (authScope.userId && itemsWithPending.length > 0) {
      mergePageIntoOrdersMirror(authScope.userId, authScope.isOwner, itemsWithPending);
    }

    const statusFiltered =
      params.statusFilter === 'all'
        ? itemsWithPending
        : itemsWithPending.filter((o) => normalizeOrderStatus(o.status) === params.statusFilter);
    const items =
      parsedSearch.kind === 'empty'
        ? statusFiltered
        : filterAndSortOrdersBySearch(statusFiltered, params.search);

    return {
      items,
      nextPage: rawItems.length === PAGE_SIZE ? pageParam + 1 : undefined,
    };
  } catch (err) {
    if (isNetworkError(err)) {
      return getLocalFilteredOrdersPage(params, pageParam, authScope);
    }
    throw err;
  }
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
  const { user, staff, canViewAllOrders } = useResolvedAccess();
  const qc = useQueryClient();
  const userId = user?.id || '';
  const normalizedSearch = normalizeSearchInput(params.search);
  const effectiveStaffFilter = canViewAllOrders ? params.staffFilter || 'all' : userId;
  const isDefault =
    !normalizedSearch &&
    params.dateFilter === 'all' &&
    params.statusFilter === 'all' &&
    params.sourceFilter === 'all' &&
    (!canViewAllOrders || effectiveStaffFilter === 'all');

  return useInfiniteQuery({
    queryKey: [
      'orders',
      userId,
      canViewAllOrders ? 'owner' : 'staff',
      normalizedSearch,
      params.dateFilter,
      params.statusFilter,
      params.sourceFilter,
      effectiveStaffFilter,
    ],
    enabled: Boolean(user && staff) && isSupabaseConfigured,
    initialPageParam: 0,
    staleTime: 60_000,
    initialData: () => {
      if (!userId) return undefined;
      const mirrorPool = getOrdersMirrorSnapshot(userId, canViewAllOrders);
      const defKey = getDefaultOrdersQueryKey(userId, canViewAllOrders);
      const defCached = qc.getQueryData<OrdersInfinite>([...defKey]);
      const basePool =
        mirrorPool.length > 0
          ? mirrorPool
          : defCached?.pages.flatMap((p) => p.items) ||
            readCachedOrdersSnapshot(userId) ||
            [];
      if (basePool.length === 0) return undefined;

      const filtered = filterOrdersLocally(
        applyPendingActionsToOrders(basePool, syncSnapshot.pendingActions),
        {
          search: normalizedSearch,
          dateFilter: params.dateFilter,
          statusFilter: params.statusFilter,
          sourceFilter: params.sourceFilter,
          staffFilter: effectiveStaffFilter,
        },
        { userId, isOwner: canViewAllOrders },
      );
      if (isDefault && filtered.length === 0) return undefined;
      const pageItems = filtered.slice(0, PAGE_SIZE);
      return {
        pages: [
          {
            items: pageItems,
            nextPage: filtered.length > PAGE_SIZE ? 1 : isDefault && pageItems.length >= PAGE_SIZE ? 1 : undefined,
          },
        ],
        pageParams: [0],
      };
    },
    initialDataUpdatedAt: () =>
      userId && isMirrorReadyForLocalAnalytics(userId, canViewAllOrders)
        ? getLastMirrorMutationTs(userId, canViewAllOrders) || Date.now() - 10_000
        : 0,
    queryFn: ({ pageParam = 0 }) =>
      fetchOrdersPage(params, pageParam, { userId, isOwner: canViewAllOrders }),
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });
}

// Prefetch core catalog, default orders, full mirror, and analytics in parallel immediately on login/app open
export function prefetchCriticalData(
  qc: QueryClient,
  userId: string,
  canViewAllOrders: boolean,
  canReadProfit = canViewAllOrders,
): void {
  const scopeKey = `${userId}:${canViewAllOrders ? 'owner' : 'staff'}:${canReadProfit ? 'pl' : 'nopl'}`;
  if (!isSupabaseConfigured || !userId || getPrefetchedScope() === scopeKey) return;
  setPrefetchedScope(scopeKey);

  const defaultParams: OrdersQueryParams = {
    search: '',
    dateFilter: 'all',
    statusFilter: 'all',
    sourceFilter: 'all',
    staffFilter: 'all',
  };

  const dhakaNow = new Date(Date.now() + DHAKA_OFFSET_MS);
  const monthStart = new Date(
    Date.UTC(dhakaNow.getUTCFullYear(), dhakaNow.getUTCMonth(), 1, 0, 0, 0, 0) - DHAKA_OFFSET_MS,
  ).toISOString();
  const todayRange = getDhakaTodayRange();
  const todayStart = todayRange.startIso;
  const stableEnd = todayRange.endIso;

  // Phase 1: Fast essential UI & permissions data first (unblocks nav & interactive views immediately)
  const essentialTasks: Array<Promise<unknown>> = [
    qc.prefetchQuery({ queryKey: ['settings'], queryFn: fetchSettingsQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchQuery({ queryKey: ['staff_list'], queryFn: fetchStaffListQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchQuery({ queryKey: ['products'], queryFn: fetchProductsQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchQuery({ queryKey: ['sizes'], queryFn: fetchSizesQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchQuery({ queryKey: ['saved_messages'], queryFn: fetchSavedMessagesQuery, staleTime: CATALOG_STALE_MS }),
    qc.prefetchInfiniteQuery({
      queryKey: [...getDefaultOrdersQueryKey(userId, canViewAllOrders)],
      initialPageParam: 0,
      queryFn: ({ pageParam = 0 }) =>
        fetchOrdersPage(defaultParams, Number(pageParam) || 0, { userId, isOwner: canViewAllOrders }),
      getNextPageParam: (lastPage: { nextPage?: number }) => lastPage.nextPage,
      staleTime: 30_000,
    }),
  ];

  if (canReadProfit) {
    essentialTasks.push(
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

  // Phase 2: Background mirror & analytics summaries run only after essential requests settle
  void Promise.allSettled(essentialTasks).then(() => {
    window.setTimeout(() => {
      if (getPrefetchedScope() !== scopeKey) return;
      void syncFullOrdersMirror(userId, canViewAllOrders).then(() =>
        recomputeSummaryCachesFromMirror(qc),
      );
      void qc.prefetchQuery({
        queryKey: ['sales_summary', userId, canViewAllOrders ? 'owner' : 'staff', monthStart, stableEnd],
        queryFn: async () => {
          const { data, error } = await supabase.rpc('sales_summary', {
            p_from: monthStart,
            p_to: stableEnd,
          });
          if (error) throw error;
          return data as SalesSummary;
        },
        staleTime: 60_000,
      });
      void qc.prefetchQuery({
        queryKey: ['sales_summary', userId, canViewAllOrders ? 'owner' : 'staff', todayStart, stableEnd],
        queryFn: async () => {
          const { data, error } = await supabase.rpc('sales_summary', {
            p_from: todayStart,
            p_to: stableEnd,
          });
          if (error) throw error;
          return data as SalesSummary;
        },
        staleTime: 60_000,
      });
    }, 250);
  });
}

// Non-looping reader of pending queue orders from syncSnapshot (role-scoped)
export function usePendingQueueOrders() {
  const { user, canViewAllOrders } = useResolvedAccess();
  const sync = useSyncStore();
  const all = sync.pendingOrders.map(pendingPayloadToOptimisticOrder);
  const scoped = canViewAllOrders
    ? all
    : all.filter((o) => !o.created_by || (user?.id ? o.created_by === user.id : false));
  return {
    queueOrders: scoped,
  };
}

export function useFollowupOrders() {
  const { user, staff, canViewAllOrders } = useResolvedAccess();
  const userId = user?.id || '';

  return useQuery({
    queryKey: ['followup_orders', userId, canViewAllOrders ? 'owner' : 'staff'],
    enabled: Boolean(user && staff) && isSupabaseConfigured,
    staleTime: 60_000,
    initialData: () => {
      if (!userId) return undefined;
      const snap = getOrdersMirrorSnapshot(userId, canViewAllOrders);
      if (!snap || snap.length === 0) return undefined;
      return snap.filter((o) => {
        const st = normalizeOrderStatus(o.status);
        return (
          !o.deleted_at &&
          (st === 'order_placed' ||
            st === 'partly_delivered' ||
            st === 'order_delivered' ||
            st === 'order_completed') &&
          (canViewAllOrders || o.created_by === userId)
        );
      });
    },
    initialDataUpdatedAt: () =>
      userId && isMirrorReadyForLocalAnalytics(userId, canViewAllOrders)
        ? getLastMirrorMutationTs(userId, canViewAllOrders) || Date.now() - 10_000
        : 0,
    queryFn: async () => {
      const localFollowups = () => {
        const snap = getOrdersMirrorSnapshot(userId, canViewAllOrders);
        return snap.filter((o) => {
          const st = normalizeOrderStatus(o.status);
          return (
            !o.deleted_at &&
            (st === 'order_placed' ||
              st === 'partly_delivered' ||
              st === 'order_delivered' ||
              st === 'order_completed') &&
            (canViewAllOrders || o.created_by === userId)
          );
        });
      };
      if (!navigator.onLine) return localFollowups();

      const cutoff = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
      const buildQuery = (selectCols: string) => {
        let q = supabase
          .from('orders')
          .select(selectCols)
          .is('deleted_at', null)
          .in('status', [
            'order_placed',
            'partly_delivered',
            'order_delivered',
            'order_completed',
            'pending',
            'delivered',
          ])
          .gte('created_at', cutoff)
          .order('created_at', { ascending: false })
          .limit(150);
        if (!canViewAllOrders && userId) {
          q = q.eq('created_by', userId);
        }
        return q;
      };

      try {
        let { data, error } = await buildQuery(getOrderSelectColumns());
        if (error && supportsReviewColumns && isMissingReviewColumnError(error)) {
          supportsReviewColumns = false;
          const retry = await buildQuery(ORDER_SELECT_BASE);
          data = retry.data;
          error = retry.error;
        }
        if (error) throw error;
        return mapOrderRows(data);
      } catch (err) {
        if (isNetworkError(err)) return localFollowups();
        throw err;
      }
    },
  });
}

export function useOrderEvents(orderId?: string) {
  const { user, staff, canViewAllOrders } = useResolvedAccess();
  return useQuery({
    queryKey: ['order_events', orderId],
    enabled: Boolean(user && staff) && Boolean(orderId),
    queryFn: async () => {
      if (!orderId || String(orderId).startsWith('local-') || !navigator.onLine) {
        return [] as OrderEvent[];
      }
      const staffMap = getCachedStaffMap();
      try {
        const { data, error } = await supabase
          .from('order_events')
          .select('id, order_id, staff_id, action, detail, created_at')
          .eq('order_id', orderId)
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
      } catch (err) {
        if (isNetworkError(err)) {
          const mirrorOrder = user?.id
            ? getOrdersMirrorSnapshot(user.id, canViewAllOrders).find((o) => o.id === orderId)
            : undefined;
          if (mirrorOrder) {
            return [
              {
                id: 1,
                order_id: orderId,
                staff_id: mirrorOrder.created_by ?? null,
                staff_name: mirrorOrder.created_by_name || '',
                action: 'created',
                detail: { source: mirrorOrder.source, total: mirrorOrder.total },
                created_at: mirrorOrder.created_at,
              },
            ] as OrderEvent[];
          }
          return [] as OrderEvent[];
        }
        throw err;
      }
    },
  });
}

// ============================================================================
// Customer Lookup & Analytics RPC Hooks (0ms Instant Local + Background RPC)
// ============================================================================

function buildLocalCustomerLookup(
  phone: string,
  userId?: string | null,
  canViewAllOrders?: boolean,
): CustomerLookupResult | undefined {
  const norm = normalizeBdPhone(phone);
  if (norm.length < 10 || !userId) return undefined;

  const mirrorOrders = getOrdersMirrorSnapshot(userId, Boolean(canViewAllOrders));
  const combined = mergeOrdersWithPendingQueue(
    mirrorOrders,
    syncSnapshot.pendingOrders,
    userId,
    Boolean(canViewAllOrders),
  );

  const matched = combined.filter(
    (o) =>
      !o.deleted_at &&
      (canViewAllOrders || o.created_by === userId) &&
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
  const { user, staff, canViewAllOrders } = useResolvedAccess();
  const [debouncedPhone, setDebouncedPhone] = useState(phone);
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedPhone(phone), 160);
    return () => window.clearTimeout(id);
  }, [phone]);

  const norm = normalizeBdPhone(debouncedPhone);
  const digits = debouncedPhone.replace(/\D/g, '');
  const enabled = Boolean(user && staff) && (digits.length >= 10 || norm.length >= 10) && isSupabaseConfigured;
  const localSnap = buildLocalCustomerLookup(phone, user?.id, canViewAllOrders);

  return useQuery({
    queryKey: ['customer_lookup', user?.id || '', canViewAllOrders ? 'owner' : 'staff', norm || digits],
    enabled,
    staleTime: 30_000,
    placeholderData: localSnap,
    queryFn: async () => {
      const localRes = (): CustomerLookupResult =>
        buildLocalCustomerLookup(debouncedPhone, user?.id, canViewAllOrders) || {
          found: false,
          phone_norm: norm,
          total_orders: 0,
          cancelled_orders: 0,
          recent_7d_orders: [],
        };

      if (!navigator.onLine) return localRes();
      try {
        const { data, error } = await supabase.rpc('customer_lookup', { p_phone: debouncedPhone });
        if (error) throw error;
        return data as CustomerLookupResult;
      } catch (err) {
        if (isNetworkError(err)) return localRes();
        throw err;
      }
    },
  });
}

export function useSalesSummary(pFrom: string | null, pTo: string | null) {
  const { user, staff, isOwner, canViewAllOrders, perms, staffList, settings } = useResolvedAccess();
  const userId = user?.id || '';
  const mirrorOrders = useOrdersMirror(userId || null, canViewAllOrders);
  const sync = useSyncStore();

  const localSummary = useMemo(
    () =>
      computeLocalSalesSummary({
        orders: applyPendingActionsToOrders(mirrorOrders, sync.pendingActions),
        pendingOrders: sync.pendingOrders,
        pFrom,
        pTo,
        userId,
        isOwner: canViewAllOrders,
        teamSalesVisible: Boolean(settings?.team_sales_visible),
        canViewTeamSales: isOwner || perms.view_team_sales,
        staffList,
      }),
    [
      canViewAllOrders,
      isOwner,
      mirrorOrders,
      pFrom,
      pTo,
      perms.view_team_sales,
      settings?.team_sales_visible,
      staffList,
      sync.pendingActions,
      sync.pendingOrders,
      userId,
    ],
  );

  const hasOfflinePending = sync.pendingOrdersCount > 0 || sync.pendingActionsCount > 0;
  const hasLocalOrders = mirrorOrders.length > 0 || sync.pendingOrders.length > 0;
  const mirrorFull = isMirrorReadyForLocalAnalytics(userId, canViewAllOrders);
  const lastMirrorTs = getLastMirrorMutationTs(userId, canViewAllOrders);

  const query = useQuery({
    queryKey: ['sales_summary', userId, canViewAllOrders ? 'owner' : 'staff', pFrom, pTo],
    enabled: Boolean(user && staff) && isSupabaseConfigured,
    staleTime: 60_000,
    initialData: hasLocalOrders || !sync.online ? localSummary : undefined,
    initialDataUpdatedAt: () =>
      hasLocalOrders && mirrorFull ? lastMirrorTs || Date.now() - 10_000 : 0,
    placeholderData: localSummary,
    queryFn: async () => {
      if (!navigator.onLine || hasOfflinePending) {
        return localSummary;
      }
      try {
        const { data, error } = await supabase.rpc('sales_summary', {
          p_from: pFrom,
          p_to: pTo,
        });
        if (error) throw error;
        const remote = data as SalesSummary;
        const needsStatusBlend =
          remote?.totals && remote.totals.placed_orders === undefined;
        const needsCancelAmtBlend =
          remote?.totals && remote.totals.cancelled_amount === undefined;

        if (remote?.totals && (needsStatusBlend || needsCancelAmtBlend)) {
          if (hasLocalOrders && mirrorFull) {
            return localSummary;
          }
          const staffCancelMap = new Map<string, number>();
          for (const s of localSummary.by_staff || []) {
            staffCancelMap.set(s.staff_id || s.staff_name || '__unassigned__', s.cancelled_amount || 0);
          }
          const srcCancelMap = new Map<string, number>();
          for (const s of localSummary.by_source || []) {
            srcCancelMap.set(s.source, s.cancelled_amount || 0);
          }
          const dayCancelMap = new Map<string, number>();
          for (const d of localSummary.daily_series || []) {
            dayCancelMap.set(d.day, d.cancelled_amount || 0);
          }

          return {
            ...remote,
            totals: {
              ...localSummary.totals,
              ...remote.totals,
              ...(needsStatusBlend
                ? {
                    placed_orders: localSummary.totals.placed_orders,
                    shipped_orders: localSummary.totals.shipped_orders,
                    completed_orders: localSummary.totals.completed_orders,
                    returned_orders: localSummary.totals.returned_orders,
                    on_hold_orders: localSummary.totals.on_hold_orders,
                    payment_onprocess_orders: localSummary.totals.payment_onprocess_orders,
                    payment_failed_orders: localSummary.totals.payment_failed_orders,
                  }
                : {}),
              cancelled_amount:
                remote.totals.cancelled_amount ?? localSummary.totals.cancelled_amount ?? 0,
              returned_amount:
                remote.totals.returned_amount ?? localSummary.totals.returned_amount ?? 0,
            },
            by_staff: (remote.by_staff || []).map((row) => ({
              ...row,
              cancelled_amount:
                row.cancelled_amount ??
                staffCancelMap.get(row.staff_id || row.staff_name || '__unassigned__') ??
                0,
            })),
            by_source: (remote.by_source || []).map((row) => ({
              ...row,
              cancelled_amount:
                row.cancelled_amount ?? srcCancelMap.get(row.source) ?? 0,
            })),
            daily_series: (remote.daily_series || []).map((row) => ({
              ...row,
              cancelled_amount:
                row.cancelled_amount ?? dayCancelMap.get(row.day) ?? 0,
            })),
          };
        }
        return remote;
      } catch (err) {
        if (isNetworkError(err)) return localSummary;
        throw err;
      }
    },
  });

  const shouldPreferLocal =
    hasOfflinePending ||
    (hasLocalOrders && (mirrorFull || lastMirrorTs > query.dataUpdatedAt));

  return {
    ...query,
    data: shouldPreferLocal ? localSummary : (query.data ?? localSummary),
  };
}

export function useOrdersInRange(pFrom: string | null, pTo: string | null) {
  const { user, staff, canViewAllOrders } = useResolvedAccess();
  const userId = user?.id || '';
  const mirrorOrders = useOrdersMirror(userId || null, canViewAllOrders);
  const sync = useSyncStore();

  const localRanged = useMemo(() => {
    const combined = mergeOrdersWithPendingQueue(
      mirrorOrders,
      sync.pendingOrders,
      userId,
      canViewAllOrders,
    );
    return filterOrdersByDateRange(
      applyPendingActionsToOrders(combined, sync.pendingActions),
      pFrom,
      pTo,
    );
  }, [canViewAllOrders, mirrorOrders, pFrom, pTo, sync.pendingActions, sync.pendingOrders, userId]);

  const hasOfflinePending = sync.pendingOrdersCount > 0 || sync.pendingActionsCount > 0;
  const mirrorFull = isMirrorReadyForLocalAnalytics(userId, canViewAllOrders);
  const lastMirrorTs = getLastMirrorMutationTs(userId, canViewAllOrders);

  const query = useQuery({
    queryKey: ['orders_range', userId, canViewAllOrders ? 'owner' : 'staff', pFrom, pTo],
    enabled: Boolean(user && staff) && isSupabaseConfigured,
    staleTime: 60_000,
    initialData: localRanged.length > 0 || !sync.online ? localRanged : undefined,
    initialDataUpdatedAt: () =>
      localRanged.length > 0 && mirrorFull ? lastMirrorTs || Date.now() - 10_000 : 0,
    placeholderData: localRanged,
    queryFn: async () => {
      if (!navigator.onLine) return localRanged;
      const buildQuery = (selectCols: string) => {
        let q = supabase
          .from('orders')
          .select(selectCols)
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(1500);
        if (!canViewAllOrders && userId) {
          q = q.eq('created_by', userId);
        }
        if (pFrom) q = q.gte('created_at', pFrom);
        if (pTo) q = q.lte('created_at', pTo);
        return q;
      };

      try {
        let { data, error } = await buildQuery(getOrderSelectColumns());
        if (error && supportsReviewColumns && isMissingReviewColumnError(error)) {
          supportsReviewColumns = false;
          const retry = await buildQuery(ORDER_SELECT_BASE);
          data = retry.data;
          error = retry.error;
        }
        if (error) throw error;
        const mapped = applyPendingActionsToOrders(mapOrderRows(data), syncSnapshot.pendingActions);
        if (userId && mapped.length > 0) {
          mergePageIntoOrdersMirror(userId, canViewAllOrders, mapped);
        }
        return mapped;
      } catch (err) {
        if (isNetworkError(err)) return localRanged;
        throw err;
      }
    },
  });

  const shouldPreferLocal =
    hasOfflinePending ||
    mirrorFull ||
    (localRanged.length > 0 && lastMirrorTs > query.dataUpdatedAt);

  return {
    ...query,
    data: shouldPreferLocal ? localRanged : (query.data ?? localRanged),
  };
}

export function useProfitSummary(pFrom: string | null, pTo: string | null) {
  const { user, isOwner, perms, canViewAllOrders, settings } = useResolvedAccess();
  const userId = user?.id || '';
  const canViewProfit = isOwner || perms.view_profit_loss;
  const mirrorOrders = useOrdersMirror(userId || null, canViewAllOrders);
  const sync = useSyncStore();
  const { data: ownerSettings } = useOwnerSettings();
  const { data: productCosts = [] } = useProductCosts();

  const localProfit = useMemo(
    () =>
      computeLocalProfitSummary({
        orders: applyPendingActionsToOrders(mirrorOrders, sync.pendingActions),
        pendingOrders: sync.pendingOrders,
        pFrom,
        pTo,
        userId,
        isOwner: canViewAllOrders,
        ownerSettings,
        settings,
        productCosts,
      }),
    [canViewAllOrders, mirrorOrders, ownerSettings, pFrom, pTo, productCosts, settings, sync.pendingActions, sync.pendingOrders, userId],
  );

  const hasOfflinePending = sync.pendingOrdersCount > 0 || sync.pendingActionsCount > 0;
  const hasLocalData = mirrorOrders.length > 0 || sync.pendingOrders.length > 0;
  const mirrorFull = isMirrorReadyForLocalAnalytics(userId, canViewAllOrders);
  const lastMirrorTs = getLastMirrorMutationTs(userId, canViewAllOrders);

  const query = useQuery({
    queryKey: ['profit_summary', userId, canViewAllOrders ? 'owner' : 'staff', pFrom, pTo],
    enabled: canViewProfit && isSupabaseConfigured,
    staleTime: 60_000,
    initialData: hasLocalData || !sync.online ? localProfit : undefined,
    initialDataUpdatedAt: () =>
      hasLocalData && mirrorFull ? lastMirrorTs || Date.now() - 10_000 : 0,
    placeholderData: localProfit,
    queryFn: async () => {
      if (!navigator.onLine || hasOfflinePending) {
        return localProfit;
      }
      try {
        const { data, error } = await supabase.rpc('profit_summary', {
          p_from: pFrom,
          p_to: pTo,
        });
        if (error) throw error;
        return data as ProfitSummary;
      } catch (err) {
        if (isNetworkError(err)) return localProfit;
        throw err;
      }
    },
  });

  const shouldPreferLocal =
    hasOfflinePending ||
    (hasLocalData && (mirrorFull || lastMirrorTs > query.dataUpdatedAt));

  return {
    ...query,
    data: shouldPreferLocal ? localProfit : (query.data ?? localProfit),
  };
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
      mergePageIntoOrdersMirror(key[1], key[2] === 'owner', flattened);
    }
  }
}

function getMirrorScopeFromInfiniteCaches(qc: QueryClient): { userId: string; isOwner: boolean } | null {
  const queries = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });
  for (const [key] of queries) {
    if (Array.isArray(key) && typeof key[1] === 'string' && key[1]) {
      return { userId: key[1], isOwner: key[2] === 'owner' };
    }
  }
  const authCtx = getCachedAuthContext();
  if (authCtx.userId) {
    return { userId: authCtx.userId, isOwner: authCtx.isOwner };
  }
  return null;
}

let pendingSummaryRecomputeQc: QueryClient | null = null;
let summaryRecomputeScheduled = false;

function scheduleSummaryRecompute(qc: QueryClient): void {
  pendingSummaryRecomputeQc = qc;
  if (summaryRecomputeScheduled) return;
  summaryRecomputeScheduled = true;
  queueMicrotask(() => {
    summaryRecomputeScheduled = false;
    const targetQc = pendingSummaryRecomputeQc;
    pendingSummaryRecomputeQc = null;
    if (targetQc) {
      recomputeSummaryCachesFromMirror(targetQc);
    }
  });
}

function recomputeSummaryCachesFromMirror(qc: QueryClient): void {
  const staffList =
    qc.getQueryData<StaffMember[]>(['staff_list']) ||
    readLocalJson<StaffMember[]>('staff') ||
    [];
  const settings =
    qc.getQueryData<AppSettings>(['settings']) ||
    readLocalJson<AppSettings>('settings') ||
    undefined;
  const ownerSettings =
    qc.getQueryData<OwnerSettings>(['owner_settings']) ||
    readLocalJson<OwnerSettings>('owner_settings') ||
    undefined;
  const productCosts =
    qc.getQueryData<ProductCost[]>(['product_costs']) ||
    readLocalJson<ProductCost[]>('product_costs') ||
    [];
  const authCtx = getCachedAuthContext();

  const salesQueries = qc.getQueriesData<SalesSummary>({ queryKey: ['sales_summary'] });
  for (const [key, old] of salesQueries) {
    if (!Array.isArray(key) || key[0] !== 'sales_summary') continue;
    const uid = typeof key[1] === 'string' && key[1] ? key[1] : authCtx.userId || '';
    const isOwnerScope = key[2] === 'owner';
    const pFrom = (key[3] as string | null | undefined) ?? null;
    const pTo = (key[4] as string | null | undefined) ?? null;
    if (!uid) continue;

    const mirror = getOrdersMirrorSnapshot(uid, isOwnerScope);
    const effectiveOrders = applyPendingActionsToOrders(mirror, syncSnapshot.pendingActions);
    const nextSummary = computeLocalSalesSummary({
      orders: effectiveOrders,
      pendingOrders: syncSnapshot.pendingOrders,
      pFrom,
      pTo,
      userId: uid,
      isOwner: isOwnerScope,
      teamSalesVisible: Boolean(settings?.team_sales_visible),
      canViewTeamSales: Boolean(old?.team_sales_visible || isOwnerScope),
      staffList,
    });
    qc.setQueryData<SalesSummary>(key, nextSummary);
  }

  const profitQueries = qc.getQueriesData<ProfitSummary>({ queryKey: ['profit_summary'] });
  for (const [key] of profitQueries) {
    if (!Array.isArray(key) || key[0] !== 'profit_summary') continue;
    const scope = getMirrorScopeFromInfiniteCaches(qc);
    const uid =
      typeof key[1] === 'string' && key[1] ? key[1] : scope?.userId || authCtx.userId || '';
    const isOwnerScope =
      key[2] === 'owner' || key[2] === 'staff'
        ? key[2] === 'owner'
        : scope
          ? scope.isOwner
          : true;
    const pFrom = (key[3] as string | null | undefined) ?? null;
    const pTo = (key[4] as string | null | undefined) ?? null;
    const mirror = getOrdersMirrorSnapshot(uid, isOwnerScope);
    const effectiveOrders = applyPendingActionsToOrders(mirror, syncSnapshot.pendingActions);
    const nextProfit = computeLocalProfitSummary({
      orders: effectiveOrders,
      pendingOrders: syncSnapshot.pendingOrders,
      pFrom,
      pTo,
      userId: uid,
      isOwner: isOwnerScope,
      ownerSettings,
      settings,
      productCosts,
    });
    qc.setQueryData<ProfitSummary>(key, nextProfit);
  }
}

function isFollowupEligible(order: Order): boolean {
  if (order.deleted_at) return false;
  const st = normalizeOrderStatus(order.status);
  return st === 'order_placed' || st === 'order_delivered' || st === 'order_completed';
}

function doesOrderMatchQueryKey(order: Order, key: readonly unknown[]): boolean {
  // key = ['orders', userId, role, search, dateFilter, statusFilter, sourceFilter, staffFilter]
  if (!Array.isArray(key) || key[0] !== 'orders' || key.length < 8) return true;
  const userId = typeof key[1] === 'string' ? key[1] : '';
  const isOwner = key[2] === 'owner';
  const search = typeof key[3] === 'string' ? key[3] : '';
  const dateFilter = (typeof key[4] === 'string' ? key[4] : 'all') as DateFilterKind;
  const statusFilter = (typeof key[5] === 'string' ? key[5] : 'all') as OrderStatus | 'all';
  const sourceFilter = (typeof key[6] === 'string' ? key[6] : 'all') as OrderSource | 'all';
  const staffFilter = typeof key[7] === 'string' ? key[7] : 'all';

  return (
    filterOrdersLocally(
      [order],
      { search, dateFilter, statusFilter, sourceFilter, staffFilter },
      { userId, isOwner },
    ).length > 0
  );
}

function applyOrderTransformToInfiniteCaches(
  qc: QueryClient,
  orderId: string,
  getNextOrder: (existing: Order) => Order,
  skipSummary = false,
  skipMirror = false,
) {
  const existing = findOrderInCaches(qc, orderId);
  const queries = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });

  for (const [key, old] of queries) {
    if (!old?.pages || old.pages.length === 0) continue;
    let foundInQuery = false;
    let nextOrderForQuery: Order | null = existing ? getNextOrder(existing) : null;

    const mappedPages = old.pages.map((page) => {
      const nextItems: Order[] = [];
      for (const item of page.items) {
        if (item.id === orderId) {
          foundInQuery = true;
          const updatedItem = getNextOrder(item);
          nextOrderForQuery = updatedItem;
          if (doesOrderMatchQueryKey(updatedItem, key)) {
            nextItems.push(updatedItem);
          }
        } else {
          nextItems.push(item);
        }
      }
      return { ...page, items: nextItems };
    });

    if (!foundInQuery && nextOrderForQuery && doesOrderMatchQueryKey(nextOrderForQuery, key)) {
      const [first, ...rest] = mappedPages;
      const mergedFirst = [nextOrderForQuery, ...first.items].sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || '')),
      );
      qc.setQueryData<OrdersInfinite>(key, {
        ...old,
        pages: [{ ...first, items: mergedFirst }, ...rest],
      });
    } else if (foundInQuery) {
      qc.setQueryData<OrdersInfinite>(key, {
        ...old,
        pages: mappedPages,
      });
    }
  }

  qc.setQueriesData<Order[]>({ queryKey: ['orders_range'] }, (old) => {
    if (!old) return old;
    return old.map((o) => (o.id === orderId ? getNextOrder(o) : o));
  });

  if (existing) {
    const updatedForFollowup = getNextOrder(existing);
    const keepFollowup = isFollowupEligible(updatedForFollowup);
    qc.setQueriesData<Order[]>({ queryKey: ['followup_orders'] }, (old) => {
      if (!old) return old;
      const hasIt = old.some((o) => o.id === orderId);
      if (hasIt) {
        return keepFollowup
          ? old.map((o) => (o.id === orderId ? updatedForFollowup : o))
          : old.filter((o) => o.id !== orderId);
      }
      return keepFollowup ? [updatedForFollowup, ...old] : old;
    });
  }

  if (!skipMirror) {
    const scope = getMirrorScopeFromInfiniteCaches(qc);
    if (scope) {
      const mirrorList = getOrdersMirrorSnapshot(scope.userId, scope.isOwner);
      if (mirrorList.some((o) => o.id === orderId)) {
        patchOrderInMirror(scope.userId, scope.isOwner, orderId, getNextOrder);
      } else if (existing) {
        upsertOrderInMirror(scope.userId, scope.isOwner, getNextOrder(existing));
      }
    }
  }
  if (!skipSummary) {
    scheduleSummaryRecompute(qc);
  }
}

function patchOrderInInfiniteCaches(qc: QueryClient, updated: Order) {
  applyOrderTransformToInfiniteCaches(qc, updated.id, () => updated, true, true);
  const scope = getMirrorScopeFromInfiniteCaches(qc);
  if (scope) {
    upsertOrderInMirror(scope.userId, scope.isOwner, updated);
  }
  scheduleSummaryRecompute(qc);
}

function patchOrderFieldsInInfiniteCaches(
  qc: QueryClient,
  orderId: string,
  updater: (o: Order) => Order,
) {
  applyOrderTransformToInfiniteCaches(qc, orderId, updater);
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
  qc.setQueriesData<Order[]>({ queryKey: ['orders_range'] }, (old) => {
    if (!old) return old;
    return old.filter((o) => o.id !== orderId);
  });
  const scope = getMirrorScopeFromInfiniteCaches(qc);
  if (scope) {
    removeOrderFromMirror(scope.userId, scope.isOwner, orderId);
  }
  syncDefaultOrdersSnapshot(qc);
  scheduleSummaryRecompute(qc);
}

function prependOrderToDefaultCache(qc: QueryClient, order: Order) {
  const queries = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });
  for (const [key, old] of queries) {
    if (!old || old.pages.length === 0) continue;
    const matchesFilter = doesOrderMatchQueryKey(order, key);
    const exists = old.pages.some((page) =>
      page.items.some(
        (o) => o.id === order.id || (order.client_id && o.client_id === order.client_id),
      ),
    );
    if (exists) {
      qc.setQueryData<OrdersInfinite>(key, {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: matchesFilter
            ? page.items.map((o) =>
                o.id === order.id || (order.client_id && o.client_id === order.client_id)
                  ? order
                  : o,
              )
            : page.items.filter(
                (o) => !(o.id === order.id || (order.client_id && o.client_id === order.client_id)),
              ),
        })),
      });
    } else if (matchesFilter) {
      const [first, ...rest] = old.pages;
      qc.setQueryData<OrdersInfinite>(key, {
        ...old,
        pages: [{ ...first, items: [order, ...first.items] }, ...rest],
      });
    }
  }

  const rangeQueries = qc.getQueriesData<Order[]>({ queryKey: ['orders_range'] });
  for (const [key, old] of rangeQueries) {
    if (!old || !Array.isArray(key)) continue;
    const pFrom = (key[3] as string | null | undefined) ?? null;
    const pTo = (key[4] as string | null | undefined) ?? null;
    const inRange = filterOrdersByDateRange([order], pFrom, pTo).length > 0;
    const exists = old.some(
      (o) => o.id === order.id || (order.client_id && o.client_id === order.client_id),
    );
    if (exists) {
      qc.setQueryData<Order[]>(
        key,
        inRange
          ? old.map((o) =>
              o.id === order.id || (order.client_id && o.client_id === order.client_id)
                ? order
                : o,
            )
          : old.filter(
              (o) => !(o.id === order.id || (order.client_id && o.client_id === order.client_id)),
            ),
      );
    } else if (inRange) {
      qc.setQueryData<Order[]>(key, [order, ...old]);
    }
  }

  const followupQueries = qc.getQueriesData<Order[]>({ queryKey: ['followup_orders'] });
  const keepFollowup = isFollowupEligible(order);
  for (const [key, old] of followupQueries) {
    if (!old) continue;
    const exists = old.some(
      (o) => o.id === order.id || (order.client_id && o.client_id === order.client_id),
    );
    if (exists) {
      qc.setQueryData<Order[]>(
        key,
        keepFollowup
          ? old.map((o) =>
              o.id === order.id || (order.client_id && o.client_id === order.client_id)
                ? order
                : o,
            )
          : old.filter(
              (o) => !(o.id === order.id || (order.client_id && o.client_id === order.client_id)),
            ),
      );
    } else if (keepFollowup) {
      qc.setQueryData<Order[]>(key, [order, ...old]);
    }
  }

  const scope = getMirrorScopeFromInfiniteCaches(qc);
  if (scope) {
    upsertOrderInMirror(scope.userId, scope.isOwner, order);
  }
  syncDefaultOrdersSnapshot(qc);
  scheduleSummaryRecompute(qc);
}

function rollbackOrdersQueries(
  qc: QueryClient,
  snapshots: Array<[readonly unknown[], OrdersInfinite | undefined]>,
) {
  for (const [key, data] of snapshots) {
    qc.setQueryData(key, data);
  }
  syncDefaultOrdersSnapshot(qc);
  scheduleSummaryRecompute(qc);
}

function findOrderInCaches(qc: QueryClient, orderId: string): Order | undefined {
  const orderQueries = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });
  for (const [, data] of orderQueries) {
    if (!data?.pages) continue;
    for (const page of data.pages) {
      const hit = page.items.find((o) => o.id === orderId);
      if (hit) return hit;
    }
  }
  const followups = qc.getQueriesData<Order[]>({ queryKey: ['followup_orders'] });
  for (const [, list] of followups) {
    const hit = list?.find((o) => o.id === orderId);
    if (hit) return hit;
  }
  const scope = getMirrorScopeFromInfiniteCaches(qc);
  if (scope) {
    const mirrorHit = getOrdersMirrorSnapshot(scope.userId, scope.isOwner).find(
      (o) => o.id === orderId,
    );
    if (mirrorHit) return mirrorHit;
  }
  const pendingHit = syncSnapshot.pendingOrders.find((p) => `local-${p.client_id}` === orderId);
  if (pendingHit) return pendingPayloadToOptimisticOrder(pendingHit);
  return undefined;
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const rawMsg =
    err && typeof err === 'object' && 'message' in err
      ? (err as { message?: unknown }).message
      : err;
  const msg = String(rawMsg || '');
  return /Failed to fetch|NetworkError|Load failed|fetch|timeout|ECONNRESET|ERR_INTERNET_DISCONNECTED|network/i.test(
    msg,
  );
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
        qc.invalidateQueries({ queryKey: ['orders_range'] });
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
  const { user } = useAuth();
  return useMutation({
    onMutate: async (params: {
      orderId: string;
      expectedUpdatedAt: string;
      payload: Record<string, unknown>;
      optimisticOrder?: Partial<Order>;
    }) => {
      const snapshots = qc.getQueriesData<OrdersInfinite>({ queryKey: ['orders'] });
      if (params.optimisticOrder) {
        patchOrderFieldsInInfiniteCaches(qc, params.orderId, (o) => ({
          ...o,
          ...params.optimisticOrder,
          updated_at: new Date().toISOString(),
        }));
      }
      void qc.cancelQueries({ queryKey: ['orders'] });
      return { snapshots };
    },
    mutationFn: async (params: {
      orderId: string;
      expectedUpdatedAt: string;
      payload: Record<string, unknown>;
      optimisticOrder?: Partial<Order>;
    }) => {
      const queueOfflineEdit = async (): Promise<Order> => {
        if (params.orderId.startsWith('local-')) {
          const clientId = params.orderId.replace(/^local-/, '');
          const pl = params.payload;
          const opt = params.optimisticOrder;
          const updatedPending = await patchPendingOrder(clientId, (p) => ({
            ...p,
            source: (pl.source as OrderSource) ?? p.source,
            name: (pl.name as string) ?? p.name,
            phone: (pl.phone as string) ?? p.phone,
            address: (pl.address as string) ?? p.address,
            notes: (pl.notes as string) ?? p.notes,
            receipt_link: (pl.receipt_link as string) ?? p.receipt_link,
            location: (pl.location as Order['location']) ?? p.location,
            is_exchange: pl.is_exchange !== undefined ? Boolean(pl.is_exchange) : p.is_exchange,
            delivery_charge:
              pl.delivery_charge !== undefined ? Number(pl.delivery_charge) : p.delivery_charge,
            is_free_delivery:
              pl.is_free_delivery !== undefined ? Boolean(pl.is_free_delivery) : p.is_free_delivery,
            discount: pl.discount !== undefined ? Number(pl.discount) : p.discount,
            advance_amount:
              pl.advance_amount !== undefined ? Number(pl.advance_amount) : p.advance_amount,
            advance_method: (pl.advance_method as string) ?? p.advance_method,
            items: Array.isArray(pl.items) ? (pl.items as PendingOrderPayload['items']) : p.items,
            _preview_total:
              opt?.total !== undefined ? Number(opt.total) : p._preview_total,
            _preview_product_total:
              opt?.product_total !== undefined
                ? Number(opt.product_total)
                : p._preview_product_total,
          }));
          await refreshPendingQueueStats();
          if (updatedPending) return pendingPayloadToOptimisticOrder(updatedPending);
        }

        await enqueuePendingAction({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'update_order',
          orderId: params.orderId,
          expectedUpdatedAt: params.expectedUpdatedAt,
          payload: params.payload,
          updatedBy: user?.id ?? null,
          createdAt: new Date().toISOString(),
        });
        await refreshPendingQueueStats();
        const cached = findOrderInCaches(qc, params.orderId);
        if (cached) {
          return { ...cached, _offlinePending: true, _syncFailed: false };
        }
        return {
          ...(params.optimisticOrder as Order),
          id: params.orderId,
          updated_at: new Date().toISOString(),
          _offlinePending: true,
        } as Order;
      };

      if (!navigator.onLine || params.orderId.startsWith('local-')) {
        return queueOfflineEdit();
      }

      try {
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
        if (error) {
          if (isNetworkError(error) && !params.orderId.startsWith('local-')) {
            return queueOfflineEdit();
          }
          throw new Error(error.message);
        }
        return mapOrderRow(data as Record<string, unknown>);
      } catch (err) {
        if (isNetworkError(err) && !params.orderId.startsWith('local-')) {
          return queueOfflineEdit();
        }
        throw err;
      }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshots) rollbackOrdersQueries(qc, ctx.snapshots);
    },
    onSuccess: (updated, vars) => {
      patchOrderInInfiniteCaches(qc, updated);
      if (!updated._offlinePending && navigator.onLine) {
        qc.invalidateQueries({ queryKey: ['order_events', vars.orderId] });
        qc.invalidateQueries({ queryKey: ['followup_orders'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['orders_range'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['sales_summary'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['profit_summary'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['owner_activity_logs'], refetchType: 'none' });
      }
    },
  });
}

export function useUpdateOrderStatus() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const prevStatusMapRef = useRef<Map<string, OrderStatus>>(new Map());

  return useMutation({
    onMutate: async (params: {
      orderId: string;
      status: OrderStatus;
      cancelReason?: string | null;
      expectedUpdatedAt?: string | null;
    }) => {
      const existingOrder = findOrderInCaches(qc, params.orderId);
      const prevStatus = existingOrder ? normalizeOrderStatus(existingOrder.status) : undefined;
      if (prevStatus) {
        prevStatusMapRef.current.set(params.orderId, prevStatus);
      }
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
      void qc.cancelQueries({ queryKey: ['orders'] });
      return { snapshots, prevStatus };
    },
    mutationFn: async (params: {
      orderId: string;
      status: OrderStatus;
      cancelReason?: string | null;
      expectedUpdatedAt?: string | null;
    }) => {
      const cleanReason = params.cancelReason?.trim() || null;
      const expectedTs = params.expectedUpdatedAt?.trim() || null;

      if (params.orderId.startsWith('local-')) {
        const clientId = params.orderId.replace(/^local-/, '');
        const updatedPending = await patchPendingOrder(clientId, (p) => ({
          ...p,
          _status: params.status,
          _cancel_reason: params.status === 'order_cancelled' ? cleanReason : null,
        }));
        await refreshPendingQueueStats();
        if (updatedPending) return pendingPayloadToOptimisticOrder(updatedPending);
        const cached = findOrderInCaches(qc, params.orderId);
        return {
          ...(cached as Order),
          id: params.orderId,
          status: params.status,
          cancel_reason:
            params.status === 'order_cancelled' ? cleanReason : cached?.cancel_reason ?? null,
          _offlinePending: true,
          _syncFailed: false,
        };
      }

      const prevStatus = prevStatusMapRef.current.get(params.orderId);
      const queueOfflineStatus = async (): Promise<Order> => {
        await enqueuePendingAction({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'update_status',
          orderId: params.orderId,
          status: params.status,
          prevStatus,
          cancelReason: cleanReason,
          expectedUpdatedAt: expectedTs,
          updatedBy: user?.id ?? null,
          createdAt: new Date().toISOString(),
        });
        await refreshPendingQueueStats();
        const cached = findOrderInCaches(qc, params.orderId);
        return {
          ...(cached as Order),
          id: params.orderId,
          status: params.status,
          cancel_reason:
            params.status === 'order_cancelled' ? cleanReason : cached?.cancel_reason ?? null,
          _offlinePending: true,
          _syncFailed: false,
        };
      };

      if (!navigator.onLine) {
        return queueOfflineStatus();
      }

      const recordClearedPartialEventIfNeeded = async (targetStatus: string) => {
        if (
          prevStatus === 'partly_delivered' &&
          normalizeOrderStatus(targetStatus) !== 'partly_delivered' &&
          user?.id
        ) {
          await supabase.from('order_events').insert({
            order_id: params.orderId,
            staff_id: user.id,
            action: 'status_changed',
            detail: {
              from: 'partly_delivered',
              to: targetStatus,
              cleared_partial: true,
              cancel_reason: cleanReason,
            },
          });
        }
      };

      const directUpdateStatus = async (targetStatus: string, fromStatus?: string) => {
        const { error: updErr } = await supabase
          .from('orders')
          .update({
            status: targetStatus,
            cancel_reason: targetStatus === 'order_cancelled' || targetStatus === 'cancelled' ? cleanReason : null,
            updated_by: user?.id ?? null,
          })
          .eq('id', params.orderId);
        if (updErr) return { data: null, error: updErr };

        const fetchFresh = (selectCols: string) =>
          supabase
            .from('orders')
            .select(selectCols)
            .eq('id', params.orderId)
            .single();

        const effectiveFrom = fromStatus || prevStatus || '';
        const clearedPartial =
          effectiveFrom === 'partly_delivered' &&
          normalizeOrderStatus(targetStatus) !== 'partly_delivered';

        if (user?.id) {
          await supabase.from('order_events').insert({
            order_id: params.orderId,
            staff_id: user.id,
            action: 'status_changed',
            detail: {
              from: effectiveFrom,
              to: targetStatus,
              ...(clearedPartial ? { cleared_partial: true } : {}),
              cancel_reason: cleanReason,
            },
          });
        }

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

      try {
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
          if (isNetworkError(error)) {
            return queueOfflineStatus();
          }

          const msg = String(error.message || '');
          const isMissingRpc =
            error.code === '42883' ||
            /Could not find the function|function public\.update_order_status|does not exist/i.test(msg);

          if (isMissingRpc || /CONFLICT/i.test(msg)) {
            const direct = await directUpdateStatus(params.status, prevStatus);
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
            // Seamless cross-device fallback for `partly_delivered` before migration 019 is applied:
            // keep DB status as `order_delivered` and store `{ to: 'partly_delivered', storage_fallback: true }`
            // in order_events so every device resolves it as Partly Delivered immediately.
            if (params.status === 'partly_delivered') {
              const fromStatus = prevStatus || 'order_delivered';
              const { error: pdUpdErr } = await supabase
                .from('orders')
                .update({
                  status: 'order_delivered',
                  cancel_reason: null,
                  updated_by: user?.id ?? null,
                })
                .eq('id', params.orderId);
              if (!pdUpdErr) {
                if (user?.id) {
                  const { error: evErr } = await supabase.from('order_events').insert({
                    order_id: params.orderId,
                    staff_id: user.id,
                    action: 'status_changed',
                    detail: {
                      from: fromStatus,
                      to: 'partly_delivered',
                      storage_fallback: true,
                      cancel_reason: cleanReason,
                    },
                  });
                  if (evErr) {
                    throw new Error(evErr.message || 'Partly Delivered স্ট্যাটাস সেভ করা যায়নি।');
                  }
                }
                const { data: freshPd, error: freshPdErr } = await supabase
                  .from('orders')
                  .select(getOrderSelectColumns())
                  .eq('id', params.orderId)
                  .single();
                if (!freshPdErr && freshPd) {
                  return mapOrderRow(freshPd as unknown as Record<string, unknown>);
                }
                const cached = findOrderInCaches(qc, params.orderId);
                return {
                  ...(cached as Order),
                  id: params.orderId,
                  status: 'partly_delivered' as OrderStatus,
                  cancel_reason: null,
                  updated_at: new Date().toISOString(),
                };
              }
            }
            const legacyStatus = toLegacyStatusFallback(params.status);
            if (legacyStatus) {
              const retryLegacyRpc = await supabase.rpc('update_order_status', {
                p_order_id: params.orderId,
                p_status: legacyStatus,
                p_cancel_reason: cleanReason,
                p_expected_updated_at: null,
              });
              if (!retryLegacyRpc.error && retryLegacyRpc.data) {
                await recordClearedPartialEventIfNeeded(params.status);
                return mapOrderRow(retryLegacyRpc.data as Record<string, unknown>);
              }
              const directLegacy = await directUpdateStatus(legacyStatus, prevStatus);
              if (!directLegacy.error && directLegacy.data) {
                return directLegacy.data;
              }
              throw new Error(directLegacy.error?.message || retryLegacyRpc.error?.message || errMsg);
            }
            throw new Error(
              params.status === 'partly_delivered'
                ? 'Partly Delivered স্ট্যাটাস সম্পূর্ণভাবে চালু করতে Supabase-এ 019_partly_delivered_status.sql রান করুন।'
                : `নতুন "${getOrderStatusLabel(params.status, 'bn')}" স্ট্যাটাস চালু করতে Supabase-এ 007_order_statuses_and_profile.sql রান করুন।`,
            );
          }

          throw new Error(errMsg || 'Failed to update status');
        }

        // If moving away from a fallback partly_delivered order, always record a cleared_partial event
        // so pre-019 DBs (where OLD.status and NEW.status are both 'order_delivered') clear the old event.
        await recordClearedPartialEventIfNeeded(params.status);
        return mapOrderRow(data as Record<string, unknown>);
      } catch (err) {
        if (isNetworkError(err)) {
          return queueOfflineStatus();
        }
        throw err;
      }
    },
    onError: (_err, vars, ctx) => {
      prevStatusMapRef.current.delete(vars.orderId);
      if (ctx?.snapshots) rollbackOrdersQueries(qc, ctx.snapshots);
    },
    onSuccess: (updated, vars) => {
      prevStatusMapRef.current.delete(vars.orderId);
      patchOrderInInfiniteCaches(qc, updated);
      if (!updated._offlinePending && navigator.onLine) {
        qc.invalidateQueries({ queryKey: ['order_events', vars.orderId] });
        qc.invalidateQueries({ queryKey: ['followup_orders'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['orders_range'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['sales_summary'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['profit_summary'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['owner_activity_logs'], refetchType: 'none' });
      }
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

      void qc.cancelQueries({ queryKey: ['orders'] });
      return { snapshots };
    },
    mutationFn: async (params: PaymentSettlementInput) => {
      if (params.orderId.startsWith('local-')) {
        const clientId = params.orderId.replace(/^local-/, '');
        const total = Math.max(0, Number(params.total) || 0);
        let nextAdv = Math.min(Math.max(0, Number(params.originalAdvance) || 0), total);
        let nextCod = Math.min(
          Math.max(0, Number(params.codCollected) || 0),
          Math.max(0, total - nextAdv),
        );
        let nextPayStatus: Order['payment_status'] = 'unpaid';

        if (params.mode === 'full_cod') {
          nextCod = Math.max(0, total - nextAdv);
          nextPayStatus = 'paid';
        } else if (params.mode === 'partial_cod' || params.mode === 'advance_edit') {
          const sum = nextAdv + nextCod;
          nextPayStatus = total === 0 || sum >= total ? 'paid' : sum > 0 ? 'partial' : 'unpaid';
        } else if (params.mode === 'pending_settlement') {
          nextCod = 0;
          nextPayStatus = nextAdv > 0 ? (nextAdv >= total ? 'paid' : 'partial') : 'unpaid';
        } else if (params.mode === 'unpaid_reset') {
          nextAdv = 0;
          nextCod = 0;
          nextPayStatus = 'unpaid';
        }

        const updatedPending = await patchPendingOrder(clientId, (p) => ({
          ...p,
          advance_amount: nextAdv,
          advance_method: params.advanceMethod ?? p.advance_method,
          _original_advance: nextAdv,
          _cod_collected: nextCod,
          _payment_status: nextPayStatus,
          _status: params.markDelivered ? 'order_delivered' : p._status,
          _cancel_reason: params.markDelivered ? null : p._cancel_reason,
        }));
        await refreshPendingQueueStats();
        if (updatedPending) return pendingPayloadToOptimisticOrder(updatedPending);
        const cached = findOrderInCaches(qc, params.orderId);
        return {
          ...(cached as Order),
          id: params.orderId,
          _offlinePending: true,
          _syncFailed: false,
        };
      }

      const queueOfflineSettlement = async (): Promise<Order> => {
        await enqueuePendingAction({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'settle_payment',
          orderId: params.orderId,
          settlement: params,
          updatedBy: user?.id ?? null,
          createdAt: new Date().toISOString(),
        });
        await refreshPendingQueueStats();
        const cached = findOrderInCaches(qc, params.orderId);
        return {
          ...(cached as Order),
          id: params.orderId,
          _offlinePending: true,
          _syncFailed: false,
        };
      };

      if (!navigator.onLine) {
        return queueOfflineSettlement();
      }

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

      try {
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
        if (updErr) {
          if (isNetworkError(updErr)) return queueOfflineSettlement();
          throw new Error(updErr.message);
        }

        const fetchFresh = (selectCols: string) =>
          supabase
            .from('orders')
            .select(selectCols)
            .eq('id', params.orderId)
            .single();

        const [, initialFetch] = await Promise.all([
          user?.id
            ? supabase.from('order_events').insert({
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
              })
            : Promise.resolve(),
          fetchFresh(getOrderSelectColumns()),
        ]);

        let { data: fresh, error: fetchErr } = initialFetch;
        if (fetchErr && supportsReviewColumns && isMissingReviewColumnError(fetchErr)) {
          supportsReviewColumns = false;
          const retry = await fetchFresh(ORDER_SELECT_BASE);
          fresh = retry.data;
          fetchErr = retry.error;
        }
        if (fetchErr) {
          if (isNetworkError(fetchErr)) return queueOfflineSettlement();
          throw new Error(fetchErr.message);
        }
        return mapOrderRow(fresh as unknown as Record<string, unknown>);
      } catch (err) {
        if (isNetworkError(err)) {
          return queueOfflineSettlement();
        }
        throw err;
      }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshots) rollbackOrdersQueries(qc, ctx.snapshots);
    },
    onSuccess: (updated, vars) => {
      patchOrderInInfiniteCaches(qc, updated);
      if (!updated._offlinePending && navigator.onLine) {
        qc.invalidateQueries({ queryKey: ['order_events', vars.orderId] });
        qc.invalidateQueries({ queryKey: ['followup_orders'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['orders_range'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['sales_summary'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['profit_summary'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['owner_activity_logs'], refetchType: 'none' });
      }
    },
  });
}

export function useUpdateOrderPayment() {
  const qc = useQueryClient();
  const { user } = useAuth();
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
      const queueOfflinePay = async (): Promise<Order> => {
        const cached = findOrderInCaches(qc, params.orderId);
        const total = Math.max(0, Number(cached?.total) || 0);
        const adv = Math.max(0, Number(params.advanceAmount) || 0);
        const derivedStatus: Order['payment_status'] =
          params.paymentStatus || (adv <= 0 ? 'unpaid' : total > 0 && adv >= total ? 'paid' : 'partial');

        if (params.orderId.startsWith('local-')) {
          const clientId = params.orderId.replace(/^local-/, '');
          const updatedPending = await patchPendingOrder(clientId, (p) => ({
            ...p,
            advance_amount: adv,
            advance_method: params.advanceMethod ?? p.advance_method,
            _original_advance: adv,
            _cod_collected: derivedStatus === 'paid' ? Math.max(0, p._preview_total - adv) : 0,
            _payment_status: derivedStatus,
          }));
          await refreshPendingQueueStats();
          if (updatedPending) return pendingPayloadToOptimisticOrder(updatedPending);
        } else {
          await enqueuePendingAction({
            id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: 'settle_payment',
            orderId: params.orderId,
            settlement: {
              orderId: params.orderId,
              mode: derivedStatus === 'unpaid' ? 'unpaid_reset' : 'advance_edit',
              total,
              originalAdvance: adv,
              codCollected: derivedStatus === 'paid' ? Math.max(0, total - adv) : 0,
              advanceMethod: params.advanceMethod,
            },
            updatedBy: user?.id ?? null,
            createdAt: new Date().toISOString(),
          });
          await refreshPendingQueueStats();
        }
        return {
          ...(cached as Order),
          id: params.orderId,
          advance_amount: adv,
          original_advance: adv,
          advance_method: params.advanceMethod ?? cached?.advance_method ?? '',
          payment_status: derivedStatus,
          _offlinePending: true,
          _syncFailed: false,
        };
      };

      if (!navigator.onLine || params.orderId.startsWith('local-')) {
        return queueOfflinePay();
      }

      try {
        const { data, error } = await supabase.rpc('update_order_payment', {
          p_order_id: params.orderId,
          p_advance_amount: params.advanceAmount,
          p_advance_method: params.advanceMethod ?? null,
          p_payment_status: params.paymentStatus ?? null,
        });
        if (error) {
          if (isNetworkError(error)) return queueOfflinePay();
          throw new Error(error.message);
        }
        return mapOrderRow(data as Record<string, unknown>);
      } catch (err) {
        if (isNetworkError(err)) return queueOfflinePay();
        throw err;
      }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.snapshots) rollbackOrdersQueries(qc, ctx.snapshots);
    },
    onSuccess: (updated, vars) => {
      patchOrderInInfiniteCaches(qc, updated);
      if (!updated._offlinePending && navigator.onLine) {
        qc.invalidateQueries({ queryKey: ['order_events', vars.orderId] });
        qc.invalidateQueries({ queryKey: ['orders_range'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['sales_summary'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['profit_summary'], refetchType: 'none' });
        qc.invalidateQueries({ queryKey: ['owner_activity_logs'], refetchType: 'none' });
      }
    },
  });
}

export function useUpdateStaffDutySchedule() {
  const qc = useQueryClient();
  const { user, isOwner, perms, refreshProfile } = useResolvedAccess();
  const canManageTeamDuty = isOwner || perms.manage_team_duty;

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
      if (targetId !== user?.id && !canManageTeamDuty) {
        throw new Error('আপনার সহকর্মীর ডিউটি শিফট পরিবর্তনের অনুমতি নেই');
      }
      const stamped: DutySchedule = {
        ...params.schedule,
        updatedAt: new Date().toISOString(),
      };
      writeLocalDutySchedule(targetId, stamped);

      const curSettings = qc.getQueryData<AppSettings>(['settings']);
      const baseCompany = curSettings?.company || {
        name: 'SheVeils',
        address: 'Dhaka, Bangladesh',
        phone: '',
      };

      const queueOfflineDuty = async () => {
        await enqueuePendingAppAction({
          id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'update_duty_schedule',
          staffId: targetId,
          schedule: stamped,
          isOwner,
          baseCompany,
          createdAt: new Date().toISOString(),
        });
        await refreshPendingQueueStats();
        return { staffId: targetId, schedule: stamped, syncedToDb: false };
      };

      if (!isSupabaseConfigured || !navigator.onLine) {
        return queueOfflineDuty();
      }

      try {
        const { error: rpcErr } = await supabase.rpc('update_staff_duty_schedule', {
          p_staff_id: targetId,
          p_schedule: stamped,
        });

        let syncedToDb = !rpcErr;

        // Mirror into settings.company.duty_schedules when Owner updates (ensures live sync even before 008 migration)
        if (isOwner) {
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
          if (isNetworkError(rpcErr)) {
            return queueOfflineDuty();
          }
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
      } catch (err) {
        if (isNetworkError(err)) {
          return queueOfflineDuty();
        }
        throw err;
      }
    },
    onSuccess: (_res, vars) => {
      if (navigator.onLine) {
        qc.invalidateQueries({ queryKey: ['staff_list'] });
        qc.invalidateQueries({ queryKey: ['owner_activity_logs'] });
        if (isOwner) qc.invalidateQueries({ queryKey: ['settings'] });
        if (!vars.staffId || vars.staffId === user?.id) {
          void refreshProfile();
        }
      }
    },
  });
}

export function useUpdateStaffAccess() {
  const qc = useQueryClient();
  const { user, isOwner, refreshProfile } = useAuth();

  return useMutation({
    onMutate: async (params: {
      staffId: string;
      position: string | null;
      positionPreset: PositionPresetId;
      permissions: Partial<StaffPermissions>;
    }) => {
      const nowIso = new Date().toISOString();
      writeLocalStaffProfile(params.staffId, {
        position: params.position,
        position_preset: params.positionPreset,
        permissions: params.permissions,
        updatedAt: nowIso,
      });

      qc.setQueryData<StaffMember[]>(['staff_list'], (old) => {
        if (!old) return old;
        const next = old.map((s) =>
          s.id === params.staffId
            ? {
                ...s,
                position: params.position,
                position_preset: params.positionPreset,
                permissions: params.permissions,
              }
            : s,
        );
        writeLocalJson('staff', next);
        return next;
      });

      qc.setQueryData<StaffMember[] | null>(['team_admin_list'], (old) => {
        if (!old) return old;
        return old.map((s) =>
          s.id === params.staffId
            ? {
                ...s,
                position: params.position,
                position_preset: params.positionPreset,
                permissions: params.permissions,
              }
            : s,
        );
      });

      qc.setQueryData<AppSettings>(['settings'], (old) => {
        if (!old) return old;
        const next: AppSettings = {
          ...old,
          company: {
            ...old.company,
            staff_profiles: {
              ...(old.company?.staff_profiles || {}),
              [params.staffId]: {
                position: params.position,
                position_preset: params.positionPreset,
                permissions: params.permissions,
                updatedAt: nowIso,
              },
            },
          },
        };
        writeLocalJson('settings', next);
        return next;
      });

      return { nowIso };
    },
    mutationFn: async (params: {
      staffId: string;
      position: string | null;
      positionPreset: PositionPresetId;
      permissions: Partial<StaffPermissions>;
    }) => {
      if (!isOwner) throw new Error('Only owner can manage staff positions and permissions');
      const nowIso = new Date().toISOString();
      const curSettings = qc.getQueryData<AppSettings>(['settings']);
      const baseCompany = curSettings?.company || {
        name: 'SheVeils',
        address: 'Dhaka, Bangladesh',
        phone: '',
      };

      const queueOfflineAccess = async () => {
        await enqueuePendingAppAction({
          id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'update_staff_access',
          staffId: params.staffId,
          position: params.position,
          positionPreset: params.positionPreset,
          permissions: params.permissions,
          baseCompany,
          createdAt: nowIso,
        });
        await refreshPendingQueueStats();
        return { ...params, syncedToDb: false };
      };

      if (!isSupabaseConfigured || !navigator.onLine) {
        return queueOfflineAccess();
      }

      try {
        const { error: rpcErr } = await supabase.rpc('update_staff_access', {
          p_staff_id: params.staffId,
          p_position: params.position,
          p_position_preset: params.positionPreset,
          p_permissions: params.permissions,
        });
        let synced = !rpcErr;

        // Dual-sync via settings.company.staff_profiles for live sync even before SQL 010 is executed
        const { error: settingsErr } = await supabase
          .from('settings')
          .update({
            company: {
              ...baseCompany,
              staff_profiles: {
                ...(baseCompany.staff_profiles || {}),
                [params.staffId]: {
                  position: params.position,
                  position_preset: params.positionPreset,
                  permissions: params.permissions,
                  updatedAt: nowIso,
                },
              },
            },
          })
          .eq('id', 1);
        if (!settingsErr) synced = true;

        if (rpcErr && !synced) {
          if (isNetworkError(rpcErr)) return queueOfflineAccess();
          const msg = String(rpcErr.message || '');
          const isMissingMig =
            rpcErr.code === '42883' ||
            rpcErr.code === '42703' ||
            /update_staff_access|position|permissions|does not exist|Could not find/i.test(msg);
          if (!isMissingMig) throw new Error(msg);
        }

        return { ...params, syncedToDb: synced };
      } catch (err) {
        if (isNetworkError(err)) return queueOfflineAccess();
        throw err;
      }
    },
    onSuccess: (_res, vars) => {
      if (navigator.onLine) {
        qc.invalidateQueries({ queryKey: ['staff_list'] });
        qc.invalidateQueries({ queryKey: ['team_admin_list'] });
        qc.invalidateQueries({ queryKey: ['settings'] });
        qc.invalidateQueries({ queryKey: ['owner_activity_logs'] });
        if (vars.staffId === user?.id) {
          void refreshProfile();
        }
      }
    },
  });
}

export function useTeamMembersWithEmail(enabled = true) {
  const { user, isOwner } = useAuth();
  return useQuery<StaffMember[] | null>({
    queryKey: ['team_admin_list'],
    enabled: enabled && Boolean(user) && isOwner && isSupabaseConfigured,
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
      qc.invalidateQueries({ queryKey: ['orders_range'] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['owner_activity_logs'] });
    },
  });
}

export function useOwnerActivityLogs(limit = 60, enabled = true) {
  const { user, isOwner } = useAuth();
  return useQuery<OwnerActivityLog[]>({
    queryKey: ['owner_activity_logs', limit],
    enabled: enabled && Boolean(user) && isOwner && isSupabaseConfigured,
    staleTime: 30_000,
    queryFn: async () => {
      if (!navigator.onLine) {
        const cached = readLocalJson<OwnerActivityLog[]>('owner_activity_logs');
        if (cached) return cached;
      }
      try {
        const { data, error } = await supabase.rpc('get_owner_activity_logs', {
          p_limit: limit,
        });
        if (!error && Array.isArray(data)) {
          const rows = data as OwnerActivityLog[];
          writeLocalJson('owner_activity_logs', rows);
          return rows;
        }
        if (error) {
          const msg = String(error.message || '');
          const fallbackNeeded =
            error.code === '42883' ||
            error.code === '42803' ||
            /get_owner_activity_logs|Could not find the function|does not exist|GROUP BY/i.test(msg);
          if (!fallbackNeeded) throw new Error(msg);
        }

        // Pre-011 fallback from order_events
        const { data: evRows, error: evErr } = await supabase
          .from('order_events')
          .select('id, order_id, staff_id, action, detail, created_at, orders(order_no, name)')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (evErr) throw evErr;

        const staffMap = getCachedStaffMap();
        const mapped: OwnerActivityLog[] = (evRows || []).map((row) => {
          const r = row as Record<string, unknown>;
          const ord = (r.orders as { order_no?: number; name?: string } | null) || null;
          const sid = typeof r.staff_id === 'string' ? r.staff_id : null;
          return {
            id: `order-${String(r.id)}`,
            category: 'order',
            action: String(r.action || 'updated'),
            actor_name: (sid && staffMap.get(sid)) || 'System',
            target_name: ord?.name || null,
            order_no: ord?.order_no ?? null,
            detail: (r.detail as Record<string, unknown> | null) || {},
            created_at: String(r.created_at || ''),
          };
        });
        writeLocalJson('owner_activity_logs', mapped);
        return mapped;
      } catch (err) {
        const cached = readLocalJson<OwnerActivityLog[]>('owner_activity_logs');
        if (cached && isNetworkError(err)) return cached;
        throw err;
      }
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
  const { user, staff, isOwner, canViewAllOrders, perms } = useResolvedAccess();
  const { refreshProfile } = useAuth();
  const canReadProfit = isOwner || perms.view_profit_loss || perms.manage_expenses;
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { t } = useI18n();

  const userId = user?.id || '';
  const staffId = staff?.id || '';

  const syncNow = useCallback(async () => {
    if (!navigator.onLine || !userId || !staffId || !isSupabaseConfigured) return;
    updateSyncSnapshot({ syncing: true });
    const ordersRes = await flushPendingOrders();
    const actionsRes = await flushPendingActions();
    const appRes = await flushPendingAppActions();
    await refreshPendingQueueStats();
    const totalSynced = ordersRes.syncedCount + actionsRes.syncedCount + appRes.syncedCount;
    const totalFailed = ordersRes.failedCount + actionsRes.failedCount + appRes.failedCount;
    updateSyncSnapshot({
      syncing: false,
      lastSyncedAt: new Date().toISOString(),
      lastError: totalFailed > 0 ? `${totalFailed} pending failed` : null,
    });
    if (ordersRes.syncedCount + actionsRes.syncedCount > 0) {
      await syncFullOrdersMirror(userId, canViewAllOrders);
      recomputeSummaryCachesFromMirror(qc);
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['followup_orders'] });
      qc.invalidateQueries({ queryKey: ['order_events'] });
      qc.invalidateQueries({ queryKey: ['orders_range'] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
    }
    if (appRes.touchedDomains.has('messages')) {
      qc.invalidateQueries({ queryKey: ['saved_messages'] });
    }
    if (appRes.touchedDomains.has('owner_settings')) {
      qc.invalidateQueries({ queryKey: ['owner_settings'] });
      qc.invalidateQueries({ queryKey: ['profit_summary'] });
    }
    if (appRes.touchedDomains.has('settings')) {
      qc.invalidateQueries({ queryKey: ['settings'] });
    }
    if (appRes.touchedDomains.has('staff')) {
      qc.invalidateQueries({ queryKey: ['staff_list'] });
      qc.invalidateQueries({ queryKey: ['team_admin_list'] });
    }
    if (totalSynced > 0 && appRes.touchedDomains.size === 0) {
      qc.invalidateQueries({ queryKey: ['orders'] });
    }
  }, [canViewAllOrders, qc, staffId, userId]);

  useEffect(() => {
    activeSyncFn = syncNow;
    return () => {
      if (activeSyncFn === syncNow) activeSyncFn = null;
    };
  }, [syncNow]);

  useEffect(() => {
    if (userId && staffId && isSupabaseConfigured) {
      prefetchCriticalData(qc, userId, canViewAllOrders, canReadProfit);
    }
  }, [canReadProfit, canViewAllOrders, qc, staffId, userId]);

  useEffect(() => {
    let active = true;

    void refreshPendingQueueStats().then(() => {
      if (!active) return;
      if (
        syncSnapshot.pendingCount > 0 &&
        navigator.onLine &&
        userId &&
        staffId &&
        isSupabaseConfigured
      ) {
        void syncNow();
      }
    });

    const onOnline = () => {
      updateSyncSnapshot({ online: true });
      if (syncSnapshot.pendingCount > 0) {
        void syncNow();
      }
    };
    const onOffline = () => {
      updateSyncSnapshot({ online: false, realtimeConnected: false });
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncNow, staffId, userId]);

  const realtimeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!userId || !staffId || !isSupabaseConfigured) return;

    const scheduleInvalidation = (needsMirrorSync = false) => {
      if (realtimeTimerRef.current) window.clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = window.setTimeout(() => {
        if (needsMirrorSync) {
          void syncFullOrdersMirror(userId, canViewAllOrders).then(() => {
            recomputeSummaryCachesFromMirror(qc);
          });
        } else {
          recomputeSummaryCachesFromMirror(qc);
        }
        qc.invalidateQueries({ queryKey: ['orders'] });
        qc.invalidateQueries({ queryKey: ['followup_orders'] });
        qc.invalidateQueries({ queryKey: ['orders_range'] });
        qc.invalidateQueries({ queryKey: ['sales_summary'] });
        qc.invalidateQueries({ queryKey: ['profit_summary'] });
      }, 650);
    };

    const syncSingleRealtimeOrder = async (rowId: string, eventType: string) => {
      try {
        const firstRes = await supabase
          .from('orders')
          .select(getOrderSelectColumns())
          .eq('id', rowId)
          .maybeSingle();
        let rowData: unknown = firstRes.data;
        let rowError = firstRes.error;
        if (rowError && supportsReviewColumns && isMissingReviewColumnError(rowError)) {
          supportsReviewColumns = false;
          const retry = await supabase
            .from('orders')
            .select(ORDER_SELECT_BASE)
            .eq('id', rowId)
            .maybeSingle();
          rowData = retry.data;
          rowError = retry.error;
        }
        if (rowError) {
          scheduleInvalidation(true);
          return;
        }
        const rowRecord =
          rowData && typeof rowData === 'object' ? (rowData as Record<string, unknown>) : null;
        if (!rowRecord || rowRecord.deleted_at) {
          removeOrderFromInfiniteCaches(qc, rowId);
          return;
        }
        const [mapped] = applyPendingActionsToOrders(
          mapOrderRows([rowRecord]),
          syncSnapshot.pendingActions,
        );
        if (!mapped) return;
        if (eventType === 'INSERT') {
          prependOrderToDefaultCache(qc, mapped);
        } else {
          patchOrderInInfiniteCaches(qc, mapped);
        }
      } catch {
        scheduleInvalidation(true);
      }
    };

    let active = true;
    const channelSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const channel = supabase
      .channel(`sheveils-orders-realtime-${channelSuffix}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          const newRow = payload.new as Record<string, unknown> | undefined;
          const oldRow = payload.old as Record<string, unknown> | undefined;
          const rowId = (newRow?.id || oldRow?.id) as string | undefined;
          const createdBy = (newRow?.created_by || oldRow?.created_by) as string | undefined;
          const actorId = (newRow?.updated_by || newRow?.created_by) as string | undefined;
          const orderNo = (newRow?.order_no as number | undefined) || 0;

          if (!canViewAllOrders && createdBy && createdBy !== userId) {
            return;
          }

          if (rowId) {
            if (payload.eventType === 'DELETE' || newRow?.deleted_at) {
              removeOrderFromInfiniteCaches(qc, rowId);
            } else {
              if (payload.eventType === 'UPDATE' && newRow) {
                const existing = findOrderInCaches(qc, rowId);
                if (existing) {
                  patchOrderFieldsInInfiniteCaches(qc, rowId, (o) => ({
                    ...o,
                    status: newRow.status
                      ? normalizeOrderStatus(String(newRow.status))
                      : o.status,
                    payment_status:
                      (newRow.payment_status as Order['payment_status']) ?? o.payment_status,
                    total:
                      newRow.total !== undefined ? Number(newRow.total) || 0 : o.total,
                    advance_amount:
                      newRow.advance_amount !== undefined
                        ? Number(newRow.advance_amount) || 0
                        : o.advance_amount,
                    discount:
                      newRow.discount !== undefined ? Number(newRow.discount) || 0 : o.discount,
                    delivery_charge:
                      newRow.delivery_charge !== undefined
                        ? Number(newRow.delivery_charge) || 0
                        : o.delivery_charge,
                    is_free_delivery:
                      newRow.is_free_delivery !== undefined
                        ? Boolean(newRow.is_free_delivery)
                        : o.is_free_delivery,
                  }));
                }
              }
              void syncSingleRealtimeOrder(rowId, payload.eventType);
            }
            scheduleInvalidation(false);
          } else {
            scheduleInvalidation(true);
          }

          updateSyncSnapshot({ lastSyncedAt: new Date().toISOString() });

          if (canViewAllOrders && actorId && actorId !== userId && orderNo > 0) {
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
          if (newRow?.id === userId) {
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
        if (!active) return;
        updateSyncSnapshot({ realtimeConnected: status === 'SUBSCRIBED' });
      });

    return () => {
      active = false;
      if (realtimeTimerRef.current) {
        window.clearTimeout(realtimeTimerRef.current);
        realtimeTimerRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [canViewAllOrders, qc, refreshProfile, showToast, staffId, t, userId]);

  return { syncNow };
}
