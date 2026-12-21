import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCheck,
  RefreshCw,
  Send,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { useStaffList } from '@/hooks/useAppData';
import {
  getChatChannelKey,
  markChannelRead,
  useTeamMessages,
} from '@/hooks/useTeamChat';
import {
  getBrowserNotificationPermission,
  requestDutyNotificationPermission,
} from '@/lib/dutyNotification';
import { formatTimeShort, formatDateShort } from '@/lib/format';
import { triggerHaptic } from '@/lib/haptics';

export const TeamChatPanel: React.FC = () => {
  const { lang } = useI18n();
  const { user, isOwner } = useAuth();
  const { showToast } = useToast();
  const { data: staffList = [] } = useStaffList();

  const userId = user?.id || '';
  const {
    messages,
    loading,
    tableMissing,
    error,
    unreadCounts,
    sendMessage,
    deleteMessage,
    reload,
  } = useTeamMessages();

  const [activeChannel, setActiveChannel] = useState<'group' | 'dm'>('group');
  const [peerId, setPeerId] = useState<string>('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [notifPerm, setNotifPerm] = useState(getBrowserNotificationPermission());

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const peers = useMemo(
    () => staffList.filter((s) => s.id && s.id !== userId),
    [staffList, userId],
  );

  const activeKey = getChatChannelKey(activeChannel, peerId);

  useEffect(() => {
    if (activeChannel === 'dm' && !peerId && peers.length > 0) {
      setPeerId(peers[0].id);
    }
  }, [activeChannel, peerId, peers]);

  const threadMessages = useMemo(() => {
    if (activeChannel === 'group') {
      return messages.filter((m) => m.channel === 'group');
    }
    if (!peerId) return [];
    return messages.filter(
      (m) =>
        m.channel === 'dm' &&
        ((m.sender_id === userId && m.recipient_id === peerId) ||
          (m.sender_id === peerId && m.recipient_id === userId)),
    );
  }, [activeChannel, messages, peerId, userId]);

  // Mark active channel read when viewing messages
  useEffect(() => {
    if (userId && (activeChannel === 'group' || peerId)) {
      markChannelRead(userId, activeKey);
    }
  }, [activeChannel, activeKey, peerId, threadMessages.length, userId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [activeKey, threadMessages.length]);

  const handleEnableNotif = async () => {
    triggerHaptic('light');
    const res = await requestDutyNotificationPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      showToast(
        lang === 'bn' ? 'মেসেজ নোটিফিকেশন চালু হয়েছে' : 'Chat notifications enabled',
      );
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending) return;
    setSending(true);
    setDraft('');
    triggerHaptic('light');

    const res = await sendMessage({
      channel: activeChannel,
      recipientId: activeChannel === 'dm' ? peerId : null,
      body: clean,
    });
    if (!res.ok) {
      setDraft(clean);
      showToast(res.error || (lang === 'bn' ? 'মেসেজ পাঠানো যায়নি' : 'Failed to send'), {
        variant: 'error',
      });
    }
    setSending(false);
  };

  if (tableMissing) {
    return (
      <div className="glass-panel rounded-2xl p-5 space-y-2.5 text-center">
        <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
          <AlertCircle className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-extrabold text-[var(--text)]">
          {lang === 'bn' ? 'টিম চ্যাট চালু করতে SQL সেটআপ প্রয়োজন' : 'Team Chat Database Setup Needed'}
        </h3>
        <p className="text-xs text-[var(--text-soft)] leading-relaxed max-w-md mx-auto">
          {lang === 'bn'
            ? 'Supabase SQL Editor-এ নতুন 016_team_chat_notes_feedback.sql ফাইলটি একবার রান করুন — সাথে সাথে সবার রিয়েল-টাইম গ্রুপ চ্যাট ও ডাইরেক্ট মেসেজ চালু হয়ে যাবে।'
            : 'Run supabase/migrations/016_team_chat_notes_feedback.sql once in your Supabase SQL Editor to enable real-time group & direct messaging.'}
        </p>
        <button
          type="button"
          onClick={() => void reload()}
          className="h-9 px-4 rounded-xl bg-[var(--primary)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{lang === 'bn' ? 'আবার চেক করুন' : 'Retry'}</span>
        </button>
      </div>
    );
  }

  const activePeer = peers.find((p) => p.id === peerId);

  return (
    <div className="space-y-2.5">
      {/* Channel Strip: Group + Direct Team Members */}
      <div className="glass-panel rounded-2xl p-2 space-y-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-extrabold text-[var(--text-soft)] uppercase tracking-wide">
            {lang === 'bn' ? 'গ্রুপ ও ডাইরেক্ট মেসেজ' : 'Team Channels'}
          </span>
          {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
            <button
              type="button"
              onClick={handleEnableNotif}
              className="h-7 px-2.5 rounded-lg bg-[var(--primary)]/12 text-[var(--primary)] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Bell className="w-3 h-3" />
              <span>{lang === 'bn' ? 'নোটিফিকেশন চালু' : 'Enable Alerts'}</span>
            </button>
          )}
          {notifPerm === 'granted' && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400">
              <BellRing className="w-3 h-3" />
              <span>{lang === 'bn' ? 'অ্যালার্ট চালু' : 'Alerts On'}</span>
            </span>
          )}
        </div>

        <div
          data-no-swipe="true"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveChannel('group');
            }}
            className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
              activeChannel === 'group'
                ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                : 'glass-sub text-[var(--text)] border-transparent'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'টিম গ্রুপ' : 'Team Group'}</span>
            {(unreadCounts.byKey['group'] || 0) > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center">
                {unreadCounts.byKey['group']}
              </span>
            )}
          </button>

          {peers.map((member) => {
            const key = getChatChannelKey('dm', member.id);
            const active = activeChannel === 'dm' && peerId === member.id;
            const unread = unreadCounts.byKey[key] || 0;
            return (
              <button
                key={member.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveChannel('dm');
                  setPeerId(member.id);
                }}
                className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                    : 'glass-sub text-[var(--text)] border-transparent'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                <span className="max-w-[110px] truncate">{member.name}</span>
                {unread > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center">
                    {unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-[var(--danger)] text-xs font-semibold">
          {error}
        </div>
      )}

      {/* Message Thread Box */}
      <div className="glass-card rounded-2xl overflow-hidden flex flex-col">
        <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-full bg-[var(--primary)]/12 text-[var(--primary)] flex items-center justify-center shrink-0">
              {activeChannel === 'group' ? (
                <Users className="w-3.5 h-3.5" />
              ) : (
                <User className="w-3.5 h-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-[var(--text)] truncate">
                {activeChannel === 'group'
                  ? lang === 'bn'
                    ? 'টিম গ্রুপ চ্যাট (সবার জন্য)'
                    : 'Team Group Chat'
                  : activePeer?.name || (lang === 'bn' ? 'সদস্য নির্বাচন করুন' : 'Direct Message')}
              </div>
              <div className="text-[10.5px] text-[var(--text-soft)]">
                {activeChannel === 'group'
                  ? lang === 'bn'
                    ? `${staffList.length} জন সদস্য · রিয়েল-টাইম`
                    : `${staffList.length} members · Live`
                  : lang === 'bn'
                    ? 'ব্যক্তিগত মেসেজ ও নোটিফিকেশন'
                    : 'Private 1-to-1 message'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void reload()}
            aria-label="Refresh messages"
            className="w-8 h-8 rounded-lg glass-sub text-[var(--text-soft)] flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-3 space-y-2.5 max-h-[50vh] min-h-[240px] overflow-y-auto">
          {loading ? (
            <div className="py-10 text-center text-xs text-[var(--text-soft)]">
              {lang === 'bn' ? 'মেসেজ লোড হচ্ছে...' : 'Loading messages...'}
            </div>
          ) : threadMessages.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <div className="text-xs font-bold text-[var(--text)]">
                {lang === 'bn' ? 'এখনো কোনো মেসেজ নেই' : 'No messages yet'}
              </div>
              <p className="text-[11px] text-[var(--text-soft)]">
                {lang === 'bn'
                  ? 'কাজের নির্দেশনা বা আপডেট দিতে নিচে মেসেজ লিখুন — সাথে সাথে নোটিফিকেশন চলে যাবে।'
                  : 'Send a task update or question — team members receive an instant alert.'}
              </p>
            </div>
          ) : (
            threadMessages.map((msg, idx) => {
              const isMine = msg.sender_id === userId;
              const prev = threadMessages[idx - 1];
              const showDate =
                !prev ||
                formatDateShort(prev.created_at, lang) !==
                  formatDateShort(msg.created_at, lang);
              const canDelete = isMine || isOwner;

              return (
                <React.Fragment key={msg.id}>
                  {showDate && (
                    <div className="text-center py-1">
                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[10px] font-semibold text-[var(--text-soft)]">
                        {formatDateShort(msg.created_at, lang)}
                      </span>
                    </div>
                  )}
                  <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                    {!isMine && activeChannel === 'group' && (
                      <span className="text-[10px] font-bold text-[var(--primary)] px-1 mb-0.5">
                        {msg.sender_name || 'Member'}
                      </span>
                    )}
                    <div
                      className={`group max-w-[84%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words relative ${
                        isMine
                          ? 'bg-[var(--primary)] text-white rounded-br-sm'
                          : 'glass-sub text-[var(--text)] rounded-bl-sm'
                      }`}
                    >
                      {msg.body}
                      <div
                        className={`flex items-center justify-end gap-1 mt-1 text-[9.5px] ${
                          isMine ? 'text-white/75' : 'text-[var(--text-soft)]'
                        }`}
                      >
                        <span className="tabular-nums">{formatTimeShort(msg.created_at)}</span>
                        {isMine && <CheckCheck className="w-3 h-3" />}
                        {canDelete && !msg.id.startsWith('temp-') && (
                          <button
                            type="button"
                            onClick={() => void deleteMessage(msg.id)}
                            aria-label="Delete"
                            className={`ml-1 opacity-70 hover:opacity-100 cursor-pointer ${
                              isMine ? 'text-white' : 'text-[var(--danger)]'
                            }`}
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="p-2.5 border-t border-[var(--border-subtle)] flex items-end gap-2 bg-[var(--surface)]"
        >
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend(e as unknown as React.FormEvent);
              }
            }}
            placeholder={
              activeChannel === 'group'
                ? lang === 'bn'
                  ? 'টিম গ্রুপে মেসেজ লিখুন...'
                  : 'Message the team...'
                : lang === 'bn'
                  ? `${activePeer?.name || 'সদস্যকে'} মেসেজ লিখুন...`
                  : `Message ${activePeer?.name || 'member'}...`
            }
            className="flex-1 px-3 py-2 rounded-xl glass-input text-[13px] text-[var(--text)] resize-none max-h-28"
          />
          <button
            type="submit"
            disabled={!draft.trim() || sending || (activeChannel === 'dm' && !peerId)}
            aria-label="Send"
            className="h-10 w-10 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-dark)] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 tactile"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};

export default TeamChatPanel;
