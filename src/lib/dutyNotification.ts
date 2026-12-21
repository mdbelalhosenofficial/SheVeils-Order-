import { getDhakaTodayStr } from '@/lib/format';
import { formatSlotWindow, getDutySlots, parseTimeToMinutes } from '@/lib/duty';
import type { DutySchedule } from '@/types';

const NOTIFIED_KEY = 'sheveils_duty_notified_v1';
const ALERTS_ENABLED_KEY = 'sheveils_duty_alerts_enabled_v1';

export type DutyNotificationKind = 'upcoming' | 'start';

declare global {
  interface Window {
    AndroidDutyAlert?: {
      hasPermission?: () => string;
      requestPermission?: () => string;
      scheduleShift?: (requestCode: number, triggerAtMs: number, title: string, body: string) => void;
      cancelAll?: () => void;
    };
  }
}

const activeWebTimers: number[] = [];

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
  if (typeof window === 'undefined') return 'unsupported';
  if (window.AndroidDutyAlert?.hasPermission) {
    const res = window.AndroidDutyAlert.hasPermission();
    return res === 'granted' ? 'granted' : 'default';
  }
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestDutyNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined') return 'unsupported';
  const hasNativeBridge = Boolean(window.AndroidDutyAlert);
  if (window.AndroidDutyAlert?.requestPermission) {
    const nativeRes = window.AndroidDutyAlert.requestPermission();
    if (nativeRes === 'granted') return 'granted';
  }
  if (!('Notification' in window)) {
    return hasNativeBridge ? 'default' : 'unsupported';
  }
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

export async function sendTeamMessageNotification(
  senderName: string,
  body: string,
  channelLabel: string,
  tag = 'sheveils-team-msg',
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  playDutyChime();
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;

  const title = `${senderName} (${channelLabel})`;
  const opts: NotificationOptions = {
    body: body.slice(0, 140),
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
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
    // Fallback
  }
  try {
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

const UPDATE_NOTIFIED_VERSION_KEY = 'sheveils_update_notified_version_v1';

export async function sendAppUpdateSystemNotification(
  version: string,
  releaseNotes: string,
  lang: 'bn' | 'en',
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem(UPDATE_NOTIFIED_VERSION_KEY) === version) {
      return false;
    }
    localStorage.setItem(UPDATE_NOTIFIED_VERSION_KEY, version);
  } catch {
    // ignore storage errors
  }
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }
  const summary =
    releaseNotes
      .split('\n')
      .map((l) => l.replace(/^[-*•#\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' · ') ||
    (lang === 'bn'
      ? 'পারফরম্যান্স উন্নতি ও বাগ ফিক্স'
      : 'Performance improvements & bug fixes');

  const title =
    lang === 'bn'
      ? `SheVeils নতুন আপডেট (v${version})`
      : `SheVeils Update Available (v${version})`;
  const opts: NotificationOptions = {
    body: summary,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `sheveils-update-${version}`,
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
    // fallback
  }
  try {
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

export function clearScheduledShiftAlerts(): void {
  while (activeWebTimers.length > 0) {
    const id = activeWebTimers.pop();
    if (typeof id === 'number') {
      window.clearTimeout(id);
    }
  }
  try {
    window.AndroidDutyAlert?.cancelAll?.();
  } catch {
    // ignore native bridge error
  }
}

const DHAKA_OFFSET_MS = 6 * 3600 * 1000;

export function syncScheduledShiftAlerts(
  memberName: string,
  schedule: DutySchedule,
  lang: 'bn' | 'en',
): void {
  if (typeof window === 'undefined') return;
  clearScheduledShiftAlerts();

  if (!areDutyAlertsEnabled() || !schedule.enabled || schedule.manualMode !== 'auto') {
    return;
  }

  const slots = getDutySlots(schedule);
  if (slots.length === 0) return;

  const offDays = new Set(Array.isArray(schedule.offDays) ? schedule.offDays : []);
  const nowMs = Date.now();
  const dhakaNow = new Date(nowMs + DHAKA_OFFSET_MS);
  const dhakaDayStartUtcMs =
    Date.UTC(dhakaNow.getUTCFullYear(), dhakaNow.getUTCMonth(), dhakaNow.getUTCDate()) -
    DHAKA_OFFSET_MS;

  const upcomingEvents: Array<{ triggerMs: number; title: string; body: string }> = [];

  for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
    const dayStartMs = dhakaDayStartUtcMs + dayOffset * 86_400_000;
    const dayIdx = new Date(dayStartMs + DHAKA_OFFSET_MS).getUTCDay();
    if (offDays.has(dayIdx)) continue;

    for (const slot of slots) {
      const startMins = parseTimeToMinutes(slot.startTime);
      if (startMins === null) continue;
      const startMs = dayStartMs + startMins * 60_000;
      const warnMs = startMs - 5 * 60_000;
      const windowStr = formatSlotWindow(slot, lang);

      if (warnMs > nowMs + 15_000 && warnMs <= nowMs + 48 * 3600_000) {
        upcomingEvents.push({
          triggerMs: warnMs,
          title:
            lang === 'bn'
              ? `৫ মিনিট পর ডিউটি শুরু`
              : `Shift starts in 5m`,
          body: `${memberName} · ${windowStr}`,
        });
      }

      if (startMs > nowMs + 10_000 && startMs <= nowMs + 48 * 3600_000) {
        upcomingEvents.push({
          triggerMs: startMs,
          title:
            lang === 'bn'
              ? `${memberName}, আপনার ডিউটি শুরু হয়েছে`
              : `${memberName}, your shift has started`,
          body: lang === 'bn' ? `শিফট সময়: ${windowStr}` : `Shift window: ${windowStr}`,
        });
      }
    }
  }

  upcomingEvents.sort((a, b) => a.triggerMs - b.triggerMs);
  const capped = upcomingEvents.slice(0, 8);

  capped.forEach((ev, idx) => {
    try {
      window.AndroidDutyAlert?.scheduleShift?.(7100 + idx, ev.triggerMs, ev.title, ev.body);
    } catch {
      // ignore native bridge error
    }

    const delayMs = ev.triggerMs - nowMs;
    if (delayMs > 0 && delayMs <= 12 * 3600_000) {
      const timerId = window.setTimeout(() => {
        playDutyChime();
        void sendDutySystemNotification(ev.title, ev.body);
      }, delayMs);
      activeWebTimers.push(timerId);
    }
  });
}
