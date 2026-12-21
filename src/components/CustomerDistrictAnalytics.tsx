import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  MapPin,
  Repeat,
  UserX,
  Users,
} from 'lucide-react';
import { BD_AREAS, BD_DISTRICTS, normalizeLocationText } from '@/lib/bdLocations';
import { normalizeBdPhone } from '@/lib/phone';
import { fmtBDT, formatDateShort } from '@/lib/format';
import { getOrderStatusLabel, normalizeOrderStatus } from '@/lib/orderStatus';
import type { Order } from '@/types';

const CHART_PALETTE = [
  '#144530', // Brand Emerald
  '#2563EB', // Crisp Royal Blue
  '#D97706', // Warm Amber
  '#0D9488', // Deep Teal
  '#7C3AED', // Muted Violet
  '#E11D48', // Rose
  '#4F46E5', // Indigo
  '#64748B', // Slate (Others)
];

const CANCEL_PALETTE = [
  '#DC2626',
  '#E11D48',
  '#EA580C',
  '#D97706',
  '#9333EA',
  '#475569',
];

const REPEAT_PALETTE = ['#144530', '#94A3B8'];

interface PieSlice {
  id: string;
  label: string;
  value: number;
  count: number;
  color: string;
  subLabel?: string;
}

const DonutPieChart: React.FC<{
  slices: PieSlice[];
  centerValue: string;
  centerLabel: string;
  formatValue: (v: number) => string;
  activeId: string | null;
  onSelect: (id: string | null) => void;
  emptyText: string;
  lang: 'bn' | 'en';
}> = ({
  slices,
  centerValue,
  centerLabel,
  formatValue,
  activeId,
  onSelect,
  emptyText,
  lang,
}) => {
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);

  const arcs = useMemo(() => {
    if (total <= 0) return [];
    let angle = -Math.PI / 2;
    const cx = 100;
    const cy = 100;
    const outerR = 84;
    const innerR = 54;

    return slices
      .filter((s) => s.value > 0)
      .map((slice) => {
        const frac = slice.value / total;
        const sweep = frac * Math.PI * 2;
        const start = angle;
        const end = angle + sweep;
        angle = end;

        // Full circle special case
        if (frac >= 0.9999) {
          return {
            slice,
            frac,
            isFull: true,
            path: '',
            cx,
            cy,
            midR: (outerR + innerR) / 2,
            ringW: outerR - innerR,
          };
        }

        const isActive = activeId === slice.id;
        const rOut = isActive ? outerR + 5 : outerR;
        const rIn = innerR;
        const largeArc = sweep > Math.PI ? 1 : 0;

        const x1 = cx + rOut * Math.cos(start);
        const y1 = cy + rOut * Math.sin(start);
        const x2 = cx + rOut * Math.cos(end);
        const y2 = cy + rOut * Math.sin(end);
        const x3 = cx + rIn * Math.cos(end);
        const y3 = cy + rIn * Math.sin(end);
        const x4 = cx + rIn * Math.cos(start);
        const y4 = cy + rIn * Math.sin(start);

        const path = [
          `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
          `A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
          `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
          `A ${rIn} ${rIn} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
          'Z',
        ].join(' ');

        return { slice, frac, isFull: false, path, cx, cy, midR: 0, ringW: 0 };
      });
  }, [activeId, slices, total]);

  const activeSlice = activeId ? slices.find((s) => s.id === activeId) || null : null;

  if (total <= 0 || arcs.length === 0) {
    return (
      <div className="py-8 text-center text-xs text-[var(--text-soft)] rounded-2xl bg-[var(--surface-2)]">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <div className="relative w-[196px] h-[196px] shrink-0">
        <svg viewBox="0 0 200 200" className="w-full h-full" role="img" aria-label={centerLabel}>
          {arcs.map((a) => {
            const dimmed = activeId !== null && activeId !== a.slice.id;
            if (a.isFull) {
              return (
                <circle
                  key={a.slice.id}
                  cx={a.cx}
                  cy={a.cy}
                  r={a.midR}
                  fill="none"
                  stroke={a.slice.color}
                  strokeWidth={a.ringW}
                  onClick={() => onSelect(activeId === a.slice.id ? null : a.slice.id)}
                  className="cursor-pointer transition-opacity duration-150"
                />
              );
            }
            return (
              <path
                key={a.slice.id}
                d={a.path}
                fill={a.slice.color}
                opacity={dimmed ? 0.42 : 1}
                stroke="var(--surface)"
                strokeWidth="1.5"
                onClick={() => onSelect(activeId === a.slice.id ? null : a.slice.id)}
                className="cursor-pointer transition-all duration-150"
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-6 text-center">
          <span className="text-[15px] font-extrabold text-[var(--text)] tabular-nums leading-tight truncate max-w-full">
            {activeSlice ? formatValue(activeSlice.value) : centerValue}
          </span>
          <span className="text-[10.5px] font-semibold text-[var(--text-soft)] leading-tight mt-0.5 truncate max-w-full">
            {activeSlice
              ? activeSlice.label
              : centerLabel}
          </span>
          {activeSlice && (
            <span className="text-[10px] font-bold text-[var(--primary)] tabular-nums mt-0.5">
              {((activeSlice.value / total) * 100).toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 w-full min-w-0 space-y-1.5">
        {slices.map((s) => {
          const pct = total > 0 ? (s.value / total) * 100 : 0;
          const isSelected = activeId === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect(isSelected ? null : s.id)}
              className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[var(--primary)]/10 ring-1 ring-[var(--primary)]/30'
                  : 'hover:bg-[var(--surface-2)]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-[var(--text)] truncate">{s.label}</span>
                {s.subLabel && (
                  <span className="text-[10.5px] text-[var(--text-soft)] truncate hidden sm:inline">
                    {s.subLabel}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0 text-right tabular-nums">
                <span className="text-[11px] font-bold text-[var(--text)]">
                  {formatValue(s.value)}
                </span>
                <span className="text-[10.5px] font-semibold text-[var(--text-soft)] w-[42px]">
                  {pct.toFixed(1)}%
                </span>
              </div>
            </button>
          );
        })}
        {activeId && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="text-[11px] font-semibold text-[var(--primary)] hover:underline px-2.5 pt-0.5 cursor-pointer"
          >
            {lang === 'bn' ? 'সব দেখান' : 'Clear selection'}
          </button>
        )}
      </div>
    </div>
  );
};

// Pre-compute normalized matchers once so large order lists parse fast
const DISTRICT_MATCHERS = BD_DISTRICTS.map((d) => ({
  entry: d,
  terms: Array.from(
    new Set([d.en, d.bn, ...d.aliases].map((t) => normalizeLocationText(t)).filter((t) => t.length >= 2)),
  ).sort((a, b) => b.length - a.length),
})).sort((a, b) => b.terms[0].length - a.terms[0].length);

const AREA_TO_DISTRICT = new Map(BD_DISTRICTS.map((d) => [d.id, d]));
const AREA_MATCHERS = BD_AREAS.map((a) => ({
  districtId: a.districtId,
  terms: [a.en, a.bn, ...(a.aliases || [])]
    .map((t) => normalizeLocationText(t))
    .filter((t) => t.length >= 3),
}));

function matchesBoundary(haystack: string, needle: string): boolean {
  if (!haystack.includes(needle)) return false;
  // For short ASCII codes (e.g. "ctg", "dhk") require word boundary
  if (/^[a-z0-9. ]+$/.test(needle) && needle.length <= 4) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystack);
  }
  return true;
}

function detectOrderDistrict(order: Order): { id: string; bn: string; en: string } {
  const raw = normalizeLocationText(`${order.address || ''} ${order.notes || ''}`);
  if (raw) {
    // 1. Direct district match
    for (const m of DISTRICT_MATCHERS) {
      if (m.terms.some((term) => matchesBoundary(raw, term))) {
        return { id: m.entry.id, bn: m.entry.bn, en: m.entry.en };
      }
    }
    // 2. Thana / Area match → parent district
    for (const a of AREA_MATCHERS) {
      if (a.terms.some((term) => matchesBoundary(raw, term))) {
        const dist = AREA_TO_DISTRICT.get(a.districtId);
        if (dist) return { id: dist.id, bn: dist.bn, en: dist.en };
      }
    }
  }
  // 3. Inside Dhaka delivery zone fallback
  if (order.location === 'inside') {
    return { id: 'dhaka', bn: 'ঢাকা', en: 'Dhaka' };
  }
  return { id: 'unknown', bn: 'উল্লেখ নেই', en: 'Unspecified' };
}

function getCustomerGroupKey(order: Order): { key: string; displayPhone: string; displayName: string } {
  const rawPhone = order.phone_norm || order.phone || '';
  const norm = normalizeBdPhone(rawPhone);
  const digits = rawPhone.replace(/\D/g, '');
  const key = norm || (digits.length >= 9 ? digits.slice(-11) : `name:${(order.name || '').trim().toLowerCase()}`);
  return {
    key: key || order.id,
    displayPhone: order.phone || norm || '—',
    displayName: (order.name || '').trim() || (rawPhone || '—'),
  };
}

interface DistrictBucket {
  id: string;
  labelBn: string;
  labelEn: string;
  orderCount: number;
  revenue: number;
  cancelledCount: number;
  cancelledAmount: number;
  orders: Order[];
}

interface CustomerBucket {
  key: string;
  name: string;
  phone: string;
  totalOrders: number;
  activeOrders: number;
  totalSpent: number;
  cancelledCount: number;
  cancelledAmount: number;
  returnedCount: number;
  lastOrderAt: string;
  orders: Order[];
}

export const CustomerDistrictAnalytics: React.FC<{
  orders: Order[];
  lang: 'bn' | 'en';
  periodLabel: string;
  onOpenOrder: (order: Order) => void;
}> = ({ orders, lang, periodLabel, onOpenOrder }) => {
  const [districtMetric, setDistrictMetric] = useState<'revenue' | 'count'>('revenue');
  const [activeDistrictId, setActiveDistrictId] = useState<string | null>(null);
  const [expandedDistrictId, setExpandedDistrictId] = useState<string | null>(null);
  const [showAllDistricts, setShowAllDistricts] = useState(false);

  const [activeTopCustId, setActiveTopCustId] = useState<string | null>(null);
  const [activeCancelCustId, setActiveCancelCustId] = useState<string | null>(null);
  const [activeRepeatSlice, setActiveRepeatSlice] = useState<string | null>(null);
  const [expandedRepeatKey, setExpandedRepeatKey] = useState<string | null>(null);

  const validOrders = useMemo(
    () => orders.filter((o) => !o.deleted_at),
    [orders],
  );

  const {
    districtList,
    totalDistrictRevenue,
    totalActiveCount,
    highestOrder,
    lowestOrder,
    topCustomers,
    cancelledCustomers,
    totalCancelledCount,
    totalCancelledAmount,
    totalReturnedCount,
    repeatCustomers,
    singleCustomerCount,
  } = useMemo(() => {
    const dMap = new Map<string, DistrictBucket>();
    const cMap = new Map<string, CustomerBucket>();

    let highest: Order | null = null;
    let lowest: Order | null = null;
    let tActiveCount = 0;
    let tDistrictRev = 0;
    let tCancelledCount = 0;
    let tCancelledAmt = 0;
    let tReturnedCount = 0;

    for (const ord of validOrders) {
      const st = normalizeOrderStatus(ord.status);
      const isCancelled = st === 'order_cancelled';
      const isReturned = st === 'order_returned';
      const amount = Math.max(0, Number(ord.total || 0));

      // District grouping
      const dist = detectOrderDistrict(ord);
      let dBucket = dMap.get(dist.id);
      if (!dBucket) {
        dBucket = {
          id: dist.id,
          labelBn: dist.bn,
          labelEn: dist.en,
          orderCount: 0,
          revenue: 0,
          cancelledCount: 0,
          cancelledAmount: 0,
          orders: [],
        };
        dMap.set(dist.id, dBucket);
      }
      dBucket.orders.push(ord);
      if (isCancelled) {
        dBucket.cancelledCount += 1;
        dBucket.cancelledAmount += amount;
        tCancelledCount += 1;
        tCancelledAmt += amount;
      } else if (isReturned) {
        tReturnedCount += 1;
      } else {
        dBucket.orderCount += 1;
        dBucket.revenue += amount;
        tActiveCount += 1;
        tDistrictRev += amount;

        if (!highest || amount > Number(highest.total || 0)) highest = ord;
        if (amount > 0 && (!lowest || amount < Number(lowest.total || 0))) lowest = ord;
      }

      // Customer grouping (normalized phone)
      const cust = getCustomerGroupKey(ord);
      let cBucket = cMap.get(cust.key);
      if (!cBucket) {
        cBucket = {
          key: cust.key,
          name: cust.displayName,
          phone: cust.displayPhone,
          totalOrders: 0,
          activeOrders: 0,
          totalSpent: 0,
          cancelledCount: 0,
          cancelledAmount: 0,
          returnedCount: 0,
          lastOrderAt: ord.created_at,
          orders: [],
        };
        cMap.set(cust.key, cBucket);
      } else if (new Date(ord.created_at).getTime() > new Date(cBucket.lastOrderAt).getTime()) {
        cBucket.lastOrderAt = ord.created_at;
        if (cust.displayName && cust.displayName !== '—') cBucket.name = cust.displayName;
      }

      cBucket.orders.push(ord);
      cBucket.totalOrders += 1;
      if (isCancelled) {
        cBucket.cancelledCount += 1;
        cBucket.cancelledAmount += amount;
      } else if (isReturned) {
        cBucket.returnedCount += 1;
      } else {
        cBucket.activeOrders += 1;
        cBucket.totalSpent += amount;
      }
    }

    const districts = Array.from(dMap.values()).sort((a, b) =>
      b.revenue !== a.revenue ? b.revenue - a.revenue : b.orderCount - a.orderCount,
    );

    const customers = Array.from(cMap.values());
    const topCust = customers
      .filter((c) => c.totalSpent > 0)
      .sort((a, b) => b.totalSpent - a.totalSpent);
    const cancelledCust = customers
      .filter((c) => c.cancelledCount > 0)
      .sort((a, b) =>
        b.cancelledCount !== a.cancelledCount
          ? b.cancelledCount - a.cancelledCount
          : b.cancelledAmount - a.cancelledAmount,
      );
    const repeats = customers
      .filter((c) => c.totalOrders >= 2)
      .sort((a, b) =>
        b.totalOrders !== a.totalOrders ? b.totalOrders - a.totalOrders : b.totalSpent - a.totalSpent,
      );
    const singles = customers.filter((c) => c.totalOrders === 1).length;

    return {
      districtList: districts,
      totalDistrictRevenue: tDistrictRev,
      totalActiveCount: tActiveCount,
      highestOrder: highest,
      lowestOrder: lowest,
      topCustomers: topCust,
      cancelledCustomers: cancelledCust,
      totalCancelledCount: tCancelledCount,
      totalCancelledAmount: tCancelledAmt,
      totalReturnedCount: tReturnedCount,
      repeatCustomers: repeats,
      singleCustomerCount: singles,
    };
  }, [validOrders]);

  const districtSlices: PieSlice[] = useMemo(() => {
    const activeOnly = districtList
      .filter((d) => (districtMetric === 'revenue' ? d.revenue > 0 : d.orderCount > 0))
      .sort((a, b) =>
        districtMetric === 'revenue' ? b.revenue - a.revenue : b.orderCount - a.orderCount,
      );
    const top = activeOnly.slice(0, 6);
    const rest = activeOnly.slice(6);
    const slices: PieSlice[] = top.map((d, idx) => ({
      id: d.id,
      label: lang === 'bn' ? d.labelBn : d.labelEn,
      value: districtMetric === 'revenue' ? d.revenue : d.orderCount,
      count: d.orderCount,
      subLabel:
        lang === 'bn' ? `(${d.orderCount}টি)` : `(${d.orderCount})`,
      color: CHART_PALETTE[idx % (CHART_PALETTE.length - 1)],
    }));
    if (rest.length > 0) {
      const restVal = rest.reduce(
        (sum, d) => sum + (districtMetric === 'revenue' ? d.revenue : d.orderCount),
        0,
      );
      const restCount = rest.reduce((sum, d) => sum + d.orderCount, 0);
      slices.push({
        id: '__others__',
        label: lang === 'bn' ? `অন্যান্য (${rest.length} জেলা)` : `Others (${rest.length})`,
        value: restVal,
        count: restCount,
        color: CHART_PALETTE[7],
      });
    }
    return slices;
  }, [districtList, districtMetric, lang]);

  const topCustomerSlices: PieSlice[] = useMemo(() => {
    const top = topCustomers.slice(0, 5);
    const rest = topCustomers.slice(5);
    const slices: PieSlice[] = top.map((c, idx) => ({
      id: c.key,
      label: c.name,
      value: c.totalSpent,
      count: c.activeOrders,
      subLabel: lang === 'bn' ? `(${c.activeOrders}টি)` : `(${c.activeOrders})`,
      color: CHART_PALETTE[idx % (CHART_PALETTE.length - 1)],
    }));
    if (rest.length > 0) {
      const sum = rest.reduce((s, c) => s + c.totalSpent, 0);
      const cnt = rest.reduce((s, c) => s + c.activeOrders, 0);
      slices.push({
        id: '__other_cust__',
        label: lang === 'bn' ? `অন্যান্য (${rest.length} জন)` : `Others (${rest.length})`,
        value: sum,
        count: cnt,
        color: CHART_PALETTE[7],
      });
    }
    return slices;
  }, [lang, topCustomers]);

  const cancelledSlices: PieSlice[] = useMemo(() => {
    const top = cancelledCustomers.slice(0, 5);
    const rest = cancelledCustomers.slice(5);
    const slices: PieSlice[] = top.map((c, idx) => ({
      id: c.key,
      label: c.name,
      value: c.cancelledCount,
      count: c.cancelledCount,
      subLabel: fmtBDT(c.cancelledAmount),
      color: CANCEL_PALETTE[idx % (CANCEL_PALETTE.length - 1)],
    }));
    if (rest.length > 0) {
      const sum = rest.reduce((s, c) => s + c.cancelledCount, 0);
      const amt = rest.reduce((s, c) => s + c.cancelledAmount, 0);
      slices.push({
        id: '__other_cancel__',
        label: lang === 'bn' ? `অন্যান্য (${rest.length} জন)` : `Others (${rest.length})`,
        value: sum,
        count: sum,
        subLabel: fmtBDT(amt),
        color: CANCEL_PALETTE[5],
      });
    }
    return slices;
  }, [cancelledCustomers, lang]);

  const repeatSlices: PieSlice[] = useMemo(() => {
    if (repeatCustomers.length === 0 && singleCustomerCount === 0) return [];
    return [
      {
        id: 'repeat',
        label: lang === 'bn' ? 'একাধিকবার অর্ডারকারী' : 'Repeat Customers',
        value: repeatCustomers.length,
        count: repeatCustomers.length,
        color: REPEAT_PALETTE[0],
      },
      {
        id: 'single',
        label: lang === 'bn' ? 'একবার অর্ডারকারী' : 'Single-Order',
        value: singleCustomerCount,
        count: singleCustomerCount,
        color: REPEAT_PALETTE[1],
      },
    ];
  }, [lang, repeatCustomers.length, singleCustomerCount]);

  if (validOrders.length === 0) return null;

  const visibleDistricts = showAllDistricts ? districtList : districtList.slice(0, 6);

  return (
    <div className="space-y-3">
      {/* 1. District-wise Sales Pie/Donut Chart + Table */}
      <section className="glass-panel rounded-3xl p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xs sm:text-[13px] font-extrabold text-[var(--text)] flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[var(--primary)] shrink-0" />
              <span>{lang === 'bn' ? 'জেলাভিত্তিক বিক্রয় বিশ্লেষণ' : 'District-wise Sales'}</span>
            </h2>
            <p className="text-[11px] text-[var(--text-soft)] mt-0.5 tabular-nums">
              {periodLabel} · {districtList.length}{' '}
              {lang === 'bn' ? 'টি জেলা' : 'districts'} · {totalActiveCount}{' '}
              {lang === 'bn' ? 'টি সক্রিয় অর্ডার' : 'active orders'}
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[var(--surface-2)] p-0.5 border border-[var(--border-subtle)] shrink-0">
            <button
              type="button"
              onClick={() => setDistrictMetric('revenue')}
              className={`h-7 px-2.5 rounded-[9px] text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                districtMetric === 'revenue'
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              {lang === 'bn' ? 'টাকা' : 'Revenue'}
            </button>
            <button
              type="button"
              onClick={() => setDistrictMetric('count')}
              className={`h-7 px-2.5 rounded-[9px] text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                districtMetric === 'count'
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs'
                  : 'text-[var(--text-soft)]'
              }`}
            >
              {lang === 'bn' ? 'অর্ডার সংখ্যা' : 'Orders'}
            </button>
          </div>
        </div>

        <DonutPieChart
          slices={districtSlices}
          centerValue={
            districtMetric === 'revenue' ? fmtBDT(totalDistrictRevenue) : String(totalActiveCount)
          }
          centerLabel={
            districtMetric === 'revenue'
              ? lang === 'bn'
                ? 'মোট বিক্রয়'
                : 'Total Sales'
              : lang === 'bn'
                ? 'মোট অর্ডার'
                : 'Total Orders'
          }
          formatValue={(v) =>
            districtMetric === 'revenue'
              ? fmtBDT(v)
              : lang === 'bn'
                ? `${v}টি`
                : String(v)
          }
          activeId={activeDistrictId}
          onSelect={(id) => {
            setActiveDistrictId(id);
            if (id && id !== '__others__') setExpandedDistrictId(id);
          }}
          emptyText={
            lang === 'bn' ? 'এই সময়ে কোনো জেলাভিত্তিক অর্ডার নেই' : 'No district sales in this range'
          }
          lang={lang}
        />

        {/* Compact District Breakdown Table */}
        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
          <div className="grid grid-cols-12 gap-2 px-2.5 text-[10.5px] font-bold text-[var(--text-soft)]">
            <span className="col-span-5">{lang === 'bn' ? 'জেলা' : 'District'}</span>
            <span className="col-span-2 text-right">{lang === 'bn' ? 'অর্ডার' : 'Orders'}</span>
            <span className="col-span-3 text-right">{lang === 'bn' ? 'বিক্রয়' : 'Revenue'}</span>
            <span className="col-span-2 text-right">{lang === 'bn' ? 'বাতিল' : 'Cancel'}</span>
          </div>
          {visibleDistricts.map((d) => {
            const share = totalDistrictRevenue > 0 ? (d.revenue / totalDistrictRevenue) * 100 : 0;
            const isOpen = expandedDistrictId === d.id;
            return (
              <div
                key={d.id}
                className="rounded-xl bg-[var(--surface-2)]/70 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedDistrictId(isOpen ? null : d.id)}
                  className="w-full grid grid-cols-12 gap-2 px-2.5 py-2 items-center text-left hover:bg-[var(--surface-2)] cursor-pointer text-xs"
                >
                  <div className="col-span-5 flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-[var(--text)] truncate">
                      {lang === 'bn' ? d.labelBn : d.labelEn}
                    </span>
                    <span className="text-[10px] text-[var(--text-soft)] tabular-nums shrink-0">
                      {share.toFixed(0)}%
                    </span>
                  </div>
                  <span className="col-span-2 text-right font-semibold text-[var(--text)] tabular-nums">
                    {d.orderCount}
                  </span>
                  <span className="col-span-3 text-right font-bold text-[var(--primary)] tabular-nums">
                    {fmtBDT(d.revenue)}
                  </span>
                  <span
                    className={`col-span-2 text-right font-semibold tabular-nums flex items-center justify-end gap-0.5 ${
                      d.cancelledCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-[var(--text-soft)]'
                    }`}
                  >
                    <span>{d.cancelledCount}</span>
                    {isOpen ? (
                      <ChevronUp className="w-3 h-3 opacity-60" />
                    ) : (
                      <ChevronDown className="w-3 h-3 opacity-60" />
                    )}
                  </span>
                </button>

                {isOpen && (
                  <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--border-subtle)] space-y-1">
                    {d.orders.slice(0, 8).map((ord) => (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => onOpenOrder(ord)}
                        className="w-full px-2 py-1.5 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-2)] flex items-center justify-between gap-2 text-left text-[11px] cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-[var(--text)] truncate block">
                            #{ord.order_no} · {ord.name}
                          </span>
                          <span className="text-[10px] text-[var(--text-soft)] truncate block">
                            {formatDateShort(ord.created_at, lang)} ·{' '}
                            {getOrderStatusLabel(ord.status, lang)}
                          </span>
                        </div>
                        <span className="font-bold text-[var(--primary)] tabular-nums shrink-0 inline-flex items-center gap-0.5">
                          {fmtBDT(ord.total)}
                          <ChevronRight className="w-3 h-3 opacity-60" />
                        </span>
                      </button>
                    ))}
                    {d.orders.length > 8 && (
                      <div className="text-[10px] text-[var(--text-soft)] px-2 pt-0.5">
                        +{d.orders.length - 8}{' '}
                        {lang === 'bn' ? 'টি আরও অর্ডার' : 'more orders'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {districtList.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllDistricts((v) => !v)}
              className="w-full py-1.5 text-[11px] font-semibold text-[var(--primary)] hover:underline cursor-pointer"
            >
              {showAllDistricts
                ? lang === 'bn'
                  ? 'কম দেখান'
                  : 'Show less'
                : lang === 'bn'
                  ? `আরও ${districtList.length - 6} টি জেলা দেখুন`
                  : `Show ${districtList.length - 6} more districts`}
            </button>
          )}
        </div>
      </section>

      {/* 2. Highest & Lowest Order Extremes + Top Customers Pie Chart */}
      <section className="glass-panel rounded-3xl p-3.5 sm:p-4 space-y-3.5">
        <div>
          <h2 className="text-xs sm:text-[13px] font-extrabold text-[var(--text)] flex items-center gap-1.5">
            <Users className="w-4 h-4 text-[var(--primary)] shrink-0" />
            <span>
              {lang === 'bn'
                ? 'সর্বোচ্চ ও সর্বনিম্ন অর্ডার ও শীর্ষ কাস্টমার'
                : 'Order Extremes & Top Customers'}
            </span>
          </h2>
          <p className="text-[11px] text-[var(--text-soft)] mt-0.5">
            {lang === 'bn'
              ? 'ক্লিক করে অর্ডারের বিস্তারিত দেখুন'
              : 'Tap an order card to inspect full details'}
          </p>
        </div>

        {(highestOrder || lowestOrder) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {highestOrder && (
              <button
                type="button"
                onClick={() => onOpenOrder(highestOrder)}
                className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 hover:border-emerald-500/45 text-left cursor-pointer space-y-1 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'সর্বোচ্চ মূল্যের অর্ডার' : 'Highest Value Order'}</span>
                  </span>
                  <span className="tabular-nums">#{highestOrder.order_no}</span>
                </div>
                <div className="text-lg font-extrabold text-[var(--text)] tabular-nums">
                  {fmtBDT(highestOrder.total)}
                </div>
                <div className="text-xs font-semibold text-[var(--text)] truncate">
                  {highestOrder.name}
                </div>
                <div className="text-[10.5px] text-[var(--text-soft)] tabular-nums truncate">
                  {highestOrder.phone} · {formatDateShort(highestOrder.created_at, lang)}
                </div>
              </button>
            )}

            {lowestOrder && (
              <button
                type="button"
                onClick={() => onOpenOrder(lowestOrder)}
                className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 hover:border-amber-500/45 text-left cursor-pointer space-y-1 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  <span className="inline-flex items-center gap-1">
                    <ArrowDownRight className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'সর্বনিম্ন মূল্যের অর্ডার' : 'Lowest Value Order'}</span>
                  </span>
                  <span className="tabular-nums">#{lowestOrder.order_no}</span>
                </div>
                <div className="text-lg font-extrabold text-[var(--text)] tabular-nums">
                  {fmtBDT(lowestOrder.total)}
                </div>
                <div className="text-xs font-semibold text-[var(--text)] truncate">
                  {lowestOrder.name}
                </div>
                <div className="text-[10.5px] text-[var(--text-soft)] tabular-nums truncate">
                  {lowestOrder.phone} · {formatDateShort(lowestOrder.created_at, lang)}
                </div>
              </button>
            )}
          </div>
        )}

        <DonutPieChart
          slices={topCustomerSlices}
          centerValue={fmtBDT(topCustomers.reduce((s, c) => s + c.totalSpent, 0))}
          centerLabel={lang === 'bn' ? 'মোট কেনাকাটা' : 'Customer Spend'}
          formatValue={(v) => fmtBDT(v)}
          activeId={activeTopCustId}
          onSelect={setActiveTopCustId}
          emptyText={
            lang === 'bn' ? 'কোনো সক্রিয় কাস্টমার ডাটা নেই' : 'No active customer spend data'
          }
          lang={lang}
        />
      </section>

      {/* 3. Cancelled Orders by Customer Pie Chart */}
      <section className="glass-panel rounded-3xl p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs sm:text-[13px] font-extrabold text-[var(--text)] flex items-center gap-1.5">
              <UserX className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span>{lang === 'bn' ? 'কাদের অর্ডার বাতিল হয়েছে' : 'Cancelled Orders by Customer'}</span>
            </h2>
            <p className="text-[11px] text-[var(--text-soft)] mt-0.5 tabular-nums">
              {totalCancelledCount}{' '}
              {lang === 'bn' ? 'টি বাতিল অর্ডার' : 'cancelled'} · {fmtBDT(totalCancelledAmount)}
              {totalReturnedCount > 0 &&
                ` · ${totalReturnedCount} ${lang === 'bn' ? 'টি রিটার্ন' : 'returned'}`}
            </p>
          </div>
        </div>

        <DonutPieChart
          slices={cancelledSlices}
          centerValue={lang === 'bn' ? `${totalCancelledCount}টি` : String(totalCancelledCount)}
          centerLabel={lang === 'bn' ? 'বাতিল অর্ডার' : 'Cancelled'}
          formatValue={(v) => (lang === 'bn' ? `${v}টি` : `${v}`)}
          activeId={activeCancelCustId}
          onSelect={setActiveCancelCustId}
          emptyText={
            lang === 'bn'
              ? 'দারুণ! এই সময়ে কোনো অর্ডার বাতিল হয়নি'
              : 'Great! No cancelled orders in this period'
          }
          lang={lang}
        />

        {cancelledCustomers.length > 0 && (
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
            {cancelledCustomers.slice(0, 8).map((c) => {
              const firstCancel =
                c.orders.find((o) => normalizeOrderStatus(o.status) === 'order_cancelled') ||
                c.orders[0];
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => onOpenOrder(firstCancel)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)]/70 hover:bg-[var(--surface-2)] flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-[var(--text)] truncate">{c.name}</div>
                    <div className="text-[10.5px] text-[var(--text-soft)] truncate tabular-nums">
                      {c.phone}
                      {firstCancel?.cancel_reason ? ` · ${firstCancel.cancel_reason}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs font-extrabold text-red-600 dark:text-red-400">
                      {c.cancelledCount} {lang === 'bn' ? 'টি বাতিল' : 'cancelled'}
                    </div>
                    <div className="text-[10.5px] text-[var(--text-soft)]">
                      {fmtBDT(c.cancelledAmount)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Repeat Customers Analysis */}
      <section className="glass-panel rounded-3xl p-3.5 sm:p-4 space-y-3.5">
        <div>
          <h2 className="text-xs sm:text-[13px] font-extrabold text-[var(--text)] flex items-center gap-1.5">
            <Repeat className="w-4 h-4 text-[var(--primary)] shrink-0" />
            <span>
              {lang === 'bn'
                ? 'একাধিকবার অর্ডার করা কাস্টমার'
                : 'Repeat Customers'}
            </span>
          </h2>
          <p className="text-[11px] text-[var(--text-soft)] mt-0.5 tabular-nums">
            {repeatCustomers.length}{' '}
            {lang === 'bn' ? 'জন নিয়মিত কাস্টমার (২+ অর্ডার)' : 'repeat customers (2+ orders)'} ·{' '}
            {singleCustomerCount} {lang === 'bn' ? 'জন একক কাস্টমার' : 'single-order'}
          </p>
        </div>

        <DonutPieChart
          slices={repeatSlices}
          centerValue={String(repeatCustomers.length + singleCustomerCount)}
          centerLabel={lang === 'bn' ? 'মোট কাস্টমার' : 'Total Customers'}
          formatValue={(v) => (lang === 'bn' ? `${v} জন` : String(v))}
          activeId={activeRepeatSlice}
          onSelect={setActiveRepeatSlice}
          emptyText={
            lang === 'bn' ? 'এখনো কোনো কাস্টমার ডাটা নেই' : 'No customer data available yet'
          }
          lang={lang}
        />

        {repeatCustomers.length === 0 ? (
          <div className="py-4 text-center text-xs text-[var(--text-soft)] rounded-2xl bg-[var(--surface-2)]">
            {lang === 'bn'
              ? 'এই সময়ে একই নম্বর থেকে একাধিক অর্ডার পাওয়া যায়নি'
              : 'No repeat orders from the same phone number in this period'}
          </div>
        ) : (
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
            {repeatCustomers.slice(0, 12).map((c) => {
              const isOpen = expandedRepeatKey === c.key;
              return (
                <div
                  key={c.key}
                  className="rounded-xl bg-[var(--surface-2)]/70 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedRepeatKey(isOpen ? null : c.key)}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--surface-2)] cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-[var(--text)] truncate">
                          {c.name}
                        </span>
                        <span className="text-[10.5px] font-bold text-[var(--primary)] tabular-nums shrink-0">
                          · {c.totalOrders} {lang === 'bn' ? 'বার' : 'orders'}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[var(--text-soft)] tabular-nums truncate">
                        {c.phone} · {lang === 'bn' ? 'সর্বশেষ' : 'Last'}{' '}
                        {formatDateShort(c.lastOrderAt, lang)}
                        {c.cancelledCount > 0 &&
                          ` · ${c.cancelledCount} ${lang === 'bn' ? 'বাতিল' : 'cancel'}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                      <span className="text-xs font-extrabold text-[var(--primary)]">
                        {fmtBDT(c.totalSpent)}
                      </span>
                      {isOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 opacity-60" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--border-subtle)] space-y-1">
                      {c.orders.map((ord) => (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => onOpenOrder(ord)}
                          className="w-full px-2 py-1.5 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-2)] flex items-center justify-between gap-2 text-left text-[11px] cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-[var(--text)] tabular-nums">
                              #{ord.order_no}
                            </span>{' '}
                            <span className="text-[var(--text-soft)]">
                              · {formatDateShort(ord.created_at, lang)} ·{' '}
                              {getOrderStatusLabel(ord.status, lang)}
                            </span>
                          </div>
                          <span className="font-bold text-[var(--primary)] tabular-nums shrink-0 inline-flex items-center gap-0.5">
                            {fmtBDT(ord.total)}
                            <ChevronRight className="w-3 h-3 opacity-60" />
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default CustomerDistrictAnalytics;
