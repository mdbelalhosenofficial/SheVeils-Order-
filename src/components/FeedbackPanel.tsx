import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertCircle,
  Bug,
  CheckCircle2,
  Clock,
  Copy,
  Lightbulb,
  MessageSquareWarning,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { isTableMissingError } from '@/hooks/useTeamChat';
import { sendTeamMessageNotification } from '@/lib/dutyNotification';
import { formatDateShort, formatTimeShort } from '@/lib/format';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import { isBelalAccount } from '@/lib/permissions';
import type {
  AppFeedback,
  FeedbackPriority,
  FeedbackStatus,
  FeedbackType,
} from '@/types';

export const FeedbackPanel: React.FC = () => {
  const { lang } = useI18n();
  const { user, staff } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const userId = user?.id || '';
  const isBelal = isBelalAccount(user, staff);

  const [items, setItems] = useState<AppFeedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [filter, setFilter] = useState<'all' | FeedbackStatus>('all');

  // Form state
  const [type, setType] = useState<FeedbackType>('bug');
  const [priority, setPriority] = useState<FeedbackPriority>('normal');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Owner reply drafts
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const loadFeedback = useCallback(async () => {
    if (!userId || !isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    try {
      let query = supabase
        .from('app_feedback')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150);
      if (!isBelal) {
        query = query.eq('staff_id', userId);
      }
      const { data, error } = await query;

      if (error) {
        if (isTableMissingError(error)) {
          setTableMissing(true);
        } else {
          showToast(error.message, { variant: 'error' });
        }
        return;
      }
      setTableMissing(false);
      setItems((data as AppFeedback[]) || []);
    } catch (err) {
      if (isTableMissingError(err)) setTableMissing(true);
    } finally {
      setLoading(false);
    }
  }, [isBelal, showToast, userId]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  useEffect(() => {
    if (!userId || !isSupabaseConfigured || tableMissing) return;
    let active = true;
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ch = supabase
      .channel(`app_feedback_${userId}_${suffix}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_feedback' },
        (payload) => {
          if (!active) return;
          if (payload.eventType === 'INSERT') {
            const row = payload.new as AppFeedback;
            if (!row?.id || (!isBelal && row.staff_id !== userId)) return;
            setItems((prev) => (prev.some((i) => i.id === row.id) ? prev : [row, ...prev]));
            if (isBelal && row.staff_id !== userId) {
              void sendTeamMessageNotification(
                row.staff_name || 'Member',
                row.title,
                lang === 'bn' ? 'নতুন অভিযোগ/পরামর্শ' : 'New App Feedback',
                `sheveils-fb-${row.id}`,
              );
            }
          } else if (payload.eventType === 'UPDATE') {
            const row = payload.new as AppFeedback;
            if (!isBelal && row.staff_id !== userId) return;
            setItems((prev) => prev.map((i) => (i.id === row.id ? row : i)));
          } else if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) setItems((prev) => prev.filter((i) => i.id !== oldId));
          }
        },
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(ch);
    };
  }, [isBelal, lang, tableMissing, userId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting || !userId) return;
    setSubmitting(true);
    triggerHaptic('light');

    try {
      const { data, error } = await supabase
        .from('app_feedback')
        .insert({
          staff_id: userId,
          staff_name: staff?.name || 'Member',
          type,
          priority,
          title: title.trim(),
          description: description.trim(),
          page_path: location.pathname,
          status: 'open',
        })
        .select('*')
        .single();

      if (error) {
        if (isTableMissingError(error)) setTableMissing(true);
        throw error;
      }

      setItems((prev) => [data as AppFeedback, ...prev.filter((i) => i.id !== (data as AppFeedback).id)]);
      setTitle('');
      setDescription('');
      setPriority('normal');
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? 'অভিযোগ / পরামর্শ পাঠানো হয়েছে!'
          : 'Report submitted successfully',
      );
    } catch (err) {
      showToast((err as Error)?.message || 'Failed to submit', { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (item: AppFeedback, nextStatus: FeedbackStatus) => {
    if (!isBelal) return;
    const reply = (replyDrafts[item.id] ?? item.owner_reply ?? '').trim() || null;
    const patch = {
      status: nextStatus,
      owner_reply: reply,
      resolved_at: nextStatus === 'resolved' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...patch } : i)));
    const { error } = await supabase.from('app_feedback').update(patch).eq('id', item.id);
    if (error) {
      showToast(error.message, { variant: 'error' });
      void loadFeedback();
      return;
    }
    triggerHaptic('success');
    showToast(lang === 'bn' ? 'স্ট্যাটাস আপডেট হয়েছে' : 'Status updated');
  };

  const handleDelete = async (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
    await supabase.from('app_feedback').delete().eq('id', id);
    showToast(lang === 'bn' ? 'মুছে ফেলা হয়েছে' : 'Deleted', { variant: 'info' });
  };

  const handleCopyReport = async (item: AppFeedback) => {
    const text = [
      `[${item.type.toUpperCase()} · ${item.priority.toUpperCase()}] ${item.title}`,
      `By: ${item.staff_name} · Page: ${item.page_path || '/'}`,
      `Status: ${item.status}`,
      item.description ? `\nDetails:\n${item.description}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const ok = await copyTextNativeOrWeb(text);
    if (ok) {
      triggerHaptic('light');
      showToast(lang === 'bn' ? 'রিপোর্ট কপি হয়েছে' : 'Report copied');
    }
  };

  const filtered = useMemo(
    () => (filter === 'all' ? items : items.filter((i) => i.status === filter)),
    [filter, items],
  );

  const counts = useMemo(
    () => ({
      all: items.length,
      open: items.filter((i) => i.status === 'open').length,
      in_progress: items.filter((i) => i.status === 'in_progress').length,
      resolved: items.filter((i) => i.status === 'resolved').length,
    }),
    [items],
  );

  if (tableMissing) {
    return (
      <div className="glass-panel rounded-2xl p-5 space-y-2.5 text-center">
        <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
          <AlertCircle className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-extrabold text-[var(--text)]">
          {lang === 'bn' ? 'অভিযোগ বক্স চালু করতে SQL সেটআপ প্রয়োজন' : 'Feedback Box Setup Needed'}
        </h3>
        <p className="text-xs text-[var(--text-soft)] leading-relaxed max-w-md mx-auto">
          {lang === 'bn'
            ? 'Supabase SQL Editor-এ 016_team_chat_notes_feedback.sql রান করলেই অভিযোগ, বাগ রিপোর্ট ও উন্নতি পরামর্শ বক্স চালু হবে।'
            : 'Run supabase/migrations/016_team_chat_notes_feedback.sql in your Supabase SQL Editor to activate the feedback & bug tracker.'}
        </p>
        <button
          type="button"
          onClick={() => void loadFeedback()}
          className="h-9 px-4 rounded-xl bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{lang === 'bn' ? 'আবার চেক করুন' : 'Retry'}</span>
        </button>
      </div>
    );
  }

  const typeMeta: Record<FeedbackType, { bn: string; en: string; icon: React.ComponentType<{ className?: string }>; cls: string }> = {
    bug: { bn: 'বাগ / সমস্যা', en: 'Bug', icon: Bug, cls: 'bg-rose-500/12 text-rose-600 dark:text-rose-400' },
    improvement: { bn: 'উন্নতি পরামর্শ', en: 'Idea', icon: Lightbulb, cls: 'bg-amber-500/14 text-amber-600 dark:text-amber-400' },
    complaint: { bn: 'অভিযোগ', en: 'Issue', icon: MessageSquareWarning, cls: 'bg-blue-500/12 text-[#1877f2]' },
  };

  const statusMeta: Record<FeedbackStatus, { bn: string; en: string; cls: string }> = {
    open: { bn: 'অপেক্ষমান', en: 'Open', cls: 'bg-amber-500/14 text-amber-700 dark:text-amber-300' },
    in_progress: { bn: 'চলমান', en: 'Fixing', cls: 'bg-blue-500/14 text-[#1877f2]' },
    resolved: { bn: 'সমাধান হয়েছে', en: 'Resolved', cls: 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300' },
  };

  return (
    <div className="space-y-3">
      {/* Submit Form */}
      <form onSubmit={handleSubmit} className="glass-panel rounded-2xl p-3.5 space-y-2.5">
        <div>
          <h3 className="text-xs font-extrabold text-[var(--text)] uppercase tracking-wide">
            {lang === 'bn' ? 'সমস্যা, অভিযোগ বা উন্নতি পরামর্শ জানান' : 'Report Bug or Suggest Improvement'}
          </h3>
          <p className="text-[11px] text-[var(--text-soft)]">
            {lang === 'bn'
              ? 'অ্যাপের কোথাও ভুল, অভিযোগ বা পরামর্শ থাকলে এখানে লিখুন — এটি সরাসরি শুধু বেলালের কাছে যাবে।'
              : 'Spot a glitch or have an idea? This goes privately and directly to Belal only.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['bug', 'improvement', 'complaint'] as FeedbackType[]).map((k) => {
            const Icon = typeMeta[k].icon;
            const active = type === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setType(k)}
                className={`h-8 px-3 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  active ? 'bg-[var(--primary)] text-white' : 'glass-sub text-[var(--text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? typeMeta[k].bn : typeMeta[k].en}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setPriority((p) => (p === 'urgent' ? 'normal' : 'urgent'))}
            className={`h-8 px-2.5 rounded-xl text-[11px] font-bold ml-auto cursor-pointer ${
              priority === 'urgent'
                ? 'bg-rose-600 text-white'
                : 'glass-sub text-[var(--text-soft)]'
            }`}
          >
            {priority === 'urgent'
              ? lang === 'bn'
                ? 'জরুরি!'
                : 'Urgent!'
              : lang === 'bn'
                ? 'সাধারণ'
                : 'Normal'}
          </button>
        </div>

        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            lang === 'bn'
              ? 'সংক্ষেপে সমস্যা বা পরামর্শের শিরোনাম...'
              : 'Short title (e.g. Print button misses page 2)...'
          }
          className="w-full px-3 py-2 rounded-xl glass-input text-xs font-semibold text-[var(--text)]"
        />

        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={
            lang === 'bn'
              ? 'কোথায় সমস্যা হচ্ছে বা কী পরিবর্তন করলে ভালো হবে বিস্তারিত লিখুন...'
              : 'Describe what happened or what should be improved...'
          }
          className="w-full px-3 py-2 rounded-xl glass-input text-[13px] text-[var(--text)] resize-y"
        />

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!title.trim() || submitting}
            className="h-9 px-4 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'রিপোর্ট পাঠান' : 'Submit Report'}</span>
          </button>
        </div>
      </form>

      {/* Filter Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" data-no-swipe="true">
        {(
          [
            { id: 'all', bn: `সব (${counts.all})`, en: `All (${counts.all})` },
            { id: 'open', bn: `অপেক্ষমান (${counts.open})`, en: `Open (${counts.open})` },
            { id: 'in_progress', bn: `চলমান (${counts.in_progress})`, en: `Fixing (${counts.in_progress})` },
            { id: 'resolved', bn: `সমাধান (${counts.resolved})`, en: `Done (${counts.resolved})` },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`h-8 px-3 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer ${
              filter === f.id ? 'bg-[var(--primary)] text-white' : 'glass-card text-[var(--text-soft)]'
            }`}
          >
            {lang === 'bn' ? f.bn : f.en}
          </button>
        ))}
      </div>

      {/* Reports List */}
      {loading ? (
        <div className="glass-card rounded-2xl p-6 text-center text-xs text-[var(--text-soft)]">
          {lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading reports...'}
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-card rounded-2xl p-6 text-center text-xs text-[var(--text-soft)]">
          {lang === 'bn' ? 'কোনো অভিযোগ বা পরামর্শ নেই' : 'No reports found'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const tm = typeMeta[item.type] || typeMeta.bug;
            const sm = statusMeta[item.status] || statusMeta.open;
            const Icon = tm.icon;
            return (
              <div key={item.id} className="glass-card rounded-2xl p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${tm.cls}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13px] font-extrabold text-[var(--text)]">
                          {item.title}
                        </span>
                        {item.priority === 'urgent' && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9.5px] font-bold">
                            {lang === 'bn' ? 'জরুরি' : 'URGENT'}
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-soft)] flex items-center gap-1.5 flex-wrap mt-0.5">
                        <span className="font-semibold text-[var(--text)]">{item.staff_name}</span>
                        <span>·</span>
                        <span>
                          {formatDateShort(item.created_at, lang)} {formatTimeShort(item.created_at)}
                        </span>
                        {item.page_path && <span>· {item.page_path}</span>}
                      </div>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${sm.cls}`}>
                    {lang === 'bn' ? sm.bn : sm.en}
                  </span>
                </div>

                {item.description && (
                  <p className="text-xs text-[var(--text)] leading-relaxed whitespace-pre-wrap break-words bg-[var(--surface-2)]/60 rounded-xl p-2.5 m-0">
                    {item.description}
                  </p>
                )}

                {item.owner_reply && (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                    <span className="font-bold">
                      {lang === 'bn' ? 'বেলালের উত্তর: ' : "Belal's Reply: "}
                    </span>
                    {item.owner_reply}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyReport(item)}
                    className="h-7 px-2.5 rounded-lg glass-sub text-[11px] font-bold text-[var(--primary)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'কপি' : 'Copy'}</span>
                  </button>

                  {(isBelal || item.staff_id === userId) && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      className="h-7 px-2.5 rounded-lg bg-red-500/10 text-[var(--danger)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{lang === 'bn' ? 'মুছুন' : 'Delete'}</span>
                    </button>
                  )}
                </div>

                {isBelal && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                    <input
                      type="text"
                      value={replyDrafts[item.id] ?? item.owner_reply ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder={
                        lang === 'bn' ? 'মন্তব্য বা সমাধানের নোট লিখুন...' : 'Add reply or fix note...'
                      }
                      className="w-full px-3 py-1.5 rounded-lg glass-input text-xs text-[var(--text)]"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(item, 'in_progress')}
                        className="h-7 px-2.5 rounded-lg bg-blue-500/14 text-[#1877f2] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Clock className="w-3 h-3" />
                        <span>{lang === 'bn' ? 'কাজ চলছে' : 'In Progress'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(item, 'resolved')}
                        className="h-7 px-2.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{lang === 'bn' ? 'সমাধান হয়েছে' : 'Mark Resolved'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default FeedbackPanel;
