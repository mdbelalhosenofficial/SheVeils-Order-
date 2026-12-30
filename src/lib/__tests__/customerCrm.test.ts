import { describe, expect, it } from 'vitest';
import {
  buildCustomerProfiles,
  buildCustomersCsv,
  classifyCustomerSegment,
  computeCrmSummary,
  filterAndSortCustomers,
} from '../customerCrm';
import type { Order } from '@/types';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: overrides.id || crypto.randomUUID(),
    order_no: overrides.order_no ?? 1,
    source: overrides.source || 'messenger',
    name: overrides.name || 'Buyer',
    phone: overrides.phone || '01711000001',
    phone_norm: overrides.phone_norm,
    address: overrides.address || 'Mirpur 10, Dhaka',
    notes: '',
    receipt_link: '',
    location: overrides.location || 'inside',
    is_exchange: false,
    product_total: overrides.product_total ?? 1000,
    delivery_charge: overrides.delivery_charge ?? 80,
    is_free_delivery: false,
    discount: 0,
    total: overrides.total ?? 1080,
    advance_amount: overrides.advance_amount ?? 0,
    advance_method: 'cod',
    payment_status: overrides.payment_status || 'unpaid',
    status: overrides.status || 'order_delivered',
    cancel_reason: overrides.cancel_reason ?? null,
    created_at: overrides.created_at || '2026-12-10T10:00:00Z',
    updated_at: overrides.updated_at || '2026-12-10T10:00:00Z',
    deleted_at: overrides.deleted_at ?? null,
    items: [],
  };
}

describe('Customer CRM aggregation & segmentation', () => {
  it('merges orders with +880 and 01 formats into one profile and excludes deleted/duplicate orders', () => {
    const orders: Order[] = [
      makeOrder({ id: 'a', phone: '+880 1711-000001', name: 'Amina', total: 2000, payment_status: 'paid', created_at: '2026-12-01T10:00:00Z' }),
      makeOrder({ id: 'a', phone: '01711000001', name: 'Amina', total: 2000, payment_status: 'paid', created_at: '2026-12-01T10:00:00Z' }),
      makeOrder({ id: 'b', phone: '01711000001', name: 'Amina Akter', total: 1800, payment_status: 'paid', created_at: '2026-12-15T10:00:00Z' }),
      makeOrder({ id: 'c', phone: '01711000001', name: 'Amina Akter', total: 1500, deleted_at: '2026-12-16T00:00:00Z' }),
    ];

    const profiles = buildCustomerProfiles(orders, Date.parse('2026-12-20T10:00:00Z'));
    expect(profiles).toHaveLength(1);
    expect(profiles[0].name).toBe('Amina Akter');
    expect(profiles[0].totalOrders).toBe(2);
    expect(profiles[0].deliveredOrders).toBe(2);
    expect(profiles[0].totalSpent).toBe(3800);
    expect(profiles[0].segment).toBe('vip');
    expect(profiles[0].daysSinceLastOrder).toBe(5);
  });

  it('separates pre-courier vs post-courier cancels and flags risky buyers', () => {
    const orders: Order[] = [
      makeOrder({
        id: 'r1',
        phone: '01822000002',
        name: 'Risky Buyer',
        status: 'order_cancelled',
        cancel_reason: '[কুরিয়ারের পর] রিসিভ করেনি',
      }),
      makeOrder({
        id: 'r2',
        phone: '01822000002',
        name: 'Risky Buyer',
        status: 'order_cancelled',
        cancel_reason: '[কুরিয়ারের আগে] ভুল অর্ডার',
      }),
    ];

    const [profile] = buildCustomerProfiles(orders);
    expect(profile.preCourierCancels).toBe(1);
    expect(profile.postCourierCancels).toBe(1);
    expect(profile.totalSpent).toBe(0);
    expect(profile.successRate).toBe(0);
    expect(profile.segment).toBe('risky');
  });

  it('classifies repeat and new tiers cleanly', () => {
    expect(
      classifyCustomerSegment({
        deliveredOrders: 1,
        cancelledOrders: 0,
        postCourierCancels: 0,
        nonCancelledOrders: 1,
        totalOrders: 1,
        totalSpent: 1200,
      }),
    ).toBe('new');

    expect(
      classifyCustomerSegment({
        deliveredOrders: 2,
        cancelledOrders: 0,
        postCourierCancels: 0,
        nonCancelledOrders: 2,
        totalOrders: 2,
        totalSpent: 2400,
      }),
    ).toBe('repeat');
  });

  it('computes summary, filters with Bengali digits, sorts, and builds BOM CSV', () => {
    const profiles = buildCustomerProfiles([
      makeOrder({ id: '1', phone: '01711111111', name: 'Tania', address: 'Sylhet', location: 'outside', total: 6000, status: 'order_delivered', payment_status: 'paid' }),
      makeOrder({ id: '2', phone: '01711111111', name: 'Tania', address: 'Sylhet', location: 'outside', total: 1000, status: 'order_delivered', payment_status: 'paid' }),
      makeOrder({ id: '3', phone: '01999999999', name: 'Sumaiya', address: 'Uttara, Dhaka', total: 1000, status: 'order_delivered', payment_status: 'paid' }),
    ]);

    const summary = computeCrmSummary(profiles);
    expect(summary.totalCustomers).toBe(2);
    expect(summary.vipCount).toBe(1);
    expect(summary.newCount).toBe(1);
    expect(summary.repeatRate).toBe(50);

    const byPhone = filterAndSortCustomers(profiles, { search: '০১৭১১১১' });
    expect(byPhone.map((c) => c.name)).toEqual(['Tania']);

    const csv = buildCustomersCsv(profiles);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Tania');
    expect(csv).toContain('VIP');
  });
});
