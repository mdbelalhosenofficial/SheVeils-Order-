export type ImglyBgModel = 'isnet_fp16' | 'isnet' | 'isnet_quint8';
export type EdgeCleanStrength = 'soft' | 'medium' | 'tight';

export interface ImglyBgProgress {
  progress: number | null; // null = indeterminate
  key: string;
  message: string;
}

export interface ImglyBgResult {
  maskDataUrl: string;
  width: number;
  height: number;
}

export interface ImglyCacheSummary {
  supported: boolean;
  cachedModels: Record<ImglyBgModel, boolean>;
  modelSizesMb: Record<ImglyBgModel, number>;
  totalBytes: number;
  entryCount: number;
  persisted: boolean;
}

type RemoveBgFn = (
  input: Blob | string,
  options?: {
    model?: ImglyBgModel;
    output?: { format?: 'image/png' | 'image/jpeg' | 'image/webp' };
    progress?: (key: string, current: number, total: number) => void;
  },
) => Promise<Blob>;

interface ImglyResourceChunk {
  hash?: string;
  offsets?: [number, number];
}

interface ImglyResourceEntry {
  size?: number;
  mime?: string;
  chunks?: ImglyResourceChunk[];
}

const IMGLY_VERSION = '1.7.0';
const CDN_URLS = [
  `https://cdn.jsdelivr.net/npm/@imgly/background-removal@${IMGLY_VERSION}/+esm`,
  `https://esm.sh/@imgly/background-removal@${IMGLY_VERSION}?deps=onnxruntime-web@1.21.0`,
];

// Dedicated Cache Storage bucket — survives WebView HTTP cache clears (webView.clearCache(true)),
// app restarts, reloads, and APK/web updates (excluded from appUpdater cache cleanup).
export const IMGLY_MODEL_CACHE_NAME = 'sheveils-isnet-models-v1';
const SAVED_MODEL_KEY = 'sheveils_bg_model_v1';

// Approximate download sizes (MB) shown before a model is downloaded.
export const IMGLY_MODEL_APPROX_MB: Record<ImglyBgModel, number> = {
  isnet_quint8: 44,
  isnet_fp16: 84,
  isnet: 168,
};

// Smart inference caps: ISNet operates near 1024px internally, so capping oversized camera photos
// speeds up mobile encoding & inference 2x–4x without sacrificing cutout sharpness.
const MODEL_MAX_EDGE: Record<ImglyBgModel, number> = {
  isnet_quint8: 1024,
  isnet_fp16: 1440,
  isnet: 2048,
};

const EDGE_CLEAN_CURVES: Record<EdgeCleanStrength, { sub: number; div: number }> = {
  soft: { sub: 22, div: 215 },
  medium: { sub: 40, div: 175 },
  tight: { sub: 68, div: 135 },
};

const ALL_MODELS: ImglyBgModel[] = ['isnet_quint8', 'isnet_fp16', 'isnet'];

let cachedRemoveBg: RemoveBgFn | null = null;
let loadPromise: Promise<RemoveBgFn> | null = null;
let fetchPatchInstalled = false;
let persistRequested = false;
let activeNetworkMisses = 0;
let isPersistedStorage = false;
const maskResultCache = new Map<string, ImglyBgResult>();
const inFlightAssetFetches = new Map<string, Promise<Response>>();
let cacheSummaryMemo: { ts: number; data: ImglyCacheSummary } | null = null;

function cacheKeyFor(src: string, model: ImglyBgModel): string {
  return `${model}|${src.length}|${src.slice(-48)}`;
}

export function getSavedImglyModel(): ImglyBgModel {
  try {
    const raw = localStorage.getItem(SAVED_MODEL_KEY);
    if (raw === 'isnet_fp16' || raw === 'isnet_quint8' || raw === 'isnet') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'isnet_fp16';
}

export function saveImglyModel(model: ImglyBgModel): void {
  try {
    localStorage.setItem(SAVED_MODEL_KEY, model);
  } catch {
    // ignore storage errors
  }
}

function isCacheStorageAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.caches !== 'undefined';
}

function isImglyAssetUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr, window.location.href);
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();

    // All staticimgly.com assets (resources.json, chunked ONNX models, WASM runtimes)
    if (host === 'staticimgly.com' || host.endsWith('.staticimgly.com')) {
      return true;
    }

    // Any mirrored CDN serving @imgly/background-removal-data or onnxruntime-web wasm assets
    if (
      path.includes('background-removal-data') ||
      (path.includes('onnxruntime-web') &&
        (path.endsWith('.wasm') || path.endsWith('.mjs') || path.endsWith('.onnx')))
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

function normalizeAssetKey(urlStr: string): string {
  try {
    const u = new URL(urlStr, window.location.href);
    u.hash = '';
    return u.href;
  } catch {
    return urlStr.split('#')[0];
  }
}

function extractUrlSegment(urlStr: string): string {
  try {
    const u = new URL(urlStr, window.location.href);
    const parts = u.pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] || '';
  } catch {
    const clean = urlStr.split('?')[0].split('#')[0];
    const parts = clean.split('/').filter(Boolean);
    return parts[parts.length - 1] || '';
  }
}

function requestPersistentStorageOnce(): void {
  if (persistRequested || typeof navigator === 'undefined') return;
  persistRequested = true;
  try {
    const storage = navigator.storage;
    if (!storage) return;
    if (typeof storage.persisted === 'function') {
      void storage
        .persisted()
        .then((already) => {
          isPersistedStorage = Boolean(already);
          if (!already && typeof storage.persist === 'function') {
            return storage.persist().then((granted) => {
              isPersistedStorage = Boolean(granted);
            });
          }
          return undefined;
        })
        .catch(() => {
          // ignore
        });
    } else if (typeof storage.persist === 'function') {
      void storage
        .persist()
        .then((granted) => {
          isPersistedStorage = Boolean(granted);
        })
        .catch(() => {
          // ignore
        });
    }
  } catch {
    // ignore
  }
}

function cloneSafeHeaders(source: Headers, byteLength: number): Headers {
  const headers = new Headers();
  const contentType = source.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  headers.set('content-length', String(byteLength));
  // Preserve original URL metadata isn't needed; Cache API keys by exact URL.
  return headers;
}

/**
 * Installs an idempotent, strictly scoped window.fetch interceptor so all @imgly model chunks,
 * resources.json, and WASM files are permanently persisted in Cache Storage on first download.
 * Never intercepts Supabase, GitHub, or any app API call.
 */
export function ensureImglyFetchCacheInstalled(): void {
  if (fetchPatchInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  fetchPatchInstalled = true;
  requestPersistentStorageOnce();

  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const method = (
      init?.method ||
      (input instanceof Request ? input.method : 'GET') ||
      'GET'
    ).toUpperCase();

    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input instanceof Request
            ? input.url
            : '';

    if (method !== 'GET' || !rawUrl || !isImglyAssetUrl(rawUrl) || !isCacheStorageAvailable()) {
      return nativeFetch(input, init);
    }

    const cacheKey = normalizeAssetKey(rawUrl);

    // 1. Check permanent Cache Storage first (0 network bytes, survives app restart & APK update)
    try {
      const cache = await window.caches.open(IMGLY_MODEL_CACHE_NAME);
      const cached = await cache.match(cacheKey);
      if (cached && cached.ok && cached.status === 200) {
        return cached;
      }
    } catch {
      // Fall through to network if Cache API temporarily errors
    }

    // 2. Deduplicate concurrent downloads of the same chunk
    const existing = inFlightAssetFetches.get(cacheKey);
    if (existing) {
      return (await existing).clone();
    }

    activeNetworkMisses += 1;

    const downloadPromise = (async (): Promise<Response> => {
      const res = await nativeFetch(input, init);
      if (!res.ok || res.status !== 200 || res.type === 'opaque') {
        return res;
      }

      // Buffer into ArrayBuffer so Android WebView never throws on concurrent clone streams
      // AND so we can verify full byte integrity before saving permanently.
      const bodyBuf = await res.arrayBuffer();
      const declaredLenRaw = res.headers.get('content-length');
      const declaredLen = declaredLenRaw ? Number.parseInt(declaredLenRaw, 10) : 0;
      const encoding = (res.headers.get('content-encoding') || '').toLowerCase();
      // Only enforce strict content-length match when response is uncompressed (identity).
      const lengthValid =
        !declaredLen || !Number.isFinite(declaredLen) || Boolean(encoding) || bodyBuf.byteLength === declaredLen;

      const safeHeaders = cloneSafeHeaders(res.headers, bodyBuf.byteLength);
      const freshResponse = () =>
        new Response(bodyBuf, {
          status: 200,
          statusText: res.statusText || 'OK',
          headers: safeHeaders,
        });

      if (bodyBuf.byteLength > 0 && lengthValid) {
        try {
          const cache = await window.caches.open(IMGLY_MODEL_CACHE_NAME);
          await cache.put(cacheKey, freshResponse());
          cacheSummaryMemo = null;
        } catch {
          // Ignore quota or transient write failures; still return the valid downloaded response.
        }
      }

      return freshResponse();
    })();

    inFlightAssetFetches.set(cacheKey, downloadPromise);
    try {
      const completed = await downloadPromise;
      return completed.clone();
    } finally {
      inFlightAssetFetches.delete(cacheKey);
    }
  };
}

function emptySummary(): ImglyCacheSummary {
  return {
    supported: isCacheStorageAvailable(),
    cachedModels: { isnet_quint8: false, isnet_fp16: false, isnet: false },
    modelSizesMb: { ...IMGLY_MODEL_APPROX_MB },
    totalBytes: 0,
    entryCount: 0,
    persisted: isPersistedStorage,
  };
}

/**
 * Verifies with resources.json which ISNet models have 100% of their chunks permanently cached.
 * Partial/interrupted downloads are never marked as cached.
 */
export async function getImglyCacheSummary(forceRefresh = false): Promise<ImglyCacheSummary> {
  if (!isCacheStorageAvailable()) return emptySummary();
  if (!forceRefresh && cacheSummaryMemo && Date.now() - cacheSummaryMemo.ts < 3000) {
    return cacheSummaryMemo.data;
  }

  try {
    const cache = await window.caches.open(IMGLY_MODEL_CACHE_NAME);
    const keys = await cache.keys();
    if (keys.length === 0) {
      const empty = emptySummary();
      cacheSummaryMemo = { ts: Date.now(), data: empty };
      return empty;
    }

    const segments = new Set<string>();
    let resourcesReq: Request | null = null;
    for (const req of keys) {
      const url = req.url;
      const seg = extractUrlSegment(url);
      if (seg) segments.add(seg);
      if (seg === 'resources.json') {
        resourcesReq = req;
      }
    }

    const cachedModels: Record<ImglyBgModel, boolean> = {
      isnet_quint8: false,
      isnet_fp16: false,
      isnet: false,
    };
    const modelSizesMb: Record<ImglyBgModel, number> = { ...IMGLY_MODEL_APPROX_MB };
    let totalBytes = 0;

    if (resourcesReq) {
      const resResp = await cache.match(resourcesReq);
      if (resResp && resResp.ok) {
        const manifest = (await resResp.json()) as Record<string, ImglyResourceEntry>;
        const countedHashes = new Set<string>();

        for (const model of ALL_MODELS) {
          // Exact suffix match so '/models/isnet' never collides with '/models/isnet_fp16'
          const entry = Object.entries(manifest).find(([k]) => {
            const lower = k.toLowerCase();
            return lower === `/models/${model}` || lower.endsWith(`/models/${model}`);
          })?.[1];

          if (!entry || !Array.isArray(entry.chunks) || entry.chunks.length === 0) continue;

          const sizeBytes =
            typeof entry.size === 'number' && entry.size > 0
              ? entry.size
              : entry.chunks.reduce((sum, ch) => {
                  if (Array.isArray(ch.offsets) && ch.offsets.length === 2) {
                    return sum + Math.max(0, ch.offsets[1] - ch.offsets[0]);
                  }
                  return sum;
                }, 0);

          if (sizeBytes > 0) {
            modelSizesMb[model] = Math.max(1, Math.round(sizeBytes / (1024 * 1024)));
          }

          let allPresent = true;
          for (const ch of entry.chunks) {
            const hash = String(ch?.hash || '').trim();
            if (!hash || !segments.has(hash)) {
              allPresent = false;
            } else if (!countedHashes.has(hash) && Array.isArray(ch.offsets) && ch.offsets.length === 2) {
              countedHashes.add(hash);
              totalBytes += Math.max(0, ch.offsets[1] - ch.offsets[0]);
            }
          }
          cachedModels[model] = allPresent;
        }

        // Also include cached WASM runtime size if present in manifest
        for (const [k, entry] of Object.entries(manifest)) {
          if (k.toLowerCase().includes('/models/')) continue;
          if (!entry || !Array.isArray(entry.chunks)) continue;
          for (const ch of entry.chunks) {
            const hash = String(ch?.hash || '').trim();
            if (hash && segments.has(hash) && !countedHashes.has(hash) && Array.isArray(ch.offsets) && ch.offsets.length === 2) {
              countedHashes.add(hash);
              totalBytes += Math.max(0, ch.offsets[1] - ch.offsets[0]);
            }
          }
        }
      }
    }

    const summary: ImglyCacheSummary = {
      supported: true,
      cachedModels,
      modelSizesMb,
      totalBytes,
      entryCount: keys.length,
      persisted: isPersistedStorage,
    };
    cacheSummaryMemo = { ts: Date.now(), data: summary };
    return summary;
  } catch {
    return emptySummary();
  }
}

export async function isImglyModelCached(model: ImglyBgModel): Promise<boolean> {
  const summary = await getImglyCacheSummary();
  return Boolean(summary.cachedModels[model]);
}

export async function clearImglyModelCache(): Promise<void> {
  maskResultCache.clear();
  cacheSummaryMemo = null;
  if (!isCacheStorageAvailable()) return;
  try {
    await window.caches.delete(IMGLY_MODEL_CACHE_NAME);
  } catch {
    // ignore
  }
}

async function loadImglyLibrary(): Promise<RemoveBgFn> {
  ensureImglyFetchCacheInstalled();
  if (cachedRemoveBg) return cachedRemoveBg;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    let lastError: unknown;
    for (const url of CDN_URLS) {
      try {
        const mod = (await import(/* @vite-ignore */ url)) as {
          removeBackground?: RemoveBgFn;
          default?: RemoveBgFn;
        };
        const fn = mod.removeBackground || mod.default;
        if (typeof fn === 'function') {
          cachedRemoveBg = fn;
          return fn;
        }
      } catch (err) {
        lastError = err;
      }
    }
    loadPromise = null;
    throw lastError instanceof Error
      ? lastError
      : new Error('লাইব্রেরি লোড হয়নি');
  })();

  return loadPromise;
}

/** Silently installs the persistent model cache and pre-warms the runtime CDN module. */
export function preloadImglyLibrary(): void {
  ensureImglyFetchCacheInstalled();
  if (cachedRemoveBg || loadPromise) return;
  void loadImglyLibrary().catch(() => {
    // Ignore background prewarm failures; surfaced properly when user runs BG Remove.
  });
}

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  if (/^https?:\/\//i.test(src)) {
    img.crossOrigin = 'anonymous';
  }
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('এই ছবি খোলা যাচ্ছে না। JPG বা PNG দিন।'));
    img.src = src;
  });
  return img;
}

async function sourceToPngBlob(
  src: string,
  maxEdge: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const img = await loadImageElement(src);
  const nw = img.naturalWidth || img.width || 1000;
  const nh = img.naturalHeight || img.height || 1000;
  const scale = Math.min(1, maxEdge / Math.max(nw, nh));
  const w = Math.max(1, Math.round(nw * scale));
  const h = Math.max(1, Math.round(nh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ক্যানভাস তৈরি করা যায়নি');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('ছবি প্রস্তুত করা যায়নি'))),
      'image/png',
    );
  });

  return { blob, width: w, height: h };
}

async function blobToMaskDataUrl(
  outBlob: Blob,
  width: number,
  height: number,
): Promise<string> {
  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const mctx = mask.getContext('2d');
  if (!mctx) throw new Error('মাস্ক ক্যানভাস তৈরি করা যায়নি');

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(outBlob);
    try {
      mctx.clearRect(0, 0, width, height);
      mctx.drawImage(bitmap, 0, 0, width, height);
    } finally {
      bitmap.close();
    }
  } else {
    const objUrl = URL.createObjectURL(outBlob);
    try {
      const img = await loadImageElement(objUrl);
      mctx.clearRect(0, 0, width, height);
      mctx.drawImage(img, 0, 0, width, height);
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  // Keep the exact soft alpha channel while normalizing RGB to white for brush Restore compatibility
  mctx.globalCompositeOperation = 'source-in';
  mctx.fillStyle = '#FFFFFF';
  mctx.fillRect(0, 0, width, height);
  mctx.globalCompositeOperation = 'source-over';

  return mask.toDataURL('image/png');
}

export async function runImglyBackgroundRemoval(
  src: string,
  model: ImglyBgModel,
  onProgress?: (info: ImglyBgProgress) => void,
  bypassCache = false,
): Promise<ImglyBgResult> {
  ensureImglyFetchCacheInstalled();

  const key = cacheKeyFor(src, model);
  if (!bypassCache) {
    const hit = maskResultCache.get(key);
    if (hit) {
      return hit;
    }
  }

  const alreadyCached = await isImglyModelCached(model);
  const startMisses = activeNetworkMisses;

  onProgress?.({
    progress: null,
    key: 'init',
    message: alreadyCached
      ? 'সেভ করা AI চালু হচ্ছে…'
      : 'প্রথমবার AI মডেল ডাউনলোড হচ্ছে (শুধু একবারই)…',
  });

  const maxEdge = MODEL_MAX_EDGE[model] || 1440;
  const [remove, prepared] = await Promise.all([
    loadImglyLibrary(),
    sourceToPngBlob(src, maxEdge),
  ]);

  const outBlob = await remove(prepared.blob, {
    model,
    output: { format: 'image/png' },
    progress: (pKey, current, total) => {
      if (pKey.startsWith('fetch') && total > 0) {
        const pct = Math.max(0, Math.min(100, Math.round((current / total) * 100)));
        const fromNetwork = activeNetworkMisses > startMisses || !alreadyCached;
        onProgress?.({
          progress: pct,
          key: pKey,
          message: fromNetwork
            ? `প্রথমবার মডেল ডাউনলোড হচ্ছে… ${pct}%`
            : `সেভ করা AI লোড হচ্ছে… ${pct}%`,
        });
      } else {
        onProgress?.({
          progress: null,
          key: pKey,
          message: 'AI নিখুঁতভাবে ব্যাকগ্রাউন্ড সরাচ্ছে…',
        });
      }
    },
  });

  // Refresh cache metadata after completion so UI badges immediately flip to "সেভ আছে".
  cacheSummaryMemo = null;

  const maskDataUrl = await blobToMaskDataUrl(outBlob, prepared.width, prepared.height);
  const result: ImglyBgResult = {
    maskDataUrl,
    width: prepared.width,
    height: prepared.height,
  };

  if (maskResultCache.size >= 10) {
    const firstKey = maskResultCache.keys().next().value;
    if (firstKey) maskResultCache.delete(firstKey);
  }
  maskResultCache.set(key, result);

  return result;
}

/**
 * Cleans soft low-alpha fringe/halo pixels on a mask PNG with selectable strength.
 * 'medium' uses the exact bg-remove-pro curve: alpha = (alpha - 40) * 255 / 175.
 */
export async function cleanMaskEdges(
  maskDataUrl: string,
  strength: EdgeCleanStrength = 'medium',
): Promise<{
  maskDataUrl: string;
  width: number;
  height: number;
}> {
  const img = await loadImageElement(maskDataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error('মাস্ক পাওয়া যায়নি');

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('মাস্ক ক্যানভাস তৈরি করা যায়নি');

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const { sub, div } = EDGE_CLEAN_CURVES[strength];
  for (let i = 3; i < data.length; i += 4) {
    data[i] = ((data[i] - sub) * 255) / div;
  }
  ctx.putImageData(imgData, 0, 0);

  return {
    maskDataUrl: c.toDataURL('image/png'),
    width: w,
    height: h,
  };
}
