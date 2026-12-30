import { describe, expect, it } from 'vitest';
import {
  formatRelativeLastSeen,
  mergeConnectedDevices,
  parseDeviceLabel,
  type ConnectedDeviceRecord,
} from '../deviceTracker';

describe('deviceTracker helpers', () => {
  it('parses human-readable device labels from user agents', () => {
    const androidNative = parseDeviceLabel(
      'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      true,
    );
    expect(androidNative).toEqual({
      label: 'SM-A546E · Android App',
      platform: 'android',
    });

    const iphoneWeb = parseDeviceLabel(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
      false,
    );
    expect(iphoneWeb).toEqual({
      label: 'iPhone · Safari',
      platform: 'ios',
    });

    const winChrome = parseDeviceLabel(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
      false,
    );
    expect(winChrome).toEqual({
      label: 'Windows PC · Chrome',
      platform: 'web',
    });
  });

  it('merges live presence and DB devices cleanly without duplicates and sorts online first', () => {
    const dbRows: ConnectedDeviceRecord[] = [
      {
        id: 'row-1',
        user_id: 'u1',
        device_key: 'dev-a',
        staff_name: 'Belal',
        device_label: 'SM-A546E · Android App',
        platform: 'android',
        is_native: true,
        app_version: '3.2.0',
        last_seen_at: '2026-12-30T06:00:00Z',
        isOnline: false,
        isCurrentDevice: false,
        source: 'db',
      },
      {
        id: 'row-2',
        user_id: 'u2',
        device_key: 'dev-b',
        staff_name: 'Ayesha',
        device_label: 'Redmi Note 12 · Android App',
        platform: 'android',
        is_native: true,
        app_version: '3.2.1',
        last_seen_at: '2026-12-30T06:30:00Z',
        isOnline: false,
        isCurrentDevice: false,
        source: 'db',
      },
    ];

    const liveRows: ConnectedDeviceRecord[] = [
      {
        user_id: 'u1',
        device_key: 'dev-a',
        staff_name: 'Belal',
        device_label: 'SM-A546E · Android App',
        platform: 'android',
        is_native: true,
        app_version: '3.2.1',
        last_seen_at: '2026-12-30T07:30:00Z',
        isOnline: true,
        isCurrentDevice: true,
        source: 'live',
      },
      {
        user_id: 'u3',
        device_key: 'dev-c',
        staff_name: 'Rahat',
        device_label: 'Windows PC · Chrome',
        platform: 'web',
        is_native: false,
        app_version: '3.2.1',
        last_seen_at: '2026-12-30T07:29:00Z',
        isOnline: true,
        isCurrentDevice: false,
        source: 'live',
      },
    ];

    const merged = mergeConnectedDevices(liveRows, dbRows);
    expect(merged).toHaveLength(3);
    expect(merged[0].staff_name).toBe('Belal');
    expect(merged[0].isOnline).toBe(true);
    expect(merged[0].id).toBe('row-1');
    expect(merged[0].app_version).toBe('3.2.1');
    expect(merged[0].source).toBe('both');
    expect(merged[1].staff_name).toBe('Rahat');
    expect(merged[1].isOnline).toBe(true);
    expect(merged[2].staff_name).toBe('Ayesha');
    expect(merged[2].isOnline).toBe(false);
  });

  it('formats relative last-seen labels cleanly', () => {
    const nowIso = new Date().toISOString();
    expect(formatRelativeLastSeen(nowIso, true)).toBe('এইমাত্র');
    expect(formatRelativeLastSeen(nowIso, false)).toBe('Just now');
  });
});
