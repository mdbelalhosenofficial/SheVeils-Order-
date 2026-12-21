import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  Clock,
  Plus,
  Power,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import {
  useSettings,
  useStaffList,
  useUpdateStaffDutySchedule,
} from '@/hooks/useAppData';
import {
  DUTY_PRESETS,
  WEEKDAYS,
  buildHourlyCoverage24h,
  evaluateDutyStatus,
  formatDurationShort,
  formatDutyWindow,
  formatSlotWindow,
  formatTime12h,
  getDutySlots,
  getDutySummaryText,
  getNextDutyHandoff,
  getSlotDurationMinutes,
  getTotalDutyMinutes,
  normalizeDutySchedule,
  resolveStaffDutySchedule,
  sortTeamEvaluationsSmart,
  useDhakaClock,
} from '@/lib/duty';
import { resolveStaffProfile } from '@/lib/permissions';
import { triggerHaptic } from '@/lib/haptics';
import {
  areDutyAlertsEnabled,
  getBrowserNotificationPermission,
  playDutyChime,
  requestDutyNotificationPermission,
  sendDutySystemNotification,
  setDutyAlertsEnabled,
} from '@/lib/dutyNotification';
import type { DutyPreset } from '@/lib/duty';
import type { DutyManualMode, DutySchedule, DutySlot } from '@/types';

interface DutyStatusModalProps {
  open: boolean;
  onClose: () => void;
}

export const DutyStatusModal: React.FC<DutyStatusModalProps> = ({ open, onClose }) => {
  const { lang } = useI18n();
  const isBn = lang === 'bn';
  const { user, staff, isOwner } = useAuth();
  const ownProfile = usePermissions();
  const canManageTeamDuty = isOwner || ownProfile.perms.manage_team_duty;
  const { showToast } = useToast();
  const { data: settings } = useSettings();
  const { data: staffList = [] } = useStaffList();
  const updateDuty = useUpdateStaffDutySchedule();
  const clock = useDhakaClock();

  const currentMember = useMemo(() => {
    return (
      staffList.find((m) => m.id === (user?.id || staff?.id)) ||
      staff ||
      null
    );
  }, [staff, staffList, user?.id]);

  const resolvedOwn = useMemo(
    () => resolveStaffDutySchedule(currentMember, settings),
    [currentMember, settings],
  );

  const [draft, setDraft] = useState<DutySchedule>(() => normalizeDutySchedule(resolvedOwn));
  const [alertsOn, setAlertsOn] = useState<boolean>(() => areDutyAlertsEnabled());
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission(),
  );
  const [inspectedHour, setInspectedHour] = useState<number>(() => clock.hour);
  const [editingTeammateId, setEditingTeammateId] = useState<string | null>(null);
  const [teammateDraft, setTeammateDraft] = useState<DutySchedule>(() =>
    normalizeDutySchedule(null),
  );

  useEffect(() => {
    if (open) {
      setDraft(normalizeDutySchedule(resolvedOwn));
      setAlertsOn(areDutyAlertsEnabled());
      setNotifPerm(getBrowserNotificationPermission());
      setInspectedHour(clock.hour);
      setEditingTeammateId(null);
    }
  }, [clock.hour, open, resolvedOwn]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const teamEvaluations = useMemo(() => {
    const raw = staffList.map((member) => {
      const sched = resolveStaffDutySchedule(member, settings);
      const ev = evaluateDutyStatus(sched, clock);
      return { member, sched, ev };
    });
    return sortTeamEvaluationsSmart(raw, settings, isOwner);
  }, [clock, isOwner, settings, staffList]);

  const coverage24h = useMemo(
    () => buildHourlyCoverage24h(teamEvaluations, clock),
    [clock, teamEvaluations],
  );

  const nextHandoff = useMemo(
    () => getNextDutyHandoff(teamEvaluations, clock),
    [clock, teamEvaluations],
  );

  if (!open || typeof document === 'undefined') return null;

  const draftSlots = getDutySlots(draft);
  const totalDutyMins = getTotalDutyMinutes(draftSlots);
  const ownEval = evaluateDutyStatus(draft, clock);
  const activeCount = teamEvaluations.filter((x) => x.ev.isOnDuty).length;
  const daytimeGapsCount = coverage24h.filter((h) => h.isDaytimeGap).length;
  const inspectedSlot = coverage24h[inspectedHour] || coverage24h[clock.hour];

  const applySlotsUpdate = (nextSlots: DutySlot[]) => {
    const safeSlots =
      nextSlots.length > 0 ? nextSlots.slice(0, 6) : [{ startTime: '08:00', endTime: '15:00' }];
    setDraft((prev) => ({
      ...prev,
      enabled: true,
      manualMode: 'auto',
      startTime: safeSlots[0].startTime,
      endTime: safeSlots[0].endTime,
      slots: safeSlots,
    }));
  };

  const handleTogglePreset = (preset: DutyPreset) => {
    triggerHaptic('light');
    const matchIdx = draftSlots.findIndex(
      (s) => s.startTime === preset.startTime && s.endTime === preset.endTime,
    );

    if (matchIdx >= 0) {
      if (draftSlots.length > 1) {
        applySlotsUpdate(draftSlots.filter((_, i) => i !== matchIdx));
      }
      return;
    }

    const isUntouchedDefault =
      !draft.enabled &&
      draftSlots.length === 1 &&
      draftSlots[0].startTime === '10:00' &&
      draftSlots[0].endTime === '22:00' &&
      preset.id !== 'full_day';

    if (isUntouchedDefault || preset.id === 'full_day') {
      applySlotsUpdate([{ startTime: preset.startTime, endTime: preset.endTime }]);
    } else if (draftSlots.length < 6) {
      applySlotsUpdate([...draftSlots, { startTime: preset.startTime, endTime: preset.endTime }]);
    } else {
      showToast(isBn ? 'সর্বোচ্চ ৬টি শিফট যোগ করা যাবে' : 'Maximum 6 shifts allowed', {
        variant: 'info',
      });
    }
  };

  const handleAddSlot = () => {
    triggerHaptic('light');
    if (draftSlots.length >= 6) {
      showToast(isBn ? 'সর্বোচ্চ ৬টি শিফট যোগ করা যাবে' : 'Maximum 6 shifts allowed', {
        variant: 'info',
      });
      return;
    }
    const last = draftSlots[draftSlots.length - 1];
    const nextStart = last?.endTime === '15:00' ? '18:00' : last?.endTime === '18:00' ? '21:00' : '18:00';
    const nextEnd = nextStart === '18:00' ? '21:00' : nextStart === '21:00' ? '00:00' : '21:00';
    applySlotsUpdate([...draftSlots, { startTime: nextStart, endTime: nextEnd }]);
  };

  const handleSave = (nextSched: DutySchedule, toastMsg?: string) => {
    const clean = normalizeDutySchedule({
      ...nextSched,
      enabled: true,
    });
    setDraft(clean);
    triggerHaptic('success');
    updateDuty.mutate(
      { staffId: currentMember?.id || user?.id, schedule: clean },
      {
        onSuccess: () => {
          showToast(
            toastMsg ||
              (isBn ? 'ডিউটি টাইম আপডেট হয়েছে' : 'Duty schedule saved'),
          );
        },
        onError: (err) => {
          showToast((err as Error).message, { variant: 'error' });
        },
      },
    );
  };

  const handleQuickMode = (mode: DutyManualMode) => {
    const next: DutySchedule = {
      ...draft,
      enabled: true,
      manualMode: mode,
    };
    const msg =
      mode === 'on'
        ? isBn
          ? 'সবুজ বাতি চালু — এখন অন ডিউটি'
          : 'Green light ON — On Duty now'
        : mode === 'off'
          ? isBn
            ? 'ডিউটি অফ করা হয়েছে'
            : 'Duty switched OFF'
          : isBn
            ? 'অটো শিডিউল চালু হয়েছে'
            : 'Auto shift schedule active';
    handleSave(next, msg);
  };

  const toggleOffDay = (day: number) => {
    triggerHaptic('light');
    const cur = new Set(draft.offDays || []);
    if (cur.has(day)) cur.delete(day);
    else cur.add(day);
    setDraft((prev) => ({ ...prev, offDays: Array.from(cur) }));
  };

  const handleQuickTeammateMode = (
    memberId: string,
    memberName: string,
    sched: DutySchedule,
    mode: DutyManualMode,
  ) => {
    if (!canManageTeamDuty) return;
    triggerHaptic('medium');
    const clean = normalizeDutySchedule({
      ...sched,
      enabled: true,
      manualMode: mode,
    });
    updateDuty.mutate(
      { staffId: memberId, schedule: clean },
      {
        onSuccess: () => {
          showToast(
            isBn
              ? `${memberName}-এর ডিউটি মোড আপডেট হয়েছে`
              : `Updated duty mode for ${memberName}`,
          );
        },
        onError: (err) => showToast((err as Error).message, { variant: 'error' }),
      },
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'ডিউটি টাইম ও লাইভ স্ট্যাটাস' : 'Duty Time & Live Status'}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl glass-modal p-4 sm:p-5 pb-[max(24px,env(safe-area-inset-bottom))] space-y-4"
      >
        <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1 sm:hidden" />

        {/* Header with Live Green Light & Position Badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
                ownEval.isOnDuty
                  ? 'bg-emerald-500/14 border-emerald-500/40'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
              }`}
            >
              <span
                className={`w-3.5 h-3.5 rounded-full ${
                  ownEval.isOnDuty
                    ? 'bg-emerald-500 shadow-[0_0_12px_3px_rgba(16,185,129,0.65)]'
                    : 'bg-slate-400 dark:bg-slate-500'
                }`}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {currentMember?.name || (isBn ? 'আমার ডিউটি' : 'My Duty')}
                </h3>
                {isOwner && (
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${ownProfile.badgeClass}`}
                  >
                    {isBn ? ownProfile.positionLabelBn : ownProfile.positionLabelEn}
                  </span>
                )}
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${
                    ownEval.isOnDuty
                      ? 'bg-emerald-500/16 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {ownEval.isOnDuty
                    ? isBn
                      ? 'সবুজ বাতি অন'
                      : 'ON DUTY'
                    : isBn
                      ? 'অফ ডিউটি'
                      : 'OFF DUTY'}
                </span>
              </div>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
                {getDutySummaryText(ownEval, lang)} ·{' '}
                {isBn ? 'ঢাকা' : 'Dhaka'} {formatTime12h(clock.time24, lang)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer tactile"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Instant 3-Way Mode Switch */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Power className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>{isBn ? 'তাৎক্ষণিক ডিউটি মোড' : 'Live Duty Mode'}</span>
          </div>
          <div className="p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 grid grid-cols-3 gap-1">
            {(
              [
                {
                  id: 'auto',
                  bn: 'অটো টাইম',
                  en: 'Auto Shift',
                  activeCls: 'bg-[var(--primary)] text-white shadow-xs',
                },
                {
                  id: 'on',
                  bn: 'এখনই অন',
                  en: 'Force ON',
                  activeCls: 'bg-emerald-600 text-white shadow-xs',
                },
                {
                  id: 'off',
                  bn: 'বিরতি / অফ',
                  en: 'Off / Break',
                  activeCls: 'bg-slate-700 text-white shadow-xs',
                },
              ] as Array<{ id: DutyManualMode; bn: string; en: string; activeCls: string }>
            ).map((opt) => {
              const active = draft.manualMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleQuickMode(opt.id)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold cursor-pointer tactile ${
                    active ? opt.activeCls : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isBn ? opt.bn : opt.en}
                </button>
              );
            })}
          </div>
        </div>

        {/* Duty Shift Notification Setting */}
        <div className="p-3.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] space-y-2.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  alertsOn && notifPerm !== 'denied'
                    ? 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                {alertsOn ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[var(--text)] truncate">
                  {isBn ? 'ডিউটি ও অ্যাপ নোটিফিকেশন' : 'Shift & App Notifications'}
                </div>
                <div className="text-[11px] text-[var(--text-soft)] leading-tight mt-0.5">
                  {!alertsOn
                    ? isBn
                      ? 'সব অ্যালার্ট বন্ধ রাখা হয়েছে'
                      : 'Alerts are muted'
                    : notifPerm === 'granted'
                      ? isBn
                        ? 'চালু আছে — ডিভাইস ও অ্যাপে অ্যালার্ট পাবেন'
                        : 'Active on this device'
                      : notifPerm === 'denied'
                        ? isBn
                          ? 'ব্রাউজার/ফোন সেটিংস থেকে অনুমতি দিন'
                          : 'Blocked — enable in device settings'
                        : notifPerm === 'unsupported'
                          ? isBn
                            ? 'শুধু অ্যাপের ভেতরে অ্যালার্ট ও সাউন্ড বাজবে'
                            : 'In-app banner & chime active'
                          : isBn
                            ? 'অনুমতি দিলে অ্যাপ বন্ধ থাকলেও অ্যালার্ট পাবেন'
                            : 'Allow for alerts even when app is closed'}
                </div>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={alertsOn}
              aria-label={isBn ? 'নোটিফিকেশন চালু বা বন্ধ' : 'Toggle notifications'}
              onClick={() => {
                const next = !alertsOn;
                setAlertsOn(next);
                setDutyAlertsEnabled(next);
                triggerHaptic('light');
                if (next) playDutyChime();
                showToast(
                  next
                    ? isBn
                      ? 'ডিউটি নোটিফিকেশন চালু হয়েছে'
                      : 'Shift alerts enabled'
                    : isBn
                      ? 'ডিউটি নোটিফিকেশন বন্ধ হয়েছে'
                      : 'Shift alerts muted',
                  { variant: next ? 'success' : 'info' },
                );
              }}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
                alertsOn ? 'bg-[var(--primary)] justify-end' : 'bg-slate-300 dark:bg-slate-600 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
            </button>
          </div>

          {alertsOn && (notifPerm === 'default' || notifPerm === 'granted') && (
            <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
              {notifPerm === 'default' && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await requestDutyNotificationPermission();
                    setNotifPerm(res);
                    if (res === 'granted') {
                      triggerHaptic('success');
                      playDutyChime();
                      void sendDutySystemNotification(
                        isBn ? 'ডিউটি অ্যালার্ট চালু হয়েছে' : 'Duty Alerts Enabled',
                        isBn
                          ? 'আপনার শিফট শুরু হলে নোটিফিকেশন পাবেন।'
                          : 'You will be notified when your shift starts.',
                      );
                      showToast(
                        isBn ? 'ডিভাইস নোটিফিকেশন চালু হয়েছে' : 'Device notifications enabled',
                      );
                    } else {
                      showToast(
                        isBn ? 'শুধু অ্যাপ অ্যালার্ট চালু থাকবে' : 'In-app alerts will stay active',
                        { variant: 'info' },
                      );
                    }
                  }}
                  className="flex-1 h-8 px-3 rounded-xl bg-[var(--primary)] text-white text-[11px] font-bold cursor-pointer tactile"
                >
                  {isBn ? 'নোটিফিকেশন অনুমতি দিন' : 'Allow Notifications'}
                </button>
              )}
              {notifPerm === 'granted' && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    playDutyChime();
                    void sendDutySystemNotification(
                      isBn ? 'SheVeils টেস্ট নোটিফিকেশন' : 'SheVeils Test Notification',
                      isBn
                        ? 'সব কিছু ঠিকভাবে কাজ করছে।'
                        : 'Notifications are working smoothly.',
                    );
                    showToast(
                      isBn ? 'টেস্ট নোটিফিকেশন পাঠানো হয়েছে' : 'Test notification sent',
                      { variant: 'success' },
                    );
                  }}
                  className="h-8 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] text-[11px] font-semibold cursor-pointer hover:border-[var(--primary)]/40"
                >
                  {isBn ? 'টেস্ট নোটিফিকেশন পাঠান' : 'Send Test Notification'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Multi-Shift Duty Time Editor */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--primary)]" />
              <span>{isBn ? 'শিফট সময়সূচী (একাধিক যোগ করুন)' : 'Shift Slots (Multi-Shift)'}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[var(--primary)]/12 text-[var(--primary)] text-[10.5px] font-extrabold tabular-nums">
              {draftSlots.length} {isBn ? 'শিফট' : 'shift'} · {formatDurationShort(totalDutyMins, lang)}
            </span>
          </div>

          <div className="space-y-1">
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              {isBn
                ? 'ট্যাপ করে দ্রুত শিফট যোগ বা বাদ দিন:'
                : 'Tap to toggle split shifts:'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DUTY_PRESETS.map((preset) => {
                const selected = draftSlots.some(
                  (s) => s.startTime === preset.startTime && s.endTime === preset.endTime,
                );
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleTogglePreset(preset)}
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer tactile ${
                      selected
                        ? 'bg-[var(--primary)] text-white border-transparent shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3 stroke-[3]" />}
                    <span>{isBn ? preset.labelBn : preset.labelEn}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            {draftSlots.map((slot, idx) => {
              const slotMins = getSlotDurationMinutes(slot);
              const isActiveNow = ownEval.isOnDuty && ownEval.activeSlotIndex === idx;
              return (
                <div
                  key={`${idx}-${slot.startTime}-${slot.endTime}`}
                  className={`p-2.5 rounded-xl border space-y-1.5 ${
                    isActiveNow
                      ? 'bg-emerald-500/8 border-emerald-500/35'
                      : 'bg-white dark:bg-slate-900/90 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <span>{isBn ? `শিফট ${idx + 1}` : `Shift ${idx + 1}`}</span>
                      <span className="font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                        · {formatSlotWindow(slot, lang)} ({formatDurationShort(slotMins, lang)})
                      </span>
                    </span>
                    {draftSlots.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('warning');
                          applySlotsUpdate(draftSlots.filter((_, i) => i !== idx));
                        }}
                        aria-label={isBn ? 'শিফট মুছুন' : 'Remove shift'}
                        className="w-6 h-6 rounded-lg bg-red-500/12 text-red-600 dark:text-red-400 flex items-center justify-center cursor-pointer tactile shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        {isBn ? 'শুরু' : 'Start'}
                      </label>
                      <input
                        type="time"
                        value={slot.startTime}
                        onChange={(e) => {
                          const next = draftSlots.map((item, i) =>
                            i === idx ? { ...item, startTime: e.target.value || '08:00' } : item,
                          );
                          applySlotsUpdate(next);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        {isBn ? 'শেষ (রাত ১২টা = 00:00)' : 'End (12 AM = 00:00)'}
                      </label>
                      <input
                        type="time"
                        value={slot.endTime}
                        onChange={(e) => {
                          const next = draftSlots.map((item, i) =>
                            i === idx ? { ...item, endTime: e.target.value || '15:00' } : item,
                          );
                          applySlotsUpdate(next);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              );
            })}

            {draftSlots.length < 6 && (
              <button
                type="button"
                onClick={handleAddSlot}
                className="w-full py-2 rounded-xl border border-dashed border-[var(--primary)]/45 bg-[var(--primary)]/6 hover:bg-[var(--primary)]/12 text-[var(--primary)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isBn ? 'আরেকটি শিফট যোগ করুন' : 'Add Another Shift'}</span>
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
              {isBn ? 'সাপ্তাহিক ছুটি (ঐচ্ছিক)' : 'Weekly Off-Days (Optional)'}
            </div>
            <div className="flex flex-wrap gap-1">
              {WEEKDAYS.map((wd) => {
                const isOff = (draft.offDays || []).includes(wd.day);
                return (
                  <button
                    key={wd.day}
                    type="button"
                    onClick={() => toggleOffDay(wd.day)}
                    className={`px-2 py-1 rounded-lg border text-[10.5px] font-bold cursor-pointer tactile ${
                      isOff
                        ? 'bg-rose-500/16 border-rose-500/40 text-rose-700 dark:text-rose-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isBn ? wd.bn : wd.en}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={updateDuty.isPending}
            onClick={() => handleSave({ ...draft, enabled: true })}
            className="w-full h-10 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-sm disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isBn ? 'ডিউটি টাইম সেভ করুন' : 'Save Duty Schedule'}</span>
          </button>
        </div>

        {/* 24-Hour Smart Dhaka Shift Coverage Strip & Live Team Roster */}
        {teamEvaluations.length > 0 && (
          <div className="space-y-3">
            {/* 24h Coverage Matrix */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
                  {isBn ? '২৪ ঘণ্টা টিম কভারেজ (ঢাকা সময়)' : '24h Team Coverage (Dhaka)'}
                </span>
                {daytimeGapsCount > 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    <span>
                      {daytimeGapsCount} {isBn ? 'ঘণ্টা ফাঁকা' : 'gap hrs'}
                    </span>
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                    {isBn ? 'দিন-রাত কভার্ড' : 'Covered'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-12 gap-1 pt-0.5">
                {coverage24h.map((slot) => {
                  const isNow = slot.hour === clock.hour;
                  const isSelected = slot.hour === inspectedHour;
                  const barBg =
                    slot.count >= 2
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : slot.count === 1
                        ? 'bg-emerald-400 dark:bg-emerald-400/80'
                        : slot.isDaytimeGap
                          ? 'bg-amber-400/70 dark:bg-amber-500/60'
                          : 'bg-slate-200 dark:bg-slate-700/80';
                  return (
                    <button
                      key={slot.hour}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setInspectedHour(slot.hour);
                      }}
                      title={`${String(slot.hour).padStart(2, '0')}:00 · ${slot.count}`}
                      className={`group flex flex-col items-center gap-0.5 cursor-pointer py-0.5 rounded-md ${
                        isSelected ? 'bg-[var(--primary)]/12 ring-1 ring-[var(--primary)]' : ''
                      }`}
                    >
                      <span
                        className={`w-full h-3.5 rounded-[4px] ${barBg} ${
                          isNow ? 'ring-2 ring-[var(--primary)] ring-offset-1 ring-offset-white dark:ring-offset-slate-900' : ''
                        }`}
                      />
                      <span className="text-[8.5px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                        {slot.hour % 3 === 0 ? String(slot.hour).padStart(2, '0') : '·'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {inspectedSlot && (
                <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-[11px] flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                    {formatTime12h(`${String(inspectedSlot.hour).padStart(2, '0')}:00`, lang)}
                    {inspectedSlot.hour === clock.hour
                      ? isBn
                        ? ' (এখন)'
                        : ' (Now)'
                      : ''}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300 truncate text-right font-semibold">
                    {inspectedSlot.count > 0
                      ? inspectedSlot.memberNames.join(', ')
                      : inspectedSlot.isDaytimeGap
                        ? isBn
                          ? 'এই সময়ে কেউ ডিউটিতে নেই!'
                          : 'Unstaffed daytime hour!'
                        : isBn
                          ? 'অফ-পিক (কেউ নেই)'
                          : 'Off-peak (0 active)'}
                  </span>
                </div>
              )}

              {nextHandoff && (
                <div className="text-[10.5px] font-bold text-[var(--primary)] flex items-center justify-between gap-2 px-0.5">
                  <span className="truncate">
                    {nextHandoff.type === 'start'
                      ? isBn
                        ? `পরবর্তী শুরু: ${nextHandoff.memberName} (${formatDurationShort(nextHandoff.minutesAway, lang)} পর)`
                        : `Next start: ${nextHandoff.memberName} in ${formatDurationShort(nextHandoff.minutesAway, lang)}`
                      : isBn
                        ? `শিফট শেষ: ${nextHandoff.memberName} (${formatDurationShort(nextHandoff.minutesAway, lang)} বাকি)`
                        : `Shift ends: ${nextHandoff.memberName} in ${formatDurationShort(nextHandoff.minutesAway, lang)}`}
                  </span>
                  <span className="tabular-nums shrink-0 opacity-85">
                    {formatTime12h(nextHandoff.targetTime, lang)}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {isOwner
                      ? isBn
                        ? 'টিম লাইভ ডিউটি ও পদবী'
                        : 'Team Live Duty & Positions'
                      : isBn
                        ? 'টিম লাইভ ডিউটি'
                        : 'Team Live Duty'}
                  </span>
                </span>
                <span className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {activeCount}/{teamEvaluations.length} {isBn ? 'অন ডিউটি' : 'On Duty'}
                </span>
              </div>

              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                {teamEvaluations.map(({ member, sched, ev }) => {
                  const isSelf = member.id === currentMember?.id;
                  const memberSlots = getDutySlots(sched);
                  const memberProf = isOwner ? resolveStaffProfile(member, settings) : null;
                  const isEditingThis = editingTeammateId === member.id;
                  return (
                    <div
                      key={member.id}
                      className={`px-3 py-2 rounded-2xl border space-y-2 ${
                        ev.isOnDuty
                          ? 'bg-emerald-500/8 border-emerald-500/25'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1 ${
                              ev.isOnDuty
                                ? 'bg-emerald-500 shadow-[0_0_8px_2px_rgba(16,185,129,0.55)]'
                                : 'bg-slate-400 dark:bg-slate-500'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                              <span className="truncate">{member.name}</span>
                              {memberProf && (
                                <span
                                  className={`px-1.5 py-0.2 rounded-full border text-[9.5px] font-bold shrink-0 ${memberProf.badgeClass}`}
                                >
                                  {isBn ? memberProf.positionLabelBn : memberProf.positionLabelEn}
                                </span>
                              )}
                              {isSelf && (
                                <span className="text-[10px] font-bold text-[var(--primary)] shrink-0">
                                  ({isBn ? 'আপনি' : 'You'})
                                </span>
                              )}
                              {sched.enabled && memberSlots.length > 1 && (
                                <span className="px-1.5 py-0.2 rounded-md bg-[var(--primary)]/12 text-[var(--primary)] text-[9.5px] font-extrabold shrink-0">
                                  {memberSlots.length} {isBn ? 'শিফট' : 'shifts'}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 leading-snug">
                              {sched.enabled
                                ? `${formatDutyWindow(sched, lang)} · ${getDutySummaryText(ev, lang)}`
                                : getDutySummaryText(ev, lang)}
                            </div>
                          </div>
                        </div>

                        {canManageTeamDuty && !isSelf ? (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              if (isEditingThis) {
                                setEditingTeammateId(null);
                              } else {
                                setEditingTeammateId(member.id);
                                setTeammateDraft(normalizeDutySchedule(sched));
                              }
                            }}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-[var(--primary)] cursor-pointer tactile shrink-0"
                          >
                            {isEditingThis ? (isBn ? 'বন্ধ' : 'Close') : isBn ? 'কন্ট্রোল' : 'Manage'}
                          </button>
                        ) : ev.isOnDuty ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        ) : null}
                      </div>

                      {canManageTeamDuty && !isSelf && isEditingThis && (
                        <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-700 space-y-2">
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                ['auto', isBn ? 'অটো' : 'Auto'],
                                ['on', isBn ? 'অন করুন' : 'Force ON'],
                                ['off', isBn ? 'অফ করুন' : 'Off'],
                              ] as Array<[DutyManualMode, string]>
                            ).map(([modeId, modeLabel]) => {
                              const active = sched.manualMode === modeId;
                              return (
                                <button
                                  key={modeId}
                                  type="button"
                                  onClick={() =>
                                    handleQuickTeammateMode(member.id, member.name, sched, modeId)
                                  }
                                  className={`py-1 rounded-lg text-[10.5px] font-bold cursor-pointer tactile ${
                                    active
                                      ? modeId === 'on'
                                        ? 'bg-emerald-600 text-white'
                                        : modeId === 'off'
                                          ? 'bg-slate-700 text-white'
                                          : 'bg-[var(--primary)] text-white'
                                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {modeLabel}
                                </button>
                              );
                            })}
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="time"
                              value={getDutySlots(teammateDraft)[0]?.startTime || '10:00'}
                              onChange={(e) => {
                                const slots = getDutySlots(teammateDraft);
                                slots[0] = {
                                  ...slots[0],
                                  startTime: e.target.value || '10:00',
                                };
                                setTeammateDraft((prev) => ({
                                  ...prev,
                                  enabled: true,
                                  manualMode: 'auto',
                                  startTime: slots[0].startTime,
                                  slots,
                                }));
                              }}
                              className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold tabular-nums"
                            />
                            <input
                              type="time"
                              value={getDutySlots(teammateDraft)[0]?.endTime || '22:00'}
                              onChange={(e) => {
                                const slots = getDutySlots(teammateDraft);
                                slots[0] = {
                                  ...slots[0],
                                  endTime: e.target.value || '22:00',
                                };
                                setTeammateDraft((prev) => ({
                                  ...prev,
                                  enabled: true,
                                  manualMode: 'auto',
                                  endTime: slots[0].endTime,
                                  slots,
                                }));
                              }}
                              className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold tabular-nums"
                            />
                          </div>

                          <button
                            type="button"
                            disabled={updateDuty.isPending}
                            onClick={() => {
                              const clean = normalizeDutySchedule({
                                ...teammateDraft,
                                enabled: true,
                              });
                              updateDuty.mutate(
                                { staffId: member.id, schedule: clean },
                                {
                                  onSuccess: () => {
                                    setEditingTeammateId(null);
                                    showToast(
                                      isBn
                                        ? `${member.name}-এর ডিউটি সময় সেভ হয়েছে`
                                        : `Saved shift for ${member.name}`,
                                    );
                                  },
                                  onError: (err) =>
                                    showToast((err as Error).message, { variant: 'error' }),
                                },
                              );
                            }}
                            className="w-full py-1.5 rounded-lg bg-[var(--primary)] text-white text-[11px] font-bold cursor-pointer tactile"
                          >
                            {isBn ? 'শিফট সেভ করুন' : 'Save Shift'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

