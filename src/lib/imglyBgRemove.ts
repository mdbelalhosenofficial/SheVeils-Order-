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

type RemoveBgFn = (
  input: Blob | string,
  options?: {
    model?: ImglyBgModel;
    output?: { format?: 'image/png' | 'image/jpeg' | 'image/webp' };
    progress?: (key: string, current: number, total: number) => void;
  },
) => Promise<Blob>;

const IMGLY_VERSION = '1.7.0';
const CDN_URLS = [
  `https://cdn.jsdelivr.net/npm/@imgly/background-removal@${IMGLY_VERSION}/+esm`,
  `https://esm.sh/@imgly/background-removal@${IMGLY_VERSION}?deps=onnxruntime-web@1.21.0`,
];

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

let cachedRemoveBg: RemoveBgFn | null = null;
let loadPromise: Promise<RemoveBgFn> | null = null;
const maskResultCache = new Map<string, ImglyBgResult>();

function cacheKeyFor(src: string, model: ImglyBgModel): string {
  return `${model}|${src.length}|${src.slice(-48)}`;
}

async function loadImglyLibrary(): Promise<RemoveBgFn> {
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

/** Silently pre-warms the runtime CDN module when the user opens the BG Remove tool. */
export function preloadImglyLibrary(): void {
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
  const key = cacheKeyFor(src, model);
  if (!bypassCache) {
    const hit = maskResultCache.get(key);
    if (hit) {
      return hit;
    }
  }

  onProgress?.({
    progress: null,
    key: 'init',
    message: 'AI প্রস্তুত হচ্ছে… প্রথমবার মডেল ডাউনলোডে কিছুক্ষণ লাগবে।',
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
        onProgress?.({
          progress: pct,
          key: pKey,
          message: `মডেল ডাউনলোড হচ্ছে… ${pct}%`,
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
