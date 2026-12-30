import { describe, expect, it } from 'vitest';
import {
  buildQuotationText,
  computePaymentStatus,
  filterExpensesByRange,
  fmtBDT,
  fmtBnDigits,
  getDueAmount,
  getExchangeBreakdown,
  getItemSubtotal,
  getPaidAmount,
  getPaymentBreakdown,
} from '../format';

describe('payment calculations', () => {
  it('handles unpaid orders', () => {
    const res = getPaymentBreakdown({
      total: 1500,
      advance_amount: 0,
      payment_status: 'unpaid',
    });
    expect(res).toEqual({
      grandTotal: 1500,
      advancePaid: 0,
      codCollected: 0,
      totalPaid: 0,
      dueAmount: 1500,
    });
    expect(getPaidAmount({ total: 1500, advance_amount: 0, payment_status: 'unpaid' })).toBe(0);
    expect(getDueAmount({ total: 1500, advance_amount: 0, payment_status: 'unpaid' })).toBe(1500);
  });

  it('handles paid orders with advance + remaining COD', () => {
    const res = getPaymentBreakdown({
      total: 2000,
      advance_amount: 500,
      payment_status: 'paid',
    });
    expect(res.advancePaid).toBe(500);
    expect(res.codCollected).toBe(1500);
    expect(res.totalPaid).toBe(2000);
    expect(res.dueAmount).toBe(0);
  });

  it('prefers original_advance over advance_amount when present', () => {
    const res = getPaymentBreakdown({
      total: 1800,
      advance_amount: 1800,
      original_advance: 300,
      payment_status: 'paid',
    });
    expect(res.advancePaid).toBe(300);
    expect(res.codCollected).toBe(1500);
  });

  it('clamps partial advance + cod safely without negative due', () => {
    const res = getPaymentBreakdown({
      total: 1000,
      advance_amount: 600,
      cod_collected: 700,
      payment_status: 'partial',
    });
    expect(res.codCollected).toBe(700);
    expect(res.advancePaid).toBe(300);
    expect(res.totalPaid).toBe(1000);
    expect(res.dueAmount).toBe(0);
  });

  it('handles normal partial payment', () => {
    const res = getPaymentBreakdown({
      total: 1200,
      advance_amount: 200,
      cod_collected: 300,
      payment_status: 'partial',
    });
    expect(res.totalPaid).toBe(500);
    expect(res.dueAmount).toBe(700);
  });

  it('computes payment status correctly', () => {
    expect(computePaymentStatus(0, 0)).toBe('paid');
    expect(computePaymentStatus(1000, 0)).toBe('unpaid');
    expect(computePaymentStatus(1000, 250)).toBe('partial');
    expect(computePaymentStatus(1000, 1000)).toBe('paid');
    expect(computePaymentStatus(1000, 1500)).toBe('paid');
    expect(computePaymentStatus(1000, -100)).toBe('unpaid');
  });
});

describe('exchange & item helpers', () => {
  it('computes exchange price difference without going negative', () => {
    const up = getExchangeBreakdown([
      { kind: 'new', name: 'A', short: 'A', variant: '', size: 'M', qty: 1, unit_price: 1500, subtotal: 1500 },
      { kind: 'return', name: 'B', short: 'B', variant: '', size: 'S', qty: 1, unit_price: 1000, subtotal: 1000 },
    ]);
    expect(up).toEqual({ sendTotal: 1500, returnTotal: 1000, difference: 500 });

    const down = getExchangeBreakdown([
      { kind: 'new', name: 'A', short: 'A', variant: '', size: 'M', qty: 1, unit_price: 800, subtotal: 800 },
      { kind: 'return', name: 'B', short: 'B', variant: '', size: 'S', qty: 1, unit_price: 1200, subtotal: 1200 },
    ]);
    expect(down.difference).toBe(0);
  });

  it('falls back to unit_price * qty when subtotal is 0', () => {
    expect(getItemSubtotal({ qty: 3, unit_price: 450, subtotal: 0 })).toBe(1350);
    expect(getItemSubtotal({ qty: 3, unit_price: 450, subtotal: 1200 })).toBe(1200);
  });
});

describe('formatting & expense range filtering', () => {
  it('formats Bengali digits and BDT', () => {
    expect(fmtBDT(1250)).toContain('1,250');
    expect(fmtBnDigits(1250, true)).toBe('৳১২৫০');
    expect(fmtBnDigits(1250, false)).toBe('৳1250');
  });

  it('filters expenses inclusively in Dhaka timezone', () => {
    const entries = [
      { id: '1', date: '2026-12-01', category: 'ads' as const, amount: 500, note: '', created_at: '' },
      { id: '2', date: '2026-12-10', category: 'salary' as const, amount: 1000, note: '', created_at: '' },
      { id: '3', date: '2026-12-20', category: 'other' as const, amount: 200, note: '', created_at: '' },
    ];
    const filtered = filterExpensesByRange(entries, '2026-12-05T00:00:00+06:00', '2026-12-15T23:59:59+06:00');
    expect(filtered.map((e) => e.id)).toEqual(['2']);
  });
});

describe('buildQuotationText smart grouping', () => {
  const deliveryConfig = { inside: 80, outside: 120 };

  it('produces the exact short direct price reply format for simple items', () => {
    const msg = buildQuotationText({
      items: [{ name: 'নিকাব', qty: 2, subtotal: 500 }],
      location: 'outside',
      deliveryConfig,
      deliveryCharge: 120,
      isFreeDelivery: false,
      discount: 0,
      advance: 0,
      lang: 'bn',
    });

    expect(msg).toBe(
      'ম্যাম, ২টি নিকাব ৳৫০০\n\nডেলিভারি চার্জ (ঢাকা সিটির বাইরে): ৳১২০\n\nমোট ৳৬২০- হবে ম্যাম।',
    );
  });

  it('groups multiple sizes of the same product without repeating the product name', () => {
    const msg = buildQuotationText({
      items: [
        { name: 'Abaya Classic', variant: 'Black', size: '50', qty: 1, subtotal: 1500 },
        { name: 'Abaya Classic', variant: 'Black', size: '52', qty: 2, subtotal: 3000 },
        { name: 'Abaya Classic', variant: 'Black', size: '54', qty: 1, subtotal: 1500 },
      ],
      location: 'outside',
      deliveryConfig,
      deliveryCharge: 120,
      isFreeDelivery: false,
      discount: 200,
      advance: 500,
      lang: 'bn',
    });

    const occurrences = msg.match(/Abaya Classic/g) || [];
    expect(occurrences).toHaveLength(1);
    expect(msg).toContain('ম্যাম, ৪টি Abaya Classic (Black, 50", 52"×2, 54") ৳৬,০০০');
    expect(msg).toContain('ডেলিভারি চার্জ (ঢাকা সিটির বাইরে): ৳১২০');
    expect(msg).toContain('ডিসকাউন্ট: −৳২০০');
    expect(msg).toContain('মোট ৳৬,১২০ হতো, তবে ৳২০০ ডিসকাউন্ট হওয়ায় ৳৫,৯২০- হবে ম্যাম।');
    expect(msg).toContain('অগ্রিম ৳৫০০, বাকি ৳৫,৪২০ ডেলিভারিতে।');
  });

  it('groups multiple variants and sizes under a single product name', () => {
    const msg = buildQuotationText({
      items: [
        { name: 'Kaftan Set', variant: 'Black', size: '52', qty: 1, subtotal: 1200 },
        { name: 'Kaftan Set', variant: 'Black', size: '54', qty: 1, subtotal: 1200 },
        { name: 'Kaftan Set', variant: 'Maroon', size: '56', qty: 2, subtotal: 2400 },
      ],
      location: 'inside',
      deliveryConfig,
      deliveryCharge: 80,
      isFreeDelivery: true,
      discount: 0,
      advance: 0,
      lang: 'en',
    });

    const occurrences = msg.match(/Kaftan Set/g) || [];
    expect(occurrences).toHaveLength(1);
    expect(msg).toContain("Ma'am, 4 pcs Kaftan Set (Black: 52\", 54\" | Maroon: 56\"×2) ৳4,800");
    expect(msg).toContain('Delivery Charge (Inside Dhaka City): ৳80 (Free)');
    expect(msg).toContain("Total was ৳4,880, with free delivery it's only ৳4,800, Ma'am.");
    expect(msg).not.toContain('Discount');
  });

  it('matches exact Bengali free-delivery wording and supports আপু honorific', () => {
    const mamMsg = buildQuotationText({
      items: [{ name: 'Premium Saudi Niqab', qty: 1, subtotal: 250 }],
      location: 'inside',
      deliveryConfig,
      deliveryCharge: 80,
      isFreeDelivery: true,
      discount: 0,
      advance: 0,
      lang: 'bn',
    });

    expect(mamMsg).toBe(
      'ম্যাম, ১টি Premium Saudi Niqab ৳২৫০\n\nডেলিভারি চার্জ (ঢাকা সিটির ভিতরে): ৳৮০ (ফ্রি)\n\nমোট ৳৩৩০ হতো, তবে ডেলিভারি চার্জ ফ্রি হওয়ায় ৳২৫০- হবে ম্যাম।',
    );

    const apuMsg = buildQuotationText({
      items: [{ name: 'Premium Saudi Niqab', qty: 1, subtotal: 250 }],
      location: 'inside',
      deliveryConfig,
      deliveryCharge: 80,
      isFreeDelivery: true,
      discount: 0,
      advance: 0,
      lang: 'bn',
      honorific: 'আপু',
    });

    expect(apuMsg).toBe(
      'আপু, ১টি Premium Saudi Niqab ৳২৫০\n\nডেলিভারি চার্জ (ঢাকা সিটির ভিতরে): ৳৮০ (ফ্রি)\n\nমোট ৳৩৩০ হতো, তবে ডেলিভারি চার্জ ফ্রি হওয়ায় ৳২৫০- হবে আপু।',
    );

    const withDisc = buildQuotationText({
      items: [{ name: 'নিকাব', qty: 2, subtotal: 500 }],
      location: 'outside',
      deliveryConfig,
      deliveryCharge: 120,
      isFreeDelivery: true,
      discount: 100,
      advance: 0,
      lang: 'bn',
    });

    expect(withDisc).toContain(
      'মোট ৳৬২০ হতো, তবে ডেলিভারি চার্জ ফ্রি ও ৳১০০ ডিসকাউন্ট হওয়ায় ৳৪০০- হবে ম্যাম।',
    );
  });

  it('merges duplicate same-product same-size rows and handles legacy items without sizes', () => {
    const msg = buildQuotationText({
      items: [
        { name: 'Hijab', size: 'Free', qty: 1, subtotal: 400 },
        { name: 'Hijab', size: 'Free', qty: 2, subtotal: 800 },
        { name: 'Niqab', qty: 2, subtotal: 500 },
      ],
      location: 'inside',
      deliveryConfig,
      deliveryCharge: 80,
      isFreeDelivery: false,
      discount: 0,
      advance: 0,
      lang: 'en',
    });

    expect(msg).toContain("Ma'am, 3 pcs Hijab (Free×3) ৳1,200");
    expect(msg).toContain('\n2 pcs Niqab ৳500');
  });

  it('separates exchange send and return lines concisely with grouped sizes', () => {
    const msg = buildQuotationText({
      items: [
        { name: 'Abaya Pro', variant: 'Navy', size: '54', qty: 1, subtotal: 2000, kind: 'new' },
        { name: 'Abaya Pro', variant: 'Navy', size: '56', qty: 1, subtotal: 2000, kind: 'new' },
        { name: 'Abaya Pro', variant: 'Navy', size: '52', qty: 1, subtotal: 1800, kind: 'return' },
      ],
      location: 'outside',
      deliveryConfig,
      deliveryCharge: 120,
      isFreeDelivery: false,
      discount: 0,
      advance: 0,
      isExchange: true,
      lang: 'bn',
    });

    expect(msg).toContain('ম্যাম, ২টি Abaya Pro (Navy, 54", 56") ৳৪,০০০');
    expect(msg).toContain('ফেরত: ১টি Abaya Pro (Navy, 52") ৳১,৮০০');
    expect(msg).toContain('মূল্যের পার্থক্য: ৳২,২০০');
    expect(msg).toContain('মোট ৳২,৩২০- হবে ম্যাম।');
  });

  it('clamps oversized discounts so quote math never looks contradictory', () => {
    const msg = buildQuotationText({
      items: [{ name: 'নিকাব', qty: 2, subtotal: 500 }],
      location: 'outside',
      deliveryConfig,
      deliveryCharge: 120,
      isFreeDelivery: false,
      discount: 1000,
      advance: 0,
      lang: 'bn',
    });

    expect(msg).toContain('ডিসকাউন্ট: −৳৬২০');
    expect(msg).toContain('মোট ৳৬২০ হতো, তবে ৳৬২০ ডিসকাউন্ট হওয়ায় ৳০- হবে ম্যাম।');
  });
});
