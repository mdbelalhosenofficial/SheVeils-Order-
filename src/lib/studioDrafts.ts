import type { MagnifierState, StudioDocument } from './studioTemplates';

export interface StudioDraft {
  id: string;
  title: string;
  updatedAt: number;
  formatId: string;
  thumbnailDataUrl: string;
  doc: StudioDocument;
  magnifier: MagnifierState;
}

const DB_NAME = 'sheveils-studio-drafts-v1';
const STORE_NAME = 'drafts';
const MAX_DRAFTS = 24;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open drafts DB'));
  });
}

export async function listStudioDrafts(): Promise<StudioDraft[]> {
  try {
    const db = await openDb();
    return await new Promise<StudioDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as StudioDraft[];
        items.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveStudioDraft(draft: StudioDraft): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save draft'));
  });

  // Trim oldest drafts beyond MAX_DRAFTS
  try {
    const all = await listStudioDrafts();
    if (all.length > MAX_DRAFTS) {
      const toRemove = all.slice(MAX_DRAFTS);
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of toRemove) {
        store.delete(item.id);
      }
    }
  } catch {
    // Non-fatal
  }
}

export async function deleteStudioDraft(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not delete draft'));
  });
}

export function makeDraftThumbnail(sourceCanvas: HTMLCanvasElement): string {
  try {
    const maxEdge = 280;
    const scale = maxEdge / Math.max(sourceCanvas.width || 1, sourceCanvas.height || 1);
    const w = Math.max(60, Math.round(sourceCanvas.width * scale));
    const h = Math.max(60, Math.round(sourceCanvas.height * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.78);
  } catch {
    return '';
  }
}
