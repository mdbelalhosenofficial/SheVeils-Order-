import { supabase } from './supabase';
import {
  capitalizeMethod,
  formatCompactItemCode,
  formatDateTime,
  getPaymentBreakdown,
} from './format';
import { saveTextFileNativeOrWeb } from './native';
import {
  formatCancelReasonClean,
  getCancelStageLabel,
  getOrderCancelStage,
  getOrderStatusLabel,
  hasShippedEvent,
  normalizeOrderStatus,
} from './orderStatus';
import { maskPhoneNumber } from './permissions';
import {
  filterAndSortOrdersBySearch,
  parseOrderSearch,
  sanitizePostgrestToken,
} from './orderSearch';
import { getAllCustomerNotes } from './customerNotes';
import { loadCustomStudioTemplates } from './studioCustomTemplates';
import type { Order } from '@/types';

/**
 * Neutralizes spreadsheet formula injection for untrusted text cells while preserving plain strings.
 */
function sanitizeCsvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

/**
 * Formats Bangladesh phone strings as formula-text `="01828359099"` so Excel & Google Sheets
 * never strip the leading zero when opening the exported CSV.
 */
export function formatCsvPhoneFormula(phone: string | null | undefined): string {
  const clean = String(phone ?? '').replace(/[^\d+\s-]/g, '').trim();
  if (!clean) return '';
  return `="${clean}"`;
}

/**
 * Fetches ALL matching orders from Supabase (paginated across all pages, never capped by infinite scroll).
 */
export async function fetchAllOrdersForPrint(params: {
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  statusFilter?: string;
  sourceFilter?: string;
  staffFilter?: string;
  canViewAllOrders: boolean;
  userId?: string;
}): Promise<Order[]> {
  const all: Order[] = [];
  const pageSize = 500;
  let from = 0;

  while (true) {
    let query = supabase
      .from('orders')
      .select(
        '*, order_items(*), order_events(action, detail, created_at), created_staff:staff!orders_created_by_fkey(name), updated_staff:staff!orders_updated_by_fkey(name)',
      )
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (!params.canViewAllOrders && params.userId) {
      query = query.eq('created_by', params.userId);
    } else if (params.staffFilter && params.staffFilter !== 'all') {
      query = query.eq('created_by', params.staffFilter);
    }
    if (params.dateFrom) query = query.gte('created_at', params.dateFrom);
    if (params.dateTo) query = query.lte('created_at', params.dateTo);
    if (params.sourceFilter && params.sourceFilter !== 'all') {
      query = query.eq('source', params.sourceFilter);
    }
    if (params.statusFilter && params.statusFilter !== 'all') {
      query = query.eq('status', params.statusFilter);
    }
    const parsed = parseOrderSearch(params.search || '');
    if (parsed.kind === 'order_no') {
      query = query.eq('order_no', parsed.orderNo);
    } else if (parsed.kind === 'digits') {
      if (parsed.digits.length >= 4) {
        const d = sanitizePostgrestToken(parsed.digits);
        query = query.or(`order_no.eq.${parsed.num},phone_norm.ilike.%${d}%,phone.ilike.%${d}%`);
      } else {
        query = query.eq('order_no', parsed.num);
      }
    } else if (parsed.kind === 'phone') {
      const p = sanitizePostgrestToken(parsed.digits);
      if (p) query = query.or(`phone_norm.ilike.%${p}%,phone.ilike.%${p}%`);
    } else if (parsed.kind === 'text') {
      for (const tok of parsed.tokens) {
        const safeTok = sanitizePostgrestToken(tok);
        if (safeTok) query = query.ilike('search_text', `%${safeTok}%`);
      }
    }

    const { data, error } = await query;
    if (error) throw error;
    if (!data || data.length === 0) break;

    for (const row of data) {
      const r = row as Record<string, unknown>;
      const rawEvents = Array.isArray(r.order_events)
        ? (r.order_events as Array<Record<string, unknown>>)
        : [];
      const settled = rawEvents
        .filter((ev) => ev.action === 'payment_settled')
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
      const total = Number(r.total) || 0;
      let advAmount = Number(r.advance_amount) || 0;
      let originalAdvance: number | undefined;
      let codCollected: number | undefined;
      const payStatus = (r.payment_status as Order['payment_status']) || 'unpaid';

      if (settled && typeof settled.detail === 'object' && settled.detail !== null) {
        const det = settled.detail as Record<string, unknown>;
        if (payStatus === 'partial' && det.mode === 'partial_cod') {
          originalAdvance = Math.max(0, Number(det.original_advance ?? 0) || 0);
          advAmount = originalAdvance;
          codCollected = Math.max(0, Number(det.cod_collected ?? 0) || 0);
        } else if (payStatus === 'paid') {
          originalAdvance =
            det.original_advance !== undefined
              ? Math.max(0, Number(det.original_advance) || 0)
              : advAmount;
          advAmount = originalAdvance;
          codCollected = Math.max(0, total - originalAdvance);
        }
      }

      all.push({
        ...(row as Order),
        status: normalizeOrderStatus(r.status),
        _wasShipped: hasShippedEvent(rawEvents),
        advance_amount: advAmount,
        original_advance: originalAdvance,
        cod_collected: codCollected,
        created_by_name: (r.created_staff as { name?: string } | null)?.name || '',
        updated_by_name: (r.updated_staff as { name?: string } | null)?.name || '',
        items: (r.order_items as Order['items']) || [],
      });
    }

    if (data.length < pageSize) break;
    from += pageSize;
  }

  if ((params.search || '').trim()) {
    return filterAndSortOrdersBySearch(all, params.search || '');
  }
  return all;
}

export async function exportOrdersCSV(
  orders: Order[],
  filename = `sheveils_orders_${Date.now()}.csv`,
  maskPhone = false,
): Promise<'shared' | 'downloaded'> {
  const headers = [
    'Order ID',
    'Date & Time',
    'Customer Name',
    'Phone',
    'Address',
    'Delivery Zone',
    'Product Codes & Sizes',
    'Qty',
    'Product Total',
    'Delivery Charge',
    'Grand Total',
    'Advance Paid',
    'COD Collected',
    'Due Amount',
    'Payment Method',
    'Payment Status',
    'Order Status',
    'Cancel Stage',
    'Cancel Reason',
    'Source',
    'Added By (Staff)',
    'Notes',
  ];

  const rows = orders.map((o) => {
    const items = o.items || [];
    const totalQty = items
      .filter((it) => it.kind !== 'return')
      .reduce((sum, it) => sum + (Number(it.qty) || 0), 0);
    const productCodes = items.map((it) => formatCompactItemCode(it)).join('; ');
    const { advancePaid, codCollected, dueAmount } = getPaymentBreakdown(o);
    const zone = o.location === 'inside' ? 'Inside Dhaka' : 'Outside Dhaka';

    return [
      o.order_no > 0 ? `#${o.order_no}` : 'Queued',
      formatDateTime(o.created_at, 'en'),
      sanitizeCsvCell(o.name),
      maskPhone ? maskPhoneNumber(o.phone) : formatCsvPhoneFormula(o.phone),
      sanitizeCsvCell(o.address),
      zone,
      sanitizeCsvCell(productCodes),
      totalQty,
      o.product_total,
      o.is_free_delivery ? 0 : o.delivery_charge,
      o.total,
      advancePaid,
      codCollected,
      dueAmount,
      capitalizeMethod(o.advance_method || (advancePaid === 0 ? 'cod' : '')),
      o.payment_status,
      getOrderStatusLabel(o.status, 'en'),
      (() => {
        const stg = getOrderCancelStage(o);
        return stg ? getCancelStageLabel(stg, 'en') : '';
      })(),
      sanitizeCsvCell(formatCancelReasonClean(o.cancel_reason)),
      o.source,
      sanitizeCsvCell(o.created_by_name || ''),
      sanitizeCsvCell(o.notes || ''),
    ]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
      .join(',');
  });

  const csv = [headers.map((h) => `"${h}"`).join(','), ...rows].join('\n');
  return saveTextFileNativeOrWeb({
    content: csv,
    fileName: filename,
    mimeType: 'text/csv;charset=utf-8;',
    bom: true,
    shareTitle: 'SheVeils Orders Export',
  });
}

export async function exportFullBackup(
  isOwner: boolean,
  format: 'json' | 'csv',
  maskPhone = false,
): Promise<'shared' | 'downloaded'> {
  const allOrders: Order[] = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabase
      .from('orders')
      .select(
        '*, order_items(*), order_events(action, detail, created_at), created_staff:staff!orders_created_by_fkey(name), updated_staff:staff!orders_updated_by_fkey(name)',
      )
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    for (const row of data) {
      const r = row as Record<string, unknown>;
      const rawEvents = Array.isArray(r.order_events) ? (r.order_events as Array<Record<string, unknown>>) : [];
      const settled = rawEvents
        .filter((ev) => ev.action === 'payment_settled')
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
      const total = Number(r.total) || 0;
      let advAmount = Number(r.advance_amount) || 0;
      let originalAdvance: number | undefined;
      let codCollected: number | undefined;
      const payStatus = (r.payment_status as Order['payment_status']) || 'unpaid';

      if (settled && typeof settled.detail === 'object' && settled.detail !== null) {
        const det = settled.detail as Record<string, unknown>;
        if (payStatus === 'partial' && det.mode === 'partial_cod') {
          originalAdvance = Math.max(0, Number(det.original_advance ?? 0) || 0);
          advAmount = originalAdvance;
          codCollected = Math.max(0, Number(det.cod_collected ?? 0) || 0);
        } else if (payStatus === 'paid') {
          originalAdvance =
            det.original_advance !== undefined
              ? Math.max(0, Number(det.original_advance) || 0)
              : advAmount;
          advAmount = originalAdvance;
          codCollected = Math.max(0, total - originalAdvance);
        }
      }

      allOrders.push({
        ...(row as Order),
        phone: maskPhone ? maskPhoneNumber(String(r.phone || '')) : String(r.phone || ''),
        phone_norm: maskPhone ? undefined : (r.phone_norm as string | undefined),
        status: normalizeOrderStatus(r.status),
        advance_amount: advAmount,
        original_advance: originalAdvance,
        cod_collected: codCollected,
        created_by_name: (r.created_staff as { name?: string } | null)?.name || '',
        updated_by_name: (r.updated_staff as { name?: string } | null)?.name || '',
        items: (r.order_items as Order['items']) || [],
      });
    }
    if (data.length < pageSize) break;
    from += pageSize;
  }

  if (format === 'csv') {
    return exportOrdersCSV(
      allOrders.filter((o) => !o.deleted_at),
      `sheveils_orders_${new Date().toISOString().slice(0, 10)}.csv`,
      maskPhone,
    );
  }

  const [{ data: products }, { data: sizes }, { data: settings }, { data: savedMessages }] =
    await Promise.all([
      supabase.from('products').select('*').order('sort'),
      supabase.from('sizes').select('*').order('sort'),
      supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('saved_messages').select('*').order('sort'),
    ]);

  let safeSettings: unknown = settings || null;
  if (!isOwner && settings && typeof settings === 'object') {
    const comp = (settings as { company?: Record<string, unknown> }).company;
    if (comp && typeof comp === 'object') {
      const { staff_profiles: _omittedProfiles, ...restComp } = comp;
      safeSettings = {
        ...(settings as Record<string, unknown>),
        company: restComp,
      };
    }
  }

  const backup: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    orders: allOrders,
    products: products || [],
    sizes: sizes || [],
    settings: safeSettings,
    saved_messages: savedMessages || [],
    customer_notes: getAllCustomerNotes(),
    custom_templates: loadCustomStudioTemplates(),
  };

  if (isOwner) {
    const [{ data: productCosts }, { data: ownerSettings }, { data: orderFinance }] =
      await Promise.all([
        supabase.from('product_costs').select('*'),
        supabase.from('owner_settings').select('*').eq('id', 1).maybeSingle(),
        supabase.from('order_finance').select('*'),
      ]);
    backup.product_costs = productCosts || [];
    backup.owner_settings = ownerSettings || null;
    backup.order_finance = orderFinance || [];
  }

  return saveTextFileNativeOrWeb({
    content: JSON.stringify(backup, null, 2),
    fileName: `sheveils_backup_${new Date().toISOString().slice(0, 10)}.json`,
    mimeType: 'application/json;charset=utf-8',
    shareTitle: 'SheVeils Full Backup',
  });
}
