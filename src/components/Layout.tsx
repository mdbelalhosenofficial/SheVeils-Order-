import React, { useState } from 'react';
import { Outlet, NavLink } from 'react-router-dom';
import {
  Home,
  ShoppingBag,
  BarChart3,
  MessageSquare,
  Settings,
  RefreshCw,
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
import { PWAInstallButton } from './PWAInstallButton';

export const Layout: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const sync = useSyncStore();
  const { syncNow } = useRealtimeAndOfflineSync();
  // Warm up core catalog & staff caches globally
  useProducts();
  useSizes();
  useSettings();
  useStaffList();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [syncModalOpen, setSyncModalOpen] = useState(false);

  const syncKind = getSyncStateKind(sync);
  const dotClass = {
    synced: 'bg-[#2E7D32] shadow-[0_0_0_3px_rgba(46,125,50,0.18)]',
    syncing: 'bg-[#FF9800] animate-sync-pulse',
    offline: 'bg-[#757575]',
    error: 'bg-[#D32F2F] shadow-[0_0_0_3px_rgba(211,47,47,0.18)]',
  }[syncKind];

  const handleRefresh = async () => {
    await syncNow();
    await qc.invalidateQueries();
    showToast(lang === 'bn' ? 'রিফ্রেশ হয়েছে' : 'Refreshed');
  };

  return (
    <div className="min-h-full flex flex-col bg-[var(--bg-color)] text-[var(--text)]">
      {/* Compact Header */}
      <header className="sticky top-0 z-30 bg-[var(--surface)] border-b border-[var(--border)] px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xl font-extrabold tracking-tight whitespace-nowrap">
            <span className="text-[var(--primary)]">She</span>Veils
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            title={t('sync_status_title')}
            aria-label={t('sync_status_title')}
            className="w-[34px] h-[34px] rounded-lg border border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-center relative cursor-pointer"
          >
            <span className={`w-2.5 h-2.5 rounded-full ${dotClass}`} />
            {sync.pendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {sync.pendingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            title="Refresh"
            aria-label="Refresh"
            className="w-[34px] h-[34px] rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-soft)] flex items-center justify-center cursor-pointer active:scale-95"
          >
            <RefreshCw className={`w-4 h-4 ${sync.syncing ? 'animate-spin' : ''}`} />
          </button>

          <div className="flex bg-[var(--surface-2)] border border-[var(--border)] rounded-full p-0.5">
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`px-2 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                lang === 'bn'
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                lang === 'en'
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs'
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
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-3.5 py-2 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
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
              className="px-2.5 py-1 rounded-md bg-amber-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
            >
              {t('retry')}
            </button>
          )}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3 pt-3 pb-[calc(82px+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>

      {/* Bottom 5-Tab Navigation */}
      <nav
        aria-label="Primary Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--border)] px-1 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))] grid grid-cols-5"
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
                `flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                  isActive ? 'text-[var(--primary)]' : 'text-[var(--text-soft)]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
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
