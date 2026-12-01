import type { AppSettings, Order, Product, SavedMessage, SizeOption, StaffMember } from '@/types';

const KEYS = {
  orders: 'sheveils_cache_orders_v2',
  products: 'sheveils_cache_products_v2',
  sizes: 'sheveils_cache_sizes_v2',
  settings: 'sheveils_cache_settings_v2',
  messages: 'sheveils_cache_messages_v2',
  staff: 'sheveils_cache_staff_v2',
};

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
};

export function readCachedOrdersSnapshot(): Order[] | undefined {
  return readLocalJson<Order[]>('orders');
}

export function writeCachedOrdersSnapshot(orders: Order[]): void {
  // Keep latest 90 orders in localStorage for instant 0ms startup & client search
  writeLocalJson('orders', orders.slice(0, 90));
}
