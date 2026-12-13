import { getDhakaTodayStr } from '@/lib/format';

const NOTIFIED_KEY = 'sheveils_duty_notified_v1';
const ALERTS_ENABLED_KEY = 'sheveils_duty_alerts_enabled_v1';

export type DutyNotificationKind = 'upcoming' | 'start';

export function areDutyAlertsEnabled(): boolean {
  try {
    return localStorage.getItem(ALERTS_ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setDutyAlertsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(ALERTS_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestDutyNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

function readNotifiedKeysForToday(todayStr: string): Set<string> {
  try {
    const raw = localStorage.getItem(NOTIFIED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as { date?: string; keys?: string[] };
    if (!parsed || parsed.date !== todayStr || !Array.isArray(parsed.keys)) {
      return new Set();
    }
    return new Set(parsed.keys.filter((k) => typeof k === 'string'));
  } catch {
    return new Set();
  }
}

export function hasDutyNotificationFired(
  staffId: string,
  kind: DutyNotificationKind,
  slotKey: string,
): boolean {
  const today = getDhakaTodayStr();
  const keys = readNotifiedKeysForToday(today);
  return keys.has(`${staffId}::${kind}::${slotKey}`);
}

export function markDutyNotificationFired(
  staffId: string,
  kind: DutyNotificationKind,
  slotKey: string,
): void {
  const today = getDhakaTodayStr();
  const keys = readNotifiedKeysForToday(today);
  keys.add(`${staffId}::${kind}::${slotKey}`);
  try {
    localStorage.setItem(
      NOTIFIED_KEY,
      JSON.stringify({
        date: today,
        keys: Array.from(keys).slice(-40),
      }),
    );
  } catch {
    // ignore storage errors
  }
}

export function playDutyChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.11, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    playTone(659.25, 0, 0.16);
    playTone(880, 0.14, 0.24);

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Audio playback blocked before gesture or unsupported
  }
}

export async function sendDutySystemNotification(title: string, body: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const opts: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'sheveils-duty-shift',
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, opts);
        return true;
      }
    }
  } catch {
    // Fallback to Notification constructor
  }

  try {
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}
