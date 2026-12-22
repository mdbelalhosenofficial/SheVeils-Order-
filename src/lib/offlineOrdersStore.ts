import { useEffect, useSyncExternalStore } from 'react';
import { del, get, set } from 'idb-keyval';
import type { Order } from '@/types';
import {
  readCachedOrdersSnapshot,
  writeCachedOrdersSnapshot,
} from './localCache';

const MIRROR_KEY_PREFIX = 'sheveils_orders_mirror_v1_';

interface MirrorBucket {
  scopeKey: string;
  orders: Order[];
  hydratedFromIdb: boolean;
  lastSyncedCount: number;
  mirrorSyncedFull: boolean;
  lastMutationTs: number;
}

const EMPTY_ORDERS: Order[] = [];

let currentBucket: MirrorBucket = {
  scopeKey: '',
  orders: EMPTY_ORDERS,
  hydratedFromIdb: false,
  lastSyncedCount: 0,
  mirrorSyncedFull: false,
  lastMutationTs: 0,
};

const listeners = new Set<() => void>();
const hydratingScopes = new Set<string>();
let idbPersistTimer: number | null = null;

function scheduleIdbPersist(scopeKey: string, orders: Order[]): void {
  if (!scopeKey) return;
  if (idbPersistTimer !== null) {
    window.clearTimeout(idbPersistTimer);
  }
  idbPersistTimer = window.setTimeout(() => {
    idbPersistTimer = null;
    if (currentBucket.scopeKey === scopeKey) {
      void set(getIdbKey(scopeKey), orders).catch(() => {});
    }
  }, 250);
}

function emitChange() {
  listeners.forEach((fn) => fn());
}

export function getMirrorScopeKey(userId?: string | null, isOwner?: boolean): string {
  if (!userId) return '';
  return `${userId}:${isOwner ? 'owner' : 'staff'}`;
}

function getIdbKey(scopeKey: string): string {
  return `${MIRROR_KEY_PREFIX}${scopeKey}`;
}

function sortOrdersDesc(orders: Order[]): Order[] {
  return [...orders].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || '')),
  );
}

function parseOrderUpdatedMs(o: Order): number {
  const raw = o.updated_at || o.created_at || '';
  const ms = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

export function pickFresherOrder(existing: Order, incoming: Order): Order {
  const existingLocal = existing.id.startsWith('local-');
  const incomingLocal = incoming.id.startsWith('local-');
  if (existingLocal && !incomingLocal) return incoming;
  if (!existingLocal && incomingLocal) return existing;

  const existingMs = parseOrderUpdatedMs(existing);
  const incomingMs = parseOrderUpdatedMs(incoming);

  // Preserve pending offline mutations if the server copy is not strictly newer
  if (existing._offlinePending && !incoming._offlinePending && incomingMs <= existingMs) {
    return existing;
  }
  if (incoming._offlinePending && !existing._offlinePending && existingMs <= incomingMs) {
    return incoming;
  }

  if (existingMs > 0 && incomingMs > 0) {
    if (incomingMs < existingMs) return existing;
    if (incomingMs > existingMs) return incoming;
  }
  return incoming;
}

function dedupeOrders(orders: Order[]): Order[] {
  const byId = new Map<string, Order>();
  const byClientId = new Map<string, string>();

  for (const o of orders) {
    if (!o?.id || o.deleted_at) continue;
    if (o.client_id) {
      const existingId = byClientId.get(o.client_id);
      if (existingId && existingId !== o.id) {
        // Prefer real server UUID over local- optimistic row
        if (existingId.startsWith('local-') && !o.id.startsWith('local-')) {
          byId.delete(existingId);
          byClientId.set(o.client_id, o.id);
          byId.set(o.id, o);
        }
        continue;
      }
      byClientId.set(o.client_id, o.id);
    }
    const prev = byId.get(o.id);
    byId.set(o.id, prev ? pickFresherOrder(prev, o) : o);
  }

  return sortOrdersDesc(Array.from(byId.values()));
}

function ensureScopeInitialized(userId?: string | null, isOwner?: boolean): string {
  const scopeKey = getMirrorScopeKey(userId, isOwner);
  if (!scopeKey) return '';

  if (currentBucket.scopeKey !== scopeKey) {
    const syncSnap = readCachedOrdersSnapshot(userId) || EMPTY_ORDERS;
    currentBucket = {
      scopeKey,
      orders: syncSnap.length > 0 ? dedupeOrders(syncSnap) : EMPTY_ORDERS,
      hydratedFromIdb: false,
      lastSyncedCount: 0,
      mirrorSyncedFull: false,
      lastMutationTs: syncSnap.length > 0 ? Date.now() : 0,
    };
  }

  if (!currentBucket.hydratedFromIdb && !hydratingScopes.has(scopeKey)) {
    hydratingScopes.add(scopeKey);
    void get<Order[]>(getIdbKey(scopeKey))
      .then((idbOrders) => {
        if (currentBucket.scopeKey !== scopeKey) return;
        if (Array.isArray(idbOrders) && idbOrders.length > 0) {
          // Merge IDB full list with any newer in-memory/optimistic orders
          const merged = dedupeOrders([...currentBucket.orders, ...idbOrders]);
          currentBucket = {
            ...currentBucket,
            orders: merged,
            hydratedFromIdb: true,
            lastMutationTs: Date.now(),
          };
          if (userId) {
            writeCachedOrdersSnapshot(merged, userId);
          }
          emitChange();
        } else {
          currentBucket = { ...currentBucket, hydratedFromIdb: true };
        }
      })
      .catch(() => {
        if (currentBucket.scopeKey === scopeKey) {
          currentBucket = { ...currentBucket, hydratedFromIdb: true };
        }
      })
      .finally(() => {
        hydratingScopes.delete(scopeKey);
      });
  }

  return scopeKey;
}

export function getOrdersMirrorSnapshot(userId?: string | null, isOwner?: boolean): Order[] {
  const scopeKey = ensureScopeInitialized(userId, isOwner);
  if (!scopeKey || currentBucket.scopeKey !== scopeKey) return EMPTY_ORDERS;
  return currentBucket.orders;
}

export function useOrdersMirror(userId?: string | null, isOwner?: boolean): Order[] {
  const scopeKey = getMirrorScopeKey(userId, isOwner);

  useEffect(() => {
    if (userId) {
      ensureScopeInitialized(userId, isOwner);
    }
  }, [userId, isOwner]);

  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => {
      if (!scopeKey) return EMPTY_ORDERS;
      return getOrdersMirrorSnapshot(userId, isOwner);
    },
  );
}

export function isMirrorReadyForLocalAnalytics(
  userId?: string | null,
  isOwner?: boolean,
): boolean {
  const scopeKey = getMirrorScopeKey(userId, isOwner);
  return Boolean(scopeKey && currentBucket.scopeKey === scopeKey && currentBucket.mirrorSyncedFull);
}

export function getLastMirrorMutationTs(
  userId?: string | null,
  isOwner?: boolean,
): number {
  const scopeKey = getMirrorScopeKey(userId, isOwner);
  if (!scopeKey || currentBucket.scopeKey !== scopeKey) return 0;
  return currentBucket.lastMutationTs;
}

export function setOrdersMirror(
  userId: string,
  isOwner: boolean,
  orders: Order[],
  options?: { persistIdb?: boolean },
): Order[] {
  const scopeKey = ensureScopeInitialized(userId, isOwner);
  const cleaned = dedupeOrders(orders);
  currentBucket = {
    scopeKey,
    orders: cleaned,
    hydratedFromIdb: true,
    lastSyncedCount: cleaned.length,
    mirrorSyncedFull: true,
    lastMutationTs: Date.now(),
  };
  writeCachedOrdersSnapshot(cleaned, userId);
  if (options?.persistIdb !== false) {
    scheduleIdbPersist(scopeKey, cleaned);
  }
  emitChange();
  return cleaned;
}

export function mergePageIntoOrdersMirror(
  userId: string,
  isOwner: boolean,
  pageOrders: Order[],
): void {
  if (!userId || pageOrders.length === 0) return;
  const scopeKey = ensureScopeInitialized(userId, isOwner);
  const map = new Map<string, Order>();
  for (const existing of currentBucket.orders) {
    if (existing?.id && !existing.deleted_at) map.set(existing.id, existing);
  }
  let changed = false;
  for (const incoming of pageOrders) {
    if (incoming?.id && !incoming.deleted_at) {
      const prev = map.get(incoming.id);
      const picked = prev ? pickFresherOrder(prev, incoming) : incoming;
      if (
        !prev ||
        (picked !== prev &&
          (prev.status !== picked.status ||
            prev.payment_status !== picked.payment_status ||
            prev.total !== picked.total ||
            prev.advance_amount !== picked.advance_amount ||
            prev.updated_at !== picked.updated_at ||
            (prev.items?.length || 0) !== (picked.items?.length || 0)))
      ) {
        changed = true;
      }
      map.set(incoming.id, picked);
    }
  }
  if (!changed) return;
  const merged = dedupeOrders(Array.from(map.values()));
  currentBucket = {
    ...currentBucket,
    scopeKey,
    orders: merged,
    lastMutationTs: Date.now(),
  };
  writeCachedOrdersSnapshot(merged, userId);
  scheduleIdbPersist(scopeKey, merged);
  emitChange();
}

export function upsertOrderInMirror(
  userId: string,
  isOwner: boolean,
  order: Order,
): void {
  if (!userId || !order?.id) return;
  const scopeKey = ensureScopeInitialized(userId, isOwner);
  const existing = currentBucket.orders.filter(
    (o) =>
      o.id !== order.id &&
      !(order.client_id && o.client_id && o.client_id === order.client_id),
  );
  const next = order.deleted_at ? existing : dedupeOrders([order, ...existing]);
  currentBucket = {
    ...currentBucket,
    scopeKey,
    orders: next,
    lastMutationTs: Date.now(),
  };
  writeCachedOrdersSnapshot(next, userId);
  scheduleIdbPersist(scopeKey, next);
  emitChange();
}

export function patchOrderInMirror(
  userId: string,
  isOwner: boolean,
  orderId: string,
  updater: (o: Order) => Order,
): void {
  if (!userId || !orderId) return;
  const scopeKey = ensureScopeInitialized(userId, isOwner);
  let changed = false;
  const nextList = currentBucket.orders
    .map((o) => {
      if (o.id === orderId) {
        changed = true;
        return updater(o);
      }
      return o;
    })
    .filter((o) => !o.deleted_at);

  if (!changed) return;
  const next = dedupeOrders(nextList);
  currentBucket = {
    ...currentBucket,
    scopeKey,
    orders: next,
    lastMutationTs: Date.now(),
  };
  writeCachedOrdersSnapshot(next, userId);
  scheduleIdbPersist(scopeKey, next);
  emitChange();
}

export function removeOrderFromMirror(
  userId: string,
  isOwner: boolean,
  orderId: string,
): void {
  if (!userId || !orderId) return;
  const scopeKey = ensureScopeInitialized(userId, isOwner);
  const next = currentBucket.orders.filter((o) => o.id !== orderId);
  if (next.length === currentBucket.orders.length) return;
  currentBucket = {
    ...currentBucket,
    scopeKey,
    orders: next,
    lastMutationTs: Date.now(),
  };
  writeCachedOrdersSnapshot(next, userId);
  scheduleIdbPersist(scopeKey, next);
  emitChange();
}

export function clearOrdersMirror(): void {
  if (idbPersistTimer !== null) {
    window.clearTimeout(idbPersistTimer);
    idbPersistTimer = null;
  }
  const prevKey = currentBucket.scopeKey;
  currentBucket = {
    scopeKey: '',
    orders: EMPTY_ORDERS,
    hydratedFromIdb: false,
    lastSyncedCount: 0,
    mirrorSyncedFull: false,
    lastMutationTs: 0,
  };
  if (prevKey) {
    void del(getIdbKey(prevKey)).catch(() => {});
  }
  emitChange();
}
