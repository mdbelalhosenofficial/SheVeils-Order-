import { isNativeApp } from './native';
import { isSupabaseConfigured, supabase } from './supabase';

export type DevicePlatform = 'android' | 'ios' | 'web';

export interface StaffDeviceInfo {
  deviceKey: string;
  deviceLabel: string;
  platform: DevicePlatform;
  isNative: boolean;
  appVersion: string;
}

export interface ConnectedDeviceRecord {
  id?: string;
  user_id: string;
  device_key: string;
  staff_name: string;
  device_label: string;
  platform: DevicePlatform;
  is_native: boolean;
  app_version: string;
  last_seen_at: string;
  isOnline: boolean;
  isCurrentDevice: boolean;
  source: 'live' | 'db' | 'both';
}

const DEVICE_KEY_STORAGE = 'sheveils_device_key_v1';
const PRESENCE_CHANNEL = 'sheveils_active_devices_v1';
const HEARTBEAT_INTERVAL_MS = 3 * 60_000;
const ONLINE_WINDOW_MS = 5 * 60_000;
const EVENT_NAME = 'sheveils:devices-updated';

let dbTableUnavailable = false;
let livePresenceMap = new Map<string, ConnectedDeviceRecord>();
let activeChannel: ReturnType<typeof supabase.channel> | null = null;
let activeIdentityKey = '';
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let cleanupVisibility: (() => void) | null = null;

function resolveAppVersion(): string {
  try {
    const v = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
    return String(v || 'unknown').slice(0, 40);
  } catch {
    return 'unknown';
  }
}

export function getOrCreateDeviceKey(): string {
  if (typeof localStorage === 'undefined') return 'device-ssr-fallback';
  try {
    const existing = localStorage.getItem(DEVICE_KEY_STORAGE);
    if (existing && existing.length >= 8 && existing.length <= 120) {
      return existing;
    }
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    const next = `dev-${rand}`.slice(0, 120);
    localStorage.setItem(DEVICE_KEY_STORAGE, next);
    return next;
  } catch {
    return `dev-temp-${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function parseDeviceLabel(userAgent: string, isNative: boolean): {
  label: string;
  platform: DevicePlatform;
} {
  const ua = userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isIPhone = /iPhone/i.test(ua);
  const isIPad = /iPad/i.test(ua);
  const isWindows = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIPhone && !isIPad;
  const isLinux = /Linux/i.test(ua) && !isAndroid;

  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /SamsungBrowser/i.test(ua)
      ? 'Samsung Internet'
      : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
        ? 'Chrome'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
            ? 'Safari'
            : 'Browser';

  if (isAndroid) {
    // Extract Android device model (e.g., "Android 14; SM-A546E Build/...")
    const modelMatch = ua.match(/Android\s[\d.]+;\s*([^;)]+?)(?:\s+Build\/|;|\))/i);
    const rawModel = modelMatch?.[1]?.trim() || '';
    const model =
      rawModel && !/^(wv|K|Mobile)$/i.test(rawModel)
        ? rawModel.replace(/\s+/g, ' ').slice(0, 32)
        : 'Android Phone';
    return {
      label: isNative ? `${model} · Android App` : `${model} · ${browser}`,
      platform: 'android',
    };
  }

  if (isIPhone) {
    return {
      label: isNative ? 'iPhone · App' : `iPhone · ${browser}`,
      platform: 'ios',
    };
  }
  if (isIPad) {
    return {
      label: isNative ? 'iPad · App' : `iPad · ${browser}`,
      platform: 'ios',
    };
  }
  if (isWindows) return { label: `Windows PC · ${browser}`, platform: 'web' };
  if (isMac) return { label: `Mac · ${browser}`, platform: 'web' };
  if (isLinux) return { label: `Linux PC · ${browser}`, platform: 'web' };

  return { label: isNative ? 'Mobile App' : `Web · ${browser}`, platform: 'web' };
}

export function getCurrentDeviceInfo(): StaffDeviceInfo {
  const native = isNativeApp();
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const { label, platform } = parseDeviceLabel(ua, native);
  return {
    deviceKey: getOrCreateDeviceKey(),
    deviceLabel: label,
    platform,
    isNative: native,
    appVersion: resolveAppVersion(),
  };
}

function isMissingDeviceRelation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === '42883' ||
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    /staff_devices|heartbeat_staff_device|Could not find the (function|table)|does not exist/i.test(
      msg,
    )
  );
}

function emitDevicesUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT_NAME));
  }
}

export function subscribeLiveDevices(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb();
  window.addEventListener(EVENT_NAME, handler);
  return () => window.removeEventListener(EVENT_NAME, handler);
}

export function getLivePresenceDevices(): ConnectedDeviceRecord[] {
  return Array.from(livePresenceMap.values());
}

export async function sendDeviceHeartbeat(): Promise<{
  ok: boolean;
  unavailable?: boolean;
}> {
  if (dbTableUnavailable || !isSupabaseConfigured || typeof navigator === 'undefined' || !navigator.onLine) {
    return { ok: false, unavailable: dbTableUnavailable };
  }
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session?.user?.id) return { ok: false };

    const info = getCurrentDeviceInfo();
    const { error } = await supabase.rpc('heartbeat_staff_device', {
      p_device_key: info.deviceKey,
      p_device_label: info.deviceLabel,
      p_platform: info.platform,
      p_is_native: info.isNative,
      p_app_version: info.appVersion,
    });

    if (error) {
      if (isMissingDeviceRelation(error)) {
        dbTableUnavailable = true;
        return { ok: false, unavailable: true };
      }
      return { ok: false };
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function startStaffDeviceTracking(params: {
  userId: string;
  staffName: string;
}): void {
  if (!isSupabaseConfigured || typeof window === 'undefined' || !params.userId) return;
  const identityKey = `${params.userId}:${params.staffName || ''}`;
  if (activeChannel && activeIdentityKey === identityKey) return;

  stopStaffDeviceTracking();
  activeIdentityKey = identityKey;

  const info = getCurrentDeviceInfo();
  const presenceKey = `${params.userId}:${info.deviceKey}`;

  const rebuildPresenceMap = (channel: ReturnType<typeof supabase.channel>) => {
    const next = new Map<string, ConnectedDeviceRecord>();
    const rawState = channel.presenceState<Record<string, unknown>>();
    const currentKey = getOrCreateDeviceKey();

    Object.entries(rawState).forEach(([key, metas]) => {
      if (!Array.isArray(metas) || metas.length === 0) return;
      // Pick the most recent meta entry for this device key
      const latest = metas[metas.length - 1] || {};
      const userId = String(latest.user_id || key.split(':')[0] || '').trim();
      const deviceKey = String(latest.device_key || key.split(':').slice(1).join(':') || '').trim();
      if (!userId || !deviceKey) return;
      const rawPlatform = String(latest.platform || 'web');
      const platform: DevicePlatform =
        rawPlatform === 'android' || rawPlatform === 'ios' ? rawPlatform : 'web';
      const rec: ConnectedDeviceRecord = {
        user_id: userId,
        device_key: deviceKey,
        staff_name: String(latest.staff_name || '').trim(),
        device_label: String(latest.device_label || 'Unknown Device').trim(),
        platform,
        is_native: Boolean(latest.is_native),
        app_version: String(latest.app_version || 'unknown').trim(),
        last_seen_at: String(latest.last_seen_at || new Date().toISOString()),
        isOnline: true,
        isCurrentDevice: deviceKey === currentKey && userId === params.userId,
        source: 'live',
      };
      next.set(`${userId}:${deviceKey}`, rec);
    });

    livePresenceMap = next;
    emitDevicesUpdated();
  };

  const channel = supabase.channel(PRESENCE_CHANNEL, {
    config: { presence: { key: presenceKey } },
  });

  const trackSelf = async () => {
    if (activeChannel !== channel) return;
    const current = getCurrentDeviceInfo();
    await channel.track({
      user_id: params.userId,
      device_key: current.deviceKey,
      staff_name: params.staffName || '',
      device_label: current.deviceLabel,
      platform: current.platform,
      is_native: current.isNative,
      app_version: current.appVersion,
      last_seen_at: new Date().toISOString(),
    });
  };

  channel
    .on('presence', { event: 'sync' }, () => {
      if (activeChannel === channel) rebuildPresenceMap(channel);
    })
    .on('presence', { event: 'join' }, () => {
      if (activeChannel === channel) rebuildPresenceMap(channel);
    })
    .on('presence', { event: 'leave' }, () => {
      if (activeChannel === channel) rebuildPresenceMap(channel);
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED' && activeChannel === channel) {
        void trackSelf();
      }
    });

  activeChannel = channel;
  void sendDeviceHeartbeat();

  heartbeatTimer = setInterval(() => {
    if (navigator.onLine) {
      void sendDeviceHeartbeat();
      void trackSelf();
    }
  }, HEARTBEAT_INTERVAL_MS);

  const onVisibilityOrOnline = () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      void sendDeviceHeartbeat();
      void trackSelf();
    }
  };
  const onPageHide = () => {
    if (activeChannel === channel) {
      void channel.untrack();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityOrOnline);
  window.addEventListener('online', onVisibilityOrOnline);
  window.addEventListener('pagehide', onPageHide);
  cleanupVisibility = () => {
    document.removeEventListener('visibilitychange', onVisibilityOrOnline);
    window.removeEventListener('online', onVisibilityOrOnline);
    window.removeEventListener('pagehide', onPageHide);
  };
}

export function stopStaffDeviceTracking(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (cleanupVisibility) {
    cleanupVisibility();
    cleanupVisibility = null;
  }
  if (activeChannel) {
    void supabase.removeChannel(activeChannel);
    activeChannel = null;
  }
  activeIdentityKey = '';
  livePresenceMap = new Map();
  emitDevicesUpdated();
}

export async function fetchSavedStaffDevices(): Promise<{
  devices: ConnectedDeviceRecord[];
  unavailable: boolean;
  error?: string;
}> {
  if (!isSupabaseConfigured) {
    return { devices: [], unavailable: true };
  }
  try {
    const { data, error } = await supabase
      .from('staff_devices')
      .select('id,user_id,device_key,staff_name,device_label,platform,is_native,app_version,last_seen_at')
      .order('last_seen_at', { ascending: false })
      .limit(100);

    if (error) {
      if (isMissingDeviceRelation(error)) {
        dbTableUnavailable = true;
        return { devices: [], unavailable: true };
      }
      return { devices: [], unavailable: false, error: error.message };
    }
    dbTableUnavailable = false;
    const currentKey = getOrCreateDeviceKey();
    const { data: sessionData } = await supabase.auth.getSession();
    const currentUid = sessionData?.session?.user?.id || '';
    const nowMs = Date.now();

    const rows: ConnectedDeviceRecord[] = ((data as Array<Record<string, unknown>>) || []).map(
      (r) => {
        const lastSeen = String(r.last_seen_at || '');
        const lastMs = Date.parse(lastSeen);
        const online = Number.isFinite(lastMs) && nowMs - lastMs <= ONLINE_WINDOW_MS;
        const userId = String(r.user_id || '');
        const deviceKey = String(r.device_key || '');
        const rawPlatform = String(r.platform || 'web');
        const platform: DevicePlatform =
          rawPlatform === 'android' || rawPlatform === 'ios' ? rawPlatform : 'web';
        return {
          id: String(r.id || ''),
          user_id: userId,
          device_key: deviceKey,
          staff_name: String(r.staff_name || '').trim(),
          device_label: String(r.device_label || 'Unknown Device').trim(),
          platform,
          is_native: Boolean(r.is_native),
          app_version: String(r.app_version || 'unknown').trim(),
          last_seen_at: lastSeen,
          isOnline: online,
          isCurrentDevice: userId === currentUid && deviceKey === currentKey,
          source: 'db',
        };
      },
    );

    return { devices: rows, unavailable: false };
  } catch (err) {
    return {
      devices: [],
      unavailable: false,
      error: err instanceof Error ? err.message : 'Failed to load devices',
    };
  }
}

export async function removeStaffDevice(id: string): Promise<boolean> {
  if (!isSupabaseConfigured || !id) return false;
  const { error } = await supabase.from('staff_devices').delete().eq('id', id);
  return !error;
}

export function mergeConnectedDevices(
  liveDevices: ConnectedDeviceRecord[],
  dbDevices: ConnectedDeviceRecord[],
): ConnectedDeviceRecord[] {
  const map = new Map<string, ConnectedDeviceRecord>();

  for (const db of dbDevices) {
    map.set(`${db.user_id}:${db.device_key}`, { ...db });
  }

  for (const live of liveDevices) {
    const key = `${live.user_id}:${live.device_key}`;
    const existing = map.get(key);
    if (existing) {
      map.set(key, {
        ...existing,
        staff_name: live.staff_name || existing.staff_name,
        device_label: live.device_label || existing.device_label,
        platform: live.platform || existing.platform,
        is_native: live.is_native || existing.is_native,
        app_version: live.app_version || existing.app_version,
        last_seen_at:
          Date.parse(live.last_seen_at) >= Date.parse(existing.last_seen_at)
            ? live.last_seen_at
            : existing.last_seen_at,
        isOnline: true,
        isCurrentDevice: live.isCurrentDevice || existing.isCurrentDevice,
        source: 'both',
      });
    } else {
      map.set(key, { ...live, isOnline: true });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    return Date.parse(b.last_seen_at) - Date.parse(a.last_seen_at);
  });
}

export function formatRelativeLastSeen(iso: string, isBn: boolean): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return isBn ? 'অজানা' : 'Unknown';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 1) return isBn ? 'এইমাত্র' : 'Just now';
  if (diffMin < 60) {
    return isBn ? `${diffMin} মি. আগে` : `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return isBn ? `${diffHr} ঘন্টা আগে` : `${diffHr}h ago`;
  }
  const diffDay = Math.floor(diffHr / 24);
  return isBn ? `${diffDay} দিন আগে` : `${diffDay}d ago`;
}
