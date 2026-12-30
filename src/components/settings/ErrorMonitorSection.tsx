import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  Copy,
  RefreshCw,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  clearErrorLogs,
  clearRemoteErrorLogs,
  deleteRemoteErrorLog,
  fetchRemoteErrorLogs,
  formatErrorLogsReport,
  formatRemoteErrorLogsReport,
  getPendingRemoteErrorCount,
  readErrorLogs,
  subscribeErrorLogs,
  syncPendingErrorLogs,
  type ErrorLogEntry,
  type RemoteErrorLogEntry,
} from '@/lib/errorMonitor';
import { formatDateTime } from '@/lib/format';
import { triggerHaptic } from '@/lib/haptics';
import { copyTextNativeOrWeb } from '@/lib/native';
import { SettingsAccordionHeader } from './SettingsPrimitives';

interface ErrorMonitorSectionProps {
  expanded: boolean;
  onToggle: () => void;
  lang: 'bn' | 'en';
  showToast: (msg: string, opts?: { variant?: 'success' | 'error' | 'info' }) => void;
}

const SOURCE_LABELS: Record<ErrorLogEntry['source'], [string, string]> = {
  boundary: ['ক্র্যাশ', 'Crash'],
  runtime: ['রানটাইম', 'Runtime'],
  rejection: ['প্রমিস', 'Async'],
  manual: ['রিপোর্ট', 'Manual'],
};

export const ErrorMonitorSection: React.FC<ErrorMonitorSectionProps> = ({
  expanded,
  onToggle,
  lang,
  showToast,
}) => {
  const isBn = lang === 'bn';
  const [tab, setTab] = useState<'local' | 'cloud'>('cloud');
  const [logs, setLogs] = useState<ErrorLogEntry[]>(() => readErrorLogs());
  const [pendingCount, setPendingCount] = useState<number>(() => getPendingRemoteErrorCount());
  const [remoteLogs, setRemoteLogs] = useState<RemoteErrorLogEntry[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteUnavailable, setRemoteUnavailable] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadRemote = useCallback(async (flushFirst = false) => {
    setRemoteLoading(true);
    setRemoteError(null);
    try {
      if (flushFirst) {
        await syncPendingErrorLogs();
        setPendingCount(getPendingRemoteErrorCount());
      }
      const res = await fetchRemoteErrorLogs(50);
      setRemoteUnavailable(Boolean(res.unavailable));
      setRemoteError(res.error || null);
      setRemoteLogs(res.logs);
    } finally {
      setRemoteLoading(false);
    }
  }, []);

  useEffect(() => {
    return subscribeErrorLogs(() => {
      setLogs(readErrorLogs());
      setPendingCount(getPendingRemoteErrorCount());
    });
  }, []);

  useEffect(() => {
    if (expanded && tab === 'cloud') {
      void loadRemote(true);
    }
  }, [expanded, tab, loadRemote]);

  const localTotalCount = logs.reduce((sum, l) => sum + (l.count || 1), 0);
  const remoteTotalCount = remoteLogs.reduce((sum, l) => sum + (l.occurrence_count || 1), 0);

  const handleCopyReport = async () => {
    const report =
      tab === 'cloud'
        ? formatRemoteErrorLogsReport(remoteLogs)
        : formatErrorLogsReport(logs);
    await copyTextNativeOrWeb(report);
    setCopied(true);
    triggerHaptic('success');
    showToast(isBn ? 'এরর রিপোর্ট কপি হয়েছে' : 'Error report copied');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleClearLocal = () => {
    clearErrorLogs();
    setLogs([]);
    setExpandedLogId(null);
    triggerHaptic('light');
    showToast(isBn ? 'এই ফোনের লগ পরিষ্কার হয়েছে' : 'Local error logs cleared');
  };

  const handleClearRemote = async () => {
    const ok = await clearRemoteErrorLogs();
    if (ok) {
      setRemoteLogs([]);
      setExpandedLogId(null);
      triggerHaptic('light');
      showToast(isBn ? 'ক্লাউড এরর লগ পরিষ্কার হয়েছে' : 'Cloud error logs cleared');
    } else {
      showToast(isBn ? 'ক্লাউড লগ মোছা যায়নি' : 'Failed to clear cloud logs', {
        variant: 'error',
      });
    }
  };

  const handleDeleteOneRemote = async (id: string) => {
    const ok = await deleteRemoteErrorLog(id);
    if (ok) {
      setRemoteLogs((prev) => prev.filter((item) => item.id !== id));
      triggerHaptic('light');
    }
  };

  const hasActiveRows = tab === 'cloud' ? remoteLogs.length > 0 : logs.length > 0;

  return (
    <div>
      <SettingsAccordionHeader
        expanded={expanded}
        onClick={onToggle}
        icon={<AlertTriangle className="w-4 h-4" />}
        title={isBn ? 'ক্র্যাশ ও এরর রিপোর্ট' : 'Crash & Error Monitor'}
        subtitle={
          remoteLogs.length > 0
            ? isBn
              ? `ক্লাউড ${remoteLogs.length}টি ধরন · মোট ${remoteTotalCount} বার`
              : `${remoteLogs.length} cloud issue(s) · ${remoteTotalCount} total`
            : logs.length === 0
              ? isBn
                ? 'কোনো এরর নেই · সব স্বাভাবিক'
                : 'No errors recorded · Healthy'
              : isBn
                ? `এই ফোনে ${logs.length}টি ধরন · মোট ${localTotalCount} বার`
                : `${logs.length} local issue(s) · ${localTotalCount} total`
        }
        locked
      />

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5 bg-[var(--surface-2)]/35">
          {/* Source Switcher: All Staff Devices (Cloud) vs This Phone (Local) */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <button
                type="button"
                onClick={() => {
                  setTab('cloud');
                  setExpandedLogId(null);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  tab === 'cloud'
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[var(--text-soft)]'
                }`}
              >
                <Cloud className="w-3 h-3" />
                <span>{isBn ? 'সব ডিভাইস' : 'All Devices'}</span>
                {remoteLogs.length > 0 && (
                  <span className="text-[10px] tabular-nums opacity-90">
                    ({remoteLogs.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('local');
                  setExpandedLogId(null);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  tab === 'local'
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[var(--text-soft)]'
                }`}
              >
                <Smartphone className="w-3 h-3" />
                <span>{isBn ? 'এই ফোন' : 'This Device'}</span>
                {logs.length > 0 && (
                  <span className="text-[10px] tabular-nums opacity-90">
                    ({logs.length})
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {tab === 'cloud' && (
                <button
                  type="button"
                  onClick={() => void loadRemote(true)}
                  disabled={remoteLoading}
                  className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--text)] inline-flex items-center gap-1 cursor-pointer tactile disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${remoteLoading ? 'animate-spin' : ''}`} />
                  <span>{isBn ? 'সিঙ্ক' : 'Sync'}</span>
                </button>
              )}
              {hasActiveRows && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopyReport()}
                    className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)] inline-flex items-center gap-1 cursor-pointer tactile"
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>
                      {copied ? (isBn ? 'কপি হয়েছে' : 'Copied') : isBn ? 'রিপোর্ট কপি' : 'Copy'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      tab === 'cloud' ? void handleClearRemote() : handleClearLocal()
                    }
                    className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--danger)] inline-flex items-center gap-1 cursor-pointer tactile"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{isBn ? 'মুছুন' : 'Clear'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <p className="text-[11px] font-medium text-[var(--text-soft)] m-0">
            {tab === 'cloud'
              ? isBn
                ? `সব স্টাফের ফোনের ক্র্যাশ ও এরর স্বয়ংক্রিয়ভাবে ক্লাউডে জমা হয় (সংবেদনশীল তথ্য গোপন রেখে)${pendingCount > 0 ? ` · ${pendingCount}টি আপলোডের অপেক্ষায়` : ''}।`
                : `Crashes from all staff devices auto-sync here with sensitive info scrubbed${pendingCount > 0 ? ` · ${pendingCount} pending upload` : ''}.`
              : isBn
                ? 'এই ফোনে জমা হওয়া সর্বশেষ ৫০টি এরর এখানে দেখা যায়।'
                : 'Showing up to 50 recent sanitized errors recorded on this device.'}
          </p>

          {tab === 'cloud' ? (
            remoteUnavailable ? (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11.5px] text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-bold">
                  {isBn
                    ? 'ক্লাউড এরর টেবিল এখনো চালু হয়নি'
                    : 'Cloud error table is not enabled yet'}
                </div>
                <p className="m-0 opacity-90">
                  {isBn
                    ? 'Supabase-এ মাইগ্রেশন 021 রান করলেই সব স্টাফের ফোনের ক্র্যাশ এখানে স্বয়ংক্রিয়ভাবে দেখা যাবে। ততক্ষণ পর্যন্ত “এই ফোন” ট্যাবে লোকাল লগ দেখতে পারবেন।'
                    : 'Run migration 021 in Supabase to collect crash reports from all staff devices. Local logs remain available under "This Device".'}
                </p>
              </div>
            ) : remoteError ? (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
                {remoteError}
              </div>
            ) : remoteLoading && remoteLogs.length === 0 ? (
              <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
                {isBn ? 'ক্লাউড রিপোর্ট লোড হচ্ছে...' : 'Loading cloud reports...'}
              </div>
            ) : remoteLogs.length === 0 ? (
              <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] text-center text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                {isBn
                  ? 'কোনো ডিভাইস থেকে ক্র্যাশ বা এরর রিপোর্ট আসেনি।'
                  : 'No crash or error reports from any device.'}
              </div>
            ) : (
              <div className="space-y-1.5 max-h-80 overflow-y-auto pr-0.5">
                {remoteLogs.map((log) => {
                  const isOpen = expandedLogId === log.id;
                  const [bnLbl, enLbl] = SOURCE_LABELS[log.source] || [log.source, log.source];
                  return (
                    <div
                      key={log.id}
                      className="rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] p-2.5 space-y-1"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedLogId(isOpen ? null : log.id)}
                        className="w-full text-left space-y-1 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold border ${
                                log.source === 'boundary'
                                  ? 'bg-rose-500/14 border-rose-500/30 text-rose-700 dark:text-rose-300'
                                  : 'bg-amber-500/14 border-amber-500/30 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {isBn ? bnLbl : enLbl}
                            </span>
                            {log.staff_name && (
                              <span className="text-[10px] font-bold text-[var(--primary)]">
                                {log.staff_name}
                              </span>
                            )}
                            {log.occurrence_count > 1 && (
                              <span className="text-[10px] font-extrabold text-[var(--text-soft)] tabular-nums">
                                ×{log.occurrence_count}
                              </span>
                            )}
                            <span className="text-[10px] text-[var(--text-muted)] font-mono truncate">
                              {log.route}
                            </span>
                          </div>
                          <span className="text-[10px] text-[var(--text-muted)] tabular-nums shrink-0 whitespace-nowrap">
                            {formatDateTime(log.last_seen_at, lang)}
                          </span>
                        </div>
                        <p className="text-[11.5px] font-semibold text-[var(--text)] break-words m-0 line-clamp-2">
                          {log.message}
                        </p>
                      </button>

                      {isOpen && (
                        <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-1.5 text-[10px] text-[var(--text-soft)] font-mono break-all">
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              v{log.app_version} · {log.online ? 'online' : 'offline'}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleDeleteOneRemote(log.id)}
                              className="text-[10px] font-sans font-bold text-[var(--danger)] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{isBn ? 'মুছুন' : 'Delete'}</span>
                            </button>
                          </div>
                          {log.user_agent && (
                            <div className="text-[9.5px] text-[var(--text-muted)] truncate">
                              {log.user_agent}
                            </div>
                          )}
                          {log.stack && (
                            <pre className="whitespace-pre-wrap m-0 max-h-28 overflow-y-auto text-[9.5px] text-[var(--text-muted)]">
                              {log.stack}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : logs.length === 0 ? (
            <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] text-center text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
              {isBn ? 'এই ফোনে কোনো ক্র্যাশ বা এরর রেকর্ড নেই।' : 'No crash or error records found on this device.'}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
              {logs.map((log) => {
                const isOpen = expandedLogId === log.id;
                const [bnLbl, enLbl] = SOURCE_LABELS[log.source] || [log.source, log.source];
                return (
                  <button
                    key={log.id}
                    type="button"
                    onClick={() => setExpandedLogId(isOpen ? null : log.id)}
                    className="w-full text-left p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] space-y-1 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold border ${
                            log.source === 'boundary'
                              ? 'bg-rose-500/14 border-rose-500/30 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-500/14 border-amber-500/30 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {isBn ? bnLbl : enLbl}
                        </span>
                        {log.count > 1 && (
                          <span className="text-[10px] font-extrabold text-[var(--text-soft)] tabular-nums">
                            ×{log.count}
                          </span>
                        )}
                        <span className="text-[10px] text-[var(--text-muted)] font-mono truncate">
                          {log.route}
                        </span>
                      </div>
                      <span className="text-[10px] text-[var(--text-muted)] tabular-nums shrink-0 whitespace-nowrap">
                        {formatDateTime(log.timestamp, lang)}
                      </span>
                    </div>
                    <p className="text-[11.5px] font-semibold text-[var(--text)] break-words m-0 line-clamp-2">
                      {log.message}
                    </p>
                    {isOpen && (
                      <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-1 text-[10px] text-[var(--text-soft)] font-mono break-all">
                        <div>
                          v{log.appVersion} · {log.online ? 'online' : 'offline'}
                        </div>
                        {log.stack && (
                          <pre className="whitespace-pre-wrap m-0 max-h-28 overflow-y-auto text-[9.5px] text-[var(--text-muted)]">
                            {log.stack}
                          </pre>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
