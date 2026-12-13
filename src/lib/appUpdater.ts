import { App } from '@capacitor/app';
import { version as PACKAGE_VERSION } from '../../package.json';
import { isNativeApp } from './native';

export function normalizeVersion(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/^v+/i, '');
  const semverMatch = cleaned.match(/(\d+(?:\.\d+)*)/);
  if (semverMatch) return semverMatch[1];
  return cleaned.split(/[-+]/)[0].trim();
}

export const APP_VERSION = normalizeVersion(PACKAGE_VERSION) || '3.2.1';
export const GITHUB_REPO = 'mdbelalhosenofficial/SheVeils-Order-';
export const GITHUB_RELEASES_ATOM = `https://github.com/${GITHUB_REPO}/releases.atom`;
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases`;
export const GITHUB_LATEST_RELEASE_PAGE = `https://github.com/${GITHUB_REPO}/releases/latest`;

const UPDATE_CACHE_KEY = 'sheveils_update_check_cache_v2';
const AUTO_CHECK_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours (Google/Meta-style throttled check)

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
  checkedAt?: string;
  source?: 'atom' | 'api';
}

export interface NativeUpdateEvent {
  state: 'downloading' | 'installing' | 'permission_required' | 'error';
  progress?: number;
  message?: string;
}

interface NativeFetchResult {
  callbackId: string;
  ok: boolean;
  status?: number;
  body?: string;
  error?: string;
}

declare global {
  interface Window {
    AndroidUpdater?: {
      downloadAndInstall: (apkUrl: string, fileName: string) => void;
      fetchText?: (url: string, callbackId: string) => void;
      openExternalUrl?: (url: string) => void;
    };
    __onSheVeilsUpdateState?: (payload: NativeUpdateEvent) => void;
    __onSheVeilsFetchResult?: (payload: NativeFetchResult) => void;
  }
}

export async function getInstalledAppVersion(): Promise<string> {
  if (isNativeApp()) {
    try {
      const info = await App.getInfo();
      const nativeVer = normalizeVersion(info?.version || '');
      if (nativeVer) {
        return compareVersions(APP_VERSION, nativeVer) > 0 ? APP_VERSION : nativeVer;
      }
    } catch {
      // fall back to package.json version when native App plugin is unavailable
    }
  }
  return APP_VERSION;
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

export function buildApkDownloadUrl(tag: string): string {
  const cleanTag = String(tag || '').trim() || `v${APP_VERSION}`;
  return `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(cleanTag)}/SheVeils.apk`;
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseReleasesAtom(
  xmlText: string,
  installedVersion: string = APP_VERSION,
): AppUpdateInfo {
  const currentVersion = normalizeVersion(installedVersion) || APP_VERSION;
  const trimmed = xmlText.trim();
  if (!trimmed || !trimmed.includes('<feed')) {
    throw new Error('Invalid GitHub Atom feed response');
  }

  let firstEntryXml = '';
  let linkHref = '';
  let idText = '';
  let titleText = '';
  let updatedText = '';
  let contentText = '';
  let hasEntry = false;

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(trimmed, 'application/xml');
    const entry = doc.querySelector('entry');
    if (entry) {
      hasEntry = true;
      linkHref = entry.querySelector('link[href]')?.getAttribute('href') || '';
      idText = entry.querySelector('id')?.textContent?.trim() || '';
      titleText = entry.querySelector('title')?.textContent?.trim() || '';
      updatedText = entry.querySelector('updated')?.textContent?.trim() || '';
      contentText = entry.querySelector('content')?.textContent?.trim() || '';
    }
  } else {
    const entryMatch = trimmed.match(/<entry\b[^>]*>([\s\S]*?)<\/entry>/i);
    if (entryMatch) {
      hasEntry = true;
      firstEntryXml = entryMatch[1];
      linkHref = firstEntryXml.match(/<link[^>]+href="([^"]+)"/i)?.[1] || '';
      idText = firstEntryXml.match(/<id[^>]*>([\s\S]*?)<\/id>/i)?.[1]?.trim() || '';
      titleText = firstEntryXml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
      updatedText = firstEntryXml.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i)?.[1]?.trim() || '';
      contentText = firstEntryXml.match(/<content[^>]*>([\s\S]*?)<\/content>/i)?.[1]?.trim() || '';
    }
  }

  if (!hasEntry) {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      releaseName: `v${currentVersion}`,
      releaseNotes: '',
      releaseUrl: GITHUB_LATEST_RELEASE_PAGE,
      apkUrl: null,
      apkName: null,
      apkSize: null,
      publishedAt: null,
      checkedAt: new Date().toISOString(),
      source: 'atom',
    };
  }

  const tagFromLink = linkHref.match(/\/releases\/tag\/([^/?#]+)/i)?.[1];
  const tagFromId = idText.split('/').filter(Boolean).pop();
  const candidates = [
    tagFromLink ? decodeURIComponent(tagFromLink) : '',
    tagFromId || '',
    titleText,
  ].filter(Boolean);

  const rawTag =
    candidates.find((c) => /\d+\.\d+/.test(c)) || candidates[0] || '';

  if (!rawTag) {
    throw new Error('Could not extract release tag from Atom feed');
  }

  const latestTag = rawTag.trim();
  const latestVersion = normalizeVersion(latestTag) || currentVersion;
  const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;

  return {
    hasUpdate,
    currentVersion,
    latestVersion,
    releaseName: titleText || latestTag,
    releaseNotes: stripHtml(contentText),
    releaseUrl: linkHref || GITHUB_LATEST_RELEASE_PAGE,
    apkUrl: null,
    apkName: null,
    apkSize: null,
    publishedAt: updatedText || null,
    checkedAt: new Date().toISOString(),
    source: 'atom',
  };
}

async function resolveVerifiedApkAssetFromReleaseHtml(
  tag: string,
): Promise<{ apkUrl: string; apkName: string } | null> {
  const cleanTag = String(tag || '').trim();
  if (!cleanTag) return null;
  const expandedUrl = `https://github.com/${GITHUB_REPO}/releases/expanded_assets/${encodeURIComponent(cleanTag)}`;

  let html = '';
  try {
    if (typeof window !== 'undefined' && typeof window.AndroidUpdater?.fetchText === 'function') {
      html = await fetchTextNative(expandedUrl);
    } else {
      const res = await fetch(expandedUrl, { cache: 'no-store' });
      if (!res.ok) return null;
      html = await res.text();
    }
  } catch {
    return null;
  }

  const match = html.match(
    /href="([^"]*\/releases\/download\/[^"]+\/([^"/?#]+\.apk))"/i,
  );
  if (!match) return null;
  const href = match[1];
  const fileName = decodeURIComponent(match[2] || 'SheVeils.apk');
  const fullUrl = href.startsWith('http') ? href : `https://github.com${href}`;
  return { apkUrl: fullUrl, apkName: fileName };
}

function fetchTextNative(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const bridge = window.AndroidUpdater;
    if (!bridge || typeof bridge.fetchText !== 'function') {
      reject(new Error('Native fetchText bridge unavailable'));
      return;
    }

    const callbackId = `cb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const prevHandler = window.__onSheVeilsFetchResult;
    const timeoutId = window.setTimeout(() => {
      if (window.__onSheVeilsFetchResult === handler) {
        window.__onSheVeilsFetchResult = prevHandler;
      }
      reject(new Error('Native fetch timed out'));
    }, 12000);

    const handler = (payload: NativeFetchResult) => {
      if (!payload || payload.callbackId !== callbackId) {
        if (prevHandler) prevHandler(payload);
        return;
      }
      window.clearTimeout(timeoutId);
      window.__onSheVeilsFetchResult = prevHandler;
      if (payload.ok && typeof payload.body === 'string') {
        resolve(payload.body);
      } else {
        reject(new Error(payload.error || `Native fetch failed (${payload.status || 0})`));
      }
    };

    window.__onSheVeilsFetchResult = handler;
    bridge.fetchText(url, callbackId);
  });
}

async function fetchReleasesAtom(currentVersion: string): Promise<AppUpdateInfo> {
  let info: AppUpdateInfo | null = null;
  if (typeof window !== 'undefined' && typeof window.AndroidUpdater?.fetchText === 'function') {
    try {
      const xml = await fetchTextNative(GITHUB_RELEASES_ATOM);
      info = parseReleasesAtom(xml, currentVersion);
    } catch {
      // fall through to standard browser fetch
    }
  }

  if (!info) {
    const res = await fetch(GITHUB_RELEASES_ATOM, {
      headers: {
        Accept: 'application/atom+xml, application/xml, text/xml',
      },
      cache: 'no-store',
    });

    if (res.status === 404) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        releaseName: `v${currentVersion}`,
        releaseNotes: '',
        releaseUrl: GITHUB_LATEST_RELEASE_PAGE,
        apkUrl: null,
        apkName: null,
        apkSize: null,
        publishedAt: null,
        checkedAt: new Date().toISOString(),
        source: 'atom',
      };
    }

    if (!res.ok) {
      throw new Error(`Atom feed check failed (${res.status})`);
    }

    const xml = await res.text();
    info = parseReleasesAtom(xml, currentVersion);
  }

  if (info.hasUpdate) {
    const tagFromUrl =
      info.releaseUrl.match(/\/releases\/tag\/([^/?#]+)/i)?.[1] || `v${info.latestVersion}`;
    const verifiedAsset = await resolveVerifiedApkAssetFromReleaseHtml(
      decodeURIComponent(tagFromUrl),
    );
    if (verifiedAsset) {
      info = {
        ...info,
        apkUrl: verifiedAsset.apkUrl,
        apkName: verifiedAsset.apkName,
      };
    }
  }

  return info;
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

async function fetchLatestReleaseApi(currentVersion: string): Promise<AppUpdateInfo> {
  let data: GithubReleaseResponse | null = null;

  if (typeof window !== 'undefined' && typeof window.AndroidUpdater?.fetchText === 'function') {
    try {
      const raw = await fetchTextNative(GITHUB_LATEST_RELEASE_API);
      data = JSON.parse(raw) as GithubReleaseResponse;
    } catch {
      // fall through to standard browser fetch
    }
  }

  if (!data) {
    const res = await fetch(GITHUB_LATEST_RELEASE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    });

    if (res.status === 404) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
        releaseName: `v${currentVersion}`,
        releaseNotes: '',
        releaseUrl: GITHUB_LATEST_RELEASE_PAGE,
        apkUrl: null,
        apkName: null,
        apkSize: null,
        publishedAt: null,
        checkedAt: new Date().toISOString(),
        source: 'api',
      };
    }

    if (!res.ok) {
      throw new Error(`GitHub Release check failed (${res.status})`);
    }

    data = (await res.json()) as GithubReleaseResponse;
  }

  const rawTag = String(data.tag_name || data.name || currentVersion).trim();
  const latestVersion = normalizeVersion(rawTag) || currentVersion;
  const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const apkAsset =
    assets.find((a) => String(a.name || '').toLowerCase() === 'sheveils.apk') ||
    assets.find((a) => String(a.name || '').toLowerCase().endsWith('.apk')) ||
    null;

  return {
    hasUpdate,
    currentVersion,
    latestVersion,
    releaseName: String(data.name || `v${latestVersion}`),
    releaseNotes: String(data.body || ''),
    releaseUrl: String(data.html_url || GITHUB_LATEST_RELEASE_PAGE),
    apkUrl: hasUpdate ? apkAsset?.browser_download_url || null : null,
    apkName: hasUpdate ? apkAsset?.name || (apkAsset ? 'SheVeils.apk' : null) : null,
    apkSize: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
    publishedAt: data.published_at || null,
    checkedAt: new Date().toISOString(),
    source: 'api',
  };
}

export function readCachedUpdateCheck(currentVersion: string): AppUpdateInfo | null {
  try {
    const raw = localStorage.getItem(UPDATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppUpdateInfo & { savedAtMs?: number };
    if (!parsed || typeof parsed !== 'object') return null;

    // Auto-invalidate whenever installed app version has changed (prevents post-update stale banner!)
    if (normalizeVersion(parsed.currentVersion) !== normalizeVersion(currentVersion)) {
      localStorage.removeItem(UPDATE_CACHE_KEY);
      return null;
    }

    const latestNorm = normalizeVersion(parsed.latestVersion) || currentVersion;
    const stillHasUpdate = compareVersions(latestNorm, currentVersion) > 0;
    return {
      ...parsed,
      currentVersion,
      latestVersion: latestNorm,
      hasUpdate: stillHasUpdate,
      apkUrl: stillHasUpdate ? parsed.apkUrl : null,
    };
  } catch {
    return null;
  }
}

function writeCachedUpdateCheck(info: AppUpdateInfo): void {
  try {
    localStorage.setItem(
      UPDATE_CACHE_KEY,
      JSON.stringify({
        ...info,
        savedAtMs: Date.now(),
      }),
    );
  } catch {
    // ignore storage errors
  }
}

let inFlightCheck: Promise<AppUpdateInfo> | null = null;

export async function checkForAppUpdate(): Promise<AppUpdateInfo> {
  if (inFlightCheck) return inFlightCheck;

  inFlightCheck = (async () => {
    const currentVersion = await getInstalledAppVersion();
    let result: AppUpdateInfo;
    try {
      result = await fetchLatestReleaseApi(currentVersion);
    } catch {
      result = await fetchReleasesAtom(currentVersion);
    }
    writeCachedUpdateCheck(result);
    return result;
  })();

  try {
    return await inFlightCheck;
  } finally {
    inFlightCheck = null;
  }
}

export async function checkForAppUpdateSmart(force = false): Promise<AppUpdateInfo | null> {
  const currentVersion = await getInstalledAppVersion();
  if (!force) {
    try {
      const raw = localStorage.getItem(UPDATE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AppUpdateInfo & { savedAtMs?: number };
        const ageMs = Date.now() - (Number(parsed.savedAtMs) || 0);
        if (
          normalizeVersion(parsed.currentVersion) === normalizeVersion(currentVersion) &&
          ageMs >= 0 &&
          ageMs < AUTO_CHECK_TTL_MS
        ) {
          return readCachedUpdateCheck(currentVersion);
        }
      }
    } catch {
      // fall through to network check
    }
  }

  try {
    return await checkForAppUpdate();
  } catch {
    return readCachedUpdateCheck(currentVersion);
  }
}

export function openLatestReleaseInBrowser(): void {
  if (
    typeof window !== 'undefined' &&
    typeof window.AndroidUpdater?.openExternalUrl === 'function'
  ) {
    window.AndroidUpdater.openExternalUrl(GITHUB_LATEST_RELEASE_PAGE);
    return;
  }
  const a = document.createElement('a');
  a.href = GITHUB_LATEST_RELEASE_PAGE;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function applyAppUpdate(
  info: AppUpdateInfo,
): Promise<'native_bridge' | 'apk_download' | 'web_reload'> {
  if (isNativeApp()) {
    const targetUrl = info.apkUrl || info.releaseUrl || GITHUB_LATEST_RELEASE_PAGE;
    const fileName = info.apkName || 'SheVeils.apk';
    if (info.apkUrl && hasNativeUpdaterBridge() && window.AndroidUpdater) {
      window.AndroidUpdater.downloadAndInstall(info.apkUrl, fileName);
      return 'native_bridge';
    }
    if (
      !info.apkUrl &&
      typeof window !== 'undefined' &&
      typeof window.AndroidUpdater?.openExternalUrl === 'function'
    ) {
      window.AndroidUpdater.openExternalUrl(targetUrl);
      return 'apk_download';
    }
    const a = document.createElement('a');
    a.href = targetUrl;
    if (info.apkUrl) {
      a.download = fileName;
    } else {
      a.target = '_blank';
    }
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return 'apk_download';
  }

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
