import React, { useState } from 'react';
import { Outlet, NavLink } from 'react-router-dom';
import {
  Home,
  ShoppingBag,
  BarChart3,
  MessageSquare,
  Settings,
  RefreshCw,
  CloudCheck,
  CloudOff,
  CloudUpload,
  AlertTriangle,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import {
  getSyncStateKind,
  useProducts,
  useRealtimeAndOfflineSync,
  useSettings,
  useSizes,
  useStaffList,
  useSyncStore,
} from '@/hooks/useAppData';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/useToast';
import { SyncStatusModal } from './SyncStatusModal';

export const Layout: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const sync = useSyncStore();
  const { syncNow } = useRealtimeAndOfflineSync();
  // Warm up core catalog & staff caches globally in 0ms
  useProducts();
  useSizes();
  useSettings();
  useStaffList();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [syncModalOpen, setSyncModalOpen] = useState(false);

  const syncKind = getSyncStateKind(sync);
  const syncBadge = {
    synced: {
      cls: 'text-emerald-600 dark:text-emerald-400 border-emerald-500/25 bg-emerald-500/10',
      Icon: CloudCheck,
    },
    syncing: {
      cls: 'text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/12 animate-sync-pulse',
      Icon: CloudUpload,
    },
    offline: {
      cls: 'text-[var(--text-soft)] border-[var(--border-subtle)] bg-[var(--surface-2)]',
      Icon: CloudOff,
    },
    error: {
      cls: 'text-red-600 dark:text-red-400 border-red-500/30 bg-red-500/12',
      Icon: AlertTriangle,
    },
  }[syncKind];
  const SyncIcon = syncBadge.Icon;

  const handleRefresh = async () => {
    await syncNow();
    await qc.invalidateQueries();
    showToast(lang === 'bn' ? 'রিফ্রেশ হয়েছে' : 'Refreshed');
  };

  return (
    <div className="min-h-full flex flex-col text-[var(--text)]">
      {/* Liquid Glass Top Header — Clean Brand Wordmark Only */}
      <header className="sticky top-0 z-30 glass-panel border-x-0 border-t-0 rounded-none px-3.5 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center min-w-0">
          <span className="text-[21px] font-extrabold tracking-tight whitespace-nowrap select-none">
            <span className="text-[var(--primary)]">She</span>Veils
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            title={t('sync_status_title')}
            aria-label={t('sync_status_title')}
            className={`w-9 h-9 rounded-2xl border flex items-center justify-center relative cursor-pointer tactile ${syncBadge.cls}`}
          >
            <SyncIcon className="w-4 h-4" />
            {sync.pendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                {sync.pendingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            title="Refresh"
            aria-label="Refresh"
            className="w-9 h-9 rounded-2xl glass-sub text-[var(--text-soft)] flex items-center justify-center cursor-pointer tactile"
          >
            <RefreshCw className={`w-4 h-4 ${sync.syncing ? 'animate-spin' : ''}`} />
          </button>

          <div className="flex glass-sub rounded-full p-0.5">
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer tactile ${
                lang === 'bn'
                  ? 'bg-[var(--primary)] text-white shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer tactile ${
                lang === 'en'
                  ? 'bg-[var(--primary)] text-white shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      {/* Offline / Pending Banner */}
      {(!sync.online || sync.pendingCount > 0) && (
        <div className="bg-amber-500/15 backdrop-blur-md border-b border-amber-500/30 px-3.5 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
          <span>
            {!sync.online
              ? lang === 'bn'
                ? 'অফলাইন মোড — অর্ডার ফোনে জমা হবে, নেট এলে সিঙ্ক হবে'
                : 'Offline — orders saved locally and will sync automatically'
              : lang === 'bn'
                ? `${sync.pendingCount}টি অর্ডার সিঙ্কের অপেক্ষায়`
                : `${sync.pendingCount} order(s) waiting to sync`}
          </span>
          {sync.online && sync.pendingCount > 0 && (
            <button
              type="button"
              onClick={syncNow}
              className="px-2.5 py-1 rounded-full bg-amber-600 text-white text-[11px] font-bold shrink-0 cursor-pointer tactile"
            >
              {t('retry')}
            </button>
          )}
        </div>
      )}

      {/* Main Responsive Content Canvas */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 pt-3 pb-[calc(86px+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>

      {/* Floating Apple Liquid Glass Bottom Navigation Bar */}
      <nav
        aria-label="Primary Navigation"
        className="fixed bottom-2.5 left-3 right-3 max-w-xl mx-auto z-40 rounded-3xl glass-panel px-1.5 py-1.5 grid grid-cols-5 gap-0.5 pb-[calc(6px+env(safe-area-inset-bottom))]"
      >
        {[
          { to: '/', label: t('nav_new'), icon: Home, end: true },
          { to: '/orders', label: t('nav_orders'), icon: ShoppingBag },
          { to: '/analytics', label: t('nav_analytics'), icon: BarChart3 },
          { to: '/messages', label: t('nav_messages'), icon: MessageSquare },
          { to: '/settings', label: t('nav_settings'), icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10px] font-bold tactile ${
                  isActive
                    ? 'bg-[var(--primary)]/14 text-[var(--primary)]'
                    : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={`w-[19px] h-[19px] ${isActive ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                  <span className="truncate max-w-full px-0.5">{item.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      <SyncStatusModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        onSyncNow={syncNow}
      />
    </div>
  );
};
