import { supabase } from './supabase';
import { getDueAmount, getPaidAmount } from './format';
import type { Order } from '@/types';

export function exportOrdersCSV(orders: Order[], filename = `sheveils_orders_${Date.now()}.csv`): void {
  const headers = [
    'Order No',
    'Date',
    'Source',
    'Created By',
    'Name',
    'Phone',
    'Address',
    'Notes',
    'Location',
    'Exchange',
    'Items',
    'Product Total',
    'Delivery Charge',
    'Free Delivery',
    'Discount',
    'Total',
    'Advance',
    'Advance Method',
    'Due',
    'Payment Status',
    'Order Status',
    'Cancel Reason',
  ];

  const rows = orders.map((o) => {
    const items = (o.items || [])
      .map(
        (it) =>
          `${it.kind === 'return' ? '[RETURN] ' : ''}${it.name}${it.variant ? ` (${it.variant})` : ''} S${it.size} x${it.qty}`,
      )
      .join('; ');
    return [
      `#${o.order_no}`,
      o.created_at,
      o.source,
      o.created_by_name || '',
      o.name,
      o.phone,
      o.address,
      o.notes || '',
      o.location,
      o.is_exchange ? 'Yes' : 'No',
      items,
      o.product_total,
      o.delivery_charge,
      o.is_free_delivery ? 'Yes' : 'No',
      o.discount,
      o.total,
      getPaidAmount(o),
      o.advance_method || '',
      getDueAmount(o),
      o.payment_status,
      o.status,
      o.cancel_reason || '',
    ]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
      .join(',');
  });

  const csv = [headers.join(','), ...rows].join('\n');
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
  // Fetch all active & deleted orders in safe chunks (up to 5000 per batch)
  const allOrders: Order[] = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabase
      .from('orders')
      .select(
        '*, order_items(*), created_staff:staff!orders_created_by_fkey(name), updated_staff:staff!orders_updated_by_fkey(name)',
      )
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    for (const row of data) {
      allOrders.push({
        ...row,
        created_by_name: (row as { created_staff?: { name?: string } }).created_staff?.name || '',
        updated_by_name: (row as { updated_staff?: { name?: string } }).updated_staff?.name || '',
        items: (row as { order_items?: Order['items'] }).order_items || [],
      });
    }
    if (data.length < pageSize) break;
    from += pageSize;
  }

  if (format === 'csv') {
    exportOrdersCSV(allOrders.filter((o) => !o.deleted_at), `sheveils_backup_${Date.now()}.csv`);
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
