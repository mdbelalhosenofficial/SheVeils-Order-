import { describe, expect, it } from 'vitest';
import {
  applyPendingActionsToOrders,
  pendingPayloadToOptimisticOrder,
} from '../offlineQueue';
import { mergeOrdersWithPendingQueue, computeLocalSalesSummary } from '../localAnalytics';
import { filterAndSortOrdersBySearch } from '../orderSearch';
import {
  buildCustomerProfiles,
  computeCrmSummary,
  filterAndSortCustomers,
} from '../customerCrm';
import type { Order, PendingOrderPayload } from '@/types';

describe('Order lifecycle end-to-end flow', () => {
  it('runs offline creation → status/payment updates → search → sales analytics → Customer CRM aggregation', () => {
    // 1. Offline staff creates a new order payload
    const offlinePayload: PendingOrderPayload = {
      client_id: 'e2e-1',
      source: 'messenger',
      name: 'Nusrat Jahan',
      phone: '+880 1711-555666',
      address: 'Mirpur 10, Dhaka',
      notes: 'Leave at reception',
      receipt_link: '',
      location: 'inside',
      is_exchange: false,
      delivery_charge: 80,
      is_free_delivery: false,
      discount: 0,
      advance_amount: 500,
      advance_method: 'bkash',
      items: [
        {
          kind: 'new',
          product_id: 'prod-1',
          name: 'Georgette Hijab',
          short: 'GH',
          variant: 'Sage',
          size: 'Free',
          qty: 2,
          unit_price: 900,
        },
      ],
      _preview_total: 1880,
      _preview_product_total: 1800,
      _created_at: '2026-12-18T08:00:00Z',
      _created_by: 'staff-1',
      _created_by_name: 'Mina',
    };

    // 2. Existing synced orders in cache for same buyer + a risky buyer
    const cachedOrders: Order[] = [
      {
        id: 'ord-existing-1',
        order_no: 201,
        source: 'whatsapp',
        created_by: 'staff-1',
        created_by_name: 'Mina',
        name: 'Nusrat Jahan',
        phone: '01711555666',
        address: 'Mirpur 10, Dhaka',
        notes: '',
        receipt_link: '',
        location: 'inside',
        is_exchange: false,
        product_total: 2000,
        delivery_charge: 80,
        is_free_delivery: false,
        discount: 0,
        total: 2080,
        advance_amount: 2080,
        advance_method: 'bkash',
        payment_status: 'paid',
        status: 'order_delivered',
        cancel_reason: null,
        created_at: '2026-12-10T08:00:00Z',
        updated_at: '2026-12-11T08:00:00Z',
        deleted_at: null,
        items: [],
      },
      {
        id: 'ord-risky-1',
        order_no: 202,
        source: 'messenger',
        created_by: 'staff-1',
        created_by_name: 'Mina',
        name: 'Karim',
        phone: '01899111222',
        address: 'Gazipur',
        notes: '',
        receipt_link: '',
        location: 'outside',
        is_exchange: false,
        product_total: 1500,
        delivery_charge: 120,
        is_free_delivery: false,
        discount: 0,
        total: 1620,
        advance_amount: 0,
        advance_method: 'cod',
        payment_status: 'unpaid',
        status: 'order_cancelled',
        cancel_reason: '[কুরিয়ারের পর] ফোন ধরে না',
        created_at: '2026-12-12T08:00:00Z',
        updated_at: '2026-12-13T08:00:00Z',
        deleted_at: null,
        items: [],
      },
    ];

    // 3. Merge offline order with cache, then apply queued status + full COD settlement
    const optimisticOrder = pendingPayloadToOptimisticOrder(offlinePayload);
    const merged = mergeOrdersWithPendingQueue(
      cachedOrders,
      [offlinePayload],
      'owner-1',
      true,
    );
    expect(merged).toHaveLength(3);

    const updatedOrders = applyPendingActionsToOrders(merged, [
      {
        id: 'a-1',
        type: 'update_status',
        orderId: optimisticOrder.id,
        status: 'order_shipped',
        createdAt: '2026-12-18T10:00:00Z',
      },
      {
        id: 'a-2',
        type: 'settle_payment',
        orderId: optimisticOrder.id,
        settlement: {
          orderId: optimisticOrder.id,
          mode: 'full_cod',
          total: 1880,
          originalAdvance: 500,
          codCollected: 1380,
          markDelivered: true,
        },
        createdAt: '2026-12-19T12:00:00Z',
      },
    ]);

    // 4. Search with Bengali digits finds Nusrat's merged orders
    const searchHits = filterAndSortOrdersBySearch(updatedOrders, '০১৭১১-৫৫৫');
    expect(searchHits).toHaveLength(2);
    expect(searchHits.every((o) => o.name === 'Nusrat Jahan')).toBe(true);

    // 5. Sales analytics accurately sums both delivered orders and excludes post-courier cancel
    const sales = computeLocalSalesSummary({
      orders: updatedOrders,
      pFrom: '2026-12-01T00:00:00Z',
      pTo: '2026-12-31T23:59:59Z',
      userId: 'owner-1',
      isOwner: true,
    });
    expect(sales.totals.total_orders).toBe(2);
    expect(sales.totals.delivered_orders).toBe(2);
    expect(sales.totals.cancelled_orders).toBe(1);
    expect(sales.totals.revenue).toBe(3960); // 2080 + 1880

    // 6. Customer CRM groups phone formats, flags risky buyer, computes LTV & repeat rate
    const profiles = buildCustomerProfiles(updatedOrders, Date.parse('2026-12-20T00:00:00Z'));
    const crmSummary = computeCrmSummary(profiles);

    expect(crmSummary.totalCustomers).toBe(2);
    expect(crmSummary.riskyCount).toBe(1);
    expect(crmSummary.vipCount).toBe(1); // 2 delivered orders, LTV 3960 (>= 3500) -> VIP tier
    expect(crmSummary.totalLtv).toBe(3960);
    expect(crmSummary.repeatRate).toBe(50);

    const riskyOnly = filterAndSortCustomers(profiles, { segment: 'risky' });
    expect(riskyOnly).toHaveLength(1);
    expect(riskyOnly[0].postCourierCancels).toBe(1);
  });
});
