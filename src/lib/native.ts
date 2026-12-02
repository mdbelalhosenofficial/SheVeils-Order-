import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Keyboard } from '@capacitor/keyboard';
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

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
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
  const fullText = bom ? '\ufeff' + content : content;

  if (isNativeApp()) {
    const base64Data = utf8ToBase64(fullText);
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

  const blob = new Blob([fullText], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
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
      if ((err as Error)?.name === 'AbortError') return 'shared';
    }
  }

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
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor({ color: isDark ? '#090d1a' : '#eef3ff' });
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
