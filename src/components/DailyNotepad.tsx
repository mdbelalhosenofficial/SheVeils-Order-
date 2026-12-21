import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Copy,
  Pencil,
  Pin,
  Plus,
  Save,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/hooks/useToast';
import { isNetworkError, refreshPendingQueueStats, useSettings } from '@/hooks/useAppData';
import { writeLocalJson } from '@/lib/localCache';
import { enqueuePendingAppAction } from '@/lib/offlineQueue';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { isTableMissingError } from '@/hooks/useTeamChat';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import type { AppSettings, DailyNoteEntry } from '@/types';

const TAG_OPTIONS = [
  { id: 'অর্ডার ফর্ম', en: 'Order Form' },
  { id: 'কুরিয়ার', en: 'Courier' },
  { id: 'স্টক', en: 'Stock' },
  { id: 'রিমাইন্ডার', en: 'Reminder' },
];

type NoteFilter = 'all' | 'pending' | 'pinned' | 'done';

function getStorageKey(staffId?: string | null): string {
  return `sheveils_daily_notes_v1_${staffId || 'local'}`;
}

function readLocalNotes(key: string): DailyNoteEntry[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DailyNoteEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalNotes(key: string, notes: DailyNoteEntry[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(notes));
  } catch {
    // ignore storage errors
  }
}

export const DailyNotepad: React.FC = () => {
  const { lang, t } = useI18n();
  const { staff, isOwner } = useAuth();
  const { perms } = usePermissions();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: settings } = useSettings();

  const storageKey = getStorageKey(staff?.id);
  const userId = staff?.id || '';
  const [notes, setNotes] = useState<DailyNoteEntry[]>(() => readLocalNotes(storageKey));
  const [cloudReady, setCloudReady] = useState(false);

  useEffect(() => {
    setNotes(readLocalNotes(storageKey));
    if (!userId || !isSupabaseConfigured || !navigator.onLine) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('staff_notes')
          .select('id, title, body, tag, pinned, done, created_at, updated_at')
          .eq('staff_id', userId)
          .order('updated_at', { ascending: false })
          .limit(100);
        if (error) {
          if (!isTableMissingError(error)) return;
          return;
        }
        if (cancelled) return;
        setCloudReady(true);
        const remoteNotes: DailyNoteEntry[] = (data || []).map((r) => ({
          id: String(r.id),
          title: String(r.title || ''),
          body: String(r.body || ''),
          tag: r.tag ? String(r.tag) : undefined,
          pinned: Boolean(r.pinned),
          done: Boolean(r.done),
          createdAt: String(r.created_at),
          updatedAt: String(r.updated_at),
        }));
        if (remoteNotes.length > 0) {
          setNotes(remoteNotes);
          writeLocalNotes(storageKey, remoteNotes);
        }
      } catch {
        // Keep local cache seamlessly
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storageKey, userId]);

  const updateNotes = (updater: (prev: DailyNoteEntry[]) => DailyNoteEntry[]) => {
    setNotes((prev) => {
      const next = updater(prev);
      writeLocalNotes(storageKey, next);
      return next;
    });
  };

  // Shared Team Notice (synced via settings.company.team_notepad)
  const serverNotice = settings?.company?.team_notepad || '';
  const [noticeDraft, setNoticeDraft] = useState(serverNotice);
  const [editingNotice, setEditingNotice] = useState(false);
  const [savingNotice, setSavingNotice] = useState(false);

  useEffect(() => {
    if (!editingNotice) {
      setNoticeDraft(serverNotice);
    }
  }, [serverNotice, editingNotice]);

  // Personal daily note composer
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tag, setTag] = useState<string>('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<NoteFilter>('all');

  // Edit modal state
  const [editingNote, setEditingNote] = useState<DailyNoteEntry | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editTag, setEditTag] = useState('');

  const handleSaveTeamNotice = async () => {
    if (!isOwner || savingNotice) return;
    setSavingNotice(true);
    const cleanNotice = noticeDraft.trim();
    const curSettings: AppSettings = qc.getQueryData<AppSettings>(['settings']) ||
      settings || {
        id: 1,
        company: { name: 'SheVeils', address: '', phone: '' },
        delivery: { inside: 80, outside: 120 },
        team_sales_visible: false,
      };
    const nextCompany = {
      ...(curSettings.company || { name: 'SheVeils', address: '', phone: '' }),
      team_notepad: cleanNotice,
      team_notepad_updated_at: new Date().toISOString(),
    };
    const nextSettings: AppSettings = { ...curSettings, company: nextCompany };
    const patch = { company: nextCompany };

    qc.setQueryData<AppSettings>(['settings'], nextSettings);
    writeLocalJson('settings', nextSettings);
    setEditingNotice(false);
    triggerHaptic('success');
    showToast(lang === 'bn' ? 'টিম নোট আপডেট হয়েছে' : 'Team note saved');

    const queueOffline = async () => {
      await enqueuePendingAppAction({
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'update_settings',
        patch,
        createdAt: new Date().toISOString(),
      });
      await refreshPendingQueueStats();
    };

    if (!navigator.onLine) {
      await queueOffline();
      setSavingNotice(false);
      return;
    }

    try {
      const { error } = await supabase.from('settings').update(patch).eq('id', 1);
      if (error) {
        if (isNetworkError(error)) {
          await queueOffline();
        } else {
          throw error;
        }
      } else {
        await qc.invalidateQueries({ queryKey: ['settings'] });
      }
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOffline();
      } else {
        showToast((err as Error).message, { variant: 'error' });
      }
    } finally {
      setSavingNotice(false);
    }
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBody = body.trim();
    const cleanTitle = title.trim();
    if (!cleanBody && !cleanTitle) return;
    const now = new Date().toISOString();
    const firstLine = cleanBody.split('\n')[0]?.trim().slice(0, 42);
    const entry: DailyNoteEntry = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle || firstLine || (lang === 'bn' ? 'দৈনিক নোট' : 'Quick Note'),
      body: cleanBody,
      tag: tag || undefined,
      pinned: false,
      done: false,
      createdAt: now,
      updatedAt: now,
    };
    updateNotes((prev) => [entry, ...prev]);
    if (cloudReady && userId && navigator.onLine) {
      void supabase
        .from('staff_notes')
        .insert({
          staff_id: userId,
          title: entry.title,
          body: entry.body,
          tag: entry.tag || null,
          pinned: false,
          done: false,
        })
        .select('id')
        .single()
        .then(({ data }) => {
          if (data?.id) {
            updateNotes((prev) =>
              prev.map((n) => (n.id === entry.id ? { ...n, id: String(data.id) } : n)),
            );
          }
        });
    }
    setTitle('');
    setBody('');
    setTag('');
    triggerHaptic('success');
    showToast(lang === 'bn' ? 'নোট সেভ হয়েছে' : 'Note saved');
  };

  const handleTogglePin = (id: string) => {
    triggerHaptic('light');
    let nextPinned = false;
    updateNotes((prev) =>
      prev.map((n) => {
        if (n.id !== id) return n;
        nextPinned = !n.pinned;
        return { ...n, pinned: nextPinned };
      }),
    );
    if (cloudReady && !id.startsWith('note-') && navigator.onLine) {
      void supabase.from('staff_notes').update({ pinned: nextPinned, updated_at: new Date().toISOString() }).eq('id', id);
    }
  };

  const handleToggleDone = (id: string) => {
    triggerHaptic('light');
    let nextDone = false;
    updateNotes((prev) =>
      prev.map((n) => {
        if (n.id !== id) return n;
        nextDone = !n.done;
        return { ...n, done: nextDone };
      }),
    );
    if (cloudReady && !id.startsWith('note-') && navigator.onLine) {
      void supabase.from('staff_notes').update({ done: nextDone, updated_at: new Date().toISOString() }).eq('id', id);
    }
  };

  const handleDeleteNote = (id: string) => {
    triggerHaptic('warning');
    updateNotes((prev) => prev.filter((n) => n.id !== id));
    if (cloudReady && !id.startsWith('note-') && navigator.onLine) {
      void supabase.from('staff_notes').delete().eq('id', id);
    }
    showToast(lang === 'bn' ? 'নোট মুছে ফেলা হয়েছে' : 'Note deleted', { variant: 'info' });
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNote) return;
    const now = new Date().toISOString();
    const nextTitle = editTitle.trim() || editingNote.title;
    const nextBody = editBody.trim();
    const nextTag = editTag || undefined;
    updateNotes((prev) =>
      prev.map((n) =>
        n.id === editingNote.id
          ? {
              ...n,
              title: nextTitle,
              body: nextBody,
              tag: nextTag,
              updatedAt: now,
            }
          : n,
      ),
    );
    if (cloudReady && !editingNote.id.startsWith('note-') && navigator.onLine) {
      void supabase
        .from('staff_notes')
        .update({ title: nextTitle, body: nextBody, tag: nextTag || null, updated_at: now })
        .eq('id', editingNote.id);
    }
    setEditingNote(null);
    triggerHaptic('success');
    showToast(lang === 'bn' ? 'নোট আপডেট হয়েছে' : 'Note updated');
  };

  const handleCopy = async (text: string) => {
    const ok = await copyTextNativeOrWeb(text);
    if (ok) {
      triggerHaptic('light');
      showToast(t('copied'));
    }
  };

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes
      .filter((n) => {
        if (filter === 'pending' && n.done) return false;
        if (filter === 'pinned' && !n.pinned) return false;
        if (filter === 'done' && !n.done) return false;
        if (!q) return true;
        return (
          n.title.toLowerCase().includes(q) ||
          n.body.toLowerCase().includes(q) ||
          (n.tag || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.done !== b.done) return a.done ? 1 : -1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [notes, filter, search]);

  const counts = useMemo(
    () => ({
      all: notes.length,
      pending: notes.filter((n) => !n.done).length,
      pinned: notes.filter((n) => n.pinned).length,
      done: notes.filter((n) => n.done).length,
    }),
    [notes],
  );

  return (
    <div className="space-y-3">
      {/* Shared Team Notice / Pinboard (Crisp Four-Cornered Box) */}
      {(serverNotice || isOwner) && (
        <section className="glass-panel rounded-lg p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider">
                {lang === 'bn' ? 'টিম নোট বোর্ড (সবার জন্য)' : 'Shared Team Board'}
              </h2>
              <p className="text-[11px] text-[var(--text-soft)]">
                {lang === 'bn'
                  ? 'আজকের জরুরি নির্দেশনা বা স্টক আপডেট'
                  : 'Daily team instructions & stock notice'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {serverNotice && !editingNotice && (
                <button
                  type="button"
                  onClick={() => handleCopy(serverNotice)}
                  className="h-7 px-2.5 rounded-md bg-[var(--primary)]/12 text-[var(--primary)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>{t('copy')}</span>
                </button>
              )}
              {isOwner && !editingNotice && (
                <button
                  type="button"
                  onClick={() => setEditingNotice(true)}
                  className="h-7 px-2.5 rounded-md glass-sub text-[var(--text)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{t('edit')}</span>
                </button>
              )}
            </div>
          </div>

          {editingNotice ? (
            <div className="space-y-2">
              <textarea
                rows={4}
                value={noticeDraft}
                onChange={(e) => setNoticeDraft(e.target.value)}
                placeholder={
                  lang === 'bn'
                    ? 'টিমের সবার জন্য জরুরি নোট লিখুন...'
                    : 'Write a shared daily note for the team...'
                }
                className="w-full px-3 py-2.5 rounded-md glass-input text-[13px] text-[var(--text)] resize-y min-h-[100px]"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingNotice(false);
                    setNoticeDraft(serverNotice);
                  }}
                  className="h-8 px-3 rounded-md glass-sub text-xs font-bold text-[var(--text-soft)] cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={savingNotice}
                  onClick={handleSaveTeamNotice}
                  className="h-8 px-3 rounded-md bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{t('save')}</span>
                </button>
              </div>
            </div>
          ) : serverNotice ? (
            <pre className="glass-sub rounded-md p-3 text-[13px] whitespace-pre-wrap break-words select-text font-sans text-[var(--text)] leading-relaxed">
              {serverNotice}
            </pre>
          ) : (
            <div className="text-[11px] text-[var(--text-soft)] italic">
              {lang === 'bn'
                ? 'টিমের জন্য কোনো জরুরি নোট সেট করা নেই — এডিট চাপুন।'
                : 'No shared team notice set — tap Edit to add one.'}
            </div>
          )}
        </section>
      )}

      {/* Spacious Four-Cornered Daily Notepad & Order Form Scratchpad */}
      <form onSubmit={handleAddNote} className="glass-panel rounded-lg p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wider">
              {lang === 'bn' ? 'দৈনন্দিন নোটপ্যাড ও অর্ডার ফর্ম বক্স' : 'Daily Notepad & Order Scratchpad'}
            </h3>
            <p className="text-[11px] text-[var(--text-soft)]">
              {lang === 'bn'
                ? 'কাস্টমারের পাঠানো অর্ডার ফর্ম পেস্ট করে সম্পূর্ণ দেখুন ও কপি করে ইনপুট দিন'
                : 'Paste full customer order forms here to view cleanly & copy parts fast'}
            </p>
          </div>
          <span className="text-[11px] font-bold text-[var(--primary)] tabular-nums shrink-0">
            {counts.pending} {lang === 'bn' ? 'বাকি' : 'open'}
          </span>
        </div>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            lang === 'bn'
              ? 'শিরোনাম বা কাস্টমারের নাম (ঐচ্ছিক)...'
              : 'Title or customer name (optional)...'
          }
          className="w-full px-3 py-2 rounded-md glass-input text-xs font-semibold text-[var(--text)]"
        />

        <textarea
          rows={6}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            lang === 'bn'
              ? 'কাস্টমারের পুরো অর্ডার ফর্ম বা মেসেজ এখানে পেস্ট করুন...\nনাম:\nফোন:\nঠিকানা:\nপ্রোডাক্ট ও সাইজ:'
              : 'Paste full customer order form or detailed daily notes here...'
          }
          className="w-full px-3 py-2.5 rounded-md glass-input text-[13px] leading-relaxed text-[var(--text)] min-h-[160px] resize-y"
        />

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {TAG_OPTIONS.map((opt) => {
              const val = lang === 'bn' ? opt.id : opt.en;
              const active = tag === val;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTag(active ? '' : val)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                    active
                      ? 'bg-[var(--primary)] text-white'
                      : 'glass-sub text-[var(--text-soft)]'
                  }`}
                >
                  #{val}
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={!title.trim() && !body.trim()}
            className="h-9 px-4 rounded-md bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'bn' ? 'নোট সেভ করুন' : 'Save Note'}</span>
          </button>
        </div>
      </form>

      {/* Filter Tabs + Search */}
      {notes.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" data-no-swipe="true">
            {(
              [
                { id: 'all', bn: `সব (${counts.all})`, en: `All (${counts.all})` },
                { id: 'pending', bn: `বাকি (${counts.pending})`, en: `Open (${counts.pending})` },
                { id: 'pinned', bn: `পিন (${counts.pinned})`, en: `Pinned (${counts.pinned})` },
                { id: 'done', bn: `সম্পন্ন (${counts.done})`, en: `Done (${counts.done})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 rounded-md text-[11px] font-bold whitespace-nowrap cursor-pointer ${
                  filter === f.id
                    ? 'bg-[var(--primary)] text-white'
                    : 'glass-card text-[var(--text-soft)]'
                }`}
              >
                {lang === 'bn' ? f.bn : f.en}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-soft)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'নোট বা অর্ডার ফর্ম খুঁজুন...' : 'Search notes...'}
              className="w-full pl-9 pr-8 py-2 rounded-md glass-input text-xs text-[var(--text)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-soft)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Notes List (Crisp Four-Cornered Cards Displaying Complete Pasted Text) */}
      {filteredNotes.length === 0 ? (
        <div className="glass-card rounded-lg p-6 text-center space-y-1">
          <div className="text-xs font-bold text-[var(--text)]">
            {notes.length === 0
              ? lang === 'bn'
                ? 'এখনো কোনো নোট লেখা হয়নি'
                : 'No personal notes yet'
              : lang === 'bn'
                ? 'কোনো নোট পাওয়া যায়নি'
                : 'No matching notes'}
          </div>
          <p className="text-[11px] text-[var(--text-soft)]">
            {lang === 'bn'
              ? 'উপরের বড় বক্সে কাস্টমারের অর্ডার ফর্ম পেস্ট করে সেভ করুন — সম্পূর্ণ লেখা এখানে দেখা যাবে।'
              : 'Paste customer order forms above to view every line clearly without clipping.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotes.map((n) => {
            const copyContent = n.body || n.title;
            return (
              <div key={n.id} className="glass-card rounded-lg p-3.5 space-y-2.5">
                {/* Note Header */}
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleDone(n.id)}
                    className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer flex-1"
                  >
                    <span
                      className={`w-4.5 h-4.5 rounded-sm border flex items-center justify-center shrink-0 ${
                        n.done
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : 'border-[var(--border-strong)] bg-[var(--input-bg)]'
                      }`}
                    >
                      {n.done && <Check className="w-3 h-3" />}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span
                        className={`text-[13.5px] font-extrabold ${
                          n.done
                            ? 'line-through text-[var(--text-muted)]'
                            : 'text-[var(--text)]'
                        }`}
                      >
                        {n.title}
                      </span>
                      {n.tag && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[10px] font-bold text-[var(--primary)]">
                          #{n.tag}
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTogglePin(n.id)}
                      aria-label="Pin"
                      className={`w-7 h-7 rounded-md inline-flex items-center justify-center cursor-pointer ${
                        n.pinned
                          ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                          : 'glass-sub text-[var(--text-soft)]'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNote(n);
                        setEditTitle(n.title);
                        setEditBody(n.body);
                        setEditTag(n.tag || '');
                      }}
                      aria-label={t('edit')}
                      className="w-7 h-7 rounded-md glass-sub text-[var(--text-soft)] hover:text-[var(--primary)] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(n.id)}
                      aria-label={t('delete')}
                      className="w-7 h-7 rounded-md bg-red-500/10 text-[var(--danger)] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Full Unclipped Rectangular Text Body */}
                {n.body && (
                  <div
                    className={`rounded-md border border-[var(--border-subtle)] bg-[var(--surface-2)]/70 p-3 text-[13px] leading-relaxed whitespace-pre-wrap break-words select-text ${
                      n.done ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text)]'
                    }`}
                  >
                    {n.body}
                  </div>
                )}

                {/* Quick Action Bar for Pasted Order Forms */}
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(copyContent)}
                    className="flex-1 h-8 px-3 rounded-md bg-[var(--primary)]/12 hover:bg-[var(--primary)]/18 text-[var(--primary)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'পুরো লেখা কপি করুন' : 'Copy Full Text'}</span>
                  </button>
                  {perms.create_orders && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        navigate('/new', {
                          state: { rawOrderText: copyContent },
                        });
                      }}
                      className="h-8 px-3 rounded-md bg-[#1877f2] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'অর্ডারে রূপান্তর' : 'Convert to Order'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Personal Note Modal (Spacious Four-Cornered) */}
      {editingNote && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingNote(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg glass-modal rounded-t-xl sm:rounded-lg p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text)]">
                {lang === 'bn' ? 'নোট এডিট করুন' : 'Edit Note'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingNote(null)}
                className="w-8 h-8 rounded-md glass-sub flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-md glass-input text-xs font-semibold text-[var(--text)]"
            />
            <textarea
              rows={9}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              className="w-full px-3 py-2.5 rounded-md glass-input text-[13px] leading-relaxed text-[var(--text)] min-h-[210px] resize-y"
            />
            <div className="flex items-center gap-1.5 flex-wrap">
              {TAG_OPTIONS.map((opt) => {
                const val = lang === 'bn' ? opt.id : opt.en;
                const active = editTag === val;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setEditTag(active ? '' : val)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                      active
                        ? 'bg-[var(--primary)] text-white'
                        : 'glass-sub text-[var(--text-soft)]'
                    }`}
                  >
                    #{val}
                  </button>
                );
              })}
            </div>
            <button
              type="submit"
              className="w-full h-10 rounded-md bg-[var(--primary)] text-white text-xs font-bold cursor-pointer"
            >
              {t('save')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default DailyNotepad;
