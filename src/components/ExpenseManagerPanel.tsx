import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Receipt, Save, Trash2, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import { isNetworkError, refreshPendingQueueStats, useOwnerSettings } from '@/hooks/useAppData';
import { writeLocalJson } from '@/lib/localCache';
import { enqueuePendingAppAction } from '@/lib/offlineQueue';
import { supabase } from '@/lib/supabase';
import { triggerHaptic } from '@/lib/haptics';
import {
  EXPENSE_CATEGORIES,
  filterExpensesByRange,
  fmtBDT,
  formatDateShort,
  getDhakaTodayStr,
  getExpenseCategoryLabel,
} from '@/lib/format';
import type { ExpenseCategory, ExpenseEntry, OwnerSettings } from '@/types';
import { PortalSelect } from './PortalSelect';

interface ExpenseManagerPanelProps {
  pFrom?: string | null;
  pTo?: string | null;
  compact?: boolean;
}

export const ExpenseManagerPanel: React.FC<ExpenseManagerPanelProps> = ({
  pFrom = null,
  pTo = null,
  compact = false,
}) => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { data: ownerSettings } = useOwnerSettings();

  const todayStr = getDhakaTodayStr();
  const [date, setDate] = useState(todayStr);
  const [category, setCategory] = useState<ExpenseCategory>('packaging');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const allEntries = useMemo(
    () =>
      [...(ownerSettings?.expense?.entries || [])].sort((a, b) =>
        (b.date || '').localeCompare(a.date || '') ||
        (b.created_at || '').localeCompare(a.created_at || ''),
      ),
    [ownerSettings],
  );

  const visibleEntries = useMemo(
    () => filterExpensesByRange(allEntries, pFrom, pTo),
    [allEntries, pFrom, pTo],
  );

  const categoryTotals = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    for (const e of visibleEntries) {
      map.set(e.category, (map.get(e.category) || 0) + (Number(e.amount) || 0));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [visibleEntries]);

  const totalVisible = useMemo(
    () => visibleEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0),
    [visibleEntries],
  );

  const persistEntries = async (nextEntries: ExpenseEntry[]) => {
    const baseExpense = ownerSettings?.expense || {
      adDailyUsd: 10,
      usdRate: 150,
      wages: [],
    };
    const nextExpense = {
      ...baseExpense,
      entries: nextEntries,
    };
    const nextOwnerSettings: OwnerSettings = {
      id: ownerSettings?.id ?? 1,
      expense: nextExpense,
    };

    qc.setQueryData(['owner_settings'], nextOwnerSettings);
    writeLocalJson('owner_settings', nextOwnerSettings);

    const queueOfflineExpense = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'upsert_owner_settings',
        expense: nextExpense,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine) {
      await queueOfflineExpense();
      return;
    }

    try {
      const { error } = await supabase.from('owner_settings').upsert({
        id: 1,
        expense: nextExpense,
      });
      if (error) {
        if (isNetworkError(error)) {
          await queueOfflineExpense();
          return;
        }
        throw error;
      }
      await qc.invalidateQueries({ queryKey: ['owner_settings'] });
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOfflineExpense();
        return;
      }
      throw err;
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setDate(todayStr);
    setCategory('packaging');
    setAmount('');
    setNote('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = Math.max(0, Number(amount) || 0);
    if (numAmount <= 0) {
      showToast(lang === 'bn' ? 'সঠিক খরচের পরিমাণ লিখুন' : 'Enter a valid expense amount', {
        variant: 'error',
      });
      return;
    }

    setSaving(true);
    try {
      let nextEntries: ExpenseEntry[];
      if (editingId) {
        nextEntries = allEntries.map((item) =>
          item.id === editingId
            ? {
                ...item,
                date: date || todayStr,
                category,
                amount: numAmount,
                note: note.trim(),
              }
            : item,
        );
      } else {
        const entry: ExpenseEntry = {
          id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date: date || todayStr,
          category,
          amount: numAmount,
          note: note.trim(),
          created_at: new Date().toISOString(),
        };
        nextEntries = [entry, ...allEntries];
      }

      await persistEntries(nextEntries);
      triggerHaptic('success');
      resetForm();
      showToast(
        editingId
          ? lang === 'bn'
            ? 'খরচ আপডেট হয়েছে'
            : 'Expense updated'
          : lang === 'bn'
            ? 'খরচ যোগ হয়েছে'
            : 'Expense added',
      );
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (entry: ExpenseEntry) => {
    triggerHaptic('light');
    setEditingId(entry.id);
    setDate(entry.date || todayStr);
    setCategory(entry.category || 'other');
    setAmount(String(entry.amount || ''));
    setNote(entry.note || '');
  };

  const handleDelete = async (id: string) => {
    triggerHaptic('warning');
    setSaving(true);
    try {
      const nextEntries = allEntries.filter((e) => e.id !== id);
      await persistEntries(nextEntries);
      setConfirmDeleteId(null);
      if (editingId === id) resetForm();
      showToast(lang === 'bn' ? 'খরচ মুছে ফেলা হয়েছে' : 'Expense deleted');
    } catch (err) {
      showToast((err as Error).message || t('error_generic'), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-extrabold text-[var(--text)] flex items-center gap-1.5">
          <Receipt className="w-3.5 h-3.5 text-[var(--primary)]" />
          <span>{lang === 'bn' ? 'বিস্তারিত খরচের হিসাব' : 'Detailed Expense Tracker'}</span>
        </div>
        <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
          {fmtBDT(totalVisible)}
        </span>
      </div>

      {/* Add / Edit Expense Form */}
      <form onSubmit={handleSubmit} className="p-3 rounded-2xl glass-sub space-y-2">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-2.5 py-2 rounded-xl glass-input text-xs font-semibold text-[var(--text)]"
          />

          <PortalSelect
            compact
            value={category}
            onChange={(val) => setCategory(val as ExpenseCategory)}
            ariaLabel={lang === 'bn' ? 'খরচের খাত' : 'Expense Category'}
            options={EXPENSE_CATEGORIES.map((cat) => {
              const colors: Record<string, { dot: string; bg: string; text: string; check: string }> = {
                ads: {
                  dot: 'bg-blue-600',
                  bg: 'bg-blue-50 dark:bg-blue-500/20',
                  text: 'text-blue-800 dark:text-blue-200',
                  check: 'text-blue-600 dark:text-blue-400',
                },
                salary: {
                  dot: 'bg-indigo-600',
                  bg: 'bg-indigo-50 dark:bg-indigo-500/20',
                  text: 'text-indigo-800 dark:text-indigo-200',
                  check: 'text-indigo-600 dark:text-indigo-400',
                },
                packaging: {
                  dot: 'bg-amber-500',
                  bg: 'bg-amber-50 dark:bg-amber-500/20',
                  text: 'text-amber-800 dark:text-amber-200',
                  check: 'text-amber-600 dark:text-amber-400',
                },
                sourcing: {
                  dot: 'bg-emerald-600',
                  bg: 'bg-emerald-50 dark:bg-emerald-500/20',
                  text: 'text-emerald-800 dark:text-emerald-200',
                  check: 'text-emerald-600 dark:text-emerald-400',
                },
                delivery_loss: {
                  dot: 'bg-red-600',
                  bg: 'bg-red-50 dark:bg-red-500/20',
                  text: 'text-red-800 dark:text-red-200',
                  check: 'text-red-600 dark:text-red-400',
                },
                office: {
                  dot: 'bg-purple-600',
                  bg: 'bg-purple-50 dark:bg-purple-500/20',
                  text: 'text-purple-800 dark:text-purple-200',
                  check: 'text-purple-600 dark:text-purple-400',
                },
                other: {
                  dot: 'bg-slate-500',
                  bg: 'bg-slate-100 dark:bg-slate-700',
                  text: 'text-slate-900 dark:text-white',
                  check: 'text-slate-700 dark:text-white',
                },
              };
              const c = colors[cat.id] || colors.other;
              return {
                value: cat.id,
                label: lang === 'bn' ? cat.bn : cat.en,
                dotClass: c.dot,
                activeBgClass: c.bg,
                activeTextClass: c.text,
                checkClass: c.check,
              };
            })}
          />

          <input
            type="number"
            min={1}
            step="1"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={lang === 'bn' ? 'টাকা (৳)' : 'Amount (৳)'}
            className="col-span-2 sm:col-span-1 px-2.5 py-2 rounded-xl glass-input text-xs font-bold tabular-nums text-[var(--text)]"
          />
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              lang === 'bn'
                ? 'খরচের বিবরণ (যেমন: পলি ব্যাগ, বুস্ট বিল, কুরিয়ার রিটার্ন)...'
                : 'Expense note (e.g. poly bags, ad bill, return loss)...'
            }
            className="flex-1 px-3 py-2 rounded-xl glass-input text-xs text-[var(--text)]"
          />

          <button
            type="submit"
            disabled={saving}
            className="px-3.5 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer tactile shrink-0 disabled:opacity-60"
          >
            {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>
              {editingId
                ? t('save')
                : lang === 'bn'
                  ? 'যোগ'
                  : 'Add'}
            </span>
          </button>

          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-2.5 py-2 rounded-xl glass-card text-xs font-bold text-[var(--text-soft)] cursor-pointer tactile shrink-0"
              title={t('cancel')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </form>

      {/* Category Summary Chips */}
      {categoryTotals.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {categoryTotals.map(([cat, sum]) => (
            <span
              key={cat}
              className="px-2.5 py-1 rounded-full glass-sub text-[11px] font-bold text-[var(--text)] tabular-nums"
            >
              {getExpenseCategoryLabel(cat, lang)}: {fmtBDT(sum)}
            </span>
          ))}
        </div>
      )}

      {/* Expense Entries List */}
      {visibleEntries.length === 0 ? (
        <div className="text-[11.5px] text-[var(--text-soft)] py-2 text-center glass-sub rounded-2xl">
          {lang === 'bn'
            ? 'এই সময়সীমায় কোনো বাড়তি খরচ এন্ট্রি নেই'
            : 'No expense entries logged for this period'}
        </div>
      ) : (
        <div className={`space-y-1.5 ${compact ? 'max-h-56 overflow-y-auto pr-0.5' : 'max-h-72 overflow-y-auto pr-0.5'}`}>
          {visibleEntries.map((entry) => (
            <div
              key={entry.id}
              className="p-2.5 rounded-2xl glass-sub flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold text-[var(--text)]">
                    {getExpenseCategoryLabel(entry.category, lang)}
                  </span>
                  <span className="text-[10.5px] text-[var(--text-soft)] tabular-nums">
                    · {formatDateShort(entry.date, lang)}
                  </span>
                </div>
                {entry.note && (
                  <div className="text-[11px] text-[var(--text-soft)] truncate mt-0.5">
                    {entry.note}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mr-1">
                  {fmtBDT(entry.amount)}
                </span>

                {confirmDeleteId === entry.id ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleDelete(entry.id)}
                      className="px-2 py-1 rounded-lg bg-red-600 text-white text-[10.5px] font-bold cursor-pointer tactile"
                    >
                      {lang === 'bn' ? 'নিশ্চিত' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1 rounded-lg glass-card text-[10.5px] font-bold text-[var(--text-soft)] cursor-pointer"
                    >
                      {t('cancel')}
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleEdit(entry)}
                      title={t('edit')}
                      className="w-7 h-7 rounded-xl glass-card text-[var(--primary)] flex items-center justify-center cursor-pointer tactile"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('warning');
                        setConfirmDeleteId(entry.id);
                      }}
                      title={t('delete')}
                      className="w-7 h-7 rounded-xl bg-red-500/12 text-[var(--danger)] flex items-center justify-center cursor-pointer tactile"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
