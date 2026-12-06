import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BellRing,
  Check,
  ChevronRight,
  Clock,
  Copy,
  FileSpreadsheet,
  ListOrdered,
  Phone,
  Printer,
  ShoppingBag,
  Sparkles,
  Star,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import {
  filterOrdersLocally,
  useFollowupOrders,
  useMarkReviewRequested,
  useOrdersInfinite,
  usePendingQueueOrders,
  useSalesSummary,
  useSettings,
  useStaffList,
} from '@/hooks/useAppData';
import {
  getOrderStatusLabel,
  getOrderStatusMeta,
  isExcludedFromRevenueStatus,
  normalizeOrderStatus,
} from '@/lib/orderStatus';
import { readCachedOrdersSnapshot } from '@/lib/localCache';
import {
  fmtBDT,
  formatCardItemSummary,
  formatDateShort,
  formatTimeShort,
  getPaymentBreakdown,
} from '@/lib/format';
import {
  evaluateDutyStatus,
  formatDutyWindow,
  formatSlotWindow,
  getDutySlots,
  getDutySummaryText,
  resolveStaffDutySchedule,
  useDhakaClock,
} from '@/lib/duty';
import { getTelHref } from '@/lib/phone';
import { exportOrdersCSV } from '@/lib/exportData';
import { copyTextNativeOrWeb, isNativeApp } from '@/lib/native';
import {
  buildOrdersPrintHtml,
  hasNativePrintBridge,
  printOrdersTable,
} from '@/lib/printOrders';
import { triggerHaptic } from '@/lib/haptics';
import { SourceIcon } from '@/components/SourceBadge';
import type { Order } from '@/types';

import { OrderDetailModal } from '@/components/OrderDetailModal';

const NativePrintPreviewModal = lazy(() => import('@/components/NativePrintPreviewModal'));
const DutyStatusModal = lazy(() =>
  import('@/components/DutyStatusModal').then((m) => ({ default: m.DutyStatusModal })),
);

const DEFAULT_COMPANY = {
  name: 'SheVeils',
  address: 'Dhaka, Bangladesh',
  phone: '+8801329205695',
  logo_path: '',
};

function getTodayRangeIso() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return {
    startIso: start.toISOString(),
    endIso: now.toISOString(),
    startMs: start.getTime(),
  };
}

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function getOrderProductLabel(order: Order, lang: 'bn' | 'en'): string {
  const sendItems = (order.items || []).filter((i) => i.kind !== 'return');
  const target = sendItems.length > 0 ? sendItems : order.items || [];
  const names = Array.from(new Set(target.map((i) => i.name).filter(Boolean)));
  if (names.length === 0) return lang === 'bn' ? 'আপনার পণ্য' : 'your item';
  return names.join(', ');
}

function getOrderProductWithSizeLabel(order: Order, lang: 'bn' | 'en'): string {
  const sendItems = (order.items || []).filter((i) => i.kind !== 'return');
  const target = sendItems.length > 0 ? sendItems : order.items || [];
  if (target.length === 0) return lang === 'bn' ? 'আপনার পণ্য' : 'your item';
  return target
    .map((it) => {
      const variant = it.variant ? ` (${it.variant})` : '';
      const rawSize = (it.size || '').trim();
      const sizePart = rawSize
        ? lang === 'bn'
          ? ` — সাইজ: ${rawSize}`
          : ` — Size: ${rawSize}`
        : '';
      const qtyPart = (Number(it.qty) || 1) > 1 ? ` × ${it.qty}` : '';
      return `${it.name}${variant}${sizePart}${qtyPart}`;
    })
    .join(', ');
}

function buildReviewRequestMessage(order: Order, companyName: string, lang: 'bn' | 'en'): string {
  const prod = getOrderProductLabel(order, lang);
  const brand = (companyName || 'SheVeils').trim();
  const customerName = (order.name || '').trim() || (lang === 'bn' ? 'সম্মানিত কাস্টমার' : 'Valued Customer');

  if (lang === 'bn') {
    return `আসসালামু আলাইকুম ${customerName} 🌸

আপনি আমাদের ${brand} পেজ থেকে ${prod} অর্ডার করেছিলেন। আশা করি, পার্সেলটি নিরাপদে হাতে পেয়েছেন।

${prod}-এর কাপড় ও ফিনিশিং আপনার কাছে কেমন লেগেছে, তা একটু জানাবেন কি? আপনার মূল্যবান মতামত আমাদের আরও ভালো সেবা দিতে অনুপ্রাণিত করে।

ধন্যবাদ,
${brand}
Your Modesty, Our Elegance`;
  }

  return `Assalamu Alaikum ${customerName} 🌸

You ordered ${prod} from our ${brand} page. We hope you have received your parcel safely.

Could you please let us know how you liked the fabric and finishing of ${prod}? Your feedback means a lot to us.

Thank you,
${brand}
Your Modesty, Our Elegance`;
}

function buildPendingFollowupMessage(order: Order, companyName: string, lang: 'bn' | 'en'): string {
  const prodWithSize = getOrderProductWithSizeLabel(order, lang);
  const brand = (companyName || 'SheVeils').trim();
  const customerName = (order.name || '').trim() || (lang === 'bn' ? 'সম্মানিত কাস্টমার' : 'Valued Customer');
  const dateStr = formatDateShort(order.created_at, lang);
  const chargeNum = Math.max(0, Number(order.delivery_charge) || 0);
  const deliveryStr = order.is_free_delivery
    ? lang === 'bn'
      ? 'ফ্রি (০ টাকা)'
      : 'Free (0 Tk)'
    : lang === 'bn'
      ? `${chargeNum.toLocaleString('en-IN')} টাকা`
      : `${chargeNum.toLocaleString('en-IN')} Tk`;
  const discountNum = Math.max(0, Number(order.discount) || 0);
  const discountLine =
    discountNum > 0
      ? lang === 'bn'
        ? `\n• ডিসকাউন্ট: ${discountNum.toLocaleString('en-IN')} টাকা`
        : `\n• Discount: ${discountNum.toLocaleString('en-IN')} Tk`
      : '';
  const totalStr = (Number(order.total) || 0).toLocaleString('en-IN');

  if (lang === 'bn') {
    return `আসসালামু আলাইকুম ${customerName},

${brand}-এ আপনার অর্ডারটি (তারিখ: ${dateStr}) সফলভাবে কনফার্ম করা হয়েছে।

📦 অর্ডারের বিবরণ:
• প্রোডাক্ট: ${prodWithSize}
• ডেলিভারি চার্জ: ${deliveryStr}${discountLine}
• সর্বমোট বিল: ${totalStr} টাকা

আপনার অর্ডারটি ডেলিভারিতে পাঠানোর জন্য আপনাকে ফোন দেওয়া হচ্ছে, কিন্তু আপনার পক্ষ থেকে কোনো সাড়া পাওয়া যাচ্ছে না। তাই পার্সেলটি এখনো পাঠানো সম্ভব হয়নি।

অনুগ্রহ করে এই মেসেজটি দেখে একটু রিপ্লাই দিন অথবা আমাদের কলটি রিসিভ করুন, যাতে আমরা দ্রুত আপনার পার্সেলটি পাঠিয়ে দিতে পারি। 🌸

ধন্যবাদ,
${brand}
Your Modesty, Our Elegance`;
  }

  return `Assalamu Alaikum ${customerName},

Your order at ${brand} (Date: ${dateStr}) has been successfully confirmed.

📦 Order Details:
• Product: ${prodWithSize}
• Delivery Charge: ${deliveryStr}${discountLine}
• Total Bill: ${totalStr} Tk

We have been trying to call you to dispatch your order, but have not received any response yet, so we could not send the parcel.

Please reply to this message or receive our call so we can dispatch your parcel quickly. 🌸

Thank you,
${brand}
Your Modesty, Our Elegance`;
}

function formatAgeBadge(ms: number, lang: 'bn' | 'en'): string {
  const hours = Math.max(1, Math.floor(ms / (60 * 60 * 1000)));
  if (hours < 48) {
    return lang === 'bn' ? `${hours} ঘণ্টা` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  return lang === 'bn' ? `${days} দিন` : `${days}d`;
}

export const HomePage: React.FC = () => {
  const { lang, t } = useI18n();
  const { user, staff, isOwner } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const { data: settings } = useSettings();
  const company = settings?.company || DEFAULT_COMPANY;

  const { queueOrders } = usePendingQueueOrders();
  const { data } = useOrdersInfinite({
    search: '',
    dateFilter: 'all',
    statusFilter: 'all',
    sourceFilter: 'all',
  });

  // Stable date boundary per render session for today's summary query
  const todayRange = useMemo(() => {
    const { startIso, startMs } = getTodayRangeIso();
    // Round endIso to current minute so queryKey remains stable across rapid re-renders
    const rounded = new Date();
    rounded.setSeconds(0, 0);
    return {
      startIso,
      endIso: new Date(rounded.getTime() + 60_000).toISOString(),
      startMs,
    };
  }, []);

  const { data: todaySales } = useSalesSummary(todayRange.startIso, todayRange.endIso);
  const { data: followupOrders = [] } = useFollowupOrders();
  const { data: staffList = [] } = useStaffList();
  const markReviewRequested = useMarkReviewRequested();
  const clock = useDhakaClock();

  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [nativePrintHtml, setNativePrintHtml] = useState<string | null>(null);
  const [dutyModalOpen, setDutyModalOpen] = useState(false);
  const [radarTab, setRadarTab] = useState<'review' | 'pending' | null>(null);
  const [radarExpanded, setRadarExpanded] = useState(false);

  const teamDutyRows = useMemo(() => {
    const list = staffList.length > 0 ? staffList : staff ? [staff] : [];
    return list.map((member) => {
      const sched = resolveStaffDutySchedule(member, settings);
      const ev = evaluateDutyStatus(sched, clock);
      return { member, sched, ev };
    });
  }, [clock, settings, staff, staffList]);

  const activeDutyCount = teamDutyRows.filter((x) => x.ev.isOnDuty).length;

  const orders = useMemo(() => {
    const userId = user?.id || '';
    const serverItems = (data?.pages || []).flatMap((p) => p.items);
    const pool = serverItems.length > 0 ? serverItems : readCachedOrdersSnapshot(userId) || [];
    return filterOrdersLocally(
      pool,
      {
        search: '',
        dateFilter: 'all',
        statusFilter: 'all',
        sourceFilter: 'all',
      },
      { userId, isOwner },
    );
  }, [data, isOwner, user?.id]);

  // Merge orders & dedicated follow-up pool with strict role-based isolation
  const { reviewQueue, pendingQueue } = useMemo(() => {
    const userId = user?.id || '';
    const byId = new Map<string, Order>();
    for (const o of followupOrders) {
      if (o && o.id && !o.deleted_at) byId.set(o.id, o);
    }
    for (const o of orders) {
      if (o && o.id && !o.deleted_at) byId.set(o.id, o);
    }

    const nowMs = Date.now();
    const reviews: Array<{ order: Order; ageMs: number }> = [];
    const pendings: Array<{ order: Order; ageMs: number }> = [];

    for (const o of byId.values()) {
      if (!isOwner && (!userId || o.created_by !== userId)) continue;
      const st = normalizeOrderStatus(o.status);
      if ((st === 'order_delivered' || st === 'order_completed') && !o.review_requested) {
        const refIso = o.delivered_at || o.updated_at || o.created_at;
        const refMs = new Date(refIso).getTime();
        if (!Number.isNaN(refMs)) {
          const ageMs = nowMs - refMs;
          if (ageMs >= THREE_DAYS_MS) {
            reviews.push({ order: o, ageMs });
          }
        }
      } else if (st === 'order_placed') {
        const createdMs = new Date(o.created_at).getTime();
        if (!Number.isNaN(createdMs)) {
          const ageMs = nowMs - createdMs;
          if (ageMs >= TWENTY_FOUR_HOURS_MS) {
            pendings.push({ order: o, ageMs });
          }
        }
      }
    }

    reviews.sort((a, b) => b.ageMs - a.ageMs);
    pendings.sort((a, b) => b.ageMs - a.ageMs);
    return { reviewQueue: reviews, pendingQueue: pendings };
  }, [followupOrders, isOwner, orders, user?.id]);

  const effectiveRadarTab: 'review' | 'pending' =
    radarTab ?? (reviewQueue.length === 0 && pendingQueue.length > 0 ? 'pending' : 'review');

  const activeDetailOrder = useMemo(() => {
    if (!detailOrder) return null;
    return (
      orders.find((o) => o.id === detailOrder.id) ||
      followupOrders.find((o) => o.id === detailOrder.id) ||
      detailOrder
    );
  }, [detailOrder, followupOrders, orders]);

  // Compute 0ms local stats + seamlessly blend with server todaySales RPC
  const stats = useMemo(() => {
    let todayCountLocal = 0;
    let todaySalesLocal = 0;
    let pendingLocal = 0;
    let totalDueLocal = 0;

    for (const o of orders) {
      if (o.deleted_at) continue;
      const st = normalizeOrderStatus(o.status);
      if (st === 'order_placed') pendingLocal += 1;
      if (!isExcludedFromRevenueStatus(st)) {
        totalDueLocal += getPaymentBreakdown(o).dueAmount;
        const createdMs = new Date(o.created_at).getTime();
        if (createdMs >= todayRange.startMs) {
          todayCountLocal += 1;
          todaySalesLocal += Number(o.total) || 0;
        }
      }
    }

    // Prefer accurate server today revenue & count once loaded, keep 0ms local fallback immediately
    return {
      todayOrders: (todaySales ? todaySales.totals.total_orders : todayCountLocal) + queueOrders.length,
      pendingOrders: pendingLocal + queueOrders.length,
      todaySalesAmount: todaySales ? todaySales.totals.revenue : todaySalesLocal,
      totalDueAmount: totalDueLocal,
    };
  }, [orders, queueOrders.length, todayRange.startMs, todaySales]);

  const recentOrders = useMemo(() => {
    const merged = [...queueOrders, ...orders];
    return merged.slice(0, 4);
  }, [orders, queueOrders]);

  const todayOrdersForActions = useMemo(() => {
    const todays = orders.filter((o) => new Date(o.created_at).getTime() >= todayRange.startMs);
    return todays.length > 0 ? todays : orders.slice(0, 30);
  }, [orders, todayRange.startMs]);

  const handleQuickPrint = () => {
    triggerHaptic('light');
    if (todayOrdersForActions.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    const label = orders.some((o) => new Date(o.created_at).getTime() >= todayRange.startMs)
      ? t('today')
      : t('all_orders');

    if (isNativeApp() && !hasNativePrintBridge()) {
      setNativePrintHtml(
        buildOrdersPrintHtml({
          orders: todayOrdersForActions,
          company,
          dateFilterLabel: label,
          lang,
        }),
      );
      return;
    }

    printOrdersTable({
      orders: todayOrdersForActions,
      company,
      dateFilterLabel: label,
      lang,
    });
  };

  const handleQuickExport = async () => {
    triggerHaptic('light');
    if (todayOrdersForActions.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await exportOrdersCSV(todayOrdersForActions, `sheveils_orders_${stamp}.csv`);
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? lang === 'bn'
            ? `${todayOrdersForActions.length}টি অর্ডার Excel ফাইল শেয়ার/সেভের জন্য প্রস্তুত`
            : `Prepared ${todayOrdersForActions.length} order(s) for Excel export`
          : lang === 'bn'
            ? `${todayOrdersForActions.length}টি অর্ডার Excel ফাইল ডাউনলোড হয়েছে`
            : `Exported ${todayOrdersForActions.length} order(s) to Excel CSV`,
      );
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    }
  };

  const handleCopyReviewMsg = async (order: Order) => {
    const msg = buildReviewRequestMessage(order, company.name, lang);
    const ok = await copyTextNativeOrWeb(msg);
    if (ok) {
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? `#${order.order_no} রিভিউ মেসেজ কপি হয়েছে`
          : `Copied review message for #${order.order_no}`,
      );
    }
  };

  const handleMarkReviewAsked = (order: Order) => {
    triggerHaptic('success');
    markReviewRequested.mutate(order.id, {
      onError: (err) => showToast((err as Error).message, { variant: 'error' }),
    });
    showToast(
      lang === 'bn'
        ? `#${order.order_no} রিভিউ ফলো-আপ সম্পন্ন`
        : `#${order.order_no} marked as review requested`,
    );
  };

  const handleCopyPendingNudge = async (order: Order) => {
    const msg = buildPendingFollowupMessage(order, company.name, lang);
    const ok = await copyTextNativeOrWeb(msg);
    if (ok) {
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? `#${order.order_no} ফলো-আপ মেসেজ কপি হয়েছে`
          : `Copied follow-up message for #${order.order_no}`,
      );
    }
  };

  const handleCopyPhone = async (order: Order, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!order.phone) return;
    const ok = await copyTextNativeOrWeb(order.phone);
    if (ok) {
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? `${order.phone} নম্বর কপি হয়েছে`
          : `Copied ${order.phone}`,
      );
    }
  };

  const firstName = (staff?.name || 'Team').split(' ')[0];

  return (
    <div className="space-y-3 pb-4">
      {/* Greeting Banner */}
      <section className="glass-panel rounded-3xl p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--primary)] uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{formatDateShort(new Date().toISOString(), lang)}</span>
          </div>
          <h1 className="text-lg sm:text-xl font-extrabold text-[var(--text)] tracking-tight truncate mt-0.5">
            {lang === 'bn' ? `স্বাগতম, ${firstName}` : `Welcome, ${firstName}`}
          </h1>
          <p className="text-xs text-[var(--text-soft)]">
            {lang === 'bn'
              ? 'আজকের অর্ডার ও ব্যবসার সারসংক্ষেপ'
              : "Today's orders & business overview"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/new');
          }}
          style={{
            background: 'linear-gradient(135deg, var(--primary), var(--accent-indigo))',
          }}
          className="px-3.5 py-2 rounded-full text-white text-xs font-bold shadow-md cursor-pointer tactile shrink-0"
        >
          + {t('nav_new')}
        </button>
      </section>

      {/* Live Team Duty Strip (সবুজ বাতি) */}
      {teamDutyRows.length > 0 && (
        <section className="glass-card rounded-3xl p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  activeDutyCount > 0
                    ? 'bg-emerald-500 shadow-[0_0_8px_2px_rgba(16,185,129,0.6)] animate-pulse'
                    : 'bg-slate-400 dark:bg-slate-500'
                }`}
              />
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text)] truncate">
                {lang === 'bn' ? 'টিম লাইভ ডিউটি' : 'Team Live Duty'}
              </span>
              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                {activeDutyCount}/{teamDutyRows.length} {lang === 'bn' ? 'অন' : 'On'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setDutyModalOpen(true);
              }}
              className="px-2.5 py-1 rounded-xl glass-sub text-[11px] font-bold text-[var(--primary)] cursor-pointer tactile shrink-0"
            >
              {lang === 'bn' ? 'ডিউটি টাইম সেট' : 'Set Shift'}
            </button>
          </div>

          <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {teamDutyRows.map(({ member, sched, ev }) => {
              const isSelf = member.id === (user?.id || staff?.id);
              const memberSlots = getDutySlots(sched);
              const shiftPreview = ev.activeSlot
                ? formatSlotWindow(ev.activeSlot, lang)
                : ev.nextSlot && memberSlots.length > 1
                  ? formatSlotWindow(ev.nextSlot, lang)
                  : formatDutyWindow(sched, lang);
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setDutyModalOpen(true);
                  }}
                  className={`min-w-[154px] max-w-[220px] shrink-0 px-3 py-2 rounded-2xl border text-left cursor-pointer tactile ${
                    ev.isOnDuty
                      ? 'bg-emerald-500/10 border-emerald-500/35'
                      : 'glass-sub border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          ev.isOnDuty
                            ? 'bg-emerald-500 shadow-[0_0_7px_2px_rgba(16,185,129,0.65)] animate-pulse'
                            : 'bg-slate-400 dark:bg-slate-500'
                        }`}
                      />
                      <span className="text-xs font-extrabold text-[var(--text)] truncate">
                        {member.name}
                        {isSelf ? (lang === 'bn' ? ' (আপনি)' : ' (You)') : ''}
                      </span>
                    </div>
                    {sched.enabled && memberSlots.length > 1 && (
                      <span className="px-1.5 py-0.2 rounded-md bg-[var(--primary)]/12 text-[var(--primary)] text-[9.5px] font-extrabold shrink-0">
                        {memberSlots.length}×
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] font-semibold text-[var(--text-soft)] truncate tabular-nums mt-0.5">
                    {sched.enabled ? shiftPreview : getDutySummaryText(ev, lang)}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 2x2 Frosted Glass Today Summary Grid */}
      <section className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/orders');
          }}
          className="glass-card rounded-3xl p-3.5 text-left cursor-pointer tactile"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-soft)]">
              {lang === 'bn' ? 'আজকের অর্ডার' : "Today's Orders"}
            </span>
            <span className="w-7 h-7 rounded-xl bg-blue-500/12 text-[var(--primary)] flex items-center justify-center">
              <ShoppingBag className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-[var(--text)] tabular-nums mt-1.5">
            {stats.todayOrders}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/orders');
          }}
          className="glass-card rounded-3xl p-3.5 text-left cursor-pointer tactile"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-soft)]">
              {lang === 'bn' ? 'পেন্ডিং অর্ডার' : 'Pending Orders'}
            </span>
            <span className="w-7 h-7 rounded-xl bg-amber-500/14 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Clock className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-1.5">
            {stats.pendingOrders}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/analytics');
          }}
          className="glass-card rounded-3xl p-3.5 text-left cursor-pointer tactile"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-soft)]">
              {lang === 'bn' ? 'আজকের বিক্রি' : "Today's Sales"}
            </span>
            <span className="w-7 h-7 rounded-xl bg-emerald-500/14 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <TrendingUp className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1.5">
            {fmtBDT(stats.todaySalesAmount)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/orders');
          }}
          className="glass-card rounded-3xl p-3.5 text-left cursor-pointer tactile"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-soft)]">
              {lang === 'bn' ? 'মোট বকেয়া' : 'Total Due'}
            </span>
            <span className="w-7 h-7 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <Wallet className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-[var(--text)] tabular-nums mt-1.5">
            {fmtBDT(stats.totalDueAmount)}
          </div>
        </button>
      </section>

      {/* Quick Action Shortcuts */}
      <section className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            navigate('/orders');
          }}
          className="glass-panel rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer tactile"
        >
          <span className="w-8 h-8 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center">
            <ListOrdered className="w-4 h-4" />
          </span>
          <span className="text-[11.5px] font-bold text-[var(--text)] leading-tight">
            {lang === 'bn' ? 'অর্ডার লিস্ট' : 'Order List'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleQuickPrint}
          className="glass-panel rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer tactile"
        >
          <span className="w-8 h-8 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <Printer className="w-4 h-4" />
          </span>
          <span className="text-[11.5px] font-bold text-[var(--text)] leading-tight">
            {lang === 'bn' ? 'রিপোর্ট প্রিন্ট' : 'Print Report'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleQuickExport}
          className="glass-panel rounded-2xl py-3 px-2 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer tactile"
        >
          <span className="w-8 h-8 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <FileSpreadsheet className="w-4 h-4" />
          </span>
          <span className="text-[11.5px] font-bold text-[var(--text)] leading-tight">
            {lang === 'bn' ? 'এক্সেল এক্সপোর্ট' : 'Export Excel'}
          </span>
        </button>
      </section>

      {/* Follow-up Radar (3+ Days Delivered Review Queue + 24h+ Pending Follow-up Queue) */}
      <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-xl bg-indigo-500/14 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <BellRing className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider">
              {lang === 'bn' ? 'ফলো-আপ রাডার' : 'Follow-up Radar'}
            </h2>
          </div>
          {(reviewQueue.length > 0 || pendingQueue.length > 0) && (
            <span className="px-2 py-0.5 rounded-full bg-[var(--primary)]/12 text-[var(--primary)] text-[10.5px] font-extrabold tabular-nums">
              {reviewQueue.length + pendingQueue.length}
            </span>
          )}
        </div>

        {/* Two Radar Queue Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl glass-sub">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setRadarTab('review');
              setRadarExpanded(false);
            }}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile ${
              effectiveRadarTab === 'review'
                ? 'bg-[var(--primary)] text-white shadow-sm'
                : 'text-[var(--text-soft)]'
            }`}
          >
            <Star className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {lang === 'bn' ? 'রিভিউ ফলো-আপ' : 'Review Queue'}
            </span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold tabular-nums ${
                effectiveRadarTab === 'review'
                  ? 'bg-white/25 text-white'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {reviewQueue.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setRadarTab('pending');
              setRadarExpanded(false);
            }}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile ${
              effectiveRadarTab === 'pending'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-[var(--text-soft)]'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {lang === 'bn' ? 'পেন্ডিং ফলো-আপ' : 'Pending Queue'}
            </span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold tabular-nums ${
                effectiveRadarTab === 'pending'
                  ? 'bg-white/25 text-white'
                  : 'bg-amber-500/18 text-amber-700 dark:text-amber-300'
              }`}
            >
              {pendingQueue.length}
            </span>
          </button>
        </div>

        {/* Queue List */}
        {effectiveRadarTab === 'review' ? (
          reviewQueue.length === 0 ? (
            <div className="py-4 text-center text-xs text-[var(--text-soft)]">
              {lang === 'bn'
                ? '৩ দিন+ ডেলিভারড কোনো রিভিউ বাকি নেই ✨'
                : 'No 3+ day delivered orders awaiting review ✨'}
            </div>
          ) : (
            <div className="space-y-2">
              {(radarExpanded ? reviewQueue : reviewQueue.slice(0, 4)).map(({ order: ord, ageMs }) => {
                const firstItems = (ord.items || []).filter((i) => i.kind !== 'return');
                const summary = (firstItems.length > 0 ? firstItems : ord.items || [])
                  .map((it) => formatCardItemSummary(it))
                  .join(' · ');

                return (
                  <div
                    key={ord.id}
                    className="p-2.5 rounded-2xl glass-sub space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setDetailOrder(ord);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold text-[var(--text)] tabular-nums">
                            #{ord.order_no}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold tabular-nums">
                            {formatAgeBadge(ageMs, lang)}
                          </span>
                          <SourceIcon source={ord.source} className="w-3.5 h-3.5 shrink-0" />
                          <span className="text-xs font-bold text-[var(--text)] truncate">
                            {ord.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-soft)] truncate mt-0.5">
                          {summary || getOrderProductLabel(ord, lang)}
                        </div>
                      </button>

                      {ord.phone && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleCopyPhone(ord, e)}
                            title={lang === 'bn' ? 'নম্বর কপি করুন' : 'Copy phone number'}
                            aria-label={`${t('copy')} ${ord.phone}`}
                            className="h-7 px-2 rounded-xl bg-[var(--primary)]/12 hover:bg-[var(--primary)]/20 border border-[var(--primary)]/25 text-[var(--primary)] text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer tactile shrink-0 tabular-nums"
                          >
                            <Copy className="w-3 h-3 shrink-0" />
                            <span>{ord.phone}</span>
                          </button>
                          <a
                            href={getTelHref(ord.phone)}
                            onClick={() => triggerHaptic('light')}
                            aria-label={`Call ${ord.name}`}
                            className="w-7 h-7 rounded-xl bg-emerald-500/14 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 tactile"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyReviewMsg(ord)}
                        className="flex-1 h-8 px-2.5 rounded-xl bg-[var(--primary)]/14 hover:bg-[var(--primary)]/20 text-[var(--primary)] text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer tactile"
                      >
                        <Copy className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {lang === 'bn' ? 'রিভিউ মেসেজ কপি' : 'Copy Review Msg'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleMarkReviewAsked(ord)}
                        className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer tactile shrink-0 shadow-sm"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{lang === 'bn' ? 'Asked / সম্পন্ন' : 'Asked'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {reviewQueue.length > 4 && (
                <button
                  type="button"
                  onClick={() => setRadarExpanded((v) => !v)}
                  className="w-full py-1.5 rounded-xl glass-sub text-[11px] font-bold text-[var(--primary)] cursor-pointer"
                >
                  {radarExpanded
                    ? lang === 'bn'
                      ? 'কম দেখুন'
                      : 'Show Less'
                    : lang === 'bn'
                      ? `আরো ${reviewQueue.length - 4}টি দেখুন`
                      : `Show ${reviewQueue.length - 4} more`}
                </button>
              )}
            </div>
          )
        ) : pendingQueue.length === 0 ? (
          <div className="py-4 text-center text-xs text-[var(--text-soft)]">
            {lang === 'bn'
              ? '২৪ ঘণ্টার বেশি পুরোনো পেন্ডিং অর্ডার নেই ✨'
              : 'No pending orders over 24 hours ✨'}
          </div>
        ) : (
          <div className="space-y-2">
            {(radarExpanded ? pendingQueue : pendingQueue.slice(0, 4)).map(({ order: ord, ageMs }) => {
              const firstItems = (ord.items || []).filter((i) => i.kind !== 'return');
              const summary = (firstItems.length > 0 ? firstItems : ord.items || [])
                .map((it) => formatCardItemSummary(it))
                .join(' · ');

              return (
                <div
                  key={ord.id}
                  className="p-2.5 rounded-2xl glass-sub space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setDetailOrder(ord);
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-extrabold text-[var(--text)] tabular-nums">
                          #{ord.order_no}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-500/18 text-amber-700 dark:text-amber-300 text-[10px] font-bold tabular-nums">
                          {formatAgeBadge(ageMs, lang)}
                        </span>
                        <SourceIcon source={ord.source} className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-xs font-bold text-[var(--text)] truncate">
                          {ord.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-soft)] truncate mt-0.5 tabular-nums">
                        {summary ? `${summary} · ` : ''}
                        {fmtBDT(ord.total)}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {ord.phone && (
                        <button
                          type="button"
                          onClick={(e) => handleCopyPhone(ord, e)}
                          title={lang === 'bn' ? 'নম্বর কপি করুন' : 'Copy phone number'}
                          aria-label={`${t('copy')} ${ord.phone}`}
                          className="h-7 px-2 rounded-xl bg-[var(--primary)]/12 hover:bg-[var(--primary)]/20 border border-[var(--primary)]/25 text-[var(--primary)] text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer tactile shrink-0 tabular-nums"
                        >
                          <Copy className="w-3 h-3 shrink-0" />
                          <span>{ord.phone}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setDetailOrder(ord);
                        }}
                        className="h-7 px-2.5 rounded-xl glass-card text-[10.5px] font-bold text-[var(--primary)] cursor-pointer tactile shrink-0"
                      >
                        {lang === 'bn' ? 'খুলুন' : 'Open'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {ord.phone && (
                      <a
                        href={getTelHref(ord.phone)}
                        onClick={() => triggerHaptic('light')}
                        className="h-8 px-3 rounded-xl bg-amber-500/16 text-amber-800 dark:text-amber-200 text-[11px] font-extrabold inline-flex items-center justify-center gap-1 tactile shrink-0"
                      >
                        <Phone className="w-3 h-3 shrink-0" />
                        <span>{lang === 'bn' ? 'কল' : 'Call'}</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => handleCopyPendingNudge(ord)}
                      className="flex-1 h-8 px-2.5 rounded-xl bg-[var(--primary)]/14 hover:bg-[var(--primary)]/20 text-[var(--primary)] text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer tactile"
                    >
                      <Copy className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {lang === 'bn' ? 'ফলো-আপ মেসেজ কপি' : 'Copy Follow-up Msg'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}

            {pendingQueue.length > 4 && (
              <button
                type="button"
                onClick={() => setRadarExpanded((v) => !v)}
                className="w-full py-1.5 rounded-xl glass-sub text-[11px] font-bold text-[var(--primary)] cursor-pointer"
              >
                {radarExpanded
                  ? lang === 'bn'
                    ? 'কম দেখুন'
                    : 'Show Less'
                  : lang === 'bn'
                    ? `আরো ${pendingQueue.length - 4}টি দেখুন`
                    : `Show ${pendingQueue.length - 4} more`}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Recent Orders (Latest 3-4 orders) */}
      <section className="glass-panel rounded-3xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider">
            {lang === 'bn' ? 'সাম্প্রতিক অর্ডার' : 'Recent Orders'}
          </h2>
          <Link
            to="/orders"
            onClick={() => triggerHaptic('light')}
            className="text-xs font-bold text-[var(--primary)] inline-flex items-center gap-0.5 hover:underline"
          >
            <span>{lang === 'bn' ? 'সব দেখুন' : 'See All'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--text-soft)]">
            {t('no_orders')}
          </div>
        ) : (
          <div className="space-y-2">
            {recentOrders.map((ord) => {
              const firstItems = (ord.items || []).filter((i) => i.kind !== 'return');
              const summary = (firstItems.length > 0 ? firstItems : ord.items || [])
                .map((it) => formatCardItemSummary(it))
                .join(' · ');

              const statusMeta = getOrderStatusMeta(ord.status);

              return (
                <div
                  key={ord.id}
                  onClick={() => {
                    triggerHaptic('light');
                    if (!ord._offlinePending) setDetailOrder(ord);
                    else navigate('/orders');
                  }}
                  className="w-full p-2.5 rounded-2xl glass-sub flex items-center justify-between gap-2 text-left cursor-pointer tactile"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold text-[var(--text)] tabular-nums">
                        {ord.order_no > 0 ? `#${ord.order_no}` : lang === 'bn' ? 'কিউ' : 'Queued'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold leading-none ${statusMeta.pillClass}`}
                      >
                        {getOrderStatusLabel(ord.status, lang)}
                      </span>
                      <SourceIcon source={ord.source} className="w-3.5 h-3.5 shrink-0" />
                      <span className="text-xs font-bold text-[var(--text)] truncate">
                        {ord.name}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-soft)] truncate tabular-nums">
                      {summary ? `${summary} · ` : ''}
                      {formatTimeShort(ord.created_at)}
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex items-center gap-1.5">
                    {ord.phone && (
                      <button
                        type="button"
                        onClick={(e) => handleCopyPhone(ord, e)}
                        title={lang === 'bn' ? 'নম্বর কপি করুন' : 'Copy phone number'}
                        aria-label={`${t('copy')} ${ord.phone}`}
                        className="h-7 px-2 rounded-xl bg-[var(--primary)]/12 hover:bg-[var(--primary)]/20 border border-[var(--primary)]/20 text-[var(--primary)] text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer tactile shrink-0 tabular-nums"
                      >
                        <Copy className="w-3 h-3 shrink-0" />
                        <span className="hidden sm:inline">{ord.phone}</span>
                      </button>
                    )}
                    <div>
                      <div className="text-xs font-extrabold text-[var(--primary)] tabular-nums">
                        {fmtBDT(ord.total)}
                      </div>
                      <div className="text-[10px] font-semibold text-[var(--text-soft)]">
                        {t(`pay_${ord.payment_status}`)}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text-soft)]" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {activeDetailOrder && (
        <OrderDetailModal
          order={activeDetailOrder}
          onClose={() => setDetailOrder(null)}
          onEdit={(o) => navigate('/new', { state: { editOrder: o } })}
        />
      )}

      {nativePrintHtml && (
        <Suspense fallback={null}>
          <NativePrintPreviewModal
            html={nativePrintHtml}
            onClose={() => setNativePrintHtml(null)}
            onShareFallback={async () => {
              const { shareOrdersPrintSheetNative } = await import('@/lib/printOrders');
              await shareOrdersPrintSheetNative({
                orders: todayOrdersForActions,
                company,
                dateFilterLabel: t('today'),
                lang,
              });
            }}
          />
        </Suspense>
      )}

      {dutyModalOpen && (
        <Suspense fallback={null}>
          <DutyStatusModal
            open={dutyModalOpen}
            onClose={() => setDutyModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default HomePage;
