import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Keyboard } from '@capacitor/keyboard';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';

declare global {
  interface Window {
    AndroidMedia?: {
      saveImage?: (base64Data: string, fileName: string, mimeType: string) => string;
    };
  }
}

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function hasNativeMediaBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.AndroidMedia?.saveImage === 'function'
  );
}

export async function copyTextNativeOrWeb(text: string): Promise<boolean> {
  try {
    if (isNativeApp()) {
      await Clipboard.write({ string: text });
      return true;
    }
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;left:-9999px;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function sanitizeFileName(raw: string, fallback = 'SheVeils-Catalog.png'): string {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || fallback;
}

function isShareCancelError(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | undefined;
  const name = String(e?.name || '').toLowerCase();
  const msg = String(e?.message || '').toLowerCase();
  return (
    name === 'aborterror' ||
    msg.includes('cancel') ||
    msg.includes('dismiss') ||
    msg.includes('aborted')
  );
}

function dataUrlToBlob(dataUrl: string, fallbackMime = 'image/png'): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid data URL');
  }
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch?.[1] || fallbackMime;

  if (/;base64/i.test(header)) {
    const cleanBase64 = body.replace(/\s+/g, '');
    const binary = atob(cleanBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  }

  return new Blob([decodeURIComponent(body)], { type: mime });
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revocation so mobile browsers & WebViews finish reading the blob
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 8000);
}

async function writeNativeCacheAndShare(params: {
  base64Data: string;
  fileName: string;
  shareTitle: string;
}): Promise<void> {
  const { base64Data, fileName, shareTitle } = params;
  const cleanBase64 = base64Data.replace(/\s+/g, '');
  let savedUri = '';

  try {
    const saved = await Filesystem.writeFile({
      path: fileName,
      data: cleanBase64,
      directory: Directory.Cache,
      recursive: true,
    });
    savedUri = saved.uri;
  } catch {
    // Retry once with a unique filename in case the previous file handle is locked
    const dot = fileName.lastIndexOf('.');
    const uniqueName =
      dot > 0
        ? `${fileName.slice(0, dot)}-${Date.now()}${fileName.slice(dot)}`
        : `${fileName}-${Date.now()}`;
    const saved = await Filesystem.writeFile({
      path: uniqueName,
      data: cleanBase64,
      directory: Directory.Cache,
      recursive: true,
    });
    savedUri = saved.uri;
  }

  try {
    await Share.share({
      title: shareTitle,
      url: savedUri,
      dialogTitle: shareTitle,
    });
  } catch (err) {
    if (!isShareCancelError(err)) throw err;
  }
}

/**
 * Save and share UTF-8 text files (CSV, JSON, HTML print sheets) on Capacitor Android,
 * or trigger standard browser download on Web.
 */
export async function saveTextFileNativeOrWeb(params: {
  content: string;
  fileName: string;
  mimeType: string;
  bom?: boolean;
  shareTitle?: string;
}): Promise<'shared' | 'downloaded'> {
  const { content, fileName, mimeType, bom = false, shareTitle } = params;
  const safeName = sanitizeFileName(fileName, 'SheVeils-Export.txt');
  const fullText = bom ? '\ufeff' + content : content;

  if (isNativeApp()) {
    await writeNativeCacheAndShare({
      base64Data: utf8ToBase64(fullText),
      fileName: safeName,
      shareTitle: shareTitle || safeName,
    });
    return 'shared';
  }

  const blob = new Blob([fullText], { type: mimeType });
  triggerBlobDownload(blob, safeName);
  return 'downloaded';
}

function withUniqueSuffix(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0
    ? `${fileName.slice(0, dot)}-${Date.now()}${fileName.slice(dot)}`
    : `${fileName}-${Date.now()}`;
}

async function saveBase64DirectlyNative(params: {
  base64Data: string;
  fileName: string;
  mimeType: string;
}): Promise<string> {
  const cleanBase64 = params.base64Data.replace(/\s+/g, '');
  const isImage = params.mimeType.startsWith('image/');
  const targets: Array<{ directory: Directory; path: string }> = isImage
    ? [
        { directory: Directory.ExternalStorage, path: `Pictures/SheVeils/${params.fileName}` },
        { directory: Directory.ExternalStorage, path: `Download/SheVeils/${params.fileName}` },
        { directory: Directory.Documents, path: `SheVeils/${params.fileName}` },
        { directory: Directory.Documents, path: `SheVeils/${withUniqueSuffix(params.fileName)}` },
        { directory: Directory.Data, path: `SheVeils/${params.fileName}` },
      ]
    : [
        { directory: Directory.ExternalStorage, path: `Download/SheVeils/${params.fileName}` },
        { directory: Directory.Documents, path: `SheVeils/${params.fileName}` },
        { directory: Directory.Documents, path: `SheVeils/${withUniqueSuffix(params.fileName)}` },
        { directory: Directory.Data, path: `SheVeils/${params.fileName}` },
      ];

  let lastErr: unknown = null;
  for (const target of targets) {
    try {
      const saved = await Filesystem.writeFile({
        path: target.path,
        data: cleanBase64,
        directory: target.directory,
        recursive: true,
      });
      return saved.uri;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to save file on device');
}

/**
 * Save and/or share a binary file (PNG / PDF) cleanly across Web, PWA, and Capacitor Android.
 */
export async function saveOrShareDataUrl(params: {
  dataUrl: string;
  fileName: string;
  mimeType: string;
  shareTitle?: string;
  preferShare?: boolean;
}): Promise<'shared' | 'downloaded'> {
  const { dataUrl, fileName, mimeType, shareTitle, preferShare = false } = params;
  const safeName = sanitizeFileName(fileName, 'SheVeils-Image.png');
  const title = shareTitle || safeName.replace(/\.[^.]+$/, '');

  if (isNativeApp()) {
    const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    if (preferShare) {
      await writeNativeCacheAndShare({
        base64Data,
        fileName: safeName,
        shareTitle: title,
      });
      return 'shared';
    }
    if (
      mimeType.startsWith('image/') &&
      typeof window !== 'undefined' &&
      typeof window.AndroidMedia?.saveImage === 'function'
    ) {
      const res = window.AndroidMedia.saveImage(base64Data, safeName, mimeType);
      if (typeof res === 'string' && res.startsWith('ok:')) {
        return 'downloaded';
      }
      // If MediaStore bridge reported an error, fall back to direct Filesystem write
    }
    await saveBase64DirectlyNative({
      base64Data,
      fileName: safeName,
      mimeType,
    });
    return 'downloaded';
  }

  const blob = dataUrlToBlob(dataUrl, mimeType);

  if (preferShare && typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
    try {
      const file = new File([blob], safeName, { type: blob.type || mimeType });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return 'shared';
      }
    } catch (err) {
      if (isShareCancelError(err)) return 'shared';
      // Fall through to direct Blob download if share sheet fails unexpectedly
    }
  }

  triggerBlobDownload(blob, safeName);
  return 'downloaded';
}

export async function syncNativeStatusBar(isDark: boolean): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor({ color: isDark ? '#111317' : '#f3f5f8' });
  } catch {
    // Ignore on unsupported platforms
  }
}

export function subscribeNativeKeyboard(
  onShow: () => void,
  onHide: () => void,
): () => void {
  if (!isNativeApp()) return () => {};
  const handles: PluginListenerHandle[] = [];
  let cancelled = false;

  const setup = async () => {
    try {
      const h1 = await Keyboard.addListener('keyboardWillShow', onShow);
      const h2 = await Keyboard.addListener('keyboardDidShow', onShow);
      const h3 = await Keyboard.addListener('keyboardWillHide', onHide);
      const h4 = await Keyboard.addListener('keyboardDidHide', onHide);
      if (cancelled) {
        [h1, h2, h3, h4].forEach((h) => h.remove().catch(() => {}));
      } else {
        handles.push(h1, h2, h3, h4);
      }
    } catch {
      // Ignore if keyboard plugin is unavailable
    }
  };
  void setup();

  return () => {
    cancelled = true;
    handles.forEach((h) => h.remove().catch(() => {}));
  };
}
