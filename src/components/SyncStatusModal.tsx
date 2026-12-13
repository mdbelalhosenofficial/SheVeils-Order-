import React, { useState } from 'react';
import { motion } from 'motion/react';
import { RefreshCw, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { getSyncStateKind, useSyncStore } from '@/hooks/useAppData';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { useI18n } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import { triggerHaptic } from '@/lib/haptics';

interface SyncStatusModalProps {
  open: boolean;
  onClose: () => void;
  onSyncNow: () => Promise<void> | void;
}

export const SyncStatusModal: React.FC<SyncStatusModalProps> = ({ open, onClose, onSyncNow }) => {
  const sync = useSyncStore();
  const { user, staff } = useAuth();
  const { lang, setLang, t } = useI18n();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [refreshing, setRefreshing] = useState(false);

  if (!open) return null;

  const kind = getSyncStateKind(sync);
  const statusLabels = {
    synced: lang === 'bn' ? 'সব ডাটা সিঙ্কড' : 'Synced',
    syncing: lang === 'bn' ? 'সিঙ্ক হচ্ছে...' : 'Syncing...',
    offline: lang === 'bn' ? 'অফলাইন' : 'Offline',
    error: lang === 'bn' ? 'ত্রুটি' : 'Error',
  };

  const pillClass = {
    synced: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
    syncing: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
    offline: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    error: 'bg-red-500/15 text-red-700 dark:text-red-400',
  }[kind];

  const handleSyncAndRefresh = async () => {
    triggerHaptic('light');
    setRefreshing(true);
    try {
      await onSyncNow();
      await qc.invalidateQueries();
      triggerHaptic('success');
      showToast(lang === 'bn' ? 'সিঙ্ক ও রিফ্রেশ সম্পন্ন' : 'Synced & refreshed');
      onClose();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md glass-modal rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-[var(--text)]">{t('sync_status_title')}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="w-8 h-8 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] cursor-pointer tactile"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] text-sm">
          <div className="flex items-center justify-between py-2.5">
            <span className="text-[var(--text-soft)]">{lang === 'bn' ? 'অবস্থা' : 'Status'}</span>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${pillClass}`}>
              {statusLabels[kind]}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-[var(--text-soft)]">
              {lang === 'bn' ? 'রিয়েলটাইম' : 'Realtime'}
            </span>
            <span className="font-semibold text-[var(--text)]">
              {sync.realtimeConnected
                ? lang === 'bn'
                  ? 'সংযুক্ত'
                  : 'Connected'
                : lang === 'bn'
                  ? 'সংযোগ বিচ্ছিন্ন'
                  : 'Disconnected'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5 gap-3">
            <span className="text-[var(--text-soft)]">
              {lang === 'bn' ? 'অফলাইন কিউ (অর্ডার ও এডিট)' : 'Offline Pending Queue'}
            </span>
            <span className="font-bold tabular-nums text-[var(--text)] text-right">
              {sync.pendingCount}
              {sync.pendingCount > 0 && (
                <span className="text-[11px] font-medium text-[var(--text-soft)] ml-1.5">
                  ({lang === 'bn'
                    ? `${sync.pendingOrdersCount} নতুন · ${sync.pendingActionsCount} এডিট`
                    : `${sync.pendingOrdersCount} new · ${sync.pendingActionsCount} edit`})
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-[var(--text-soft)]">
              {lang === 'bn' ? 'সর্বশেষ সিঙ্ক' : 'Last Synced'}
            </span>
            <span className="text-xs tabular-nums text-[var(--text)]">
              {sync.lastSyncedAt ? formatDateTime(sync.lastSyncedAt, lang) : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5 gap-3">
            <span className="text-[var(--text-soft)] shrink-0">
              {lang === 'bn' ? 'অ্যাকাউন্ট' : 'Account'}
            </span>
            <span className="text-xs text-[var(--text)] truncate text-right">
              {staff ? `${staff.name} (${staff.role})` : user?.email || '—'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5 gap-3">
            <span className="text-[var(--text-soft)] shrink-0">
              {lang === 'bn' ? 'ভাষা' : 'Language'}
            </span>
            <div className="inline-flex p-0.5 rounded-full glass-sub border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setLang('bn');
                }}
                className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer tactile transition-colors ${
                  lang === 'bn'
                    ? 'bg-[var(--primary)] text-white shadow-xs'
                    : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setLang('en');
                }}
                className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer tactile transition-colors ${
                  lang === 'en'
                    ? 'bg-[var(--primary)] text-white shadow-xs'
                    : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                }`}
              >
                EN
              </button>
            </div>
          </div>
        </div>

        {sync.lastError && (
          <div className="mt-3 p-2.5 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-[var(--danger)] break-words">
            {sync.lastError}
          </div>
        )}

        <div className="flex gap-2.5 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-2xl glass-sub text-[var(--text)] font-semibold text-sm cursor-pointer tactile"
          >
            {t('close')}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={handleSyncAndRefresh}
            className="flex-[1.35] py-2.5 rounded-2xl bg-[var(--primary)] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer tactile shadow-md disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing || sync.syncing ? 'animate-spin' : ''}`} />
            <span>{lang === 'bn' ? 'সিঙ্ক ও রিফ্রেশ' : 'Sync & Refresh'}</span>
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
