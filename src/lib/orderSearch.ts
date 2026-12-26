import type { Order } from '@/types';

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/**
 * Converts Bengali numerals (০-৯) to ASCII (0-9), canonicalizes Bengali Unicode forms
 * (so Ridmik/Gboard/Avro keyboards match identically), collapses whitespace, lowercases.
 */
export function normalizeSearchInput(raw: string): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, '\u09DF') // য + ় -> য়
    .replace(/\u09A1\u09BC/g, '\u09DC') // ড + ় -> ড়
    .replace(/\u09A2\u09BC/g, '\u09DD') // ঢ + ় -> ঢ়
    .replace(/[০-৯]/g, (ch) => BN_DIGIT_MAP[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Strips non-digits after converting Bengali digits.
 */
export function extractSearchDigits(raw: string): string {
  return normalizeSearchInput(raw).replace(/\D/g, '');
}

/**
 * Normalizes a BD phone search fragment (e.g. "+880 1712-345" -> "01712345").
 */
export function normalizeBdPhoneFragment(raw: string): string {
  const digits = extractSearchDigits(raw);
  if (digits.startsWith('8801')) return digits.slice(2);
  if (digits.startsWith('880') && digits.length >= 11) return digits.slice(2);
  return digits;
}

/**
 * Escapes characters that have special meaning inside PostgREST ilike / or filter strings.
 */
export function sanitizePostgrestToken(token: string): string {
  return token.replace(/[,()*%\\]/g, '').trim();
}

export type ParsedOrderSearch =
  | { kind: 'empty' }
  | { kind: 'order_no'; orderNo: number; raw: string }
  | { kind: 'phone'; digits: string; raw: string }
  | { kind: 'digits'; digits: string; num: number; raw: string }
  | { kind: 'text'; tokens: string[]; normalized: string; raw: string };

export function parseOrderSearch(raw: string): ParsedOrderSearch {
  const normalized = normalizeSearchInput(raw);
  if (!normalized) return { kind: 'empty' };

  // Explicit order number lookup: "#123" or "# 123"
  const hashMatch = normalized.match(/^#\s*(\d+)$/);
  if (hashMatch) {
    const orderNo = Number(hashMatch[1]);
    if (Number.isFinite(orderNo) && orderNo > 0) {
      return { kind: 'order_no', orderNo, raw: normalized };
    }
  }

  // Pure phone-like input (digits with optional +, spaces, hyphens, parentheses)
  const phoneCharsOnly = /^[\d+\-()\s]+$/.test(normalized);
  if (phoneCharsOnly) {
    const digits = normalizeBdPhoneFragment(normalized);
    if (!digits) return { kind: 'empty' };

    // Starts with BD phone prefix (01..., +8801...) or 6+ digits -> phone search
    if (
      normalized.startsWith('+') ||
      digits.startsWith('01') ||
      (digits.startsWith('0') && digits.length >= 3) ||
      digits.length >= 6
    ) {
      return { kind: 'phone', digits, raw: normalized };
    }

    // 1-5 digits not starting with 01 -> prioritize exact order_no; allow phone match only when 4-5 digits & no exact order_no
    const num = Number(digits);
    return { kind: 'digits', digits, num, raw: normalized };
  }

  // Multi-word / text search (AND across tokens)
  const tokens = normalized
    .split(/\s+/)
    .map((t) => t.replace(/^[#]+/, '').trim())
    .filter(Boolean);

  if (tokens.length === 0) return { kind: 'empty' };

  return {
    kind: 'text',
    tokens,
    normalized,
    raw: normalized,
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isShortLatinToken(token: string): boolean {
  return token.length <= 3 && /^[a-z0-9]+$/.test(token);
}

function matchWordStart(haystack: string, token: string): boolean {
  if (!haystack || !token) return false;
  if (haystack.startsWith(token)) return true;
  const re = new RegExp(`(?:^|[\\s,._\\-/()#+])${escapeRegExp(token)}`);
  return re.test(haystack);
}

function scoreFieldMatch(field: string, token: string, baseWeight: number): number {
  if (!field || !token) return 0;
  if (field === token) return baseWeight + 50;
  if (field.startsWith(token)) return baseWeight + 35;
  if (matchWordStart(field, token)) return baseWeight + 20;
  // For very short ASCII tokens (e.g. "ali", "joy", "red"), require word-boundary start to avoid noisy hits like "quality" or "salim"
  if (isShortLatinToken(token)) return 0;
  if (field.includes(token)) return baseWeight;
  return 0;
}

/**
 * Returns a positive relevance score if `order` strictly matches `parsed`, or 0 if it does NOT match.
 */
export function scoreOrderSearchMatch(
  order: Order,
  parsed: ParsedOrderSearch,
): number {
  if (parsed.kind === 'empty') return 1;

  const orderNo = Number(order.order_no) || 0;
  const phoneNorm = normalizeBdPhoneFragment(order.phone_norm || order.phone || '');
  const phoneRawDigits = extractSearchDigits(order.phone || '');

  if (parsed.kind === 'order_no') {
    return orderNo === parsed.orderNo ? 1000 : 0;
  }

  if (parsed.kind === 'phone') {
    if (!parsed.digits) return 0;
    if (phoneNorm === parsed.digits || phoneRawDigits === parsed.digits) return 1000;
    if (phoneNorm.startsWith(parsed.digits) || phoneRawDigits.startsWith(parsed.digits)) return 800;
    if (phoneNorm.endsWith(parsed.digits) || phoneRawDigits.endsWith(parsed.digits)) return 700;
    if (phoneNorm.includes(parsed.digits) || phoneRawDigits.includes(parsed.digits)) return 500;
    return 0;
  }

  if (parsed.kind === 'digits') {
    // Exact order_no match always wins strongly (tier 1000)
    if (orderNo > 0 && orderNo === parsed.num) return 1000;
    // Allow 4-5 digit suffix/substring phone match ONLY as fallback tier (tier 400)
    if (parsed.digits.length >= 4) {
      if (phoneNorm.endsWith(parsed.digits) || phoneRawDigits.endsWith(parsed.digits)) return 450;
      if (phoneNorm.includes(parsed.digits) || phoneRawDigits.includes(parsed.digits)) return 400;
    }
    return 0;
  }

  // Text / multi-word search: ALL tokens must match at least one structured field (strict AND)
  const name = normalizeSearchInput(order.name || '');
  const address = normalizeSearchInput(order.address || '');
  const creator = normalizeSearchInput(order.created_by_name || '');
  const itemsText = (order.items || [])
    .map((it) => normalizeSearchInput(`${it.name || ''} ${it.short || ''} ${it.variant || ''} ${it.size || ''}`))
    .filter(Boolean)
    .join(' ');
  const orderNoStr = orderNo > 0 ? String(orderNo) : '';

  let totalScore = 0;
  for (const token of parsed.tokens) {
    let bestTokenScore = 0;

    // Numeric token inside mixed search (e.g. "rahima 102" or "mirpur 10")
    if (/^\d+$/.test(token)) {
      if (orderNoStr && orderNoStr === token) {
        bestTokenScore = Math.max(bestTokenScore, 140);
      } else if (token.length >= 6 && (phoneNorm.includes(token) || phoneRawDigits.includes(token))) {
        bestTokenScore = Math.max(bestTokenScore, 120);
      } else if (token.length >= 4 && phoneNorm.endsWith(token)) {
        bestTokenScore = Math.max(bestTokenScore, 100);
      }
      bestTokenScore = Math.max(
        bestTokenScore,
        scoreFieldMatch(address, token, 50),
        scoreFieldMatch(name, token, 50),
        scoreFieldMatch(itemsText, token, 40),
      );
    } else {
      bestTokenScore = Math.max(
        scoreFieldMatch(name, token, 100),
        scoreFieldMatch(itemsText, token, 70),
        scoreFieldMatch(address, token, 60),
        scoreFieldMatch(creator, token, 45),
      );
    }

    if (bestTokenScore === 0) return 0;
    totalScore += bestTokenScore;
  }

  // Exact full-name phrase bonus
  if (name === parsed.normalized) {
    totalScore += 200;
  } else if (name.includes(parsed.normalized)) {
    totalScore += 60;
  }

  return totalScore;
}

/**
 * Filters and ranks orders strictly by the search query.
 * For short numeric queries (e.g. "105"), if exact order #105 exists,
 * ONLY exact order #105 is returned — no unrelated phone/address noise!
 */
export function filterAndSortOrdersBySearch(orders: Order[], rawQuery: string): Order[] {
  const parsed = parseOrderSearch(rawQuery);
  if (parsed.kind === 'empty') return orders;

  const scored: Array<{ order: Order; score: number }> = [];
  let hasExactOrderNo = false;

  for (const order of orders) {
    const score = scoreOrderSearchMatch(order, parsed);
    if (score > 0) {
      if (parsed.kind === 'digits' && score >= 1000) {
        hasExactOrderNo = true;
      }
      scored.push({ order, score });
    }
  }

  const finalList =
    parsed.kind === 'digits' && hasExactOrderNo
      ? scored.filter((item) => item.score >= 1000)
      : scored;

  finalList.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(b.order.created_at || '').localeCompare(String(a.order.created_at || ''));
  });

  return finalList.map((item) => item.order);
}
