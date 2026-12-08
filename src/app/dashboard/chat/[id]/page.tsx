'use client';

import { AvatarArt } from '@/components/ui/avatar-art';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { CHAT_INBOX_REFRESH, CHAT_INCOMING_FALLBACK, mergeMessages, recentSignalStart } from '@/lib/chat/messages';
import type { IncomingMessage } from '@/lib/chat/messages';
import type { PublicProfile } from '@/lib/supabase/types';
import { Button } from '@/components/ui/button';
import { BlockModal } from '@/components/safety/block-modal';
import { ReportModal } from '@/components/safety/report-modal';
import { ChatSafetyModal } from '@/components/safety/chat-safety-modal';
import { useCall } from '@/components/calls/call-provider';
import {
  ArrowLeft,
  Send,
  MoreVertical,
  Shield,
  Flag,
  Trash2,
  Pencil,
  Check,
  CheckCheck,
  Loader2,
  Eraser,
  AlertCircle,
  Phone,
  Video,
  Radio,
  SlidersHorizontal,
  X,
  Sparkles,
  Paperclip,
  Tag,
  ShieldCheck,
  Lock,
  SmilePlus,
} from 'lucide-react';

const REACTION_OPTIONS = ['??', '??', '??', '??', '??', '??'];

interface ReactionItem {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

interface MessageItem {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string;
  is_deleted: boolean;
  edited_at?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  created_at: string;
  updated_at?: string;
  deleted_by_users?: string[] | null;
}

type PendingMessage = MessageItem & { status: 'sending' | 'failed' };

export default function ChatDetailPage() {
  const params = useParams();
  const chatId = params.id as string;
  return <ChatConversation key={chatId} chatId={chatId} />;
}

function ChatConversation({ chatId }: { chatId: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { startCall } = useCall();

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [otherUser, setOtherUser] = useState<(PublicProfile & { age?: number }) | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [reactions, setReactions] = useState<ReactionItem[]>([]);
  const [messageMenu, setMessageMenu] = useState<string | null>(null);
  const [messageEdit, setMessageEdit] = useState<{ id: string; content: string } | null>(null);
  const [changingMessage, setChangingMessage] = useState<string | null>(null);
  const mutationInFlight = useRef(false);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [pendingMessages, setPendingMessages] = useState<PendingMessage[]>([]);
  const sendInFlight = useRef(false);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const realtimeReady = useRef(false);
  const lastTypingAt = useRef(-Infinity);
  const clearedAt = useRef(0);
  const clearRevision = useRef(0);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showDrawer, setShowDrawer] = useState(true);

  // Typing indicator
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Modals & Menu
  const [showMenu, setShowMenu] = useState(false);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  function scrollToBottom() {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  useEffect(() => {
    const controller = new AbortController();
    let channel: RealtimeChannel | undefined;
    let sessionUserId: string | undefined;
    let readReceipts = false;
    let refreshing = false;
    let refreshAgain = false;
    let opened = false;
    let checkedAt: string | undefined;
    const receivedIds = new Set<string>();

    function remember(id: string) {
      receivedIds.add(id);
      if (receivedIds.size > 1200) {
        const oldest = receivedIds.values().next().value;
        if (oldest) receivedIds.delete(oldest);
      }
    }

    async function refresh() {
      if (controller.signal.aborted) return;
      if (refreshing) {
        refreshAgain = true;
        return;
      }
      refreshing = true;
      const revision = clearRevision.current;
      try {
        const suffix = checkedAt ? `?since=${encodeURIComponent(recentSignalStart(checkedAt))}` : '';
        const res = await fetch(`/api/chats/${chatId}${suffix}`, {
          cache: 'no-store', signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted || revision !== clearRevision.current) return;
        if (!res.ok) {
          if (!opened || [401, 403, 404].includes(res.status)) {
            toast.error(data.error || 'Failed to open conversation');
            router.replace(res.status === 401 ? '/auth/login' : '/dashboard/chat');
          }
          return;
        }

        const userId: string = data.currentUserId;
        sessionUserId = userId;
        const firstOpen = !opened;
        if (typeof data.checkedAt === 'string') checkedAt = data.checkedAt;
        opened = true;
        readReceipts = data.readReceiptsVisible === true;
        const cutoff = Date.parse(data.chat.participant_1 === userId
          ? data.chat.cleared_at_p1 : data.chat.cleared_at_p2);
        if (Number.isFinite(cutoff)) clearedAt.current = Math.max(clearedAt.current, cutoff);
        const history: MessageItem[] = data.messages ?? [];
        setCurrentUserId(userId);
        if (firstOpen) setOtherUser(data.otherUser);
        if (firstOpen || history.length > 0) {
          setMessages((previous) => mergeMessages(previous, history)
            .filter((message) => Date.parse(message.created_at) > clearedAt.current));
        }
        const newlyReceived = history.some((message) => !receivedIds.has(message.id));
        history.forEach((message) => remember(message.id));
        if (firstOpen) {
          setReactions(data.reactions ?? []);
          requestAnimationFrame(scrollToBottom);
        }
        if (!channel) subscribe(userId);
        if (!firstOpen && newlyReceived) requestAnimationFrame(scrollToBottom);
      } catch {
        if (!opened && !controller.signal.aborted) toast.error('Could not load conversation');
      } finally {
        refreshing = false;
        if (!controller.signal.aborted) {
          setLoading(false);
          if (refreshAgain) {
            refreshAgain = false;
            void refresh();
          }
        }
      }
    }

    function subscribe(userId: string) {
      channel = supabase.channel(`chat_${chatId}`, {
        config: { broadcast: { self: false } },
      });
      channelRef.current = channel;
      channel
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'messages', filter: `chat_id=eq.${chatId}`,
        }, (payload) => {
          if (controller.signal.aborted || payload.eventType === 'DELETE') return;
          const message = payload.new as MessageItem;
          remember(message.id);
          if (Date.parse(message.created_at) <= clearedAt.current ||
              message.deleted_by_users?.includes(userId)) {
            setMessages((previous) => previous.filter((item) => item.id !== message.id));
            return;
          }
          setMessages((previous) => mergeMessages(previous, [message]));
          if (payload.eventType !== 'INSERT') return;
          requestAnimationFrame(scrollToBottom);
          if (message.sender_id !== userId && readReceipts && document.visibilityState === 'visible') {
            // Supabase query builders only run when awaited or chained.
            void supabase.from('messages').update({ read_at: new Date().toISOString() })
              .eq('id', message.id).is('read_at', null).then(({ error }) => {
                if (error) console.error('Chat read receipt error:', error);
              });
          }
        })
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'message_reactions',
        }, (payload) => {
          if (controller.signal.aborted) return;
          if (payload.eventType === 'INSERT') {
            const reaction = payload.new as ReactionItem;
            setReactions((previous) => previous.some((item) => item.id === reaction.id)
              ? previous : [...previous, reaction]);
          } else if (payload.eventType === 'DELETE' && payload.old.id) {
            setReactions((previous) => previous.filter((item) => item.id !== payload.old.id));
          }
        })
        .on('broadcast', { event: 'typing' }, ({ payload }) => {
          if (controller.signal.aborted || !payload?.userId || payload.userId === userId) return;
          setIsOtherTyping(true);
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => setIsOtherTyping(false), 2500);
        })
        .subscribe((status) => {
          if (controller.signal.aborted) return;
          realtimeReady.current = status === 'SUBSCRIBED';
          if (realtimeReady.current) void refresh(); // Catch up on joins and reconnects.
        });
    }

    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    void refresh();
    window.addEventListener('online', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    function onFallback(event: Event) {
      const incoming = (event as CustomEvent<IncomingMessage[]>).detail;
      if (incoming.some((item) => item.chat_id === chatId && !receivedIds.has(item.id))) void refresh();
    }
    window.addEventListener(CHAT_INCOMING_FALLBACK, onFallback);
    let ticks = 0;
    const fallback = setInterval(() => {
      ticks += 1;
      if (sessionUserId && navigator.onLine && (!realtimeReady.current || ticks % 6 === 0)) refreshVisible();
    }, 5000);
    return () => {
      controller.abort();
      clearInterval(fallback);
      window.removeEventListener('online', refreshVisible);
      window.removeEventListener(CHAT_INCOMING_FALLBACK, onFallback);
      document.removeEventListener('visibilitychange', refreshVisible);
      channelRef.current = null;
      realtimeReady.current = false;
      if (channel) void supabase.removeChannel(channel);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, [chatId, router, supabase]);

  function handleTyping(value: string) {
    setText(value);
    const now = performance.now();
    if (!value.trim() || !currentUserId || !realtimeReady.current ||
        !channelRef.current || now - lastTypingAt.current < 1000) return;
    lastTypingAt.current = now;
    void channelRef.current.send({
      type: 'broadcast', event: 'typing', payload: { userId: currentUserId },
    });
  }

  async function submitMessage(message: PendingMessage) {
    if (sendInFlight.current) return;
    sendInFlight.current = true;
    setSending(true);
    setPendingMessages((previous) => [
      ...previous.filter((item) => item.id !== message.id), { ...message, status: 'sending' },
    ]);
    requestAnimationFrame(scrollToBottom);
    try {
      const res = await fetch(`/api/chats/${chatId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: message.id, content: message.content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send message');
      if (Date.parse(data.message.created_at) > clearedAt.current) {
        setMessages((previous) => mergeMessages(previous, [data.message]));
      }
      setPendingMessages((previous) => previous.filter((item) => item.id !== message.id));
      window.dispatchEvent(new Event(CHAT_INBOX_REFRESH));
    } catch (error) {
      setPendingMessages((previous) => previous.map((item) => item.id === message.id
        ? { ...item, status: 'failed' } : item));
      toast.error(error instanceof Error ? error.message : 'Failed to send message');
    } finally {
      sendInFlight.current = false;
      setSending(false);
    }
  }

  function handleSend(event: React.FormEvent) {
    event.preventDefault();
    const content = text.trim();
    if (!content || !currentUserId || sendInFlight.current) return;
    setText('');
    void submitMessage({
      id: crypto.randomUUID(), chat_id: chatId, sender_id: currentUserId,
      content, created_at: new Date().toISOString(), is_deleted: false, status: 'sending',
    });
  }

  const visibleMessages = useMemo(() => {
    const saved = new Set(messages.map((message) => message.id));
    return [...messages, ...pendingMessages.filter((message) => !saved.has(message.id))];
  }, [messages, pendingMessages]);

  const reactionsByMessage = useMemo(() => {
    const grouped = new Map<string, ReactionItem[]>();
    for (const reaction of reactions) {
      const existing = grouped.get(reaction.message_id);
      if (existing) existing.push(reaction);
      else grouped.set(reaction.message_id, [reaction]);
    }
    return grouped;
  }, [reactions]);

  async function changeMessage(messageId: string, content?: string) {
    if (mutationInFlight.current) return;
    const isEdit = content !== undefined;
    mutationInFlight.current = true;
    setChangingMessage(messageId);
    try {
      const res = await fetch(`/api/messages/${messageId}`, isEdit ? {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      } : { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.message) throw new Error(data.error || 'Could not update message');
      const updated: MessageItem = data.message;
      if (Date.parse(updated.created_at) > clearedAt.current) {
        setMessages((previous) => mergeMessages(previous, [updated]));
      }
      setMessageMenu(null);
      if (isEdit) setMessageEdit(null);
      window.dispatchEvent(new Event(CHAT_INBOX_REFRESH));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update message');
    } finally {
      mutationInFlight.current = false;
      setChangingMessage(null);
    }
  }

  // Toggle message reaction
  async function handleToggleReaction(msgId: string, emoji: string) {
    setActiveReactionMsgId(null);
    try {
      const res = await fetch(`/api/messages/${msgId}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emoji }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update reaction');
        return;
      }
      setReactions((prev) => [
        ...prev.filter((r) => r.message_id !== msgId),
        ...(data.reactions || []),
      ]);
    } catch {
      toast.error('Network failure updating reaction');
    }
  }

  // Clear chat for me
  async function handleClearChat() {
    setShowMenu(false);
    if (!confirm('Clear all messages in this channel for your view?')) return;
    try {
      const res = await fetch(`/api/chats/${chatId}/clear`, { method: 'POST' });
      if (!res.ok) {
        toast.error('Failed to clear channel');
        return;
      }
      const { clearedAt: serverCutoff } = await res.json();
      clearedAt.current = Date.parse(serverCutoff);
      clearRevision.current += 1;
      setMessages((previous) => previous.filter((item) => Date.parse(item.created_at) > clearedAt.current));
      setPendingMessages([]);
      window.dispatchEvent(new Event(CHAT_INBOX_REFRESH));
      toast.success('Channel cleared for your view');
    } catch {
      toast.error('Something went wrong');
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 h-full font-sans text-xs text-[var(--color-muted)]">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)] mb-2" />
        <p>Loading conversation.</p>
      </div>
    );
  }


  return (
    <div className="flex h-full w-full overflow-hidden select-none bg-[var(--color-bg)]">
      {/* Center Conversation Stream */}
      <div className="flex-1 flex flex-col h-full min-w-0 bg-[var(--color-bg)] bg-topo-pattern relative">
        {/* Stream Header */}
        <header className="px-4 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]/90 backdrop-blur-md flex items-center justify-between shrink-0 z-10">
          <div className="flex items-center gap-3 min-w-0">
            {/* Back button on mobile */}
            <button
              type="button"
              onClick={() => router.push('/dashboard/chat')}
              className="md:hidden p-1.5 rounded-lg text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]"
              aria-label="Back to conversations"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            {/* Squircle Avatar with Online Dot */}
            <div className="relative shrink-0">
              <div className="w-10 h-10 rounded-xl bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-xl shadow-xs">
                <AvatarArt id={otherUser?.avatar_url} />
              </div>
              {otherUser?.is_online && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-[var(--color-surface)]"
                  title="Online"
                />
              )}
            </div>

            {/* Title & Online Status */}
            <div className="min-w-0">
              <h2 className="text-sm font-medium text-[var(--color-text)] truncate flex items-center gap-1.5">
                <span>{otherUser?.display_name || 'Anonymous Peer'}</span>
                {otherUser?.age && (
                  <span className="text-xs font-sans text-[var(--color-muted)] font-normal">
                    {otherUser.age}y
                  </span>
                )}
              </h2>
              <p className="text-xs font-sans text-[var(--color-muted)]">
                {isOtherTyping ? (
                  <span className="text-emerald-500 font-medium animate-pulse">
                    Typing.
                  </span>
                ) : otherUser?.is_online ? (
                  <span className="text-emerald-500 font-medium">active on band</span>
                ) : (
                  'Offline'
                )}
              </p>
            </div>
          </div>

          {/* Quick Action Buttons & Menu */}
          <div className="flex items-center gap-1.5">
            {otherUser && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    startCall(
                      chatId,
                      otherUser.id,
                      otherUser.display_name,
                      otherUser.avatar_url,
                      'voice'
                    )
                  }
                  className="p-2 rounded-lg text-[var(--color-muted)] hover:text-emerald-500 hover:bg-[var(--color-surface-raised)] transition-colors"
                  title="Voice Call"
                  aria-label="Voice Call"
                >
                  <Phone className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    startCall(
                      chatId,
                      otherUser.id,
                      otherUser.display_name,
                      otherUser.avatar_url,
                      'video'
                    )
                  }
                  className="p-2 rounded-lg text-[var(--color-muted)] hover:text-[var(--color-primary)] hover:bg-[var(--color-surface-raised)] transition-colors"
                  title="Video Call"
                  aria-label="Video Call"
                >
                  <Video className="h-4 w-4" />
                </button>
              </>
            )}

            {/* Toggle Right Info Drawer */}
            <button
              type="button"
              onClick={() => setShowDrawer(!showDrawer)}
              className={`p-2 rounded-lg transition-colors ${
                showDrawer
                  ? 'text-[var(--color-primary)] bg-[var(--color-surface-raised)]'
                  : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]'
              }`}
              title="Toggle Peer Dossier"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            {/* More Menu Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowMenu(!showMenu)}
                className="p-2 rounded-lg text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)] transition-colors"
                aria-label="Channel Options"
              >
                <MoreVertical className="h-4 w-4" />
              </button>

              {showMenu && (
                <div className="absolute right-0 mt-1.5 w-44 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-lg z-30 py-1.5 text-xs font-sans">
                  <button
                    type="button"
                    onClick={handleClearChat}
                    className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:text-[var(--color-text)]"
                  >
                    <Eraser className="h-3.5 w-3.5" /> Clear For Me
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      setShowReportModal(true);
                    }}
                    className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[var(--color-surface-raised)] text-amber-500"
                  >
                    <Flag className="h-3.5 w-3.5" /> Report Peer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      setShowBlockModal(true);
                    }}
                    className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-red-500/10 text-red-500"
                  >
                    <Shield className="h-3.5 w-3.5" /> Block Peer
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-4">
          {/* Subtle Safety Warning Pill */}
          <div className="max-w-md mx-auto p-2 rounded-lg bg-[var(--color-surface)]/80 backdrop-blur-xs border border-[var(--color-border)] text-xs font-sans text-[var(--color-muted)] flex items-center gap-2 justify-center text-center shadow-xs">
            <Lock className="h-3 w-3 text-emerald-500 shrink-0" />
            <span>Keep your phone number, address, and payment details private.</span>
          </div>

          {/* Conversation starter */}
          {visibleMessages.length === 0 && otherUser?.interests && otherUser.interests.length > 0 && (
            <div className="max-w-md mx-auto my-3 p-3.5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--color-text)] mb-1.5">
                <span className="flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-emerald-500" />
                  Their interests
                </span>
                <span className="text-xs font-sans text-[var(--color-muted)]">18+ only</span>
              </div>
              <p className="text-xs text-[var(--color-muted)] font-sans mb-2.5">
                An idea for your first message:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {otherUser.interests.map((tag: string) => (
                  <span
                    key={tag}
                    className="px-2 py-0.5 rounded-md text-xs font-sans font-medium bg-[var(--color-surface-raised)] border border-[var(--color-border)] text-[var(--color-text)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Messages Feed */}
          {visibleMessages.length === 0 ? (
            <div className="text-center py-16 text-[var(--color-muted)] font-sans">
              <p className="text-xs normal-case tracking-normal">You're connected. Say hello.</p>
            </div>
          ) : (
            visibleMessages.map((m) => {
              const pending = 'status' in m ? m as PendingMessage : null;
              const isMe = m.sender_id === currentUserId;
              const canChange = isMe && !pending && !m.is_deleted;
              const isEditing = canChange && messageEdit?.id === m.id;
              const versionIsBusy = changingMessage === m.id;
              const timeStr = new Date(m.created_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={m.id}
                  className={`flex items-end gap-2.5 ${isMe ? 'justify-end' : 'justify-start'} group`}
                >
                  {/* Peer Avatar on left */}
                  {!isMe && (
                    <div className="w-8 h-8 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-center text-sm shrink-0 mb-1 shadow-xs">
                      <AvatarArt id={otherUser?.avatar_url} />
                    </div>
                  )}

                  <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[75%]`}>
                    {/* Sender name for peer */}
                    {!isMe && (
                      <span className="text-xs font-sans text-[var(--color-muted)] mb-1 ml-1">
                        {otherUser?.display_name || 'Anonymous'}  {timeStr}
                      </span>
                    )}

                    <div
                      className={`rounded-2xl px-4 py-2.5 text-xs shadow-xs relative transition-colors ${
                        isMe
                          ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] dark:bg-white dark:text-black rounded-br-sm'
                          : 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text)] rounded-bl-sm'
                      }`}
                    >
                      {isEditing ? (
                        <form
                          className="w-52 max-w-full space-y-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const next = messageEdit?.content.trim();
                            if (!next || versionIsBusy) return;
                            if (next === m.content) {
                              setMessageEdit(null);
                              return;
                            }
                            void changeMessage(m.id, next);
                          }}
                        >
                          <textarea
                            aria-label="Edit message text"
                            autoFocus
                            rows={3}
                            maxLength={4000}
                            disabled={versionIsBusy}
                            value={messageEdit?.content ?? ''}
                            onChange={(event) => setMessageEdit({ id: m.id, content: event.target.value })}
                            onKeyDown={(event) => {
                              if (event.key === 'Escape' && !versionIsBusy) setMessageEdit(null);
                            }}
                            className="w-full rounded-md p-2 bg-[var(--color-surface)] text-base text-[var(--color-text)]"
                          />
                          <div className="flex justify-end gap-1">
                            <button type="button" disabled={versionIsBusy} onClick={() => setMessageEdit(null)} className="min-h-11 px-2">
                              Cancel
                            </button>
                            <button type="submit" disabled={versionIsBusy || !messageEdit?.content.trim()} className="min-h-11 px-2 font-semibold disabled:opacity-50">
                              {versionIsBusy ? 'Saving…' : 'Save'}
                            </button>
                          </div>
                        </form>
                      ) : m.is_deleted ? (
                        <span className="italic opacity-70 text-xs font-sans">
                          Message deleted
                        </span>
                      ) : (
                        <p className="whitespace-pre-wrap break-words leading-relaxed font-sans">
                          {m.content}
                        </p>
                      )}
                      {!m.is_deleted && m.edited_at && <span className="block mt-1 text-xs opacity-70">Edited</span>}

                      {/* Footer for my messages */}
                      {isMe && (
                        <div className="flex items-center gap-1 mt-1 justify-end text-xs font-sans opacity-80">
                          <span>{timeStr}</span>
                          {!m.is_deleted && (
                            <span>
                               {pending ? (
                                <span role="status">{pending.status === 'failed' ? 'Not sent' : 'Sending…'}</span>
                              ) : m.read_at ? (
                                <CheckCheck className="h-3.5 w-3.5 text-emerald-400 inline" />
                              ) : m.delivered_at ? (
                                <CheckCheck className="h-3.5 w-3.5 inline" />
                              ) : (
                                <Check className="h-3.5 w-3.5 inline" />
                              )}
                            </span>
                          )}

                          {pending?.status === 'failed' && (
                            <button type="button" disabled={sending} onClick={() => void submitMessage(pending)}>
                              Retry
                            </button>
                          )}
                          {canChange && !isEditing && (
                            <button
                              type="button"
                              onClick={() => setMessageMenu((value) => value === m.id ? null : m.id)}
                              onKeyDown={(event) => { if (event.key === 'Escape') setMessageMenu(null); }}
                              aria-expanded={messageMenu === m.id}
                              aria-controls={`message-actions-${m.id}`}
                              className="min-h-11 min-w-11 -mr-2 inline-flex items-center justify-center rounded-md hover:bg-black/10 outline-offset-1"
                              title="Message options"
                              aria-label="Message options"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {canChange && messageMenu === m.id && (
                      <div
                        id={`message-actions-${m.id}`}
                        role="group"
                        aria-label="Message actions"
                        onKeyDown={(event) => { if (event.key === 'Escape') setMessageMenu(null); }}
                        className="mt-1 flex flex-wrap gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-1"
                      >
                        <button
                          type="button"
                          disabled={changingMessage !== null}
                          onClick={() => {
                            setMessageMenu(null);
                            setMessageEdit({ id: m.id, content: m.content });
                          }}
                          className="flex items-center gap-1.5 min-h-11 px-2 text-xs text-[var(--color-text)]"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={changingMessage !== null}
                          onClick={() => {
                            if (window.confirm('Delete this message for everyone?')) void changeMessage(m.id);
                          }}
                          className="flex items-center gap-1.5 min-h-11 px-2 text-xs text-red-600 dark:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> {versionIsBusy ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    )}

                    {/* Reaction pills & quick picker */}
                    {!m.is_deleted && !pending && (() => {
                      const msgReactions = reactionsByMessage.get(m.id) ?? [];
                      const grouped = msgReactions.reduce<Record<string, { count: number; mine: boolean }>>(
                        (acc, r) => {
                          if (!acc[r.emoji]) acc[r.emoji] = { count: 0, mine: false };
                          acc[r.emoji].count += 1;
                          if (r.user_id === currentUserId) acc[r.emoji].mine = true;
                          return acc;
                        },
                        {}
                      );
                      const entries = Object.entries(grouped);
                      const isPickerOpen = activeReactionMsgId === m.id;

                      return (
                        <div className={`flex flex-wrap items-center gap-1 mt-1 ${isMe ? 'justify-end' : 'justify-start'}`}>
                          {entries.map(([emoji, info]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleToggleReaction(m.id, emoji)}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs border transition-colors ${
                                info.mine
                                  ? 'bg-[var(--color-primary)]/15 border-[var(--color-primary)]/40 text-[var(--color-text)]'
                                  : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
                              }`}
                            >
                              <span>{emoji}</span>
                              <span className="font-sans text-xs">{info.count}</span>
                            </button>
                          ))}

                          <div className="relative">
                            <button
                              type="button"
                              onClick={() =>
                                setActiveReactionMsgId(isPickerOpen ? null : m.id)
                              }
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-full text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface)] transition-colors"
                              title="React to message"
                              aria-label="React to message"
                            >
                              <SmilePlus className="h-3 w-3" />
                            </button>

                            {isPickerOpen && (
                              <div
                                className={`absolute bottom-full mb-1 z-20 flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] shadow-md ${
                                  isMe ? 'right-0' : 'left-0'
                                }`}
                              >
                                {REACTION_OPTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleToggleReaction(m.id, emoji)}
                                    className="p-1 rounded-full hover:bg-[var(--color-surface-raised)] hover:scale-110 transition-transform text-xs"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Floating Bottom Input Bar (Matching Image 2) */}
        <div className="p-4 bg-gradient-to-t from-[var(--color-bg)] via-[var(--color-bg)]/80 to-transparent">
          <form
            onSubmit={handleSend}
            className="max-w-2xl mx-auto flex items-center gap-2 p-1.5 pl-4 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] shadow-md"
          >
            <input
              type="text"
              value={text}
              onChange={(e) => handleTyping(e.target.value)}
              placeholder="Write a message"
              className="flex-1 bg-transparent border-0 text-xs font-sans focus:outline-none placeholder:text-[var(--color-muted)] text-[var(--color-text)]"
            />

            <button
              type="button"
              className="p-1.5 rounded-full text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors"
              title="Share icebreaker"
              onClick={() => setText('Hey! Spotted your profile in directory. What music are you listening to lately?')}
            >
              <Sparkles className="w-4 h-4" />
            </button>

            <button
              type="submit"
              disabled={!text.trim() || !currentUserId || sending}
              className="w-8 h-8 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center disabled:opacity-30 hover:scale-105 active:scale-95 transition-transform shrink-0 shadow-xs"
              title="Send message"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
            </button>
          </form>
        </div>
      </div>

      {/* Right Drawer: Peer Dossier (Matching Image 2) */}
      {showDrawer && otherUser && (
        <aside className="hidden lg:flex flex-col w-80 border-l border-[var(--color-border)] bg-[var(--color-surface)] h-full overflow-y-auto shrink-0 select-none">
          {/* Drawer Header */}
          <div className="p-4 border-b border-[var(--color-border)] flex items-center justify-between">
            <span className="font-sans text-xs normal-case tracking-normal text-[var(--color-muted)] font-semibold">
              Peer Dossier
            </span>
            <button
              type="button"
              onClick={() => setShowDrawer(false)}
              className="p-1 rounded-md text-[var(--color-muted)] hover:text-[var(--color-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Large Avatar & Name */}
          <div className="p-6 text-center border-b border-[var(--color-border)]">
            <div className="w-20 h-20 rounded-2xl bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-4xl mx-auto shadow-sm mb-3">
              <AvatarArt id={otherUser?.avatar_url} />
            </div>
            <h3 className="text-base font-medium text-[var(--color-text)]">
              {otherUser.display_name}
            </h3>
            <p className="text-xs font-sans text-[var(--color-muted)] mt-0.5">
              {otherUser.age ? `${otherUser.age} yrs old  ` : ''}
              {otherUser.is_online ? (
                <span className="text-emerald-500 font-semibold">Online on Band</span>
              ) : (
                <span>Offline</span>
              )}
            </p>

            {/* Quick Action Pills Row (Voice / Video) */}
            <div className="flex items-center gap-2 mt-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  startCall(
                    chatId,
                    otherUser.id,
                    otherUser.display_name,
                    otherUser.avatar_url,
                    'voice'
                  )
                }
                className="flex-1 rounded-full font-sans text-xs"
              >
                <Phone className="w-3.5 h-3.5 mr-1 text-emerald-500" /> Voice chat
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  startCall(
                    chatId,
                    otherUser.id,
                    otherUser.display_name,
                    otherUser.avatar_url,
                    'video'
                  )
                }
                className="flex-1 rounded-full font-sans text-xs"
              >
                <Video className="w-3.5 h-3.5 mr-1" /> Video chat
              </Button>
            </div>
          </div>

          {/* Dossier Body */}
          <div className="p-4 space-y-4 font-sans text-xs">
            {/* Bio */}
            {otherUser.bio && (
              <div className="space-y-1">
                <span className="text-xs normal-case tracking-normal text-[var(--color-muted)] font-semibold">
                  About
                </span>
                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed font-sans bg-[var(--color-surface-raised)]/60 p-2.5 rounded-lg border border-[var(--color-border)]">
                  {otherUser.bio}
                </p>
              </div>
            )}

            {/* Interests / Frequencies */}
            {otherUser.interests && otherUser.interests.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs normal-case tracking-normal text-[var(--color-muted)] font-semibold">
                  Tuned Topics
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {otherUser.interests.map((interest: string) => (
                    <span
                      key={interest}
                      className="px-2 py-0.5 rounded-md text-xs bg-[var(--color-surface-raised)] border border-[var(--color-border)] text-[var(--color-text)]"
                    >
                      #{interest}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Privacy & Trust Badge */}
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 space-y-1">
              <div className="flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>About this connection</span>
              </div>
              <p className="text-xs leading-relaxed">
                You connected by accepting a request. You can block or report this person at any time.
              </p>
            </div>

            {/* Safety Actions */}
            <div className="pt-2 border-t border-[var(--color-border)] space-y-2">
              <button
                type="button"
                onClick={() => setShowReportModal(true)}
                className="w-full flex items-center justify-between p-2 rounded-lg text-amber-500 hover:bg-amber-500/10 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Flag className="w-3.5 h-3.5" /> Report conversation
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowBlockModal(true)}
                className="w-full flex items-center justify-between p-2 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Shield className="w-3.5 h-3.5" /> Block Peer Connection
                </span>
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Safety Modals */}
      <ChatSafetyModal />
      {otherUser && (
        <>
          <BlockModal
            isOpen={showBlockModal}
            onClose={() => setShowBlockModal(false)}
            targetUserId={otherUser.id}
            targetUserName={otherUser.display_name}
            onSuccess={() => router.push('/dashboard/chat')}
          />
          <ReportModal
            isOpen={showReportModal}
            onClose={() => setShowReportModal(false)}
            targetUserId={otherUser.id}
            targetUserName={otherUser.display_name}
          />
        </>
      )}
    </div>
  );
}

