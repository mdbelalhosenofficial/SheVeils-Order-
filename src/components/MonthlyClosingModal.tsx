import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  Download,
  FileText,
  Loader2,
  Printer,
  Square,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import { triggerHaptic } from '@/lib/haptics';
import { fetchAllOrdersForPrint } from '@/lib/exportData';
import { saveTextFileNativeOrWeb } from '@/lib/native';
import { getAllCustomerNotes } from '@/lib/customerNotes';
import {
  DEFAULT_CLOSING_SECTIONS,
  buildMonthlyClosingData,
  buildMonthlyClosingPrintHtml,
  getCurrentDhakaMonthKey,
  getMonthRangeDhaka,
  getPreviousMonthKey,
  type ClosingSections,
  type ComparisonValue,
} from '@/lib/monthlyClosingReport';
import NativePrintPreviewModal from '@/components/NativePrintPreviewModal';
import type { CompanySettings, Order, Product, ProductCost, StaffMember } from '@/types';

interface MonthlyClosingModalProps {
  open: boolean;
  onClose: () => void;
  company: CompanySettings;
  allOrders: Order[];
  products: Product[];
  productCosts: ProductCost[];
  staffList: StaffMember[];
  canViewAllOrders: boolean;
  canViewTeamSales: boolean;
  canViewProfit: boolean;
  maskPhone: boolean;
  currentUserId?: string;
}

function fmtMiniDelta(cmp: ComparisonValue, lowerIsBetter = false): { text: string; cls: string } {
  const d = Math.round(cmp.delta);
  if (d === 0 && (cmp.deltaPct === 0 || cmp.deltaPct === null)) {
    return { text: '0%', cls: 'text-[var(--text-soft)]' };
  }
  const good = lowerIsBetter ? d < 0 : d > 0;
  const pct = cmp.deltaPct !== null ? `${cmp.deltaPct > 0 ? '+' : ''}${cmp.deltaPct}%` : `${d > 0 ? '+' : ''}${d}`;
  return {
    text: `${d > 0 ? '▲' : '▼'} ${pct}`,
    cls: good ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
  };
}

export const MonthlyClosingModal: React.FC<MonthlyClosingModalProps> = ({
  open,
  onClose,
  company,
  allOrders,
  products,
  productCosts,
  staffList,
  canViewAllOrders,
  canViewTeamSales,
  canViewProfit,
  maskPhone,
  currentUserId,
}) => {
  const { lang, t } = useI18n();
  const isBn = lang === 'bn';
  const { showToast } = useToast();

  const currentMonthKey = useMemo(() => getCurrentDhakaMonthKey(), []);
  const lastMonthKey = useMemo(() => getPreviousMonthKey(currentMonthKey), [currentMonthKey]);

  const [monthKey, setMonthKey] = useState<string>(currentMonthKey);
  const [sections, setSections] = useState<ClosingSections>(DEFAULT_CLOSING_SECTIONS);
  const [separatePages, setSeparatePages] = useState<boolean>(true);
  const [focusedStaffId, setFocusedStaffId] = useState<string>('all');
  const [loadingRemote, setLoadingRemote] = useState<boolean>(false);
  const [remotePair, setRemotePair] = useState<{
    key: string;
    cur: Order[];
    prev: Order[];
    offlineFallback: boolean;
  } | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);

  const monthRange = useMemo(() => getMonthRangeDhaka(monthKey), [monthKey]);
  const prevMonthKey = useMemo(() => getPreviousMonthKey(monthKey), [monthKey]);
  const prevMonthRange = useMemo(() => getMonthRangeDhaka(prevMonthKey), [prevMonthKey]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingRemote(true);

    const load = async () => {
      try {
        const fetched = await fetchAllOrdersForPrint({
          dateFrom: prevMonthRange.startIso,
          dateTo: monthRange.endIso,
          canViewAllOrders,
          userId: currentUserId,
        });
        if (cancelled) return;
        const cur = fetched.filter((o) => {
          const ms = Date.parse(o.created_at);
          return Number.isFinite(ms) && ms >= monthRange.startMs && ms <= monthRange.endMs;
        });
        const prev = fetched.filter((o) => {
          const ms = Date.parse(o.created_at);
          return Number.isFinite(ms) && ms >= prevMonthRange.startMs && ms <= prevMonthRange.endMs;
        });
        setRemotePair({ key: monthKey, cur, prev, offlineFallback: false });
      } catch {
        if (cancelled) return;
        const cur = allOrders.filter((o) => {
          const ms = Date.parse(o.created_at);
          return Number.isFinite(ms) && ms >= monthRange.startMs && ms <= monthRange.endMs;
        });
        const prev = allOrders.filter((o) => {
          const ms = Date.parse(o.created_at);
          return Number.isFinite(ms) && ms >= prevMonthRange.startMs && ms <= prevMonthRange.endMs;
        });
        setRemotePair({ key: monthKey, cur, prev, offlineFallback: true });
      } finally {
        if (!cancelled) setLoadingRemote(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    monthKey,
    monthRange.startIso,
    monthRange.endIso,
    monthRange.startMs,
    monthRange.endMs,
    prevMonthRange.startIso,
    prevMonthRange.startMs,
    prevMonthRange.endMs,
    canViewAllOrders,
    currentUserId,
    allOrders,
  ]);

  const activeOrders = useMemo(() => {
    if (remotePair && remotePair.key === monthKey) {
      return { cur: remotePair.cur, prev: remotePair.prev, offline: remotePair.offlineFallback };
    }
    const cur = allOrders.filter((o) => {
      const ms = Date.parse(o.created_at);
      return Number.isFinite(ms) && ms >= monthRange.startMs && ms <= monthRange.endMs;
    });
    const prev = allOrders.filter((o) => {
      const ms = Date.parse(o.created_at);
      return Number.isFinite(ms) && ms >= prevMonthRange.startMs && ms <= prevMonthRange.endMs;
    });
    return { cur, prev, offline: true };
  }, [remotePair, monthKey, allOrders, monthRange.startMs, monthRange.endMs, prevMonthRange.startMs, prevMonthRange.endMs]);

  const customerNotes = useMemo(() => (open ? getAllCustomerNotes() : {}), [open]);

  const closingData = useMemo(
    () =>
      buildMonthlyClosingData({
        monthKey,
        currentMonthOrders: activeOrders.cur,
        prevMonthOrders: activeOrders.prev,
        allOrdersForHistory: allOrders,
        products,
        productCosts,
        staffList,
        customerNotes,
        focusedStaffId: canViewTeamSales ? focusedStaffId : currentUserId || 'all',
        canViewProfit,
        canViewTeamSales,
        maskPhone,
        currentUserId,
      }),
    [
      monthKey,
      activeOrders.cur,
      activeOrders.prev,
      allOrders,
      products,
      productCosts,
      staffList,
      customerNotes,
      canViewTeamSales,
      focusedStaffId,
      currentUserId,
      canViewProfit,
      maskPhone,
    ],
  );

  const sectionItems: Array<{ key: keyof ClosingSections; bn: string; en: string; count?: number }> = [
    { key: 'summary', bn: 'সারসংক্ষেপ ও তুলনা', en: 'Summary & MoM' },
    { key: 'staff', bn: 'স্টাফ পারফরম্যান্স', en: 'Staff Sales', count: closingData.staffRows.length },
    { key: 'inventory', bn: 'ইনভেন্টরি ও স্টক শিট', en: 'Inventory Count', count: closingData.productRows.length },
    { key: 'districts', bn: 'জেলাভিত্তিক হিসাব', en: 'Districts', count: closingData.districtRows.length },
    { key: 'risky', bn: 'ঝুঁকিপূর্ণ কাস্টমার', en: 'Risky Watchlist', count: closingData.riskyCustomers.length },
    { key: 'customers', bn: 'মাসিক কাস্টমার তালিকা', en: 'Customer List', count: closingData.monthlyCustomers.length },
    { key: 'signatures', bn: 'স্বাক্ষর ও অনুমোদন ঘর', en: 'Signature Block' },
  ];

  const anySelected = Object.values(sections).some(Boolean);

  const generateHtml = () =>
    buildMonthlyClosingPrintHtml({
      data: closingData,
      company,
      lang,
      sections,
      separatePages,
    });

  const handleOpenPreview = () => {
    if (!anySelected) {
      showToast(isBn ? 'অন্তত একটি অংশ নির্বাচন করুন।' : 'Select at least one section.', {
        variant: 'info',
      });
      return;
    }
    triggerHaptic('light');
    setPreviewHtml(generateHtml());
  };

  const handleDownloadHtml = async (htmlOverride?: string) => {
    try {
      const html = htmlOverride || generateHtml();
      const staffSlug =
        focusedStaffId !== 'all' && closingData.focusedStaffName
          ? `_${closingData.focusedStaffName.replace(/\s+/g, '_')}`
          : '';
      const res = await saveTextFileNativeOrWeb({
        content: html,
        fileName: `sheveils_monthly_closing_${monthKey}${staffSlug}.html`,
        mimeType: 'text/html;charset=utf-8',
        shareTitle: isBn ? `মাসিক ক্লোজিং রিপোর্ট (${monthRange.labelBn})` : `Monthly Closing (${monthRange.labelEn})`,
      });
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? isBn
            ? 'রিপোর্ট শেয়ার/প্রিন্টের জন্য প্রস্তুত'
            : 'Report ready to share/print'
          : isBn
            ? 'HTML রিপোর্ট ডাউনলোড হয়েছে — ব্রাউজারে খুলে প্রিন্ট করুন।'
            : 'HTML report downloaded — open in browser to print.',
        { variant: 'success' },
      );
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    }
  };

  if (!open) return null;

  const s = closingData.summary;
  const revDiff = fmtMiniDelta(s.revenue);
  const ordDiff = fmtMiniDelta(s.orders);
  const delDiff = fmtMiniDelta({ ...s.deliveryRatePct, deltaPct: null });
  const canDiff = fmtMiniDelta(
    {
      current: s.cancelled.current + s.returned.current,
      previous: s.cancelled.previous + s.returned.previous,
      delta: s.cancelled.current + s.returned.current - (s.cancelled.previous + s.returned.previous),
      deltaPct:
        s.cancelled.previous + s.returned.previous > 0
          ? Math.round(
              ((s.cancelled.current + s.returned.current - (s.cancelled.previous + s.returned.previous)) /
                (s.cancelled.previous + s.returned.previous)) *
                100,
            )
          : null,
    },
    true,
  );

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3"
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
        <div
          className="w-full max-w-xl max-h-[90vh] glass-modal rounded-3xl p-4 flex flex-col gap-3 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[var(--text)] flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-[var(--primary)]" />
                <span>{isBn ? 'মাসিক ক্লোজিং ও প্রিন্ট রিপোর্ট' : 'Monthly Closing & Audit Report'}</span>
              </h3>
              <p className="text-[11px] text-[var(--text-soft)] mt-0.5">
                {isBn
                  ? `${monthRange.labelBn} বনাম ${prevMonthRange.labelBn} — ফটোকপি উপযোগী A4 প্যাক`
                  : `${monthRange.labelEn} vs ${prevMonthRange.labelEn} — Photocopy-ready A4 pack`}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] cursor-pointer tactile shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
            {/* Month Picker */}
            <div className="p-3 rounded-2xl glass-sub space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[var(--text)] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[var(--primary)]" />
                  <span>{isBn ? 'কোন মাসের রিপোর্ট?' : 'Select Month'}</span>
                </span>
                {loadingRemote ? (
                  <span className="text-[10px] font-semibold text-[var(--text-soft)] inline-flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {isBn ? 'পূর্ণ ডেটা লোড হচ্ছে...' : 'Loading full data...'}
                  </span>
                ) : activeOrders.offline ? (
                  <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    {isBn ? 'ক্যাশ ডেটা ব্যবহৃত' : 'Using cached data'}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMonthKey(currentMonthKey)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer tactile ${
                    monthKey === currentMonthKey
                      ? 'bg-[var(--primary)] text-white'
                      : 'bg-[var(--surface-solid)] text-[var(--text)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {isBn ? 'চলতি মাস' : 'This Month'}
                </button>
                <button
                  type="button"
                  onClick={() => setMonthKey(lastMonthKey)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer tactile ${
                    monthKey === lastMonthKey
                      ? 'bg-[var(--primary)] text-white'
                      : 'bg-[var(--surface-solid)] text-[var(--text)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {isBn ? 'গত মাস' : 'Last Month'}
                </button>
                <input
                  type="month"
                  value={monthKey}
                  onChange={(e) => {
                    if (e.target.value) setMonthKey(e.target.value);
                  }}
                  className="ml-auto h-8 px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[11px] font-bold text-[var(--text)] outline-none"
                />
              </div>
            </div>

            {/* Live MoM Summary Preview */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-2xl glass-sub text-center">
                <div className="text-[10px] font-semibold text-[var(--text-soft)]">
                  {isBn ? 'মোট বিক্রি' : 'Revenue'}
                </div>
                <div className="text-xs font-extrabold text-[var(--text)] num mt-0.5">
                  ৳{Math.round(s.revenue.current).toLocaleString('en-IN')}
                </div>
                <div className={`text-[10px] font-bold num mt-0.5 ${revDiff.cls}`}>{revDiff.text}</div>
              </div>
              <div className="p-2.5 rounded-2xl glass-sub text-center">
                <div className="text-[10px] font-semibold text-[var(--text-soft)]">
                  {isBn ? 'অর্ডার সংখ্যা' : 'Orders'}
                </div>
                <div className="text-xs font-extrabold text-[var(--text)] num mt-0.5">
                  {s.orders.current}
                </div>
                <div className={`text-[10px] font-bold num mt-0.5 ${ordDiff.cls}`}>{ordDiff.text}</div>
              </div>
              <div className="p-2.5 rounded-2xl glass-sub text-center">
                <div className="text-[10px] font-semibold text-[var(--text-soft)]">
                  {isBn ? 'ডেলিভারি রেট' : 'Delivery %'}
                </div>
                <div className="text-xs font-extrabold text-[var(--text)] num mt-0.5">
                  {s.deliveryRatePct.current}%
                </div>
                <div className={`text-[10px] font-bold num mt-0.5 ${delDiff.cls}`}>
                  {s.deliveryRatePct.delta > 0 ? `+${s.deliveryRatePct.delta}` : s.deliveryRatePct.delta}% pt
                </div>
              </div>
              <div className="p-2.5 rounded-2xl glass-sub text-center">
                <div className="text-[10px] font-semibold text-[var(--text-soft)]">
                  {isBn ? 'ক্যান./রিটার্ন' : 'Cancel/Ret.'}
                </div>
                <div className="text-xs font-extrabold text-[var(--text)] num mt-0.5">
                  {s.cancelled.current + s.returned.current}
                </div>
                <div className={`text-[10px] font-bold num mt-0.5 ${canDiff.cls}`}>{canDiff.text}</div>
              </div>
            </div>

            {/* Individual Staff Handout Scope */}
            {canViewTeamSales && (
              <div className="p-3 rounded-2xl glass-sub flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[var(--text)] flex items-center gap-1.5 shrink-0">
                  <Users className="w-3.5 h-3.5 text-[var(--primary)]" />
                  <span>{isBn ? 'কার কপি?' : 'Print Copy For'}</span>
                </span>
                <select
                  value={focusedStaffId}
                  onChange={(e) => setFocusedStaffId(e.target.value)}
                  className="h-8 max-w-[62%] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[11px] font-bold text-[var(--text)] outline-none"
                >
                  <option value="all">
                    {isBn ? 'সবাই — পূর্ণাঙ্গ অডিট প্যাক' : 'All Staff — Full Audit Pack'}
                  </option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} {isBn ? '(ব্যক্তিগত শিট)' : '(Personal Sheet)'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Section Selector */}
            <div className="p-3 rounded-2xl glass-sub space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--text)]">
                  {isBn ? 'কোন কোন অংশ প্রিন্ট করবেন' : 'Sections to Include'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSections(
                      anySelected
                        ? {
                            summary: false,
                            staff: false,
                            inventory: false,
                            districts: false,
                            risky: false,
                            customers: false,
                            signatures: false,
                          }
                        : DEFAULT_CLOSING_SECTIONS,
                    )
                  }
                  className="text-[10.5px] font-bold text-[var(--primary)] cursor-pointer"
                >
                  {anySelected
                    ? isBn
                      ? 'সব বাদ'
                      : 'Clear'
                    : isBn
                      ? 'সব নিন'
                      : 'Select all'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {sectionItems.map((item) => {
                  const checked = sections[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        setSections((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                      }
                      className={`px-2.5 py-2 rounded-xl border text-left flex items-center justify-between gap-2 text-[11px] font-bold cursor-pointer tactile ${
                        checked
                          ? 'border-[var(--primary)]/40 bg-[var(--primary)]/8 text-[var(--text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-solid)]/60 text-[var(--text-soft)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        {checked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">{isBn ? item.bn : item.en}</span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span className="text-[10px] font-extrabold num text-[var(--text-soft)] shrink-0">
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setSeparatePages((v) => !v)}
                className="w-full pt-1.5 border-t border-[var(--border-subtle)] flex items-center gap-2 text-[11px] font-semibold text-[var(--text-soft)] cursor-pointer text-left"
              >
                {separatePages ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                ) : (
                  <Square className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {isBn
                    ? 'প্রতিটি অংশ আলাদা পাতায় শুরু করুন (ফটোকপি ও বিতরণের জন্য সুবিধাজনক)'
                    : 'Start each section on a new page (easier to photocopy & hand out)'}
                </span>
              </button>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={!anySelected || loadingRemote}
              onClick={handleOpenPreview}
              className="flex-1 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-md disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>{isBn ? 'A4 প্রিভিউ ও প্রিন্ট' : 'Preview & Print (A4)'}</span>
            </button>
            <button
              type="button"
              disabled={!anySelected || loadingRemote}
              onClick={() => void handleDownloadHtml()}
              className="px-3.5 py-2.5 rounded-full glass-sub text-xs font-bold text-[var(--text)] inline-flex items-center gap-1 cursor-pointer tactile disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>HTML</span>
            </button>
          </div>
        </div>
      </div>

      {previewHtml && (
        <NativePrintPreviewModal
          html={previewHtml}
          onClose={() => setPreviewHtml(null)}
          onShareFallback={() => handleDownloadHtml(previewHtml)}
        />
      )}
    </>
  );
};

export default MonthlyClosingModal;
