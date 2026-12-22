import type { StudioFontOption } from './studioTemplates';

export interface StoredCustomFont {
  id: string;
  label: string;
  familyName: string;
  fileName: string;
  data: ArrayBuffer;
  addedAt: number;
}

const DB_NAME = 'sheveils_studio_fonts_db';
const DB_VERSION = 1;
const STORE_NAME = 'fonts';

const loadedCustomFonts = new Map<string, StudioFontOption>();
let initPromise: Promise<StudioFontOption[]> | null = null;

function openFontDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open font storage'));
  });
}

function sanitizeFontLabel(fileName: string): string {
  return fileName
    .replace(/\.(ttf|otf|woff2?)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32) || 'Custom Font';
}

function makeFamilyToken(id: string): string {
  return `SVCustom_${id.replace(/[^a-zA-Z0-9]/g, '')}`;
}

async function registerFontFace(record: StoredCustomFont): Promise<StudioFontOption> {
  const familyName = record.familyName || makeFamilyToken(record.id);
  const face = new FontFace(familyName, record.data.slice(0));
  const loaded = await face.load();
  document.fonts.add(loaded);
  const option: StudioFontOption = {
    id: record.id,
    label: record.label,
    family: `"${familyName}", "Noto Sans Bengali", sans-serif`,
    lang: 'both',
    weightDefault: 400,
    isCustom: true,
  };
  loadedCustomFonts.set(record.id, option);
  return option;
}

export function getLoadedCustomFonts(): StudioFontOption[] {
  return Array.from(loadedCustomFonts.values());
}

export async function loadCustomStudioFontsOnce(): Promise<StudioFontOption[]> {
  if (typeof indexedDB === 'undefined' || typeof FontFace === 'undefined') {
    return [];
  }
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const db = await openFontDb();
      const records = await new Promise<StoredCustomFont[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result || []) as StoredCustomFont[]);
        req.onerror = () => reject(req.error);
      });
      const out: StudioFontOption[] = [];
      for (const rec of records.sort((a, b) => a.addedAt - b.addedAt)) {
        try {
          out.push(await registerFontFace(rec));
        } catch {
          // Ignore single corrupted font record
        }
      }
      return out;
    } catch {
      return [];
    }
  })();
  return initPromise;
}

export async function addCustomStudioFont(
  file: File,
  customLabel?: string,
): Promise<StudioFontOption> {
  if (typeof FontFace === 'undefined') {
    throw new Error('This browser does not support custom font loading');
  }
  const lower = file.name.toLowerCase();
  if (!/\.(ttf|otf|woff2?)$/.test(lower)) {
    throw new Error('Only .ttf, .otf, .woff, or .woff2 font files are supported');
  }
  const data = await file.arrayBuffer();
  const id = `cf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const familyName = makeFamilyToken(id);
  const label = (customLabel || '').trim() || sanitizeFontLabel(file.name);

  const record: StoredCustomFont = {
    id,
    label,
    familyName,
    fileName: file.name,
    data,
    addedAt: Date.now(),
  };

  // Validate by loading via FontFace BEFORE storing in IndexedDB
  const option = await registerFontFace(record);

  if (typeof indexedDB !== 'undefined') {
    try {
      const db = await openFontDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Keep working in-session even if IndexedDB is restricted
    }
  }
  return option;
}

export async function removeCustomStudioFont(id: string): Promise<void> {
  loadedCustomFonts.delete(id);
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openFontDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage errors
  }
}
