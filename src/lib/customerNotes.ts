import { normalizeBdPhone } from './phone';

export const CUSTOMER_NOTES_STORAGE_KEY = 'sheveils_customer_notes_v1';
export const CUSTOMER_NOTES_EVENT = 'sheveils:customer-notes-changed';

export interface CustomerNoteRecord {
  note: string;
  tags: string[];
  updatedAt: string;
}

export interface PresetCrmTag {
  id: string;
  bn: string;
  en: string;
  tone: 'danger' | 'warn' | 'good' | 'info';
}

export const PRESET_CRM_TAGS: PresetCrmTag[] = [
  {
    id: 'advance_required',
    bn: 'অ্যাডভান্স ছাড়া পাঠাবেন না',
    en: 'Advance Required',
    tone: 'danger',
  },
  {
    id: 'vip_priority',
    bn: 'VIP অগ্রাধিকার',
    en: 'VIP Priority',
    tone: 'warn',
  },
  {
    id: 'call_before',
    bn: 'পাঠানোর আগে কল করুন',
    en: 'Call Before Ship',
    tone: 'info',
  },
  {
    id: 'frequent_return',
    bn: 'রিটার্ন প্রবণতা',
    en: 'Return Prone',
    tone: 'danger',
  },
  {
    id: 'trusted_buyer',
    bn: 'বিশ্বস্ত ক্রেতা',
    en: 'Trusted Buyer',
    tone: 'good',
  },
];

export function resolveCustomerNoteKey(rawKeyOrPhone: string): string {
  const clean = String(rawKeyOrPhone || '').trim();
  if (!clean) return '';
  if (clean.startsWith('p:') || clean.startsWith('n:') || clean.startsWith('u:')) {
    return clean;
  }
  const norm = normalizeBdPhone(clean);
  if (norm && norm.length >= 8) return `p:${norm}`;
  return `n:${clean.toLowerCase()}`;
}

export function getAllCustomerNotes(): Record<string, CustomerNoteRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CUSTOMER_NOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, CustomerNoteRecord> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const rec = v as Partial<CustomerNoteRecord>;
      const note = typeof rec.note === 'string' ? rec.note.slice(0, 500) : '';
      const tags = Array.isArray(rec.tags)
        ? rec.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 10)
        : [];
      if (note.trim() || tags.length > 0) {
        out[k] = {
          note,
          tags,
          updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeAllNotes(next: Record<string, CustomerNoteRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CUSTOMER_NOTES_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(CUSTOMER_NOTES_EVENT));
  } catch {
    // ignore quota errors
  }
}

export function readCustomerNote(keyOrPhone: string): CustomerNoteRecord | null {
  const key = resolveCustomerNoteKey(keyOrPhone);
  if (!key) return null;
  const all = getAllCustomerNotes();
  return all[key] || null;
}

export function saveCustomerNote(
  keyOrPhone: string,
  payload: { note: string; tags: string[] },
): CustomerNoteRecord | null {
  const key = resolveCustomerNoteKey(keyOrPhone);
  if (!key) return null;
  const all = getAllCustomerNotes();
  const cleanNote = String(payload.note || '').trim().slice(0, 500);
  const cleanTags = Array.from(
    new Set(
      (payload.tags || [])
        .map((t) => String(t || '').trim())
        .filter((t) => t.length > 0)
        .slice(0, 10),
    ),
  );
  if (!cleanNote && cleanTags.length === 0) {
    delete all[key];
    writeAllNotes(all);
    return null;
  }
  const rec: CustomerNoteRecord = {
    note: cleanNote,
    tags: cleanTags,
    updatedAt: new Date().toISOString(),
  };
  all[key] = rec;
  writeAllNotes(all);
  return rec;
}

export function importCustomerNotes(
  incoming: Record<string, CustomerNoteRecord>,
): number {
  const existing = getAllCustomerNotes();
  let merged = 0;
  for (const [k, v] of Object.entries(incoming || {})) {
    if (!v || typeof v !== 'object') continue;
    const note = typeof v.note === 'string' ? v.note.trim().slice(0, 500) : '';
    const tags = Array.isArray(v.tags)
      ? Array.from(new Set(v.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0))).slice(0, 10)
      : [];
    if (!note && tags.length === 0) continue;
    existing[k] = {
      note,
      tags,
      updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : new Date().toISOString(),
    };
    merged += 1;
  }
  writeAllNotes(existing);
  return merged;
}

export function buildInactiveOfferMessage(customerName: string, daysInactive: number, lang: 'bn' | 'en'): string {
  const safeName = (customerName || '').trim() || (lang === 'bn' ? 'প্রিয় ক্রেতা' : 'valued customer');
  if (lang === 'bn') {
    return `আসসালামু আলাইকুম ${safeName} আপু,\nঅনেকদিন (${daysInactive} দিন) পর আপনাকে মনে পড়ল! SheVeils-এর নতুন কালেকশন এসেছে। আপনার জন্য বিশেষ ডেলিভারি ছাড়/অফার রাখা হয়েছে। নতুন ডিজাইন দেখতে চাইলে রিপ্লাই করুন।`;
  }
  return `Assalamu Alaikum ${safeName},\nIt has been ${daysInactive} days since your last order with SheVeils! We have fresh arrivals and a special returning-customer offer waiting for you. Reply to view our latest collection.`;
}
