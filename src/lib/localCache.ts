import type {
  AppSettings,
  Order,
  OwnerActivityLog,
  OwnerSettings,
  Product,
  ProductCost,
  SalesSummary,
  SavedMessage,
  SizeOption,
  StaffMember,
} from '@/types';

const KEYS = {
  orders: 'sheveils_cache_orders_v3',
  legacyOrders: 'sheveils_cache_orders_v2',
  products: 'sheveils_cache_products_v2',
  sizes: 'sheveils_cache_sizes_v2',
  settings: 'sheveils_cache_settings_v2',
  messages: 'sheveils_cache_messages_v2',
  staff: 'sheveils_cache_staff_v2',
  product_costs: 'sheveils_cache_product_costs_v2',
  owner_settings: 'sheveils_cache_owner_settings_v2',
  owner_activity_logs: 'sheveils_cache_owner_activity_logs_v1',
  today_sales: 'sheveils_cache_today_sales_v2',
};

interface ScopedOrdersSnapshot {
  userId: string;
  items: Order[];
}

export function readLocalJson<T>(key: keyof typeof KEYS): T | undefined {
  try {
    const raw = localStorage.getItem(KEYS[key]);
    if (!raw) return undefined;
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export function writeLocalJson(key: keyof typeof KEYS, value: unknown): void {
  try {
    localStorage.setItem(KEYS[key], JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function clearAllLocalCaches(): void {
  try {
    Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export type LocalCachePayloadMap = {
  orders: Order[];
  products: Product[];
  sizes: SizeOption[];
  settings: AppSettings;
  messages: SavedMessage[];
  staff: StaffMember[];
  product_costs: ProductCost[];
  owner_settings: OwnerSettings;
  owner_activity_logs: OwnerActivityLog[];
  today_sales: SalesSummary;
};

export function readCachedOrdersSnapshot(userId?: string | null): Order[] | undefined {
  if (!userId) return undefined;
  try {
    const raw = localStorage.getItem(KEYS.orders);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as ScopedOrdersSnapshot;
    if (!parsed || parsed.userId !== userId || !Array.isArray(parsed.items)) {
      return undefined;
    }
    return parsed.items;
  } catch {
    return undefined;
  }
}

export function writeCachedOrdersSnapshot(orders: Order[], userId?: string | null): void {
  if (!userId) return;
  try {
    localStorage.removeItem(KEYS.legacyOrders);
    const payload: ScopedOrdersSnapshot = {
      userId,
      items: orders.slice(0, 150),
    };
    localStorage.setItem(KEYS.orders, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

const REVIEW_ASKED_KEY = 'sheveils_review_asked_ids_v1';

export function readReviewAskedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(REVIEW_ASKED_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function markReviewAskedLocal(orderId: string): void {
  if (!orderId) return;
  try {
    const cur = readReviewAskedSet();
    cur.add(orderId);
    const trimmed = Array.from(cur).slice(-500);
    localStorage.setItem(REVIEW_ASKED_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

