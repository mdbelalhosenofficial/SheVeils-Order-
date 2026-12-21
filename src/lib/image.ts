import { supabase } from './supabase';

function canvasToBlobWithFallback(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<{ blob: Blob; ext: 'webp' | 'jpg'; mime: string }> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve({ blob, ext: 'webp', mime: 'image/webp' });
          return;
        }
        canvas.toBlob(
          (jpgBlob) => {
            if (jpgBlob) resolve({ blob: jpgBlob, ext: 'jpg', mime: 'image/jpeg' });
            else reject(new Error('Failed to encode image'));
          },
          'image/jpeg',
          quality,
        );
      },
      'image/webp',
      quality,
    );
  });
}

/**
 * Resize an uploaded image in-browser into a crisp WebP asset (JPEG fallback on older WebViews).
 */
export async function compressImageToWebP(
  file: File,
  maxSizePx = 1600,
  quality = 0.93,
): Promise<Blob> {
  const bitmap = await loadImageElement(file);
  const ratio = Math.min(maxSizePx / bitmap.width, maxSizePx / bitmap.height, 1);
  const w = Math.max(1, Math.round(bitmap.width * ratio));
  const h = Math.max(1, Math.round(bitmap.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);

  const { blob } = await canvasToBlobWithFallback(canvas, quality);
  return blob;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Invalid image file'));
    };
    img.src = url;
  });
}

const MAX_BUCKET_BYTES = Math.floor(1.9 * 1024 * 1024); // Stay safely under Supabase's 2MB bucket limit

async function encodeHighestHdUnderLimit(
  file: File,
  maxBytes = MAX_BUCKET_BYTES,
): Promise<{ blob: Blob; ext: 'webp' | 'jpg'; mime: string }> {
  const bitmap = await loadImageElement(file);
  const attempts: Array<{ maxPx: number; quality: number }> = [
    { maxPx: 2400, quality: 0.94 },
    { maxPx: 2400, quality: 0.89 },
    { maxPx: 2048, quality: 0.88 },
    { maxPx: 1800, quality: 0.86 },
    { maxPx: 1600, quality: 0.84 },
    { maxPx: 1280, quality: 0.80 },
    { maxPx: 1080, quality: 0.74 },
  ];

  let lastResult: { blob: Blob; ext: 'webp' | 'jpg'; mime: string } | null = null;
  for (const step of attempts) {
    const ratio = Math.min(step.maxPx / bitmap.width, step.maxPx / bitmap.height, 1);
    const w = Math.max(1, Math.round(bitmap.width * ratio));
    const h = Math.max(1, Math.round(bitmap.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);

    const encoded = await canvasToBlobWithFallback(canvas, step.quality);
    lastResult = encoded;
    if (encoded.blob.size <= maxBytes) {
      return encoded;
    }
  }

  if (lastResult) return lastResult;
  throw new Error('Failed to encode image');
}

function isSizeLimitError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || '').toLowerCase();
  return msg.includes('maximum allowed size') || msg.includes('payload too large') || msg.includes('413');
}

export async function uploadProductThumbnail(productId: string, file: File): Promise<string> {
  return uploadCatalogPhotoHD(productId, file, 'products');
}

/**
 * Upload a true HD catalog photo safely within Supabase Storage's 2MB bucket limit:
 * - Preserves original PNG/JPEG/WebP untouched (zero loss) when <= 1.9MB.
 * - For larger photos (even 10-40MB raw camera shots), auto-encodes at the highest HD resolution
 *   (starting at 2400px q=0.94 WebP) that fits cleanly inside the 2MB limit.
 */
export async function uploadCatalogPhotoHD(
  itemId: string,
  file: File,
  folder: 'catalog' | 'products' = 'catalog',
): Promise<string> {
  const type = String(file.type || '').toLowerCase();
  const extByMime: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
  };

  if (file.size <= MAX_BUCKET_BYTES && extByMime[type]) {
    const ext = extByMime[type];
    const contentType = type === 'image/jpg' ? 'image/jpeg' : type;
    const path = `${folder}/${itemId}_${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('sheveils-media').upload(path, file, {
      contentType,
      cacheControl: '31536000',
      upsert: true,
    });
    if (!error) return path;
    if (!isSizeLimitError(error)) throw error;
  }

  const encoded = await encodeHighestHdUnderLimit(file, MAX_BUCKET_BYTES);
  const path = `${folder}/${itemId}_${Date.now()}.${encoded.ext}`;
  const { error } = await supabase.storage.from('sheveils-media').upload(path, encoded.blob, {
    contentType: encoded.mime,
    cacheControl: '31536000',
    upsert: true,
  });

  if (!error) return path;

  // One final fallback retry with a smaller target if the bucket enforces an even stricter limit
  if (isSizeLimitError(error)) {
    const compact = await encodeHighestHdUnderLimit(file, 950 * 1024);
    const retryPath = `${folder}/${itemId}_${Date.now()}.${compact.ext}`;
    const { error: retryErr } = await supabase.storage
      .from('sheveils-media')
      .upload(retryPath, compact.blob, {
        contentType: compact.mime,
        cacheControl: '31536000',
        upsert: true,
      });
    if (retryErr) throw retryErr;
    return retryPath;
  }

  throw error;
}

export async function uploadCompanyLogo(file: File): Promise<string> {
  const blob = await compressImageToWebP(file, 320, 0.88);
  const path = `company/logo_${Date.now()}.webp`;
  const { error } = await supabase.storage.from('sheveils-media').upload(path, blob, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) throw error;
  return path;
}

export async function uploadDeveloperPhoto(file: File): Promise<string> {
  const blob = await compressImageToWebP(file, 400, 0.88);
  const path = `company/developer_${Date.now()}.webp`;
  const { error } = await supabase.storage.from('sheveils-media').upload(path, blob, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) throw error;
  return path;
}

export async function removeMediaPath(path?: string | null): Promise<void> {
  if (!path || path.startsWith('http') || path.startsWith('data:')) return;
  await supabase.storage.from('sheveils-media').remove([path]);
}
