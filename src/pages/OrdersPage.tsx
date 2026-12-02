import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import {
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import {
  type DateFilterKind,
  filterOrdersLocally,
  triggerSyncNow,
  useDeletedOrders,
  useOrdersInfinite,
  usePendingQueueOrders,
  useRestoreOrder,
  useSettings,
  useSoftDeleteOrder,
} from '@/hooks/useAppData';
import { readCachedOrdersSnapshot } from '@/lib/localCache';
import { ORDER_SOURCES, SourceIcon, getSourceLabel } from '@/components/SourceBadge';
import { OrderCard } from '@/components/OrderCard';
import { OrderDetailModal } from '@/components/OrderDetailModal';
import {
  buildOrdersPrintHtml,
  printOrdersTable,
  shareOrdersPrintSheetNative,
} from '@/lib/printOrders';
import { exportOrdersCSV } from '@/lib/exportData';
import { isNativeApp } from '@/lib/native';
import { fmtBDT, formatDateShort } from '@/lib/format';
import type { Order, OrderSource, OrderStatus } from '@/types';

const DEFAULT_COMPANY = {
  name: 'SheVeils',
  address: 'Dhaka, Bangladesh',
  phone: '',
  logo_path: '',
};

export const OrdersPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilterKind>('all');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<OrderSource | 'all'>('all');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectionMode = selectedIds.size > 0;

  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [nativePrintHtml, setNativePrintHtml] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedSearch(searchInput), 220);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  const { data: settings } = useSettings();
  const company = settings?.company || DEFAULT_COMPANY;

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
  });

  const { data: deletedOrders = [], isLoading: deletedLoading } = useDeletedOrders(trashModalOpen);
  const softDeleteOrder = useSoftDeleteOrder();
  const restoreOrder = useRestoreOrder();

  // Instant 0ms client-side filtered fallback from cached orders while server query updates
  const orders = useMemo(() => {
    const serverItems = (data?.pages || []).flatMap((p) => p.items);
    if (data && searchInput === debouncedSearch) {
      return serverItems;
    }

    const defaultCached = qc.getQueryData<InfiniteData<{ items: Order[] }>>([
      'orders',
      '',
      'all',
      'all',
      'all',
    ]);
    const pool =
      serverItems.length > 0
        ? serverItems
        : defaultCached?.pages.flatMap((p) => p.items) || readCachedOrdersSnapshot() || [];

    return filterOrdersLocally(pool, {
      search: searchInput,
      dateFilter,
      statusFilter,
      sourceFilter,
    });
  }, [data, dateFilter, debouncedSearch, qc, searchInput, sourceFilter, statusFilter]);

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

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleLongPressSelect = (id: string) => {
    setSelectedIds((prev) => new Set(prev).add(id));
  };

  const handleDeleteOrder = (order: Order) => {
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
  };

  const handleEditOrder = (order: Order) => {
    navigate('/', { state: { editOrder: order } });
  };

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

  // Direct A4 Portrait Print on Web; In-app Print Preview + Chrome Share on Android APK
  const handleDirectPrint = () => {
    if (ordersToPrint.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    if (isNativeApp()) {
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
    if (ordersToPrint.length === 0) {
      showToast(t('no_orders'), { variant: 'info' });
      return;
    }
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const result = await exportOrdersCSV(ordersToPrint, `sheveils_orders_${stamp}.csv`);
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
        <div className="sticky top-[56px] z-20 p-2.5 rounded-2xl bg-[var(--primary)] text-white flex items-center justify-between gap-2 shadow-lg">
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

      {/* Glass Search + Direct Print + Trash Header */}
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('search_placeholder')}
            className="w-full pl-9 pr-8 py-2.5 rounded-2xl glass-input text-xs sm:text-sm text-[var(--text)]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-soft)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleExportExcel}
          title={lang === 'bn' ? 'Excel এক্সপোর্ট' : 'Export Excel'}
          aria-label={lang === 'bn' ? 'Excel এক্সপোর্ট' : 'Export Excel'}
          className="h-10 px-2.5 sm:px-3 rounded-2xl glass-card text-emerald-700 dark:text-emerald-400 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tactile shrink-0"
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">{lang === 'bn' ? 'Excel' : 'Export Excel'}</span>
        </button>

        <button
          type="button"
          onClick={handleDirectPrint}
          title={t('print_list')}
          aria-label={t('print_list')}
          className="h-10 px-2.5 sm:px-3 rounded-2xl glass-card text-[var(--text)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tactile shrink-0"
        >
          <Printer className="w-4 h-4 text-[var(--primary)] shrink-0" />
          <span className="hidden sm:inline">{t('print_list')}</span>
        </button>

        <button
          type="button"
          onClick={() => setTrashModalOpen(true)}
          title={t('trash_orders')}
          aria-label={t('trash_orders')}
          className="h-10 w-10 rounded-2xl glass-card text-[var(--text-soft)] flex items-center justify-center cursor-pointer tactile shrink-0"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Material Glass Filter Bar — Wrapped cleanly so All Status never clips */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5 pr-1">
          {(['all', 'today', 'week', 'month'] as DateFilterKind[]).map((df) => {
            const label =
              df === 'all'
                ? t('all_orders')
                : df === 'today'
                  ? t('today')
                  : df === 'week'
                    ? t('last_7_days')
                    : t('this_month');
            return (
              <button
                key={df}
                type="button"
                onClick={() => setDateFilter(df)}
                className={`px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap tactile ${
                  dateFilter === df
                    ? 'bg-[var(--primary)] text-white shadow-sm'
                    : 'glass-card text-[var(--text-soft)]'
                }`}
              >
                {label}
              </button>
            );
          })}

          <span className="h-4 w-px bg-[var(--border-strong)] mx-0.5 shrink-0" aria-hidden="true" />

          {/* Status Pills */}
          {(['all', 'pending', 'confirmed', 'delivered', 'cancelled'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap tactile ${
                statusFilter === st
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                  : 'glass-card text-[var(--text-soft)]'
              }`}
            >
              {st === 'all' ? (lang === 'bn' ? 'সব স্ট্যাটাস' : 'All Status') : t(`st_${st}`)}
            </button>
          ))}
        </div>

        {/* Visual Icon-Only Brand Source Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setSourceFilter('all')}
            className={`h-8 px-3 rounded-full text-[11.5px] font-bold cursor-pointer whitespace-nowrap tactile ${
              sourceFilter === 'all'
                ? 'bg-[var(--primary)] text-white shadow-sm'
                : 'glass-card text-[var(--text-soft)]'
            }`}
          >
            {lang === 'bn' ? 'সব উৎস' : 'All'}
          </button>
          {ORDER_SOURCES.map((src) => {
            const active = sourceFilter === src.id;
            const label = getSourceLabel(src.id, lang);
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => setSourceFilter(active ? 'all' : src.id)}
                title={label}
                aria-label={label}
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer tactile ${
                  active
                    ? 'glass-panel ring-2 ring-[var(--primary)] scale-105'
                    : 'glass-card opacity-80 hover:opacity-100'
                }`}
              >
                <SourceIcon source={src.id} className="w-4 h-4" />
              </button>
            );
          })}
        </div>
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
              onToggleSelect={() => {}}
              onLongPressSelect={() => {}}
              onOpenDetail={() => {}}
              onEdit={() => {}}
              onDelete={() => {}}
              onRetryOffline={() => triggerSyncNow()}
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
                onOpenDetail={setDetailOrder}
                onEdit={handleEditOrder}
                onDelete={handleDeleteOrder}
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

      {/* Order Detail Modal */}
      <OrderDetailModal
        order={activeDetailOrder}
        onClose={() => setDetailOrder(null)}
        onEdit={handleEditOrder}
        onDelete={handleDeleteOrder}
      />

      {/* Trash / 30-Day Restore Modal */}
      {trashModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setTrashModalOpen(false)}
        >
          <div
            className="w-full max-w-lg glass-modal rounded-t-3xl sm:rounded-3xl p-5 max-h-[85vh] overflow-y-auto"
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

      {/* Native Android Print Preview Modal */}
      {nativePrintHtml && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3"
          onClick={() => setNativePrintHtml(null)}
        >
          <div
            className="w-full max-w-2xl h-[86vh] glass-modal rounded-3xl p-4 flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[var(--text)]">
                {lang === 'bn' ? 'অর্ডার রিপোর্ট প্রিভিউ (A4)' : 'Order Report Preview (A4)'}
              </h3>
              <button
                type="button"
                onClick={() => setNativePrintHtml(null)}
                className="w-8 h-8 rounded-full glass-sub flex items-center justify-center text-[var(--text-soft)] cursor-pointer tactile"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-white">
              <iframe
                title="Print Preview"
                srcDoc={nativePrintHtml}
                className="w-full h-full border-0"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleShareNativePrint}
                className="flex-1 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-md"
              >
                <Share2 className="w-4 h-4" />
                <span>
                  {lang === 'bn'
                    ? 'প্রিন্ট / Chrome-এ শেয়ার করুন'
                    : 'Share / Open in Chrome to Print'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setNativePrintHtml(null)}
                className="px-4 py-2.5 rounded-full glass-sub text-xs font-bold text-[var(--text)] cursor-pointer tactile"
              >
                {t('close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrdersPage;
