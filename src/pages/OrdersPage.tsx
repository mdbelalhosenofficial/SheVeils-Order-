import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import {
  Calendar,
  Check,
  FileSpreadsheet,
  Loader2,
  Printer,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import {
  type DateFilterKind,
  filterOrdersLocally,
  getDateRangeIso,
  getDefaultOrdersQueryKey,
  triggerSyncNow,
  useAllCachedOrders,
  useOrdersInfinite,
  usePendingQueueOrders,
  useSettings,
  useStaffList,
  useUpdateOrderStatus,
} from '@/hooks/useAppData';
import {
  useHorizontalSwipeHandler,
  useIsSwipePreview,
} from '@/hooks/useSwipeNav';
import { fmtBDT, getPaymentBreakdown } from '@/lib/format';
import {
  ORDER_STATUSES,
  detectPartlyDeliveredSignal,
  getOrderCancelStage,
  isExcludedFromRevenueStatus,
  normalizeOrderStatus,
  type CancelStage,
} from '@/lib/orderStatus';
import {
  isMirrorReadyForLocalAnalytics,
  pickFresherOrder,
} from '@/lib/offlineOrdersStore';
import { ORDER_SOURCES, SourceIcon, getSourceLabel } from '@/components/SourceBadge';
import { OrderCard } from '@/components/OrderCard';
import {
  buildOrdersPrintHtml,
  printOrdersTable,
  shareOrdersPrintSheetNative,
  shouldShowPrintPreviewModal,
} from '@/lib/printOrders';
import { exportOrdersCSV, fetchAllOrdersForPrint } from '@/lib/exportData';
import { isNativeApp } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import type { Order, OrderSource, OrderStatus } from '@/types';

import { OrderDetailModal } from '@/components/OrderDetailModal';
import NativePrintPreviewModal from '@/components/NativePrintPreviewModal';

const DEFAULT_COMPANY = {
  name: 'SheVeils',
  address: 'Dhaka, Bangladesh',
  phone: '',
  logo_path: '',
};

export const OrdersPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { user } = useAuth();
  const { perms, canViewAllOrders } = usePermissions();
  const canExportPrint = perms.export_print_orders;
  const maskPhone = !perms.view_customer_phone;
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();
  const [exportingAll, setExportingAll] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const isSearching = searchInput.trim().length > 0;
  const [dateFilter, setDateFilter] = useState<DateFilterKind>('month');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<OrderSource | 'all'>('all');
  const [staffFilter, setStaffFilter] = useState<string>('all');
  const [cancelStageFilter, setCancelStageFilter] = useState<'all' | CancelStage>('all');

  const statusOrder = useMemo<Array<OrderStatus | 'all'>>(
    () => ['all', ...ORDER_STATUSES.map((s) => s.value)],
    [],
  );
  const statusChipRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const statusScrollRef = useRef<HTMLDivElement | null>(null);
  const statusChangedRef = useRef(false);

  const isPreview = useIsSwipePreview();

  const selectStatusFilter = useCallback(
    (next: OrderStatus | 'all') => {
      if (next === statusFilter) return;
      statusChangedRef.current = true;
      setStatusFilter(next);
    },
    [statusFilter],
  );

  useEffect(() => {
    const container = statusScrollRef.current;
    const el = statusChipRefs.current[statusFilter];
    if (!container || !el) return;
    const targetLeft = el.offsetLeft - container.clientWidth / 2 + el.offsetWidth / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'auto',
    });
  }, [statusFilter]);

  // Instant horizontal swipe across status categories without duplicate DOM rendering
  useHorizontalSwipeHandler({
    canHandle: (dir) => {
      const idx = statusOrder.indexOf(statusFilter);
      if (dir === 1) return idx >= 0 && idx < statusOrder.length - 1;
      return idx > 0;
    },
    onCommit: (dir) => {
      const idx = statusOrder.indexOf(statusFilter);
      const nextIdx = Math.max(0, Math.min(statusOrder.length - 1, idx + dir));
      if (nextIdx !== idx) {
        selectStatusFilter(statusOrder[nextIdx]);
      }
    },
  });

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectionMode = selectedIds.size > 0;

  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [nativePrintHtml, setNativePrintHtml] = useState<string | null>(null);
  const [showPartialDetector, setShowPartialDetector] = useState(false);
  const [bulkConvertingPartial, setBulkConvertingPartial] = useState(false);
  const updateStatus = useUpdateOrderStatus();

  const [filterOpen, setFilterOpen] = useState(false);
  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const [filterCoords, setFilterCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const activeFilterCount =
    (dateFilter !== 'month' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (sourceFilter !== 'all' ? 1 : 0) +
    (canViewAllOrders && staffFilter !== 'all' ? 1 : 0);

  const updateFilterPanelCoords = () => {
    const btn = filterBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(390, vw - 24);
    let left = rect.right - width;
    if (left < 12) left = 12;
    if (left + width > vw - 12) left = vw - 12 - width;
    const top = Math.min(rect.bottom + 8, vh - 220);
    const bottomReserve = vw < 768 ? 96 : 20;
    const maxHeight = Math.max(220, vh - top - bottomReserve);
    setFilterCoords({ top, left, width, maxHeight });
  };

  useLayoutEffect(() => {
    if (!filterOpen) return;
    updateFilterPanelCoords();
  }, [filterOpen]);

  useEffect(() => {
    if (!filterOpen) return;
    const onScrollOrResize = () => updateFilterPanelCoords();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterOpen(false);
    };
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [filterOpen]);

  useEffect(() => {
    if (!searchInput.trim()) {
      setDebouncedSearch('');
      return;
    }
    const id = window.setTimeout(() => setDebouncedSearch(searchInput), 140);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  const { data: settings } = useSettings();
  const company = settings?.company || DEFAULT_COMPANY;
  const { data: staffList = [] } = useStaffList();

  const staffNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of staffList) {
      if (s.id && s.name) m.set(s.id, s.name);
    }
    return m;
  }, [staffList]);

  const { queueOrders } = usePendingQueueOrders();
  const allCachedOrders = useAllCachedOrders();

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
  } = useOrdersInfinite({
    search: debouncedSearch,
    dateFilter,
    statusFilter,
    sourceFilter,
    staffFilter: canViewAllOrders ? staffFilter : undefined,
  });

  const serverItems = useMemo(() => (data?.pages || []).flatMap((p) => p.items), [data]);

  const syncedClientIds = useMemo(() => {
    const s = new Set<string>();
    for (const o of allCachedOrders) {
      if (o?.client_id && !o.id.startsWith('local-')) s.add(o.client_id);
    }
    for (const o of serverItems) {
      if (o?.client_id && !o.id.startsWith('local-')) s.add(o.client_id);
    }
    return s;
  }, [allCachedOrders, serverItems]);

  const filteredQueueOrders = useMemo(() => {
    const userId = user?.id || '';
    const unsynced = queueOrders.filter(
      (qo) => !qo.client_id || !syncedClientIds.has(qo.client_id),
    );
    return filterOrdersLocally(
      unsynced,
      {
        search: searchInput,
        dateFilter,
        statusFilter,
        sourceFilter,
        staffFilter: canViewAllOrders ? staffFilter : 'all',
      },
      { userId, isOwner: canViewAllOrders },
    );
  }, [canViewAllOrders, dateFilter, queueOrders, searchInput, sourceFilter, staffFilter, statusFilter, syncedClientIds, user?.id]);

  // Instant 0ms client-side filtered list (deduplicated against offline queue items without dropping online optimistic orders)
  const orders = useMemo(() => {
    const userId = user?.id || '';
    const queueIds = new Set(filteredQueueOrders.map((o) => o.id));
    const queueClientIds = new Set(
      filteredQueueOrders.map((o) => o.client_id).filter((c): c is string => Boolean(c)),
    );
    const notInQueue = (o: Order) =>
      !queueIds.has(o.id) && !(o.client_id && queueClientIds.has(o.client_id));

    if (data && searchInput === debouncedSearch && statusFilter !== 'partly_delivered') {
      return filterOrdersLocally(
        serverItems.filter(notInQueue),
        {
          search: searchInput,
          dateFilter,
          statusFilter,
          sourceFilter,
          staffFilter: canViewAllOrders ? staffFilter : 'all',
        },
        { userId, isOwner: canViewAllOrders },
      );
    }

    const defaultCached = userId
      ? qc.getQueryData<InfiniteData<{ items: Order[] }>>([...getDefaultOrdersQueryKey(userId, canViewAllOrders)])
      : undefined;
    const poolMap = new Map<string, Order>();
    const upsertPool = (o: Order) => {
      if (!o?.id || o.deleted_at) return;
      const prev = poolMap.get(o.id);
      poolMap.set(o.id, prev ? pickFresherOrder(prev, o) : o);
    };
    for (const o of allCachedOrders) upsertPool(o);
    for (const o of defaultCached?.pages.flatMap((p) => p.items) || []) upsertPool(o);
    for (const o of serverItems) upsertPool(o);
    const pool = Array.from(poolMap.values()).filter(notInQueue);

    return filterOrdersLocally(
      pool,
      {
        search: searchInput,
        dateFilter,
        statusFilter,
        sourceFilter,
        staffFilter: canViewAllOrders ? staffFilter : 'all',
      },
      { userId, isOwner: canViewAllOrders },
    );
  }, [allCachedOrders, canViewAllOrders, data, dateFilter, debouncedSearch, filteredQueueOrders, qc, searchInput, serverItems, sourceFilter, staffFilter, statusFilter, user?.id]);

  // Split base matching dataset from status-tab summary so switching status tabs runs in <1ms
  const { baseMatchingOrders, baseStatusCounts } = useMemo(() => {
    const userId = user?.id || '';
    const defaultCached = userId
      ? qc.getQueryData<InfiniteData<{ items: Order[] }>>([...getDefaultOrdersQueryKey(userId, canViewAllOrders)])
      : undefined;

    const byId = new Map<string, Order>();
    const byClientId = new Map<string, string>();
    const putOrder = (o: Order) => {
      if (!o?.id || o.deleted_at) return;
      if (o.client_id) {
        const existingId = byClientId.get(o.client_id);
        if (existingId && existingId !== o.id) {
          if (existingId.startsWith('local-') && !o.id.startsWith('local-')) {
            byId.delete(existingId);
            byClientId.set(o.client_id, o.id);
            byId.set(o.id, o);
          } else if (!existingId.startsWith('local-') && o.id.startsWith('local-')) {
            return;
          }
        } else {
          byClientId.set(o.client_id, o.id);
        }
      }
      const prev = byId.get(o.id);
      byId.set(o.id, prev ? pickFresherOrder(prev, o) : o);
    };

    for (const o of allCachedOrders) putOrder(o);
    for (const o of defaultCached?.pages.flatMap((p) => p.items) || []) putOrder(o);
    for (const o of serverItems) putOrder(o);
    for (const qo of queueOrders) putOrder(qo);

    const filteredAllStatuses = filterOrdersLocally(
      Array.from(byId.values()),
      {
        search: searchInput,
        dateFilter,
        statusFilter: 'all',
        sourceFilter,
        staffFilter: canViewAllOrders ? staffFilter : 'all',
      },
      { userId, isOwner: canViewAllOrders },
    );

    const counts: Record<string, number> = { all: filteredAllStatuses.length };
    for (const st of ORDER_STATUSES) {
      counts[st.value] = 0;
    }
    for (const o of filteredAllStatuses) {
      const norm = normalizeOrderStatus(o.status);
      counts[norm] = (counts[norm] || 0) + 1;
    }

    return { baseMatchingOrders: filteredAllStatuses, baseStatusCounts: counts };
  }, [allCachedOrders, canViewAllOrders, dateFilter, qc, queueOrders, searchInput, serverItems, sourceFilter, staffFilter, user?.id]);

  const { statusCounts, filteredSummary } = useMemo(() => {
    const counts = { ...baseStatusCounts };
    const activeVisibleCount = orders.length + filteredQueueOrders.length;
    if (statusFilter !== 'all' && activeVisibleCount > (counts[statusFilter] || 0)) {
      counts[statusFilter] = activeVisibleCount;
    }
    if (statusFilter === 'all' && activeVisibleCount > counts.all) {
      counts.all = activeVisibleCount;
    }

    const activeTabOrders =
      statusFilter === 'all'
        ? baseMatchingOrders
        : baseMatchingOrders.filter((o) => normalizeOrderStatus(o.status) === statusFilter);

    let activeCount = 0;
    let activeAmount = 0;
    let activeDue = 0;
    let cancelledCount = 0;
    let cancelledAmount = 0;
    let preCancelledCount = 0;
    let preCancelledAmount = 0;
    let postCancelledCount = 0;
    let postCancelledAmount = 0;
    let returnedCount = 0;
    let returnedAmount = 0;

    for (const o of activeTabOrders) {
      const st = normalizeOrderStatus(o.status);
      const tot = Number(o.total) || 0;
      const payBd = getPaymentBreakdown(o);
      if (st === 'order_cancelled') {
        cancelledCount += 1;
        cancelledAmount += tot;
        const stage = getOrderCancelStage(o);
        if (stage === 'post_courier') {
          postCancelledCount += 1;
          postCancelledAmount += tot;
        } else {
          preCancelledCount += 1;
          preCancelledAmount += tot;
        }
      } else if (st === 'order_returned') {
        returnedCount += 1;
        returnedAmount += tot;
      } else if (st === 'partly_delivered') {
        activeCount += 1;
        activeAmount += Math.min(tot, Math.max(0, payBd.totalPaid));
      } else if (!isExcludedFromRevenueStatus(st)) {
        activeCount += 1;
        activeAmount += tot;
        activeDue += payBd.dueAmount;
      }
    }

    const exactTotalCount =
      statusFilter === 'all'
        ? counts.all ?? activeTabOrders.length
        : counts[statusFilter] ?? activeTabOrders.length;

    return {
      statusCounts: counts,
      filteredSummary: {
        totalCount: Math.max(activeVisibleCount, exactTotalCount),
        activeCount,
        activeAmount,
        activeDue,
        cancelledCount,
        cancelledAmount,
        preCancelledCount,
        preCancelledAmount,
        postCancelledCount,
        postCancelledAmount,
        returnedCount,
        returnedAmount,
      },
    };
  }, [baseMatchingOrders, baseStatusCounts, filteredQueueOrders.length, orders.length, statusFilter]);

  // Smart detection of existing delivered/shipped orders that are actually Partly Delivered
  const partlyDeliveredCandidates = useMemo(() => {
    const out: Array<{ order: Order; reason: 'payment_partial' | 'note_keyword' }> = [];
    for (const o of baseMatchingOrders) {
      const sig = detectPartlyDeliveredSignal(o);
      if (sig.matched && sig.reason) {
        out.push({ order: o, reason: sig.reason });
      }
    }
    return out;
  }, [baseMatchingOrders]);

  const handleMarkSinglePartlyDelivered = useCallback(
    (order: Order) => {
      if (!perms.change_order_status) return;
      triggerHaptic('success');
      updateStatus.mutate(
        {
          orderId: order.id,
          status: 'partly_delivered',
          expectedUpdatedAt: order._offlinePending ? null : order.updated_at,
        },
        {
          onSuccess: () => {
            showToast(
              lang === 'bn'
                ? `#${order.order_no || ''} Partly Delivered করা হয়েছে`
                : `Marked #${order.order_no || ''} as Partly Delivered`,
            );
          },
          onError: (err) => {
            showToast((err as Error).message, { variant: 'error' });
          },
        },
      );
    },
    [lang, perms.change_order_status, showToast, updateStatus],
  );

  const handleMarkAllCandidatesPartlyDelivered = useCallback(async () => {
    if (!perms.change_order_status || bulkConvertingPartial || partlyDeliveredCandidates.length === 0) return;
    setBulkConvertingPartial(true);
    let done = 0;
    try {
      for (const { order } of partlyDeliveredCandidates) {
        await updateStatus.mutateAsync({
          orderId: order.id,
          status: 'partly_delivered',
          expectedUpdatedAt: order._offlinePending ? null : order.updated_at,
        });
        done += 1;
      }
      setShowPartialDetector(false);
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? `${done}টি অর্ডার Partly Delivered করা হয়েছে`
          : `Moved ${done} order(s) to Partly Delivered`,
      );
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setBulkConvertingPartial(false);
    }
  }, [bulkConvertingPartial, lang, partlyDeliveredCandidates, perms.change_order_status, showToast, updateStatus]);

  // Keep detail modal synchronized at 0ms even if order moves out of active status-filtered tab or is offline queued
  const activeDetailOrder = useMemo(() => {
    if (!detailOrder) return null;
    const queueHit = filteredQueueOrders.find((o) => o.id === detailOrder.id);
    if (queueHit) return queueHit;
    const directHit = orders.find((o) => o.id === detailOrder.id);
    if (directHit) return directHit;
    const mirrorHit = allCachedOrders.find((o) => o.id === detailOrder.id);
    if (mirrorHit) return mirrorHit;

    const userId = user?.id || '';
    if (userId) {
      const defCached = qc.getQueryData<InfiniteData<{ items: Order[] }>>([
        ...getDefaultOrdersQueryKey(userId, canViewAllOrders),
      ]);
      const defHit = defCached?.pages.flatMap((p) => p.items).find((o) => o.id === detailOrder.id);
      if (defHit) return defHit;
    }

    const allQueries = qc.getQueriesData<InfiniteData<{ items: Order[] }>>({ queryKey: ['orders'] });
    for (const [, qData] of allQueries) {
      if (!qData?.pages) continue;
      for (const page of qData.pages) {
        const hit = page.items.find((o) => o.id === detailOrder.id);
        if (hit) return hit;
      }
    }

    return detailOrder;
  }, [allCachedOrders, canViewAllOrders, detailOrder, filteredQueueOrders, orders, qc, user?.id]);

  // IntersectionObserver for infinite scroll
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage();
        }
      },
      { rootMargin: '240px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleLongPressSelect = useCallback((id: string) => {
    setSelectedIds((prev) => new Set(prev).add(id));
  }, []);

  const handleOpenDetail = useCallback((order: Order) => {
    setDetailOrder(order);
  }, []);

  const handleNoop = useCallback(() => {}, []);
  const handleRetryOffline = useCallback(() => triggerSyncNow(), []);

  const handleEditOrder = useCallback(
    (order: Order) => {
      triggerHaptic('light');
      navigate('/new', { state: { editOrder: order } });
    },
    [navigate],
  );

  const combinedVisibleOrders = useMemo(() => {
    const seen = new Set<string>();
    const out: Order[] = [];
    for (const o of [...filteredQueueOrders, ...orders]) {
      if (!o?.id || seen.has(o.id)) continue;
      seen.add(o.id);
      out.push(o);
    }
    return out;
  }, [filteredQueueOrders, orders]);

  const ordersToPrint = useMemo(() => {
    if (selectedIds.size > 0) {
      return combinedVisibleOrders.filter((o) => selectedIds.has(o.id));
    }
    return combinedVisibleOrders;
  }, [combinedVisibleOrders, selectedIds]);

  const dateFilterLabel = useMemo(() => {
    if (dateFilter === 'today') return t('today');
    if (dateFilter === 'week') return t('last_7_days');
    if (dateFilter === 'month') return t('this_month');
    return t('all_orders');
  }, [dateFilter, t]);

  // Pull ALL matching orders — instant from local mirror when ready, never hangs on slow networks
  const resolveAllOrdersForPrintOrExport = async (): Promise<Order[]> => {
    if (selectedIds.size > 0) {
      return combinedVisibleOrders.filter((o) => selectedIds.has(o.id));
    }
    const localPool = baseMatchingOrders.filter((o) =>
      statusFilter === 'all' ? true : normalizeOrderStatus(o.status) === statusFilter,
    );
    const fallbackOrders =
      localPool.length > combinedVisibleOrders.length ? localPool : combinedVisibleOrders;

    const mirrorReady =
      Boolean(user?.id) && isMirrorReadyForLocalAnalytics(user!.id, canViewAllOrders);

    // Fast path: if full mirror is already synced locally (or offline), print in 0ms!
    if ((mirrorReady && fallbackOrders.length > 0) || !navigator.onLine) {
      return fallbackOrders;
    }

    try {
      const range = getDateRangeIso(dateFilter);
      const serverPromise = fetchAllOrdersForPrint({
        search: searchInput,
        dateFrom: range.from,
        dateTo: range.to,
        statusFilter,
        sourceFilter,
        staffFilter: canViewAllOrders ? staffFilter : undefined,
        canViewAllOrders,
        userId: user?.id,
      });
      const timeoutPromise = new Promise<null>((resolve) =>
        window.setTimeout(() => resolve(null), 2500),
      );
      const serverAll = await Promise.race([serverPromise, timeoutPromise]);
      if (serverAll) {
        const seen = new Set<string>();
        const merged: Order[] = [];
        for (const o of [...filteredQueueOrders, ...serverAll]) {
          if (!o?.id || seen.has(o.id)) continue;
          seen.add(o.id);
          merged.push(o);
        }
        return merged;
      }
    } catch {
      // Fallback to local cached pool if network drops mid-fetch
    }
    return fallbackOrders;
  };

  // Direct A4 Portrait Print (fetches ALL matching orders first!)
  const handleDirectPrint = async () => {
    if (exportingAll) return;
    triggerHaptic('light');
    setExportingAll(true);
    try {
      const targetOrders = await resolveAllOrdersForPrintOrExport();
      if (targetOrders.length === 0) {
        showToast(t('no_orders'), { variant: 'info' });
        return;
      }
      if (shouldShowPrintPreviewModal()) {
        const html = buildOrdersPrintHtml({
          orders: targetOrders,
          company,
          dateFilterLabel,
          searchQuery: searchInput,
          lang,
          maskPhone,
        });
        setNativePrintHtml(html);
        return;
      }
      const ok = printOrdersTable({
        orders: targetOrders,
        company,
        dateFilterLabel,
        searchQuery: searchInput,
        lang,
        maskPhone,
        onError: (msg) => {
          showToast(
            lang === 'bn'
              ? `প্রিন্ট করা যায়নি: ${msg}। শেয়ার করে চেষ্টা করুন।`
              : `Print failed: ${msg}. Try Share instead.`,
            { variant: 'error' },
          );
        },
      });
      if (!ok) {
        setNativePrintHtml(
          buildOrdersPrintHtml({
            orders: targetOrders,
            company,
            dateFilterLabel,
            searchQuery: searchInput,
            lang,
            maskPhone,
          }),
        );
      }
    } finally {
      setExportingAll(false);
    }
  };

  const handleShareNativePrint = async () => {
    try {
      const targetOrders = await resolveAllOrdersForPrintOrExport();
      await shareOrdersPrintSheetNative({
        orders: targetOrders,
        company,
        dateFilterLabel,
        searchQuery: searchInput,
        lang,
        maskPhone,
      });
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    }
  };

  // Export Excel-ready UTF-8 CSV (fetches ALL matching orders!)
  const handleExportExcel = async () => {
    if (exportingAll) return;
    triggerHaptic('light');
    setExportingAll(true);
    try {
      const targetOrders = await resolveAllOrdersForPrintOrExport();
      if (targetOrders.length === 0) {
        showToast(t('no_orders'), { variant: 'info' });
        return;
      }
      const stamp = new Date().toISOString().slice(0, 10);
      const result = await exportOrdersCSV(
        targetOrders,
        `sheveils_orders_${stamp}.csv`,
        maskPhone,
      );
      triggerHaptic('success');
      showToast(
        result === 'shared'
          ? lang === 'bn'
            ? `${targetOrders.length}টি অর্ডার Excel ফাইল শেয়ার/সেভের জন্য প্রস্তুত`
            : `Prepared ${targetOrders.length} order(s) for Excel export`
          : lang === 'bn'
            ? `${targetOrders.length}টি অর্ডার Excel ফাইল ডাউনলোড হয়েছে`
            : `Exported ${targetOrders.length} order(s) to Excel CSV`,
      );
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    } finally {
      setExportingAll(false);
    }
  };

  // Support /orders?action=print shortcut from Business Tools menu
  useEffect(() => {
    if (searchParams.get('action') === 'print' && canExportPrint && !exportingAll) {
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
      void handleDirectPrint();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, canExportPrint]);

  return (
    <div className="space-y-2.5 pb-4">
      {/* Multi-Select Toolbar */}
      {selectionMode && (
        <div
          className={`sticky z-20 p-2.5 rounded-2xl bg-[var(--primary)] text-white flex items-center justify-between gap-2 shadow-lg ${
            isNativeApp()
              ? 'top-[calc(46px+max(env(safe-area-inset-top),18px))]'
              : 'top-[calc(46px+env(safe-area-inset-top))]'
          }`}
        >
          <span className="text-xs font-extrabold px-1">
            {t('selected_count', { n: selectedIds.size })}
          </span>
          <div className="flex items-center gap-1.5">
            {canExportPrint && (
              <>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="px-2.5 py-1.5 rounded-full bg-white/95 text-emerald-700 text-xs font-bold flex items-center gap-1 cursor-pointer tactile"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleDirectPrint}
                  className="px-3 py-1.5 rounded-full bg-white text-slate-900 text-xs font-bold flex items-center gap-1 cursor-pointer tactile"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t('print_selected')}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2.5 py-1.5 rounded-full bg-white/20 text-white text-xs font-bold flex items-center gap-1 cursor-pointer tactile"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Enlarged Smart Search Bar + Unified 3-Box Smart Action Dock */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            className={`w-[18px] h-[18px] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
              isSearching ? 'text-[var(--primary)]' : 'text-[var(--text-soft)]'
            }`}
          />
          <input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('search_placeholder')}
            aria-label={t('search_placeholder')}
            className={`w-full h-11 sm:h-12 pl-10 rounded-2xl glass-input text-[13.5px] sm:text-sm font-medium text-[var(--text)] placeholder:text-[var(--text-soft)]/80 focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25 focus:border-[var(--primary)]/50 transition-all ${
              searchInput ? 'pr-10' : 'pr-3.5'
            }`}
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSearchInput('');
                setDebouncedSearch('');
              }}
              aria-label={lang === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
              className="w-7 h-7 rounded-full bg-[var(--surface-2)] hover:bg-[var(--primary)]/15 text-[var(--text-soft)] hover:text-[var(--primary)] flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Unified 3-Action Smart Dock (Filter · Excel · Print) */}
        <div
          className={`h-11 sm:h-12 p-1 rounded-2xl glass-card flex items-center gap-1 shrink-0 ${
            canExportPrint ? '' : 'px-1'
          }`}
        >
          {/* 1. Smart Filter Box */}
          <button
            ref={filterBtnRef}
            type="button"
            aria-expanded={filterOpen}
            aria-haspopup="dialog"
            title={lang === 'bn' ? 'ফিল্টার' : 'Filter'}
            aria-label={lang === 'bn' ? 'ফিল্টার' : 'Filter'}
            onClick={() => {
              triggerHaptic('light');
              setFilterOpen((prev) => !prev);
            }}
            className={`relative h-9 sm:h-10 w-9 sm:w-auto sm:px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shrink-0 border transition-colors ${
              filterOpen || activeFilterCount > 0
                ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-xs'
                : 'bg-[var(--surface-2)]/80 hover:bg-[var(--primary)]/10 border-transparent text-[var(--text)]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{lang === 'bn' ? 'ফিল্টার' : 'Filter'}</span>
            {activeFilterCount > 0 && (
              <>
                <span className="sm:hidden absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9.5px] font-extrabold inline-flex items-center justify-center tabular-nums ring-2 ring-[var(--surface)]">
                  {activeFilterCount}
                </span>
                <span className="hidden sm:inline-flex min-w-[18px] h-[18px] px-1 rounded-full bg-white/25 text-white text-[10px] font-extrabold items-center justify-center tabular-nums">
                  {activeFilterCount}
                </span>
              </>
            )}
          </button>

          {canExportPrint && (
            <>
              {/* 2. Smart Excel Export Box */}
              <button
                type="button"
                disabled={exportingAll}
                onClick={handleExportExcel}
                title={lang === 'bn' ? 'Excel এক্সপোর্ট' : 'Export Excel'}
                aria-label={lang === 'bn' ? 'Excel এক্সপোর্ট' : 'Export Excel'}
                className="h-9 sm:h-10 w-9 sm:w-auto sm:px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shrink-0 transition-colors disabled:opacity-55"
              >
                {exportingAll ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {exportingAll ? (lang === 'bn' ? 'লোড...' : 'Busy...') : 'Excel'}
                </span>
              </button>

              {/* 3. Smart Print Box */}
              <button
                type="button"
                disabled={exportingAll}
                onClick={handleDirectPrint}
                title={t('print_list')}
                aria-label={t('print_list')}
                className="h-9 sm:h-10 w-9 sm:w-auto sm:px-3 rounded-xl bg-[var(--primary)]/12 hover:bg-[var(--primary)]/20 border border-[var(--primary)]/25 text-[var(--primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shrink-0 transition-colors disabled:opacity-55"
              >
                {exportingAll ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                ) : (
                  <Printer className="w-4 h-4 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {exportingAll ? (lang === 'bn' ? 'লোড...' : 'Busy...') : t('print_list')}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Smart Status Filter Strip with Counts (hides zero-count tabs while searching) */}
      {(!isSearching || (statusCounts.all ?? 0) > 0 || statusFilter !== 'all') && (
        <div data-no-swipe="true" className="glass-panel rounded-2xl p-1.5">
          <div
            ref={statusScrollRef}
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x py-0.5 px-0.5"
          >
            <button
              ref={(el) => {
                statusChipRefs.current['all'] = el;
              }}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                selectStatusFilter('all');
              }}
              className={`h-8 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === 'all'
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-xs'
                  : 'bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-soft)] hover:text-[var(--text)]'
              }`}
            >
              {statusFilter === 'all' && <Check className="w-3 h-3 shrink-0 stroke-[3]" />}
              <span>{lang === 'bn' ? 'সব' : 'All'}</span>
              <span
                className={`tabular-nums text-[10.5px] font-extrabold ${
                  statusFilter === 'all' ? 'text-white/90' : 'text-[var(--text-soft)]'
                }`}
              >
                ({statusCounts.all ?? 0})
              </span>
            </button>

            {ORDER_STATUSES.map((st) => {
              const isActive = statusFilter === st.value;
              const count = statusCounts[st.value] ?? 0;
              if (isSearching && count === 0 && !isActive) return null;
              return (
                <button
                  key={st.value}
                  ref={(el) => {
                    statusChipRefs.current[st.value] = el;
                  }}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    selectStatusFilter(st.value);
                  }}
                  className={`h-8 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? `${st.activeClass} ring-1 ring-black/10 dark:ring-white/20`
                      : st.pillClass
                  }`}
                >
                  {isActive ? (
                    <Check className="w-3 h-3 shrink-0 stroke-[3]" />
                  ) : (
                    <span className={`w-2 h-2 rounded-full shrink-0 ${st.dotClass}`} />
                  )}
                  <span>{lang === 'bn' ? st.labelBn : st.labelEn}</span>
                  <span className="tabular-nums text-[10.5px] font-extrabold opacity-85">
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Status Content Viewport */}
      <div className="relative w-full space-y-2.5">
          {/* Focused Search Result Header OR Live Summary Strip */}
          {isSearching ? (
            <div
              data-no-swipe="true"
              className="px-2.5 py-1.5 rounded-xl bg-[var(--primary)]/8 border border-[var(--primary)]/20 flex items-center justify-between gap-2 text-[11.5px] font-bold"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <Search className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                <span className="text-[var(--text)] tabular-nums shrink-0">
                  {(() => {
                    const shownCount =
                      statusFilter === 'order_cancelled' && cancelStageFilter !== 'all'
                        ? combinedVisibleOrders.filter((o) => getOrderCancelStage(o) === cancelStageFilter).length
                        : combinedVisibleOrders.length;
                    return lang === 'bn'
                      ? `${shownCount}টি ফলাফল`
                      : `${shownCount} match${shownCount === 1 ? '' : 'es'}`;
                  })()}
                </span>
                <span className="text-[var(--text-soft)] truncate">
                  · “{searchInput.trim()}”
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setSearchInput('');
                  setDebouncedSearch('');
                }}
                className="text-[11px] font-bold text-[var(--primary)] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
              >
                {lang === 'bn' ? 'সার্চ মুছুন' : 'Clear'}
              </button>
            </div>
          ) : (
            combinedVisibleOrders.length > 0 && (
              <div
                data-no-swipe="true"
                className="px-1 py-0.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--text-soft)] tabular-nums whitespace-nowrap"
              >
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1">
                  {statusFilter === 'order_cancelled' ? (
                    <>
                      <span className="font-bold text-rose-600 dark:text-rose-400 shrink-0">
                        {lang === 'bn'
                          ? `আগে: ${filteredSummary.preCancelledCount}টি (${fmtBDT(filteredSummary.preCancelledAmount)})`
                          : `Pre: ${filteredSummary.preCancelledCount} (${fmtBDT(filteredSummary.preCancelledAmount)})`}
                      </span>
                      <span className="shrink-0">·</span>
                      <span className="font-bold text-orange-600 dark:text-orange-400 shrink-0">
                        {lang === 'bn'
                          ? `পরে: ${filteredSummary.postCancelledCount}টি (${fmtBDT(filteredSummary.postCancelledAmount)})`
                          : `Post: ${filteredSummary.postCancelledCount} (${fmtBDT(filteredSummary.postCancelledAmount)})`}
                      </span>
                      <span className="text-[10px] opacity-80 shrink-0">
                        ({lang === 'bn' ? 'মোট' : 'Total'} {fmtBDT(filteredSummary.cancelledAmount)})
                      </span>
                    </>
                  ) : statusFilter === 'order_returned' ? (
                    <>
                      <span className="font-bold text-slate-600 dark:text-slate-300 shrink-0">
                        {lang === 'bn'
                          ? `${filteredSummary.returnedCount}টি রিটার্ন`
                          : `${filteredSummary.returnedCount} returned`}
                      </span>
                      <span className="shrink-0">·</span>
                      <span className="shrink-0">
                        {lang === 'bn' ? 'মোট' : 'Total'}{' '}
                        <strong className="text-[var(--text)]">
                          {fmtBDT(filteredSummary.returnedAmount)}
                        </strong>
                      </span>
                    </>
                  ) : (
                    <>
                      {dateFilter !== 'all' && (
                        <>
                          <span className="font-bold text-[var(--primary)] shrink-0">
                            {dateFilterLabel}
                          </span>
                          <span className="shrink-0">·</span>
                        </>
                      )}
                      <span className="font-bold text-[var(--text)] shrink-0">
                        {lang === 'bn'
                          ? `${filteredSummary.totalCount} অর্ডার`
                          : `${filteredSummary.totalCount} orders`}
                      </span>
                      <span className="shrink-0">·</span>
                      <span className="shrink-0">
                        {statusFilter === 'partly_delivered'
                          ? lang === 'bn'
                            ? 'আদায়'
                            : 'Collected'
                          : lang === 'bn'
                            ? 'বিক্রি'
                            : 'Sales'}{' '}
                        <strong className="text-[var(--text)]">{fmtBDT(filteredSummary.activeAmount)}</strong>
                      </span>
                      {filteredSummary.activeDue > 0 && (
                        <>
                          <span className="shrink-0">·</span>
                          <span className="text-amber-700 dark:text-amber-400 shrink-0">
                            {lang === 'bn' ? 'বাকি' : 'Due'}{' '}
                            <strong>{fmtBDT(filteredSummary.activeDue)}</strong>
                          </span>
                        </>
                      )}
                      {filteredSummary.cancelledCount > 0 && (
                        <>
                          <span className="shrink-0">·</span>
                          <span className="text-rose-600 dark:text-rose-400 shrink-0">
                            {lang === 'bn' ? 'ক্যানসেল' : 'Cancel'}{' '}
                            <strong>
                              {filteredSummary.cancelledCount} ({fmtBDT(filteredSummary.cancelledAmount)})
                            </strong>
                          </span>
                        </>
                      )}
                      {filteredSummary.returnedCount > 0 && (
                        <>
                          <span className="shrink-0">·</span>
                          <span className="text-[var(--text-muted)] shrink-0">
                            {lang === 'bn' ? 'রিটার্ন' : 'Return'}{' '}
                            <strong>
                              {filteredSummary.returnedCount} ({fmtBDT(filteredSummary.returnedAmount)})
                            </strong>
                          </span>
                        </>
                      )}
                    </>
                  )}
                </div>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setDateFilter('month');
                      selectStatusFilter('all');
                      setSourceFilter('all');
                      setStaffFilter('all');
                    }}
                    className="text-[11px] font-bold text-[var(--primary)] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {lang === 'bn' ? 'মুছুন' : 'Clear'}
                  </button>
                )}
              </div>
            )
          )}

          {/* Smart Partly Delivered Auto-Detector (shown exclusively on Order Delivered tab, hidden while searching) */}
          {!isSearching &&
            statusFilter === 'order_delivered' &&
            partlyDeliveredCandidates.length > 0 &&
            perms.change_order_status && (
              <div
                data-no-swipe="true"
                className="rounded-2xl border border-cyan-500/35 bg-cyan-500/[0.06] p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-cyan-800 dark:text-cyan-200">
                      {lang === 'bn'
                        ? `ডেলিভারিতে ${partlyDeliveredCandidates.length}টি অর্ডার Partly Delivered মনে হচ্ছে`
                        : `${partlyDeliveredCandidates.length} delivered order(s) look Partly Delivered`}
                    </div>
                    <div className="text-[11px] font-medium text-cyan-700/90 dark:text-cyan-300/85">
                      {lang === 'bn'
                        ? 'আংশিক পেমেন্ট বা নোটের ভিত্তিতে স্বয়ংক্রিয়ভাবে শনাক্ত করা হয়েছে'
                        : 'Auto-detected from partial payments or delivery notes'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowPartialDetector((v) => !v)}
                      className="h-8 px-3 rounded-xl bg-white dark:bg-slate-900 border border-cyan-500/40 text-cyan-800 dark:text-cyan-200 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      {showPartialDetector
                        ? lang === 'bn'
                          ? 'লুকান'
                          : 'Hide'
                        : lang === 'bn'
                          ? 'দেখুন ও মার্ক করুন'
                          : 'Review'}
                    </button>
                    <button
                      type="button"
                      disabled={bulkConvertingPartial}
                      onClick={handleMarkAllCandidatesPartlyDelivered}
                      className="h-8 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      {bulkConvertingPartial
                        ? lang === 'bn'
                          ? 'আপডেট হচ্ছে...'
                          : 'Moving...'
                        : lang === 'bn'
                          ? 'সব মার্ক করুন'
                          : 'Mark All'}
                    </button>
                  </div>
                </div>

                {showPartialDetector && (
                  <div className="divide-y divide-cyan-500/20 rounded-xl bg-white/85 dark:bg-slate-900/70 border border-cyan-500/20 max-h-60 overflow-y-auto">
                    {partlyDeliveredCandidates.slice(0, 40).map(({ order: co, reason }) => {
                      const bd = getPaymentBreakdown(co);
                      return (
                        <div
                          key={co.id}
                          className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(co)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="font-bold text-[var(--text)] truncate tabular-nums">
                              #{co.order_no > 0 ? co.order_no : '—'} · {co.name}
                            </div>
                            <div className="text-[10.5px] text-[var(--text-soft)] truncate tabular-nums">
                              {reason === 'note_keyword'
                                ? lang === 'bn'
                                  ? `নোট: ${co.notes}`
                                  : `Note: ${co.notes}`
                                : lang === 'bn'
                                  ? `আদায় ${fmtBDT(bd.totalPaid)} · বাকি ${fmtBDT(bd.dueAmount)}`
                                  : `Paid ${fmtBDT(bd.totalPaid)} · Due ${fmtBDT(bd.dueAmount)}`}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMarkSinglePartlyDelivered(co)}
                            className="h-7 px-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-[10.5px] font-bold cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            {lang === 'bn' ? 'মার্ক করুন' : 'Mark'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

          {/* Offline Queue Items */}
          {filteredQueueOrders.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
              {filteredQueueOrders.map((qo) => (
                <OrderCard
                  key={qo.id}
                  order={qo}
                  creatorName={qo.created_by ? staffNameMap.get(qo.created_by) : undefined}
                  maskPhone={maskPhone}
                  selectionMode={false}
                  selected={false}
                  onToggleSelect={handleNoop}
                  onLongPressSelect={handleNoop}
                  onOpenDetail={handleOpenDetail}
                  onRetryOffline={handleRetryOffline}
                />
              ))}
            </div>
          )}

          {/* Orders List — Compact Grid (0ms Instant Update) */}
          <div>
            {isLoading && combinedVisibleOrders.length === 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                {[1, 2, 3, 4].map((k) => (
                  <div key={k} className="h-32 rounded-2xl glass-card" />
                ))}
              </div>
            ) : isError && combinedVisibleOrders.length === 0 ? (
              <div className="glass-panel rounded-2xl p-6 text-center space-y-2.5 border-red-500/30">
                <div className="text-sm font-bold text-[var(--danger)]">
                  {lang === 'bn' ? 'অর্ডার লোড করতে সমস্যা হয়েছে' : 'Failed to load orders'}
                </div>
                <div className="text-xs text-[var(--text-soft)] break-words">
                  {(error as Error)?.message || t('error_generic')}
                </div>
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="px-4 py-2 rounded-full bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
                >
                  {t('retry')}
                </button>
              </div>
            ) : combinedVisibleOrders.length === 0 ? (
              <div className="glass-panel rounded-2xl p-8 text-center space-y-2">
                <div className="text-sm font-bold text-[var(--text)]">
                  {isSearching
                    ? lang === 'bn'
                      ? `“${searchInput.trim()}” এর সাথে কোনো অর্ডার মেলেনি`
                      : `No orders match “${searchInput.trim()}”`
                    : t('no_orders')}
                </div>
                <div className="text-xs text-[var(--text-soft)]">
                  {isSearching
                    ? lang === 'bn'
                      ? 'সঠিক #অর্ডার নম্বর, ফোন নম্বর অথবা নাম দিয়ে আবার খুঁজুন'
                      : 'Try an exact #order number, phone number, or customer name'
                    : t('no_orders_helper')}
                </div>
                {isSearching && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setSearchInput('');
                      setDebouncedSearch('');
                    }}
                    className="mt-1 px-4 py-1.5 rounded-full bg-[var(--primary)]/12 text-[var(--primary)] text-xs font-bold cursor-pointer tactile"
                  >
                    {lang === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
                  </button>
                )}
              </div>
            ) : (
              <>
                {statusFilter === 'order_cancelled' && (
                  <div className="flex items-center gap-1.5 flex-wrap pb-2">
                    {(
                      [
                        {
                          id: 'all',
                          label: lang === 'bn' ? `সব ক্যানসেল (${filteredSummary.cancelledCount})` : `All (${filteredSummary.cancelledCount})`,
                        },
                        {
                          id: 'pre_courier',
                          label:
                            lang === 'bn'
                              ? `কুরিয়ারের আগে (${filteredSummary.preCancelledCount})`
                              : `Pre-Courier (${filteredSummary.preCancelledCount})`,
                        },
                        {
                          id: 'post_courier',
                          label:
                            lang === 'bn'
                              ? `কুরিয়ারের পর (${filteredSummary.postCancelledCount})`
                              : `Post-Courier (${filteredSummary.postCancelledCount})`,
                        },
                      ] as const
                    ).map((chip) => {
                      const active = cancelStageFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setCancelStageFilter(chip.id);
                          }}
                          className={`h-7 px-2.5 rounded-full border text-[11px] font-bold cursor-pointer transition-colors ${
                            active
                              ? chip.id === 'post_courier'
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-rose-600 text-white border-rose-600'
                              : 'bg-[var(--surface)] text-[var(--text-soft)] border-[var(--border)] hover:text-[var(--text)]'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                  {(statusFilter === 'order_cancelled' && cancelStageFilter !== 'all'
                    ? orders.filter((o) => getOrderCancelStage(o) === cancelStageFilter)
                    : orders
                  ).map((order) => (
                    <OrderCard
                      key={order.id}
                      order={order}
                      creatorName={order.created_by ? staffNameMap.get(order.created_by) : undefined}
                      maskPhone={maskPhone}
                      selectionMode={selectionMode}
                      selected={selectedIds.has(order.id)}
                      onToggleSelect={toggleSelect}
                      onLongPressSelect={handleLongPressSelect}
                      onOpenDetail={handleOpenDetail}
                      onRetryOffline={handleRetryOffline}
                    />
                  ))}
                </div>

                {hasNextPage && statusFilter !== 'partly_delivered' && (
                  <div ref={loadMoreRef} className="pt-2 flex justify-center">
                    <button
                      type="button"
                      disabled={isFetchingNextPage}
                      onClick={() => fetchNextPage()}
                      className="px-5 py-2 rounded-full glass-card text-xs font-bold text-[var(--primary)] cursor-pointer tactile disabled:opacity-60"
                    >
                      {isFetchingNextPage ? '...' : t('load_more')}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
      </div>

      {/* Order Detail Modal (Instant 0ms Mount + Spring Exit) */}
      {!isPreview && (
        <OrderDetailModal
          order={activeDetailOrder}
          onClose={() => setDetailOrder(null)}
          onEdit={handleEditOrder}
        />
      )}

      {/* Solid Opaque Color-Coded Filter Dropdown Panel rendered in document.body Portal (z-[9999]) */}
      {!isPreview &&
        filterOpen &&
        filterCoords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999]" role="dialog" aria-modal="true">
            <div
              className="fixed inset-0 z-[9998] bg-black/25"
              onClick={() => setFilterOpen(false)}
              aria-hidden="true"
            />
            <div
              style={{
                position: 'fixed',
                top: filterCoords.top,
                left: filterCoords.left,
                width: filterCoords.width,
                maxHeight: filterCoords.maxHeight,
              }}
              className="z-[9999] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-4 space-y-4"
            >
              {/* Panel Header */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {lang === 'bn' ? 'অর্ডার ফিল্টার' : 'Filter Orders'}
                  </h3>
                  {activeFilterCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[10.5px] font-extrabold tabular-nums">
                      {activeFilterCount}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setDateFilter('month');
                        setStatusFilter('all');
                        setSourceFilter('all');
                        setStaffFilter('all');
                      }}
                      className="px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer tactile"
                    >
                      {lang === 'bn' ? 'রিসেট' : 'Reset'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setFilterOpen(false)}
                    aria-label="Close filters"
                    className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer tactile"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Date Range Filter */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-500 dark:text-slate-400">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{lang === 'bn' ? 'তারিখ' : 'Date Range'}</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['month', t('this_month')],
                      ['all', t('all_orders')],
                      ['today', t('today')],
                      ['week', t('last_7_days')],
                    ] as Array<[DateFilterKind, string]>
                  ).map(([df, label]) => {
                    const selected = dateFilter === df;
                    return (
                      <button
                        key={df}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setDateFilter(df);
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer tactile ${
                          selected
                            ? 'bg-indigo-50 dark:bg-indigo-500/20 border-indigo-400 dark:border-indigo-500 text-indigo-800 dark:text-indigo-200'
                            : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">{label}</span>
                        {selected && (
                          <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0 stroke-[2.75]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color-Coded Order Status Filter */}
              <div className="space-y-2">
                <div className="text-[11.5px] font-bold text-slate-500 dark:text-slate-400">
                  {lang === 'bn' ? 'স্ট্যাটাস' : 'Order Status'}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setStatusFilter('all');
                    }}
                    className={`col-span-2 px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer tactile ${
                      statusFilter === 'all'
                        ? 'bg-slate-100 dark:bg-slate-700 border-slate-400 dark:border-slate-500 text-slate-900 dark:text-white'
                        : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-slate-400" />
                      <span className="truncate">{lang === 'bn' ? 'সব স্ট্যাটাস' : 'All Status'}</span>
                    </span>
                    {statusFilter === 'all' && (
                      <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.75] text-slate-700 dark:text-white" />
                    )}
                  </button>

                  {ORDER_STATUSES.map((st) => {
                    const selected = statusFilter === st.value;
                    return (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setStatusFilter(selected ? 'all' : st.value);
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer tactile ${
                          selected
                            ? st.activeClass
                            : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              selected ? 'bg-white' : st.dotClass
                            }`}
                          />
                          <span className="truncate">{lang === 'bn' ? st.labelBn : st.labelEn}</span>
                        </span>
                        {selected && <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.75]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Order Source Filter */}
              <div className="space-y-2">
                <div className="text-[11.5px] font-bold text-slate-500 dark:text-slate-400">
                  {t('order_source')}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setSourceFilter('all');
                    }}
                    className={`col-span-2 px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer tactile ${
                      sourceFilter === 'all'
                        ? 'bg-blue-50 dark:bg-blue-500/20 border-blue-400 dark:border-blue-500 text-blue-800 dark:text-blue-200'
                        : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{lang === 'bn' ? 'সব সোর্স' : 'All Sources'}</span>
                    {sourceFilter === 'all' && (
                      <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0 stroke-[2.75]" />
                    )}
                  </button>

                  {ORDER_SOURCES.map((src) => {
                    const selected = sourceFilter === src.id;
                    const label = getSourceLabel(src.id, lang);
                    const sourceColorMap: Record<OrderSource, string> = {
                      messenger:
                        'bg-sky-50 dark:bg-sky-500/20 border-sky-400 dark:border-sky-500 text-sky-800 dark:text-sky-200',
                      whatsapp:
                        'bg-emerald-50 dark:bg-emerald-500/20 border-emerald-400 dark:border-emerald-500 text-emerald-800 dark:text-emerald-200',
                      instagram:
                        'bg-pink-50 dark:bg-pink-500/20 border-pink-400 dark:border-pink-500 text-pink-800 dark:text-pink-200',
                      tiktok:
                        'bg-fuchsia-50 dark:bg-fuchsia-500/20 border-fuchsia-400 dark:border-fuchsia-500 text-fuchsia-800 dark:text-fuchsia-200',
                      facebook:
                        'bg-blue-50 dark:bg-blue-500/20 border-blue-400 dark:border-blue-500 text-blue-800 dark:text-blue-200',
                      phone:
                        'bg-teal-50 dark:bg-teal-500/20 border-teal-400 dark:border-teal-500 text-teal-800 dark:text-teal-200',
                      other:
                        'bg-slate-100 dark:bg-slate-700 border-slate-400 dark:border-slate-500 text-slate-900 dark:text-white',
                    };
                    const sourceColor = sourceColorMap[src.id];

                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setSourceFilter(selected ? 'all' : src.id);
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer tactile ${
                          selected
                            ? sourceColor
                            : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <SourceIcon source={src.id} className="w-4 h-4 shrink-0" />
                          <span className="truncate">{label}</span>
                        </span>
                        {selected && <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.75]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Staff Filter (when authorized to view team orders) */}
              {canViewAllOrders && staffList.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-500 dark:text-slate-400">
                    <Users className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                    <span>{lang === 'bn' ? 'সদস্য অনুযায়ী' : 'Team Member'}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setStaffFilter('all');
                      }}
                      className={`col-span-2 px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer tactile ${
                        staffFilter === 'all'
                          ? 'bg-violet-50 dark:bg-violet-500/20 border-violet-400 dark:border-violet-500 text-violet-800 dark:text-violet-200'
                          : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{lang === 'bn' ? 'সবাই' : 'All Members'}</span>
                      {staffFilter === 'all' && (
                        <Check className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0 stroke-[2.75]" />
                      )}
                    </button>

                    {staffList.map((member) => {
                      const selected = staffFilter === member.id;
                      return (
                        <button
                          key={member.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setStaffFilter(selected ? 'all' : member.id);
                          }}
                          className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer tactile ${
                            selected
                              ? 'bg-violet-50 dark:bg-violet-500/20 border-violet-400 dark:border-violet-500 text-violet-800 dark:text-violet-200'
                              : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="truncate">{member.name}</span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0 stroke-[2.75]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Footer Done Button */}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setFilterOpen(false);
                }}
                className="w-full h-10 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-md"
              >
                <Check className="w-4 h-4" />
                <span>{lang === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Native Print Preview Modal (eagerly bundled for 0ms open) */}
      {!isPreview && nativePrintHtml && (
        <NativePrintPreviewModal
          html={nativePrintHtml}
          onClose={() => setNativePrintHtml(null)}
          onShareFallback={handleShareNativePrint}
        />
      )}
    </div>
  );
};

export default OrdersPage;
