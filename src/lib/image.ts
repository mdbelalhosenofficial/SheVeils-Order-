import { supabase } from './supabase';

/**
 * Resize an uploaded image in-browser into a crisp WebP thumbnail (~15KB at 200px).
 */
export async function compressImageToWebP(
  file: File,
  maxSizePx = 200,
  quality = 0.82,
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

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode WebP'));
      },
      'image/webp',
      quality,
    );
  });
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

export async function uploadProductThumbnail(productId: string, file: File): Promise<string> {
  const blob = await compressImageToWebP(file, 200, 0.8);
  const path = `products/${productId}_${Date.now()}.webp`;
  const { error } = await supabase.storage.from('sheveils-media').upload(path, blob, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) throw error;
  return path;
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
