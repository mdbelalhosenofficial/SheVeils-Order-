import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  ChevronDown,
  Copy,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import { isNetworkError, refreshPendingQueueStats, useSavedMessages } from '@/hooks/useAppData';
import { writeLocalJson } from '@/lib/localCache';
import { enqueuePendingAppAction } from '@/lib/offlineQueue';
import { supabase } from '@/lib/supabase';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import { QuotationModal } from '@/components/QuotationModal';
import { DailyNotepad } from '@/components/DailyNotepad';
import { TeamChatPanel } from '@/components/TeamChatPanel';
import { useTeamMessages } from '@/hooks/useTeamChat';
import { setStudioLaunchPayload } from '@/lib/studioBridge';
import type { SavedMessage } from '@/types';

type WorkspaceSubTab = 'chat' | 'messages' | 'notepad';

export const MessagesPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { showToast } = useToast();
  const { perms } = usePermissions();
  const canManageMessages = perms.manage_messages;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: messages = [], isLoading, isError, refetch } = useSavedMessages();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab');
  const resolvedTab: WorkspaceSubTab =
    tabParam === 'chat' || tabParam === 'notepad' || tabParam === 'messages'
      ? tabParam
      : 'chat';

  const { unreadCounts } = useTeamMessages();
  const [activeTab, setActiveTab] = useState<WorkspaceSubTab>(resolvedTab);

  useEffect(() => {
    if (tabParam === 'catalog') {
      setStudioLaunchPayload({ startBlank: true, openProducts: true, returnTo: '/messages' });
      navigate('/studio', { replace: true });
      return;
    }
    setActiveTab(resolvedTab);
  }, [navigate, resolvedTab, tabParam]);

  const selectSubTab = (tab: WorkspaceSubTab) => {
    setActiveTab(tab);
    if (tab === 'chat') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab }, { replace: true });
    }
  };
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const [editing, setEditing] = useState<SavedMessage | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [adding, setAdding] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const swapVersionRef = useRef(0);

  const quickSnippets = useMemo(
    () => [
      {
        label: lang === 'bn' ? 'সালাম' : 'Greeting',
        text: 'আসসালামু আলাইকুম, SheVeils থেকে বলছি।',
      },
      {
        label: lang === 'bn' ? 'কনফার্ম' : 'Confirmed',
        text: 'আপনার অর্ডারটি কনফার্ম করা হয়েছে।',
      },
      {
        label: lang === 'bn' ? 'পার্সেল প্রেরণ' : 'Dispatched',
        text: 'আপনার পার্সেলটি কুরিয়ারে পাঠানো হয়েছে, ডেলিভারি ম্যান কল দিলে অনুগ্রহ করে রিসিভ করবেন।',
      },
      {
        label: lang === 'bn' ? 'ধন্যবাদ' : 'Thank you',
        text: 'ধন্যবাদ সাথে থাকার জন্য।',
      },
    ],
    [lang],
  );

  const appendSnippet = (current: string, snippet: string) => {
    const trimmed = current.trimEnd();
    return trimmed ? `${trimmed}\n${snippet}` : snippet;
  };

  const trimmedSearch = searchQuery.trim().toLowerCase();
  const filteredMessages = useMemo(() => {
    if (!trimmedSearch) return messages;
    return messages.filter(
      (m) =>
        m.title.toLowerCase().includes(trimmedSearch) ||
        m.body.toLowerCase().includes(trimmedSearch),
    );
  }, [messages, trimmedSearch]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['saved_messages'] });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageMessages || adding || !title.trim() || !body.trim()) return;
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

    const queueCreateOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_create',
        tempId,
        title: cleanTitle,
        body: cleanBody,
        sort: nextSort,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine) {
      await queueCreateOffline();
      setAdding(false);
      return;
    }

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
      if (isNetworkError(err)) {
        await queueCreateOffline();
      } else {
        qc.setQueryData<SavedMessage[]>(['saved_messages'], prevList);
        writeLocalJson('messages', prevList);
        showToast((err as Error).message, { variant: 'error' });
      }
    } finally {
      setAdding(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!canManageMessages || savingEdit || !editing || !editTitle.trim() || !editBody.trim()) return;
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

    const queueEditOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_update',
        messageId: targetId,
        title: cleanTitle,
        body: cleanBody,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine || targetId.startsWith('temp-')) {
      await queueEditOffline();
      setSavingEdit(false);
      return;
    }

    try {
      const { error } = await supabase
        .from('saved_messages')
        .update({ title: cleanTitle, body: cleanBody })
        .eq('id', targetId);
      if (error) throw error;
      await invalidate();
    } catch (err) {
      if (isNetworkError(err)) {
        await queueEditOffline();
      } else {
        qc.setQueryData<SavedMessage[]>(['saved_messages'], prevList);
        writeLocalJson('messages', prevList);
        showToast((err as Error).message, { variant: 'error' });
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canManageMessages) return;
    const currentList = qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages;
    const prevList = currentList;
    const nextList = currentList
      .filter((m) => m.id !== id)
      .map((m, i) => ({ ...m, sort: i }));
    qc.setQueryData<SavedMessage[]>(['saved_messages'], nextList);
    writeLocalJson('messages', nextList);
    triggerHaptic('warning');
    showToast(lang === 'bn' ? 'ডিলিট হয়েছে' : 'Deleted', { variant: 'info' });

    const queueDeleteOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_delete',
        messageId: id,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine || id.startsWith('temp-')) {
      await queueDeleteOffline();
      return;
    }

    try {
      const { error } = await supabase.from('saved_messages').delete().eq('id', id);
      if (error) throw error;
      await invalidate();
    } catch (err) {
      if (isNetworkError(err)) {
        await queueDeleteOffline();
      } else {
        qc.setQueryData<SavedMessage[]>(['saved_messages'], prevList);
        writeLocalJson('messages', prevList);
        showToast((err as Error).message, { variant: 'error' });
      }
    }
  };

  const handleSwap = async (idx: number, dir: -1 | 1) => {
    if (!canManageMessages) return;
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

    const queueReorderOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_reorder',
        items: reindexed.map((m) => ({ id: m.id, sort: m.sort })),
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    const persistRows = reindexed.filter((m) => !m.id.startsWith('temp-'));
    if (!navigator.onLine || persistRows.length === 0) {
      await queueReorderOffline();
      return;
    }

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
      if (isNetworkError(err)) {
        await queueReorderOffline();
      } else {
        if (swapVersionRef.current === version) {
          qc.setQueryData<SavedMessage[]>(['saved_messages'], prevList);
          writeLocalJson('messages', prevList);
        }
        showToast((err as Error).message, { variant: 'error' });
      }
    }
  };

  const handleCopy = async (text: string) => {
    const ok = await copyTextNativeOrWeb(text);
    if (ok) showToast(t('copied'));
  };

  return (
    <div className="space-y-3 pb-4">
      {/* Sleek Workspace Switcher + Quick Quote */}
      <div className="glass-panel rounded-3xl p-2 flex items-center justify-between gap-2">
        <div
          className="flex-1 min-w-0 grid grid-cols-3 gap-1 p-0.5 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-subtle)]"
          role="tablist"
        >
          {(
            [
              { id: 'chat', bn: 'টিম চ্যাট', en: 'Team', badge: unreadCounts.total },
              { id: 'messages', bn: 'সেভ মেসেজ', en: 'Saved', badge: 0 },
              { id: 'notepad', bn: 'নোটপ্যাড', en: 'Notes', badge: 0 },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  triggerHaptic('light');
                  selectSubTab(tab.id);
                }}
                className={`h-8 px-1 rounded-xl text-[10.5px] font-bold truncate cursor-pointer transition-colors inline-flex items-center justify-center gap-1 ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs border border-[var(--border)]'
                    : 'text-[var(--text-soft)] hover:text-[var(--text)]'
                }`}
              >
                <span className="truncate">{lang === 'bn' ? tab.bn : tab.en}</span>
                {tab.badge > 0 && (
                  <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold inline-flex items-center justify-center shrink-0">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('medium');
            setQuoteOpen(true);
          }}
          className="h-8 px-2.5 rounded-xl bg-[var(--primary)] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer tactile shrink-0 shadow-xs"
        >
          <Calculator className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t('quick_quote')}</span>
          <span className="sm:hidden">{lang === 'bn' ? 'কোট' : 'Quote'}</span>
        </button>
      </div>

      {activeTab === 'chat' ? (
        <TeamChatPanel />
      ) : activeTab === 'notepad' ? (
        <DailyNotepad />
      ) : (
        <>
          {/* Header + Collapsible New Saved Message Composer */}
          {canManageMessages ? (
            <section className="glass-panel rounded-3xl p-3 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setComposerOpen((v) => !v);
                }}
                className="w-full min-w-0 flex items-center justify-between gap-2 cursor-pointer text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                    <Plus className="w-4 h-4" />
                  </span>
                  <span className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider truncate">
                    {t('add_message')}
                  </span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
                    composerOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {composerOpen && (
                <form onSubmit={handleAdd} className="space-y-2.5 pt-1 border-t border-[var(--border-subtle)]">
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
                  <div className="flex flex-wrap gap-1.5">
                    {quickSnippets.map((snip) => (
                      <button
                        key={snip.label}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setBody((prev) => appendSnippet(prev, snip.text));
                        }}
                        className="px-2.5 py-1 rounded-xl glass-sub border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer tactile"
                      >
                        + {snip.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={adding}
                    className="w-full h-10 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-sm disabled:opacity-60"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t('add_message')}</span>
                  </button>
                </form>
              )}
            </section>
          ) : (
            <section className="glass-panel rounded-3xl px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2">
                <h2 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider truncate">
                  {t('saved_messages')}
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full glass-sub text-[10px] font-bold text-[var(--text-soft)] shrink-0">
                  <Lock className="w-2.5 h-2.5 text-[var(--primary)]" />
                  <span>{lang === 'bn' ? 'রিড-অনলি' : 'Read-only'}</span>
                </span>
              </div>
            </section>
          )}

          {/* Instant Search Bar */}
          {messages.length > 0 && (
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'bn' ? 'সেভ করা মেসেজ খুঁজুন...' : 'Search saved messages...'}
                className="w-full pl-9.5 pr-9 py-2.5 rounded-2xl glass-input text-xs sm:text-sm text-[var(--text)]"
              />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('close')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Saved Messages List */}
      {isLoading && messages.length === 0 ? (
        <div className="h-32 rounded-3xl glass-card" />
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
      ) : filteredMessages.length === 0 ? (
        <div className="glass-panel rounded-3xl p-7 text-center space-y-1">
          <div className="text-sm font-bold text-[var(--text)]">
            {trimmedSearch
              ? lang === 'bn'
                ? 'কোনো মেসেজ খুঁজে পাওয়া যায়নি'
                : 'No matching messages'
              : lang === 'bn'
                ? 'এখনো কোনো মেসেজ সেভ করা নেই'
                : 'No saved messages yet'}
          </div>
          {trimmedSearch && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs font-bold text-[var(--primary)] hover:underline cursor-pointer"
            >
              {lang === 'bn' ? 'সার্চ মুছুন' : 'Clear search'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredMessages.map((m, idx) => (
            <div key={m.id} className="glass-card rounded-3xl p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--text)] truncate">{m.title}</h3>
                {canManageMessages && (
                  <div className="flex items-center gap-1 shrink-0">
                    {!trimmedSearch && (
                      <>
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
                          disabled={idx === filteredMessages.length - 1}
                          onClick={() => handleSwap(idx, 1)}
                          className="w-7 h-7 rounded-xl glass-sub flex items-center justify-center text-[var(--text-soft)] disabled:opacity-35 cursor-pointer tactile"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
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
                )}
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
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
          role="dialog"
          aria-modal="true"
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
            <div className="flex flex-wrap gap-1.5">
              {quickSnippets.map((snip) => (
                <button
                  key={snip.label}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setEditBody((prev) => appendSnippet(prev, snip.text));
                  }}
                  className="px-2.5 py-1 rounded-xl glass-sub border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer tactile"
                >
                  + {snip.label}
                </button>
              ))}
            </div>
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
        </>
      )}
      {quoteOpen && (
        <QuotationModal
          open={quoteOpen}
          onClose={() => setQuoteOpen(false)}
        />
      )}
    </div>
  );
};

export default MessagesPage;
