import { describe, expect, it } from 'vitest';
import {
  detectPartlyDeliveredSignal,
  formatCancelReasonClean,
  getOrderCancelStage,
  hasShippedEvent,
  isExcludedFromRevenueStatus,
  normalizeOrderStatus,
  resolveEffectiveOrderStatus,
  tagCancelReasonWithStage,
} from '../orderStatus';

describe('order status normalization & fallback resolution', () => {
  it('maps legacy statuses cleanly', () => {
    expect(normalizeOrderStatus('pending')).toBe('order_placed');
    expect(normalizeOrderStatus('Confirmed')).toBe('order_confirmed');
    expect(normalizeOrderStatus('canceled')).toBe('order_cancelled');
    expect(normalizeOrderStatus('partial_delivered')).toBe('partly_delivered');
    expect(normalizeOrderStatus('unknown_status')).toBe('order_placed');
  });

  it('excludes cancelled and returned orders from revenue', () => {
    expect(isExcludedFromRevenueStatus('order_cancelled')).toBe(true);
    expect(isExcludedFromRevenueStatus('order_returned')).toBe(true);
    expect(isExcludedFromRevenueStatus('order_delivered')).toBe(false);
    expect(isExcludedFromRevenueStatus('partly_delivered')).toBe(false);
  });

  it('resolves partly_delivered from storage_fallback status event', () => {
    const resolved = resolveEffectiveOrderStatus('order_delivered', [
      {
        action: 'status_changed',
        created_at: '2026-12-10T10:00:00Z',
        detail: { to: 'partly_delivered', storage_fallback: true },
      },
    ]);
    expect(resolved).toBe('partly_delivered');

    const cleared = resolveEffectiveOrderStatus('order_delivered', [
      {
        action: 'status_changed',
        created_at: '2026-12-10T10:00:00Z',
        detail: { to: 'partly_delivered', storage_fallback: true },
      },
      {
        action: 'status_changed',
        created_at: '2026-12-11T10:00:00Z',
        detail: { to: 'order_delivered', cleared_partial: true },
      },
    ]);
    expect(cleared).toBe('order_delivered');
  });

  it('detects partly delivered candidates from notes or partial payment', () => {
    expect(
      detectPartlyDeliveredSignal({
        status: 'order_delivered',
        notes: '১টা রিটার্ন করেছে',
      }),
    ).toEqual({ matched: true, reason: 'note_keyword' });

    expect(
      detectPartlyDeliveredSignal({
        status: 'order_delivered',
        payment_status: 'partial',
        total: 1500,
        advance_amount: 500,
        cod_collected: 0,
      }),
    ).toEqual({ matched: true, reason: 'payment_partial' });

    expect(
      detectPartlyDeliveredSignal({
        status: 'order_cancelled',
        notes: 'partial delivery',
      }).matched,
    ).toBe(false);
  });
});

describe('pre-courier vs post-courier cancel stage classification', () => {
  it('returns null for active/delivered orders', () => {
    expect(getOrderCancelStage({ status: 'order_confirmed' })).toBeNull();
    expect(getOrderCancelStage({ status: 'order_delivered' })).toBeNull();
  });

  it('always classifies returned orders as post_courier', () => {
    expect(getOrderCancelStage({ status: 'order_returned' })).toBe('post_courier');
  });

  it('respects explicit [কুরিয়ারের আগে] and [কুরিয়ারের পর] tags first', () => {
    const preTagged = tagCancelReasonWithStage('ভুল অর্ডার', 'pre_courier');
    expect(preTagged).toBe('[কুরিয়ারের আগে] ভুল অর্ডার');
    expect(formatCancelReasonClean(preTagged)).toBe('ভুল অর্ডার');
    expect(
      getOrderCancelStage({
        status: 'order_cancelled',
        cancel_reason: preTagged,
        _wasShipped: true,
      }),
    ).toBe('pre_courier');

    const postTagged = tagCancelReasonWithStage('রাইডার ফেরত দিয়েছে', 'post_courier');
    expect(getOrderCancelStage({ status: 'order_cancelled', cancel_reason: postTagged })).toBe(
      'post_courier',
    );
  });

  it('detects post_courier from shipped history or courier keywords', () => {
    expect(
      hasShippedEvent([
        { action: 'status_changed', detail: { from: 'order_confirmed', to: 'order_shipped' } },
      ]),
    ).toBe(true);

    expect(
      getOrderCancelStage({
        status: 'order_cancelled',
        order_events: [
          { action: 'status_changed', detail: { from: 'order_confirmed', to: 'order_shipped' } },
        ],
      }),
    ).toBe('post_courier');

    expect(
      getOrderCancelStage({
        status: 'order_cancelled',
        cancel_reason: 'Customer refused at Steadfast delivery',
      }),
    ).toBe('post_courier');

    expect(
      getOrderCancelStage({
        status: 'order_cancelled',
        cancel_reason: 'কাস্টমারের মন পরিবর্তন হয়েছে',
      }),
    ).toBe('pre_courier');
  });
});
