import { get, set } from 'idb-keyval';
import type { Order, PendingOrderPayload } from '@/types';
import { supabase } from './supabase';

const QUEUE_KEY = 'sheveils_pending_orders_v1';

export async function getPendingOrders(): Promise<PendingOrderPayload[]> {
  try {
    const items = await get<PendingOrderPayload[]>(QUEUE_KEY);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function enqueuePendingOrder(payload: PendingOrderPayload): Promise<PendingOrderPayload[]> {
  const current = await getPendingOrders();
  const exists = current.some((p) => p.client_id === payload.client_id);
  const next = exists
    ? current.map((p) => (p.client_id === payload.client_id ? payload : p))
    : [payload, ...current];
  await set(QUEUE_KEY, next);
  return next;
}

export async function removePendingOrder(clientId: string): Promise<PendingOrderPayload[]> {
  const current = await getPendingOrders();
  const next = current.filter((p) => p.client_id !== clientId);
  await set(QUEUE_KEY, next);
  return next;
}

export async function markPendingOrderError(
  clientId: string,
  errorMsg: string,
): Promise<PendingOrderPayload[]> {
  const current = await getPendingOrders();
  const next = current.map((p) =>
    p.client_id === clientId ? { ...p, _failed: true, _error: errorMsg } : p,
  );
  await set(QUEUE_KEY, next);
  return next;
}

export function pendingPayloadToOptimisticOrder(p: PendingOrderPayload): Order {
  const effectiveAdv = Math.min(p.advance_amount, p._preview_total);
  const payStatus =
    p._preview_total === 0 || effectiveAdv >= p._preview_total
      ? 'paid'
      : effectiveAdv > 0
        ? 'partial'
        : 'unpaid';

  return {
    id: `local-${p.client_id}`,
    client_id: p.client_id,
    order_no: 0,
    source: p.source,
    created_by: p._created_by ?? null,
    created_by_name: p._created_by_name,
    name: p.name,
    phone: p.phone,
    address: p.address,
    notes: p.notes,
    receipt_link: p.receipt_link,
    location: p.location,
    is_exchange: p.is_exchange,
    product_total: p._preview_product_total,
    delivery_charge: p.delivery_charge,
    is_free_delivery: p.is_free_delivery,
    discount: p.discount,
    total: p._preview_total,
    advance_amount: effectiveAdv,
    advance_method: p.advance_method,
    payment_status: payStatus,
    status: 'pending',
    created_at: p._created_at,
    updated_at: p._created_at,
    items: p.items.map((it) => ({
      ...it,
      subtotal: it.kind === 'new' && !p.is_exchange ? it.unit_price * it.qty : 0,
    })),
    _optimistic: true,
    _offlinePending: true,
    _syncFailed: Boolean(p._failed),
  };
}

function buildRpcPayload(p: PendingOrderPayload) {
  return {
    client_id: p.client_id,
    source: p.source,
    name: p.name,
    phone: p.phone,
    address: p.address,
    notes: p.notes,
    receipt_link: p.receipt_link,
    location: p.location,
    is_exchange: p.is_exchange,
    delivery_charge: p.delivery_charge,
    is_free_delivery: p.is_free_delivery,
    discount: p.discount,
    advance_amount: p.advance_amount,
    advance_method: p.advance_method,
    items: p.items,
  };
}

export async function flushPendingOrders(): Promise<{
  syncedCount: number;
  failedCount: number;
}> {
  if (!navigator.onLine) return { syncedCount: 0, failedCount: 0 };
  const queue = await getPendingOrders();
  if (queue.length === 0) return { syncedCount: 0, failedCount: 0 };

  let syncedCount = 0;
  let failedCount = 0;

  // Flush oldest first
  const ordered = [...queue].reverse();
  for (const item of ordered) {
    try {
      const { error } = await supabase.rpc('create_order', {
        payload: buildRpcPayload(item),
      });
      if (error) {
        failedCount++;
        await markPendingOrderError(item.client_id, error.message);
      } else {
        syncedCount++;
        await removePendingOrder(item.client_id);
      }
    } catch (err) {
      failedCount++;
      await markPendingOrderError(
        item.client_id,
        err instanceof Error ? err.message : 'Network error',
      );
    }
  }

  return { syncedCount, failedCount };
}
