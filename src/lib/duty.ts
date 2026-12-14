import { useEffect, useState } from 'react';
import type { Lang } from '@/i18n';
import { getPositionRank } from '@/lib/permissions';
import type { AppSettings, DutyManualMode, DutySchedule, DutySlot, StaffMember } from '@/types';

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
  slots: DutySlot[];
  activeSlotIndex: number | null;
  activeSlot: DutySlot | null;
  nextSlot: DutySlot | null;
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
    id: 'morning_split',
    labelBn: 'সকাল ৮–৩',
    labelEn: '8 AM – 3 PM',
    startTime: '08:00',
    endTime: '15:00',
  },
  {
    id: 'afternoon_split',
    labelBn: 'বিকাল ৩–৬',
    labelEn: '3 PM – 6 PM',
    startTime: '15:00',
    endTime: '18:00',
  },
  {
    id: 'evening_split',
    labelBn: 'সন্ধ্যা ৬–৯',
    labelEn: '6 PM – 9 PM',
    startTime: '18:00',
    endTime: '21:00',
  },
  {
    id: 'night_split',
    labelBn: 'রাত ৯–১২',
    labelEn: '9 PM – 12 AM',
    startTime: '21:00',
    endTime: '00:00',
  },
  {
    id: 'full_day',
    labelBn: 'ফুল ডে ১০–১০',
    labelEn: '10 AM – 10 PM',
    startTime: '10:00',
    endTime: '22:00',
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

function normalizeTimeStr(raw?: string | null, fallback = '10:00'): string {
  const mins = parseTimeToMinutes(raw);
  if (mins === null) return fallback;
  const h = String(Math.floor(mins / 60)).padStart(2, '0');
  const m = String(mins % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function isDutyScheduleConfigured(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.enabled === 'boolean' ||
    typeof obj.startTime === 'string' ||
    Array.isArray(obj.slots) ||
    typeof obj.manualMode === 'string'
  );
}

export function normalizeSlotsList(
  rawSlots?: Array<Partial<DutySlot>> | null,
  fallbackStart = '10:00',
  fallbackEnd = '22:00',
): DutySlot[] {
  const valid: DutySlot[] = [];
  const seen = new Set<string>();

  if (Array.isArray(rawSlots)) {
    for (const s of rawSlots) {
      if (!s || typeof s !== 'object') continue;
      const start = normalizeTimeStr(s.startTime, '');
      const end = normalizeTimeStr(s.endTime, '');
      if (!start || !end) continue;
      const key = `${start}-${end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      valid.push({
        startTime: start,
        endTime: end,
        ...(typeof s.label === 'string' && s.label.trim() ? { label: s.label.trim() } : {}),
      });
      if (valid.length >= 6) break;
    }
  }

  if (valid.length === 0) {
    valid.push({
      startTime: normalizeTimeStr(fallbackStart, '10:00'),
      endTime: normalizeTimeStr(fallbackEnd, '22:00'),
    });
  }

  return valid;
}

export function getDutySlots(raw?: Partial<DutySchedule> | null): DutySlot[] {
  const fallbackStart = normalizeTimeStr(raw?.startTime, '10:00');
  const fallbackEnd = normalizeTimeStr(raw?.endTime, '22:00');
  if (Array.isArray(raw?.slots) && raw.slots.length > 0) {
    return normalizeSlotsList(raw.slots, fallbackStart, fallbackEnd);
  }
  return [{ startTime: fallbackStart, endTime: fallbackEnd }];
}

export function normalizeDutySchedule(raw?: Partial<DutySchedule> | null): DutySchedule {
  const mode: DutyManualMode =
    raw?.manualMode === 'on' || raw?.manualMode === 'off' ? raw.manualMode : 'auto';
  const slots = getDutySlots(raw);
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
    startTime: slots[0].startTime,
    endTime: slots[0].endTime,
    slots,
    offDays,
    manualMode: mode,
    label: typeof raw?.label === 'string' ? raw.label : '',
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function getSlotDurationMinutes(slot: DutySlot): number {
  const startMin = parseTimeToMinutes(slot.startTime) ?? 0;
  const rawEndMin = parseTimeToMinutes(slot.endTime) ?? 0;
  if (startMin === rawEndMin) return 24 * 60;
  const endMin = rawEndMin === 0 && startMin > 0 ? 24 * 60 : rawEndMin;
  if (endMin > startMin) return endMin - startMin;
  return 24 * 60 - startMin + endMin;
}

export function getTotalDutyMinutes(slots: DutySlot[]): number {
  return slots.reduce((sum, s) => sum + getSlotDurationMinutes(s), 0);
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

  candidates.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return candidates[0];
}

function evaluateSingleSlot(
  slot: DutySlot,
  clock: DhakaClock,
  offDays: Set<number>,
): {
  active: boolean;
  offDay: boolean;
  overnight: boolean;
  remainingMinutes: number | null;
  minutesUntilStart: number | null;
} {
  const startMin = parseTimeToMinutes(slot.startTime) ?? 10 * 60;
  const rawEndMin = parseTimeToMinutes(slot.endTime) ?? 22 * 60;
  // Treat 21:00 -> 00:00 as same-day ending at midnight (1440), not spilling into next day's offDay logic
  const endMin = rawEndMin === 0 && startMin > 0 ? 24 * 60 : rawEndMin;
  const isOvernight = endMin < startMin;
  const nowMin = clock.minutesOfDay;

  if (startMin === rawEndMin) {
    if (offDays.has(clock.dayOfWeek)) {
      return { active: false, offDay: true, overnight: false, remainingMinutes: null, minutesUntilStart: null };
    }
    return {
      active: true,
      offDay: false,
      overnight: false,
      remainingMinutes: 24 * 60 - nowMin,
      minutesUntilStart: 0,
    };
  }

  if (!isOvernight) {
    if (offDays.has(clock.dayOfWeek)) {
      return { active: false, offDay: true, overnight: false, remainingMinutes: null, minutesUntilStart: null };
    }
    if (nowMin >= startMin && nowMin < endMin) {
      return {
        active: true,
        offDay: false,
        overnight: false,
        remainingMinutes: endMin - nowMin,
        minutesUntilStart: 0,
      };
    }
    const untilStart = nowMin < startMin ? startMin - nowMin : 24 * 60 - nowMin + startMin;
    return {
      active: false,
      offDay: false,
      overnight: false,
      remainingMinutes: null,
      minutesUntilStart: untilStart,
    };
  }

  // Overnight shift (e.g. 20:00 -> 02:00)
  const yesterday = (clock.dayOfWeek + 6) % 7;
  if (nowMin < endMin) {
    if (offDays.has(yesterday)) {
      return { active: false, offDay: true, overnight: true, remainingMinutes: null, minutesUntilStart: null };
    }
    return {
      active: true,
      offDay: false,
      overnight: true,
      remainingMinutes: endMin - nowMin,
      minutesUntilStart: 0,
    };
  }

  if (offDays.has(clock.dayOfWeek)) {
    return { active: false, offDay: true, overnight: true, remainingMinutes: null, minutesUntilStart: null };
  }

  if (nowMin >= startMin) {
    return {
      active: true,
      offDay: false,
      overnight: true,
      remainingMinutes: 24 * 60 - nowMin + endMin,
      minutesUntilStart: 0,
    };
  }

  return {
    active: false,
    offDay: false,
    overnight: true,
    remainingMinutes: null,
    minutesUntilStart: startMin - nowMin,
  };
}

export function evaluateDutyStatus(
  rawSchedule: Partial<DutySchedule> | null | undefined,
  clock: DhakaClock = getDhakaClock(),
): DutyEvaluation {
  const schedule = normalizeDutySchedule(rawSchedule);
  const slots = getDutySlots(schedule);
  const anyOvernight = slots.some((s) => {
    const sm = parseTimeToMinutes(s.startTime) ?? 0;
    const em = parseTimeToMinutes(s.endTime) ?? 0;
    return em > 0 && em < sm;
  });

  if (schedule.manualMode === 'on') {
    return {
      isOnDuty: true,
      reason: 'manual_on',
      isOvernight: anyOvernight,
      schedule,
      slots,
      activeSlotIndex: 0,
      activeSlot: slots[0] || null,
      nextSlot: null,
      remainingMinutes: null,
      minutesUntilStart: 0,
    };
  }

  if (schedule.manualMode === 'off') {
    return {
      isOnDuty: false,
      reason: 'manual_off',
      isOvernight: anyOvernight,
      schedule,
      slots,
      activeSlotIndex: null,
      activeSlot: null,
      nextSlot: null,
      remainingMinutes: null,
      minutesUntilStart: null,
    };
  }

  if (!schedule.enabled) {
    return {
      isOnDuty: false,
      reason: 'unscheduled',
      isOvernight: anyOvernight,
      schedule,
      slots,
      activeSlotIndex: null,
      activeSlot: null,
      nextSlot: null,
      remainingMinutes: null,
      minutesUntilStart: null,
    };
  }

  const offDays = new Set(schedule.offDays || []);
  const results = slots.map((slot, idx) => ({
    idx,
    slot,
    res: evaluateSingleSlot(slot, clock, offDays),
  }));

  const activeEntry = results.find((r) => r.res.active);
  if (activeEntry) {
    // Check if another slot starts right when the active slot ends (back-to-back shifts like 18:00-21:00 + 21:00-00:00)
    let contiguousEndRemain = activeEntry.res.remainingMinutes ?? 0;
    let cursorEndStr = activeEntry.slot.endTime;
    const visited = new Set<number>([activeEntry.idx]);
    while (true) {
      const nextBackToBack = results.find(
        (r) => !visited.has(r.idx) && r.slot.startTime === cursorEndStr,
      );
      if (!nextBackToBack) break;
      visited.add(nextBackToBack.idx);
      contiguousEndRemain += getSlotDurationMinutes(nextBackToBack.slot);
      cursorEndStr = nextBackToBack.slot.endTime;
    }

    return {
      isOnDuty: true,
      reason: 'scheduled_active',
      isOvernight: activeEntry.res.overnight,
      schedule,
      slots,
      activeSlotIndex: activeEntry.idx,
      activeSlot: activeEntry.slot,
      nextSlot: null,
      remainingMinutes: contiguousEndRemain,
      minutesUntilStart: 0,
    };
  }

  if (results.every((r) => r.res.offDay)) {
    return {
      isOnDuty: false,
      reason: 'off_day',
      isOvernight: anyOvernight,
      schedule,
      slots,
      activeSlotIndex: null,
      activeSlot: null,
      nextSlot: null,
      remainingMinutes: null,
      minutesUntilStart: null,
    };
  }

  // Find earliest upcoming shift
  const upcoming = results
    .filter((r) => r.res.minutesUntilStart !== null)
    .sort((a, b) => (a.res.minutesUntilStart ?? 9999) - (b.res.minutesUntilStart ?? 9999))[0];

  return {
    isOnDuty: false,
    reason: 'off_hours',
    isOvernight: anyOvernight,
    schedule,
    slots,
    activeSlotIndex: null,
    activeSlot: null,
    nextSlot: upcoming?.slot || slots[0] || null,
    remainingMinutes: null,
    minutesUntilStart: upcoming?.res.minutesUntilStart ?? null,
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
    if (h24 === 0 && m === 0) return 'রাত ১২:০০';
    const period =
      h24 < 5 ? 'রাত' : h24 < 12 ? 'সকাল' : h24 < 16 ? 'দুপুর' : h24 < 18 ? 'বিকাল' : h24 < 20 ? 'সন্ধ্যা' : 'রাত';
    return `${period} ${h12}:${mm}`;
  }
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  return `${h12}:${mm} ${suffix}`;
}

export function formatSlotWindow(slot: DutySlot, lang: Lang): string {
  return `${formatTime12h(slot.startTime, lang)} – ${formatTime12h(slot.endTime, lang)}`;
}

export function formatDutyWindow(schedule: DutySchedule, lang: Lang): string {
  const slots = getDutySlots(schedule);
  return slots.map((s) => formatSlotWindow(s, lang)).join(' · ');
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
    case 'off_hours': {
      const targetStart = evalRes.nextSlot?.startTime || evalRes.schedule.startTime;
      if (evalRes.minutesUntilStart !== null && evalRes.minutesUntilStart <= 12 * 60) {
        return lang === 'bn'
          ? `পরবর্তী শিফট ${formatDurationShort(evalRes.minutesUntilStart, lang)} পর`
          : `Next shift in ${formatDurationShort(evalRes.minutesUntilStart, lang)}`;
      }
      return lang === 'bn'
        ? `পরবর্তী শিফট ${formatTime12h(targetStart, lang)}`
        : `Next shift ${formatTime12h(targetStart, lang)}`;
    }
    case 'unscheduled':
    default:
      return lang === 'bn' ? 'ডিউটি টাইম সেট করা নেই' : 'No shift set';
  }
}

export interface TeamDutyEvaluation {
  member: StaffMember;
  sched: DutySchedule;
  ev: DutyEvaluation;
}

export interface HourCoverageSlot {
  hour: number;
  count: number;
  memberIds: string[];
  memberNames: string[];
  isDaytimeGap: boolean;
}

export interface NextDutyHandoff {
  type: 'start' | 'end';
  memberName: string;
  memberId: string;
  minutesAway: number;
  targetTime: string;
}

function isSlotCoveringHour(
  slot: DutySlot,
  hour: number,
  dayOfWeek: number,
  offDays: Set<number>,
): boolean {
  const startMin = parseTimeToMinutes(slot.startTime) ?? 10 * 60;
  const rawEndMin = parseTimeToMinutes(slot.endTime) ?? 22 * 60;
  const endMin = rawEndMin === 0 && startMin > 0 ? 24 * 60 : rawEndMin;
  const probeMin = hour * 60 + 30;

  if (startMin === rawEndMin) {
    return !offDays.has(dayOfWeek);
  }
  if (endMin > startMin) {
    return !offDays.has(dayOfWeek) && probeMin >= startMin && probeMin < endMin;
  }
  // Overnight
  const yesterday = (dayOfWeek + 6) % 7;
  if (probeMin < endMin) return !offDays.has(yesterday);
  if (probeMin >= startMin) return !offDays.has(dayOfWeek);
  return false;
}

export function buildHourlyCoverage24h(
  teamEvals: TeamDutyEvaluation[],
  clock: DhakaClock = getDhakaClock(),
): HourCoverageSlot[] {
  const slots: HourCoverageSlot[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    const memberIds: string[] = [];
    const memberNames: string[] = [];

    for (const item of teamEvals) {
      const { member, sched } = item;
      if (sched.manualMode === 'off') continue;
      if (sched.manualMode === 'on') {
        if (hour === clock.hour) {
          memberIds.push(member.id);
          memberNames.push(member.name);
        }
        continue;
      }
      if (!sched.enabled) continue;
      const offDays = new Set(sched.offDays || []);
      const mSlots = getDutySlots(sched);
      const covers = mSlots.some((s) => isSlotCoveringHour(s, hour, clock.dayOfWeek, offDays));
      if (covers) {
        memberIds.push(member.id);
        memberNames.push(member.name);
      }
    }

    const isCoreDaytime = hour >= 9 && hour <= 23;
    slots.push({
      hour,
      count: memberIds.length,
      memberIds,
      memberNames,
      isDaytimeGap: isCoreDaytime && memberIds.length === 0,
    });
  }
  return slots;
}

export function getNextDutyHandoff(
  teamEvals: TeamDutyEvaluation[],
  clock: DhakaClock = getDhakaClock(),
): NextDutyHandoff | null {
  const events: NextDutyHandoff[] = [];

  for (const { member, ev } of teamEvals) {
    if (!ev.isOnDuty && ev.reason === 'off_hours' && ev.minutesUntilStart !== null && ev.nextSlot) {
      events.push({
        type: 'start',
        memberId: member.id,
        memberName: member.name,
        minutesAway: ev.minutesUntilStart,
        targetTime: ev.nextSlot.startTime,
      });
    } else if (ev.isOnDuty && ev.remainingMinutes !== null && ev.activeSlot) {
      const endMins = (clock.minutesOfDay + ev.remainingMinutes) % (24 * 60);
      const hh = String(Math.floor(endMins / 60)).padStart(2, '0');
      const mm = String(endMins % 60).padStart(2, '0');
      events.push({
        type: 'end',
        memberId: member.id,
        memberName: member.name,
        minutesAway: ev.remainingMinutes,
        targetTime: `${hh}:${mm}`,
      });
    }
  }

  if (events.length === 0) return null;
  events.sort((a, b) => {
    if (a.minutesAway !== b.minutesAway) return a.minutesAway - b.minutesAway;
    return a.type === 'start' ? -1 : 1;
  });
  return events[0];
}

export function sortTeamEvaluationsSmart(
  teamEvals: TeamDutyEvaluation[],
  settings?: AppSettings | null,
  sortByPositionRank = true,
): TeamDutyEvaluation[] {
  const bucketScore = (ev: DutyEvaluation): number => {
    if (ev.isOnDuty) return 0;
    if (ev.minutesUntilStart !== null && ev.minutesUntilStart <= 120) return 1;
    if (ev.reason === 'off_hours') return 2;
    if (ev.reason === 'off_day') return 3;
    return 4;
  };

  return [...teamEvals].sort((a, b) => {
    const ba = bucketScore(a.ev);
    const bb = bucketScore(b.ev);
    if (ba !== bb) return ba - bb;

    if (ba === 1 || ba === 2) {
      const ma = a.ev.minutesUntilStart ?? 9999;
      const mb = b.ev.minutesUntilStart ?? 9999;
      if (ma !== mb) return ma - mb;
    }

    if (sortByPositionRank) {
      const ra = getPositionRank(a.member, settings);
      const rb = getPositionRank(b.member, settings);
      if (ra !== rb) return ra - rb;
    }

    return String(a.member.name || '').localeCompare(String(b.member.name || ''));
  });
}
