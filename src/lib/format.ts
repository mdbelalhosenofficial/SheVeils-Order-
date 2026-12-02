import type {
  AppSettings,
  DeliverySettings,
  ExpenseCategory,
  ExpenseEntry,
  Order,
  OrderItem,
  PaymentStatus,
  Product,
  SizeOption,
} from '@/types';
import type { Lang } from '@/i18n';

export function fmtBDT(n: number | string | null | undefined): string {
  const val = Number(n) || 0;
  return '৳' + val.toLocaleString('en-IN');
}

export function fmtAmountPlain(n: number | string | null | undefined): string {
  const val = Number(n) || 0;
  return val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ৳';
}

export function fmtBnDigits(num: number | string, isBn: boolean): string {
  const str = String(num);
  if (!isBn) return '৳' + str;
  return '৳' + str.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
}

export function formatDateShort(iso: string, lang: Lang = 'bn'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  if (lang === 'bn') {
    const bnM = ['জানু', 'ফেব', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগ', 'সেপ্ট', 'অক্টো', 'নভে', 'ডিসে'];
    return `${d.getDate()} ${bnM[d.getMonth()]}, ${d.getFullYear()}`;
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m} ${ap}`;
}

export function formatDateTime(iso: string, lang: Lang = 'bn'): string {
  return `${formatDateShort(iso, lang)} · ${formatTimeShort(iso)}`;
}

export interface PaymentBreakdown {
  grandTotal: number;
  advancePaid: number;
  codCollected: number;
  totalPaid: number;
  dueAmount: number;
}

export function getPaymentBreakdown(
  o: Pick<Order, 'total' | 'advance_amount' | 'payment_status' | 'cod_collected' | 'original_advance'>,
): PaymentBreakdown {
  const grandTotal = Math.max(0, Number(o.total) || 0);

  if (o.payment_status === 'paid') {
    const rawAdv =
      o.original_advance !== undefined ? Number(o.original_advance) || 0 : Number(o.advance_amount) || 0;
    const advancePaid = Math.min(Math.max(0, rawAdv), grandTotal);
    const codCollected = Math.max(0, grandTotal - advancePaid);
    return {
      grandTotal,
      advancePaid,
      codCollected,
      totalPaid: grandTotal,
      dueAmount: 0,
    };
  }

  if (o.payment_status === 'partial') {
    const rawCod = Math.max(0, Number(o.cod_collected) || 0);
    const codCollected = Math.min(rawCod, grandTotal);
    const rawAdv =
      o.original_advance !== undefined
        ? Number(o.original_advance) || 0
        : Number(o.advance_amount) || 0;
    const advancePaid = Math.min(Math.max(0, rawAdv), Math.max(0, grandTotal - codCollected));
    const totalPaid = Math.min(grandTotal, advancePaid + codCollected);
    const dueAmount = Math.max(0, grandTotal - totalPaid);
    return {
      grandTotal,
      advancePaid,
      codCollected,
      totalPaid,
      dueAmount,
    };
  }

  // unpaid
  return {
    grandTotal,
    advancePaid: 0,
    codCollected: 0,
    totalPaid: 0,
    dueAmount: grandTotal,
  };
}

export function getPaidAmount(
  o: Pick<Order, 'total' | 'advance_amount' | 'payment_status' | 'cod_collected' | 'original_advance'>,
): number {
  return getPaymentBreakdown(o).totalPaid;
}

export function getDueAmount(
  o: Pick<Order, 'total' | 'advance_amount' | 'payment_status' | 'cod_collected' | 'original_advance'>,
): number {
  return getPaymentBreakdown(o).dueAmount;
}

export function computePaymentStatus(total: number, collected: number): PaymentStatus {
  const t = Number(total) || 0;
  const c = Math.max(0, Number(collected) || 0);
  const eff = Math.min(c, t);
  if (t === 0 || (t > 0 && eff >= t)) return 'paid';
  if (eff > 0) return 'partial';
  return 'unpaid';
}

export function deriveProductShortCode(item: Pick<OrderItem, 'short' | 'name'>): string {
  const explicit = (item.short || '').trim();
  if (explicit) return explicit.toUpperCase();
  const name = (item.name || '').trim();
  if (!name) return 'ITEM';
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .map((w) => w.charAt(0))
      .join('')
      .toUpperCase()
      .slice(0, 6);
  }
  return name.slice(0, 4).toUpperCase();
}

export function formatCompactItemCode(it: Pick<OrderItem, 'short' | 'name' | 'variant' | 'size' | 'qty' | 'kind'>): string {
  const code = deriveProductShortCode(it);
  const vr = it.variant ? `(${it.variant})` : '';
  const rawSz = (it.size || '').trim();
  const sz = rawSz ? (/^\d+(\.\d+)?$/.test(rawSz) ? `-${rawSz}"` : `-${rawSz}`) : '';
  const ret = it.kind === 'return' ? '↩' : '';
  return `${code}${vr}${sz}×${it.qty}${ret}`;
}

export function formatCardItemSummary(
  it: Pick<OrderItem, 'short' | 'name' | 'variant' | 'size' | 'qty' | 'kind'>,
): string {
  const code = deriveProductShortCode(it);
  const vr = it.variant ? ` (${it.variant})` : '';
  const rawSz = (it.size || '').trim();
  const sz = rawSz ? ` · ${/^\d+(\.\d+)?$/.test(rawSz) ? `${rawSz}"` : rawSz}` : '';
  const ret = it.kind === 'return' ? ' ↩' : '';
  return `${code}${vr}${sz} × ${it.qty}${ret}`;
}

export function getProductSizes(
  product: Pick<Product, 'id' | 'sizes'> | undefined | null,
  settings: AppSettings | undefined | null,
  globalSizes: SizeOption[],
): string[] {
  const fallback = globalSizes.map((s) => s.name);
  if (!product) return fallback;
  const fromSettings = settings?.company?.product_sizes?.[product.id];
  if (Array.isArray(fromSettings) && fromSettings.length > 0) {
    return fromSettings;
  }
  if (Array.isArray(product.sizes) && product.sizes.length > 0) {
    return product.sizes;
  }
  return fallback;
}

export const EXPENSE_CATEGORIES: Array<{
  id: ExpenseCategory;
  bn: string;
  en: string;
}> = [
  { id: 'ads', bn: 'বিজ্ঞাপন ও মার্কেটিং', en: 'Ads & Marketing' },
  { id: 'salary', bn: 'কর্মীদের বেতন', en: 'Staff Salary' },
  { id: 'packaging', bn: 'প্যাকেজিং ও পলি', en: 'Packaging & Poly' },
  { id: 'sourcing', bn: 'পণ্য ক্রয় / সোর্সিং', en: 'Product Sourcing' },
  { id: 'delivery_loss', bn: 'ডেলিভারি / রিটার্ন লস', en: 'Delivery / Return Loss' },
  { id: 'office', bn: 'অফিস / ভাড়া', en: 'Office & Rent' },
  { id: 'other', bn: 'অন্যান্য খরচ', en: 'Other Expense' },
];

export function getExpenseCategoryLabel(cat: ExpenseCategory, lang: Lang): string {
  const found = EXPENSE_CATEGORIES.find((c) => c.id === cat);
  if (!found) return cat;
  return lang === 'bn' ? found.bn : found.en;
}

function toDhakaDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const dhakaMs = d.getTime() + 6 * 60 * 60 * 1000;
  return new Date(dhakaMs).toISOString().slice(0, 10);
}

export function filterExpensesByRange(
  entries: ExpenseEntry[] | undefined | null,
  pFrom: string | null,
  pTo: string | null,
): ExpenseEntry[] {
  const list = Array.isArray(entries) ? entries : [];
  if (!pFrom && !pTo) return list;
  const fromDay = pFrom ? toDhakaDateKey(pFrom) : null;
  const toDay = pTo ? toDhakaDateKey(pTo) : null;
  return list.filter((e) => {
    const day = (e.date || '').slice(0, 10);
    if (!day) return false;
    if (fromDay && day < fromDay) return false;
    if (toDay && day > toDay) return false;
    return true;
  });
}

export function formatCourierCopyText(o: Pick<Order, 'name' | 'phone' | 'address' | 'total' | 'advance_amount' | 'payment_status' | 'cod_collected' | 'original_advance'>): string {
  const { dueAmount } = getPaymentBreakdown(o);
  return `${o.name}\n${o.phone}\n${o.address}${dueAmount > 0 ? `\nCOD: ৳${dueAmount}` : '\nPaid'}`;
}

export function capitalizeMethod(m?: string | null): string {
  if (!m) return 'COD';
  const map: Record<string, string> = {
    cod: 'Cash on Delivery (COD)',
    bkash: 'bKash',
    nagad: 'Nagad',
    rocket: 'Rocket',
    cash: 'Cash',
    bank: 'Bank Transfer',
  };
  return map[m.toLowerCase()] || m.charAt(0).toUpperCase() + m.slice(1);
}

export function generateConfirmationMessage(order: Order, lang: Lang): string {
  const isBn = lang === 'bn';
  const sendItems = (order.items || []).filter((i) => i.kind !== 'return');
  const returnItems = (order.items || []).filter((i) => i.kind === 'return');

  if (order.is_exchange) {
    const fmtList = (arr: OrderItem[]) =>
      arr
        .map(
          (it) =>
            `${it.name}${it.variant ? ` (${it.variant})` : ''} — Size ${it.size} × ${it.qty}`,
        )
        .join('\n') || '—';
    const loc =
      order.location === 'inside'
        ? isBn
          ? 'ঢাকা সিটির ভেতরে'
          : 'Inside Dhaka City'
        : isBn
          ? 'ঢাকার বাইরে'
          : 'Outside Dhaka City';

    if (isBn) {
      return `🔄 SheVeils Exchange Confirmed!\n\nপ্রিয় ${order.name}, আপনার এক্সচেঞ্জটি কনফার্ম করা হয়েছে। 💖\n\n👤 নাম: ${order.name}\n📞 মোবাইল: ${order.phone}\n📍 ঠিকানা: ${order.address}\n\n↩️ ফেরত নেওয়া হবে:\n${fmtList(returnItems)}\n\n📦 নতুন পাঠানো হবে:\n${fmtList(sendItems)}\n\n━━━━━━━━━━━━━━\n🧾 পণ্যের মূল্য: ৳0 (Exchange)\n🚚 ডেলিভারি চার্জ (${loc}): ${fmtBDT(order.delivery_charge)}\n💰 সর্বমোট পরিশোধযোগ্য: ${fmtBDT(order.total)}\n📌 Payment: Cash on Delivery (Delivery charge only)\n📌 Status: Exchange Confirmed\n\nডেলিভারি ম্যান নতুন পার্সেলটি পৌঁছে দিলে পুরাতন প্রোডাক্টটি ভালোভাবে প্যাক করে তার হাতে বুঝিয়ে দেবেন এবং শুধু ডেলিভারি চার্জ পরিশোধ করবেন।\n🚚 সম্ভাব্য ডেলিভারি সময়: ২–৪ কার্যদিবস\n\nSheVeils-এর সঙ্গে থাকার জন্য ধন্যবাদ। 🌸`;
    }
    return `🔄 SheVeils Exchange Confirmed!\n\nDear ${order.name}, your exchange has been confirmed. 💖\n\n👤 Name: ${order.name}\n📞 Mobile: ${order.phone}\n📍 Address: ${order.address}\n\n↩️ Returned Item:\n${fmtList(returnItems)}\n\n📦 New Item to Send:\n${fmtList(sendItems)}\n\n━━━━━━━━━━━━━━\n🧾 Product Total: ৳0 (Exchange)\n🚚 Delivery Charge (${loc}): ${fmtBDT(order.delivery_charge)}\n💰 Total Payable: ${fmtBDT(order.total)}\n📌 Payment: Cash on Delivery (Delivery charge only)\n\n🚚 Estimated Delivery Time: 2–4 working days\nThank you for staying with SheVeils. 🌸`;
  }

  const lines = sendItems
    .map((it, i) => {
      const v = it.variant ? ` (${it.variant})` : '';
      return `${i + 1}. ${it.name}${v} — Size ${it.size} × ${it.qty} = ${fmtBDT(it.subtotal)}`;
    })
    .join('\n');

  const dText = order.is_free_delivery ? (isBn ? 'ফ্রি' : 'Free') : fmtBDT(order.delivery_charge);
  const dLabel = order.is_free_delivery
    ? ''
    : ` (${
        isBn
          ? order.location === 'inside'
            ? 'ঢাকা সিটির ভিতরে'
            : 'ঢাকা সিটির বাইরে'
          : order.location === 'inside'
            ? 'Inside Dhaka City'
            : 'Outside Dhaka City'
      })`;
  const disc =
    order.discount > 0
      ? isBn
        ? `\n🎁 ডিসকাউন্ট: -৳${order.discount}`
        : `\n🎁 Discount: -৳${order.discount}`
      : '';
  const rcpt = order.receipt_link
    ? isBn
      ? `\n\n🧾 ডিজিটাল রিসিপ্ট:\nঅবশ্যই রিসিপ্টটা চেক করবেন ${order.receipt_link}`
      : `\n\n🧾 Digital Receipt:\nPlease check the receipt: ${order.receipt_link}`
    : '';
  const notes = order.notes
    ? isBn
      ? `\n\n📝 নোট: ${order.notes}`
      : `\n\n📝 Notes: ${order.notes}`
    : '';

  const { advancePaid, codCollected, dueAmount: dueAmt } = getPaymentBreakdown(order);
  const advMethod =
    order.advance_method && order.advance_method !== 'cod'
      ? ` (${capitalizeMethod(order.advance_method)})`
      : '';
  let paymentInfo = '';
  if (advancePaid > 0 && dueAmt > 0) {
    paymentInfo = isBn
      ? `\n\n💵 অগ্রিম পরিশোধ: ৳${advancePaid}${advMethod}${codCollected > 0 ? `\n📦 ডেলিভারিতে আদায়: ৳${codCollected}` : ''}\n🔴 ডেলিভারির সময় দিতে হবে: ৳${dueAmt}`
      : `\n\n💵 Advance Paid: ৳${advancePaid}${advMethod}${codCollected > 0 ? `\n📦 COD Collected: ৳${codCollected}` : ''}\n🔴 Pay at delivery: ৳${dueAmt}`;
  } else if (dueAmt === 0 && (advancePaid > 0 || codCollected > 0)) {
    paymentInfo = isBn
      ? `\n\n✅ সম্পূর্ণ পেমেন্ট সম্পন্ন — আর কোনো টাকা দিতে হবে না`
      : `\n\n✅ Payment complete — nothing to pay at delivery`;
  } else if (codCollected > 0 && dueAmt > 0) {
    paymentInfo = isBn
      ? `\n\n📦 ডেলিভারিতে আদায়: ৳${codCollected}\n🔴 বাকি: ৳${dueAmt}`
      : `\n\n📦 COD Collected: ৳${codCollected}\n🔴 Remaining Due: ৳${dueAmt}`;
  } else {
    paymentInfo = isBn ? `\n\n📌 পেমেন্ট: Cash on Delivery` : `\n\n📌 Payment: Cash on Delivery`;
  }

  if (isBn) {
    return `🌸 SheVeils-এ আপনার অর্ডারটি সফলভাবে গ্রহণ করা হয়েছে!\n\nপ্রিয় ${order.name}, আপনার অর্ডারটি কনফার্ম করা হয়েছে। 💖\n\n📋 কাস্টমার ইনফরমেশন:\n👤 নাম: ${order.name}\n📞 মোবাইল: ${order.phone}\n📍 ঠিকানা: ${order.address}${notes}\n\n🛍️ আপনার অর্ডার:\n${lines}\n\n━━━━━━━━━━━━━━\n🧾 পণ্যের মোট মূল্য: ৳${order.product_total}\n🚚 ডেলিভারি চার্জ${dLabel}: ${dText}${disc}\n💰 সর্বমোট মূল্য: ৳${order.total}${paymentInfo}\n📌 স্ট্যাটাস: Confirmed\n\nশীঘ্রই আমাদের প্রতিনিধি আপনাকে ফোন করে অর্ডারটি ডেলিভারিতে পাঠাবেন।\n\n🚚 সম্ভাব্য ডেলিভারি সময়: ২–৪ কার্যদিবস${rcpt}\n\nSheVeils-এর সঙ্গে থাকার জন্য আন্তরিক ধন্যবাদ। 🌸`;
  }
  return `🌸 Your order has been successfully received at SheVeils!\n\nDear ${order.name}, your order has been confirmed. 💖\n\n📋 Customer Information:\n👤 Name: ${order.name}\n📞 Mobile: ${order.phone}\n📍 Address: ${order.address}${notes}\n\n🛍️ Your Order:\n${lines}\n\n━━━━━━━━━━━━━━\n🧾 Subtotal: ৳${order.product_total}\n🚚 Delivery Charge${dLabel}: ${dText}${disc}\n💰 Total Amount: ৳${order.total}${paymentInfo}\n📌 Status: Confirmed\n\nSoon our representative will call you to confirm the order and send it for delivery.\n\n🚚 Estimated Delivery Time: 2-4 working days${rcpt}\n\nThank you for staying with SheVeils. 🌸`;
}

export function buildOrderDetailsText(o: Order, lang: Lang): string {
  const isBn = lang === 'bn';
  const lines: string[] = [];
  lines.push(isBn ? `📋 অর্ডার ডিটেইলস (#${o.order_no})` : `📋 Order Details (#${o.order_no})`);
  lines.push((isBn ? '👤 নাম: ' : '👤 Name: ') + (o.name || ''));
  lines.push((isBn ? '📞 মোবাইল: ' : '📞 Phone: ') + (o.phone || ''));
  lines.push((isBn ? '📍 ঠিকানা: ' : '📍 Address: ') + (o.address || ''));
  lines.push(
    (isBn ? '🚚 ডেলিভারি: ' : '🚚 Delivery: ') +
      (o.location === 'inside'
        ? isBn
          ? 'ঢাকা সিটির ভিতরে'
          : 'Inside Dhaka City'
        : isBn
          ? 'ঢাকা সিটির বাইরে'
          : 'Outside Dhaka City'),
  );
  if (o.notes) lines.push((isBn ? '📝 নোট: ' : '📝 Notes: ') + o.notes);
  lines.push('');
  lines.push(isBn ? '🛍️ প্রোডাক্ট:' : '🛍️ Products:');
  (o.items || []).forEach((it, i) => {
    const v = it.variant ? ` (${it.variant})` : '';
    const tag = it.kind === 'return' ? (isBn ? ' [ফেরত]' : ' [Return]') : '';
    lines.push(
      `${i + 1}. ${it.name}${v} — ${isBn ? 'সাইজ' : 'Size'} ${it.size} × ${it.qty} = ${fmtBDT(it.subtotal)}${tag}`,
    );
  });
  lines.push('');
  lines.push((isBn ? '🧾 প্রোডাক্ট মোট: ' : '🧾 Subtotal: ') + fmtBDT(o.product_total));
  lines.push(
    (isBn ? '🚚 ডেলিভারি চার্জ: ' : '🚚 Delivery: ') +
      (o.is_free_delivery ? (isBn ? 'ফ্রি' : 'Free') : fmtBDT(o.delivery_charge)),
  );
  if (o.discount > 0) {
    lines.push((isBn ? '🎁 ডিসকাউন্ট: ' : '🎁 Discount: ') + '− ' + fmtBDT(o.discount));
  }
  lines.push((isBn ? '💰 সর্বমোট: ' : '💰 Total: ') + fmtBDT(o.total));

  const { advancePaid, codCollected, dueAmount: due } = getPaymentBreakdown(o);
  const advMethod =
    o.advance_method && o.advance_method !== 'cod' ? ` (${capitalizeMethod(o.advance_method)})` : '';
  if (advancePaid > 0) {
    lines.push((isBn ? '💵 অগ্রিম পরিশোধ: ' : '💵 Advance Paid: ') + fmtBDT(advancePaid) + advMethod);
  }
  if (codCollected > 0) {
    lines.push((isBn ? '📦 COD আদায়: ' : '📦 COD Collected: ') + fmtBDT(codCollected));
  }
  if (due > 0) {
    lines.push(
      (isBn ? '🔴 বাকি (ডেলিভারিতে): ' : '🔴 Due at delivery: ') +
        fmtBDT(due) +
        (advancePaid === 0 && codCollected === 0 ? ' (Cash on Delivery)' : ''),
    );
  } else {
    lines.push(isBn ? '✅ সম্পূর্ণ পরিশোধিত' : '✅ Fully Paid');
  }

  if (o.receipt_link) {
    lines.push('');
    lines.push((isBn ? '🧾 রিসিপ্ট: ' : '🧾 Receipt: ') + o.receipt_link);
  }
  return lines.join('\n');
}

export function buildQuotationText(params: {
  items: Array<{ name: string; qty: number; subtotal: number }>;
  location: 'inside' | 'outside';
  deliveryConfig: DeliverySettings;
  deliveryCharge: number;
  isFreeDelivery: boolean;
  discount: number;
  advance: number;
  lang: Lang;
}): string {
  const { items, location, deliveryConfig, deliveryCharge, isFreeDelivery, discount, advance, lang } =
    params;
  const isBn = lang === 'bn';
  if (items.length === 0) {
    return isBn ? 'প্রথমে একটি প্রোডাক্ট সিলেক্ট করুন।' : 'Please select a product first.';
  }
  const productTotal = items.reduce((s, i) => s + i.subtotal, 0);
  const origDel = deliveryConfig[location] ?? (location === 'inside' ? 80 : 120);
  const effectiveDel = isFreeDelivery ? 0 : deliveryCharge;
  const originalTotal = productTotal + origDel;
  const finalTotal = Math.max(0, productTotal + effectiveDel - discount);
  const effectiveAdv = Math.min(advance, finalTotal);
  const dueAmt = Math.max(0, finalTotal - effectiveAdv);

  const prefix = isBn ? 'ম্যাম, ' : "Ma'am, ";
  const itemLines = items
    .map((it) => {
      const qStr = isBn
        ? `${fmtBnDigits(it.qty, true).replace('৳', '')}টা`
        : `${it.qty} pcs`;
      return `${prefix}${qStr} ${it.name} ${fmtBnDigits(it.subtotal, isBn)}`;
    })
    .join('\n');

  const locName = isBn
    ? location === 'inside'
      ? 'ঢাকা সিটির ভিতরে'
      : 'ঢাকা সিটির বাইরে'
    : location === 'inside'
      ? 'Inside Dhaka City'
      : 'Outside Dhaka City';

  const delLine = isBn
    ? `ডেলিভারি চার্জ: ${locName} ${fmtBnDigits(origDel, true)}`
    : `Delivery Charge: ${locName} ${fmtBnDigits(origDel, false)}`;

  let msg = itemLines + '\n' + delLine + '\n\n';

  if (discount <= 0 && !isFreeDelivery) {
    msg += isBn
      ? `মোট ${fmtBnDigits(finalTotal, true)} হবে।`
      : `Total is ${fmtBnDigits(finalTotal, false)}.`;
  } else {
    msg += isBn
      ? `মোট ${fmtBnDigits(originalTotal, true)} হতো।\n`
      : `Original total was ${fmtBnDigits(originalTotal, false)}.\n`;
    if (isFreeDelivery && discount > 0) {
      msg += isBn
        ? `🎁 ডেলিভারি ফ্রি + ${fmtBnDigits(discount, true)} ডিসকাউন্ট — আপনার জন্য মাত্র ${fmtBnDigits(finalTotal, true)}।`
        : `🎁 Delivery is free + ${fmtBnDigits(discount, false)} discount — you pay only ${fmtBnDigits(finalTotal, false)}.`;
    } else if (isFreeDelivery) {
      msg += isBn
        ? `🎁 ডেলিভারি চার্জটা ফ্রি করে দিয়েছি — আপনার জন্য মাত্র ${fmtBnDigits(finalTotal, true)}।`
        : `🎁 Delivery is free — you pay only ${fmtBnDigits(finalTotal, false)}.`;
    } else {
      msg += isBn
        ? `🎁 ${fmtBnDigits(discount, true)} ডিসকাউন্ট দিয়েছি — আপনার জন্য মাত্র ${fmtBnDigits(finalTotal, true)}।`
        : `🎁 You got a ${fmtBnDigits(discount, false)} discount — you pay only ${fmtBnDigits(finalTotal, false)}.`;
    }
  }

  if (effectiveAdv > 0 && dueAmt > 0) {
    msg += isBn
      ? `\n\n💵 অগ্রিম ${fmtBnDigits(effectiveAdv, true)} দিলেই অর্ডার কনফার্ম।\n🔴 বাকি ${fmtBnDigits(dueAmt, true)} ডেলিভারির সময় দিলেই হবে।`
      : `\n\n💵 Pay ${fmtBnDigits(effectiveAdv, false)} advance to confirm.\n🔴 Remaining ${fmtBnDigits(dueAmt, false)} at delivery.`;
  } else if (effectiveAdv > 0 && dueAmt === 0) {
    msg += isBn ? `\n\n✅ সম্পূর্ণ পেমেন্ট সম্পন্ন।` : `\n\n✅ Fully paid.`;
  }

  msg += isBn
    ? `\n\nম্যাম, আপনি কি অর্ডারটি কনফার্ম করতে চাচ্ছেন?`
    : `\n\nMa'am, would you like to confirm this order?`;

  return msg;
}
