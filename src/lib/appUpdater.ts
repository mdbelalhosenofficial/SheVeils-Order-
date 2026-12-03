import { isNativeApp } from './native';

export const APP_VERSION = '3.0.3';
export const GITHUB_REPO = 'mdbelalhosenofficial/SheVeils-Order-';
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases`;

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  apkUrl: string | null;
  apkName: string | null;
  apkSize: number | null;
  publishedAt: string | null;
}

export interface NativeUpdateEvent {
  state: 'downloading' | 'installing' | 'permission_required' | 'error';
  progress?: number;
  message?: string;
}

declare global {
  interface Window {
    AndroidUpdater?: {
      downloadAndInstall: (apkUrl: string, fileName: string) => void;
    };
    __onSheVeilsUpdateState?: (payload: NativeUpdateEvent) => void;
  }
}

export function normalizeVersion(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0]
    .trim();
}

export function compareVersions(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function hasNativeUpdaterBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.AndroidUpdater?.downloadAndInstall === 'function'
  );
}

export function subscribeNativeUpdateEvents(
  listener: (ev: NativeUpdateEvent) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__onSheVeilsUpdateState = (payload) => {
    if (payload && typeof payload === 'object') {
      listener(payload);
    }
  };
  return () => {
    if (window.__onSheVeilsUpdateState) {
      delete window.__onSheVeilsUpdateState;
    }
  };
}

interface GithubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GithubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GithubAsset[];
}

export async function checkForAppUpdate(): Promise<AppUpdateInfo> {
  const res = await fetch(GITHUB_LATEST_RELEASE_API, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
    cache: 'no-store',
  });

  if (res.status === 404) {
    return {
      hasUpdate: false,
      currentVersion: APP_VERSION,
      latestVersion: APP_VERSION,
      releaseName: `v${APP_VERSION}`,
      releaseNotes: '',
      releaseUrl: GITHUB_RELEASES_PAGE,
      apkUrl: null,
      apkName: null,
      apkSize: null,
      publishedAt: null,
    };
  }

  if (!res.ok) {
    throw new Error(`GitHub Release check failed (${res.status})`);
  }

  const data = (await res.json()) as GithubReleaseResponse;
  const latestVersion = normalizeVersion(data.tag_name || data.name || APP_VERSION) || APP_VERSION;
  const hasUpdate = compareVersions(latestVersion, APP_VERSION) > 0;
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const apkAsset =
    assets.find((a) => String(a.name || '').toLowerCase().endsWith('.apk')) || null;

  return {
    hasUpdate,
    currentVersion: APP_VERSION,
    latestVersion,
    releaseName: String(data.name || `v${latestVersion}`),
    releaseNotes: String(data.body || ''),
    releaseUrl: String(data.html_url || GITHUB_RELEASES_PAGE),
    apkUrl: apkAsset?.browser_download_url || null,
    apkName: apkAsset?.name || `SheVeils-v${latestVersion}.apk`,
    apkSize: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
    publishedAt: data.published_at || null,
  };
}

export async function applyAppUpdate(info: AppUpdateInfo): Promise<'native_bridge' | 'apk_download' | 'web_reload'> {
  if (isNativeApp()) {
    const targetUrl = info.apkUrl || info.releaseUrl;
    const fileName = info.apkName || `SheVeils-v${info.latestVersion}.apk`;
    if (info.apkUrl && hasNativeUpdaterBridge() && window.AndroidUpdater) {
      window.AndroidUpdater.downloadAndInstall(info.apkUrl, fileName);
      return 'native_bridge';
    }
    const a = document.createElement('a');
    a.href = targetUrl;
    a.download = fileName;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return 'apk_download';
  }

  // Web / PWA: trigger Service Worker update & clear caches, then reload cleanly
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update();
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore SW/cache cleanup errors
  }
  window.location.reload();
  return 'web_reload';
}
