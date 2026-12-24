export interface AndroidBgRemoveProgress {
  state: 'checking' | 'downloading' | 'processing' | 'done' | 'saved' | 'error';
  progress: number;
  message?: string;
  maskDataUrl?: string;
  width?: number;
  height?: number;
  fileName?: string;
  bytesDownloaded?: number;
  totalBytes?: number;
}

declare global {
  interface Window {
    AndroidBgRemove?: {
      hasBridge?: () => boolean;
      removeBackground?: (base64OrDataUrl: string) => void;
      saveTransparentPng?: (fileName: string, editedMaskBase64: string) => void;
    };
    __onSheVeilsBgRemoveState?: (payload: AndroidBgRemoveProgress) => void;
  }
}

export function isAndroidMlKitBgAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.AndroidBgRemove?.removeBackground === 'function'
  );
}

/**
 * Fetches an image URL or blob URL as an exact unmodified data URL
 * so original photo resolution is preserved before passing to ML Kit.
 */
async function resolveExactDataUrl(src: string): Promise<string> {
  if (!src) throw new Error('Empty image source');
  if (src.startsWith('data:image/')) return src;

  const response = await fetch(src);
  if (!response.ok) {
    throw new Error(`Failed to load image (${response.status})`);
  }
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image data'));
    };
    reader.onerror = () => reject(new Error('Failed to read image blob'));
    reader.readAsDataURL(blob);
  });
}

function stripDataUrlPrefix(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

/**
 * Runs Google ML Kit Subject Segmentation inside the Capacitor Android app.
 * Automatically checks model availability via ModuleInstallClient and streams
 * live download progress before first use.
 */
export async function runAndroidMlKitSubjectSegment(
  src: string,
  onProgress?: (p: AndroidBgRemoveProgress) => void,
): Promise<{ maskDataUrl: string; width: number; height: number }> {
  const bridge = window.AndroidBgRemove;
  if (!bridge?.removeBackground) {
    throw new Error('Android ML Kit bridge is unavailable');
  }

  onProgress?.({ state: 'checking', progress: 5, message: 'Checking ML Kit model...' });
  const dataUrl = await resolveExactDataUrl(src);
  const rawBase64 = stripDataUrlPrefix(dataUrl);

  return await new Promise<{ maskDataUrl: string; width: number; height: number }>(
    (resolve, reject) => {
      let settled = false;
      const prevHandler = window.__onSheVeilsBgRemoveState;

      const cleanup = () => {
        if (window.__onSheVeilsBgRemoveState === handleEvent) {
          window.__onSheVeilsBgRemoveState = prevHandler;
        }
      };

      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('ML Kit background removal timed out'));
      }, 180000);

      const handleEvent = (payload: AndroidBgRemoveProgress) => {
        if (!payload || settled) return;
        if (
          payload.state === 'checking' ||
          payload.state === 'downloading' ||
          payload.state === 'processing'
        ) {
          onProgress?.(payload);
          return;
        }
        if (payload.state === 'done' && payload.maskDataUrl) {
          settled = true;
          window.clearTimeout(timeoutId);
          cleanup();
          onProgress?.(payload);
          resolve({
            maskDataUrl: payload.maskDataUrl,
            width: payload.width || 0,
            height: payload.height || 0,
          });
          return;
        }
        if (payload.state === 'error') {
          settled = true;
          window.clearTimeout(timeoutId);
          cleanup();
          reject(new Error(payload.message || 'ML Kit segmentation failed'));
        }
      };

      window.__onSheVeilsBgRemoveState = handleEvent;
      try {
        bridge.removeBackground!(rawBase64);
      } catch (err) {
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        reject(err instanceof Error ? err : new Error('Failed to start ML Kit bridge'));
      }
    },
  );
}

/**
 * Composites the edited soft-alpha mask onto the cached full-resolution original bitmap
 * on Android and saves a lossless transparent PNG directly into the Gallery (Pictures/SheVeils).
 */
export async function saveFullResTransparentPngNative(
  fileName: string,
  editedMaskDataUrl?: string | null,
): Promise<string> {
  const bridge = window.AndroidBgRemove;
  if (!bridge?.saveTransparentPng) {
    throw new Error('Android native PNG saver is unavailable');
  }

  const maskBase64 = editedMaskDataUrl ? stripDataUrlPrefix(editedMaskDataUrl) : '';

  return await new Promise<string>((resolve, reject) => {
    let settled = false;
    const prevHandler = window.__onSheVeilsBgRemoveState;

    const cleanup = () => {
      if (window.__onSheVeilsBgRemoveState === handleEvent) {
        window.__onSheVeilsBgRemoveState = prevHandler;
      }
    };

    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Saving transparent PNG timed out'));
    }, 60000);

    const handleEvent = (payload: AndroidBgRemoveProgress) => {
      if (!payload || settled) return;
      if (payload.state === 'saved') {
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        resolve(payload.fileName || fileName);
      } else if (payload.state === 'error') {
        settled = true;
        window.clearTimeout(timeoutId);
        cleanup();
        reject(new Error(payload.message || 'Failed to save transparent PNG'));
      }
    };

    window.__onSheVeilsBgRemoveState = handleEvent;
    try {
      bridge.saveTransparentPng!(fileName, maskBase64);
    } catch (err) {
      settled = true;
      window.clearTimeout(timeoutId);
      cleanup();
      reject(err instanceof Error ? err : new Error('Native save call failed'));
    }
  });
}
