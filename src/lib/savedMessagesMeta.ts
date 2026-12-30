import type { SavedMessage, SavedMessageCategory } from '@/types';

export interface SavedMessageCategoryOption {
  id: SavedMessageCategory;
  bn: string;
  en: string;
  shortBn: string;
  shortEn: string;
}

export const SAVED_MESSAGE_CATEGORIES: readonly SavedMessageCategoryOption[] = [
  {
    id: 'order',
    bn: 'অর্ডার ও পেমেন্ট',
    en: 'Orders',
    shortBn: 'অর্ডার ও পেমেন্ট',
    shortEn: 'Orders',
  },
  {
    id: 'courier',
    bn: 'কুরিয়ার/পার্সেল',
    en: 'Courier',
    shortBn: 'কুরিয়ার আপডেট',
    shortEn: 'Courier',
  },
  {
    id: 'offer',
    bn: 'অফার ও প্রোমো',
    en: 'Offers',
    shortBn: 'অফার / প্রোমো',
    shortEn: 'Offers',
  },
  {
    id: 'greeting',
    bn: 'শুভেচ্ছা/সাধারণ',
    en: 'General',
    shortBn: 'সাধারণ রিপ্লাই',
    shortEn: 'General',
  },
] as const;

export const VALID_MESSAGE_CATEGORIES = new Set<SavedMessageCategory>([
  'order',
  'courier',
  'offer',
  'greeting',
]);

export function isSavedMessageCategory(val: unknown): val is SavedMessageCategory {
  return typeof val === 'string' && VALID_MESSAGE_CATEGORIES.has(val as SavedMessageCategory);
}

export interface LocalSavedMessageMeta {
  category?: SavedMessageCategory;
  is_pinned?: boolean;
}

export interface SavedMessageDraft {
  composerOpen: boolean;
  title: string;
  body: string;
  category: SavedMessageCategory;
}

const META_STORAGE_KEY = 'sheveils_saved_msg_meta_v1';
const DRAFT_STORAGE_KEY = 'sheveils_saved_msg_draft_v1';

export function readLocalMessageMetaMap(): Record<string, LocalSavedMessageMeta> {
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalSavedMessageMeta>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalMessageMetaMap(map: Record<string, LocalSavedMessageMeta>): void {
  try {
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function setLocalMessageMeta(id: string, patch: LocalSavedMessageMeta): void {
  if (!id) return;
  const map = readLocalMessageMetaMap();
  map[id] = { ...(map[id] || {}), ...patch };
  writeLocalMessageMetaMap(map);
}

export function removeLocalMessageMeta(id: string): void {
  if (!id) return;
  const map = readLocalMessageMetaMap();
  if (!(id in map)) return;
  delete map[id];
  writeLocalMessageMetaMap(map);
}

export function remapLocalMessageMeta(fromId: string, toId: string): void {
  if (!fromId || !toId || fromId === toId) return;
  const map = readLocalMessageMetaMap();
  if (!(fromId in map)) return;
  map[toId] = { ...(map[toId] || {}), ...map[fromId] };
  delete map[fromId];
  writeLocalMessageMetaMap(map);
}

export function readSavedMessageDraft(): SavedMessageDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedMessageDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      composerOpen: Boolean(parsed.composerOpen),
      title: typeof parsed.title === 'string' ? parsed.title : '',
      body: typeof parsed.body === 'string' ? parsed.body : '',
      category: isSavedMessageCategory(parsed.category) ? parsed.category : 'greeting',
    };
  } catch {
    return null;
  }
}

export function writeSavedMessageDraft(draft: SavedMessageDraft): void {
  try {
    if (!draft.title && !draft.body && !draft.composerOpen) {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      return;
    }
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export function clearSavedMessageDraft(): void {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function guessMessageCategory(
  msg: Pick<SavedMessage, 'title' | 'body'>,
): SavedMessageCategory {
  const hay = `${msg.title} ${msg.body}`.toLowerCase();
  // Check explicit offer/promo keywords before courier so "ফ্রি ডেলিভারি অফার" stays in Offers
  if (/অফার|ছাড়|ডিসকাউন্ট|discount|offer|sale|eid|promo|কুপন|coupon/.test(hay)) return 'offer';
  if (/কুরিয়ার|কুরিয়ার|পার্সেল|ডেলিভারি|dispatch|courier|parcel|track|tracking/.test(hay)) {
    return 'courier';
  }
  if (/অর্ডার|কনফার্ম|পেমেন্ট|বিকাশ|নগদ|order|confirm|bkash|nagad|advance|cod/.test(hay)) {
    return 'order';
  }
  return 'greeting';
}

export function resolveMessageCategory(
  msg: Pick<SavedMessage, 'id' | 'title' | 'body' | 'category'>,
  metaMap?: Record<string, LocalSavedMessageMeta>,
): SavedMessageCategory {
  if (isSavedMessageCategory(msg.category)) return msg.category;
  const localCat = metaMap ? metaMap[msg.id]?.category : undefined;
  if (isSavedMessageCategory(localCat)) return localCat;
  return guessMessageCategory(msg);
}

export function getCategoryLabel(
  category: SavedMessageCategory,
  lang: 'bn' | 'en',
  short = false,
): string {
  const found = SAVED_MESSAGE_CATEGORIES.find((c) => c.id === category);
  if (!found) return lang === 'bn' ? 'সাধারণ রিপ্লাই' : 'General';
  if (short) return lang === 'bn' ? found.shortBn : found.shortEn;
  return lang === 'bn' ? found.bn : found.en;
}

export function applyLocalMetaToMessages(
  rows: SavedMessage[],
  metaMap = readLocalMessageMetaMap(),
): SavedMessage[] {
  return rows.map((m) => {
    const local = metaMap[m.id];
    const category = isSavedMessageCategory(m.category)
      ? m.category
      : isSavedMessageCategory(local?.category)
        ? local.category
        : undefined;
    const is_pinned =
      typeof m.is_pinned === 'boolean' ? m.is_pinned : Boolean(local?.is_pinned);
    return {
      ...m,
      ...(category ? { category } : {}),
      is_pinned,
    };
  });
}

export function sortSavedMessages(list: SavedMessage[]): SavedMessage[] {
  return [...list].sort((a, b) => {
    const pinDiff = (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    const sortDiff = (Number(a.sort) || 0) - (Number(b.sort) || 0);
    if (sortDiff !== 0) return sortDiff;
    return a.id.localeCompare(b.id);
  });
}
