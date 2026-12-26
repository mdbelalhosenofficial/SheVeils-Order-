import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Calculator,
  CloudCheck,
  CloudOff,
  CloudUpload,
  FileSpreadsheet,
  MessageSquareWarning,
  NotebookPen,
  Plus,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  TableProperties,
  Wand2,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { usePermissions } from '@/hooks/usePermissions';
import { getSyncStateKind, triggerSyncNow, useSyncStore } from '@/hooks/useAppData';
import { triggerHaptic } from '@/lib/haptics';
import { setStudioLaunchPayload } from '@/lib/studioBridge';
import { QuotationModal } from '@/components/QuotationModal';
import { SyncStatusModal } from '@/components/SyncStatusModal';
import { FeedbackPanel } from '@/components/FeedbackPanel';
import SettingsPage from '@/pages/SettingsPage';

export const MorePage: React.FC = () => {
  const { lang } = useI18n();
  const { perms } = usePermissions();
  const navigate = useNavigate();
  const sync = useSyncStore();
  const syncKind = getSyncStateKind(sync);

  const [quoteOpen, setQuoteOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const SyncIcon =
    syncKind === 'synced'
      ? CloudCheck
      : syncKind === 'syncing'
        ? CloudUpload
        : CloudOff;

  const toolItems = useMemo(() => {
    const items: Array<{
      id: string;
      titleBn: string;
      titleEn: string;
      subBn: string;
      subEn: string;
      icon: React.ComponentType<{ className?: string }>;
      iconBg: string;
      iconFg: string;
      onClick: () => void;
    }> = [];

    if (perms.view_analytics) {
      items.push({
        id: 'analytics',
        titleBn: 'ইনসাইটস ও অ্যানালিটিক্স',
        titleEn: 'Insights & Analytics',
        subBn: 'ব্যবসার চিত্র ও লাভ-ক্ষতি',
        subEn: 'Daily sales & profit report',
        icon: BarChart3,
        iconBg: 'bg-[#1877f2]/12',
        iconFg: 'text-[#1877f2]',
        onClick: () => navigate('/analytics'),
      });
    }

    items.push({
      id: 'catalog',
      titleBn: 'প্রোডাক্ট টেমপ্লেট',
      titleEn: 'Product Cards',
      subBn: 'স্টুডিওতে এডিট ও HD এক্সপোর্ট',
      subEn: 'Edit & export inside Studio',
      icon: TableProperties,
      iconBg: 'bg-indigo-500/12',
      iconFg: 'text-indigo-600 dark:text-indigo-400',
      onClick: () => {
        setStudioLaunchPayload({ startBlank: true, openProducts: true, returnTo: '/more' });
        navigate('/studio');
      },
    });

    items.push({
      id: 'bg_remove',
      titleBn: 'ব্যাকগ্রাউন্ড রিমুভ',
      titleEn: 'BG Remove',
      subBn: 'স্বচ্ছ PNG ও সাদা ব্যাকগ্রাউন্ড',
      subEn: 'Instant transparent cutout',
      icon: Scissors,
      iconBg: 'bg-emerald-500/14',
      iconFg: 'text-emerald-700 dark:text-emerald-300',
      onClick: () => navigate('/bg-remove'),
    });

    items.push({
      id: 'ai_cleaner',
      titleBn: 'AI ক্লিনার',
      titleEn: 'AI Cleaner',
      subBn: 'AI যাচাই ও গোপন ডাটা মুছুন',
      subEn: 'Inspect AI & strip metadata',
      icon: ShieldCheck,
      iconBg: 'bg-teal-500/14',
      iconFg: 'text-teal-700 dark:text-teal-300',
      onClick: () => navigate('/ai-cleaner'),
    });

    items.push({
      id: 'photo_studio',
      titleBn: 'ফটো স্টুডিও',
      titleEn: 'Photo Studio',
      subBn: 'ডিজাইন, প্রাইস ব্যাজ ও টেক্সট',
      subEn: 'Design, badges & templates',
      icon: Wand2,
      iconBg: 'bg-[#B88435]/15',
      iconFg: 'text-[#9A6B1F] dark:text-[#E8C27A]',
      onClick: () => {
        setStudioLaunchPayload({ returnTo: '/more' });
        navigate('/studio');
      },
    });

    items.push({
      id: 'notepad',
      titleBn: 'দৈনন্দিন নোটপ্যাড',
      titleEn: 'Daily Notepad',
      subBn: 'অর্ডার ফর্ম পেস্ট ও নোট',
      subEn: 'Paste order forms & notes',
      icon: NotebookPen,
      iconBg: 'bg-amber-500/14',
      iconFg: 'text-amber-600 dark:text-amber-400',
      onClick: () => navigate('/messages?tab=notepad'),
    });

    items.push({
      id: 'quote',
      titleBn: 'কুইক কোট',
      titleEn: 'Quick Quote',
      subBn: 'কাস্টমারের জন্য তাৎক্ষণিক বিল',
      subEn: 'Instant price reply builder',
      icon: Calculator,
      iconBg: 'bg-emerald-500/12',
      iconFg: 'text-emerald-600 dark:text-emerald-400',
      onClick: () => setQuoteOpen(true),
    });

    if (perms.create_orders) {
      items.push({
        id: 'new_order',
        titleBn: 'নতুন অর্ডার',
        titleEn: 'Create Order',
        subBn: 'দ্রুত অর্ডার এন্ট্রি করুন',
        subEn: 'Fast new order entry',
        icon: Plus,
        iconBg: 'bg-sky-500/14',
        iconFg: 'text-sky-600 dark:text-sky-400',
        onClick: () => navigate('/new'),
      });
    }

    items.push({
      id: 'orders',
      titleBn: 'সব অর্ডার',
      titleEn: 'All Orders',
      subBn: 'অর্ডার ও স্ট্যাটাস ম্যানেজ',
      subEn: 'Manage orders & status',
      icon: ShoppingBag,
      iconBg: 'bg-violet-500/12',
      iconFg: 'text-violet-600 dark:text-violet-400',
      onClick: () => navigate('/orders'),
    });

    if (perms.export_print_orders) {
      items.push({
        id: 'export',
        titleBn: 'প্রিন্ট ও এক্সপোর্ট',
        titleEn: 'Print & Export',
        subBn: 'সব অর্ডার শিট ও CSV',
        subEn: 'All orders print & CSV',
        icon: FileSpreadsheet,
        iconBg: 'bg-teal-500/12',
        iconFg: 'text-teal-600 dark:text-teal-400',
        onClick: () => navigate('/orders?action=print'),
      });
    }

    items.push({
      id: 'feedback',
      titleBn: 'অভিযোগ ও পরামর্শ',
      titleEn: 'Feedback & Bugs',
      subBn: 'বাগ রিপোর্ট বা উন্নতির প্রস্তাব',
      subEn: 'Report issues or ideas',
      icon: MessageSquareWarning,
      iconBg: 'bg-rose-500/12',
      iconFg: 'text-rose-600 dark:text-rose-400',
      onClick: () => setFeedbackOpen(true),
    });

    items.push({
      id: 'sync',
      titleBn: 'সিঙ্ক স্ট্যাটাস',
      titleEn: 'Sync Status',
      subBn:
        sync.pendingCount > 0
          ? `${sync.pendingCount}টি অপেক্ষমান`
          : sync.online
            ? 'সব সিঙ্ক করা আছে'
            : 'অফলাইন মোড',
      subEn:
        sync.pendingCount > 0
          ? `${sync.pendingCount} pending`
          : sync.online
            ? 'All synced'
            : 'Offline mode',
      icon: SyncIcon,
      iconBg:
        sync.pendingCount > 0
          ? 'bg-amber-500/14'
          : sync.online
            ? 'bg-emerald-500/12'
            : 'bg-slate-500/12',
      iconFg:
        sync.pendingCount > 0
          ? 'text-amber-600 dark:text-amber-400'
          : sync.online
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-[var(--text-soft)]',
      onClick: () => setSyncOpen(true),
    });

    return items;
  }, [
    SyncIcon,
    navigate,
    perms.create_orders,
    perms.export_print_orders,
    perms.view_analytics,
    sync.online,
    sync.pendingCount,
  ]);

  const toolsSection = (
    <section className="space-y-2">
      <h2 className="px-1 text-xs font-extrabold text-[var(--text-soft)] uppercase tracking-wide">
        {lang === 'bn' ? 'বিজনেস টুলস' : 'Business Tools'}
      </h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {toolItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                item.onClick();
              }}
              className="glass-card rounded-2xl p-3.5 text-left flex flex-col gap-2 cursor-pointer hover:border-[var(--border-strong)]"
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center ${item.iconBg} ${item.iconFg}`}
              >
                <Icon className="w-[18px] h-[18px]" />
              </span>
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-[var(--text)] truncate">
                  {lang === 'bn' ? item.titleBn : item.titleEn}
                </div>
                <div className="text-[11px] text-[var(--text-soft)] truncate mt-0.5">
                  {lang === 'bn' ? item.subBn : item.subEn}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <>
      <SettingsPage topSlot={toolsSection} />
      {quoteOpen && <QuotationModal open={quoteOpen} onClose={() => setQuoteOpen(false)} />}
      {syncOpen && (
        <SyncStatusModal
          open={syncOpen}
          onClose={() => setSyncOpen(false)}
          onSyncNow={() => {
            void triggerSyncNow();
          }}
        />
      )}
      {feedbackOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setFeedbackOpen(false)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[90dvh] flex flex-col bg-[var(--bg)] border border-[var(--border)] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0 bg-[var(--surface)]">
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquareWarning className="w-4 h-4 text-rose-500 shrink-0" />
                <h2 className="text-sm font-extrabold text-[var(--text)] truncate">
                  {lang === 'bn' ? 'অভিযোগ, বাগ রিপোর্ট ও পরামর্শ' : 'Feedback & Bug Reports'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackOpen(false)}
                aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                className="w-8 h-8 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-soft)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 sm:p-4">
              <FeedbackPanel />
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default MorePage;
