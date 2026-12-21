/**
 * Extract primary phone number from comma/slash/newline-separated string.
 */
export function getFirstPhone(raw?: string | null): string {
  if (!raw) return '';
  const parts = String(raw)
    .split(/[,;/\n\r|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    const digits = part.replace(/\D/g, '');
    if (digits.length >= 10) return part;
  }
  return String(raw).trim();
}

/**
 * Normalize a Bangladesh mobile number to canonical 11-digit `01XXXXXXXXX` format.
 * Converts `+8801XXXXXXXXX` or `8801XXXXXXXXX` or `1XXXXXXXXX` -> `01XXXXXXXXX`.
 */
export function normalizeBdPhone(raw?: string | null): string {
  const first = getFirstPhone(raw);
  const digits = first.replace(/\D/g, '');
  if (!digits) return '';
  if (/^8801\d{9}$/.test(digits)) {
    return digits.slice(2); // 01XXXXXXXXX
  }
  if (/^01\d{9}$/.test(digits)) {
    return digits;
  }
  if (/^1\d{9}$/.test(digits)) {
    return '0' + digits;
  }
  if (digits.length >= 11 && /^01\d{9}$/.test(digits.slice(-11))) {
    return digits.slice(-11);
  }
  return digits;
}

/**
 * Validate whether the input contains a valid Bangladesh mobile number (01[3-9]XXXXXXXX).
 */
export function isValidBdPhone(raw?: string | null): boolean {
  const norm = normalizeBdPhone(raw);
  return /^01[3-9]\d{8}$/.test(norm);
}

/**
 * Format input string cleanly: auto-convert leading +880 / 880 in the primary number to 01...
 */
export function formatBdPhoneInput(raw: string): string {
  if (!raw) return '';
  // Convert +8801... or 8801... at start of any comma-separated segment into 01...
  return raw.replace(/(^|[,;\s/]+)(?:\+?88)(01\d{9})/g, '$1$2');
}

/**
 * Return tel: href safe digits.
 */
export function getTelHref(raw?: string | null): string {
  const norm = normalizeBdPhone(raw);
  if (/^01\d{9}$/.test(norm)) return `tel:${norm}`;
  const cleaned = getFirstPhone(raw).replace(/[^0-9+]/g, '');
  return `tel:${cleaned}`;
}

/**
 * Return WhatsApp-ready international phone digits (e.g. 01XXXXXXXXX -> 8801XXXXXXXXX).
 */
export function getWhatsAppPhone(raw?: string | null): string {
  const norm = normalizeBdPhone(raw);
  if (/^01[3-9]\d{8}$/.test(norm)) {
    return `88${norm}`;
  }
  const digits = getFirstPhone(raw).replace(/\D/g, '');
  if (/^8801[3-9]\d{8}$/.test(digits)) return digits;
  return digits.length >= 10 ? digits : '';
}

function getProductNounBn(productNames: string): string {
  const n = productNames.toLowerCase();
  if (n.includes('niqab') || n.includes('নিকাব')) return 'নিকাবটির';
  if (n.includes('hijab') || n.includes('হিজাব')) return 'হিজাবটির';
  if (n.includes('abaya') || n.includes('আবায়া') || n.includes('আবায়া') || n.includes('বোরকা')) {
    return 'আবায়াটির';
  }
  return 'পণ্যটির';
}

/**
 * Build a warm, natural, personalized Bengali WhatsApp message based on order status,
 * customer name, and ordered product(s).
 */
export function buildOrderWhatsAppMessage(order: {
  name?: string | null;
  order_no?: number;
  status?: string | null;
  items?: Array<{ kind?: string; name?: string | null }>;
}): string {
  const rawName = String(order.name || '').trim();
  const cleanName = rawName && !/^\d+$/.test(rawName) ? rawName : '';
  const greeting = cleanName
    ? `আসসালামু আলাইকুম, ${cleanName} 🌸`
    : 'আসসালামু আলাইকুম 🌸';

  const productList = Array.from(
    new Set(
      (order.items || [])
        .filter((it) => it.kind !== 'return')
        .map((it) => String(it.name || '').trim())
        .filter(Boolean),
    ),
  );
  const productsText = productList.length > 0 ? productList.join(' ও ') : 'পণ্য';
  const itemNoun = getProductNounBn(productsText);

  const st = String(order.status || '').toLowerCase();
  if (!st.includes('delivered')) {
    return '';
  }

  return [
    greeting,
    `আপনি আমাদের SheVeils পেজ থেকে ${productsText} অর্ডার করেছিলেন। আশা করি পার্সেলটি হাতে পেয়েছেন।`,
    `${itemNoun} কাপড় ও ফিনিশিং কেমন লেগেছে—একটু জানাবেন কি? আপনার মতামত আমাদের জন্য অনেক মূল্যবান।`,
  ].join('\n\n');
}

/**
 * Return direct WhatsApp / WhatsApp Business deep link URL with pre-filled text.
 */
export function getWhatsAppBusinessHref(rawPhone?: string | null, message?: string): string {
  const phone = getWhatsAppPhone(rawPhone);
  if (!phone) return '';
  const textParam = message ? `&text=${encodeURIComponent(message)}` : '';
  return `https://api.whatsapp.com/send?phone=${phone}${textParam}`;
}

/**
 * Check if an address looks reasonably complete (e.g. at least 6 chars and ideally contains comma/space-separated parts).
 */
export function checkAddressQuality(address: string): { valid: boolean; warning: boolean } {
  const trimmed = address.trim();
  if (trimmed.length < 5) return { valid: false, warning: true };
  const parts = trimmed.split(/[,\n]+/).map((p) => p.trim()).filter(Boolean);
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  // Warn if fewer than 2 address segments and fewer than 3 words (e.g. missing thana/district)
  const warning = parts.length < 2 && wordCount < 3;
  return { valid: true, warning };
}
