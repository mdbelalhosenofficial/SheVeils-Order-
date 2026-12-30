import { get, set } from 'idb-keyval';
import type {
  CompanySettings,
  DutySchedule,
  ExpenseSettings,
  Order,
  OrderStatus,
  PendingOrderPayload,
  PositionPresetId,
  SavedMessageCategory,
  StaffPermissions,
} from '@/types';
import { toLegacyStatusFallback } from './orderStatus';
import { remapLocalMessageMeta, removeLocalMessageMeta } from './savedMessagesMeta';
import { supabase } from './supabase';

const QUEUE_KEY = 'sheveils_pending_orders_v1';
const ACTIONS_QUEUE_KEY = 'sheveils_pending_order_actions_v1';
const APP_ACTIONS_QUEUE_KEY = 'sheveils_pending_app_actions_v1';

export interface OfflineSettlementPayload {
  orderId: string;
  mode: 'full_cod' | 'partial_cod' | 'pending_settlement' | 'unpaid_reset' | 'advance_edit';
  total: number;
  originalAdvance: number;
  codCollected: number;
  advanceMethod?: string | null;
  markDelivered?: boolean;
}

export type PendingOrderAction =
  | {
      id: string;
      type: 'update_status';
      orderId: string;
      status: OrderStatus;
      prevStatus?: OrderStatus;
      cancelReason?: string | null;
      expectedUpdatedAt?: string | null;
      updatedBy?: string | null;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'settle_payment';
      orderId: string;
      settlement: OfflineSettlementPayload;
      updatedBy?: string | null;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'update_order';
      orderId: string;
      expectedUpdatedAt?: string | null;
      payload: Record<string, unknown>;
      updatedBy?: string | null;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    };

export type PendingAppAction =
  | {
      id: string;
      type: 'saved_message_create';
      tempId: string;
      title: string;
      body: string;
      sort: number;
      category?: SavedMessageCategory;
      is_pinned?: boolean;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'saved_message_update';
      messageId: string;
      title: string;
      body: string;
      category?: SavedMessageCategory;
      is_pinned?: boolean;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'saved_message_delete';
      messageId: string;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'saved_message_reorder';
      items: Array<{ id: string; sort: number }>;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'upsert_owner_settings';
      expense: ExpenseSettings;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'update_settings';
      patch: Record<string, unknown>;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'update_duty_schedule';
      staffId: string;
      schedule: DutySchedule;
      isOwner: boolean;
      baseCompany?: CompanySettings;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    }
  | {
      id: string;
      type: 'update_staff_access';
      staffId: string;
      position: string | null;
      positionPreset: PositionPresetId;
      permissions: Partial<StaffPermissions>;
      baseCompany?: CompanySettings;
      createdAt: string;
      _failed?: boolean;
      _error?: string;
    };

export async function getPendingOrders(): Promise<PendingOrderPayload[]> {
  try {
    const items = await get<PendingOrderPayload[]>(QUEUE_KEY);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function enqueuePendingOrder(
  payload: PendingOrderPayload,
): Promise<PendingOrderPayload[]> {
  const current = await getPendingOrders();
  const exists = current.some((p) => p.client_id === payload.client_id);
  const next = exists
    ? current.map((p) => (p.client_id === payload.client_id ? payload : p))
    : [payload, ...current];
  await set(QUEUE_KEY, next);
  return next;
}

export async function patchPendingOrder(
  clientId: string,
  updater: (p: PendingOrderPayload) => PendingOrderPayload,
): Promise<PendingOrderPayload | null> {
  const current = await getPendingOrders();
  let updated: PendingOrderPayload | null = null;
  const next = current.map((p) => {
    if (p.client_id === clientId) {
      updated = updater(p);
      return updated;
    }
    return p;
  });
  if (updated) {
    await set(QUEUE_KEY, next);
  }
  return updated;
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

export async function getPendingActions(): Promise<PendingOrderAction[]> {
  try {
    const items = await get<PendingOrderAction[]>(ACTIONS_QUEUE_KEY);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function enqueuePendingAction(
  action: PendingOrderAction,
): Promise<PendingOrderAction[]> {
  const current = await getPendingActions();
  // Deduplicate same orderId + type so only the latest intent runs on sync
  const filtered = current.filter(
    (a) => !(a.orderId === action.orderId && a.type === action.type),
  );
  const next = [...filtered, action];
  await set(ACTIONS_QUEUE_KEY, next);
  return next;
}

export async function removePendingAction(id: string): Promise<PendingOrderAction[]> {
  const current = await getPendingActions();
  const next = current.filter((a) => a.id !== id);
  await set(ACTIONS_QUEUE_KEY, next);
  return next;
}

export async function markPendingActionError(
  id: string,
  errorMsg: string,
): Promise<PendingOrderAction[]> {
  const current = await getPendingActions();
  const next = current.map((a) =>
    a.id === id ? { ...a, _failed: true, _error: errorMsg } : a,
  );
  await set(ACTIONS_QUEUE_KEY, next);
  return next;
}

export async function getPendingAppActions(): Promise<PendingAppAction[]> {
  try {
    const items = await get<PendingAppAction[]>(APP_ACTIONS_QUEUE_KEY);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function enqueuePendingAppAction(
  action: PendingAppAction,
): Promise<PendingAppAction[]> {
  const current = await getPendingAppActions();
  let filtered = current;

  if (action.type === 'saved_message_update') {
    // If modifying an offline-created temp message, update its create payload directly
    const createHit = current.find(
      (a) => a.type === 'saved_message_create' && a.tempId === action.messageId,
    );
    if (createHit && createHit.type === 'saved_message_create') {
      const next = current.map((a) =>
        a.id === createHit.id
          ? {
              ...a,
              title: action.title,
              body: action.body,
              ...(action.category !== undefined ? { category: action.category } : {}),
              ...(action.is_pinned !== undefined ? { is_pinned: action.is_pinned } : {}),
              _failed: false,
              _error: undefined,
            }
          : a,
      );
      await set(APP_ACTIONS_QUEUE_KEY, next);
      return next;
    }
    filtered = current.filter(
      (a) => !(a.type === 'saved_message_update' && a.messageId === action.messageId),
    );
  } else if (action.type === 'saved_message_delete') {
    // If deleting a temp message created offline, cancel its queued creation & any edits
    const hadTempCreate = current.some(
      (a) => a.type === 'saved_message_create' && a.tempId === action.messageId,
    );
    filtered = current.filter(
      (a) =>
        !(a.type === 'saved_message_create' && a.tempId === action.messageId) &&
        !(a.type === 'saved_message_update' && a.messageId === action.messageId),
    );
    if (hadTempCreate) {
      await set(APP_ACTIONS_QUEUE_KEY, filtered);
      return filtered;
    }
  } else if (action.type === 'saved_message_reorder') {
    filtered = current.filter((a) => a.type !== 'saved_message_reorder');
  } else if (action.type === 'upsert_owner_settings') {
    filtered = current.filter((a) => a.type !== 'upsert_owner_settings');
  } else if (action.type === 'update_duty_schedule') {
    filtered = current.filter(
      (a) => !(a.type === 'update_duty_schedule' && a.staffId === action.staffId),
    );
  } else if (action.type === 'update_staff_access') {
    filtered = current.filter(
      (a) => !(a.type === 'update_staff_access' && a.staffId === action.staffId),
    );
  }

  const next = [...filtered, action];
  await set(APP_ACTIONS_QUEUE_KEY, next);
  return next;
}

export async function removePendingAppAction(id: string): Promise<PendingAppAction[]> {
  const current = await getPendingAppActions();
  const next = current.filter((a) => a.id !== id);
  await set(APP_ACTIONS_QUEUE_KEY, next);
  return next;
}

export async function markPendingAppActionError(
  id: string,
  errorMsg: string,
): Promise<PendingAppAction[]> {
  const current = await getPendingAppActions();
  const next = current.map((a) =>
    a.id === id ? { ...a, _failed: true, _error: errorMsg } : a,
  );
  await set(APP_ACTIONS_QUEUE_KEY, next);
  return next;
}

export function pendingPayloadToOptimisticOrder(p: PendingOrderPayload): Order {
  const baseAdv = Math.min(Math.max(0, Number(p.advance_amount) || 0), p._preview_total);
  const effectiveAdv =
    p._original_advance !== undefined
      ? Math.min(Math.max(0, Number(p._original_advance) || 0), p._preview_total)
      : baseAdv;
  const codCol =
    p._cod_collected !== undefined ? Math.max(0, Number(p._cod_collected) || 0) : 0;

  const payStatus =
    p._payment_status ||
    (p._preview_total === 0 || effectiveAdv >= p._preview_total
      ? 'paid'
      : effectiveAdv > 0
        ? 'partial'
        : 'unpaid');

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
    original_advance: effectiveAdv,
    cod_collected: codCol,
    advance_method: p.advance_method,
    payment_status: payStatus,
    status: p._status || 'order_placed',
    cancel_reason: p._cancel_reason ?? null,
    created_at: p._created_at,
    updated_at: p._created_at,
    items: p.items.map((it) => ({
      ...it,
      subtotal: it.unit_price * it.qty,
    })),
    _optimistic: true,
    _offlinePending: true,
    _syncFailed: Boolean(p._failed),
  };
}

export function applyPendingActionsToOrders(
  orders: Order[],
  actions: PendingOrderAction[],
): Order[] {
  if (!actions || actions.length === 0) return orders;
  const byOrder = new Map<string, PendingOrderAction[]>();
  for (const act of actions) {
    const list = byOrder.get(act.orderId) || [];
    list.push(act);
    byOrder.set(act.orderId, list);
  }
  if (byOrder.size === 0) return orders;

  return orders.map((order) => {
    const pending = byOrder.get(order.id);
    if (!pending || pending.length === 0) return order;

    let next = { ...order, _offlinePending: true };
    for (const act of pending) {
      if (act.type === 'update_status') {
        next = {
          ...next,
          status: act.status,
          cancel_reason: act.status === 'order_cancelled' ? (act.cancelReason ?? next.cancel_reason) : null,
          delivered_at:
            act.status === 'order_delivered' || act.status === 'order_completed'
              ? next.delivered_at || act.createdAt
              : next.delivered_at,
          updated_at: act.createdAt,
        };
      } else if (act.type === 'settle_payment') {
        const s = act.settlement;
        const total = Math.max(0, Number(s.total) || Number(next.total) || 0);
        let nextAdv = Math.min(Math.max(0, Number(s.originalAdvance) || 0), total);
        let nextCod = Math.min(Math.max(0, Number(s.codCollected) || 0), Math.max(0, total - nextAdv));
        let nextPayStatus: Order['payment_status'] = next.payment_status;

        if (s.mode === 'full_cod') {
          nextCod = Math.max(0, total - nextAdv);
          nextPayStatus = 'paid';
        } else if (s.mode === 'partial_cod' || s.mode === 'advance_edit') {
          const sum = nextAdv + nextCod;
          nextPayStatus = total === 0 || sum >= total ? 'paid' : sum > 0 ? 'partial' : 'unpaid';
        } else if (s.mode === 'pending_settlement') {
          nextCod = 0;
          nextPayStatus = nextAdv > 0 ? (nextAdv >= total ? 'paid' : 'partial') : 'unpaid';
        } else if (s.mode === 'unpaid_reset') {
          nextAdv = 0;
          nextCod = 0;
          nextPayStatus = 'unpaid';
        }

        next = {
          ...next,
          advance_amount: nextAdv,
          original_advance: nextAdv,
          cod_collected: nextCod,
          advance_method: s.advanceMethod ?? next.advance_method,
          payment_status: nextPayStatus,
          status: s.markDelivered ? 'order_delivered' : next.status,
          cancel_reason: s.markDelivered ? null : next.cancel_reason,
          updated_at: act.createdAt,
        };
      } else if (act.type === 'update_order') {
        const pl = act.payload;
        next = {
          ...next,
          source: (pl.source as Order['source']) ?? next.source,
          name: (pl.name as string) ?? next.name,
          phone: (pl.phone as string) ?? next.phone,
          address: (pl.address as string) ?? next.address,
          notes: (pl.notes as string) ?? next.notes,
          receipt_link: (pl.receipt_link as string) ?? next.receipt_link,
          location: (pl.location as Order['location']) ?? next.location,
          is_exchange: pl.is_exchange !== undefined ? Boolean(pl.is_exchange) : next.is_exchange,
          delivery_charge:
            pl.delivery_charge !== undefined ? Number(pl.delivery_charge) : next.delivery_charge,
          is_free_delivery:
            pl.is_free_delivery !== undefined ? Boolean(pl.is_free_delivery) : next.is_free_delivery,
          discount: pl.discount !== undefined ? Number(pl.discount) : next.discount,
          updated_at: act.createdAt,
        };
      }
    }
    return next;
  });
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
      const { data, error } = await supabase.rpc('create_order', {
        payload: buildRpcPayload(item),
      });
      if (error) {
        failedCount++;
        await markPendingOrderError(item.client_id, error.message);
      } else {
        const createdId = (data as { id?: string } | null)?.id;
        // Replay any status or payment updates made locally while offline before sync
        if (createdId) {
          if (item._status && item._status !== 'order_placed') {
            await replayStatusAction({
              id: `local-sync-status-${item.client_id}`,
              type: 'update_status',
              orderId: createdId,
              status: item._status,
              cancelReason: item._cancel_reason ?? null,
              updatedBy: item._created_by ?? null,
              createdAt: new Date().toISOString(),
            }).catch(() => {});
          }
          if (
            item._payment_status &&
            ((item._cod_collected ?? 0) > 0 || item._payment_status !== 'unpaid')
          ) {
            const origAdv = item._original_advance ?? item.advance_amount ?? 0;
            const codCol = item._cod_collected ?? 0;
            await replaySettlementAction({
              id: `local-sync-pay-${item.client_id}`,
              type: 'settle_payment',
              orderId: createdId,
              settlement: {
                orderId: createdId,
                mode:
                  item._payment_status === 'paid' && codCol > 0
                    ? 'full_cod'
                    : codCol > 0
                      ? 'partial_cod'
                      : 'advance_edit',
                total: item._preview_total,
                originalAdvance: origAdv,
                codCollected: codCol,
                advanceMethod: item.advance_method,
              },
              updatedBy: item._created_by ?? null,
              createdAt: new Date().toISOString(),
            }).catch(() => {});
          }
        }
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

async function replayStatusAction(action: Extract<PendingOrderAction, { type: 'update_status' }>) {
  const cleanReason = action.cancelReason?.trim() || null;
  const { error: rpcErr } = await supabase.rpc('update_order_status', {
    p_order_id: action.orderId,
    p_status: action.status,
    p_cancel_reason: cleanReason,
    p_expected_updated_at: null,
  });

  if (!rpcErr) {
    if (
      action.prevStatus === 'partly_delivered' &&
      action.status !== 'partly_delivered' &&
      action.updatedBy
    ) {
      await supabase.from('order_events').insert({
        order_id: action.orderId,
        staff_id: action.updatedBy,
        action: 'status_changed',
        detail: {
          from: 'partly_delivered',
          to: action.status,
          cleared_partial: true,
          cancel_reason: cleanReason,
        },
      });
    }
    return;
  }

  const msg = String(rpcErr.message || '');
  const isMissingRpc =
    rpcErr.code === '42883' ||
    /Could not find the function|function public\.update_order_status|does not exist/i.test(msg);

  if (isMissingRpc || /CONFLICT/i.test(msg)) {
    const { error: updErr } = await supabase
      .from('orders')
      .update({
        status: action.status,
        cancel_reason: action.status === 'order_cancelled' ? cleanReason : null,
        updated_by: action.updatedBy ?? null,
      })
      .eq('id', action.orderId);
    if (!updErr) {
      if (action.updatedBy) {
        const clearedPartial =
          action.prevStatus === 'partly_delivered' && action.status !== 'partly_delivered';
        await supabase.from('order_events').insert({
          order_id: action.orderId,
          staff_id: action.updatedBy,
          action: 'status_changed',
          detail: {
            from: action.prevStatus || '',
            to: action.status,
            ...(clearedPartial ? { cleared_partial: true } : {}),
            cancel_reason: cleanReason,
          },
        });
      }
      return;
    }
  }

  const isConstraint =
    rpcErr.code === '23514' || /Invalid status|orders_status_check|23514/i.test(msg);
  if (isConstraint) {
    if (action.status === 'partly_delivered') {
      const { error: pdErr } = await supabase
        .from('orders')
        .update({
          status: 'order_delivered',
          cancel_reason: null,
          updated_by: action.updatedBy ?? null,
        })
        .eq('id', action.orderId);
      if (!pdErr) {
        if (action.updatedBy) {
          await supabase.from('order_events').insert({
            order_id: action.orderId,
            staff_id: action.updatedBy,
            action: 'status_changed',
            detail: { to: 'partly_delivered', storage_fallback: true, cancel_reason: cleanReason },
          });
        }
        return;
      }
    }
    const legacy = toLegacyStatusFallback(action.status);
    if (legacy) {
      const { error: legacyErr } = await supabase.rpc('update_order_status', {
        p_order_id: action.orderId,
        p_status: legacy,
        p_cancel_reason: cleanReason,
        p_expected_updated_at: null,
      });
      if (!legacyErr) return;
      const { error: directLegacyErr } = await supabase
        .from('orders')
        .update({
          status: legacy,
          cancel_reason: legacy === 'cancelled' ? cleanReason : null,
          updated_by: action.updatedBy ?? null,
        })
        .eq('id', action.orderId);
      if (!directLegacyErr) return;
    }
  }

  throw new Error(msg || 'Failed to sync status update');
}

async function replaySettlementAction(
  action: Extract<PendingOrderAction, { type: 'settle_payment' }>,
) {
  const params = action.settlement;
  const total = Math.max(0, Number(params.total) || 0);
  let origAdv = Math.min(Math.max(0, Number(params.originalAdvance) || 0), total);
  let codCol = Math.min(Math.max(0, Number(params.codCollected) || 0), Math.max(0, total - origAdv));
  let dbAdv = origAdv;
  let nextPayStatus: Order['payment_status'] = 'unpaid';
  let eventMode = params.mode;

  if (params.mode === 'full_cod') {
    codCol = Math.max(0, total - origAdv);
    dbAdv = origAdv;
    nextPayStatus = 'paid';
  } else if (params.mode === 'partial_cod') {
    const sum = origAdv + codCol;
    if (total === 0 || sum >= total) {
      codCol = Math.max(0, total - origAdv);
      dbAdv = origAdv;
      nextPayStatus = 'paid';
      eventMode = 'full_cod';
    } else if (sum > 0) {
      dbAdv = sum;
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
    updated_by: action.updatedBy ?? null,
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

  if (action.updatedBy) {
    await supabase.from('order_events').insert({
      order_id: params.orderId,
      staff_id: action.updatedBy,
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
}

async function replayUpdateOrderAction(
  action: Extract<PendingOrderAction, { type: 'update_order' }>,
) {
  const { error } = await supabase.rpc('update_order', {
    p_order_id: action.orderId,
    p_expected_updated_at: null,
    payload: action.payload,
  });
  if (error) throw new Error(error.message);
}

export async function flushPendingActions(): Promise<{
  syncedCount: number;
  failedCount: number;
}> {
  if (!navigator.onLine) return { syncedCount: 0, failedCount: 0 };
  const actions = await getPendingActions();
  if (actions.length === 0) return { syncedCount: 0, failedCount: 0 };

  let syncedCount = 0;
  let failedCount = 0;

  for (const action of actions) {
    try {
      if (action.type === 'update_status') {
        await replayStatusAction(action);
      } else if (action.type === 'settle_payment') {
        await replaySettlementAction(action);
      } else if (action.type === 'update_order') {
        await replayUpdateOrderAction(action);
      }
      syncedCount++;
      await removePendingAction(action.id);
    } catch (err) {
      failedCount++;
      await markPendingActionError(
        action.id,
        err instanceof Error ? err.message : 'Network error',
      );
    }
  }

  return { syncedCount, failedCount };
}

export async function flushPendingAppActions(): Promise<{
  syncedCount: number;
  failedCount: number;
  touchedDomains: Set<'messages' | 'owner_settings' | 'settings' | 'staff'>;
}> {
  const touchedDomains = new Set<'messages' | 'owner_settings' | 'settings' | 'staff'>();
  if (!navigator.onLine) return { syncedCount: 0, failedCount: 0, touchedDomains };
  const actions = await getPendingAppActions();
  if (actions.length === 0) return { syncedCount: 0, failedCount: 0, touchedDomains };

  let syncedCount = 0;
  let failedCount = 0;
  const tempToRealMsgId = new Map<string, string>();

  for (const action of actions) {
    try {
      if (action.type === 'saved_message_create') {
        const basePayload = {
          title: action.title,
          body: action.body,
          sort: action.sort,
        };
        const withMetaPayload = {
          ...basePayload,
          ...(action.category ? { category: action.category } : {}),
          ...(typeof action.is_pinned === 'boolean' ? { is_pinned: action.is_pinned } : {}),
        };
        let res = await supabase
          .from('saved_messages')
          .insert(withMetaPayload)
          .select('id')
          .single();
        if (
          res.error &&
          (res.error.code === '42703' ||
            /category|is_pinned|Could not find/i.test(String(res.error.message || '')))
        ) {
          res = await supabase.from('saved_messages').insert(basePayload).select('id').single();
        }
        if (res.error) throw res.error;
        if (res.data?.id) {
          const realId = String(res.data.id);
          tempToRealMsgId.set(action.tempId, realId);
          remapLocalMessageMeta(action.tempId, realId);
        }
        touchedDomains.add('messages');
      } else if (action.type === 'saved_message_update') {
        const targetId = tempToRealMsgId.get(action.messageId) || action.messageId;
        if (!targetId.startsWith('temp-')) {
          const basePatch = { title: action.title, body: action.body };
          const withMetaPatch = {
            ...basePatch,
            ...(action.category !== undefined ? { category: action.category } : {}),
            ...(typeof action.is_pinned === 'boolean' ? { is_pinned: action.is_pinned } : {}),
          };
          let { error } = await supabase
            .from('saved_messages')
            .update(withMetaPatch)
            .eq('id', targetId);
          if (
            error &&
            (error.code === '42703' ||
              /category|is_pinned|Could not find/i.test(String(error.message || '')))
          ) {
            const retry = await supabase
              .from('saved_messages')
              .update(basePatch)
              .eq('id', targetId);
            error = retry.error;
          }
          if (error) throw error;
          touchedDomains.add('messages');
        }
      } else if (action.type === 'saved_message_delete') {
        const targetId = tempToRealMsgId.get(action.messageId) || action.messageId;
        if (!targetId.startsWith('temp-')) {
          const { error } = await supabase.from('saved_messages').delete().eq('id', targetId);
          if (error) throw error;
          removeLocalMessageMeta(targetId);
          touchedDomains.add('messages');
        }
      } else if (action.type === 'saved_message_reorder') {
        const rows = action.items
          .map((it) => ({
            id: tempToRealMsgId.get(it.id) || it.id,
            sort: it.sort,
          }))
          .filter((it) => !it.id.startsWith('temp-'));
        if (rows.length > 0) {
          const res = await Promise.all(
            rows.map((r) =>
              supabase.from('saved_messages').update({ sort: r.sort }).eq('id', r.id),
            ),
          );
          const err = res.find((r) => r.error)?.error;
          if (err) throw err;
          touchedDomains.add('messages');
        }
      } else if (action.type === 'upsert_owner_settings') {
        const { error } = await supabase
          .from('owner_settings')
          .upsert({ id: 1, expense: action.expense });
        if (error) throw error;
        touchedDomains.add('owner_settings');
      } else if (action.type === 'update_settings') {
        const { error } = await supabase
          .from('settings')
          .update(action.patch)
          .eq('id', 1);
        if (error) throw error;
        touchedDomains.add('settings');
      } else if (action.type === 'update_duty_schedule') {
        const { error: rpcErr } = await supabase.rpc('update_staff_duty_schedule', {
          p_staff_id: action.staffId,
          p_schedule: action.schedule,
        });
        let synced = !rpcErr;
        if (action.isOwner) {
          const baseCompany = action.baseCompany || {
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
                  [action.staffId]: action.schedule,
                },
              },
            })
            .eq('id', 1);
          if (!settingsErr) synced = true;
        }
        if (rpcErr && !synced) {
          const msg = String(rpcErr.message || '');
          const isMissingMig =
            rpcErr.code === '42883' ||
            rpcErr.code === '42703' ||
            /update_staff_duty_schedule|duty_schedule|does not exist|Could not find/i.test(msg);
          if (!isMissingMig) throw new Error(msg);
        }
        touchedDomains.add('staff');
        if (action.isOwner) touchedDomains.add('settings');
      } else if (action.type === 'update_staff_access') {
        const { error: rpcErr } = await supabase.rpc('update_staff_access', {
          p_staff_id: action.staffId,
          p_position: action.position,
          p_position_preset: action.positionPreset,
          p_permissions: action.permissions,
        });
        let synced = !rpcErr;
        const baseCompany = action.baseCompany || {
          name: 'SheVeils',
          address: 'Dhaka, Bangladesh',
          phone: '',
        };
        const { error: settingsErr } = await supabase
          .from('settings')
          .update({
            company: {
              ...baseCompany,
              staff_profiles: {
                ...(baseCompany.staff_profiles || {}),
                [action.staffId]: {
                  position: action.position,
                  position_preset: action.positionPreset,
                  permissions: action.permissions,
                  updatedAt: action.createdAt,
                },
              },
            },
          })
          .eq('id', 1);
        if (!settingsErr) synced = true;
        if (rpcErr && !synced) {
          const msg = String(rpcErr.message || '');
          const isMissingMig =
            rpcErr.code === '42883' ||
            rpcErr.code === '42703' ||
            /update_staff_access|position|permissions|does not exist|Could not find/i.test(msg);
          if (!isMissingMig) throw new Error(msg);
        }
        touchedDomains.add('staff');
        touchedDomains.add('settings');
      }

      syncedCount++;
      await removePendingAppAction(action.id);
    } catch (err) {
      failedCount++;
      await markPendingAppActionError(
        action.id,
        err instanceof Error ? err.message : 'Network error',
      );
    }
  }

  return { syncedCount, failedCount, touchedDomains };
}
