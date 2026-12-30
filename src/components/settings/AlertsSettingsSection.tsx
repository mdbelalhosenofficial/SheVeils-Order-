import React, { useState } from 'react';
import { Bell, BellRing, Info } from 'lucide-react';
import {
  getBrowserNotificationPermission,
  requestDutyNotificationPermission,
} from '@/lib/dutyNotification';
import {
  getSmartAlertPrefs,
  saveSmartAlertPrefs,
  triggerSmartNotification,
  type SmartAlertPrefs,
} from '@/lib/smartAlerts';
import { SettingsAccordionHeader } from './SettingsPrimitives';

interface AlertsSettingsSectionProps {
  expanded: boolean;
  onToggle: () => void;
  lang: 'bn' | 'en';
  showToast: (msg: string, opts?: { variant?: 'success' | 'error' | 'info' }) => void;
}

export const AlertsSettingsSection: React.FC<AlertsSettingsSectionProps> = ({
  expanded,
  onToggle,
  lang,
  showToast,
}) => {
  const isBn = lang === 'bn';
  const [prefs, setPrefs] = useState<SmartAlertPrefs>(() => getSmartAlertPrefs());
  const [perm, setPerm] = useState(() => getBrowserNotificationPermission());

  const toggle = (key: keyof SmartAlertPrefs) => {
    const next = saveSmartAlertPrefs({ ...prefs, [key]: !prefs[key] });
    setPrefs(next);
  };

  const handleRequestPermission = async () => {
    const res = await requestDutyNotificationPermission();
    setPerm(res);
    if (res === 'granted') {
      triggerSmartNotification(
        'backupReminder',
        isBn ? 'SheVeils অ্যালার্ট চালু হয়েছে' : 'SheVeils Alerts Enabled',
        isBn
          ? 'গুরুত্বপূর্ণ ইভেন্টে এখন নোটিফিকেশন পাবেন।'
          : 'You will now receive alerts for important events.',
      );
      showToast(isBn ? 'নোটিফিকেশন অনুমতি দেওয়া হয়েছে ✓' : 'Notification permission granted ✓');
    } else if (res === 'denied') {
      showToast(
        isBn ? 'ব্রাউজার বা ফোন সেটিংস থেকে নোটিফিকেশন চালু করুন' : 'Enable notifications in device settings',
        { variant: 'info' },
      );
    } else {
      showToast(isBn ? 'এই ডিভাইসে নোটিফিকেশন সাপোর্ট নেই' : 'Notifications not supported here', {
        variant: 'info',
      });
    }
  };

  const rows: Array<{
    key: keyof SmartAlertPrefs;
    bn: string;
    en: string;
    subBn: string;
    subEn: string;
  }> = [
    {
      key: 'highRiskOrder',
      bn: 'হাই-রিস্ক অর্ডার অ্যালার্ট',
      en: 'High-Risk Order Alert',
      subBn: 'ঝুঁকিপূর্ণ ক্রেতা বা বেশি ক্যানসেল থাকলে সতর্কতা',
      subEn: 'Warn when risky repeat-cancel customer orders',
    },
    {
      key: 'crashReport',
      bn: 'নতুন ক্র্যাশ রিপোর্ট',
      en: 'New Crash Reports',
      subBn: 'নতুন এরর লগ এলে ওনারকে অ্যালার্ট',
      subEn: 'Alert owner when new error logs arrive',
    },
    {
      key: 'backupReminder',
      bn: 'ব্যাকআপ রিমাইন্ডার',
      en: 'Backup Reminder',
      subBn: 'নির্ধারিত সময় পর ব্যাকআপ নেওয়ার মনে করানো',
      subEn: 'Remind when backup interval is overdue',
    },
    {
      key: 'lowStock',
      bn: 'লো-স্টক সতর্কতা (প্রস্তুতি)',
      en: 'Low-Stock Alert (Ready)',
      subBn: 'ভবিষ্যতে স্টক সংখ্যা যুক্ত হলে চালু হবে',
      subEn: 'Activates once product stock counts are added',
    },
  ];

  return (
    <div>
      <SettingsAccordionHeader
        expanded={expanded}
        onClick={onToggle}
        icon={<Bell className="w-4 h-4" />}
        title={isBn ? 'স্মার্ট অ্যালার্ট ও নোটিফিকেশন' : 'Smart Alerts & Notifications'}
        subtitle={
          perm === 'granted'
            ? isBn
              ? 'অনুমতি চালু আছে'
              : 'Allowed'
            : isBn
              ? 'অনুমতি দিন'
              : 'Permission needed'
        }
      />

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-2)]/35 space-y-2.5">
          {perm !== 'granted' && (
            <button
              type="button"
              onClick={() => void handleRequestPermission()}
              className="w-full py-2.5 px-3 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <BellRing className="w-4 h-4" />
              <span>{isBn ? 'নোটিফিকেশন অনুমতি চালু করুন' : 'Enable Notifications'}</span>
            </button>
          )}

          <div className="divide-y divide-[var(--border-subtle)] rounded-xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
            {rows.map((r) => (
              <div
                key={r.key}
                className="px-3 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text)]">
                    {isBn ? r.bn : r.en}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">
                    {isBn ? r.subBn : r.subEn}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs[r.key]}
                  onClick={() => toggle(r.key)}
                  className={`w-10 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                    prefs[r.key] ? 'bg-[var(--primary)]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                      prefs[r.key] ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          <p className="text-[10.5px] text-[var(--text-muted)] flex items-start gap-1.5 leading-relaxed">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {isBn
                ? 'অ্যাপ খোলা থাকা অবস্থায় বা ডিভাইস শিডিউলে এই অ্যালার্টগুলো কাজ করবে। Android অ্যাপ সম্পূর্ণ বন্ধ (kill) অবস্থায় সার্ভার থেকে পুশ পেতে Firebase Cloud Messaging (FCM) যুক্ত করা প্রয়োজন।'
                : 'These alerts work while the app/browser is active or scheduled. True server push when Android is completely force-closed requires Firebase Cloud Messaging (FCM) setup.'}
            </span>
          </p>
        </div>
      )}
    </div>
  );
};
