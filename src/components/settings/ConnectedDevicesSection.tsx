import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Monitor, RefreshCw, Smartphone, Tablet, Trash2 } from 'lucide-react';
import {
  fetchSavedStaffDevices,
  formatRelativeLastSeen,
  getLivePresenceDevices,
  mergeConnectedDevices,
  removeStaffDevice,
  sendDeviceHeartbeat,
  subscribeLiveDevices,
  type ConnectedDeviceRecord,
} from '@/lib/deviceTracker';
import { triggerHaptic } from '@/lib/haptics';
import type { StaffMember } from '@/types';
import { SettingsAccordionHeader } from './SettingsPrimitives';

interface ConnectedDevicesSectionProps {
  expanded: boolean;
  onToggle: () => void;
  lang: 'bn' | 'en';
  staffList: StaffMember[];
  showToast: (msg: string, opts?: { variant?: 'success' | 'error' | 'info' }) => void;
}

export const ConnectedDevicesSection: React.FC<ConnectedDevicesSectionProps> = ({
  expanded,
  onToggle,
  lang,
  staffList,
  showToast,
}) => {
  const isBn = lang === 'bn';
  const [liveDevices, setLiveDevices] = useState<ConnectedDeviceRecord[]>(() =>
    getLivePresenceDevices(),
  );
  const [dbDevices, setDbDevices] = useState<ConnectedDeviceRecord[]>([]);
  const [dbUnavailable, setDbUnavailable] = useState(false);
  const [loading, setLoading] = useState(false);

  const staffNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staffList) {
      if (s.id && s.name) map.set(s.id, s.name);
    }
    return map;
  }, [staffList]);

  const loadDbDevices = useCallback(async (pingFirst = false) => {
    setLoading(true);
    try {
      if (pingFirst) {
        await sendDeviceHeartbeat();
      }
      const res = await fetchSavedStaffDevices();
      setDbUnavailable(res.unavailable);
      setDbDevices(res.devices);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return subscribeLiveDevices(() => {
      setLiveDevices(getLivePresenceDevices());
    });
  }, []);

  useEffect(() => {
    if (expanded) {
      void loadDbDevices(true);
    }
  }, [expanded, loadDbDevices]);

  const merged = useMemo(
    () => mergeConnectedDevices(liveDevices, dbDevices),
    [dbDevices, liveDevices],
  );

  const onlineCount = merged.filter((d) => d.isOnline).length;

  const groupedByStaff = useMemo(() => {
    const map = new Map<
      string,
      { userId: string; staffName: string; devices: ConnectedDeviceRecord[]; onlineCount: number }
    >();
    for (const d of merged) {
      const displayName =
        staffNameMap.get(d.user_id) ||
        d.staff_name ||
        (isBn ? 'টিম মেম্বার' : 'Team Member');
      let entry = map.get(d.user_id);
      if (!entry) {
        entry = { userId: d.user_id, staffName: displayName, devices: [], onlineCount: 0 };
        map.set(d.user_id, entry);
      }
      entry.devices.push(d);
      if (d.isOnline) entry.onlineCount += 1;
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.onlineCount !== b.onlineCount) return b.onlineCount - a.onlineCount;
      return a.staffName.localeCompare(b.staffName);
    });
  }, [isBn, merged, staffNameMap]);

  const handleDelete = async (dev: ConnectedDeviceRecord) => {
    if (!dev.id) return;
    triggerHaptic('light');
    const ok = await removeStaffDevice(dev.id);
    if (ok) {
      setDbDevices((prev) => prev.filter((x) => x.id !== dev.id));
      showToast(isBn ? 'ডিভাইস তালিকা থেকে সরানো হয়েছে' : 'Device removed');
    } else {
      showToast(isBn ? 'ডিভাইস সরানো যায়নি' : 'Failed to remove device', { variant: 'error' });
    }
  };

  const renderPlatformIcon = (dev: ConnectedDeviceRecord) => {
    if (dev.platform === 'android') return <Smartphone className="w-4 h-4 shrink-0" />;
    if (dev.platform === 'ios') return <Tablet className="w-4 h-4 shrink-0" />;
    return <Monitor className="w-4 h-4 shrink-0" />;
  };

  const subtitleText =
    onlineCount > 0
      ? isBn
        ? `অনলাইনে ${onlineCount}টি · মোট ${merged.length}টি ডিভাইস`
        : `${onlineCount} online · ${merged.length} total device(s)`
      : isBn
        ? 'কোন ডিভাইস কে চালাচ্ছে এবং কয়টি ডিভাইস অনলাইনে আছে'
        : 'See who is using each device right now';

  return (
    <div>
      <SettingsAccordionHeader
        expanded={expanded}
        onClick={onToggle}
        icon={<Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
        title={isBn ? 'কানেক্টেড ডিভাইস ও স্টাফ' : 'Connected Devices'}
        subtitle={subtitleText}
      />

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[var(--border-subtle)] bg-[var(--surface-2)]/35">
          {/* Summary Stats + Refresh */}
          <div className="flex items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                {isBn ? `অনলাইনে: ${onlineCount}টি` : `Online: ${onlineCount}`}
              </span>
              <span className="px-2.5 py-1 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] text-[var(--text-soft)] font-semibold">
                {isBn ? `মোট: ${merged.length}টি` : `Total: ${merged.length}`}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                void loadDbDevices(true);
              }}
              disabled={loading}
              className="h-8 px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isBn ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>
          </div>

          {/* Live-only notice when migration 022 hasn't been executed yet */}
          {dbUnavailable && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
              {isBn
                ? 'এখন লাইভ কানেক্টেড ডিভাইসগুলো রিয়েলটাইমে দেখাচ্ছে। অফলাইন ও পুরনো ডিভাইস হিস্ট্রি স্থায়ীভাবে সেভ করতে Supabase-এ 022_staff_devices.sql রান করুন।'
                : 'Showing live connected devices in real time. Run 022_staff_devices.sql in Supabase to also save offline last-seen history.'}
            </div>
          )}

          {/* Grouped by Staff Member */}
          {groupedByStaff.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--text-soft)]">
              {loading
                ? isBn
                  ? 'ডিভাইস তালিকা লোড হচ্ছে...'
                  : 'Loading connected devices...'
                : isBn
                  ? 'এই মুহূর্তে কোনো ডিভাইসের তথ্য পাওয়া যায়নি।'
                  : 'No connected devices detected yet.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {groupedByStaff.map((group) => (
                <div
                  key={group.userId}
                  className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden"
                >
                  <div className="px-3 py-2 bg-[var(--surface-2)]/60 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          group.onlineCount > 0 ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <span className="text-[12.5px] font-extrabold text-[var(--text)] truncate">
                        {group.staffName}
                      </span>
                    </div>
                    <span className="text-[10.5px] font-bold text-[var(--text-soft)] shrink-0">
                      {isBn
                        ? `${group.devices.length}টি ডিভাইস`
                        : `${group.devices.length} device(s)`}
                    </span>
                  </div>

                  <div className="divide-y divide-[var(--border-subtle)]">
                    {group.devices.map((dev) => (
                      <div
                        key={`${dev.user_id}:${dev.device_key}`}
                        className="px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                              dev.isOnline
                                ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                : 'bg-[var(--surface-2)] text-[var(--text-soft)]'
                            }`}
                          >
                            {renderPlatformIcon(dev)}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-[var(--text)] truncate">
                                {dev.device_label}
                              </span>
                              {dev.isCurrentDevice && (
                                <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-md bg-[var(--primary)]/12 text-[var(--primary)]">
                                  {isBn ? 'এই ডিভাইস' : 'This device'}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-[var(--text-soft)] flex items-center gap-1.5 flex-wrap">
                              <span
                                className={
                                  dev.isOnline
                                    ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                    : ''
                                }
                              >
                                {dev.isOnline
                                  ? isBn
                                    ? 'সক্রিয় এখন'
                                    : 'Active now'
                                  : formatRelativeLastSeen(dev.last_seen_at, isBn)}
                              </span>
                              <span>·</span>
                              <span>v{dev.app_version}</span>
                            </div>
                          </div>
                        </div>

                        {dev.id && !dev.isCurrentDevice && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(dev)}
                            aria-label={isBn ? 'ডিভাইস সরান' : 'Remove device'}
                            className="w-7 h-7 rounded-lg bg-red-500/10 text-[var(--danger)] flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ConnectedDevicesSection;
