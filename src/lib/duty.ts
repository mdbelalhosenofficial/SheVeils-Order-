import { useEffect, useState } from 'react';
import type { Lang } from '@/i18n';
import type { AppSettings, DutyManualMode, DutySchedule, StaffMember } from '@/types';

const LOCAL_DUTY_KEY = 'sheveils_duty_schedules_v1';

export interface DhakaClock {
  hour: number;
  minute: number;
  minutesOfDay: number;
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
  time24: string;
}

export interface DutyEvaluation {
  isOnDuty: boolean;
  reason: 'manual_on' | 'manual_off' | 'scheduled_active' | 'off_day' | 'off_hours' | 'unscheduled';
  isOvernight: boolean;
  schedule: DutySchedule;
  remainingMinutes: number | null;
  minutesUntilStart: number | null;
}

export interface DutyPreset {
  id: string;
  labelBn: string;
  labelEn: string;
  startTime: string;
  endTime: string;
}

export const DUTY_PRESETS: DutyPreset[] = [
  {
    id: 'morning',
    labelBn: 'সকাল',
    labelEn: 'Morning',
    startTime: '09:00',
    endTime: '17:00',
  },
  {
    id: 'day',
    labelBn: 'ডে শিফট',
    labelEn: 'Day Shift',
    startTime: '10:00',
    endTime: '22:00',
  },
  {
    id: 'evening',
    labelBn: 'বিকাল',
    labelEn: 'Evening',
    startTime: '14:00',
    endTime: '23:00',
  },
  {
    id: 'night',
    labelBn: 'রাত',
    labelEn: 'Night',
    startTime: '20:00',
    endTime: '02:00',
  },
];

export const WEEKDAYS: Array<{ day: number; bn: string; en: string }> = [
  { day: 6, bn: 'শনি', en: 'Sat' },
  { day: 0, bn: 'রবি', en: 'Sun' },
  { day: 1, bn: 'সোম', en: 'Mon' },
  { day: 2, bn: 'মঙ্গল', en: 'Tue' },
  { day: 3, bn: 'বুধ', en: 'Wed' },
  { day: 4, bn: 'বৃহঃ', en: 'Thu' },
  { day: 5, bn: 'শুক্র', en: 'Fri' },
];

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getDhakaClock(date: Date = new Date()): DhakaClock {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    let hour = 0;
    let minute = 0;
    let weekdayStr = 'Sun';
    for (const p of parts) {
      if (p.type === 'hour') hour = Number(p.value) % 24;
      else if (p.type === 'minute') minute = Number(p.value);
      else if (p.type === 'weekday') weekdayStr = p.value;
    }

    return {
      hour,
      minute,
      minutesOfDay: hour * 60 + minute,
      dayOfWeek: WEEKDAY_MAP[weekdayStr] ?? date.getDay(),
      time24: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
  } catch {
    // UTC+6 fallback
    const dhakaMs = date.getTime() + 6 * 60 * 60 * 1000;
    const d = new Date(dhakaMs);
    const hour = d.getUTCHours();
    const minute = d.getUTCMinutes();
    return {
      hour,
      minute,
      minutesOfDay: hour * 60 + minute,
      dayOfWeek: d.getUTCDay(),
      time24: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
  }
}

export function useDhakaClock(intervalMs = 30_000): DhakaClock {
  const [clock, setClock] = useState<DhakaClock>(() => getDhakaClock());

  useEffect(() => {
    const sync = () => setClock(getDhakaClock());
    sync();
    const id = window.setInterval(sync, intervalMs);
    const onVis = () => {
      if (document.visibilityState === 'visible') sync();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', sync);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', sync);
    };
  }, [intervalMs]);

  return clock;
}

export function parseTimeToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function isDutyScheduleConfigured(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.enabled === 'boolean' ||
    typeof obj.startTime === 'string' ||
    typeof obj.manualMode === 'string'
  );
}

export function normalizeDutySchedule(raw?: Partial<DutySchedule> | null): DutySchedule {
  const mode: DutyManualMode =
    raw?.manualMode === 'on' || raw?.manualMode === 'off' ? raw.manualMode : 'auto';
  const startMin = parseTimeToMinutes(raw?.startTime);
  const endMin = parseTimeToMinutes(raw?.endTime);
  const offDays = Array.isArray(raw?.offDays)
    ? Array.from(
        new Set(
          raw.offDays
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
        ),
      )
    : [];

  return {
    enabled: Boolean(raw?.enabled),
    startTime: startMin !== null ? String(raw?.startTime).trim() : '10:00',
    endTime: endMin !== null ? String(raw?.endTime).trim() : '22:00',
    offDays,
    manualMode: mode,
    label: typeof raw?.label === 'string' ? raw.label : '',
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function readLocalDutyMap(): Record<string, DutySchedule> {
  try {
    const raw = localStorage.getItem(LOCAL_DUTY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<DutySchedule>>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, DutySchedule> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === 'object') {
        out[k] = normalizeDutySchedule(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeLocalDutySchedule(staffId: string, schedule: DutySchedule): void {
  try {
    const cur = readLocalDutyMap();
    cur[staffId] = normalizeDutySchedule(schedule);
    localStorage.setItem(LOCAL_DUTY_KEY, JSON.stringify(cur));
  } catch {
    // ignore storage errors
  }
}

/**
 * Picks the freshest configured duty schedule for a staff member across:
 * 1. `staff.duty_schedule` column (when 008 migration is applied)
 * 2. `settings.company.duty_schedules[staff.id]` (fallback synced for all staff)
 * 3. `localStorage` cache (instant 0ms fallback)
 */
export function resolveStaffDutySchedule(
  member: Pick<StaffMember, 'id' | 'duty_schedule'> | null | undefined,
  settings?: AppSettings | null,
): DutySchedule {
  if (!member?.id) return normalizeDutySchedule(null);

  const candidates: DutySchedule[] = [];
  if (isDutyScheduleConfigured(member.duty_schedule)) {
    candidates.push(normalizeDutySchedule(member.duty_schedule));
  }
  const fromSettings = settings?.company?.duty_schedules?.[member.id];
  if (isDutyScheduleConfigured(fromSettings)) {
    candidates.push(normalizeDutySchedule(fromSettings));
  }
  const fromLocal = readLocalDutyMap()[member.id];
  if (isDutyScheduleConfigured(fromLocal)) {
    candidates.push(normalizeDutySchedule(fromLocal));
  }

  if (candidates.length === 0) {
    return normalizeDutySchedule(null);
  }

  // Prefer the newest updatedAt if timestamps exist, otherwise first (DB column > settings > local)
  candidates.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return candidates[0];
}

export function evaluateDutyStatus(
  rawSchedule: Partial<DutySchedule> | null | undefined,
  clock: DhakaClock = getDhakaClock(),
): DutyEvaluation {
  const schedule = normalizeDutySchedule(rawSchedule);
  const startMin = parseTimeToMinutes(schedule.startTime) ?? 10 * 60;
  const endMin = parseTimeToMinutes(schedule.endTime) ?? 22 * 60;
  const isOvernight = endMin < startMin;

  if (schedule.manualMode === 'on') {
    return {
      isOnDuty: true,
      reason: 'manual_on',
      isOvernight,
      schedule,
      remainingMinutes: null,
      minutesUntilStart: 0,
    };
  }

  if (schedule.manualMode === 'off') {
    return {
      isOnDuty: false,
      reason: 'manual_off',
      isOvernight,
      schedule,
      remainingMinutes: null,
      minutesUntilStart: null,
    };
  }

  if (!schedule.enabled) {
    return {
      isOnDuty: false,
      reason: 'unscheduled',
      isOvernight,
      schedule,
      remainingMinutes: null,
      minutesUntilStart: null,
    };
  }

  const nowMin = clock.minutesOfDay;
  const offDays = new Set(schedule.offDays || []);

  if (startMin === endMin) {
    // 24h shift on non-off days
    if (offDays.has(clock.dayOfWeek)) {
      return {
        isOnDuty: false,
        reason: 'off_day',
        isOvernight: false,
        schedule,
        remainingMinutes: null,
        minutesUntilStart: null,
      };
    }
    return {
      isOnDuty: true,
      reason: 'scheduled_active',
      isOvernight: false,
      schedule,
      remainingMinutes: 24 * 60 - nowMin,
      minutesUntilStart: 0,
    };
  }

  if (!isOvernight) {
    if (offDays.has(clock.dayOfWeek)) {
      return {
        isOnDuty: false,
        reason: 'off_day',
        isOvernight: false,
        schedule,
        remainingMinutes: null,
        minutesUntilStart: null,
      };
    }

    if (nowMin >= startMin && nowMin < endMin) {
      return {
        isOnDuty: true,
        reason: 'scheduled_active',
        isOvernight: false,
        schedule,
        remainingMinutes: endMin - nowMin,
        minutesUntilStart: 0,
      };
    }

    const untilStart = nowMin < startMin ? startMin - nowMin : 24 * 60 - nowMin + startMin;
    return {
      isOnDuty: false,
      reason: 'off_hours',
      isOvernight: false,
      schedule,
      remainingMinutes: null,
      minutesUntilStart: untilStart,
    };
  }

  // Overnight shift (e.g. 20:00 -> 02:00)
  // After midnight portion belongs to yesterday's shift day
  const yesterday = (clock.dayOfWeek + 6) % 7;
  if (nowMin < endMin) {
    if (offDays.has(yesterday)) {
      return {
        isOnDuty: false,
        reason: 'off_day',
        isOvernight: true,
        schedule,
        remainingMinutes: null,
        minutesUntilStart: null,
      };
    }
    return {
      isOnDuty: true,
      reason: 'scheduled_active',
      isOvernight: true,
      schedule,
      remainingMinutes: endMin - nowMin,
      minutesUntilStart: 0,
    };
  }

  if (offDays.has(clock.dayOfWeek)) {
    return {
      isOnDuty: false,
      reason: 'off_day',
      isOvernight: true,
      schedule,
      remainingMinutes: null,
      minutesUntilStart: null,
    };
  }

  if (nowMin >= startMin) {
    return {
      isOnDuty: true,
      reason: 'scheduled_active',
      isOvernight: true,
      schedule,
      remainingMinutes: 24 * 60 - nowMin + endMin,
      minutesUntilStart: 0,
    };
  }

  return {
    isOnDuty: false,
    reason: 'off_hours',
    isOvernight: true,
    schedule,
    remainingMinutes: null,
    minutesUntilStart: startMin - nowMin,
  };
}

export function formatTime12h(hhmm: string, lang: Lang): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const h12 = h24 % 12 || 12;
  const mm = String(m).padStart(2, '0');

  if (lang === 'bn') {
    const period =
      h24 < 5 ? 'রাত' : h24 < 12 ? 'সকাল' : h24 < 16 ? 'দুপুর' : h24 < 18 ? 'বিকাল' : h24 < 20 ? 'সন্ধ্যা' : 'রাত';
    return `${period} ${h12}:${mm}`;
  }
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  return `${h12}:${mm} ${suffix}`;
}

export function formatDutyWindow(schedule: DutySchedule, lang: Lang): string {
  return `${formatTime12h(schedule.startTime, lang)} – ${formatTime12h(schedule.endTime, lang)}`;
}

export function formatDurationShort(totalMinutes: number, lang: Lang): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (lang === 'bn') {
    if (h > 0 && m > 0) return `${h} ঘণ্টা ${m} মি.`;
    if (h > 0) return `${h} ঘণ্টা`;
    return `${m} মিনিট`;
  }
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function getDutySummaryText(evalRes: DutyEvaluation, lang: Lang): string {
  switch (evalRes.reason) {
    case 'manual_on':
      return lang === 'bn' ? 'ম্যানুয়াল অন ডিউটি' : 'Manual On Duty';
    case 'manual_off':
      return lang === 'bn' ? 'ম্যানুয়াল অফ' : 'Manual Off Duty';
    case 'scheduled_active':
      if (evalRes.remainingMinutes !== null) {
        return lang === 'bn'
          ? `ডিউটি চলছে · বাকি ${formatDurationShort(evalRes.remainingMinutes, lang)}`
          : `On duty · ${formatDurationShort(evalRes.remainingMinutes, lang)} left`;
      }
      return lang === 'bn' ? 'ডিউটি চলছে' : 'On duty now';
    case 'off_day':
      return lang === 'bn' ? 'আজ সাপ্তাহিক ছুটি' : 'Weekly day off';
    case 'off_hours':
      if (evalRes.minutesUntilStart !== null && evalRes.minutesUntilStart <= 12 * 60) {
        return lang === 'bn'
          ? `${formatDurationShort(evalRes.minutesUntilStart, lang)} পর শুরু`
          : `Starts in ${formatDurationShort(evalRes.minutesUntilStart, lang)}`;
      }
      return lang === 'bn'
        ? `শুরু ${formatTime12h(evalRes.schedule.startTime, lang)}`
        : `Starts ${formatTime12h(evalRes.schedule.startTime, lang)}`;
    case 'unscheduled':
    default:
      return lang === 'bn' ? 'ডিউটি টাইম সেট করা নেই' : 'No shift set';
  }
}
