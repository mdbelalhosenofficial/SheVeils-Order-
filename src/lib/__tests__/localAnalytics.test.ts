import { describe, expect, it } from 'vitest';
import {
  computeLocalProfitSummary,
  computeLocalSalesSummary,
  computeProratedWages,
} from '../localAnalytics';
import type { AppSettings, Order, OwnerSettings, ProductCost } from '@/types';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: overrides.id || crypto.randomUUID(),
    order_no: overrides.order_no ?? 1,
    source: overrides.source || 'messenger',
    created_by: overrides.created_by ?? 'staff-1',
    created_by_name: overrides.created_by_name ?? 'Rina',
    name: overrides.name || 'Buyer',
    phone: overrides.phone || '01711000001',
    address: overrides.address || 'Mirpur 10, Dhaka',
    notes: '',
    receipt_link: '',
    location: overrides.location || 'inside',
    is_exchange: false,
    product_total: overrides.product_total ?? 1000,
    delivery_charge: overrides.delivery_charge ?? 80,
    is_free_delivery: false,
    discount: overrides.discount ?? 0,
    total: overrides.total ?? 1080,
    advance_amount: overrides.advance_amount ?? 0,
    original_advance: overrides.original_advance,
    cod_collected: overrides.cod_collected,
    advance_method: overrides.advance_method || 'bkash',
    payment_status: overrides.payment_status || 'unpaid',
    status: overrides.status || 'order_delivered',
    cancel_reason: overrides.cancel_reason ?? null,
    created_at: overrides.created_at || '2026-12-10T06:00:00Z',
    updated_at: overrides.updated_at || '2026-12-10T06:00:00Z',
    deleted_at: overrides.deleted_at ?? null,
    items: overrides.items || [
      {
        kind: 'new',
        product_id: 'prod-a',
        name: 'Silk Hijab',
        short: 'SH',
        variant: 'Black',
        size: 'Free',
        qty: 1,
        unit_price: 1000,
        subtotal: 1000,
      },
    ],
  };
}

describe('computeLocalSalesSummary', () => {
  it('calculates active revenue, partly delivered revenue, advances, dues, and excludes cancelled/returned', () => {
    const orders: Order[] = [
      // Fully delivered inside Dhaka (total 1080, adv 500 -> due 580)
      makeOrder({
        id: 'o1',
        status: 'order_delivered',
        location: 'inside',
        total: 1080,
        advance_amount: 500,
        payment_status: 'partial',
        created_at: '2026-12-10T06:00:00Z',
      }),
      // Partly delivered outside Dhaka (total 2000, paid 900 -> counts only 900 revenue, 0 due)
      makeOrder({
        id: 'o2',
        status: 'partly_delivered',
        location: 'outside',
        total: 2000,
        advance_amount: 900,
        payment_status: 'partial',
        created_at: '2026-12-10T08:00:00Z',
      }),
      // Cancelled order (excluded from revenue, tracked in cancelled_amount)
      makeOrder({
        id: 'o3',
        status: 'order_cancelled',
        total: 1500,
        created_at: '2026-12-11T05:00:00Z',
      }),
      // Returned order (excluded from revenue, tracked in returned_amount)
      makeOrder({
        id: 'o4',
        status: 'order_returned',
        total: 1200,
        created_at: '2026-12-11T07:00:00Z',
      }),
      // Soft-deleted order (ignored completely)
      makeOrder({
        id: 'o5',
        status: 'order_delivered',
        total: 5000,
        deleted_at: '2026-12-11T09:00:00Z',
      }),
    ];

    const summary = computeLocalSalesSummary({
      orders,
      pFrom: '2026-12-10T00:00:00Z',
      pTo: '2026-12-12T23:59:59Z',
      userId: 'owner-1',
      isOwner: true,
    });

    expect(summary.totals.total_orders).toBe(2);
    expect(summary.totals.delivered_orders).toBe(1);
    expect(summary.totals.partly_delivered_orders).toBe(1);
    expect(summary.totals.cancelled_orders).toBe(1);
    expect(summary.totals.cancelled_amount).toBe(1500);
    expect(summary.totals.returned_orders).toBe(1);
    expect(summary.totals.returned_amount).toBe(1200);
    expect(summary.totals.revenue).toBe(1980); // 1080 + 900
    expect(summary.totals.advance_collected).toBe(1400); // 500 + 900
    expect(summary.totals.outstanding_due).toBe(580); // 580 + 0 (partly_delivered clears due)
    expect(summary.totals.inside_count).toBe(1);
    expect(summary.totals.outside_count).toBe(1);
    expect(summary.by_product).toHaveLength(1);
    expect(summary.by_product[0].total_qty).toBe(2);
    expect(summary.daily_series).toHaveLength(2);
  });

  it('scopes non-owner view to only their own orders when canViewAllOrders is false', () => {
    const orders: Order[] = [
      makeOrder({ id: 'a1', created_by: 'staff-1', total: 1000 }),
      makeOrder({ id: 'a2', created_by: 'staff-2', total: 2000 }),
    ];

    const summary = computeLocalSalesSummary({
      orders,
      pFrom: null,
      pTo: null,
      userId: 'staff-1',
      isOwner: false,
      canViewAllOrders: false,
    });

    expect(summary.totals.total_orders).toBe(1);
    expect(summary.totals.revenue).toBe(1000);
  });
});

describe('computeProratedWages', () => {
  it('prorates monthly wages accurately across a 31-day month', () => {
    // Dec 2026 has 31 days; 10 days of 31000 BDT = 10000 BDT
    const wage = computeProratedWages(
      [{ monthly: 31000 }],
      '2026-12-01',
      '2026-12-10',
    );
    expect(wage).toBe(10000);
  });
});

describe('computeLocalProfitSummary', () => {
  it('accounts for COGS, partial delivery COGS ratio, courier on returned vs cancelled, ads, wages, and custom expenses', () => {
    const productCosts: ProductCost[] = [
      { product_id: 'prod-a', cost: 400 },
    ];
    const settings: AppSettings = {
      id: 1,
      delivery: { inside: 80, outside: 120 },
      company: { name: 'SheVeils', address: 'Dhaka', phone: '' },
      team_sales_visible: false,
    };
    const ownerSettings: OwnerSettings = {
      id: 1,
      expense: {
        adDailyUsd: 10,
        usdRate: 120, // 1200 BDT/day -> 2400 for 2 days
        wages: [{ id: 'w1', name: 'Staff', monthly: 3100 }], // 100/day -> 200 for 2 days
        entries: [
          {
            id: 'e1',
            date: '2026-12-10',
            category: 'packaging',
            amount: 300,
            note: 'Packaging',
            created_at: '2026-12-10T08:00:00Z',
          },
          {
            id: 'e2',
            date: '2026-12-25',
            category: 'other',
            amount: 999,
            note: 'Out of range',
            created_at: '2026-12-25T08:00:00Z',
          },
        ],
      },
    };

    const orders: Order[] = [
      // Delivered inside Dhaka: rev 1000, cogs 400, courier 80
      makeOrder({
        id: 'p1',
        status: 'order_delivered',
        location: 'inside',
        total: 1000,
        created_at: '2026-12-10T06:00:00Z',
        items: [{ kind: 'new', product_id: 'prod-a', name: 'Hijab', short: 'H', variant: '', size: '', qty: 1, unit_price: 1000, subtotal: 1000 }],
      }),
      // Partly delivered outside Dhaka: total 2000, paid 1000 (50% ratio) -> rev 1000, cogs 400 (50% of 800), courier 120
      makeOrder({
        id: 'p2',
        status: 'partly_delivered',
        location: 'outside',
        total: 2000,
        advance_amount: 1000,
        payment_status: 'partial',
        created_at: '2026-12-11T06:00:00Z',
        items: [{ kind: 'new', product_id: 'prod-a', name: 'Hijab', short: 'H', variant: '', size: '', qty: 2, unit_price: 1000, subtotal: 2000 }],
      }),
      // Returned outside Dhaka: rev 0, cogs 0, still incurs courier 120
      makeOrder({
        id: 'p3',
        status: 'order_returned',
        location: 'outside',
        total: 1200,
        created_at: '2026-12-11T09:00:00Z',
      }),
      // Cancelled order: completely excluded (0 rev, 0 cogs, 0 courier)
      makeOrder({
        id: 'p4',
        status: 'order_cancelled',
        location: 'inside',
        total: 1500,
        created_at: '2026-12-10T09:00:00Z',
      }),
    ];

    const profit = computeLocalProfitSummary({
      orders,
      pFrom: '2026-12-10T00:00:00Z',
      pTo: '2026-12-11T17:00:00Z', // 2026-12-10 to 2026-12-11 in Dhaka (+6)
      userId: 'owner-1',
      isOwner: true,
      ownerSettings,
      settings,
      productCosts,
    });

    expect(profit.period_days).toBe(2);
    expect(profit.revenue).toBe(2000);
    expect(profit.cogs).toBe(800);
    expect(profit.courier_cost).toBe(320); // 80 + 120 + 120
    expect(profit.ad_cost).toBe(2400); // 10 * 120 * 2
    expect(profit.wage_cost).toBe(200); // (3100 * 2) / 31
    expect(profit.operating_cost).toBe(2900); // 2400 + 200 + 300
    expect(profit.net_income).toBe(880); // 2000 - 800 - 320
    expect(profit.total_expense).toBe(4020); // 800 + 320 + 2900
    expect(profit.net_profit).toBe(-2020); // 2000 - 4020
    expect(profit.daily_series).toHaveLength(2);
  });
});
