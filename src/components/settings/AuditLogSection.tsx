import React from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { formatDateTime } from '@/lib/format';
import { triggerHaptic } from '@/lib/haptics';
import type { OwnerActivityLog } from '@/types';
import { SettingsAccordionHeader } from './SettingsPrimitives';

interface AuditLogSectionProps {
  expanded: boolean;
  onToggle: () => void;
  lang: 'bn' | 'en';
  auditLogs: OwnerActivityLog[];
  auditFetching: boolean;
  onRefresh: () => void;
}

const ACTION_LABELS: Record<string, [string, string]> = {
  created: ['নতুন অর্ডার', 'New Order'],
  updated: ['অর্ডার এডিট', 'Order Edited'],
  status_changed: ['স্ট্যাটাস পরিবর্তন', 'Status Changed'],
  payment_settled: ['পেমেন্ট আপডেট', 'Payment Updated'],
  deleted: ['অর্ডার ডিলিট', 'Order Deleted'],
  access_changed: ['অ্যাক্সেস পরিবর্তন', 'Access Updated'],
  duty_changed: ['ডিউটি শিফট', 'Duty Updated'],
  staff_merged: ['টিম মার্জ/রিমুভ', 'Member Merged'],
};

export const AuditLogSection: React.FC<AuditLogSectionProps> = ({
  expanded,
  onToggle,
  lang,
  auditLogs,
  auditFetching,
  onRefresh,
}) => (
  <div>
    <SettingsAccordionHeader
      expanded={expanded}
      onClick={onToggle}
      icon={<Activity className="w-4 h-4" />}
      title={lang === 'bn' ? 'টিম অ্যাক্টিভিটি ও অডিট লগ' : 'Team Activity & Audit Log'}
      subtitle={
        lang === 'bn'
          ? 'অর্ডার, স্ট্যাটাস, পেমেন্ট ও রুলস পরিবর্তন'
          : 'Orders, status updates, duty & permission changes'
      }
      locked
    />

    {expanded && (
      <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5 bg-[var(--surface-2)]/35">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[var(--text-soft)]">
            {lang === 'bn'
              ? `সর্বশেষ ${auditLogs.length}টি কার্যক্রম`
              : `Latest ${auditLogs.length} activities`}
          </span>
          <button
            type="button"
            disabled={auditFetching}
            onClick={() => {
              triggerHaptic('light');
              onRefresh();
            }}
            className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)] inline-flex items-center gap-1 cursor-pointer tactile disabled:opacity-60"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        </div>

        {auditLogs.length === 0 ? (
          <div className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] text-center text-xs text-[var(--text-soft)]">
            {auditFetching
              ? lang === 'bn'
                ? 'লোড হচ্ছে...'
                : 'Loading...'
              : lang === 'bn'
                ? 'এখনো কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি'
                : 'No activity logs recorded yet'}
          </div>
        ) : (
          <div className="space-y-1.5 max-h-80 overflow-y-auto pr-0.5">
            {auditLogs.map((log) => {
              const [bnLbl, enLbl] = ACTION_LABELS[log.action] || [log.action, log.action];
              return (
                <div
                  key={log.id}
                  className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] flex items-start justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-[var(--text)]">{log.actor_name}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border ${
                          log.category === 'team'
                            ? 'bg-violet-500/12 border-violet-500/25 text-violet-700 dark:text-violet-300'
                            : 'bg-[var(--primary)]/10 border-[var(--primary)]/25 text-[var(--primary)]'
                        }`}
                      >
                        {lang === 'bn' ? bnLbl : enLbl}
                      </span>
                      {log.order_no ? (
                        <span className="text-[11px] font-extrabold text-[var(--text)] tabular-nums">
                          #{log.order_no}
                        </span>
                      ) : null}
                    </div>
                    {log.target_name && (
                      <div className="text-[11px] text-[var(--text-soft)] truncate">
                        {log.target_name}
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] font-medium text-[var(--text-muted)] tabular-nums shrink-0 whitespace-nowrap">
                    {formatDateTime(log.created_at, lang)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    )}
  </div>
);
