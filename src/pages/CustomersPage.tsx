import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Copy,
  Crown,
  Download,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Repeat,
  Save,
  Search,
  ShoppingBag,
  Sparkles,
  StickyNote,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAllCachedOrders, useOrdersInRange } from '@/hooks/useAppData';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import {
  buildCustomersCsv,
  buildCustomerProfiles,
  computeCrmSummary,
  filterAndSortCustomers,
  type CustomerProfile,
  type CustomerSegment,
  type CustomerSortBy,
} from '@/lib/customerCrm';
import {
  CUSTOMER_NOTES_EVENT,
  PRESET_CRM_TAGS,
  buildInactiveOfferMessage,
  getAllCustomerNotes,
  saveCustomerNote,
  type CustomerNoteRecord,
} from '@/lib/customerNotes';
import { fmtBDT, formatDateShort } from '@/lib/format';
import { triggerHaptic } from '@/lib/haptics';
import { copyTextNativeOrWeb } from '@/lib/native';
import {
  getCancelStageLabel,
  getOrderCancelStage,
  getOrderStatusLabel,
  getOrderStatusMeta,
} from '@/lib/orderStatus';
import { maskPhoneNumber } from '@/lib/permissions';
import { getTelHref, getWhatsAppBusinessHref } from '@/lib/phone';
import { SourceIcon } from '@/components/SourceBadge';
import { OrderDetailModal } from '@/components/OrderDetailModal';
import type { Order } from '@/types';

const PAGE_BATCH = 40;

const SEGMENT_META: Record<
  CustomerSegment,
  {
    bn: string;
    en: string;
    badgeClass: string;
    avatarClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  vip: {
    bn: 'VIP',
    en: 'VIP',
    badgeClass:
      'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35',
    avatarClass:
      'bg-amber-500/14 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/30',
    icon: Crown,
  },
  repeat: {
    bn: 'রিপিট',
    en: 'Repeat',
    badgeClass:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    avatarClass:
      'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/30',
    icon: Repeat,
  },
  new: {
    bn: 'নতুন',
    en: 'New',
    badgeClass:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
    avatarClass:
      'bg-sky-500/14 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25',
    icon: Sparkles,
  },
  risky: {
    bn: 'ঝুঁকিপূর্ণ',
    en: 'Risky',
    badgeClass:
      'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    avatarClass:
      'bg-rose-500/14 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-500/30',
    icon: AlertTriangle,
  },
};

function getInitials(name: string): string {
  const clean = (name || '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export default function CustomersPage() {
  const navigate = useNavigate();
  const { lang } = useI18n();
  const isBn = lang === 'bn';
  const { perms } = usePermissions();
  const { showToast } = useToast();

  const cachedOrders = useAllCachedOrders();
  const { data: fullOrders, isLoading: fullLoading } = useOrdersInRange(null, null);

  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<'all' | CustomerSegment | 'inactive_30_60'>('all');
  const [sortBy, setSortBy] = useState<CustomerSortBy>('spent');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_BATCH);
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [notesMap, setNotesMap] = useState<Record<string, CustomerNoteRecord>>(() =>
    getAllCustomerNotes(),
  );
  const [draftNote, setDraftNote] = useState('');
  const [draftTags, setDraftTags] = useState<string[]>([]);

  useEffect(() => {
    const syncNotes = () => setNotesMap(getAllCustomerNotes());
    window.addEventListener(CUSTOMER_NOTES_EVENT, syncNotes);
    return () => window.removeEventListener(CUSTOMER_NOTES_EVENT, syncNotes);
  }, []);

  useEffect(() => {
    if (!selectedCustomerKey) {
      setDraftNote('');
      setDraftTags([]);
      return;
    }
    const existing = notesMap[selectedCustomerKey];
    setDraftNote(existing?.note || '');
    setDraftTags(existing?.tags || []);
  }, [notesMap, selectedCustomerKey]);

  const allOrders = useMemo(() => {
    const map = new Map<string, Order>();
    for (const o of cachedOrders) {
      if (o?.id && !o.deleted_at) map.set(o.id, o);
    }
    if (Array.isArray(fullOrders)) {
      for (const o of fullOrders) {
        if (o?.id && !o.deleted_at) map.set(o.id, o);
      }
    }
    return Array.from(map.values());
  }, [cachedOrders, fullOrders]);

  const customers = useMemo(() => buildCustomerProfiles(allOrders), [allOrders]);
  const summary = useMemo(() => computeCrmSummary(customers), [customers]);

  const inactiveCount = useMemo(
    () =>
      customers.filter(
        (c) =>
          c.segment !== 'risky' &&
          c.daysSinceLastOrder >= 30 &&
          c.daysSinceLastOrder <= 90,
      ).length,
    [customers],
  );

  const filtered = useMemo(() => {
    if (segment === 'inactive_30_60') {
      const base = filterAndSortCustomers(customers, { search, segment: 'all', sortBy });
      return base
        .filter(
          (c) =>
            c.segment !== 'risky' &&
            c.daysSinceLastOrder >= 30 &&
            c.daysSinceLastOrder <= 90,
        )
        .sort((a, b) => b.daysSinceLastOrder - a.daysSinceLastOrder);
    }
    return filterAndSortCustomers(customers, { search, segment, sortBy });
  }, [customers, search, segment, sortBy]);

  const displayed = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit],
  );

  const selectedCustomer: CustomerProfile | null = useMemo(() => {
    if (!selectedCustomerKey) return null;
    return customers.find((c) => c.key === selectedCustomerKey) || null;
  }, [customers, selectedCustomerKey]);

  const displayPhone = (raw: string) =>
    perms.view_customer_phone ? raw : maskPhoneNumber(raw);

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/more');
  };

  const handleSegmentPick = (next: 'all' | CustomerSegment | 'inactive_30_60') => {
    setSegment(next);
    setVisibleLimit(PAGE_BATCH);
    triggerHaptic('light');
  };

  const handleToggleDraftTag = (label: string) => {
    setDraftTags((prev) =>
      prev.includes(label) ? prev.filter((t) => t !== label) : [...prev, label],
    );
    triggerHaptic('light');
  };

  const handleSaveNote = () => {
    if (!selectedCustomer) return;
    const saved = saveCustomerNote(selectedCustomer.key, {
      note: draftNote,
      tags: draftTags,
    });
    setNotesMap(getAllCustomerNotes());
    triggerHaptic('success');
    showToast(
      saved
        ? isBn ? 'নোট ও ট্যাগ সংরক্ষিত হয়েছে ✓' : 'Note & tags saved ✓'
        : isBn ? 'নোট মুছে ফেলা হয়েছে' : 'Note cleared',
    );
  };

  const getOfferWhatsAppUrl = (c: CustomerProfile) => {
    const base = getWhatsAppBusinessHref(c.phone);
    if (!base) return '';
    const msg = encodeURIComponent(
      buildInactiveOfferMessage(c.name, c.daysSinceLastOrder, isBn ? 'bn' : 'en'),
    );
    return `${base}${base.includes('?') ? '&' : '?'}text=${msg}`;
  };

  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const csv = buildCustomersCsv(filtered, displayPhone);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sheveils-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    triggerHaptic('success');
    showToast(isBn ? 'কাস্টমার CSV ডাউনলোড হয়েছে ✓' : 'Customer CSV exported ✓');
  };

  const handleCopyInfo = async (text: string, label: string) => {
    await copyTextNativeOrWeb(text);
    triggerHaptic('light');
    showToast(isBn ? `${label} কপি হয়েছে` : `${label} copied`);
  };

  const handleNewOrderForCustomer = (c: CustomerProfile) => {
    const rawOrderText = [c.name, c.phone, c.address].filter(Boolean).join('\n');
    setSelectedCustomerKey(null);
    navigate('/new', { state: { rawOrderText } });
  };

  const segmentChips: Array<{
    id: 'all' | CustomerSegment | 'inactive_30_60';
    label: string;
    count: number;
  }> = [
    { id: 'all', label: isBn ? 'সব' : 'All', count: summary.totalCustomers },
    { id: 'vip', label: 'VIP', count: summary.vipCount },
    { id: 'repeat', label: isBn ? 'রিপিট' : 'Repeat', count: summary.repeatCount },
    { id: 'inactive_30_60', label: isBn ? '৩০–৯০ দিন নিষ্ক্রিয়' : 'Inactive 30–90d', count: inactiveCount },
    { id: 'new', label: isBn ? 'নতুন' : 'New', count: summary.newCount },
    { id: 'risky', label: isBn ? 'ঝুঁকিপূর্ণ' : 'Risky', count: summary.riskyCount },
  ];

  const isInitialLoading = fullLoading && customers.length === 0;

  return (
    <div className="min-h-screen bg-[var(--bg-color)] text-[var(--text)] flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-[var(--surface)] border-b border-[var(--border)] px-3 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label={isBn ? 'ফিরে যান' : 'Back'}
              className="w-9 h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center text-[var(--text)] cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[15.5px] font-extrabold flex items-center gap-1.5 truncate">
                <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{isBn ? 'কাস্টমার সিআরএম' : 'Customer CRM'}</span>
              </h1>
              <p className="text-[11px] text-[var(--text-soft)] truncate tabular-nums">
                {isBn
                  ? `মোট ${summary.totalCustomers} জন কাস্টমার · রিপিট রেট ${summary.repeatRate}%`
                  : `${summary.totalCustomers} customers · ${summary.repeatRate}% repeat rate`}
              </p>
            </div>
          </div>

          {perms.export_print_orders && filtered.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[11.5px] font-bold text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[var(--primary)]" />
              <span>CSV</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-4 py-3.5 space-y-3 pb-10">
        {/* Compact Interactive KPI Summary */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => handleSegmentPick('all')}
            className={`glass-card rounded-2xl p-3 text-left cursor-pointer border transition-colors ${
              segment === 'all' ? 'border-[var(--primary)] ring-1 ring-[var(--primary)]/20' : 'border-[var(--border)] hover:border-[var(--border-strong)]'
            }`}
          >
            <div className="text-[10.5px] font-semibold text-[var(--text-soft)]">
              {isBn ? 'মোট কাস্টমার' : 'Total Buyers'}
            </div>
            <div className="text-[20px] font-extrabold mt-0.5 tabular-nums leading-tight">
              {summary.totalCustomers}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] tabular-nums truncate mt-0.5">
              LTV {fmtBDT(summary.totalLtv)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSegmentPick('vip')}
            className={`glass-card rounded-2xl p-3 text-left cursor-pointer border ${
              segment === 'vip' ? 'border-amber-500' : 'border-[var(--border)]'
            }`}
          >
            <div className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
              <Crown className="w-3 h-3" />
              <span>VIP</span>
            </div>
            <div className="text-[19px] font-extrabold mt-0.5 tabular-nums text-amber-700 dark:text-amber-300">
              {summary.vipCount}
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {isBn ? 'সেরা ক্রেতা' : 'Top loyal'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSegmentPick('repeat')}
            className={`glass-card rounded-2xl p-3 text-left cursor-pointer border ${
              segment === 'repeat' ? 'border-emerald-500' : 'border-[var(--border)]'
            }`}
          >
            <div className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
              <Repeat className="w-3 h-3" />
              <span>{isBn ? 'রিপিট' : 'Repeat'}</span>
            </div>
            <div className="text-[19px] font-extrabold mt-0.5 tabular-nums text-emerald-700 dark:text-emerald-300">
              {summary.repeatCount}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
              {summary.repeatRate}% {isBn ? 'ফিরে এসেছে' : 'returning'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSegmentPick('risky')}
            className={`glass-card rounded-2xl p-3 text-left cursor-pointer border ${
              segment === 'risky' ? 'border-rose-500' : 'border-[var(--border)]'
            }`}
          >
            <div className="text-[10.5px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              <span>{isBn ? 'ঝুঁকিপূর্ণ' : 'Risky'}</span>
            </div>
            <div className="text-[19px] font-extrabold mt-0.5 tabular-nums text-rose-700 dark:text-rose-300">
              {summary.riskyCount}
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {isBn ? 'বেশি ক্যানসেল' : 'High cancel'}
            </div>
          </button>
        </section>

        {/* Search + Sort Bar */}
        <section className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(PAGE_BATCH);
              }}
              placeholder={
                isBn
                  ? 'নাম, ফোন (০১...), জেলা বা ঠিকানা খুঁজুন'
                  : 'Search name, phone, district or address'
              }
              className="w-full h-11 pl-10 pr-9 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[13.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--primary)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setVisibleLimit(PAGE_BATCH);
                }}
                aria-label={isBn ? 'মুছুন' : 'Clear'}
                className="w-7 h-7 rounded-lg absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--surface-2)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as CustomerSortBy)}
            aria-label={isBn ? 'সাজান' : 'Sort'}
            className="h-11 px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[12.5px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--primary)] shrink-0 cursor-pointer"
          >
            <option value="spent">{isBn ? 'সাজান: মোট কেনাকাটা' : 'Sort: Total Spent'}</option>
            <option value="orders">{isBn ? 'সাজান: অর্ডার সংখ্যা' : 'Sort: Orders'}</option>
            <option value="recent">{isBn ? 'সাজান: সাম্প্রতিক' : 'Sort: Recent'}</option>
            <option value="cancel_rate">{isBn ? 'সাজান: ক্যানসেল হার' : 'Sort: Cancel Rate'}</option>
          </select>
        </section>

        {/* Segment Filter Pills */}
        <section className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {segmentChips.map((chip) => {
            const active = segment === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => handleSegmentPick(chip.id)}
                className={`h-8 px-3 rounded-full border text-[11.5px] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--primary)] border-[var(--primary)] text-white'
                    : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-soft)]'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`text-[10px] tabular-nums ${
                    active ? 'text-white/90' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {chip.count}
                </span>
              </button>
            );
          })}
        </section>

        {/* Customer List */}
        {isInitialLoading ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="glass-card rounded-2xl h-28 animate-pulse" />
            ))}
          </div>
        ) : displayed.length === 0 ? (
          <div className="glass-card rounded-2xl p-8 text-center space-y-2">
            <Users className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-70" />
            <div className="text-[14px] font-bold">
              {isBn ? 'কোনো কাস্টমার পাওয়া যায়নি' : 'No customers found'}
            </div>
            <p className="text-[12px] text-[var(--text-soft)]">
              {search
                ? isBn
                  ? 'অন্য নাম, ফোন নম্বর বা জেলা দিয়ে খুঁজুন।'
                  : 'Try searching by another name, phone, or district.'
                : isBn
                  ? 'অর্ডার এন্ট্রি হলে কাস্টমার তালিকা এখানে স্বয়ংক্রিয়ভাবে তৈরি হবে।'
                  : 'Customer profiles appear automatically as orders are created.'}
            </p>
          </div>
        ) : (
          <section className="space-y-2.5">
            <div className="px-1 text-[11px] font-semibold text-[var(--text-soft)] tabular-nums">
              {isBn
                ? `${filtered.length} জন কাস্টমার দেখানো হচ্ছে (${displayed.length} লোড করা)`
                : `Showing ${displayed.length} of ${filtered.length} customers`}
            </div>

            {displayed.map((c) => {
              const meta = SEGMENT_META[c.segment];
              const SegIcon = meta.icon;
              const waHref = perms.view_customer_phone
                ? getWhatsAppBusinessHref(c.phone)
                : '';
              const telHref = perms.view_customer_phone ? getTelHref(c.phone) : '';
              const rateVal = c.successRate;

              return (
                <article
                  key={c.key}
                  onClick={() => {
                    setSelectedCustomerKey(c.key);
                    triggerHaptic('light');
                  }}
                  className="glass-card rounded-2xl p-3.5 sm:p-4 border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors cursor-pointer space-y-3"
                >
                  {/* Top Row: Avatar, Identity, Lifetime Value */}
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center text-[13.5px] font-extrabold shrink-0 ${meta.avatarClass}`}
                    >
                      {getInitials(c.name)}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h3 className="text-[14.5px] font-extrabold text-[var(--text)] truncate leading-snug">
                          {c.name}
                        </h3>
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold inline-flex items-center gap-1 shrink-0 ${meta.badgeClass}`}
                        >
                          <SegIcon className="w-2.5 h-2.5 shrink-0" />
                          <span>{isBn ? meta.bn : meta.en}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 mt-1 text-[11.5px] text-[var(--text-soft)] min-w-0">
                        <span className="tabular-nums font-semibold shrink-0">
                          {c.phone ? displayPhone(c.phone) : '—'}
                        </span>
                        {(c.districtBn || c.district) && (
                          <>
                            <span className="text-[var(--text-muted)] opacity-60 shrink-0">·</span>
                            <span className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)] truncate">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                {isBn ? c.districtBn || c.district : c.district || c.districtBn}
                              </span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0 pl-1">
                      <div className="text-[15px] font-extrabold tabular-nums text-[var(--text)] leading-tight">
                        {fmtBDT(c.totalSpent)}
                      </div>
                      <div className="text-[10.5px] font-medium text-[var(--text-muted)] tabular-nums mt-0.5">
                        {c.totalOrders} {isBn ? 'অর্ডার' : c.totalOrders === 1 ? 'order' : 'orders'}
                      </div>
                    </div>
                  </div>

                  {/* Mini 3-Column Metrics Strip */}
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--surface-2)]/65 border border-[var(--border-subtle)] px-3 py-2 tabular-nums">
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-semibold text-[var(--text-muted)] leading-none">
                        {isBn ? 'ডেলিভারড' : 'Delivered'}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="text-[12.5px] font-extrabold text-emerald-700 dark:text-emerald-300 leading-none">
                          {c.deliveredOrders}
                        </span>
                        {c.activeOrders > 0 && (
                          <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 leading-none">
                            +{c.activeOrders} {isBn ? 'চল.' : 'act'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="text-[9.5px] font-semibold text-[var(--text-muted)] leading-none">
                        {isBn ? 'ক্যানসেল' : 'Cancels'}
                      </div>
                      {c.preCourierCancels > 0 || c.postCourierCancels > 0 ? (
                        <div className="flex items-center gap-1.5 mt-1 text-[11px] font-extrabold leading-none flex-wrap">
                          {c.preCourierCancels > 0 && (
                            <span className="text-rose-600 dark:text-rose-400">
                              {isBn ? 'আগে' : 'Pre'} {c.preCourierCancels}
                            </span>
                          )}
                          {c.postCourierCancels > 0 && (
                            <span className="text-orange-600 dark:text-orange-400">
                              {isBn ? 'পরে' : 'Post'} {c.postCourierCancels}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="text-[11.5px] font-bold text-[var(--text-soft)] mt-1 leading-none">
                          {isBn ? '০টি' : 'None'}
                        </div>
                      )}
                    </div>

                    <div className="text-right min-w-0">
                      <div className="text-[9.5px] font-semibold text-[var(--text-muted)] leading-none">
                        {isBn ? 'সর্বশেষ' : 'Last Order'}
                      </div>
                      <div className="text-[11.5px] font-bold text-[var(--text)] mt-1 leading-none truncate">
                        {c.lastOrderAt ? formatDateShort(c.lastOrderAt, lang) : '—'}
                      </div>
                    </div>
                  </div>

                  {/* Success Rate Bar */}
                  {rateVal !== null && (
                    <div className="flex items-center gap-2.5 px-0.5">
                      <span className="text-[10px] font-semibold text-[var(--text-muted)] shrink-0">
                        {isBn ? 'সাফল্য' : 'Success'}
                      </span>
                      <div className="flex-1 h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            rateVal >= 75
                              ? 'bg-emerald-500'
                              : rateVal >= 50
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                          }`}
                          style={{ width: `${Math.max(4, rateVal)}%` }}
                        />
                      </div>
                      <span
                        className={`text-[10.5px] font-extrabold tabular-nums w-9 text-right shrink-0 ${
                          rateVal >= 75
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : rateVal >= 50
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {rateVal}%
                      </span>
                    </div>
                  )}

                  {/* Saved Private Note / Tags Preview */}
                  {notesMap[c.key] && (notesMap[c.key].tags.length > 0 || notesMap[c.key].note) && (
                    <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1 text-[11px]">
                      {notesMap[c.key].tags.length > 0 && (
                        <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-rose-700 dark:text-rose-300 font-bold">
                          {notesMap[c.key].tags.map((tg, i) => (
                            <span key={tg}>
                              {i > 0 && <span className="text-[var(--text-muted)] mr-2 font-normal">·</span>}
                              {tg}
                            </span>
                          ))}
                        </div>
                      )}
                      {notesMap[c.key].note && (
                        <p className="text-[var(--text-soft)] line-clamp-1 flex items-center gap-1">
                          <StickyNote className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="truncate">{notesMap[c.key].note}</span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Quick Actions Footer */}
                  <div
                    className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-subtle)]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {c.sources.slice(0, 3).map((src) => (
                        <span
                          key={src}
                          className="w-6 h-6 rounded-lg bg-[var(--surface-2)]/80 border border-[var(--border-subtle)] inline-flex items-center justify-center shrink-0"
                        >
                          <SourceIcon source={src} className="w-3.5 h-3.5" />
                        </span>
                      ))}
                      {segment === 'inactive_30_60' && (
                        <span className="text-[10.5px] font-bold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 tabular-nums ml-1">
                          <Clock className="w-3 h-3" />
                          {isBn ? `${c.daysSinceLastOrder} দিন` : `${c.daysSinceLastOrder}d`}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {telHref && (
                        <a
                          href={telHref}
                          className="h-8 px-3 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] font-bold inline-flex items-center gap-1 text-[var(--text)] hover:border-[var(--border-strong)]"
                        >
                          <Phone className="w-3 h-3 text-[var(--primary)]" />
                          <span>{isBn ? 'কল' : 'Call'}</span>
                        </a>
                      )}
                      {waHref && (
                        <a
                          href={segment === 'inactive_30_60' ? getOfferWhatsAppUrl(c) : waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-3 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-[11px] font-bold inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/18"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>
                            {segment === 'inactive_30_60'
                              ? isBn ? 'অফার পাঠান' : 'Send Offer'
                              : 'WA'}
                          </span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedCustomerKey(c.key)}
                        className="h-8 px-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--text)] hover:border-[var(--border-strong)] cursor-pointer"
                      >
                        {isBn ? 'ইতিহাস' : 'History'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}

            {filtered.length > displayed.length && (
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + PAGE_BATCH)}
                className="w-full h-11 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[12.5px] font-bold text-[var(--primary)] cursor-pointer"
              >
                {isBn
                  ? `আরও দেখুন (${filtered.length - displayed.length} বাকি)`
                  : `Load more (${filtered.length - displayed.length} remaining)`}
              </button>
            )}
          </section>
        )}
      </main>

      {/* Customer Profile Detail Modal */}
      {selectedCustomer && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedCustomerKey(null)}
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[88dvh] flex flex-col bg-[var(--bg-color)] border border-[var(--border)] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
          >
            {/* Modal Header */}
            <div className="px-4 py-3.5 bg-[var(--surface)] border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center text-[13.5px] font-extrabold shrink-0 ${SEGMENT_META[selectedCustomer.segment].avatarClass}`}
                >
                  {getInitials(selectedCustomer.name)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h2 className="text-[15.5px] font-extrabold truncate">
                      {selectedCustomer.name}
                    </h2>
                    <span
                      className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold shrink-0 ${SEGMENT_META[selectedCustomer.segment].badgeClass}`}
                    >
                      {isBn
                        ? SEGMENT_META[selectedCustomer.segment].bn
                        : SEGMENT_META[selectedCustomer.segment].en}
                    </span>
                  </div>
                  <div className="text-[12px] text-[var(--text-soft)] mt-0.5 tabular-nums font-medium">
                    {selectedCustomer.phone ? displayPhone(selectedCustomer.phone) : '—'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomerKey(null)}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-soft)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
              {/* Address & Dates */}
              {selectedCustomer.address && (
                <div className="glass-card rounded-2xl p-3 text-[12px] text-[var(--text-soft)] space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex items-start gap-1.5 min-w-0">
                      <MapPin className="w-3.5 h-3.5 mt-0.5 text-[var(--primary)] shrink-0" />
                      <span className="break-words">{selectedCustomer.address}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyInfo(
                          selectedCustomer.address,
                          isBn ? 'ঠিকানা' : 'Address',
                        )
                      }
                      className="p-1.5 rounded-lg bg-[var(--surface-2)] text-[var(--text-muted)] cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] pl-5 tabular-nums">
                    {isBn ? 'প্রথম অর্ডার:' : 'First:'}{' '}
                    {formatDateShort(selectedCustomer.firstOrderAt, lang)} ·{' '}
                    {isBn ? 'সর্বশেষ:' : 'Last:'}{' '}
                    {formatDateShort(selectedCustomer.lastOrderAt, lang)}
                  </div>
                </div>
              )}

              {/* Metrics Grid */}
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="glass-card rounded-xl p-2.5 text-center">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {isBn ? 'মোট অর্ডার' : 'Orders'}
                  </div>
                  <div className="text-[16px] font-extrabold">
                    {selectedCustomer.totalOrders}
                  </div>
                </div>
                <div className="glass-card rounded-xl p-2.5 text-center">
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                    {isBn ? 'ডেলিভারড' : 'Delivered'}
                  </div>
                  <div className="text-[16px] font-extrabold text-emerald-700 dark:text-emerald-300">
                    {selectedCustomer.deliveredOrders}
                  </div>
                </div>
                <div className="glass-card rounded-xl p-2.5 text-center">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {isBn ? 'মোট খরচ (LTV)' : 'Total Spent'}
                  </div>
                  <div className="text-[14.5px] font-extrabold">
                    {fmtBDT(selectedCustomer.totalSpent)}
                  </div>
                </div>
                <div className="glass-card rounded-xl p-2.5 text-center">
                  <div className="text-[10px] text-rose-600 dark:text-rose-400">
                    {isBn ? 'আগে ক্যানসেল' : 'Pre-Cancel'}
                  </div>
                  <div className="text-[15px] font-extrabold text-rose-600 dark:text-rose-400">
                    {selectedCustomer.preCourierCancels}
                  </div>
                </div>
                <div className="glass-card rounded-xl p-2.5 text-center">
                  <div className="text-[10px] text-orange-600 dark:text-orange-400">
                    {isBn ? 'পরে ক্যানসেল' : 'Post-Cancel'}
                  </div>
                  <div className="text-[15px] font-extrabold text-orange-600 dark:text-orange-400">
                    {selectedCustomer.postCourierCancels}
                  </div>
                </div>
                <div className="glass-card rounded-xl p-2.5 text-center">
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {isBn ? 'মোট বাকি' : 'Due'}
                  </div>
                  <div className="text-[14.5px] font-extrabold">
                    {fmtBDT(selectedCustomer.totalDue)}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {perms.view_customer_phone && selectedCustomer.phone && (
                  <>
                    <a
                      href={getTelHref(selectedCustomer.phone)}
                      className="h-9 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 text-[var(--text)]"
                    >
                      <Phone className="w-3.5 h-3.5 text-[var(--primary)]" />
                      <span>{isBn ? 'কল' : 'Call'}</span>
                    </a>
                    <a
                      href={getWhatsAppBusinessHref(selectedCustomer.phone)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 rounded-xl bg-emerald-600 text-white text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyInfo(
                          selectedCustomer.phone,
                          isBn ? 'ফোন নম্বর' : 'Phone',
                        )
                      }
                      className="h-9 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      <span>{isBn ? 'কপি' : 'Copy'}</span>
                    </button>
                  </>
                )}
                {perms.create_orders && (
                  <button
                    type="button"
                    onClick={() => handleNewOrderForCustomer(selectedCustomer)}
                    className="h-9 rounded-xl bg-[var(--primary)] text-white text-[11.5px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isBn ? 'নতুন অর্ডার' : 'New Order'}</span>
                  </button>
                )}
              </div>

              {/* Private CRM Note & Quick Tags */}
              <div className="glass-card rounded-2xl p-3 space-y-2.5 border border-[var(--border)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-extrabold text-[var(--text)] flex items-center gap-1.5">
                    <StickyNote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>{isBn ? 'প্রাইভেট নোট ও ট্যাগ' : 'Private Note & Tags'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveNote}
                    className="h-7 px-2.5 rounded-lg bg-[var(--primary)] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Save className="w-3 h-3" />
                    <span>{isBn ? 'সংরক্ষণ' : 'Save'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PRESET_CRM_TAGS.map((tag) => {
                    const label = isBn ? tag.bn : tag.en;
                    const active = draftTags.includes(label);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => handleToggleDraftTag(label)}
                        className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer transition-colors ${
                          active
                            ? tag.tone === 'danger'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : tag.tone === 'warn'
                                ? 'bg-amber-600 text-white border-amber-600'
                                : tag.tone === 'good'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-[var(--primary)] text-white border-[var(--primary)]'
                            : 'bg-[var(--surface-2)] text-[var(--text-soft)] border-[var(--border)]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <textarea
                  rows={2}
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder={
                    isBn
                      ? 'যেমন: অ্যাডভান্স ছাড়া পাঠাবেন না, বিকাল ৫টার পর কল করতে বলেছেন...'
                      : 'e.g. Require advance, prefers evening delivery...'
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[12px] text-[var(--text)] resize-none focus:outline-none focus:border-[var(--primary)]"
                />
                <p className="text-[10px] text-[var(--text-muted)]">
                  {isBn
                    ? 'এই নোট ও ট্যাগ নতুন অর্ডার এন্ট্রি করার সময় স্বয়ংক্রিয়ভাবে সতর্কতা হিসেবে দেখাবে।'
                    : 'Saved notes & tags appear automatically as warnings during New Order entry.'}
                </p>
              </div>

              {/* Order History */}
              <div className="space-y-2">
                <h3 className="text-[12px] font-extrabold text-[var(--text-soft)] flex items-center gap-1.5">
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>
                    {isBn
                      ? `অর্ডার ইতিহাস (${selectedCustomer.orders.length})`
                      : `Order History (${selectedCustomer.orders.length})`}
                  </span>
                </h3>

                {selectedCustomer.orders.map((ord) => {
                  const stMeta = getOrderStatusMeta(ord.status);
                  const cancelStage = getOrderCancelStage(ord);
                  return (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setActiveOrder(ord)}
                      className="w-full glass-card rounded-xl p-3 text-left border border-[var(--border)] hover:border-[var(--border-strong)] cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[12.5px] font-extrabold tabular-nums">
                            #{ord.order_no > 0 ? ord.order_no : '—'}
                          </span>
                          <SourceIcon source={ord.source} className="w-3.5 h-3.5" />
                          <span className="text-[10.5px] text-[var(--text-muted)] truncate">
                            {formatDateShort(ord.created_at, lang)}
                          </span>
                        </div>
                        <span className="text-[13px] font-extrabold tabular-nums shrink-0">
                          {fmtBDT(ord.total)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] text-[var(--text-soft)] truncate max-w-[60%]">
                          {(ord.items || []).map((i) => `${i.name} ×${i.qty}`).join(', ') || '—'}
                        </span>
                        <div className="flex items-center gap-1">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[9.5px] font-bold ${stMeta.pillClass}`}
                          >
                            {getOrderStatusLabel(ord.status, lang)}
                          </span>
                          {cancelStage && (
                            <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface-2)] text-[9px] font-bold text-[var(--text-soft)]">
                              {getCancelStageLabel(cancelStage, lang)}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Order Detail Modal */}
      {activeOrder && (
        <OrderDetailModal
          order={activeOrder}
          onClose={() => setActiveOrder(null)}
          onEdit={(order) => {
            setActiveOrder(null);
            setSelectedCustomerKey(null);
            navigate('/new', { state: { editOrder: order } });
          }}
        />
      )}
    </div>
  );
}
