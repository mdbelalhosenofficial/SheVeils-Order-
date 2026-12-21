import React, { useEffect, useState } from 'react';
import { BellRing, Clock, Download, MessageCircle, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import {
  areDutyAlertsEnabled,
  getBrowserNotificationPermission,
  playDutyChime,
  requestDutyNotificationPermission,
  sendDutySystemNotification,
  setDutyAlertsEnabled,
} from '@/lib/dutyNotification';
import { triggerHaptic } from '@/lib/haptics';

const SNOOZE_KEY = 'sheveils_notif_prompt_snooze_v1';
const SNOOZE_DURATION_MS = 7 * 24 * 3600 * 1000;

function isSnoozed(): boolean {
  try {
    const raw = localStorage.getItem(SNOOZE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function setSnoozed(): void {
  try {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DURATION_MS));
  } catch {
    // ignore storage errors
  }
}

export const NotificationPermissionPrompt: React.FC = () => {
  const { lang } = useI18n();
  const { showToast } = useToast();
  const isBn = lang === 'bn';

  const [open, setOpen] = useState(false);
  const [requesting, setRequesting] = useState(false);

  useEffect(() => {
    const perm = getBrowserNotificationPermission();
    if (perm !== 'default' || !areDutyAlertsEnabled() || isSnoozed()) {
      return;
    }
    const timer = window.setTimeout(() => {
      // Double-check live permission right before showing
      if (getBrowserNotificationPermission() === 'default' && !isSnoozed()) {
        setOpen(true);
      }
    }, 1100);
    return () => window.clearTimeout(timer);
  }, []);

  if (!open) return null;

  const handleDismiss = () => {
    triggerHaptic('light');
    setSnoozed();
    setOpen(false);
  };

  const handleEnable = async () => {
    if (requesting) return;
    setRequesting(true);
    triggerHaptic('medium');
    try {
      setDutyAlertsEnabled(true);
      const res = await requestDutyNotificationPermission();
      setSnoozed();
      setOpen(false);
      if (res === 'granted') {
        triggerHaptic('success');
        playDutyChime();
        void sendDutySystemNotification(
          isBn ? 'SheVeils নোটিফিকেশন চালু হয়েছে' : 'SheVeils Notifications Enabled',
          isBn
            ? 'শিফট রিমাইন্ডার, টিম মেসেজ ও আপডেট অ্যালার্ট এখন পাবেন।'
            : 'You will now receive shift reminders, team messages, and updates.',
        );
        showToast(
          isBn ? 'নোটিফিকেশন সফলভাবে চালু হয়েছে' : 'Notifications enabled',
          { variant: 'success' },
        );
      } else if (res === 'denied') {
        showToast(
          isBn
            ? 'ব্রাউজার বা ফোনের সেটিংস থেকে নোটিফিকেশন চালু করতে পারবেন'
            : 'You can enable notifications later from device settings',
          { variant: 'info' },
        );
      }
    } finally {
      setRequesting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="notif-prompt-title"
      onClick={handleDismiss}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-[var(--surface)] border border-[var(--border)] rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <img
                src="/assets/catalog/sheveils-logo-dark.png"
                alt="SheVeils"
                className="h-6 w-auto object-contain dark:hidden mb-0.5"
              />
              <img
                src="/assets/catalog/sheveils-logo-light.png"
                alt="SheVeils"
                className="h-6 w-auto object-contain hidden dark:block mb-0.5"
              />
              <h2
                id="notif-prompt-title"
                className="text-[15px] font-extrabold text-[var(--text)] leading-snug"
              >
                {isBn ? 'জরুরি অ্যালার্ট চালু রাখুন' : 'Stay Updated with Alerts'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-8 h-8 rounded-full bg-[var(--surface-2)] text-[var(--text-soft)] hover:text-[var(--text)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-soft)] leading-relaxed m-0">
          {isBn
            ? 'অ্যাপ বন্ধ থাকলেও গুরুত্বপূর্ণ তথ্য সঙ্গে সঙ্গে জানতে নোটিফিকেশন অনুমতি দিন:'
            : 'Allow notifications so you never miss important updates even when the app is closed:'}
        </p>

        <div className="space-y-2.5">
          <div className="flex items-start gap-2.5">
            <span className="w-7 h-7 rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
              <Clock className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text)]">
                {isBn ? 'ডিউটি শিফট রিমাইন্ডার' : 'Duty Shift Reminders'}
              </div>
              <div className="text-[11px] text-[var(--text-soft)]">
                {isBn
                  ? 'শিফট শুরুর ৫ মিনিট আগে ও শুরু হলেই অ্যালার্ট'
                  : 'Alert 5 minutes before and right at shift start'}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <span className="w-7 h-7 rounded-xl bg-blue-500/12 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0 mt-0.5">
              <MessageCircle className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text)]">
                {isBn ? 'টিম মেসেজ নোটিফিকেশন' : 'Team Messages'}
              </div>
              <div className="text-[11px] text-[var(--text-soft)]">
                {isBn
                  ? 'গ্রুপ বা ব্যক্তিগত মেসেজ এলেই তাৎক্ষণিক বার্তা'
                  : 'Instant notification on new team chats'}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <span className="w-7 h-7 rounded-xl bg-amber-500/12 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
              <Download className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text)]">
                {isBn ? 'নতুন অ্যাপ আপডেট' : 'App Updates'}
              </div>
              <div className="text-[11px] text-[var(--text-soft)]">
                {isBn
                  ? 'নতুন ফিচার বা আপডেট এলে সহজে জানিয়ে দেওয়া হবে'
                  : 'Know right away when a new version is ready'}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            disabled={requesting}
            onClick={() => void handleEnable()}
            className="w-full h-11 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <BellRing className="w-4 h-4" />
            <span>{isBn ? 'নোটিফিকেশন চালু করুন' : 'Enable Notifications'}</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="w-full h-9 rounded-xl text-[var(--text-soft)] hover:text-[var(--text)] text-xs font-semibold cursor-pointer"
          >
            {isBn ? 'পরে দেখব' : 'Not Now'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NotificationPermissionPrompt;
