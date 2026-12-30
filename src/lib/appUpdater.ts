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
export const GITHUB_VERSION_MANIFEST_URL = `https://github.com/${GITHUB_REPO}/releases/latest/download/version.json`;
export const GITHUB_RELEASES_ATOM = `https://github.com/${GITHUB_REPO}/releases.atom`;
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_LIST_API = `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=10`;
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO}/releases`;
export const GITHUB_LATEST_RELEASE_PAGE = `https://github.com/${GITHUB_REPO}/releases/latest`;

const UPDATE_CACHE_KEY = 'sheveils_update_check_cache_v4';
const LEGACY_UPDATE_CACHE_KEYS = [
  'sheveils_update_check_cache_v1',
  'sheveils_update_check_cache_v2',
  'sheveils_update_check_cache_v3',
];
const AUTO_CHECK_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours when up-to-date (avoids hammering GitHub during heavy order bursts)
const AUTO_CHECK_UPDATE_TTL_MS = 30 * 60 * 1000; // 30 minutes when a genuine update exists
const CACHE_MAX_FALLBACK_AGE_MS = 6 * 60 * 60 * 1000; // Never resurrect stale cached hasUpdate:true forever
const MISSING_APK_TTL_MS = 2 * 60 * 1000; // Retry if APK asset wasn't uploaded yet

export interface NativeUpdaterAppInfo {
  versionName: string;
  versionCode: number;
  canRequestPackageInstalls: boolean;
  pendingApkReady: boolean;
  pendingApkVersion: string;
  pendingApkPath: string;
}

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  currentVersionCode?: number;
  latestVersion: string;
  latestVersionCode?: number;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  apkUrl: string | null;
  apkName: string | null;
  apkSize: number | null;
  sha256?: string | null;
  publishedAt: string | null;
  checkedAt?: string;
  source?: 'manifest' | 'atom' | 'api' | 'releases_list';
}

export interface NativeUpdateEvent {
  state:
    | 'downloading'
    | 'verifying'
    | 'installing'
    | 'installed'
    | 'cancelled'
    | 'permission_required'
    | 'signature_mismatch'
    | 'error';
  progress?: number;
  downloadedBytes?: number;
  totalBytes?: number;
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
      downloadAndInstallVerified?: (apkUrl: string, fileName: string, expectedSha256: string) => void;
      fetchText?: (url: string, callbackId: string) => void;
      openExternalUrl?: (url: string) => void;
      getAppInfo?: () => string;
      installPendingApk?: () => void;
      openInstallPermissionSettings?: () => void;
    };
    __onSheVeilsUpdateState?: (payload: NativeUpdateEvent) => void;
    __onSheVeilsFetchResult?: (payload: NativeFetchResult) => void;
  }
}

export function getNativeUpdaterAppInfo(): NativeUpdaterAppInfo | null {
  if (typeof window === 'undefined' || typeof window.AndroidUpdater?.getAppInfo !== 'function') {
    return null;
  }
  try {
    const raw = window.AndroidUpdater.getAppInfo();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NativeUpdaterAppInfo>;
    return {
      versionName: normalizeVersion(parsed.versionName || ''),
      versionCode: Number(parsed.versionCode) || 0,
      canRequestPackageInstalls: Boolean(parsed.canRequestPackageInstalls),
      pendingApkReady: Boolean(parsed.pendingApkReady),
      pendingApkVersion: String(parsed.pendingApkVersion || ''),
      pendingApkPath: String(parsed.pendingApkPath || ''),
    };
  } catch {
    return null;
  }
}

export function canInstallPendingApkForVersion(targetVersion: string): boolean {
  const info = getNativeUpdaterAppInfo();
  if (!info?.pendingApkReady) return false;
  const ver = normalizeVersion(targetVersion);
  if (!ver) return false;
  // Never offer to install a cached APK that is the same or older than the currently installed version
  if (info.versionName && compareVersions(ver, info.versionName) <= 0) {
    return false;
  }
  const pendingVer = normalizeVersion(info.pendingApkVersion);
  return pendingVer ? compareVersions(pendingVer, ver) === 0 : false;
}

export function installPendingApkNative(): boolean {
  if (typeof window === 'undefined' || typeof window.AndroidUpdater?.installPendingApk !== 'function') {
    return false;
  }
  window.AndroidUpdater.installPendingApk();
  return true;
}

export function openInstallPermissionSettingsNative(): boolean {
  if (
    typeof window === 'undefined' ||
    typeof window.AndroidUpdater?.openInstallPermissionSettings !== 'function'
  ) {
    return false;
  }
  window.AndroidUpdater.openInstallPermissionSettings();
  return true;
}

export async function getInstalledAppVersion(): Promise<string> {
  if (isNativeApp()) {
    const nativeInfo = getNativeUpdaterAppInfo();
    if (nativeInfo?.versionName) {
      return nativeInfo.versionName;
    }
    try {
      const info = await App.getInfo();
      const nativeVer = normalizeVersion(info?.version || '');
      // Trust real installed native APK version so an older native binary always detects available updates
      if (nativeVer) {
        return nativeVer;
      }
    } catch {
      // fall back to package.json version when native App plugin is unavailable
    }
  }
  return APP_VERSION;
}

export function getInstalledVersionCode(): number {
  const nativeInfo = getNativeUpdaterAppInfo();
  return nativeInfo?.versionCode || 0;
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

/**
 * Extracts a strict release semver tag (e.g. "v3.2.2" or "3.2.2").
 * Rejects prereleases ("-beta", "-alpha", "-rc") and arbitrary strings with numbers/dates.
 */
export function extractStrictSemverTag(raw: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/(?:alpha|beta|rc|dev|nightly|draft|pre)/i.test(s)) return null;
  const m = s.match(/^v?(\d{1,3}\.\d{1,4}(?:\.\d{1,4})?)$/i);
  if (!m) return null;
  const major = parseInt(m[1].split('.')[0], 10);
  // Sanity guard against year-like numbers (e.g. 2026.12.30) masquerading as app versions
  if (!Number.isFinite(major) || major >= 100) return null;
  return m[1];
}

export function isNewerBuildAvailable(
  currentVersion: string,
  _currentVersionCode: number,
  latestVersion: string,
  _latestVersionCode?: number,
): boolean {
  const cur = normalizeVersion(currentVersion);
  const lat = normalizeVersion(latestVersion);
  if (!cur || !lat) return false;
  // Strictly compare semver release version ONLY.
  // Never nag users to update when they already have the same versionName (even if CI rebuilt with a higher run_number/versionCode).
  return compareVersions(lat, cur) > 0;
}

export function hasNativeUpdaterBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.AndroidUpdater?.downloadAndInstall === 'function'
  );
}

const nativeUpdateListeners = new Set<(ev: NativeUpdateEvent) => void>();

export function subscribeNativeUpdateEvents(
  listener: (ev: NativeUpdateEvent) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  nativeUpdateListeners.add(listener);
  window.__onSheVeilsUpdateState = (payload) => {
    if (payload && typeof payload === 'object') {
      nativeUpdateListeners.forEach((fn) => fn(payload));
    }
  };
  return () => {
    nativeUpdateListeners.delete(listener);
    if (nativeUpdateListeners.size === 0 && window.__onSheVeilsUpdateState) {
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
  const decodedLinkTag = tagFromLink ? decodeURIComponent(tagFromLink).trim() : '';
  const decodedIdTag = tagFromId ? tagFromId.trim() : '';

  // Strictly trust release tag URL/ID only — never parse release titles (which may contain dates or unrelated numbers)
  const strictVersion =
    extractStrictSemverTag(decodedLinkTag) || extractStrictSemverTag(decodedIdTag);

  if (!strictVersion) {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      releaseName: titleText || `v${currentVersion}`,
      releaseNotes: '',
      releaseUrl: linkHref || GITHUB_LATEST_RELEASE_PAGE,
      apkUrl: null,
      apkName: null,
      apkSize: null,
      publishedAt: updatedText || null,
      checkedAt: new Date().toISOString(),
      source: 'atom',
    };
  }

  const latestVersion = strictVersion;
  const hasUpdate = isNewerBuildAvailable(currentVersion, 0, latestVersion);

  return {
    hasUpdate,
    currentVersion,
    latestVersion,
    releaseName: titleText || decodedLinkTag || `v${latestVersion}`,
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

const pendingNativeFetches = new Map<
  string,
  {
    resolve: (body: string) => void;
    reject: (err: Error) => void;
    timer: number;
  }
>();

function ensureNativeFetchDispatcher(): void {
  if (typeof window === 'undefined') return;
  window.__onSheVeilsFetchResult = (payload: NativeFetchResult) => {
    if (!payload || !payload.callbackId) return;
    const pending = pendingNativeFetches.get(payload.callbackId);
    if (!pending) return;
    pendingNativeFetches.delete(payload.callbackId);
    window.clearTimeout(pending.timer);
    if (payload.ok && typeof payload.body === 'string') {
      pending.resolve(payload.body);
    } else {
      pending.reject(new Error(payload.error || `Native fetch failed (${payload.status || 0})`));
    }
  };
}

function fetchTextNative(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const bridge = window.AndroidUpdater;
    if (!bridge || typeof bridge.fetchText !== 'function') {
      reject(new Error('Native fetchText bridge unavailable'));
      return;
    }

    ensureNativeFetchDispatcher();
    const callbackId = `cb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const timer = window.setTimeout(() => {
      const pending = pendingNativeFetches.get(callbackId);
      if (!pending) return;
      pendingNativeFetches.delete(callbackId);
      pending.reject(new Error('Native fetch timed out'));
    }, 12000);

    pendingNativeFetches.set(callbackId, { resolve, reject, timer });
    try {
      bridge.fetchText(url, callbackId);
    } catch (err) {
      pendingNativeFetches.delete(callbackId);
      window.clearTimeout(timer);
      reject(err instanceof Error ? err : new Error('Native fetch invocation failed'));
    }
  });
}

async function fetchTextSmart(url: string, accept: string): Promise<string> {
  if (typeof window !== 'undefined' && typeof window.AndroidUpdater?.fetchText === 'function') {
    try {
      return await fetchTextNative(url);
    } catch {
      // fall through to browser fetch
    }
  }
  const sep = url.includes('?') ? '&' : '?';
  const res = await fetch(`${url}${sep}_ts=${Date.now()}`, {
    headers: { Accept: accept },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return await res.text();
}

async function resolveVerifiedApkAssetFromReleaseHtml(
  tag: string,
): Promise<{ apkUrl: string; apkName: string } | null> {
  const cleanTag = String(tag || '').trim();
  if (!cleanTag) return null;
  const expandedUrl = `https://github.com/${GITHUB_REPO}/releases/expanded_assets/${encodeURIComponent(cleanTag)}`;

  let html = '';
  try {
    html = await fetchTextSmart(expandedUrl, 'text/html,*/*');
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

interface VersionManifestJson {
  version?: string;
  versionCode?: number;
  tag?: string;
  apkName?: string;
  apkSize?: number;
  sha256?: string;
  publishedAt?: string;
}

/**
 * Primary update source: direct release manifest (`version.json`).
 * Zero GitHub API rate limit, works reliably on every mobile carrier IP,
 * and carries exact `versionCode` + `sha256` checksum.
 */
async function fetchVersionManifest(
  currentVersion: string,
  currentVersionCode: number,
): Promise<AppUpdateInfo> {
  const raw = await fetchTextSmart(GITHUB_VERSION_MANIFEST_URL, 'application/json,*/*');
  const data = JSON.parse(raw) as VersionManifestJson;
  const latestVersion =
    extractStrictSemverTag(data.version || '') || extractStrictSemverTag(data.tag || '');
  if (!latestVersion) {
    throw new Error('Invalid version manifest');
  }
  const latestVersionCode = Number(data.versionCode) || 0;
  const tag = String(data.tag || `v${latestVersion}`).trim();
  const hasUpdate = isNewerBuildAvailable(
    currentVersion,
    currentVersionCode,
    latestVersion,
    latestVersionCode,
  );
  const apkName = String(data.apkName || 'SheVeils.apk').trim();
  const apkUrl = hasUpdate
    ? `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(apkName)}`
    : null;

  return {
    hasUpdate,
    currentVersion,
    currentVersionCode: currentVersionCode || undefined,
    latestVersion,
    latestVersionCode: latestVersionCode || undefined,
    releaseName: `SheVeils v${latestVersion}`,
    releaseNotes: '',
    releaseUrl: `https://github.com/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tag)}`,
    apkUrl,
    apkName: hasUpdate ? apkName : null,
    apkSize: typeof data.apkSize === 'number' ? data.apkSize : null,
    sha256: data.sha256 ? String(data.sha256).trim().toLowerCase() : null,
    publishedAt: data.publishedAt || null,
    checkedAt: new Date().toISOString(),
    source: 'manifest',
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
  draft?: boolean;
  prerelease?: boolean;
  assets?: GithubAsset[];
}

function mapGithubReleaseToUpdateInfo(
  data: GithubReleaseResponse,
  currentVersion: string,
  currentVersionCode: number,
  source: 'api' | 'releases_list',
): AppUpdateInfo {
  const rawTag = String(data.tag_name || '').trim();
  const strictVer = extractStrictSemverTag(rawTag);
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const apkAsset =
    assets.find((a) => String(a.name || '').toLowerCase() === 'sheveils.apk') ||
    assets.find((a) => String(a.name || '').toLowerCase().endsWith('.apk')) ||
    null;

  // Never trigger an update from drafts, prereleases, invalid tags, or releases without an APK asset
  const validRelease = !data.draft && !data.prerelease && Boolean(strictVer) && Boolean(apkAsset);
  const latestVersion = strictVer || currentVersion;
  const hasUpdate =
    validRelease && isNewerBuildAvailable(currentVersion, currentVersionCode, latestVersion);

  return {
    hasUpdate,
    currentVersion,
    currentVersionCode: currentVersionCode || undefined,
    latestVersion,
    releaseName: String(data.name || `v${latestVersion}`),
    releaseNotes: String(data.body || ''),
    releaseUrl: String(data.html_url || GITHUB_LATEST_RELEASE_PAGE),
    apkUrl: hasUpdate ? apkAsset?.browser_download_url || buildApkDownloadUrl(rawTag) : null,
    apkName: hasUpdate ? apkAsset?.name || 'SheVeils.apk' : null,
    apkSize: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
    publishedAt: data.published_at || null,
    checkedAt: new Date().toISOString(),
    source,
  };
}

async function fetchLatestReleaseApi(
  currentVersion: string,
  currentVersionCode: number,
): Promise<AppUpdateInfo> {
  const raw = await fetchTextSmart(GITHUB_LATEST_RELEASE_API, 'application/vnd.github+json');
  const data = JSON.parse(raw) as GithubReleaseResponse;
  return mapGithubReleaseToUpdateInfo(data, currentVersion, currentVersionCode, 'api');
}

async function fetchReleasesListApi(
  currentVersion: string,
  currentVersionCode: number,
): Promise<AppUpdateInfo> {
  const raw = await fetchTextSmart(GITHUB_RELEASES_LIST_API, 'application/vnd.github+json');
  const list = JSON.parse(raw) as GithubReleaseResponse[];
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('No releases found');
  }
  const eligible = list
    .filter((r) => {
      if (r.draft || r.prerelease) return false;
      const ver = extractStrictSemverTag(String(r.tag_name || ''));
      if (!ver) return false;
      const assets = Array.isArray(r.assets) ? r.assets : [];
      return assets.some((a) => String(a.name || '').toLowerCase().endsWith('.apk'));
    })
    .sort((a, b) =>
      compareVersions(
        extractStrictSemverTag(String(b.tag_name || '')) || '0.0.0',
        extractStrictSemverTag(String(a.tag_name || '')) || '0.0.0',
      ),
    );
  const chosen = eligible[0];
  if (!chosen) {
    return {
      hasUpdate: false,
      currentVersion,
      currentVersionCode: currentVersionCode || undefined,
      latestVersion: currentVersion,
      releaseName: `v${currentVersion}`,
      releaseNotes: '',
      releaseUrl: GITHUB_LATEST_RELEASE_PAGE,
      apkUrl: null,
      apkName: null,
      apkSize: null,
      publishedAt: null,
      checkedAt: new Date().toISOString(),
      source: 'releases_list',
    };
  }
  return mapGithubReleaseToUpdateInfo(chosen, currentVersion, currentVersionCode, 'releases_list');
}

async function fetchReleasesAtom(
  currentVersion: string,
  currentVersionCode: number,
): Promise<AppUpdateInfo> {
  const xml = await fetchTextSmart(GITHUB_RELEASES_ATOM, 'application/atom+xml,application/xml,text/xml');
  let info = parseReleasesAtom(xml, currentVersion);
  info.currentVersionCode = currentVersionCode || undefined;

  if (info.hasUpdate) {
    const tagFromUrl =
      info.releaseUrl.match(/\/releases\/tag\/([^/?#]+)/i)?.[1] || `v${info.latestVersion}`;
    const decodedTag = decodeURIComponent(tagFromUrl);
    const verifiedAsset = await resolveVerifiedApkAssetFromReleaseHtml(decodedTag);
    info = {
      ...info,
      apkUrl: verifiedAsset?.apkUrl || buildApkDownloadUrl(decodedTag),
      apkName: verifiedAsset?.apkName || 'SheVeils.apk',
    };
  }

  return info;
}

function clearLegacyUpdateCaches(): void {
  try {
    for (const key of LEGACY_UPDATE_CACHE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export function readCachedUpdateCheck(currentVersion: string): AppUpdateInfo | null {
  try {
    clearLegacyUpdateCaches();
    const raw = localStorage.getItem(UPDATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppUpdateInfo & { savedAtMs?: number };
    if (!parsed || typeof parsed !== 'object') return null;

    const ageMs = Date.now() - (Number(parsed.savedAtMs) || 0);
    if (ageMs < 0 || ageMs > CACHE_MAX_FALLBACK_AGE_MS) {
      localStorage.removeItem(UPDATE_CACHE_KEY);
      return null;
    }

    const currentVersionCode = getInstalledVersionCode();
    const latestNorm = extractStrictSemverTag(parsed.latestVersion || '');
    const stillHasUpdate = Boolean(
      latestNorm && isNewerBuildAvailable(currentVersion, currentVersionCode, latestNorm),
    );

    if (normalizeVersion(parsed.currentVersion) !== normalizeVersion(currentVersion) && !stillHasUpdate) {
      localStorage.removeItem(UPDATE_CACHE_KEY);
      return null;
    }

    return {
      ...parsed,
      currentVersion,
      currentVersionCode: currentVersionCode || undefined,
      latestVersion: latestNorm || currentVersion,
      hasUpdate: stillHasUpdate,
      apkUrl: stillHasUpdate ? parsed.apkUrl : null,
      apkName: stillHasUpdate ? parsed.apkName : null,
    };
  } catch {
    return null;
  }
}

function writeCachedUpdateCheck(info: AppUpdateInfo): void {
  try {
    clearLegacyUpdateCaches();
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
    const currentVersionCode = getInstalledVersionCode();
    let result: AppUpdateInfo | null = null;

    // 1. Direct version.json manifest (no API rate limit, exact versionCode + SHA-256!)
    try {
      result = await fetchVersionManifest(currentVersion, currentVersionCode);
    } catch {
      // fall through
    }

    // 2. GitHub /releases/latest API (also enrich releaseNotes if manifest succeeded and has update!)
    if (!result) {
      try {
        result = await fetchLatestReleaseApi(currentVersion, currentVersionCode);
      } catch {
        // fall through
      }
    } else if (result.hasUpdate && !result.releaseNotes) {
      try {
        const apiInfo = await fetchLatestReleaseApi(currentVersion, currentVersionCode);
        if (compareVersions(apiInfo.latestVersion, result.latestVersion) === 0) {
          result = {
            ...result,
            releaseName: apiInfo.releaseName || result.releaseName,
            releaseNotes: apiInfo.releaseNotes || result.releaseNotes,
            apkSize: result.apkSize || apiInfo.apkSize,
          };
        }
      } catch {
        // keep manifest result even if API is rate-limited
      }
    }

    // 3. GitHub /releases?per_page=10 (finds newest release WITH an APK asset)
    if (!result || (result.hasUpdate && !result.apkUrl)) {
      try {
        const listRes = await fetchReleasesListApi(currentVersion, currentVersionCode);
        if (!result || listRes.apkUrl) {
          result = listRes;
        }
      } catch {
        // fall through
      }
    }

    // 4. Atom feed + expanded_assets HTML fallback (no API rate limit)
    if (!result) {
      result = await fetchReleasesAtom(currentVersion, currentVersionCode);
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
  // On Web / AI Studio Preview, updates are delivered automatically via Vite PWA/hosting —
  // never nag web users in the background about GitHub Android APK releases.
  if (!force && !isNativeApp()) {
    return null;
  }

  const currentVersion = await getInstalledAppVersion();
  const currentVersionCode = getInstalledVersionCode();
  if (!force) {
    try {
      clearLegacyUpdateCaches();
      const raw = localStorage.getItem(UPDATE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AppUpdateInfo & { savedAtMs?: number };
        const ageMs = Date.now() - (Number(parsed.savedAtMs) || 0);
        const ttl = parsed.hasUpdate
          ? parsed.apkUrl
            ? AUTO_CHECK_UPDATE_TTL_MS
            : MISSING_APK_TTL_MS
          : AUTO_CHECK_TTL_MS;
        if (
          normalizeVersion(parsed.currentVersion) === normalizeVersion(currentVersion) &&
          (parsed.currentVersionCode || 0) === currentVersionCode &&
          ageMs >= 0 &&
          ageMs < ttl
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

export function openLatestReleaseInBrowser(customUrl?: string): void {
  const url = customUrl || GITHUB_LATEST_RELEASE_PAGE;
  if (
    typeof window !== 'undefined' &&
    typeof window.AndroidUpdater?.openExternalUrl === 'function'
  ) {
    window.AndroidUpdater.openExternalUrl(url);
    return;
  }
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function applyAppUpdate(
  info: AppUpdateInfo,
): Promise<'native_bridge' | 'native_cached' | 'apk_download' | 'web_reload'> {
  if (isNativeApp()) {
    let resolved = info;

    // 1. Instant 0s install if this exact APK is already downloaded & verified on disk
    if (canInstallPendingApkForVersion(resolved.latestVersion) && installPendingApkNative()) {
      return 'native_cached';
    }

    // 2. If apkUrl is missing, perform a live check right now so we never bounce the user out unnecessarily
    if (!resolved.apkUrl) {
      try {
        const fresh = await checkForAppUpdate();
        if (fresh.hasUpdate && fresh.apkUrl) {
          resolved = fresh;
        }
      } catch {
        // fall through to deterministic direct release asset URL
      }
    }

    const versionTag = normalizeVersion(resolved.latestVersion) || 'latest';
    const tagFromUrl =
      resolved.releaseUrl?.match(/\/releases\/tag\/([^/?#]+)/i)?.[1] || `v${versionTag}`;
    const directApkUrl = resolved.apkUrl || buildApkDownloadUrl(decodeURIComponent(tagFromUrl));
    const fileName = `SheVeils-v${versionTag}.apk`;

    // 3. Download & install directly inside the app via AndroidUpdater bridge
    if (hasNativeUpdaterBridge() && window.AndroidUpdater) {
      if (typeof window.AndroidUpdater.downloadAndInstallVerified === 'function') {
        window.AndroidUpdater.downloadAndInstallVerified(
          directApkUrl,
          fileName,
          resolved.sha256 || '',
        );
      } else {
        window.AndroidUpdater.downloadAndInstall(directApkUrl, fileName);
      }
      return 'native_bridge';
    }

    // 4. Legacy fallback only if native updater bridge is absent
    const a = document.createElement('a');
    a.href = directApkUrl;
    a.download = fileName;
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
      await Promise.all(
        keys
          .filter(
            (k) =>
              !k.startsWith('sheveils-isnet-') &&
              !k.startsWith('sheveils-studio-fonts-'),
          )
          .map((k) => caches.delete(k)),
      );
    }
  } catch {
    // ignore SW/cache cleanup errors
  }
  window.location.reload();
  return 'web_reload';
}
