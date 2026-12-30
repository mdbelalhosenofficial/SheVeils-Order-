import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  ChevronRight,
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
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { usePermissions } from '@/hooks/usePermissions';
import { getSyncStateKind, triggerSyncNow, useSyncStore } from '@/hooks/useAppData';
import { triggerHaptic } from '@/lib/haptics';
import { setStudioLaunchPayload } from '@/lib/studioBridge';
import { SyncStatusModal } from '@/components/SyncStatusModal';
import { FeedbackPanel } from '@/components/FeedbackPanel';

const SettingsPage = React.lazy(() => import('@/pages/SettingsPage'));

interface ToolEntry {
  id: string;
  titleBn: string;
  titleEn: string;
  subBn: string;
  subEn: string;
  icon: React.ComponentType<{ className?: string }>;
  iconFg: string;
  onClick: () => void;
}

interface ToolGroup {
  id: string;
  headingBn: string;
  headingEn: string;
  items: ToolEntry[];
}

export const MorePage: React.FC = () => {
  const { lang } = useI18n();
  const isBn = lang === 'bn';
  const { perms } = usePermissions();
  const navigate = useNavigate();
  const sync = useSyncStore();
  const syncKind = getSyncStateKind(sync);

  const [syncOpen, setSyncOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const SyncIcon =
    syncKind === 'synced'
      ? CloudCheck
      : syncKind === 'syncing'
        ? CloudUpload
        : CloudOff;

  const groups = useMemo<ToolGroup[]>(() => {
    const businessItems: ToolEntry[] = [];
    if (perms.view_analytics) {
      businessItems.push({
        id: 'analytics',
        titleBn: 'ইনসাইটস ও লাভ-ক্ষতি',
        titleEn: 'Insights & Profit',
        subBn: 'গ্রোথ, জেলা রিটার্ন ও লাভ র‍্যাংকিং',
        subEn: 'Growth, returns & net profit',
        icon: BarChart3,
        iconFg: 'text-[#1877f2]',
        onClick: () => navigate('/analytics'),
      });
    }
    if (perms.view_analytics || perms.export_print_orders) {
      businessItems.push({
        id: 'monthly_closing',
        titleBn: 'মাসিক ক্লোজিং ও প্রিন্ট রিপোর্ট',
        titleEn: 'Monthly Closing Pack',
        subBn: 'ইনভেন্টরি, স্টাফ, জেলা ও তুলনা A4',
        subEn: 'Inventory, staff, district & MoM A4',
        icon: FileSpreadsheet,
        iconFg: 'text-emerald-700 dark:text-emerald-300',
        onClick: () => navigate('/analytics?action=monthly-closing'),
      });
    }
    businessItems.push(
      {
        id: 'customers',
        titleBn: 'কাস্টমার সিআরএম',
        titleEn: 'Customer CRM',
        subBn: 'VIP, নোট/ট্যাগ ও নিষ্ক্রিয় ক্রেতা',
        subEn: 'VIP, notes & inactive buyers',
        icon: Users,
        iconFg: 'text-emerald-600 dark:text-emerald-400',
        onClick: () => navigate('/customers'),
      },
      {
        id: 'notepad',
        titleBn: 'দৈনন্দিন নোটপ্যাড',
        titleEn: 'Daily Notepad',
        subBn: 'অর্ডার ফর্ম পেস্ট ও টিম নোট',
        subEn: 'Paste order forms & notes',
        icon: NotebookPen,
        iconFg: 'text-orange-600 dark:text-orange-400',
        onClick: () => navigate('/messages?tab=notepad'),
      },
    );

    const orderItems: ToolEntry[] = [];
    if (perms.create_orders) {
      orderItems.push({
        id: 'new_order',
        titleBn: 'নতুন অর্ডার',
        titleEn: 'Create Order',
        subBn: 'দ্রুত এন্ট্রি ও ডুপ্লিকেট সতর্কতা',
        subEn: 'Fast entry & duplicate check',
        icon: Plus,
        iconFg: 'text-sky-600 dark:text-sky-400',
        onClick: () => navigate('/new'),
      });
    }
    orderItems.push({
      id: 'orders',
      titleBn: 'সব অর্ডার',
      titleEn: 'All Orders',
      subBn: 'স্ট্যাটাস, কুরিয়ার ও ট্র্যাকিং',
      subEn: 'Status & courier tracking',
      icon: ShoppingBag,
      iconFg: 'text-violet-600 dark:text-violet-400',
      onClick: () => navigate('/orders'),
    });
    if (perms.export_print_orders) {
      orderItems.push({
        id: 'export',
        titleBn: 'প্রিন্ট ও CSV এক্সপোর্ট',
        titleEn: 'Print & Export',
        subBn: 'অর্ডার শিট প্রিন্ট ও ডাউনলোড',
        subEn: 'Bulk print sheets & CSV',
        icon: FileSpreadsheet,
        iconFg: 'text-teal-600 dark:text-teal-400',
        onClick: () => navigate('/orders?action=print'),
      });
    }

    const studioItems: ToolEntry[] = [
      {
        id: 'photo_studio',
        titleBn: 'ফটো স্টুডিও',
        titleEn: 'Photo Studio',
        subBn: 'ডিজাইন, প্রাইস ব্যাজ ও টিম টেমপ্লেট',
        subEn: 'Design, badges & team templates',
        icon: Wand2,
        iconFg: 'text-[#9A6B1F] dark:text-[#E8C27A]',
        onClick: () => {
          setStudioLaunchPayload({ returnTo: '/more' });
          navigate('/studio');
        },
      },
      {
        id: 'ai_cleaner',
        titleBn: 'ব্যাচ AI ক্লিনার ও ওয়াটারমার্ক',
        titleEn: 'Batch AI Cleaner & Watermark',
        subBn: 'একাধিক ছবি পরিষ্কার ও ব্র্যান্ড স্ট্যাম্প',
        subEn: 'Batch strip & stamp photos',
        icon: ShieldCheck,
        iconFg: 'text-emerald-700 dark:text-emerald-300',
        onClick: () => navigate('/ai-cleaner'),
      },
      {
        id: 'bg_remove',
        titleBn: 'ব্যাকগ্রাউন্ড রিমুভ',
        titleEn: 'BG Remove',
        subBn: 'স্বচ্ছ PNG ও সাদা ব্যাকগ্রাউন্ড',
        subEn: 'Instant transparent cutout',
        icon: Scissors,
        iconFg: 'text-cyan-700 dark:text-cyan-300',
        onClick: () => navigate('/bg-remove'),
      },
      {
        id: 'catalog',
        titleBn: 'প্রোডাক্ট কার্ড মেকার',
        titleEn: 'Product Cards',
        subBn: 'স্টুডিওতে HD ক্যাটালগ এক্সপোর্ট',
        subEn: 'HD product cards in Studio',
        icon: TableProperties,
        iconFg: 'text-indigo-600 dark:text-indigo-400',
        onClick: () => {
          setStudioLaunchPayload({ startBlank: true, openProducts: true, returnTo: '/more' });
          navigate('/studio');
        },
      },
    ];

    const supportItems: ToolEntry[] = [
      {
        id: 'feedback',
        titleBn: 'অভিযোগ ও পরামর্শ',
        titleEn: 'Feedback & Bugs',
        subBn: 'বাগ রিপোর্ট বা উন্নতির প্রস্তাব',
        subEn: 'Report issues or feature ideas',
        icon: MessageSquareWarning,
        iconFg: 'text-rose-600 dark:text-rose-400',
        onClick: () => setFeedbackOpen(true),
      },
    ];

    return [
      { id: 'business', headingBn: 'ব্যবসা ও কাস্টমার', headingEn: 'Business & Customers', items: businessItems },
      { id: 'orders', headingBn: 'অর্ডার ও প্রিন্ট', headingEn: 'Orders & Dispatch', items: orderItems },
      { id: 'studio', headingBn: 'ফটো ও AI স্টুডিও', headingEn: 'Photo & AI Studio', items: studioItems },
      { id: 'support', headingBn: 'সাপোর্ট ও মতামত', headingEn: 'Support', items: supportItems },
    ];
  }, [
    navigate,
    perms.create_orders,
    perms.export_print_orders,
    perms.view_analytics,
  ]);

  const toolsSection = (
    <div className="space-y-4">
      {/* Compact Cloud Sync Status Row */}
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          setSyncOpen(true);
        }}
        className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-2xl px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer hover:border-[var(--border-strong)] transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <SyncIcon
            className={`w-5 h-5 shrink-0 ${
              sync.pendingCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : sync.online
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-[var(--text-soft)]'
            }`}
          />
          <div className="text-left min-w-0">
            <div className="text-[13px] font-extrabold text-[var(--text)] truncate">
              {isBn ? 'ক্লাউড সিঙ্ক ও অফলাইন কিউ' : 'Cloud Sync & Offline Queue'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
              {sync.pendingCount > 0
                ? isBn
                  ? `${sync.pendingCount}টি পরিবর্তন অপেক্ষমান · সিঙ্ক করতে ট্যাপ করুন`
                  : `${sync.pendingCount} pending · tap to sync`
                : sync.online
                  ? isBn
                    ? 'অনলাইন · সব ডেটা হালনাগাদ আছে'
                    : 'Online · all data up to date'
                  : isBn
                    ? 'অফলাইন মোড চালু'
                    : 'Offline mode active'}
            </div>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
      </button>

      {/* Clean Grouped Tool Lists */}
      {groups.map((group) => (
        <section key={group.id} className="space-y-1.5">
          <h2 className="px-1 text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
            {isBn ? group.headingBn : group.headingEn}
          </h2>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    item.onClick();
                  }}
                  className="w-full min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[var(--surface-2)]/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className={`w-5 h-5 shrink-0 ${item.iconFg}`} />
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-bold text-[var(--text)] truncate leading-snug">
                        {isBn ? item.titleBn : item.titleEn}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                        {isBn ? item.subBn : item.subEn}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );

  return (
    <>
      <React.Suspense
        fallback={
          <div className="space-y-4">
            {toolsSection}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl h-32 animate-pulse" />
          </div>
        }
      >
        <SettingsPage topSlot={toolsSection} />
      </React.Suspense>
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
                  {isBn ? 'অভিযোগ, বাগ রিপোর্ট ও পরামর্শ' : 'Feedback & Bug Reports'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackOpen(false)}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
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
