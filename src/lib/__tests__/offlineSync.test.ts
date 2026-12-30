import { describe, expect, it } from 'vitest';
import {
  applyPendingActionsToOrders,
  pendingPayloadToOptimisticOrder,
  type PendingOrderAction,
} from '../offlineQueue';
import type { Order, PendingOrderPayload } from '@/types';

function makePendingPayload(overrides: Partial<PendingOrderPayload> = {}): PendingOrderPayload {
  return {
    client_id: overrides.client_id || 'cid-101',
    source: overrides.source || 'whatsapp',
    name: overrides.name || 'Fatema Akter',
    phone: overrides.phone || '01712345678',
    address: overrides.address || 'Dhanmondi 27, Dhaka',
    notes: '',
    receipt_link: '',
    location: overrides.location || 'inside',
    is_exchange: false,
    delivery_charge: overrides.delivery_charge ?? 80,
    is_free_delivery: false,
    discount: overrides.discount ?? 0,
    advance_amount: overrides.advance_amount ?? 300,
    advance_method: overrides.advance_method || 'bkash',
    items: overrides.items || [
      {
        kind: 'new',
        product_id: 'p1',
        name: 'Chiffon Hijab',
        short: 'CH',
        variant: 'Maroon',
        size: 'Free',
        qty: 2,
        unit_price: 500,
      },
    ],
    _preview_total: overrides._preview_total ?? 1080,
    _preview_product_total: overrides._preview_product_total ?? 1000,
    _created_at: overrides._created_at || '2026-12-20T10:00:00Z',
    _created_by: overrides._created_by ?? 'staff-1',
    _created_by_name: overrides._created_by_name || 'Sadia',
    _status: overrides._status,
    _payment_status: overrides._payment_status,
    _cod_collected: overrides._cod_collected,
    _original_advance: overrides._original_advance,
    _failed: overrides._failed,
  };
}

describe('offlineQueue optimistic transforms', () => {
  it('converts a pending payload into an optimistic local order with computed subtotals and partial payment status', () => {
    const order = pendingPayloadToOptimisticOrder(makePendingPayload());

    expect(order.id).toBe('local-cid-101');
    expect(order.order_no).toBe(0);
    expect(order.payment_status).toBe('partial');
    expect(order.advance_amount).toBe(300);
    expect(order.original_advance).toBe(300);
    expect(order.status).toBe('order_placed');
    expect(order.items[0].subtotal).toBe(1000);
    expect(order._optimistic).toBe(true);
    expect(order._offlinePending).toBe(true);
    expect(order._syncFailed).toBe(false);
  });

  it('clamps advance_amount above preview_total and marks order as paid', () => {
    const order = pendingPayloadToOptimisticOrder(
      makePendingPayload({ advance_amount: 5000, _preview_total: 1080, _failed: true }),
    );

    expect(order.advance_amount).toBe(1080);
    expect(order.payment_status).toBe('paid');
    expect(order._syncFailed).toBe(true);
  });

  it('applies queued update_status, settle_payment (full_cod), and update_order actions optimistically', () => {
    const baseOrder: Order = pendingPayloadToOptimisticOrder(makePendingPayload());

    const actions: PendingOrderAction[] = [
      {
        id: 'act-1',
        type: 'update_status',
        orderId: baseOrder.id,
        status: 'order_confirmed',
        createdAt: '2026-12-20T10:05:00Z',
      },
      {
        id: 'act-2',
        type: 'update_order',
        orderId: baseOrder.id,
        payload: { address: 'Uttara Sector 7, Dhaka', notes: 'Urgent' },
        createdAt: '2026-12-20T10:10:00Z',
      },
      {
        id: 'act-3',
        type: 'settle_payment',
        orderId: baseOrder.id,
        settlement: {
          orderId: baseOrder.id,
          mode: 'full_cod',
          total: 1080,
          originalAdvance: 300,
          codCollected: 780,
          advanceMethod: 'bkash',
          markDelivered: true,
        },
        createdAt: '2026-12-20T12:00:00Z',
      },
    ];

    const [updated] = applyPendingActionsToOrders([baseOrder], actions);

    expect(updated._offlinePending).toBe(true);
    expect(updated.address).toBe('Uttara Sector 7, Dhaka');
    expect(updated.notes).toBe('Urgent');
    expect(updated.status).toBe('order_delivered');
    expect(updated.payment_status).toBe('paid');
    expect(updated.advance_amount).toBe(300);
    expect(updated.cod_collected).toBe(780);
    expect(updated.updated_at).toBe('2026-12-20T12:00:00Z');
  });

  it('handles cancel reason on update_status and clears it when restored to active', () => {
    const baseOrder: Order = pendingPayloadToOptimisticOrder(makePendingPayload());

    const [cancelled] = applyPendingActionsToOrders([baseOrder], [
      {
        id: 'c1',
        type: 'update_status',
        orderId: baseOrder.id,
        status: 'order_cancelled',
        cancelReason: '[কুরিয়ারের আগে] ভুল অর্ডার',
        createdAt: '2026-12-20T11:00:00Z',
      },
    ]);
    expect(cancelled.status).toBe('order_cancelled');
    expect(cancelled.cancel_reason).toBe('[কুরিয়ারের আগে] ভুল অর্ডার');

    const [restored] = applyPendingActionsToOrders([cancelled], [
      {
        id: 'c2',
        type: 'update_status',
        orderId: baseOrder.id,
        status: 'order_confirmed',
        createdAt: '2026-12-20T11:15:00Z',
      },
    ]);
    expect(restored.status).toBe('order_confirmed');
    expect(restored.cancel_reason).toBeNull();
  });

  it('resets payment fields cleanly for unpaid_reset settlement', () => {
    const baseOrder: Order = pendingPayloadToOptimisticOrder(
      makePendingPayload({ advance_amount: 500, _preview_total: 1080 }),
    );
    const [reset] = applyPendingActionsToOrders([baseOrder], [
      {
        id: 'r1',
        type: 'settle_payment',
        orderId: baseOrder.id,
        settlement: {
          orderId: baseOrder.id,
          mode: 'unpaid_reset',
          total: 1080,
          originalAdvance: 500,
          codCollected: 0,
        },
        createdAt: '2026-12-20T12:30:00Z',
      },
    ]);

    expect(reset.advance_amount).toBe(0);
    expect(reset.cod_collected).toBe(0);
    expect(reset.payment_status).toBe('unpaid');
  });
});
