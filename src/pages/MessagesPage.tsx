import React, { useState } from 'react';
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
import { supabase } from '@/lib/supabase';
import { copyTextNativeOrWeb } from '@/lib/native';
import type { SavedMessage } from '@/types';

export const MessagesPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const { data: messages = [], isLoading, isError, refetch } = useSavedMessages();

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  const [editing, setEditing] = useState<SavedMessage | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');

  const invalidate = () => qc.invalidateQueries({ queryKey: ['saved_messages'] });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSaving(true);
    try {
      const nextSort = messages.length > 0 ? Math.max(...messages.map((m) => m.sort)) + 1 : 0;
      const { error } = await supabase.from('saved_messages').insert({
        title: title.trim(),
        body: body.trim(),
        sort: nextSort,
      });
      if (error) throw error;
      setTitle('');
      setBody('');
      await invalidate();
      showToast(t('added'));
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editing || !editTitle.trim() || !editBody.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('saved_messages')
        .update({ title: editTitle.trim(), body: editBody.trim() })
        .eq('id', editing.id);
      if (error) throw error;
      setEditing(null);
      await invalidate();
      showToast(lang === 'bn' ? 'মেসেজ আপডেট হয়েছে' : 'Message updated');
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const { error } = await supabase.from('saved_messages').delete().eq('id', id);
      if (error) throw error;
      await invalidate();
      showToast(lang === 'bn' ? 'ডিলিট হয়েছে' : 'Deleted', { variant: 'info' });
    } catch (err) {
      showToast((err as Error).message, { variant: 'error' });
    }
  };

  const handleSwap = async (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= messages.length) return;
    const a = messages[idx];
    const b = messages[targetIdx];
    try {
      await Promise.all([
        supabase.from('saved_messages').update({ sort: b.sort }).eq('id', a.id),
        supabase.from('saved_messages').update({ sort: a.sort }).eq('id', b.id),
      ]);
      await invalidate();
    } catch (err) {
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
      <form
        onSubmit={handleAdd}
        className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5"
      >
        <h2 className="text-xs font-bold text-[var(--text-soft)] uppercase tracking-wide">
          {t('saved_messages')}
        </h2>
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('msg_title')}
          className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
        />
        <textarea
          rows={3}
          required
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t('msg_text')}
          className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs leading-relaxed text-[var(--text)] focus:outline-none focus:border-[var(--primary)] resize-none"
        />
        <button
          type="submit"
          disabled={saving}
          className="w-full py-2.5 rounded-xl bg-[#0866FF] hover:bg-[#0052CC] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />
          <span>{t('add_message')}</span>
        </button>
      </form>

      {/* Saved Messages List */}
      {isLoading ? (
        <div className="h-32 rounded-2xl bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
      ) : isError ? (
        <div className="bg-[var(--surface)] border border-red-500/30 rounded-2xl p-5 text-center space-y-2">
          <div className="text-xs font-bold text-[var(--danger)]">{t('error_generic')}</div>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-4 py-1.5 rounded-xl bg-[#0866FF] text-white text-xs font-bold cursor-pointer"
          >
            {t('retry')}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {messages.map((m, idx) => (
            <div
              key={m.id}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--text)] truncate">{m.title}</h3>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleSwap(idx, -1)}
                    className="w-7 h-7 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center text-[var(--text-soft)] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === messages.length - 1}
                    onClick={() => handleSwap(idx, 1)}
                    className="w-7 h-7 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center text-[var(--text-soft)] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(m);
                      setEditTitle(m.title);
                      setEditBody(m.body);
                    }}
                    className="w-7 h-7 rounded-lg bg-blue-500/10 text-[var(--primary)] flex items-center justify-center cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(m.id)}
                    className="w-7 h-7 rounded-lg bg-red-500/10 text-[var(--danger)] flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <pre className="bg-[var(--surface-2)] border border-[var(--border)] rounded-xl p-2.5 text-xs whitespace-pre-wrap font-sans text-[var(--text)]">
                {m.body}
              </pre>

              <button
                type="button"
                onClick={() => handleCopy(m.body)}
                className="w-full py-2 rounded-xl bg-[#0866FF]/10 text-[var(--primary)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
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
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
          onClick={() => setEditing(null)}
        >
          <div
            className="w-full max-w-md bg-[var(--surface)] rounded-t-2xl sm:rounded-2xl border border-[var(--border)] p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text)]">{t('edit')}</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-sm font-semibold text-[var(--text)]"
            />
            <textarea
              rows={5}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] text-xs text-[var(--text)] resize-none"
            />
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveEdit}
              className="w-full py-3 rounded-xl bg-[#0866FF] text-white text-sm font-bold cursor-pointer"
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
