import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import { useSavedMessages } from '@/hooks/useAppData';
import { writeLocalJson } from '@/lib/localCache';
import { supabase } from '@/lib/supabase';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import type { SavedMessage } from '@/types';

export const MessagesPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { data: messages = [], isLoading, isError, refetch } = useSavedMessages();

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const [editing, setEditing] = useState<SavedMessage | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [adding, setAdding] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const swapVersionRef = useRef(0);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['saved_messages'] });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adding || !title.trim() || !body.trim()) return;
    setAdding(true);
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    const currentList = qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages;
    const nextSort =
      currentList.length > 0 ? Math.max(...currentList.map((m) => Number(m.sort) || 0)) + 1 : 0;

    // 0ms optimistic update
    const tempId = `temp-${Date.now()}`;
    const prevList = currentList;
    const optimisticList = [
      ...currentList,
      { id: tempId, title: cleanTitle, body: cleanBody, sort: nextSort },
    ];
    qc.setQueryData<SavedMessage[]>(['saved_messages'], optimisticList);
    writeLocalJson('messages', optimisticList);
    setTitle('');
    setBody('');
    triggerHaptic('success');
    showToast(t('added'));

    try {
      const { data: inserted, error } = await supabase
        .from('saved_messages')
        .insert({
          title: cleanTitle,
          body: cleanBody,
          sort: nextSort,
        })
        .select('id, title, body, sort')
        .single();
      if (error) throw error;
      if (inserted) {
        const latest = qc.getQueryData<SavedMessage[]>(['saved_messages']) || optimisticList;
        const synced = latest.map((m) => (m.id === tempId ? (inserted as SavedMessage) : m));
        qc.setQueryData<SavedMessage[]>(['saved_messages'], synced);
        writeLocalJson('messages', synced);
      }
      await invalidate();
    } catch (err) {
      qc.setQueryData<SavedMessage[]>(['saved_messages'], prevList);
      writeLocalJson('messages', prevList);
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setAdding(false);
    }
  };

  const handleSaveEdit = async () => {
    if (savingEdit || !editing || !editTitle.trim() || !editBody.trim()) return;
    setSavingEdit(true);
    const cleanTitle = editTitle.trim();
    const cleanBody = editBody.trim();
    const targetId = editing.id;
    const currentList = qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages;
    const prevList = currentList;
    const nextList = currentList.map((m) =>
      m.id === targetId ? { ...m, title: cleanTitle, body: cleanBody } : m,
    );
    qc.setQueryData<SavedMessage[]>(['saved_messages'], nextList);
    writeLocalJson('messages', nextList);
    setEditing(null);
    triggerHaptic('success');
    showToast(lang === 'bn' ? 'মেসেজ আপডেট হয়েছে' : 'Message updated');

    try {
      if (targetId.startsWith('temp-')) {
        await invalidate();
        return;
      }
      const { error } = await supabase
        .from('saved_messages')
        .update({ title: cleanTitle, body: cleanBody })
        .eq('id', targetId);
      if (error) throw error;
      await invalidate();
    } catch (err) {
      qc.setQueryData<SavedMessage[]>(['saved_messages'], prevList);
      writeLocalJson('messages', prevList);
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: string) => {
    const currentList = qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages;
    const prevList = currentList;
    const nextList = currentList
      .filter((m) => m.id !== id)
      .map((m, i) => ({ ...m, sort: i }));
    qc.setQueryData<SavedMessage[]>(['saved_messages'], nextList);
    writeLocalJson('messages', nextList);
    triggerHaptic('warning');
    showToast(lang === 'bn' ? 'ডিলিট হয়েছে' : 'Deleted', { variant: 'info' });

    try {
      if (id.startsWith('temp-')) return;
      const { error } = await supabase.from('saved_messages').delete().eq('id', id);
      if (error) throw error;
      await invalidate();
    } catch (err) {
      qc.setQueryData<SavedMessage[]>(['saved_messages'], prevList);
      writeLocalJson('messages', prevList);
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleSwap = async (idx: number, dir: -1 | 1) => {
    const current = qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= current.length) return;

    const prevList = current;
    const swapped = [...current];
    const tmp = swapped[idx];
    swapped[idx] = swapped[targetIdx];
    swapped[targetIdx] = tmp;

    // Sequentially re-index ALL messages (0, 1, 2, ...) so duplicate/zero sort values never break swaps
    const reindexed = swapped.map((m, i) => ({ ...m, sort: i }));
    const version = ++swapVersionRef.current;

    qc.setQueryData<SavedMessage[]>(['saved_messages'], reindexed);
    writeLocalJson('messages', reindexed);
    triggerHaptic('light');

    const persistRows = reindexed.filter((m) => !m.id.startsWith('temp-'));
    if (persistRows.length === 0) return;

    try {
      const results = await Promise.all(
        persistRows.map((m) =>
          supabase.from('saved_messages').update({ sort: m.sort }).eq('id', m.id),
        ),
      );
      const firstErr = results.find((r) => r.error)?.error;
      if (firstErr) throw firstErr;
      if (swapVersionRef.current === version) {
        await invalidate();
      }
    } catch (err) {
      if (swapVersionRef.current === version) {
        qc.setQueryData<SavedMessage[]>(['saved_messages'], prevList);
        writeLocalJson('messages', prevList);
      }
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleCopy = async (text: string) => {
    const ok = await copyTextNativeOrWeb(text);
    if (ok) showToast(t('copied'));
  };

  return (
    <div className="space-y-3 pb-4">
      {/* Add New Saved Message */}
      <form onSubmit={handleAdd} className="glass-panel rounded-3xl p-3.5 space-y-2.5">
        <h2 className="text-[11px] font-bold text-[var(--text-soft)] uppercase tracking-wider">
          {t('saved_messages')}
        </h2>
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('msg_title')}
          className="w-full px-3.5 py-2.5 rounded-2xl glass-input text-sm font-semibold text-[var(--text)]"
        />
        <textarea
          rows={3}
          required
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t('msg_text')}
          className="w-full px-3.5 py-2 rounded-2xl glass-input text-xs leading-relaxed text-[var(--text)] resize-none"
        />
        <button
          type="submit"
          disabled={adding}
          className="w-full py-2.5 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-sm disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />
          <span>{t('add_message')}</span>
        </button>
      </form>

      {/* Saved Messages List */}
      {isLoading && messages.length === 0 ? (
        <div className="h-32 rounded-3xl glass-card animate-pulse" />
      ) : isError && messages.length === 0 ? (
        <div className="glass-panel border-red-500/30 rounded-3xl p-5 text-center space-y-2">
          <div className="text-xs font-bold text-[var(--danger)]">{t('error_generic')}</div>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-4 py-1.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
          >
            {t('retry')}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {messages.map((m, idx) => (
            <div key={m.id} className="glass-card rounded-3xl p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--text)] truncate">{m.title}</h3>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleSwap(idx, -1)}
                    className="w-7 h-7 rounded-xl glass-sub flex items-center justify-center text-[var(--text-soft)] disabled:opacity-35 cursor-pointer tactile"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === messages.length - 1}
                    onClick={() => handleSwap(idx, 1)}
                    className="w-7 h-7 rounded-xl glass-sub flex items-center justify-center text-[var(--text-soft)] disabled:opacity-35 cursor-pointer tactile"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  {confirmDeleteId === m.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          handleDelete(m.id);
                        }}
                        className="px-2 py-1 rounded-xl bg-red-600 text-white text-[10.5px] font-bold cursor-pointer tactile"
                      >
                        {lang === 'bn' ? 'মুছুন' : 'Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded-xl glass-sub text-[10.5px] font-bold text-[var(--text-soft)] cursor-pointer tactile"
                      >
                        {t('cancel')}
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(m);
                          setEditTitle(m.title);
                          setEditBody(m.body);
                        }}
                        aria-label={t('edit')}
                        className="w-8 h-8 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center cursor-pointer tactile"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('warning');
                          setConfirmDeleteId(m.id);
                        }}
                        aria-label={t('delete')}
                        className="w-8 h-8 rounded-xl bg-red-500/12 text-[var(--danger)] flex items-center justify-center cursor-pointer tactile"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <pre className="glass-sub rounded-2xl p-3 text-xs whitespace-pre-wrap font-sans text-[var(--text)] leading-relaxed">
                {m.body}
              </pre>

              <button
                type="button"
                onClick={() => handleCopy(m.body)}
                className="w-full py-2.5 rounded-2xl bg-[var(--primary)]/12 hover:bg-[var(--primary)]/18 text-[var(--primary)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{t('copy_message')}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Edit Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center"
          onClick={() => setEditing(null)}
        >
          <div
            className="w-full max-w-md glass-modal rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[var(--border-strong)] rounded-full mx-auto mb-1 sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text)]">{t('edit')}</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="w-8 h-8 rounded-full glass-sub flex items-center justify-center cursor-pointer tactile"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl glass-input text-sm font-semibold text-[var(--text)]"
            />
            <textarea
              rows={5}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              className="w-full px-3.5 py-2 rounded-2xl glass-input text-xs text-[var(--text)] resize-none"
            />
            <button
              type="button"
              disabled={savingEdit}
              onClick={handleSaveEdit}
              className="w-full py-3 rounded-2xl bg-[var(--primary)] text-white text-sm font-bold cursor-pointer tactile disabled:opacity-60"
            >
              {t('save')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MessagesPage;
