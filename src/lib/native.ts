import { Capacitor } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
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
  const { dataUrl, fileName, mimeType, shareTitle, preferShare } = params;

  if (isNativeApp()) {
    const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const saved = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: shareTitle || fileName,
      url: saved.uri,
      dialogTitle: shareTitle || fileName,
    });
    return 'shared';
  }

  // Web / PWA: Try Web Share API with File when share is requested
  if (preferShare && navigator.share && navigator.canShare) {
    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: mimeType });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: shareTitle || fileName });
        return 'shared';
      }
    } catch (err) {
      // If user cancels share, propagate or fall back to download if unsupported
      if ((err as Error)?.name === 'AbortError') return 'shared';
    }
  }

  // Standard browser download
  const link = document.createElement('a');
  link.download = fileName;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return 'downloaded';
}

export async function syncNativeStatusBar(isDark: boolean): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor({ color: isDark ? '#18191A' : '#FFFFFF' });
  } catch {
    // Ignore on unsupported platforms
  }
}
