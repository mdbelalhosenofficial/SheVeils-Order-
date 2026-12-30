export const BACKUP_META_KEY = 'sheveils_backup_meta_v1';

export interface BackupMeta {
  lastBackupAt: string | null;
  intervalDays: 7 | 14 | 30;
  lastFormat: 'json' | 'csv' | null;
}

export interface BackupPreviewSummary {
  valid: boolean;
  error?: string;
  exportedAt: string | null;
  ordersCount: number;
  productsCount: number;
  sizesCount: number;
  savedMessagesCount: number;
  productCostsCount: number;
  hasSettings: boolean;
  hasOwnerSettings: boolean;
  sampleOrderNumbers: number[];
  customerNotesCount: number;
  rawCustomerNotes?: Record<string, { note: string; tags: string[]; updatedAt: string }>;
  customTemplatesCount: number;
  rawCustomTemplates?: unknown[];
}

export function getBackupMeta(): BackupMeta {
  if (typeof window === 'undefined') {
    return { lastBackupAt: null, intervalDays: 7, lastFormat: null };
  }
  try {
    const raw = localStorage.getItem(BACKUP_META_KEY);
    if (!raw) return { lastBackupAt: null, intervalDays: 7, lastFormat: null };
    const parsed = JSON.parse(raw) as Partial<BackupMeta>;
    const interval = parsed.intervalDays === 14 || parsed.intervalDays === 30 ? parsed.intervalDays : 7;
    return {
      lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
      intervalDays: interval,
      lastFormat: parsed.lastFormat === 'json' || parsed.lastFormat === 'csv' ? parsed.lastFormat : null,
    };
  } catch {
    return { lastBackupAt: null, intervalDays: 7, lastFormat: null };
  }
}

function saveBackupMeta(meta: BackupMeta): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BACKUP_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export function recordBackupCompleted(format: 'json' | 'csv', isoNow = new Date().toISOString()): BackupMeta {
  const cur = getBackupMeta();
  const next: BackupMeta = {
    ...cur,
    lastBackupAt: isoNow,
    lastFormat: format,
  };
  saveBackupMeta(next);
  return next;
}

export function setBackupIntervalDays(days: 7 | 14 | 30): BackupMeta {
  const cur = getBackupMeta();
  const next: BackupMeta = {
    ...cur,
    intervalDays: days,
  };
  saveBackupMeta(next);
  return next;
}

export function getBackupReminderState(
  meta: BackupMeta = getBackupMeta(),
  nowMs = Date.now(),
): {
  overdue: boolean;
  daysSinceLast: number | null;
  daysRemaining: number;
} {
  if (!meta.lastBackupAt) {
    return { overdue: true, daysSinceLast: null, daysRemaining: 0 };
  }
  const lastMs = Date.parse(meta.lastBackupAt);
  if (!Number.isFinite(lastMs)) {
    return { overdue: true, daysSinceLast: null, daysRemaining: 0 };
  }
  const daysSinceLast = Math.max(0, Math.floor((nowMs - lastMs) / 86_400_000));
  const daysRemaining = Math.max(0, meta.intervalDays - daysSinceLast);
  return {
    overdue: daysSinceLast >= meta.intervalDays,
    daysSinceLast,
    daysRemaining,
  };
}

export function parseAndValidateBackupJson(jsonText: string): BackupPreviewSummary {
  const emptyFail = (error: string): BackupPreviewSummary => ({
    valid: false,
    error,
    exportedAt: null,
    ordersCount: 0,
    productsCount: 0,
    sizesCount: 0,
    savedMessagesCount: 0,
    productCostsCount: 0,
    hasSettings: false,
    hasOwnerSettings: false,
    sampleOrderNumbers: [],
    customerNotesCount: 0,
    customTemplatesCount: 0,
  });

  if (!jsonText || !jsonText.trim()) {
    return emptyFail('Empty backup file');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return emptyFail('Invalid JSON format');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyFail('Backup root must be a JSON object');
  }

  const obj = parsed as Record<string, unknown>;
  const hasAnyKnownKey =
    Array.isArray(obj.orders) ||
    Array.isArray(obj.products) ||
    Array.isArray(obj.saved_messages) ||
    Array.isArray(obj.sizes);

  if (!hasAnyKnownKey) {
    return emptyFail('Missing SheVeils backup collections (orders, products, or saved_messages)');
  }

  const orders = Array.isArray(obj.orders) ? obj.orders : [];
  const sampleOrderNumbers = orders
    .slice(0, 5)
    .map((o) => Number((o as Record<string, unknown>)?.order_no))
    .filter((n) => Number.isFinite(n) && n > 0);

  const rawNotes =
    obj.customer_notes && typeof obj.customer_notes === 'object' && !Array.isArray(obj.customer_notes)
      ? (obj.customer_notes as Record<string, { note: string; tags: string[]; updatedAt: string }>)
      : undefined;

  const rawTemplates = Array.isArray(obj.custom_templates) ? obj.custom_templates : undefined;

  return {
    valid: true,
    exportedAt: typeof obj.exported_at === 'string' ? obj.exported_at : null,
    ordersCount: orders.length,
    productsCount: Array.isArray(obj.products) ? obj.products.length : 0,
    sizesCount: Array.isArray(obj.sizes) ? obj.sizes.length : 0,
    savedMessagesCount: Array.isArray(obj.saved_messages) ? obj.saved_messages.length : 0,
    productCostsCount: Array.isArray(obj.product_costs) ? obj.product_costs.length : 0,
    hasSettings: Boolean(obj.settings && typeof obj.settings === 'object'),
    hasOwnerSettings: Boolean(obj.owner_settings && typeof obj.owner_settings === 'object'),
    sampleOrderNumbers,
    customerNotesCount: rawNotes ? Object.keys(rawNotes).length : 0,
    rawCustomerNotes: rawNotes,
    customTemplatesCount: rawTemplates ? rawTemplates.length : 0,
    rawCustomTemplates: rawTemplates,
  };
}
