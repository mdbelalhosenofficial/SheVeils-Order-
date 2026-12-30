import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyLocalMetaToMessages,
  clearSavedMessageDraft,
  guessMessageCategory,
  readLocalMessageMetaMap,
  readSavedMessageDraft,
  remapLocalMessageMeta,
  resolveMessageCategory,
  setLocalMessageMeta,
  sortSavedMessages,
  writeSavedMessageDraft,
} from '../savedMessagesMeta';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('savedMessagesMeta', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('prioritizes explicit offer keywords over courier when classifying free-delivery offers', () => {
    expect(
      guessMessageCategory({
        title: 'ঈদ অফার',
        body: '২টি নিলে ডেলিভারি ফ্রি! সীমিত সময়ের অফার।',
      }),
    ).toBe('offer');

    expect(
      guessMessageCategory({
        title: 'পার্সেল আপডেট',
        body: 'আপনার পার্সেলটি কুরিয়ারে পাঠানো হয়েছে।',
      }),
    ).toBe('courier');

    expect(
      guessMessageCategory({
        title: 'অর্ডার কনফার্মেশন',
        body: 'অ্যাডভান্স বিকাশ করলে অর্ডার কনফার্ম হবে।',
      }),
    ).toBe('order');
  });

  it('prefers explicit DB category, then local meta override, then keyword guess', () => {
    setLocalMessageMeta('m2', { category: 'offer', is_pinned: true });
    const meta = readLocalMessageMetaMap();

    expect(
      resolveMessageCategory(
        { id: 'm1', title: 'অফার', body: 'ডিসকাউন্ট', category: 'order' },
        meta,
      ),
    ).toBe('order');

    expect(
      resolveMessageCategory(
        { id: 'm2', title: 'সাধারণ লেখা', body: 'ধন্যবাদ সাথে থাকার জন্য' },
        meta,
      ),
    ).toBe('offer');

    expect(
      resolveMessageCategory(
        { id: 'm3', title: 'সালাম', body: 'আসসালামু আলাইকুম' },
        meta,
      ),
    ).toBe('greeting');
  });

  it('remaps local metadata when a temp message receives a real server ID', () => {
    setLocalMessageMeta('temp-123', { category: 'courier', is_pinned: true });
    remapLocalMessageMeta('temp-123', 'uuid-999');

    const overlaid = applyLocalMetaToMessages([
      { id: 'uuid-999', title: 'Test', body: 'Hello', sort: 2 },
    ]);
    expect(overlaid[0].category).toBe('courier');
    expect(overlaid[0].is_pinned).toBe(true);
    expect(readLocalMessageMetaMap()['temp-123']).toBeUndefined();
  });

  it('sorts pinned messages before unpinned messages, then by sort ascending', () => {
    const sorted = sortSavedMessages([
      { id: 'c', title: 'C', body: '', sort: 1, is_pinned: false },
      { id: 'a', title: 'A', body: '', sort: 5, is_pinned: true },
      { id: 'b', title: 'B', body: '', sort: 2, is_pinned: true },
      { id: 'd', title: 'D', body: '', sort: 0, is_pinned: false },
    ]);
    expect(sorted.map((m) => m.id)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('persists and clears composer drafts safely', () => {
    writeSavedMessageDraft({
      composerOpen: true,
      title: 'Eid Promo',
      body: '10% off',
      category: 'offer',
    });
    expect(readSavedMessageDraft()).toEqual({
      composerOpen: true,
      title: 'Eid Promo',
      body: '10% off',
      category: 'offer',
    });
    clearSavedMessageDraft();
    expect(readSavedMessageDraft()).toBeNull();
  });
});
