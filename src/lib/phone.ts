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
