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
export const STUDIO_FONT_CACHE_NAME = 'sheveils-studio-fonts-v1';

// Exact Google Fonts CSS2 specs — fetched individually ON DEMAND & cached permanently in Cache Storage.
const GOOGLE_FONT_SPECS: Record<string, string> = {
  'Anek Bangla': 'Anek+Bangla:wght@600;700;800',
  Atma: 'Atma:wght@600;700',
  'Baloo Da 2': 'Baloo+Da+2:wght@600;700;800',
  'Bebas Neue': 'Bebas+Neue',
  Cinzel: 'Cinzel:wght@600;700;800',
  'Cormorant Garamond': 'Cormorant+Garamond:ital,wght@0,600;0,700;1,600',
  Galada: 'Galada',
  'Hind Siliguri': 'Hind+Siliguri:wght@500;600;700',
  Mina: 'Mina:wght@400;700',
  'Noto Serif Bengali': 'Noto+Serif+Bengali:wght@600;700;800',
  Oswald: 'Oswald:wght@500;600;700',
  Pacifico: 'Pacifico',
  'Playfair Display': 'Playfair+Display:ital,wght@0,600;0,700;0,800;1,600',
  'Plus Jakarta Sans': 'Plus+Jakarta+Sans:wght@500;700;800',
  'Tiro Bangla': 'Tiro+Bangla:ital@0;1',
};

const CORE_DEFAULT_FONTS = ['Hind Siliguri', 'Playfair Display'];

const loadedCustomFonts = new Map<string, StudioFontOption>();
const loadedGoogleFamilies = new Set<string>();
const inFlightGoogleFonts = new Map<string, Promise<boolean>>();
let initPromise: Promise<StudioFontOption[]> | null = null;
let coreRequested = false;

export function extractPrimaryFontFamily(fontCss: string | undefined | null): string {
  if (!fontCss) return '';
  const first = String(fontCss).split(',')[0] || '';
  return first.replace(/["']/g, '').trim();
}

export function isGoogleStudioFont(familyName: string): boolean {
  return Boolean(familyName && GOOGLE_FONT_SPECS[familyName]);
}

export function getGoogleFontCssUrl(familyName: string): string | null {
  const spec = GOOGLE_FONT_SPECS[familyName];
  if (!spec) return null;
  return `https://fonts.googleapis.com/css2?family=${spec}&display=swap`;
}

async function fetchWithFontCache(url: string): Promise<Response | null> {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return null;
  const hasCaches = typeof window.caches !== 'undefined';

  if (hasCaches) {
    try {
      const cache = await window.caches.open(STUDIO_FONT_CACHE_NAME);
      const hit = await cache.match(url);
      if (hit && hit.ok) return hit;
    } catch {
      // Fall through to network
    }
  }

  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    if (hasCaches) {
      try {
        const buf = await res.arrayBuffer();
        const headers = new Headers();
        const ct = res.headers.get('content-type');
        if (ct) headers.set('content-type', ct);
        const cloneA = new Response(buf, { status: 200, headers });
        const cloneB = new Response(buf, { status: 200, headers });
        const cache = await window.caches.open(STUDIO_FONT_CACHE_NAME);
        await cache.put(url, cloneA);
        return cloneB;
      } catch {
        // Ignore cache write errors
      }
    }
    return res;
  } catch {
    return null;
  }
}

/**
 * Loads a single Google Font on demand and caches both its CSS and binary font files
 * in Cache Storage so it renders instantaneously & offline on future Studio sessions.
 */
export async function ensureGoogleFontLoaded(
  familyOrCss: string,
  onLoaded?: () => void,
): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const familyName = extractPrimaryFontFamily(familyOrCss);
  const cssUrl = getGoogleFontCssUrl(familyName);
  if (!cssUrl) return false;

  if (loadedGoogleFamilies.has(familyName)) {
    onLoaded?.();
    return true;
  }

  const existing = inFlightGoogleFonts.get(familyName);
  if (existing) {
    const ok = await existing;
    if (ok) onLoaded?.();
    return ok;
  }

  const task = (async (): Promise<boolean> => {
    const styleId = `sv-gfont-${familyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    if (document.getElementById(styleId)) {
      loadedGoogleFamilies.add(familyName);
      return true;
    }

    const cssRes = await fetchWithFontCache(cssUrl);
    if (!cssRes) {
      // Fallback: standard stylesheet link if CORS fetch fails
      const link = document.createElement('link');
      link.id = styleId;
      link.rel = 'stylesheet';
      link.href = cssUrl;
      await new Promise<void>((resolve) => {
        link.onload = () => resolve();
        link.onerror = () => resolve();
        document.head.appendChild(link);
      });
      loadedGoogleFamilies.add(familyName);
      return true;
    }

    const rawCss = await cssRes.text();
    // Cache referenced woff2/ttf files and swap URLs to blob URLs for reliable offline canvas rendering.
    const fontUrls = Array.from(
      new Set(Array.from(rawCss.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)'"]+)\)/g)).map((m) => m[1])),
    );

    let processedCss = rawCss;
    await Promise.all(
      fontUrls.map(async (fontUrl) => {
        const fontRes = await fetchWithFontCache(fontUrl);
        if (!fontRes) return;
        try {
          const blob = await fontRes.blob();
          const blobUrl = URL.createObjectURL(blob);
          processedCss = processedCss.split(fontUrl).join(blobUrl);
        } catch {
          // Keep original URL if blob creation fails
        }
      }),
    );

    const styleEl = document.createElement('style');
    styleEl.id = styleId;
    styleEl.textContent = processedCss;
    document.head.appendChild(styleEl);

    try {
      if (document.fonts && typeof document.fonts.load === 'function') {
        await document.fonts.load(`600 24px "${familyName}"`);
      }
    } catch {
      // ignore load probe errors
    }

    loadedGoogleFamilies.add(familyName);
    return true;
  })();

  inFlightGoogleFonts.set(familyName, task);
  try {
    const ok = await task;
    if (ok) onLoaded?.();
    return ok;
  } finally {
    inFlightGoogleFonts.delete(familyName);
  }
}

/** Preloads only the 2 lightweight core Studio fonts instead of all 15+ Google Fonts at once. */
export function loadCoreStudioFontsOnce(onLoaded?: () => void): void {
  if (typeof document === 'undefined') return;
  if (!coreRequested) {
    coreRequested = true;
    void Promise.all(CORE_DEFAULT_FONTS.map((f) => ensureGoogleFontLoaded(f))).then(() => {
      onLoaded?.();
    });
  } else {
    onLoaded?.();
  }
}

/** Ensures every Google font used by an array of font CSS strings is loaded on demand. */
export async function ensureStudioDocumentFontsLoaded(
  fontFamilies: Array<string | undefined | null>,
  onLoaded?: () => void,
): Promise<void> {
  const unique = Array.from(
    new Set(
      fontFamilies
        .map((f) => extractPrimaryFontFamily(f))
        .filter((f) => isGoogleStudioFont(f)),
    ),
  );
  if (unique.length === 0) return;
  await Promise.all(unique.map((f) => ensureGoogleFontLoaded(f)));
  onLoaded?.();
}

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
  return (
    fileName
      .replace(/\.(ttf|otf|woff2?)$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 32) || 'Custom Font'
  );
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
