import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CLOSING_SECTIONS,
  buildMonthlyClosingData,
  buildMonthlyClosingPrintHtml,
  getMonthRangeDhaka,
  getPreviousMonthKey,
} from '../monthlyClosingReport';
import type { CompanySettings, Order, Product, ProductCost, StaffMember } from '@/types';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: overrides.id || 'ord-1',
    order_no: overrides.order_no ?? 101,
    source: overrides.source || 'facebook',
    created_by: overrides.created_by ?? 'staff-1',
    created_by_name: overrides.created_by_name ?? 'Nadia',
    name: overrides.name || 'Ayesha',
    phone: overrides.phone || '01711111111',
    address: overrides.address || 'Mirpur, Dhaka',
    notes: overrides.notes || '',
    receipt_link: '',
    location: overrides.location || 'inside',
    is_exchange: false,
    product_total: overrides.product_total ?? 1000,
    delivery_charge: overrides.delivery_charge ?? 60,
    is_free_delivery: false,
    discount: 0,
    total: overrides.total ?? 1060,
    advance_amount: overrides.advance_amount ?? 200,
    advance_method: 'bkash',
    payment_status: overrides.payment_status || 'partial',
    status: overrides.status || 'order_delivered',
    _wasShipped: overrides._wasShipped,
    created_at: overrides.created_at || '2026-03-10T06:00:00.000Z',
    updated_at: overrides.updated_at || '2026-03-10T06:00:00.000Z',
    items: overrides.items || [
      {
        kind: 'new',
        product_id: 'p1',
        name: 'Kaftan Set',
        short: 'KFT-1',
        variant: 'Black',
        size: '52',
        qty: 2,
        unit_price: 500,
        subtotal: 1000,
      },
    ],
  };
}

const company: CompanySettings = {
  name: 'SheVeils',
  phone: '+8801329205695',
  address: 'Dhaka',
};

const products: Product[] = [
  { id: 'p1', name: 'Kaftan Set', short: 'KFT-1', price: 500, variants: ['Black'], sort: 1, active: true },
  { id: 'p2', name: 'Abaya Classic', short: 'ABY-2', price: 1500, variants: ['Maroon'], sort: 2, active: true },
];

const costs: ProductCost[] = [
  { product_id: 'p1', cost: 300 },
  { product_id: 'p2', cost: 900 },
];

const staffList: StaffMember[] = [
  { id: 'staff-1', name: 'Nadia' },
  { id: 'staff-2', name: 'Tania' },
];

describe('monthlyClosingReport', () => {
  it('rolls over January to previous year December cleanly', () => {
    expect(getPreviousMonthKey('2026-01')).toBe('2025-12');
    expect(getPreviousMonthKey('2026-03')).toBe('2026-02');
    const mar = getMonthRangeDhaka('2026-03');
    expect(mar.labelEn).toBe('March 2026');
    expect(mar.endMs).toBeGreaterThan(mar.startMs);
  });

  it('aggregates MoM comparisons, staff sales, inventory sheet, districts, and risky customers', () => {
    const curOrders: Order[] = [
      makeOrder({
        id: 'c1',
        order_no: 201,
        created_by: 'staff-1',
        created_by_name: 'Nadia',
        name: 'Ayesha',
        phone: '01711111111',
        address: 'Uttara, Dhaka',
        location: 'inside',
        total: 1060,
        status: 'order_delivered',
        created_at: '2026-03-05T08:00:00.000Z',
      }),
      makeOrder({
        id: 'c2',
        order_no: 202,
        created_by: 'staff-2',
        created_by_name: 'Tania',
        name: 'Rima',
        phone: '01822222222',
        address: 'GEC, Chattogram',
        location: 'outside',
        total: 1620,
        status: 'order_cancelled',
        _wasShipped: true,
        created_at: '2026-03-12T08:00:00.000Z',
        items: [
          {
            kind: 'new',
            product_id: 'p2',
            name: 'Abaya Classic',
            short: 'ABY-2',
            variant: 'Maroon',
            size: '54',
            qty: 1,
            unit_price: 1500,
            subtotal: 1500,
          },
        ],
      }),
    ];

    const prevOrders: Order[] = [
      makeOrder({
        id: 'p1-ord',
        order_no: 150,
        created_by: 'staff-1',
        created_by_name: 'Nadia',
        name: 'Ayesha',
        phone: '01711111111',
        total: 560,
        status: 'order_delivered',
        created_at: '2026-02-15T08:00:00.000Z',
        items: [
          {
            kind: 'new',
            product_id: 'p1',
            name: 'Kaftan Set',
            short: 'KFT-1',
            variant: 'Black',
            size: '52',
            qty: 1,
            unit_price: 500,
            subtotal: 500,
          },
        ],
      }),
    ];

    const data = buildMonthlyClosingData({
      monthKey: '2026-03',
      currentMonthOrders: curOrders,
      prevMonthOrders: prevOrders,
      allOrdersForHistory: [...prevOrders, ...curOrders],
      products,
      productCosts: costs,
      staffList,
      customerNotes: {
        'p:01822222222': {
          note: 'অ্যাডভান্স ছাড়া পাঠাবেন না',
          tags: ['advance_required'],
          updatedAt: '2026-03-12T10:00:00.000Z',
        },
      },
      canViewProfit: true,
      canViewTeamSales: true,
      maskPhone: false,
    });

    expect(data.summary.orders.current).toBe(2);
    expect(data.summary.orders.previous).toBe(1);
    expect(data.summary.revenue.current).toBe(1060);
    expect(data.summary.revenue.previous).toBe(560);
    expect(data.summary.postCourierCancels.current).toBe(1);
    expect(data.staffRows.length).toBe(2);
    // Active 0-sale catalog item (Abaya Classic, since c2 was cancelled) is still present for physical stock counting
    expect(data.productRows.find((r) => r.code === 'ABY-2')?.soldQty).toBe(0);
    expect(data.productRows.find((r) => r.code === 'KFT-1')?.soldQty).toBe(2);
    expect(data.districtRows.some((d) => d.districtEn === 'Chattogram')).toBe(true);
    expect(data.riskyCustomers.some((c) => c.name === 'Rima')).toBe(true);
    expect(data.monthlyCustomers.length).toBe(2);

    const html = buildMonthlyClosingPrintHtml({
      data,
      company,
      lang: 'bn',
      sections: DEFAULT_CLOSING_SECTIONS,
      separatePages: true,
    });
    expect(html).toContain('মাসিক ক্লোজিং');
    expect(html).toContain('হাতে গোনা স্টক');
    expect(html).toContain('মালিকের অনুমোদন');
    expect(html).toContain('Rima');
    expect(html).toContain('page-break');
  });

  it('respects maskPhone and individual staff handout mode', () => {
    const curOrders = [
      makeOrder({ id: 'a1', created_by: 'staff-1', created_by_name: 'Nadia', phone: '01711111111' }),
      makeOrder({ id: 'a2', created_by: 'staff-2', created_by_name: 'Tania', phone: '01899999999' }),
    ];
    const data = buildMonthlyClosingData({
      monthKey: '2026-03',
      currentMonthOrders: curOrders,
      prevMonthOrders: [],
      products,
      productCosts: costs,
      staffList,
      customerNotes: {},
      focusedStaffId: 'staff-1',
      canViewProfit: false,
      canViewTeamSales: true,
      maskPhone: true,
    });
    expect(data.focusedStaffName).toBe('Nadia');
    expect(data.focusedStaffOrders.length).toBe(1);
    expect(data.monthlyCustomers[0].phone).not.toBe('01711111111');
  });
});
