import { describe, expect, it } from 'vitest';
import {
  filterAndSortOrdersBySearch,
  normalizeBdPhoneFragment,
  normalizeSearchInput,
  parseOrderSearch,
  sanitizePostgrestToken,
} from '../orderSearch';
import type { Order } from '@/types';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: overrides.id || 'o1',
    order_no: overrides.order_no ?? 100,
    source: 'messenger',
    name: 'Test Buyer',
    phone: '01711000000',
    phone_norm: '01711000000',
    address: 'Mirpur 10, Dhaka',
    notes: '',
    receipt_link: '',
    location: 'inside',
    is_exchange: false,
    product_total: 1000,
    delivery_charge: 80,
    is_free_delivery: false,
    discount: 0,
    total: 1080,
    advance_amount: 0,
    advance_method: 'cod',
    payment_status: 'unpaid',
    status: 'order_confirmed',
    created_at: '2026-12-20T10:00:00Z',
    updated_at: '2026-12-20T10:00:00Z',
    items: [],
    ...overrides,
  };
}

describe('search normalization & parsing', () => {
  it('converts Bengali digits and canonicalizes Unicode forms', () => {
    expect(normalizeSearchInput('#১০৫')).toBe('#105');
    expect(normalizeSearchInput('বা\u09AF\u09BCের')).toBe('বা\u09DFের');
    expect(normalizeBdPhoneFragment('+880 1712-345678')).toBe('01712345678');
    expect(sanitizePostgrestToken('a,b(c)*%\\d')).toBe('abcd');
  });

  it('classifies search query kinds accurately', () => {
    expect(parseOrderSearch('')).toEqual({ kind: 'empty' });
    expect(parseOrderSearch('#105')).toEqual({ kind: 'order_no', orderNo: 105, raw: '#105' });
    expect(parseOrderSearch('#১০৫')).toEqual({ kind: 'order_no', orderNo: 105, raw: '#105' });
    expect(parseOrderSearch('+8801712345678').kind).toBe('phone');
    expect(parseOrderSearch('105').kind).toBe('digits');
    expect(parseOrderSearch('Rahima Mirpur').kind).toBe('text');
  });
});

describe('strict order search filtering & ranking', () => {
  const sample: Order[] = [
    makeOrder({ id: 'exact', order_no: 105, name: 'Nusrat Jahan', phone: '01812000111', phone_norm: '01812000111' }),
    makeOrder({ id: 'noise', order_no: 250, name: 'Salima Khatun', phone: '01711105999', phone_norm: '01711105999' }),
    makeOrder({ id: 'ali', order_no: 251, name: 'Ali Hossain', address: 'Uttara, Dhaka', phone: '01911222333', phone_norm: '01911222333' }),
    makeOrder({
      id: 'quality',
      order_no: 252,
      name: 'Farhana Akter',
      address: 'Chattogram',
      items: [
        { kind: 'new', name: 'Quality Niqab', short: 'QN', variant: 'Black', size: '52', qty: 1, unit_price: 900, subtotal: 900 },
      ],
    }),
  ];

  it('returns ONLY exact order #105 when numeric query matches an order_no', () => {
    expect(filterAndSortOrdersBySearch(sample, '105').map((o) => o.id)).toEqual(['exact']);
    expect(filterAndSortOrdersBySearch(sample, '#১০৫').map((o) => o.id)).toEqual(['exact']);
  });

  it('enforces word-boundary matching for short Latin tokens', () => {
    // "ali" should match "Ali Hossain", NOT "Salima" or "Quality"
    expect(filterAndSortOrdersBySearch(sample, 'ali').map((o) => o.id)).toEqual(['ali']);
  });

  it('enforces strict AND across multi-word tokens', () => {
    expect(filterAndSortOrdersBySearch(sample, 'farhana niqab').map((o) => o.id)).toEqual(['quality']);
    expect(filterAndSortOrdersBySearch(sample, 'farhana uttara')).toEqual([]);
  });

  it('matches normalized BD phone numbers', () => {
    expect(filterAndSortOrdersBySearch(sample, '+8801812000111').map((o) => o.id)).toEqual(['exact']);
  });
});
