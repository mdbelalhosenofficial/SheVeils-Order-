import { supabase } from './supabase';
import {
  capitalizeMethod,
  formatCompactItemCode,
  formatDateTime,
  getPaymentBreakdown,
} from './format';
import type { Order } from '@/types';

export function exportOrdersCSV(orders: Order[], filename = `sheveils_orders_${Date.now()}.csv`): void {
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
      o.name,
      o.phone,
      o.address,
      zone,
      productCodes,
      totalQty,
      o.product_total,
      o.is_free_delivery ? 0 : o.delivery_charge,
      o.total,
      advancePaid,
      codCollected,
      dueAmount,
      capitalizeMethod(o.advance_method || (advancePaid === 0 ? 'cod' : '')),
      o.payment_status,
      o.status,
      o.source,
      o.created_by_name || '',
      o.notes || '',
    ]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
      .join(',');
  });

  const csv = [headers.map((h) => `"${h}"`).join(','), ...rows].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportFullBackup(isOwner: boolean, format: 'json' | 'csv'): Promise<void> {
  // Fetch all active & deleted orders in safe chunks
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
    exportOrdersCSV(
      allOrders.filter((o) => !o.deleted_at),
      `sheveils_orders_${new Date().toISOString().slice(0, 10)}.csv`,
    );
    return;
  }

  const [{ data: products }, { data: sizes }, { data: settings }, { data: savedMessages }] =
    await Promise.all([
      supabase.from('products').select('*').order('sort'),
      supabase.from('sizes').select('*').order('sort'),
      supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('saved_messages').select('*').order('sort'),
    ]);

  const backup: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    orders: allOrders,
    products: products || [],
    sizes: sizes || [],
    settings: settings || null,
    saved_messages: savedMessages || [],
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

  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sheveils_backup_${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
