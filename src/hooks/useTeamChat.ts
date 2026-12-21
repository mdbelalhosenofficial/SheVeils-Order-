import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useStaffList } from '@/hooks/useAppData';
import { sendTeamMessageNotification } from '@/lib/dutyNotification';
import type { TeamMessage } from '@/types';

const READ_KEY_PREFIX = 'sheveils_chat_last_read_v1_';

export function getChatChannelKey(channel: 'group' | 'dm', peerId?: string | null): string {
  return channel === 'group' ? 'group' : `dm:${peerId || ''}`;
}

export function readLastReadMap(userId?: string | null): Record<string, string> {
  if (!userId) return {};
  try {
    const raw = localStorage.getItem(`${READ_KEY_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function markChannelRead(userId: string | null | undefined, channelKey: string): void {
  if (!userId) return;
  try {
    const map = readLastReadMap(userId);
    map[channelKey] = new Date().toISOString();
    localStorage.setItem(`${READ_KEY_PREFIX}${userId}`, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('sheveils:chat-read'));
  } catch {
    // ignore storage errors
  }
}

export function isTableMissingError(err: unknown): boolean {
  const msg = String((err as { message?: string; code?: string })?.message || '').toLowerCase();
  const code = String((err as { code?: string })?.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('team_messages') && (msg.includes('does not exist') || msg.includes('schema cache')) ||
    msg.includes('app_feedback') && (msg.includes('does not exist') || msg.includes('schema cache')) ||
    msg.includes('staff_notes') && (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

export function useTeamMessages(options?: { notifyOnIncoming?: boolean }) {
  const { user, staff, isOwner } = useAuth();
  const { data: staffList = [] } = useStaffList();
  const userId = user?.id || '';
  const notifyOnIncoming = options?.notifyOnIncoming ?? false;

  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readVersion, setReadVersion] = useState(0);

  const staffNameMapRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const map = new Map<string, string>();
    for (const s of staffList) {
      if (s.id && s.name) map.set(s.id, s.name);
    }
    staffNameMapRef.current = map;
  }, [staffList]);

  useEffect(() => {
    const onRead = () => setReadVersion((v) => v + 1);
    window.addEventListener('sheveils:chat-read', onRead);
    return () => window.removeEventListener('sheveils:chat-read', onRead);
  }, []);

  const hydrateMessage = useCallback(
    (row: TeamMessage): TeamMessage => ({
      ...row,
      sender_name:
        row.sender_name || staffNameMapRef.current.get(row.sender_id) || 'Member',
    }),
    [],
  );

  const loadMessages = useCallback(async () => {
    if (!userId || !isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    try {
      const { data, error: qErr } = await supabase
        .from('team_messages')
        .select('id, channel, sender_id, recipient_id, body, created_at')
        .order('created_at', { ascending: true })
        .limit(250);

      if (qErr) {
        if (isTableMissingError(qErr)) {
          setTableMissing(true);
          setError(null);
        } else {
          setError(qErr.message);
        }
        return;
      }

      setTableMissing(false);
      setError(null);
      setMessages(((data as TeamMessage[]) || []).map(hydrateMessage));
    } catch (err) {
      if (isTableMissingError(err)) {
        setTableMissing(true);
        setError(null);
      } else {
        setError((err as Error)?.message || 'Failed to load messages');
      }
    } finally {
      setLoading(false);
    }
  }, [hydrateMessage, userId]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  // Realtime subscription with idempotent deduplication
  useEffect(() => {
    if (!userId || !isSupabaseConfigured || tableMissing) return;

    let active = true;
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const channel = supabase
      .channel(`team_messages_${userId}_${notifyOnIncoming ? 'global' : 'panel'}_${suffix}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'team_messages' },
        (payload) => {
          if (!active) return;
          const incoming = payload.new as TeamMessage;
          if (!incoming?.id) return;
          const isVisible =
            incoming.channel === 'group' ||
            incoming.sender_id === userId ||
            incoming.recipient_id === userId ||
            isOwner;
          if (!isVisible) return;

          const hydrated = hydrateMessage(incoming);
          setMessages((prev) => {
            if (prev.some((m) => m.id === hydrated.id)) return prev;
            return [...prev, hydrated];
          });

          if (notifyOnIncoming && incoming.sender_id !== userId) {
            const label = incoming.channel === 'group' ? 'টিম গ্রুপ' : 'ডাইরেক্ট মেসেজ';
            void sendTeamMessageNotification(
              hydrated.sender_name || 'Member',
              hydrated.body,
              label,
              `sheveils-msg-${incoming.id}`,
            );
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'team_messages' },
        (payload) => {
          if (!active) return;
          const oldId = (payload.old as { id?: string })?.id;
          if (!oldId) return;
          setMessages((prev) => prev.filter((m) => m.id !== oldId));
        },
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [hydrateMessage, isOwner, notifyOnIncoming, tableMissing, userId]);

  const sendMessage = useCallback(
    async (params: {
      channel: 'group' | 'dm';
      recipientId?: string | null;
      body: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const cleanBody = params.body.trim();
      if (!cleanBody || !userId) return { ok: false, error: 'Empty message' };
      if (params.channel === 'dm' && !params.recipientId) {
        return { ok: false, error: 'Select a team member' };
      }

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const optimistic: TeamMessage = {
        id: tempId,
        channel: params.channel,
        sender_id: userId,
        sender_name: staff?.name || 'You',
        recipient_id: params.channel === 'dm' ? params.recipientId : null,
        body: cleanBody,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimistic]);

      try {
        const { data, error: insErr } = await supabase
          .from('team_messages')
          .insert({
            channel: params.channel,
            sender_id: userId,
            recipient_id: params.channel === 'dm' ? params.recipientId : null,
            body: cleanBody,
          })
          .select('id, channel, sender_id, recipient_id, body, created_at')
          .single();

        if (insErr) throw insErr;

        const saved = hydrateMessage(data as TeamMessage);
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== tempId && m.id !== saved.id);
          return [...withoutTemp, saved].sort((a, b) =>
            a.created_at.localeCompare(b.created_at),
          );
        });
        return { ok: true };
      } catch (err) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        if (isTableMissingError(err)) setTableMissing(true);
        return { ok: false, error: (err as Error)?.message || 'Failed to send' };
      }
    },
    [hydrateMessage, staff?.name, userId],
  );

  const deleteMessage = useCallback(async (id: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
    if (id.startsWith('temp-')) return;
    await supabase.from('team_messages').delete().eq('id', id);
  }, []);

  const unreadCounts = useMemo(() => {
    void readVersion;
    const map = readLastReadMap(userId);
    const counts: Record<string, number> = { group: 0 };
    let total = 0;

    for (const m of messages) {
      if (m.sender_id === userId) continue;
      if (m.channel === 'group') {
        const lastRead = map['group'] || '';
        if (!lastRead || m.created_at > lastRead) {
          counts['group'] = (counts['group'] || 0) + 1;
          total += 1;
        }
      } else if (m.recipient_id === userId) {
        const key = getChatChannelKey('dm', m.sender_id);
        const lastRead = map[key] || '';
        if (!lastRead || m.created_at > lastRead) {
          counts[key] = (counts[key] || 0) + 1;
          total += 1;
        }
      }
    }

    return { total, byKey: counts };
  }, [messages, readVersion, userId]);

  return {
    messages,
    loading,
    tableMissing,
    error,
    unreadCounts,
    sendMessage,
    deleteMessage,
    reload: loadMessages,
  };
}
