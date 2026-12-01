import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  Image as ImageIcon,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import {
  type DateFilterKind,
  triggerSyncNow,
  useDeletedOrders,
  useOrdersInfinite,
  usePendingQueueOrders,
  useRestoreOrder,
  useSettings,
  useSoftDeleteOrder,
} from '@/hooks/useAppData';
import { ORDER_SOURCES } from '@/components/SourceBadge';
import { OrderCard } from '@/components/OrderCard';
import { OrderDetailModal } from '@/components/OrderDetailModal';
import {
  downloadReceiptImage,
  downloadReceiptPdf,
  printSingleReceipt,
} from '@/lib/receipt';
import { downloadOrdersTablePdf, printOrdersTable } from '@/lib/printOrders';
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

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilterKind>('all');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<OrderSource | 'all'>('all');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectionMode = selectedIds.size > 0;

  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [busyReceipt, setBusyReceipt] = useState<'img' | 'pdf' | 'tablePdf' | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedSearch(searchInput), 300);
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

  const orders = useMemo(
    () => (data?.pages || []).flatMap((p) => p.items),
    [data],
  );

  // Keep detail modal synchronized when an order updates
  const activeDetailOrder = useMemo(() => {
    if (!detailOrder) return null;
    return orders.find((o) => o.id === detailOrder.id) || detailOrder;
  }, [detailOrder, orders]);

  // IntersectionObserver for smooth infinite scroll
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
      { rootMargin: '220px' },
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

  const handleDeleteOrder = async (order: Order) => {
    try {
      await softDeleteOrder.mutateAsync(order.id);
      showToast(
        lang === 'bn'
          ? `অর্ডার #${order.order_no} মুছে ফেলা হয়েছে`
          : `Order #${order.order_no} deleted`,
        {
          variant: 'info',
          durationMs: 6000,
          actionLabel: t('undo'),
          onAction: async () => {
            try {
              await restoreOrder.mutateAsync(order.id);
              showToast(lang === 'bn' ? 'অর্ডার ফিরিয়ে আনা হয়েছে' : 'Order restored');
            } catch {
              showToast(t('error_generic'), { variant: 'error' });
            }
          },
        },
      );
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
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

  const handleDownloadTablePdf = async (orientation: 'landscape' | 'portrait') => {
    if (ordersToPrint.length === 0) return;
    setBusyReceipt('tablePdf');
    try {
      await downloadOrdersTablePdf({
        orders: ordersToPrint,
        orientation,
        company,
        dateFilterLabel,
        searchQuery: debouncedSearch,
        lang,
      });
      setPrintModalOpen(false);
      showToast(lang === 'bn' ? 'টেবিল PDF তৈরি হয়েছে' : 'Table PDF ready');
    } catch {
      showToast(t('error_generic'), { variant: 'error' });
    } finally {
      setBusyReceipt(null);
    }
  };

  const handlePrintTable = (orientation: 'landscape' | 'portrait') => {
    if (ordersToPrint.length === 0) return;
    setPrintModalOpen(false);
    printOrdersTable({
      orders: ordersToPrint,
      orientation,
      company,
      dateFilterLabel,
      searchQuery: debouncedSearch,
      lang,
    });
  };

  return (
    <div className="space-y-3 pb-4">
      {/* Multi-Select Toolbar */}
      {selectionMode && (
        <div className="sticky top-[56px] z-20 p-2.5 rounded-xl bg-gradient-to-r from-[#5B2EFF] to-[#7B3FE4] text-white flex items-center justify-between gap-2 shadow-md">
          <span className="text-xs font-extrabold px-1">
            {t('selected_count', { n: selectedIds.size })}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPrintModalOpen(true)}
              className="px-2.5 py-1.5 rounded-lg bg-white text-[#1A1A4E] text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('print_selected')}</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2.5 py-1.5 rounded-lg bg-white/20 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t('cancel')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Search + Print + Trash Header */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('search_placeholder')}
            className="w-full pl-9 pr-8 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs sm:text-sm text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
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
          onClick={() => setPrintModalOpen(true)}
          title={t('print_list')}
          className="h-10 px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Printer className="w-4 h-4 text-[var(--primary)]" />
          <span className="hidden sm:inline">{t('print_list')}</span>
        </button>

        <button
          type="button"
          onClick={() => setTrashModalOpen(true)}
          title={t('trash_orders')}
          className="h-10 w-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text-soft)] flex items-center justify-center cursor-pointer shrink-0"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Filter Bar */}
      <div className="space-y-2">
        {/* Date Pills + Source Dropdown */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 shrink-0">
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
                  className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap border ${
                    dateFilter === df
                      ? 'bg-[#0866FF] border-[#0866FF] text-white'
                      : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-soft)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as OrderSource | 'all')}
            aria-label={t('order_source')}
            className="px-2.5 py-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] shrink-0"
          >
            <option value="all">{lang === 'bn' ? 'সব উৎস' : 'All Sources'}</option>
            {ORDER_SOURCES.map((s) => (
              <option key={s.id} value={s.id}>
                {lang === 'bn' ? s.labelBn : s.labelEn}
              </option>
            ))}
          </select>
        </div>

        {/* Status Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(['all', 'pending', 'confirmed', 'delivered', 'cancelled'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 rounded-full text-[11.5px] font-bold cursor-pointer whitespace-nowrap border ${
                statusFilter === st
                  ? 'bg-[#1A1A4E] dark:bg-[#0866FF] border-transparent text-white'
                  : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-soft)]'
              }`}
            >
              {st === 'all' ? t('all_orders') : t(`st_${st}`)}
            </button>
          ))}
        </div>
      </div>

      {/* Offline Queue Items */}
      {queueOrders.length > 0 && (
        <div className="space-y-2.5">
          {queueOrders.map((qo) => (
            <OrderCard
              key={qo.id}
              order={qo}
              selectionMode={false}
              selected={false}
              onToggleSelect={() => {}}
              onLongPressSelect={() => {}}
              onOpenDetail={() => {}}
              onOpenReceipt={() => {}}
              onEdit={() => {}}
              onDelete={() => {}}
              onRetryOffline={() => triggerSyncNow()}
            />
          ))}
        </div>
      )}

      {/* Orders List */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-44 rounded-2xl bg-[var(--surface)] border border-[var(--border)] animate-pulse"
            />
          ))}
        </div>
      ) : isError ? (
        <div className="bg-[var(--surface)] border border-red-500/30 rounded-2xl p-6 text-center space-y-2.5">
          <div className="text-sm font-bold text-[var(--danger)]">
            {lang === 'bn' ? 'অর্ডার লোড করতে সমস্যা হয়েছে' : 'Failed to load orders'}
          </div>
          <div className="text-xs text-[var(--text-soft)] break-words">
            {(error as Error)?.message || t('error_generic')}
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-4 py-2 rounded-xl bg-[#0866FF] text-white text-xs font-bold cursor-pointer"
          >
            {t('retry')}
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 text-center">
          <div className="text-sm font-bold text-[var(--text)]">{t('no_orders')}</div>
          <div className="text-xs text-[var(--text-soft)] mt-1">{t('no_orders_helper')}</div>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              selectionMode={selectionMode}
              selected={selectedIds.has(order.id)}
              onToggleSelect={toggleSelect}
              onLongPressSelect={handleLongPressSelect}
              onOpenDetail={setDetailOrder}
              onOpenReceipt={setReceiptOrder}
              onEdit={handleEditOrder}
              onDelete={handleDeleteOrder}
            />
          ))}

          {hasNextPage && (
            <div ref={loadMoreRef} className="pt-1 flex justify-center">
              <button
                type="button"
                disabled={isFetchingNextPage}
                onClick={() => fetchNextPage()}
                className="px-5 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-bold text-[var(--primary)] cursor-pointer disabled:opacity-60"
              >
                {isFetchingNextPage ? '...' : t('load_more')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Order Detail Modal */}
      <OrderDetailModal
        order={activeDetailOrder}
        company={company}
        onClose={() => setDetailOrder(null)}
        onEdit={handleEditOrder}
        onDelete={handleDeleteOrder}
      />

      {/* Quick Receipt Modal (from OrderCard Receipt button) */}
      {receiptOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
          onClick={() => setReceiptOrder(null)}
        >
          <div
            className="w-full max-w-sm bg-[var(--surface)] rounded-t-2xl sm:rounded-2xl border border-[var(--border)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto sm:hidden" />
            <div className="text-center">
              <h3 className="text-base font-bold text-[var(--text)]">
                #{receiptOrder.order_no} — {t('receipt_btn')}
              </h3>
              <p className="text-xs text-[var(--text-soft)] mt-0.5">
                {receiptOrder.name} · {fmtBDT(receiptOrder.total)}
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                disabled={busyReceipt !== null}
                onClick={async () => {
                  setBusyReceipt('img');
                  try {
                    await downloadReceiptImage(receiptOrder, company, lang, isNativeApp());
                    setReceiptOrder(null);
                    showToast(lang === 'bn' ? 'রিসিপ্ট ছবি তৈরি হয়েছে' : 'Receipt image ready');
                  } catch {
                    showToast(t('error_generic'), { variant: 'error' });
                  } finally {
                    setBusyReceipt(null);
                  }
                }}
                className="w-full py-3 rounded-xl bg-[#0866FF] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>{busyReceipt === 'img' ? '...' : t('receipt_img')}</span>
              </button>
              <button
                type="button"
                disabled={busyReceipt !== null}
                onClick={async () => {
                  setBusyReceipt('pdf');
                  try {
                    await downloadReceiptPdf(receiptOrder, company, lang, isNativeApp());
                    setReceiptOrder(null);
                    showToast(lang === 'bn' ? 'রিসিপ্ট PDF তৈরি হয়েছে' : 'Receipt PDF ready');
                  } catch {
                    showToast(t('error_generic'), { variant: 'error' });
                  } finally {
                    setBusyReceipt(null);
                  }
                }}
                className="w-full py-3 rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>{busyReceipt === 'pdf' ? '...' : t('receipt_pdf')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  printSingleReceipt(receiptOrder, company, lang);
                  setReceiptOrder(null);
                }}
                className="w-full py-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{t('receipt_print')}</span>
              </button>
              <button
                type="button"
                onClick={() => setReceiptOrder(null)}
                className="w-full py-2 text-xs font-semibold text-[var(--text-soft)] cursor-pointer"
              >
                {t('close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print Options Modal */}
      {printModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
          onClick={() => setPrintModalOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[var(--surface)] rounded-t-2xl sm:rounded-2xl border border-[var(--border)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto sm:hidden" />
            <div className="text-center">
              <h3 className="text-base font-bold text-[var(--text)]">{t('print_options')}</h3>
              <p className="text-xs text-[var(--text-soft)] mt-1">
                {t('print_choose')} ({ordersToPrint.length})
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => handlePrintTable('landscape')}
                className="w-full py-3 rounded-xl bg-[#0866FF] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{t('landscape')}</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintTable('portrait')}
                className="w-full py-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{t('portrait')}</span>
              </button>
              <button
                type="button"
                disabled={busyReceipt === 'tablePdf'}
                onClick={() => handleDownloadTablePdf('landscape')}
                className="w-full py-3 rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>{busyReceipt === 'tablePdf' ? '...' : t('download_table_pdf')}</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintModalOpen(false)}
                className="w-full py-2 text-xs font-semibold text-[var(--text-soft)] cursor-pointer"
              >
                {t('close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Trash / 30-Day Restore Modal */}
      {trashModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
          onClick={() => setTrashModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-[var(--surface)] rounded-t-2xl sm:rounded-2xl border border-[var(--border)] p-5 max-h-[85vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-[var(--text)]">{t('trash_orders')}</h3>
              <button
                type="button"
                onClick={() => setTrashModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-soft)] cursor-pointer"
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
                    className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-between gap-2"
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
                      onClick={async () => {
                        try {
                          await restoreOrder.mutateAsync(doOrder.id);
                          showToast(lang === 'bn' ? 'রিস্টোর হয়েছে' : 'Restored');
                        } catch (err) {
                          showToast((err as Error).message, { variant: 'error' });
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0866FF] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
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
    </div>
  );
};

export default OrdersPage;
