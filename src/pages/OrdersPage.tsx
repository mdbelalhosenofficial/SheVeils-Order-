import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import {
  Calendar,
  Check,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import {
  type DateFilterKind,
  filterOrdersLocally,
  getDefaultOrdersQueryKey,
  triggerSyncNow,
  useDeletedOrders,
  useOrdersInfinite,
  usePendingQueueOrders,
  useRestoreOrder,
  useSettings,
  useSoftDeleteOrder,
  useStaffList,
} from '@/hooks/useAppData';
import { readCachedOrdersSnapshot } from '@/lib/localCache';
import { ORDER_SOURCES, SourceIcon, getSourceLabel } from '@/components/SourceBadge';
import { OrderCard } from '@/components/OrderCard';
import {
  buildOrdersPrintHtml,
  hasNativePrintBridge,
  printOrdersTable,
  shareOrdersPrintSheetNative,
} from '@/lib/printOrders';
import { exportOrdersCSV } from '@/lib/exportData';
import { isNativeApp } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import { fmtBDT, formatDateShort } from '@/lib/format';
import type { Order, OrderSource, OrderStatus } from '@/types';

const OrderDetailModal = lazy(() =>
  import('@/components/OrderDetailModal').then((m) => ({ default: m.OrderDetailModal })),
);
const NativePrintPreviewModal = lazy(() => import('@/components/NativePrintPreviewModal'));

const DEFAULT_COMPANY = {
  name: 'SheVeils',
  address: 'Dhaka, Bangladesh',
  phone: '',
  logo_path: '',
};

export const OrdersPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { user, isOwner } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilterKind>('all');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<OrderSource | 'all'>('all');
  const [staffFilter, setStaffFilter] = useState<string>('all');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectionMode = selectedIds.size > 0;

  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [nativePrintHtml, setNativePrintHtml] = useState<string | null>(null);

  const [filterOpen, setFilterOpen] = useState(false);
  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const [filterCoords, setFilterCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const activeFilterCount =
    (dateFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (sourceFilter !== 'all' ? 1 : 0) +
    (isOwner && staffFilter !== 'all' ? 1 : 0);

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
    const id = window.setTimeout(() => setDebouncedSearch(searchInput), 220);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  const { data: settings } = useSettings();
  const company = settings?.company || DEFAULT_COMPANY;
  const { data: staffList = [] } = useStaffList();

  const { queueOrders } = usePendingQueueOrders();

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
    staffFilter: isOwner ? staffFilter : undefined,
  });

  const { data: deletedOrders = [], isLoading: deletedLoading } = useDeletedOrders(trashModalOpen);
  const softDeleteOrder = useSoftDeleteOrder();
  const restoreOrder = useRestoreOrder();

  // Instant 0ms client-side filtered fallback from cached orders while server query updates
  const orders = useMemo(() => {
    const userId = user?.id || '';
    const serverItems = (data?.pages || []).flatMap((p) => p.items);
    if (data && searchInput === debouncedSearch) {
      if (!isOwner) {
        return userId ? serverItems.filter((o) => o.created_by === userId) : [];
      }
      if (staffFilter !== 'all') {
        return serverItems.filter((o) => o.created_by === staffFilter);
      }
      return serverItems;
    }

    const defaultCached = userId
      ? qc.getQueryData<InfiniteData<{ items: Order[] }>>([...getDefaultOrdersQueryKey(userId, isOwner)])
      : undefined;
    const pool =
      serverItems.length > 0
        ? serverItems
        : defaultCached?.pages.flatMap((p) => p.items) || readCachedOrdersSnapshot(userId) || [];

    return filterOrdersLocally(
      pool,
      {
        search: searchInput,
        dateFilter,
        statusFilter,
        sourceFilter,
        staffFilter: isOwner ? staffFilter : 'all',
      },
      { userId, isOwner },
    );
  }, [data, dateFilter, debouncedSearch, isOwner, qc, searchInput, sourceFilter, staffFilter, statusFilter, user?.id]);

  // Keep detail modal synchronized immediately on 0ms optimistic updates
  const activeDetailOrder = useMemo(() => {
    if (!detailOrder) return null;
    return orders.find((o) => o.id === detailOrder.id) || detailOrder;
  }, [detailOrder, orders]);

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

  const handleDeleteOrder = useCallback(
    (order: Order) => {
      triggerHaptic('warning');
      softDeleteOrder.mutate(order.id, {
        onError: (err) => {
          showToast((err as Error).message, { variant: 'error' });
        },
      });
      showToast(
        lang === 'bn'
          ? `অর্ডার #${order.order_no} মুছে ফেলা হয়েছে`
          : `Order #${order.order_no} deleted`,
        {
          variant: 'info',
          durationMs: 6000,
          actionLabel: t('undo'),
          onAction: () => {
            restoreOrder.mutate(order.id, {
              onSuccess: () => {
                showToast(lang === 'bn' ? 'অর্ডার ফিরিয়ে আনা হয়েছে' : 'Order restored');
              },
              onError: () => {
                showToast(t('error_generic'), { variant: 'error' });
              },
            });
          },
        },
      );
    },
    [lang, restoreOrder, showToast, softDeleteOrder, t],
  );

  const handleEditOrder = useCallback(
    (order: Order) => {
      triggerHaptic('light');
      navigate('/new', { state: { editOrder: order } });
    },
    [navigate],
  );

  const ordersToPrint = useMemo(() => {
    if (selectedIds.size > 0) {
      return orders.filter((o) => selectedIds.has(o.id));
    }
    return orders;
  }, [orders, selectedIds]);

  const dateFilterLabel = useMemo(() => {
    if (dateFilter === 'today') return t('today');
    if (dateFilter === 'week') return t('last_7_days');
    if (dateFilter === 'month') return t('this_month');
    return t('all_orders');
  }, [dateFilter, t]);

  // Direct A4 Portrait Print (Android PrintManager on APK, window.print on Web; Preview Modal fallback if bridge absent)
  const handleDirectPrint = () => {
    triggerHaptic('light');
    if (ordersToPrint.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    if (isNativeApp() && !hasNativePrintBridge()) {
      const html = buildOrdersPrintHtml({
        orders: ordersToPrint,
        company,
        dateFilterLabel,
        searchQuery: searchInput,
        lang,
      });
      setNativePrintHtml(html);
      return;
    }
    printOrdersTable({
      orders: ordersToPrint,
      company,
      dateFilterLabel,
      searchQuery: searchInput,
      lang,
    });
  };

  const handleShareNativePrint = async () => {
    try {
      await shareOrdersPrintSheetNative({
        orders: ordersToPrint,
        company,
        dateFilterLabel,
        searchQuery: searchInput,
        lang,
      });
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    }
  };

  // Export Excel-ready UTF-8 CSV (with BOM for Bangla & Formula Phone formatting)
  const handleExportExcel = async () => {
    triggerHaptic('light');
    if (ordersToPrint.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const result = await exportOrdersCSV(ordersToPrint, `sheveils_orders_${stamp}.csv`);
      triggerHaptic('success');
      showToast(
        result === 'shared'
          ? lang === 'bn'
            ? `${ordersToPrint.length}টি অর্ডার Excel ফাইল শেয়ার/সেভের জন্য প্রস্তুত`
            : `Prepared ${ordersToPrint.length} order(s) for Excel export`
          : lang === 'bn'
            ? `${ordersToPrint.length}টি অর্ডার Excel ফাইল ডাউনলোড হয়েছে`
            : `Exported ${ordersToPrint.length} order(s) to Excel CSV`,
      );
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    }
  };

  return (
    <div className="space-y-2.5 pb-4">
      {/* Multi-Select Toolbar */}
      {selectionMode && (
        <div
          className={`sticky z-20 p-2.5 rounded-2xl bg-[var(--primary)] text-white flex items-center justify-between gap-2 shadow-lg ${
            isNativeApp()
              ? 'top-[calc(54px+max(env(safe-area-inset-top),28px))]'
              : 'top-[calc(54px+env(safe-area-inset-top))]'
          }`}
        >
          <span className="text-xs font-extrabold px-1">
            {t('selected_count', { n: selectedIds.size })}
          </span>
          <div className="flex items-center gap-1.5">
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

      {/* Glass Search + Filter Button + Excel + Direct Print + Trash Header */}
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('search_placeholder')}
            className="w-full pl-9 pr-7 py-2.5 rounded-2xl glass-input text-xs sm:text-sm text-[var(--text)]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-soft)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Compact Filter Button with Active Filter Count Badge */}
        <button
          ref={filterBtnRef}
          type="button"
          aria-expanded={filterOpen}
          aria-haspopup="dialog"
          onClick={() => {
            triggerHaptic('light');
            setFilterOpen((prev) => !prev);
          }}
          className={`h-10 px-2.5 sm:px-3 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tactile shrink-0 border transition-colors ${
            filterOpen || activeFilterCount > 0
              ? 'bg-[var(--primary)]/14 border-[var(--primary)]/45 text-[var(--primary)]'
              : 'glass-card border-transparent text-[var(--text)]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span>{lang === 'bn' ? 'ফিল্টার' : 'Filter'}</span>
          {activeFilterCount > 0 && (
            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--primary)] text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums shadow-xs">
              {activeFilterCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={handleExportExcel}
          title={lang === 'bn' ? 'Excel এক্সপোর্ট' : 'Export Excel'}
          aria-label={lang === 'bn' ? 'Excel এক্সপোর্ট' : 'Export Excel'}
          className="h-10 w-9 sm:w-auto sm:px-3 rounded-2xl glass-card text-emerald-700 dark:text-emerald-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shrink-0"
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">{lang === 'bn' ? 'Excel' : 'Export Excel'}</span>
        </button>

        <button
          type="button"
          onClick={handleDirectPrint}
          title={t('print_list')}
          aria-label={t('print_list')}
          className="h-10 w-9 sm:w-auto sm:px-3 rounded-2xl glass-card text-[var(--text)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shrink-0"
        >
          <Printer className="w-4 h-4 text-[var(--primary)] shrink-0" />
          <span className="hidden sm:inline">{t('print_list')}</span>
        </button>

        <button
          type="button"
          onClick={() => setTrashModalOpen(true)}
          title={t('trash_orders')}
          aria-label={t('trash_orders')}
          className="h-10 w-9 sm:w-10 rounded-2xl glass-card text-[var(--text-soft)] flex items-center justify-center cursor-pointer tactile shrink-0"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Single Horizontal Scrollable Row for Color-Coded Primary Status Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            {
              id: 'all',
              label: lang === 'bn' ? 'সব' : 'All',
              activeCls: 'bg-[var(--primary)] text-white border-transparent shadow-sm',
              idleCls: 'glass-card text-[var(--text-soft)] border-transparent',
              dotCls: '',
            },
            {
              id: 'pending',
              label: lang === 'bn' ? 'পেন্ডিং' : 'Pending',
              activeCls: 'bg-amber-500 text-white border-amber-500 shadow-sm',
              idleCls:
                'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300',
              dotCls: 'bg-amber-500',
            },
            {
              id: 'confirmed',
              label: lang === 'bn' ? 'কনফার্মড' : 'Confirmed',
              activeCls: 'bg-blue-600 text-white border-blue-600 shadow-sm',
              idleCls:
                'bg-blue-500/10 border-blue-500/30 text-blue-800 dark:text-blue-300',
              dotCls: 'bg-blue-600',
            },
            {
              id: 'delivered',
              label: lang === 'bn' ? 'ডেলিভারড' : 'Delivered',
              activeCls: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
              idleCls:
                'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300',
              dotCls: 'bg-emerald-600',
            },
            {
              id: 'cancelled',
              label: lang === 'bn' ? 'ক্যানসেল' : 'Cancelled',
              activeCls: 'bg-red-600 text-white border-red-600 shadow-sm',
              idleCls:
                'bg-red-500/10 border-red-500/30 text-red-800 dark:text-red-300',
              dotCls: 'bg-red-600',
            },
          ] as const
        ).map((chip) => {
          const isActive = statusFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setStatusFilter(chip.id);
              }}
              className={`h-8 px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 tactile ${
                isActive ? chip.activeCls : chip.idleCls
              }`}
            >
              {chip.dotCls && !isActive && (
                <span className={`w-2 h-2 rounded-full shrink-0 ${chip.dotCls}`} />
              )}
              <span>{chip.label}</span>
            </button>
          );
        })}
      </div>

      {/* Offline Queue Items */}
      {queueOrders.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          {queueOrders.map((qo) => (
            <OrderCard
              key={qo.id}
              order={qo}
              selectionMode={false}
              selected={false}
              onToggleSelect={handleNoop}
              onLongPressSelect={handleNoop}
              onOpenDetail={handleNoop}
              onRetryOffline={handleRetryOffline}
            />
          ))}
        </div>
      )}

      {/* Orders List — Compact Grid (3-4 cards per mobile viewport, 2 cols on desktop) */}
      {isLoading && orders.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-32 rounded-2xl glass-card animate-pulse" />
          ))}
        </div>
      ) : isError && orders.length === 0 ? (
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
      ) : orders.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center">
          <div className="text-sm font-bold text-[var(--text)]">{t('no_orders')}</div>
          <div className="text-xs text-[var(--text-soft)] mt-1">{t('no_orders_helper')}</div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {orders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                selectionMode={selectionMode}
                selected={selectedIds.has(order.id)}
                onToggleSelect={toggleSelect}
                onLongPressSelect={handleLongPressSelect}
                onOpenDetail={handleOpenDetail}
              />
            ))}
          </div>

          {hasNextPage && (
            <div ref={loadMoreRef} className="pt-1 flex justify-center">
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

      {/* Order Detail Modal (Lazy Mounted) */}
      {activeDetailOrder && (
        <Suspense fallback={null}>
          <OrderDetailModal
            order={activeDetailOrder}
            onClose={() => setDetailOrder(null)}
            onEdit={handleEditOrder}
            onDelete={handleDeleteOrder}
          />
        </Suspense>
      )}

      {/* Trash / 30-Day Restore Modal */}
      {trashModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setTrashModalOpen(false)}
        >
          <div
            className="w-full max-w-lg glass-modal rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto mb-3 sm:hidden" />
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-[var(--text)]">{t('trash_orders')}</h3>
              <button
                type="button"
                onClick={() => setTrashModalOpen(false)}
                className="w-8 h-8 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] cursor-pointer tactile"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {deletedLoading ? (
              <div className="py-8 text-center text-xs text-[var(--text-soft)]">...</div>
            ) : deletedOrders.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-soft)]">
                {lang === 'bn' ? 'মুছে ফেলা কোনো অর্ডার নেই' : 'No deleted orders in last 30 days'}
              </div>
            ) : (
              <div className="space-y-2">
                {deletedOrders.map((doOrder) => (
                  <div
                    key={doOrder.id}
                    className="p-3 rounded-2xl glass-sub flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--text)] truncate">
                        #{doOrder.order_no} · {doOrder.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-soft)] tabular-nums">
                        {doOrder.phone} · {fmtBDT(doOrder.total)} ·{' '}
                        {doOrder.deleted_at ? formatDateShort(doOrder.deleted_at, lang) : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={restoreOrder.isPending}
                      onClick={() => {
                        restoreOrder.mutate(doOrder.id, {
                          onSuccess: () => showToast(lang === 'bn' ? 'রিস্টোর হয়েছে' : 'Restored'),
                          onError: (err) => showToast((err as Error).message, { variant: 'error' }),
                        });
                      }}
                      className="px-3 py-1.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer tactile shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{t('restore')}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Solid Opaque Color-Coded Filter Dropdown Panel rendered in document.body Portal (z-[9999]) */}
      {filterOpen &&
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
                        setDateFilter('all');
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
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{lang === 'bn' ? 'তারিখ' : 'Date Range'}</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['all', t('all_orders')],
                      ['today', t('today')],
                      ['week', t('last_7_days')],
                      ['month', t('this_month')],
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
                <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  {lang === 'bn' ? 'স্ট্যাটাস' : 'Order Status'}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      {
                        id: 'all',
                        label: lang === 'bn' ? 'সব স্ট্যাটাস' : 'All Status',
                        dot: 'bg-slate-400',
                        active:
                          'bg-slate-100 dark:bg-slate-700 border-slate-400 dark:border-slate-500 text-slate-900 dark:text-white',
                        check: 'text-slate-700 dark:text-white',
                      },
                      {
                        id: 'pending',
                        label: lang === 'bn' ? 'পেন্ডিং' : 'Pending',
                        dot: 'bg-amber-500',
                        active:
                          'bg-amber-50 dark:bg-amber-500/20 border-amber-400 dark:border-amber-500 text-amber-800 dark:text-amber-200',
                        check: 'text-amber-600 dark:text-amber-400',
                      },
                      {
                        id: 'confirmed',
                        label: lang === 'bn' ? 'কনফার্মড' : 'Confirmed',
                        dot: 'bg-blue-600',
                        active:
                          'bg-blue-50 dark:bg-blue-500/20 border-blue-400 dark:border-blue-500 text-blue-800 dark:text-blue-200',
                        check: 'text-blue-600 dark:text-blue-400',
                      },
                      {
                        id: 'delivered',
                        label: lang === 'bn' ? 'ডেলিভারড' : 'Delivered',
                        dot: 'bg-emerald-600',
                        active:
                          'bg-emerald-50 dark:bg-emerald-500/20 border-emerald-400 dark:border-emerald-500 text-emerald-800 dark:text-emerald-200',
                        check: 'text-emerald-600 dark:text-emerald-400',
                      },
                      {
                        id: 'cancelled',
                        label: lang === 'bn' ? 'ক্যানসেল' : 'Cancelled',
                        dot: 'bg-red-600',
                        active:
                          'bg-red-50 dark:bg-red-500/20 border-red-400 dark:border-red-500 text-red-800 dark:text-red-200',
                        check: 'text-red-600 dark:text-red-400',
                      },
                    ] as const
                  ).map((st) => {
                    const selected = statusFilter === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setStatusFilter(st.id);
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 cursor-pointer tactile ${
                          st.id === 'all' ? 'col-span-2' : ''
                        } ${
                          selected
                            ? st.active
                            : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${st.dot}`} />
                          <span className="truncate">{st.label}</span>
                        </span>
                        {selected && (
                          <Check className={`w-3.5 h-3.5 shrink-0 stroke-[2.75] ${st.check}`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Order Source Filter */}
              <div className="space-y-2">
                <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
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

              {/* Owner-Only Staff Filter */}
              {isOwner && staffList.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <Users className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                    <span>{lang === 'bn' ? 'স্টাফ অনুযায়ী' : 'Staff Member'}</span>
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
                      <span>{lang === 'bn' ? 'সব স্টাফ' : 'All Staff'}</span>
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
                className="w-full h-10 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-md"
              >
                <Check className="w-4 h-4" />
                <span>{lang === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Lazy Native Android Print Preview Modal */}
      {nativePrintHtml && (
        <Suspense fallback={null}>
          <NativePrintPreviewModal
            html={nativePrintHtml}
            onClose={() => setNativePrintHtml(null)}
            onShareFallback={handleShareNativePrint}
          />
        </Suspense>
      )}
    </div>
  );
};

export default OrdersPage;
