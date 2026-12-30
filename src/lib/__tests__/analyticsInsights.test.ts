import { describe, expect, it } from 'vitest';
import {
  calcDeltaPct,
  computeDistrictReturnRates,
  computePeriodGrowth,
  computeProductNetProfitRanking,
  getPreviousPeriodRange,
} from '../analyticsInsights';
import type { Order, ProductCost } from '@/types';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: overrides.id || 'o1',
    order_no: overrides.order_no || 1,
    source: overrides.source || 'fb',
    name: overrides.name || 'Test',
    phone: overrides.phone || '01700000000',
    address: overrides.address || 'Mirpur, Dhaka',
    location: overrides.location || 'inside',
    product_total: overrides.product_total ?? 1000,
    delivery_charge: overrides.delivery_charge ?? 60,
    is_free_delivery: false,
    total: overrides.total ?? 1060,
    advance_amount: 0,
    advance_method: '',
    payment_status: 'unpaid',
    status: overrides.status || 'order_delivered',
    notes: '',
    created_at: overrides.created_at || '2026-12-10T10:00:00.000Z',
    items: overrides.items || [],
    ...overrides,
  } as Order;
}

describe('analyticsInsights', () => {
  it('computes equal-length previous period range', () => {
    const res = getPreviousPeriodRange(
      '2026-12-10T00:00:00.000Z',
      '2026-12-16T23:59:59.999Z',
    );
    expect(res).not.toBeNull();
    expect(Date.parse(res!.prevTo)).toBe(Date.parse('2026-12-09T23:59:59.999Z'));
  });

  it('calculates delta percentages safely', () => {
    expect(calcDeltaPct(150, 100)).toBe(50);
    expect(calcDeltaPct(50, 100)).toBe(-50);
    expect(calcDeltaPct(0, 0)).toBe(0);
    expect(calcDeltaPct(100, 0)).toBeNull();
  });

  it('computes period growth summary', () => {
    const growth = computePeriodGrowth(
      { revenue: 12000, orders: 12, delivered: 9, cancelled: 3, netProfit: 4000 },
      { revenue: 10000, orders: 10, delivered: 6, cancelled: 4, netProfit: 3200 },
    );
    expect(growth.revenue.deltaPct).toBe(20);
    expect(growth.orders.deltaPct).toBe(20);
    expect(growth.deliveryRate.deltaPct).toBe(15); // 75% - 60%
    expect(growth.netProfit?.deltaPct).toBe(25);
  });

  it('ranks district return rates descending', () => {
    const orders = [
      makeOrder({ id: '1', address: 'Agrabad, Chattogram', location: 'outside', status: 'order_returned', total: 1500 }),
      makeOrder({ id: '2', address: 'Nasirabad, Chattogram', location: 'outside', status: 'order_delivered', total: 1500 }),
      makeOrder({ id: '3', address: 'Mirpur, Dhaka', location: 'inside', status: 'order_cancelled', total: 1000 }),
      makeOrder({ id: '4', address: 'Dhanmondi, Dhaka', location: 'inside', status: 'order_delivered', total: 1000 }),
      makeOrder({ id: '5', address: 'Uttara, Dhaka', location: 'inside', status: 'order_delivered', total: 1000 }),
      makeOrder({ id: '6', address: 'Banani, Dhaka', location: 'inside', status: 'order_delivered', total: 1000 }),
    ];
    const stats = computeDistrictReturnRates(orders, 1);
    expect(stats[0].district).toBe('Chattogram');
    expect(stats[0].returnRatePct).toBe(50);
    expect(stats[1].district).toBe('Dhaka');
    expect(stats[1].returnRatePct).toBe(25);
  });

  it('ranks products by net profit excluding cancelled/returned orders', () => {
    const costs: ProductCost[] = [
      { product_id: 'p1', cost: 400 },
      { product_id: 'p2', cost: 800 },
    ];
    const orders = [
      makeOrder({
        id: '1',
        status: 'order_delivered',
        items: [
          { kind: 'new', product_id: 'p1', name: 'Hijab A', short: 'HA', variant: '', size: 'Free', qty: 3, unit_price: 1000, subtotal: 3000 },
          { kind: 'new', product_id: 'p2', name: 'Abaya B', short: 'AB', variant: '', size: '54', qty: 1, unit_price: 1200, subtotal: 1200 },
        ],
      }),
      makeOrder({
        id: '2',
        status: 'order_cancelled',
        items: [
          { kind: 'new', product_id: 'p2', name: 'Abaya B', short: 'AB', variant: '', size: '54', qty: 5, unit_price: 1200, subtotal: 6000 },
        ],
      }),
    ];
    const ranking = computeProductNetProfitRanking(orders, costs);
    expect(ranking[0].name).toBe('Hijab A');
    expect(ranking[0].netProfit).toBe(1800); // 3000 - 1200
    expect(ranking[0].marginPct).toBe(60);
    expect(ranking[1].name).toBe('Abaya B');
    expect(ranking[1].netProfit).toBe(400); // cancelled excluded
  });
});
