'use client';

import { useState, useEffect, useMemo } from 'react';
import { usePathname } from 'next/navigation';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { CHAT_INBOX_REFRESH } from '@/lib/chat/messages';
import Link from 'next/link';
import {
  Search,
  MessageCircle,
  Plus,
  Radio,
  ChevronDown,
  Loader2,
  SlidersHorizontal,
  Inbox,
  UserCheck,
  Check,
  CheckCheck,
} from 'lucide-react';

const AVATARS: Record<string, string> = {
  fox: '??', wolf: '??', cat: '??', panda: '??',
  owl: '??', dragon: '??', unicorn: '??', alien: '??',
  robot: '??', ghost: '??', ninja: '??', astronaut: '?????',
};

interface ChatItem {
  id: string;
  otherUser: {
    id: string;
    display_name: string;
    avatar_url?: string | null;
    is_online?: boolean;
    last_seen_at?: string | null;
  };
  lastMessage: {
    id: string;
    sender_id: string;
    content: string;
    created_at: string;
    read_at?: string | null;
    is_deleted?: boolean;
  } | null;
  unreadCount: number;
  updated_at: string;
}

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const supabase = useMemo(() => createClient(), []);
  const [chats, setChats] = useState<ChatItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'unread'>('all');

  const isDetailPage = pathname.startsWith('/dashboard/chat/') && pathname !== '/dashboard/chat';

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    let queued = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let channel: RealtimeChannel | undefined;

    async function loadChats() {
      if (controller.signal.aborted) return;
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      try {
        const res = await fetch('/api/chats', { cache: 'no-store', signal: controller.signal });
        if (!res.ok || controller.signal.aborted) return;
        const data = await res.json();
        if (controller.signal.aborted) return;
        setChats(data.chats ?? []);
        if (!channel && data.currentUserId) {
          const userId: string = data.currentUserId;
          channel = supabase.channel(`chat-inbox-${userId}`)
            .on('postgres_changes', {
              event: '*', schema: 'public', table: 'chats', filter: `participant_1=eq.${userId}`,
            }, scheduleRefresh)
            .on('postgres_changes', {
              event: '*', schema: 'public', table: 'chats', filter: `participant_2=eq.${userId}`,
            }, scheduleRefresh)
            .subscribe((status) => {
              if (status === 'SUBSCRIBED') scheduleRefresh();
            });
        }
      } catch {
        // Keep the previous list during a transient network failure.
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          inFlight = false;
          if (queued) {
            queued = false;
            scheduleRefresh();
          }
        }
      }
    }

    function scheduleRefresh() {
      if (controller.signal.aborted || timer || document.visibilityState !== 'visible') return;
      timer = setTimeout(() => {
        timer = undefined;
        void loadChats();
      }, 100);
    }

    void loadChats();
    const fallback = setInterval(scheduleRefresh, 30000);
    window.addEventListener(CHAT_INBOX_REFRESH, scheduleRefresh);
    window.addEventListener('online', scheduleRefresh);
    document.addEventListener('visibilitychange', scheduleRefresh);
    return () => {
      controller.abort();
      clearInterval(fallback);
      if (timer) clearTimeout(timer);
      window.removeEventListener(CHAT_INBOX_REFRESH, scheduleRefresh);
      window.removeEventListener('online', scheduleRefresh);
      document.removeEventListener('visibilitychange', scheduleRefresh);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [supabase]);

  const filteredChats = useMemo(() => {
    return chats.filter((c) => {
      const matchesSearch = c.otherUser?.display_name
        ?.toLowerCase()
        .includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;
      if (filterType === 'unread') return c.unreadCount > 0;
      return true;
    });
  }, [chats, searchQuery, filterType]);



  return (
    <div className="flex h-[calc(100vh-4rem)] md:h-screen overflow-hidden bg-[var(--color-bg)]">
      {/* Middle Pane: Conversations List */}
      <aside
        className={`${
          isDetailPage ? 'hidden md:flex' : 'flex'
        } flex-col w-full md:w-80 lg:w-88 border-r border-[var(--color-border)] bg-[var(--color-surface)] h-full shrink-0 select-none`}
      >
        {/* Header matching Image 2 */}
        <div className="p-4 border-b border-[var(--color-border)] space-y-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setFilterType((prev) => (prev === 'all' ? 'unread' : 'all'))}
              className="flex items-center gap-1.5 text-xs font-sans normal-case tracking-normal text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors"
            >
              <span>{filterType === 'all' ? 'All chats' : 'Unread'}</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/dashboard/discover"
              className="p-1 rounded-md text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)] transition-colors"
              title="Find someone to talk to"
            >
              <Plus className="w-4 h-4" />
            </Link>
          </div>

          <div className="flex items-center justify-between">
            <h1 className="text-xl font-medium tracking-tight text-[var(--color-text)]">
              Messages <span className="text-[var(--color-muted)] text-base font-normal">({chats.length})</span>
            </h1>
          </div>

          {/* Search Pill */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--color-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search conversations..."
              className="w-full pl-9 pr-3 py-1.5 text-xs font-sans rounded-full bg-[var(--color-surface-raised)] border border-[var(--color-border)] placeholder:text-[var(--color-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--color-primary)] text-[var(--color-text)]"
            />
          </div>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 font-sans text-xs text-[var(--color-muted)]">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--color-primary)] mb-2" />
              <p>Loading conversations.</p>
            </div>
          ) : filteredChats.length === 0 ? (
            <div className="text-center py-12 px-4 space-y-3 font-sans">
              <Radio className="w-8 h-8 text-[var(--color-muted)] mx-auto opacity-40" />
              <p className="text-xs text-[var(--color-text)] font-semibold">
                {searchQuery ? 'No matching peers' : 'No active messages'}
              </p>
              <p className="text-xs text-[var(--color-muted)]">
                Find people in Discover or join a group.
              </p>
              <Link
                href="/dashboard/discover"
                className="inline-block px-3 py-1.5 text-xs font-sans rounded-md bg-[var(--color-surface-raised)] border border-[var(--color-border)] hover:bg-[var(--color-primary)] hover:text-[var(--color-primary-foreground)] transition-colors"
              >
                Find Peers
              </Link>
            </div>
          ) : (
            <div className="space-y-1">
              {filteredChats.map((chat) => (
                <ConversationCard key={chat.id} chat={chat} isActive={pathname === `/dashboard/chat/${chat.id}`} />
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Main Right Stream / Detail */}
      <main
        className={`${
          isDetailPage ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 h-full overflow-hidden flex-col`}
      >
        {children}
      </main>
    </div>
  );
}

function ConversationCard({
  chat,
  isActive,
}: {
  chat: ChatItem;
  isActive: boolean;
}) {
  const emoji = AVATARS[chat.otherUser?.avatar_url || ''] || '??';
  const hasUnread = chat.unreadCount > 0;
  const timeStr = chat.lastMessage?.created_at
    ? new Date(chat.lastMessage.created_at).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return (
    <Link
      href={`/dashboard/chat/${chat.id}`}
      className={`flex items-center justify-between p-2.5 rounded-xl transition-colors ${
        isActive
          ? 'bg-[var(--color-surface-raised)] border border-[var(--color-border)] shadow-xs'
          : 'hover:bg-[var(--color-surface-raised)]/60'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {/* Squircle Avatar with Online Dot */}
        <div className="relative shrink-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-center text-lg select-none shadow-xs">
            {emoji}
          </div>
          {chat.otherUser?.is_online && (
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[var(--color-surface)]" />
          )}
        </div>

        {/* Content */}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p
              className={`text-xs truncate ${
                hasUnread || isActive
                  ? 'font-medium text-[var(--color-text)]'
                  : 'font-semibold text-[var(--color-text)]'
              }`}
            >
              {chat.otherUser?.display_name || 'Anonymous Peer'}
            </p>
          </div>
          <p className="text-xs text-[var(--color-muted)] truncate mt-0.5">
            {chat.lastMessage?.is_deleted ? (
              <span className="italic opacity-70">Message deleted</span>
            ) : chat.lastMessage?.content ? (
              chat.lastMessage.content
            ) : (
              <span className="italic opacity-60">Say hello</span>
            )}
          </p>
        </div>
      </div>

      {/* Meta (Time & Unread Badge) */}
      <div className="flex flex-col items-end gap-1 shrink-0 pl-2">
        {timeStr && (
          <span className="text-xs font-sans text-[var(--color-muted)]">
            {timeStr}
          </span>
        )}
        {hasUnread && (
          <span className="px-1.5 py-0.2 rounded-full font-sans text-xs font-medium bg-emerald-500 text-white shadow-xs">
            +{chat.unreadCount}
          </span>
        )}
      </div>
    </Link>
  );
}

