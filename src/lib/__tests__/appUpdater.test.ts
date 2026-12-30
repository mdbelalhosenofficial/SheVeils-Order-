import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compareVersions,
  extractStrictSemverTag,
  isNewerBuildAvailable,
  parseReleasesAtom,
  readCachedUpdateCheck,
} from '../appUpdater';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('appUpdater false-positive guards', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('never prompts update for the same versionName even if versionCode increased', () => {
    expect(isNewerBuildAvailable('3.2.1', 302010040, '3.2.1', 302010099)).toBe(false);
    expect(isNewerBuildAvailable('3.2.1', 1, '3.2.1', 302010050)).toBe(false);
    expect(isNewerBuildAvailable('3.2.2', 302020001, '3.2.1', 302010999)).toBe(false);
    expect(isNewerBuildAvailable('3.2.1', 302010040, '3.2.2', 302020001)).toBe(true);
  });

  it('compares semver cleanly across patch/minor/major', () => {
    expect(compareVersions('3.2.2', '3.2.1')).toBe(1);
    expect(compareVersions('3.2.1', '3.2.1')).toBe(0);
    expect(compareVersions('3.1.9', '3.2.0')).toBe(-1);
  });

  it('rejects prereleases, dates, and arbitrary strings in extractStrictSemverTag', () => {
    expect(extractStrictSemverTag('v3.2.2')).toBe('3.2.2');
    expect(extractStrictSemverTag('3.3.0')).toBe('3.3.0');
    expect(extractStrictSemverTag('v3.3.0-beta.1')).toBeNull();
    expect(extractStrictSemverTag('v3.3.0-rc1')).toBeNull();
    expect(extractStrictSemverTag('Release 2026.12.30')).toBeNull();
    expect(extractStrictSemverTag('2026.12.30')).toBeNull();
  });

  it('does not parse release titles containing dates as newer versions in Atom feed', () => {
    const atom = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <id>tag:github.com,2008:Repository/1/v3.2.1</id>
          <title>Update 2026.12.30</title>
          <link rel="alternate" href="https://github.com/org/repo/releases/tag/v3.2.1" />
          <updated>2026-12-30T00:00:00Z</updated>
          <content>Bug fixes</content>
        </entry>
      </feed>`;
    const res = parseReleasesAtom(atom, '3.2.1');
    expect(res.hasUpdate).toBe(false);
    expect(res.latestVersion).toBe('3.2.1');
  });

  it('drops legacy v3 cache and rejects equal-version cached hasUpdate:true', () => {
    localStorage.setItem(
      'sheveils_update_check_cache_v3',
      JSON.stringify({ hasUpdate: true, currentVersion: '3.2.1', latestVersion: '9.9.9', savedAtMs: Date.now() }),
    );
    localStorage.setItem(
      'sheveils_update_check_cache_v4',
      JSON.stringify({
        hasUpdate: true,
        currentVersion: '3.2.1',
        latestVersion: '3.2.1',
        latestVersionCode: 999999999,
        savedAtMs: Date.now(),
      }),
    );
    const cached = readCachedUpdateCheck('3.2.1');
    expect(localStorage.getItem('sheveils_update_check_cache_v3')).toBeNull();
    expect(cached?.hasUpdate).toBe(false);
  });
});
