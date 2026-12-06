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
