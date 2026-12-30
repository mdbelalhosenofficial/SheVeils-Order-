import type { OrderStatus } from '@/types';
import type { Lang } from '@/i18n';

export interface OrderStatusMeta {
  value: OrderStatus;
  labelEn: string;
  labelBn: string;
  /** Pill/badge colors in light + dark mode */
  pillClass: string;
  /** Active filter chip / selected status button colors */
  activeClass: string;
  /** Subtle colored dot for dropdowns/lists */
  dotClass: string;
  /** Border accent for cards/buttons */
  borderClass: string;
}

export const ORDER_STATUSES: OrderStatusMeta[] = [
  {
    value: 'order_placed',
    labelEn: 'Order Placed',
    labelBn: 'অর্ডার প্লেসড',
    pillClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
    activeClass: 'bg-amber-500 text-white border-amber-500 shadow-sm shadow-amber-500/20',
    dotClass: 'bg-amber-500',
    borderClass: 'border-amber-500/30',
  },
  {
    value: 'order_confirmed',
    labelEn: 'Order Confirmed',
    labelBn: 'অর্ডার কনফার্মড',
    pillClass: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30',
    activeClass: 'bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-500/20',
    dotClass: 'bg-blue-500',
    borderClass: 'border-blue-500/30',
  },
  {
    value: 'order_shipped',
    labelEn: 'Order Shipped',
    labelBn: 'অর্ডার শিপড',
    pillClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    activeClass: 'bg-indigo-600 text-white border-indigo-600 shadow-sm shadow-indigo-500/20',
    dotClass: 'bg-indigo-500',
    borderClass: 'border-indigo-500/30',
  },
  {
    value: 'partly_delivered',
    labelEn: 'Partly Delivered',
    labelBn: 'আংশিক ডেলিভারড',
    pillClass: 'bg-cyan-500/14 text-cyan-800 dark:text-cyan-300 border-cyan-500/35',
    activeClass: 'bg-cyan-600 text-white border-cyan-600 shadow-sm shadow-cyan-500/25',
    dotClass: 'bg-cyan-500',
    borderClass: 'border-cyan-500/35',
  },
  {
    value: 'order_delivered',
    labelEn: 'Order Delivered',
    labelBn: 'অর্ডার ডেলিভারড',
    pillClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm shadow-emerald-500/20',
    dotClass: 'bg-emerald-500',
    borderClass: 'border-emerald-500/30',
  },
  {
    value: 'order_completed',
    labelEn: 'Order Completed',
    labelBn: 'অর্ডার সম্পন্ন',
    pillClass: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/30',
    activeClass: 'bg-teal-600 text-white border-teal-600 shadow-sm shadow-teal-500/20',
    dotClass: 'bg-teal-500',
    borderClass: 'border-teal-500/30',
  },
  {
    value: 'order_cancelled',
    labelEn: 'Order Cancelled',
    labelBn: 'অর্ডার ক্যানসেল',
    pillClass: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30',
    activeClass: 'bg-red-600 text-white border-red-600 shadow-sm shadow-red-500/20',
    dotClass: 'bg-red-500',
    borderClass: 'border-red-500/30',
  },
  {
    value: 'order_returned',
    labelEn: 'Order Returned',
    labelBn: 'অর্ডার রিটার্নড',
    pillClass: 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/30',
    activeClass: 'bg-orange-600 text-white border-orange-600 shadow-sm shadow-orange-500/20',
    dotClass: 'bg-orange-500',
    borderClass: 'border-orange-500/30',
  },
  {
    value: 'on_hold',
    labelEn: 'On Hold',
    labelBn: 'অন হোল্ড',
    pillClass: 'bg-slate-500/14 text-slate-700 dark:text-slate-300 border-slate-500/30',
    activeClass: 'bg-slate-600 text-white border-slate-600 shadow-sm shadow-slate-500/20',
    dotClass: 'bg-slate-500',
    borderClass: 'border-slate-500/30',
  },
  {
    value: 'payment_onprocess',
    labelEn: 'Payment OnProcess',
    labelBn: 'পেমেন্ট প্রক্রিয়াধীন',
    pillClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/30',
    activeClass: 'bg-violet-600 text-white border-violet-600 shadow-sm shadow-violet-500/20',
    dotClass: 'bg-violet-500',
    borderClass: 'border-violet-500/30',
  },
  {
    value: 'payment_failed',
    labelEn: 'Payment Failed',
    labelBn: 'পেমেন্ট ব্যর্থ',
    pillClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    activeClass: 'bg-rose-600 text-white border-rose-600 shadow-sm shadow-rose-500/20',
    dotClass: 'bg-rose-500',
    borderClass: 'border-rose-500/30',
  },
];

const STATUS_MAP = new Map<OrderStatus, OrderStatusMeta>(
  ORDER_STATUSES.map((s) => [s.value, s]),
);

const LEGACY_TO_NEW: Record<string, OrderStatus> = {
  pending: 'order_placed',
  order_placed: 'order_placed',
  'order placed': 'order_placed',
  confirmed: 'order_confirmed',
  order_confirmed: 'order_confirmed',
  'order confirmed': 'order_confirmed',
  shipped: 'order_shipped',
  order_shipped: 'order_shipped',
  'order shipped': 'order_shipped',
  partly_delivered: 'partly_delivered',
  'partly delivered': 'partly_delivered',
  partial_delivered: 'partly_delivered',
  'partial delivered': 'partly_delivered',
  partially_delivered: 'partly_delivered',
  'partially delivered': 'partly_delivered',
  delivered: 'order_delivered',
  order_delivered: 'order_delivered',
  'order delivered': 'order_delivered',
  completed: 'order_completed',
  order_completed: 'order_completed',
  'order completed': 'order_completed',
  cancelled: 'order_cancelled',
  canceled: 'order_cancelled',
  order_cancelled: 'order_cancelled',
  'order cancelled': 'order_cancelled',
  returned: 'order_returned',
  order_returned: 'order_returned',
  'order returned': 'order_returned',
  on_hold: 'on_hold',
  'on hold': 'on_hold',
  payment_onprocess: 'payment_onprocess',
  'payment onprocess': 'payment_onprocess',
  'payment on process': 'payment_onprocess',
  payment_failed: 'payment_failed',
  'payment failed': 'payment_failed',
};

export function normalizeOrderStatus(raw: unknown): OrderStatus {
  const key = String(raw ?? '')
    .trim()
    .toLowerCase();
  return LEGACY_TO_NEW[key] || 'order_placed';
}

/**
 * Resolves effective order status across pre- and post-migration-019 databases.
 * When Supabase still enforces the older CHECK constraint without `partly_delivered`,
 * status_changed events store `{ to: 'partly_delivered', storage_fallback: true }`
 * alongside `orders.status = 'order_delivered'`, so every device resolves it accurately.
 */
export function resolveEffectiveOrderStatus(
  rawStatus: unknown,
  orderEvents?: Array<Record<string, unknown>> | null,
): OrderStatus {
  const base = normalizeOrderStatus(rawStatus);
  if (base === 'partly_delivered') return 'partly_delivered';
  if (!Array.isArray(orderEvents) || orderEvents.length === 0) return base;

  let latestTsMs = -Infinity;
  let latestRawTs = '';
  let latestTo = '';
  let latestCleared = false;
  let latestIsFallback = false;

  for (const ev of orderEvents) {
    if (ev?.action !== 'status_changed') continue;
    const det =
      typeof ev.detail === 'object' && ev.detail !== null
        ? (ev.detail as Record<string, unknown>)
        : null;
    if (!det?.to) continue;

    const rawTs = String(ev.created_at || '');
    const parsed = rawTs ? Date.parse(rawTs) : NaN;
    const tsMs = Number.isFinite(parsed) ? parsed : -Infinity;
    const evTo = String(det.to);
    const evCleared = det.cleared_partial === true;
    const evIsFallback = det.storage_fallback === true;

    const isNewer =
      latestTo === '' ||
      tsMs > latestTsMs ||
      (tsMs === latestTsMs && rawTs > latestRawTs);

    const isTieWinner =
      tsMs === latestTsMs &&
      rawTs === latestRawTs &&
      ((evCleared && !latestCleared) || (!evIsFallback && latestIsFallback));

    if (isNewer || isTieWinner) {
      latestTsMs = tsMs;
      latestRawTs = rawTs;
      latestTo = evTo;
      latestCleared = evCleared;
      latestIsFallback = evIsFallback;
    }
  }

  if (latestTo && !latestCleared) {
    const evStatus = normalizeOrderStatus(latestTo);
    if (
      evStatus === 'partly_delivered' &&
      (base === 'order_delivered' ||
        (latestIsFallback && (base === 'order_shipped' || base === 'order_confirmed')))
    ) {
      return 'partly_delivered';
    }
  }
  return base;
}

const PARTIAL_DELIVERY_NOTE_RE =
  /partly|partial|আংশিক|পার্শিয়াল|পার্শিয়াল|অর্ধেক|half\s*deliv|(?:^|[\s,.;:()\-])[0-9০-৯]+\s*(?:ta|ti|pcs|pc|টি|টা)\s*(?:return|ret|রিটার্ন|ফেরত)/i;

export interface PartlyDeliveredSignal {
  matched: boolean;
  reason: 'payment_partial' | 'note_keyword' | null;
}

/**
 * Detects existing delivered/shipped orders that are likely Partly Delivered
 * based on partial payment collection (with remaining due) or delivery notes.
 */
export function detectPartlyDeliveredSignal(order: {
  status?: unknown;
  payment_status?: string | null;
  total?: number;
  advance_amount?: number;
  cod_collected?: number;
  notes?: string | null;
  cancel_reason?: string | null;
}): PartlyDeliveredSignal {
  const st = normalizeOrderStatus(order.status);
  if (st !== 'order_delivered' && st !== 'order_shipped' && st !== 'order_completed') {
    return { matched: false, reason: null };
  }
  const text = `${order.notes || ''} ${order.cancel_reason || ''}`.trim();
  if (text && PARTIAL_DELIVERY_NOTE_RE.test(text)) {
    return { matched: true, reason: 'note_keyword' };
  }
  const total = Number(order.total) || 0;
  const adv = Number(order.advance_amount) || 0;
  const cod = Number(order.cod_collected) || 0;
  if (order.payment_status === 'partial' && total > 0 && adv + cod < total) {
    return { matched: true, reason: 'payment_partial' };
  }
  return { matched: false, reason: null };
}

export function getOrderStatusMeta(status: unknown): OrderStatusMeta {
  const norm = normalizeOrderStatus(status);
  return STATUS_MAP.get(norm) || ORDER_STATUSES[0];
}

export function getOrderStatusLabel(status: unknown, lang: Lang): string {
  const meta = getOrderStatusMeta(status);
  return lang === 'bn' ? meta.labelBn : meta.labelEn;
}

/**
 * Fallback mapping for pre-migration Supabase databases still enforcing the 4-status CHECK constraint.
 */
export function toLegacyStatusFallback(
  status: OrderStatus,
): 'pending' | 'confirmed' | 'delivered' | 'cancelled' | null {
  switch (status) {
    case 'order_placed':
      return 'pending';
    case 'order_confirmed':
      return 'confirmed';
    case 'order_delivered':
      return 'delivered';
    case 'order_cancelled':
      return 'cancelled';
    default:
      return null;
  }
}

export function isExcludedFromRevenueStatus(status: unknown): boolean {
  const norm = normalizeOrderStatus(status);
  return norm === 'order_cancelled' || norm === 'order_returned';
}

export type CancelStage = 'pre_courier' | 'post_courier';

const PRE_COURIER_PREFIX_RE =
  /^\[(?:কুরিয়ারের\s*আগে|কুরিয়ারের\s*আগে|pre[- ]?courier|before\s*courier)\]\s*/i;
const POST_COURIER_PREFIX_RE =
  /^\[(?:কুরিয়ারের\s*পর|কুরিয়ারের\s*পর|post[- ]?courier|after\s*courier)\]\s*/i;
const COURIER_CANCEL_HINT_RE =
  /কুরিয়ার|কুরিয়ার|courier|steadfast|pathao|redx|rider|রাইডার|delivery\s*fail|ডেলিভারি\s*ফেইল|রিসিভ\s*করেনি|did\s*not\s*receive|refused|return|রিটার্ন|ফেরত|ফিরিয়ে/i;
const SHIPPED_STATUSES = new Set<string>([
  'order_shipped',
  'shipped',
  'partly_delivered',
  'partial_delivered',
  'order_delivered',
  'delivered',
  'order_completed',
  'completed',
]);

/** Returns true if order event history shows the parcel was ever handed over to courier / shipped. */
export function hasShippedEvent(
  orderEvents?: Array<Record<string, unknown>> | null,
): boolean {
  if (!Array.isArray(orderEvents) || orderEvents.length === 0) return false;
  for (const ev of orderEvents) {
    if (ev?.action !== 'status_changed') continue;
    const det =
      typeof ev.detail === 'object' && ev.detail !== null
        ? (ev.detail as Record<string, unknown>)
        : null;
    if (!det) continue;
    const to = String(det.to || '').trim().toLowerCase();
    const from = String(det.from || '').trim().toLowerCase();
    if (SHIPPED_STATUSES.has(to) || SHIPPED_STATUSES.has(from)) {
      return true;
    }
  }
  return false;
}

/**
 * Classifies a cancelled/returned order as cancelled BEFORE courier handover (`pre_courier`)
 * or AFTER courier handover (`post_courier`), with zero database schema migration required.
 */
export function getOrderCancelStage(order: {
  status?: unknown;
  cancel_reason?: string | null;
  notes?: string | null;
  _wasShipped?: boolean;
  order_events?: Array<Record<string, unknown>> | null;
}): CancelStage | null {
  const st = normalizeOrderStatus(order.status);
  if (st === 'order_returned') return 'post_courier';
  if (st !== 'order_cancelled') return null;

  const reason = String(order.cancel_reason || '').trim();
  if (POST_COURIER_PREFIX_RE.test(reason)) return 'post_courier';
  if (PRE_COURIER_PREFIX_RE.test(reason)) return 'pre_courier';

  if (order._wasShipped || hasShippedEvent(order.order_events)) {
    return 'post_courier';
  }
  if (reason && COURIER_CANCEL_HINT_RE.test(reason)) {
    return 'post_courier';
  }
  return 'pre_courier';
}

export function formatCancelReasonClean(raw: string | null | undefined): string {
  return String(raw || '')
    .replace(PRE_COURIER_PREFIX_RE, '')
    .replace(POST_COURIER_PREFIX_RE, '')
    .trim();
}

export function tagCancelReasonWithStage(reason: string, stage: CancelStage): string {
  const clean = formatCancelReasonClean(reason) || (stage === 'post_courier' ? 'কুরিয়ারে যাওয়ার পর ক্যানসেল' : 'কুরিয়ারের আগে ক্যানসেল');
  const tag = stage === 'post_courier' ? '[কুরিয়ারের পর]' : '[কুরিয়ারের আগে]';
  return `${tag} ${clean}`;
}

export function getCancelStageLabel(stage: CancelStage, lang: Lang): string {
  if (stage === 'post_courier') {
    return lang === 'bn' ? 'কুরিয়ারের পর' : 'Post-Courier';
  }
  return lang === 'bn' ? 'কুরিয়ারের আগে' : 'Pre-Courier';
}

export function getCancelStageBadgeClass(stage: CancelStage): string {
  if (stage === 'post_courier') {
    return 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35';
  }
  return 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30';
}

