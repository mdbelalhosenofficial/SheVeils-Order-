export interface SafeCanvasSize {
  width: number;
  height: number;
  scaled: boolean;
}

/**
 * Computes aspect-preserving canvas dimensions capped at `maxDimension`
 * so high-megapixel camera shots cannot exhaust Android WebView memory.
 */
export function computeSafeCanvasSize(
  srcWidth: number,
  srcHeight: number,
  maxDimension = 2400,
): SafeCanvasSize {
  const safeW = Math.max(1, Math.round(Number(srcWidth) || 0));
  const safeH = Math.max(1, Math.round(Number(srcHeight) || 0));
  const cap = Math.max(64, Math.round(Number(maxDimension) || 2400));

  const longest = Math.max(safeW, safeH);
  if (longest <= cap) {
    return { width: safeW, height: safeH, scaled: false };
  }

  const ratio = cap / longest;
  return {
    width: Math.max(1, Math.round(safeW * ratio)),
    height: Math.max(1, Math.round(safeH * ratio)),
    scaled: true,
  };
}

/**
 * Immediately zeroes a temporary canvas backing buffer so Android WebView
 * releases GPU/RAM allocations without waiting for garbage collection.
 */
export function releaseCanvasMemory(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // ignore detached canvas errors
  }
}

/**
 * Generates a lightweight thumbnail data URL for preview cards so raw
 * 10-40 MB camera files are never held as full base64 strings in React state.
 */
export function createFastThumbnailDataUrl(
  file: File,
  maxPx = 240,
  quality = 0.78,
): Promise<string> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const { width, height } = computeSafeCanvasSize(
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        maxPx,
      );
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        releaseCanvasMemory(canvas);
        resolve('');
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(img, 0, 0, width, height);
      let out = '';
      try {
        out = canvas.toDataURL('image/webp', quality);
        if (!out.startsWith('data:image/webp')) {
          out = canvas.toDataURL('image/jpeg', quality);
        }
      } catch {
        try {
          out = canvas.toDataURL('image/jpeg', quality);
        } catch {
          out = '';
        }
      }
      releaseCanvasMemory(canvas);
      URL.revokeObjectURL(objectUrl);
      resolve(out);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve('');
    };
    img.src = objectUrl;
  });
}

export interface HybridBridgeCapabilities {
  print: boolean;
  haptics: boolean;
  updater: boolean;
  dutyAlert: boolean;
  mediaStore: boolean;
  mlKitBgRemove: boolean;
}

/**
 * Reports which native Java/Kotlin bridges are attached in the current runtime.
 */
export function getHybridBridgeCapabilities(): HybridBridgeCapabilities {
  if (typeof window === 'undefined') {
    return {
      print: false,
      haptics: false,
      updater: false,
      dutyAlert: false,
      mediaStore: false,
      mlKitBgRemove: false,
    };
  }
  const w = window as unknown as Record<string, unknown>;
  return {
    print: Boolean(w.AndroidPrint),
    haptics: Boolean(w.AndroidHaptics),
    updater: Boolean(w.AndroidUpdater),
    dutyAlert: Boolean(w.AndroidDutyAlert),
    mediaStore: Boolean(w.AndroidMedia),
    mlKitBgRemove: Boolean(w.AndroidBgRemove),
  };
}
