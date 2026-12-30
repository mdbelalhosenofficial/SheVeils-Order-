import { getBrowserNotificationPermission } from './dutyNotification';

export const SMART_ALERTS_KEY = 'sheveils_smart_alerts_v1';

export interface SmartAlertPrefs {
  highRiskOrder: boolean;
  crashReport: boolean;
  backupReminder: boolean;
  lowStock: boolean;
}

const DEFAULT_PREFS: SmartAlertPrefs = {
  highRiskOrder: true,
  crashReport: true,
  backupReminder: true,
  lowStock: false,
};

export function getSmartAlertPrefs(): SmartAlertPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = localStorage.getItem(SMART_ALERTS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<SmartAlertPrefs>;
    return {
      highRiskOrder: parsed.highRiskOrder !== false,
      crashReport: parsed.crashReport !== false,
      backupReminder: parsed.backupReminder !== false,
      lowStock: Boolean(parsed.lowStock),
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveSmartAlertPrefs(next: SmartAlertPrefs): SmartAlertPrefs {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SMART_ALERTS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function triggerSmartNotification(
  kind: keyof SmartAlertPrefs,
  title: string,
  body: string,
): boolean {
  if (typeof window === 'undefined') return false;
  const prefs = getSmartAlertPrefs();
  if (!prefs[kind]) return false;
  const perm = getBrowserNotificationPermission();
  if (perm !== 'granted' || !('Notification' in window)) return false;
  try {
    new Notification(title, { body });
    return true;
  } catch {
    return false;
  }
}
