import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clock,
  Copy,
  Lock,
  MessageCircle,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import {
  getSavedMessageMetaColumnSupport,
  isNetworkError,
  refreshPendingQueueStats,
  setSavedMessageMetaColumnSupport,
  useSavedMessages,
} from '@/hooks/useAppData';
import { writeLocalJson } from '@/lib/localCache';
import { enqueuePendingAppAction } from '@/lib/offlineQueue';
import {
  SAVED_MESSAGE_CATEGORIES,
  clearSavedMessageDraft,
  getCategoryLabel,
  readLocalMessageMetaMap,
  readSavedMessageDraft,
  remapLocalMessageMeta,
  removeLocalMessageMeta,
  resolveMessageCategory,
  setLocalMessageMeta,
  sortSavedMessages,
  writeSavedMessageDraft,
} from '@/lib/savedMessagesMeta';
import { supabase } from '@/lib/supabase';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import { DailyNotepad } from '@/components/DailyNotepad';
import { TeamChatPanel } from '@/components/TeamChatPanel';
import { useTeamMessages } from '@/hooks/useTeamChat';
import { setStudioLaunchPayload } from '@/lib/studioBridge';
import type { SavedMessage, SavedMessageCategory } from '@/types';

type WorkspaceSubTab = 'chat' | 'messages' | 'notepad';
type FilterTab = 'all' | SavedMessageCategory;

function makeTempMessageId(): string {
  return `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function isMissingMetaColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === '42703' ||
    /category|is_pinned|updated_at|Could not find/i.test(String(err.message || ''))
  );
}

function openWhatsAppText(text: string): void {
  const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
  const bridge = (window as unknown as {
    AndroidUpdater?: { openExternalUrl?: (u: string) => void };
  }).AndroidUpdater;
  if (typeof bridge?.openExternalUrl === 'function') {
    bridge.openExternalUrl(url);
    return;
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export const MessagesPage: React.FC = () => {
  const { lang, t } = useI18n();
  const isBn = lang === 'bn';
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

  // Restore composer draft across tab switches & reloads
  const initialDraftRef = useRef(readSavedMessageDraft());
  const [composerOpen, setComposerOpen] = useState<boolean>(
    () => initialDraftRef.current?.composerOpen ?? false,
  );
  const [title, setTitle] = useState<string>(() => initialDraftRef.current?.title ?? '');
  const [body, setBody] = useState<string>(() => initialDraftRef.current?.body ?? '');
  const [category, setCategory] = useState<SavedMessageCategory>(
    () => initialDraftRef.current?.category ?? 'greeting',
  );
  const [pinOnCreate, setPinOnCreate] = useState(false);

  const [editing, setEditing] = useState<SavedMessage | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editCategory, setEditCategory] = useState<SavedMessageCategory>('greeting');
  const [editPinned, setEditPinned] = useState(false);
  const [confirmDiscardEdit, setConfirmDiscardEdit] = useState(false);

  const [adding, setAdding] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState<FilterTab>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const swapVersionRef = useRef(0);
  const pendingInsertsRef = useRef<Map<string, Promise<SavedMessage | null>>>(new Map());
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Keep composer draft saved safely
  useEffect(() => {
    writeSavedMessageDraft({ composerOpen, title, body, category });
  }, [composerOpen, title, body, category]);

  // Clear highlight smoothly after 2.4s
  useEffect(() => {
    if (!highlightId) return;
    const el = cardRefs.current.get(highlightId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = window.setTimeout(() => setHighlightId(null), 2400);
    return () => window.clearTimeout(timer);
  }, [highlightId, messages.length]);

  const localMetaMap = useMemo(() => readLocalMessageMetaMap(), [messages]);

  const getCategoryOf = (m: SavedMessage): SavedMessageCategory =>
    resolveMessageCategory(m, localMetaMap);

  const sortedMessages = useMemo(() => sortSavedMessages(messages), [messages]);

  const duplicateWarning = useMemo(() => {
    const tLow = title.trim().toLowerCase();
    const bLow = body.trim().toLowerCase();
    if (!tLow && !bLow) return null;
    const matchTitle = tLow
      ? sortedMessages.find((m) => m.title.trim().toLowerCase() === tLow)
      : undefined;
    if (matchTitle) {
      return isBn
        ? `এই শিরোনামে ("${matchTitle.title}") আগে থেকেই একটি মেসেজ আছে।`
        : `A message titled "${matchTitle.title}" already exists.`;
    }
    const matchBody =
      bLow.length >= 10
        ? sortedMessages.find((m) => m.body.trim().toLowerCase() === bLow)
        : undefined;
    if (matchBody) {
      return isBn
        ? `এই একই লেখাটি আগে থেকেই "${matchBody.title}" নামে সেভ করা আছে।`
        : `This exact text is already saved as "${matchBody.title}".`;
    }
    return null;
  }, [body, isBn, sortedMessages, title]);

  const quickSnippets = useMemo(
    () => [
      {
        label: isBn ? 'সালাম' : 'Greeting',
        text: 'আসসালামু আলাইকুম, SheVeils থেকে বলছি।',
      },
      {
        label: isBn ? 'কনফার্ম' : 'Confirmed',
        text: 'আপনার অর্ডারটি কনফার্ম করা হয়েছে।',
      },
      {
        label: isBn ? 'পার্সেল প্রেরণ' : 'Dispatched',
        text: 'আপনার পার্সেলটি কুরিয়ারে পাঠানো হয়েছে, ডেলিভারি ম্যান কল দিলে অনুগ্রহ করে রিসিভ করবেন।',
      },
      {
        label: isBn ? 'ধন্যবাদ' : 'Thank you',
        text: 'ধন্যবাদ সাথে থাকার জন্য।',
      },
    ],
    [isBn],
  );

  const appendSnippet = (current: string, snippet: string) => {
    const trimmed = current.trimEnd();
    return trimmed ? `${trimmed}\n${snippet}` : snippet;
  };

  const trimmedSearch = searchQuery.trim().toLowerCase();
  const categoryCounts = useMemo(() => {
    const counts: Record<FilterTab, number> = {
      all: sortedMessages.length,
      order: 0,
      courier: 0,
      offer: 0,
      greeting: 0,
    };
    for (const m of sortedMessages) {
      counts[resolveMessageCategory(m, localMetaMap)] += 1;
    }
    return counts;
  }, [localMetaMap, sortedMessages]);

  const filteredMessages = useMemo(() => {
    return sortedMessages.filter((m) => {
      if (channelFilter !== 'all' && resolveMessageCategory(m, localMetaMap) !== channelFilter) {
        return false;
      }
      if (!trimmedSearch) return true;
      return (
        m.title.toLowerCase().includes(trimmedSearch) ||
        m.body.toLowerCase().includes(trimmedSearch)
      );
    });
  }, [channelFilter, localMetaMap, sortedMessages, trimmedSearch]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['saved_messages'] });

  const updateCache = (updater: (cur: SavedMessage[]) => SavedMessage[]) => {
    const cur = qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages;
    const next = sortSavedMessages(updater(cur));
    qc.setQueryData<SavedMessage[]>(['saved_messages'], next);
    writeLocalJson('messages', next);
    return next;
  };

  const insertSavedMessage = async (payload: {
    title: string;
    body: string;
    sort: number;
    category: SavedMessageCategory;
    is_pinned: boolean;
  }): Promise<SavedMessage> => {
    if (getSavedMessageMetaColumnSupport()) {
      const { data, error } = await supabase
        .from('saved_messages')
        .insert({
          title: payload.title,
          body: payload.body,
          sort: payload.sort,
          category: payload.category,
          is_pinned: payload.is_pinned,
        })
        .select('id, title, body, sort, category, is_pinned, updated_at')
        .single();
      if (!error && data) return data as SavedMessage;
      if (isMissingMetaColumnError(error)) {
        setSavedMessageMetaColumnSupport(false);
      } else if (error) {
        throw error;
      }
    }
    const { data, error } = await supabase
      .from('saved_messages')
      .insert({
        title: payload.title,
        body: payload.body,
        sort: payload.sort,
      })
      .select('id, title, body, sort')
      .single();
    if (error) throw error;
    return {
      ...(data as SavedMessage),
      category: payload.category,
      is_pinned: payload.is_pinned,
    };
  };

  const updateSavedMessage = async (
    id: string,
    patch: {
      title: string;
      body: string;
      category: SavedMessageCategory;
      is_pinned: boolean;
    },
  ): Promise<void> => {
    if (getSavedMessageMetaColumnSupport()) {
      const { error } = await supabase
        .from('saved_messages')
        .update({
          title: patch.title,
          body: patch.body,
          category: patch.category,
          is_pinned: patch.is_pinned,
        })
        .eq('id', id);
      if (!error) return;
      if (isMissingMetaColumnError(error)) {
        setSavedMessageMetaColumnSupport(false);
      } else {
        throw error;
      }
    }
    const { error } = await supabase
      .from('saved_messages')
      .update({
        title: patch.title,
        body: patch.body,
      })
      .eq('id', id);
    if (error) throw error;
  };

  const resolveInFlightId = async (id: string): Promise<string> => {
    if (!id.startsWith('temp-')) return id;
    const inflight = pendingInsertsRef.current.get(id);
    if (!inflight) return id;
    const resolved = await inflight;
    return resolved?.id || id;
  };

  const handleToggleComposer = () => {
    triggerHaptic('light');
    setComposerOpen((prev) => {
      const next = !prev;
      if (next && !title.trim() && !body.trim() && channelFilter !== 'all') {
        setCategory(channelFilter);
      }
      return next;
    });
  };

  const ensureVisibleAfterAdd = (msgId: string, msgCategory: SavedMessageCategory) => {
    if (channelFilter !== 'all' && channelFilter !== msgCategory) {
      setChannelFilter(msgCategory);
    }
    if (trimmedSearch) {
      setSearchQuery('');
    }
    setHighlightId(msgId);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageMessages || adding) return;
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) {
      showToast(
        isBn ? 'শিরোনাম ও মেসেজ উভয়টি লিখুন।' : 'Please enter both a title and message text.',
        { variant: 'error' },
      );
      return;
    }

    setAdding(true);
    const selectedCategory = category;
    const shouldPin = pinOnCreate;
    const currentList = qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages;
    const nextSort =
      currentList.length > 0 ? Math.max(...currentList.map((m) => Number(m.sort) || 0)) + 1 : 0;

    const tempId = makeTempMessageId();
    const optimisticMsg: SavedMessage = {
      id: tempId,
      title: cleanTitle,
      body: cleanBody,
      sort: nextSort,
      category: selectedCategory,
      is_pinned: shouldPin,
    };

    setLocalMessageMeta(tempId, { category: selectedCategory, is_pinned: shouldPin });
    updateCache((cur) => [...cur, optimisticMsg]);
    ensureVisibleAfterAdd(tempId, selectedCategory);

    const queueCreateOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_create',
        tempId,
        title: cleanTitle,
        body: cleanBody,
        sort: nextSort,
        category: selectedCategory,
        is_pinned: shouldPin,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    const resetComposerAfterSave = () => {
      setTitle('');
      setBody('');
      setPinOnCreate(false);
      setComposerOpen(false);
      clearSavedMessageDraft();
    };

    if (!navigator.onLine) {
      await queueCreateOffline();
      resetComposerAfterSave();
      triggerHaptic('success');
      showToast(
        isBn
          ? 'অফলাইনে জমা হয়েছে — নেট এলে অটো সিঙ্ক হবে'
          : 'Saved offline — will sync automatically',
        { variant: 'info' },
      );
      setAdding(false);
      return;
    }

    const insertPromise = insertSavedMessage({
      title: cleanTitle,
      body: cleanBody,
      sort: nextSort,
      category: selectedCategory,
      is_pinned: shouldPin,
    });

    let resolveRef!: (v: SavedMessage | null) => void;
    const trackedPromise = new Promise<SavedMessage | null>((resolve) => {
      resolveRef = resolve;
    });
    pendingInsertsRef.current.set(tempId, trackedPromise);

    try {
      const inserted = await insertPromise;
      remapLocalMessageMeta(tempId, inserted.id);
      updateCache((cur) =>
        cur.map((m) =>
          m.id === tempId
            ? {
                ...inserted,
                category: inserted.category ?? selectedCategory,
                is_pinned:
                  typeof inserted.is_pinned === 'boolean' ? inserted.is_pinned : shouldPin,
              }
            : m,
        ),
      );
      setHighlightId(inserted.id);
      resetComposerAfterSave();
      triggerHaptic('success');
      showToast(t('added'));
      resolveRef(inserted);
      await invalidate();
    } catch (err) {
      if (isNetworkError(err)) {
        await queueCreateOffline();
        resetComposerAfterSave();
        triggerHaptic('success');
        showToast(
          isBn
            ? 'নেট দুর্বল — অফলাইনে জমা হয়েছে, পরে সিঙ্ক হবে'
            : 'Weak network — queued locally for sync',
          { variant: 'info' },
        );
        resolveRef(null);
      } else {
        // Remove ONLY the failed temp row; keep typed draft intact so user never loses text!
        removeLocalMessageMeta(tempId);
        updateCache((cur) => cur.filter((m) => m.id !== tempId));
        setHighlightId(null);
        showToast((err as Error).message, { variant: 'error' });
        resolveRef(null);
      }
    } finally {
      pendingInsertsRef.current.delete(tempId);
      setAdding(false);
    }
  };

  const openEditModal = (m: SavedMessage) => {
    setEditing(m);
    setEditTitle(m.title);
    setEditBody(m.body);
    setEditCategory(getCategoryOf(m));
    setEditPinned(Boolean(m.is_pinned));
    setConfirmDiscardEdit(false);
  };

  const isEditDirty = editing
    ? editTitle.trim() !== editing.title.trim() ||
      editBody.trim() !== editing.body.trim() ||
      editCategory !== getCategoryOf(editing) ||
      editPinned !== Boolean(editing.is_pinned)
    : false;

  const requestCloseEdit = () => {
    if (savingEdit) return;
    if (isEditDirty && !confirmDiscardEdit) {
      setConfirmDiscardEdit(true);
      return;
    }
    setEditing(null);
    setConfirmDiscardEdit(false);
  };

  const handleSaveEdit = async () => {
    if (!canManageMessages || savingEdit || !editing) return;
    const cleanTitle = editTitle.trim();
    const cleanBody = editBody.trim();
    if (!cleanTitle || !cleanBody) {
      showToast(
        isBn ? 'শিরোনাম ও মেসেজ উভয়টি লিখুন।' : 'Please enter both a title and message text.',
        { variant: 'error' },
      );
      return;
    }

    setSavingEdit(true);
    const originalMsg = editing;
    const nextCategory = editCategory;
    const nextPinned = editPinned;

    const targetId = await resolveInFlightId(originalMsg.id);
    const prevSnapshot = (qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages).find(
      (m) => m.id === targetId || m.id === originalMsg.id,
    );

    setLocalMessageMeta(targetId, { category: nextCategory, is_pinned: nextPinned });
    updateCache((cur) =>
      cur.map((m) =>
        m.id === targetId || m.id === originalMsg.id
          ? {
              ...m,
              title: cleanTitle,
              body: cleanBody,
              category: nextCategory,
              is_pinned: nextPinned,
            }
          : m,
      ),
    );
    setEditing(null);
    setConfirmDiscardEdit(false);

    const queueEditOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_update',
        messageId: targetId,
        title: cleanTitle,
        body: cleanBody,
        category: nextCategory,
        is_pinned: nextPinned,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine || targetId.startsWith('temp-')) {
      await queueEditOffline();
      triggerHaptic('success');
      showToast(
        isBn ? 'অফলাইনে আপডেট জমা হয়েছে' : 'Update queued offline',
        { variant: 'info' },
      );
      setSavingEdit(false);
      return;
    }

    try {
      await updateSavedMessage(targetId, {
        title: cleanTitle,
        body: cleanBody,
        category: nextCategory,
        is_pinned: nextPinned,
      });
      triggerHaptic('success');
      showToast(isBn ? 'মেসেজ আপডেট হয়েছে' : 'Message updated');
      await invalidate();
    } catch (err) {
      if (isNetworkError(err)) {
        await queueEditOffline();
        triggerHaptic('success');
        showToast(isBn ? 'নেট দুর্বল — অফলাইনে জমা হয়েছে' : 'Queued offline for sync', {
          variant: 'info',
        });
      } else {
        if (prevSnapshot) {
          setLocalMessageMeta(targetId, {
            category: getCategoryOf(prevSnapshot),
            is_pinned: Boolean(prevSnapshot.is_pinned),
          });
          updateCache((cur) => cur.map((m) => (m.id === targetId ? prevSnapshot : m)));
        }
        showToast((err as Error).message, { variant: 'error' });
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleTogglePin = async (m: SavedMessage) => {
    if (!canManageMessages) return;
    const targetId = await resolveInFlightId(m.id);
    const nextPinned = !m.is_pinned;
    const msgCategory = getCategoryOf(m);

    setLocalMessageMeta(targetId, { category: msgCategory, is_pinned: nextPinned });
    updateCache((cur) =>
      cur.map((row) => (row.id === targetId || row.id === m.id ? { ...row, is_pinned: nextPinned } : row)),
    );
    triggerHaptic('light');

    const queuePinOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_update',
        messageId: targetId,
        title: m.title,
        body: m.body,
        category: msgCategory,
        is_pinned: nextPinned,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine || targetId.startsWith('temp-')) {
      await queuePinOffline();
      showToast(
        nextPinned
          ? isBn
            ? 'পিন করে উপরে রাখা হয়েছে'
            : 'Pinned to top'
          : isBn
            ? 'আনপিন করা হয়েছে'
            : 'Unpinned',
        { variant: 'info' },
      );
      return;
    }

    try {
      await updateSavedMessage(targetId, {
        title: m.title,
        body: m.body,
        category: msgCategory,
        is_pinned: nextPinned,
      });
      showToast(
        nextPinned
          ? isBn
            ? 'পিন করে উপরে রাখা হয়েছে'
            : 'Pinned to top'
          : isBn
            ? 'আনপিন করা হয়েছে'
            : 'Unpinned',
      );
      await invalidate();
    } catch (err) {
      if (isNetworkError(err)) {
        await queuePinOffline();
      } else {
        setLocalMessageMeta(targetId, { category: msgCategory, is_pinned: !nextPinned });
        updateCache((cur) =>
          cur.map((row) => (row.id === targetId ? { ...row, is_pinned: !nextPinned } : row)),
        );
        showToast((err as Error).message, { variant: 'error' });
      }
    }
  };

  const handleDelete = async (id: string) => {
    if (!canManageMessages) return;
    const targetId = await resolveInFlightId(id);
    const currentList = qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages;
    const removedRow = currentList.find((m) => m.id === targetId || m.id === id);
    const prevMeta = localMetaMap[targetId];

    removeLocalMessageMeta(targetId);
    removeLocalMessageMeta(id);
    updateCache((cur) => cur.filter((m) => m.id !== targetId && m.id !== id));
    triggerHaptic('warning');

    const queueDeleteOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_delete',
        messageId: targetId,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine || targetId.startsWith('temp-')) {
      await queueDeleteOffline();
      showToast(isBn ? 'ডিলিট হয়েছে' : 'Deleted', { variant: 'info' });
      return;
    }

    try {
      const { error } = await supabase.from('saved_messages').delete().eq('id', targetId);
      if (error) throw error;
      showToast(isBn ? 'ডিলিট হয়েছে' : 'Deleted', { variant: 'info' });
      await invalidate();
    } catch (err) {
      if (isNetworkError(err)) {
        await queueDeleteOffline();
        showToast(isBn ? 'অফলাইনে ডিলিট কিউ হয়েছে' : 'Delete queued offline', { variant: 'info' });
      } else {
        if (removedRow) {
          if (prevMeta) setLocalMessageMeta(targetId, prevMeta);
          updateCache((cur) => [...cur, removedRow]);
        }
        showToast((err as Error).message, { variant: 'error' });
      }
    }
  };

  const handleSwap = async (idx: number, dir: -1 | 1) => {
    if (!canManageMessages) return;
    const current = sortSavedMessages(qc.getQueryData<SavedMessage[]>(['saved_messages']) || messages);
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= current.length) return;
    // Keep pinned and unpinned groups separated cleanly
    if (Boolean(current[idx].is_pinned) !== Boolean(current[targetIdx].is_pinned)) return;

    const prevList = current;
    const a = current[idx];
    const b = current[targetIdx];
    const aSort = Number(a.sort) || 0;
    const bSort = Number(b.sort) || 0;
    const hasUniqueSort = new Set(current.map((m) => Number(m.sort) || 0)).size === current.length;

    let nextList: SavedMessage[];
    let rowsToPersist: Array<{ id: string; sort: number }>;

    if (hasUniqueSort && aSort !== bSort) {
      // Fast path: update ONLY the 2 swapped rows instead of hammering the DB with N updates
      nextList = current.map((m) => {
        if (m.id === a.id) return { ...m, sort: bSort };
        if (m.id === b.id) return { ...m, sort: aSort };
        return m;
      });
      rowsToPersist = [
        { id: a.id, sort: bSort },
        { id: b.id, sort: aSort },
      ].filter((r) => !r.id.startsWith('temp-'));
    } else {
      // Fallback when duplicate sort numbers exist: clean full re-index
      const swapped = [...current];
      swapped[idx] = b;
      swapped[targetIdx] = a;
      nextList = swapped.map((m, i) => ({ ...m, sort: i }));
      rowsToPersist = nextList
        .filter((m) => !m.id.startsWith('temp-'))
        .map((m) => ({ id: m.id, sort: m.sort }));
    }

    const version = ++swapVersionRef.current;
    const sortedNext = sortSavedMessages(nextList);
    qc.setQueryData<SavedMessage[]>(['saved_messages'], sortedNext);
    writeLocalJson('messages', sortedNext);
    triggerHaptic('light');

    const queueReorderOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'saved_message_reorder',
        items: sortedNext.map((m) => ({ id: m.id, sort: m.sort })),
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine || rowsToPersist.length === 0) {
      await queueReorderOffline();
      return;
    }

    try {
      const results = await Promise.all(
        rowsToPersist.map((r) =>
          supabase.from('saved_messages').update({ sort: r.sort }).eq('id', r.id),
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

  const renderCategorySelector = (
    selected: SavedMessageCategory,
    onSelect: (cat: SavedMessageCategory) => void,
  ) => (
    <div className="space-y-1.5">
      <div className="text-[11px] font-bold text-[var(--text-soft)] px-0.5">
        {isBn ? 'ক্যাটাগরি নির্বাচন করুন' : 'Select Category'}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {SAVED_MESSAGE_CATEGORIES.map((cat) => {
          const active = selected === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onSelect(cat.id);
              }}
              aria-pressed={active}
              className={`h-9 px-2.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer truncate ${
                active
                  ? 'bg-[var(--primary)] border-[var(--primary)] text-white shadow-xs'
                  : 'bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-soft)] hover:text-[var(--text)]'
              }`}
            >
              {isBn ? cat.bn : cat.en}
            </button>
          );
        })}
      </div>
    </div>
  );

  const canReorder = !trimmedSearch && channelFilter === 'all';

  return (
    <div className="space-y-3 pb-4">
      {/* Sleek Workspace Switcher */}
      <div className="glass-panel rounded-3xl p-2 flex items-center gap-2">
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
                <span className="truncate">{isBn ? tab.bn : tab.en}</span>
                {tab.badge > 0 && (
                  <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold inline-flex items-center justify-center shrink-0">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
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
                onClick={handleToggleComposer}
                className="w-full min-w-0 flex items-center justify-between gap-2 cursor-pointer text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-xl bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
                    <Plus className="w-4 h-4" />
                  </span>
                  <span className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider truncate">
                    {t('add_message')}
                  </span>
                  {(title.trim() || body.trim()) && !composerOpen && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold shrink-0">
                      {isBn ? 'ড্রাফট' : 'Draft'}
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--text-soft)] shrink-0 transition-transform ${
                    composerOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {composerOpen && (
                <form
                  onSubmit={handleAdd}
                  className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]"
                >
                  {renderCategorySelector(category, setCategory)}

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

                  {duplicateWarning && (
                    <div className="px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-500/30 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                      {duplicateWarning}
                    </div>
                  )}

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

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setPinOnCreate((v) => !v);
                      }}
                      className={`h-9 px-3 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        pinOnCreate
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                          : 'bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-soft)]'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                      <span>{isBn ? 'সবার উপরে পিন করুন' : 'Pin to top'}</span>
                    </button>
                    <span className="text-[10.5px] font-semibold text-[var(--text-muted)]">
                      {body.length} {isBn ? 'অক্ষর' : 'chars'}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={adding}
                    className="w-full h-10 rounded-2xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile shadow-sm disabled:opacity-60"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{adding ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : t('add_message')}</span>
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
                  <span>{isBn ? 'রিড-অনলি' : 'Read-only'}</span>
                </span>
              </div>
            </section>
          )}

          {/* Instant Search + Smart Reply Category Filters */}
          {sortedMessages.length > 0 && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isBn ? 'রিপ্লাই টেমপ্লেট খুঁজুন...' : 'Search reply templates...'
                  }
                  className="w-full h-11 pl-10 pr-9 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--primary)]"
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

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {(
                  [
                    { id: 'all' as FilterTab, bn: 'সব রিপ্লাই', en: 'All' },
                    ...SAVED_MESSAGE_CATEGORIES.map((c) => ({
                      id: c.id as FilterTab,
                      bn: c.bn,
                      en: c.en,
                    })),
                  ]
                ).map((chip) => {
                  const active = channelFilter === chip.id;
                  const count = categoryCounts[chip.id];
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setChannelFilter(chip.id);
                      }}
                      className={`h-8 px-3 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer border transition-colors inline-flex items-center gap-1.5 ${
                        active
                          ? 'bg-[var(--primary)] border-[var(--primary)] text-white'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-soft)] hover:text-[var(--text)]'
                      }`}
                    >
                      <span>{isBn ? chip.bn : chip.en}</span>
                      <span
                        className={`text-[10px] font-extrabold ${
                          active ? 'text-white/85' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Saved Messages List */}
          {isLoading && sortedMessages.length === 0 ? (
            <div className="h-32 rounded-3xl glass-card" />
          ) : isError && sortedMessages.length === 0 ? (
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
            <div className="glass-panel rounded-3xl p-7 text-center space-y-1.5">
              <div className="text-sm font-bold text-[var(--text)]">
                {trimmedSearch
                  ? isBn
                    ? 'কোনো মেসেজ খুঁজে পাওয়া যায়নি'
                    : 'No matching messages'
                  : channelFilter !== 'all'
                    ? isBn
                      ? 'এই ক্যাটাগরিতে এখনো কোনো মেসেজ নেই'
                      : 'No messages in this category yet'
                    : isBn
                      ? 'এখনো কোনো মেসেজ সেভ করা নেই'
                      : 'No saved messages yet'}
              </div>
              {(trimmedSearch || channelFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setChannelFilter('all');
                  }}
                  className="text-xs font-bold text-[var(--primary)] hover:underline cursor-pointer"
                >
                  {isBn ? 'সব মেসেজ দেখুন' : 'Show all messages'}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredMessages.map((m, idx) => {
                const msgCategory = getCategoryOf(m);
                const isPendingSync = m.id.startsWith('temp-');
                const isHighlighted = highlightId === m.id;
                const prevSamePinGroup =
                  idx > 0 && Boolean(filteredMessages[idx - 1].is_pinned) === Boolean(m.is_pinned);
                const nextSamePinGroup =
                  idx < filteredMessages.length - 1 &&
                  Boolean(filteredMessages[idx + 1].is_pinned) === Boolean(m.is_pinned);

                return (
                  <div
                    key={m.id}
                    ref={(el) => {
                      if (el) cardRefs.current.set(m.id, el);
                      else cardRefs.current.delete(m.id);
                    }}
                    className={`bg-[var(--surface)] border rounded-2xl p-3.5 space-y-2.5 transition-all ${
                      isHighlighted
                        ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]/25'
                        : m.is_pinned
                          ? 'border-amber-500/40'
                          : 'border-[var(--border)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-[13.5px] font-extrabold text-[var(--text)] truncate">
                          {m.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10.5px] font-semibold text-[var(--text-muted)]">
                            {getCategoryLabel(msgCategory, lang, true)}
                          </span>
                          {m.is_pinned && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[9.5px] font-bold">
                              <Pin className="w-2.5 h-2.5" />
                              {isBn ? 'পিন' : 'Pinned'}
                            </span>
                          )}
                          {isPendingSync && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[9.5px] font-bold">
                              <Clock className="w-2.5 h-2.5" />
                              {isBn ? 'সিঙ্ক বাকি' : 'Pending'}
                            </span>
                          )}
                        </div>
                      </div>

                      {canManageMessages && (
                        <div className="flex items-center gap-1 shrink-0">
                          {confirmDeleteId === m.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  void handleDelete(m.id);
                                }}
                                className="px-2 py-1 rounded-lg bg-red-600 text-white text-[10.5px] font-bold cursor-pointer"
                              >
                                {isBn ? 'মুছুন' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded-lg bg-[var(--surface-2)] text-[10.5px] font-bold text-[var(--text-soft)] cursor-pointer"
                              >
                                {t('cancel')}
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleTogglePin(m)}
                                aria-label={
                                  m.is_pinned
                                    ? isBn
                                      ? 'আনপিন করুন'
                                      : 'Unpin'
                                    : isBn
                                      ? 'পিন করুন'
                                      : 'Pin to top'
                                }
                                title={
                                  m.is_pinned
                                    ? isBn
                                      ? 'আনপিন'
                                      : 'Unpin'
                                    : isBn
                                      ? 'উপরে পিন করুন'
                                      : 'Pin to top'
                                }
                                className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                                  m.is_pinned
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                    : 'bg-[var(--surface-2)] text-[var(--text-soft)] hover:text-[var(--text)]'
                                }`}
                              >
                                <Pin className="w-3.5 h-3.5" />
                              </button>
                              {canReorder && (
                                <>
                                  <button
                                    type="button"
                                    disabled={!prevSamePinGroup}
                                    onClick={() => void handleSwap(idx, -1)}
                                    className="w-7 h-7 rounded-lg bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-soft)] disabled:opacity-35 cursor-pointer"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!nextSamePinGroup}
                                    onClick={() => void handleSwap(idx, 1)}
                                    className="w-7 h-7 rounded-lg bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-soft)] disabled:opacity-35 cursor-pointer"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(m)}
                                aria-label={t('edit')}
                                className="w-8 h-8 rounded-lg hover:bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center cursor-pointer"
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
                                className="w-8 h-8 rounded-lg hover:bg-red-500/12 text-[var(--danger)] flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    <pre className="whitespace-pre-wrap font-sans text-[12.5px] text-[var(--text-soft)] leading-relaxed pt-1 border-t border-[var(--border-subtle)]">
                      {m.body}
                    </pre>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleCopy(m.body)}
                        className="h-9 rounded-xl bg-[var(--primary)]/10 hover:bg-[var(--primary)]/16 text-[var(--primary)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{isBn ? 'কপি করুন' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          openWhatsAppText(m.body);
                        }}
                        className="h-9 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Edit Modal */}
          {editing && (
            <div
              className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
              role="dialog"
              aria-modal="true"
              onClick={requestCloseEdit}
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
                    onClick={requestCloseEdit}
                    className="w-8 h-8 rounded-full glass-sub flex items-center justify-center cursor-pointer tactile"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {confirmDiscardEdit && (
                  <div className="px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-500/30 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-amber-800 dark:text-amber-200">
                      {isBn ? 'পরিবর্তনগুলো বাদ দেবেন?' : 'Discard unsaved changes?'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(null);
                          setConfirmDiscardEdit(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[10.5px] font-bold cursor-pointer"
                      >
                        {isBn ? 'বাদ দিন' : 'Discard'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDiscardEdit(false)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[10.5px] font-bold text-[var(--text-soft)] cursor-pointer"
                      >
                        {isBn ? 'থাকুক' : 'Keep'}
                      </button>
                    </div>
                  </div>
                )}

                {renderCategorySelector(editCategory, setEditCategory)}

                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => {
                    setEditTitle(e.target.value);
                    setConfirmDiscardEdit(false);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-2xl glass-input text-sm font-semibold text-[var(--text)]"
                />
                <textarea
                  rows={5}
                  value={editBody}
                  onChange={(e) => {
                    setEditBody(e.target.value);
                    setConfirmDiscardEdit(false);
                  }}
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
                        setConfirmDiscardEdit(false);
                      }}
                      className="px-2.5 py-1 rounded-xl glass-sub border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-soft)] hover:text-[var(--text)] cursor-pointer tactile"
                    >
                      + {snip.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setEditPinned((v) => !v);
                      setConfirmDiscardEdit(false);
                    }}
                    className={`h-9 px-3 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      editPinned
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                        : 'bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-soft)]'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                    <span>{isBn ? 'সবার উপরে পিন' : 'Pin to top'}</span>
                  </button>
                  <span className="text-[10.5px] font-semibold text-[var(--text-muted)]">
                    {editBody.length} {isBn ? 'অক্ষর' : 'chars'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => void handleSaveEdit()}
                  className="w-full py-3 rounded-2xl bg-[var(--primary)] text-white text-sm font-bold cursor-pointer tactile disabled:opacity-60"
                >
                  {savingEdit ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : t('save')}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default MessagesPage;
