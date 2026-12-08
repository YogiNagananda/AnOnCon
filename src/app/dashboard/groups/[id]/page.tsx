'use client';

import { avatarGlyph } from '@/lib/avatars';
import { SocialInitial, duskAction, duskBorder, duskText, duskWash } from '@/components/social/dusk-style';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ReportModal } from '@/components/safety/report-modal';
import {
  ArrowLeft,
  Send,
  Users,
  Shield,
  Flag,
  Trash2,
  Settings,
  Lock,
  Globe,
  Copy,
  Check,
  Loader2,
  MoreVertical,
  AlertCircle,
  X,
  UserMinus,
  VolumeX,
  Volume2,
  ChevronRight,
  Radio,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';

interface GroupMessage {
  id: string;
  group_id: string;
  sender_id: string;
  content: string;
  is_deleted: boolean;
  created_at: string;
  sender: { id: string; display_name: string; avatar_url: string | null } | null;
}

interface Member {
  id: string;
  user_id: string;
  role: 'owner' | 'admin' | 'member';
  status: string;
  is_muted: boolean;
  profile: { id: string; display_name: string; avatar_url: string | null; is_online: boolean } | null;
}

interface GroupInfo {
  id: string;
  name: string;
  description: string | null;
  icon_url: string | null;
  tags: string[];
  is_public: boolean;
  max_members: number;
  owner_id: string;
}

interface Membership {
  role: 'owner' | 'admin' | 'member';
  status: string;
  is_muted: boolean;
}

export default function GroupChatPage() {
  const params = useParams();
  const groupId = params.id as string;
  const router = useRouter();
  const supabase = createClient();

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [group, setGroup] = useState<GroupInfo | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [memberCount, setMemberCount] = useState(0);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showMembers, setShowMembers] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    memberId: string;
    userId: string;
    name: string;
    action: string;
  } | null>(null);
  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  function scrollToBottom() {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  const loadGroup = useCallback(async () => {
    const res = await fetch(`/api/groups/${groupId}`);
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error);
      router.push('/dashboard/groups');
      return;
    }
    setGroup(data.group);
    setMembership(data.membership);
    setMemberCount(data.member_count);
  }, [groupId, router]);

  const loadMessages = useCallback(async () => {
    const res = await fetch(`/api/groups/${groupId}/messages`);
    const data = await res.json();
    if (res.ok) {
      setMessages(data.messages ?? []);
      setTimeout(scrollToBottom, 100);
    }
  }, [groupId]);

  const loadMembers = useCallback(async () => {
    const res = await fetch(`/api/groups/${groupId}/members`);
    const data = await res.json();
    if (res.ok) setMembers(data.members ?? []);
  }, [groupId]);

  useEffect(() => {
    async function init() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push('/auth/login');
        return;
      }
      setCurrentUserId(user.id);

      const { data: blocks } = await supabase
        .from('blocks')
        .select('blocked_id')
        .eq('blocker_id', user.id);
      setBlockedIds(new Set((blocks ?? []).map((b: { blocked_id: string }) => b.blocked_id)));

      await Promise.all([loadGroup(), loadMessages(), loadMembers()]);
      setLoading(false);
    }
    init();
  }, [groupId]);

  // Realtime subscription
  useEffect(() => {
    const channel = supabase
      .channel(`group_${groupId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'group_messages',
          filter: `group_id=eq.${groupId}`,
        },
        () => {
          loadMessages();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'group_members',
          filter: `group_id=eq.${groupId}`,
        },
        () => {
          loadMembers();
          loadGroup();
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [groupId, supabase, loadMessages, loadMembers, loadGroup]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || sending) return;
    const content = text.trim();
    setText('');
    setSending(true);
    try {
      const res = await fetch(`/api/groups/${groupId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error);
        setText(content);
      }
    } catch {
      toast.error('Network failure sending message');
      setText(content);
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(msgId: string) {
    const res = await fetch(`/api/groups/${groupId}/messages/${msgId}`, { method: 'DELETE' });
    if (!res.ok) {
      toast.error('Could not delete message');
      return;
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, is_deleted: true, content: '[deleted]' } : m
      )
    );
    toast.success('Message deleted');
  }

  async function handleModerate(action: string, targetUserId: string) {
    const res = await fetch(`/api/groups/${groupId}/members`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_user_id: targetUserId, action }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error);
      return;
    }
    toast.success(`Action "${action}" registered`);
    loadMembers();
    loadGroup();
    setPendingAction(null);
  }

  async function handleLeave() {
    if (!confirm('Leave this collective?')) return;
    const res = await fetch(`/api/groups/${groupId}/leave`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error);
      return;
    }
    router.push('/dashboard/groups');
  }

  async function generateInvite() {
    const res = await fetch(`/api/groups/${groupId}/invite`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error);
      return;
    }
    setInviteUrl(data.invite_url);
  }

  function copyInvite() {
    if (!inviteUrl) return;
    navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const isAdmin = membership?.role === 'owner' || membership?.role === 'admin';
  const isOwner = membership?.role === 'owner';

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[70vh] font-sans text-xs text-[var(--color-muted)]">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)] mb-2" />
        <p>Loading group.</p>
      </div>
    );
  }

  if (!group || !membership || membership.status !== 'active') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] gap-3 text-[var(--color-muted)] font-sans">
        <AlertCircle className="h-8 w-8 text-amber-500" />
        <p className="text-xs normal-case tracking-normal">
          You are not an active member of this group
        </p>
        <Button
          onClick={() => router.push('/dashboard/groups')}
          size="sm"
          className="font-sans text-xs"
        >
          Back to groups
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-7rem-env(safe-area-inset-bottom,0px))] min-h-[22rem] w-full overflow-hidden bg-[var(--color-bg)] md:h-dvh">
      {/* Center Group Stream */}
      <div className="flex h-full min-w-0 flex-1 flex-col">
        {/* Group Header */}
        <header className={`z-10 flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-2 sm:px-4 ${duskBorder} ${duskWash}`}>
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => router.push('/dashboard/groups')}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
              aria-label="Back to groups"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <SocialInitial name={group.name} glyph={group.icon_url} className="h-9 w-9 text-base" />

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="truncate text-base font-semibold tracking-tight">
                  {group.name}
                </h1>
                {group.is_public ? (
                  <span title="Public group">
                    <Globe className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  </span>
                ) : (
                  <span title="Private group">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                  </span>
                )}
              </div>
              <p className="text-xs font-sans text-[var(--color-muted)]">
                {memberCount} members
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowMembers(!showMembers)}
              aria-expanded={showMembers}
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg transition-colors ${
                showMembers
                  ? 'text-[var(--color-primary)] bg-[var(--color-surface-raised)]'
                  : 'text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)]'
              }`}
              title="Members"
              aria-label="Members"
            >
              <Users className="h-4 w-4" />
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
                title="Group settings"
                aria-label="Settings"
              >
                <Settings className="h-4 w-4" />
              </button>
            )}
          </div>
        </header>

        {/* Messages Stream */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-3 py-4 sm:px-6">
          {/* Safety Banner */}
          <div className={`mx-auto flex max-w-md items-center justify-center gap-2 rounded-lg border p-2.5 text-center text-xs ${duskBorder} ${duskText} ${duskWash}`}>
            <AlertCircle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
            <span>Keep personal contact details and money out of group chat.</span>
          </div>

          {messages.length === 0 ? (
            <div className="text-center py-16 text-[var(--color-muted)] font-sans">
              <p className="text-xs normal-case tracking-normal">
                Say hello to start the conversation.
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isMe = m.sender_id === currentUserId;
              const isBlocked = blockedIds.has(m.sender_id);
              if (isBlocked && !isMe) return null;

              const senderName = m.sender?.display_name ?? 'Anonymous';
              const avatarEmoji = avatarGlyph(m.sender?.avatar_url);
              const timeStr = new Date(m.created_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={m.id}
                  className={`mx-auto flex w-full max-w-3xl items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'} group`}
                >
                  {!isMe && (
                    <SocialInitial name={senderName} glyph={avatarEmoji} className="mb-1 h-8 w-8 text-sm" />
                  )}

                  <div className={`flex min-w-0 max-w-[83%] flex-col sm:max-w-[73%] ${isMe ? 'items-end' : 'items-start'}`}>
                    {!isMe && (
                      <span className="mb-1 ml-1 text-xs font-medium text-[var(--color-text-secondary)]">
                        {senderName}
                      </span>
                    )}

                    <div
                      className={`max-w-full rounded-2xl border px-3 py-2 text-[15px] sm:px-3.5 ${
                        isMe
                          ? `rounded-br-sm ${duskWash} ${duskBorder}`
                          : 'rounded-bl-sm border-[var(--color-border)] bg-[var(--color-surface)]'
                      }`}
                    >
                      {m.is_deleted ? (
                        <span className="italic opacity-70 text-xs font-sans">
                          Message deleted
                        </span>
                      ) : (
                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">
                          {m.content}
                        </p>
                      )}

                      <div
                        className={`flex items-center justify-end gap-1 text-xs ${isMe ? duskText : 'text-[var(--color-muted)]'}`}
                      >
                        <time dateTime={m.created_at}>{timeStr}</time>
                        {!m.is_deleted && (isMe || isAdmin) && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(m.id)}
                            className="ml-1 grid h-7 w-7 place-items-center rounded-md hover:bg-[var(--color-surface-raised)] sm:opacity-60 sm:hover:opacity-100"
                            title="Delete message"
                            aria-label="Delete"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                        {!isMe && (
                          <button
                            type="button"
                            onClick={() =>
                              setReportTarget({ id: m.sender_id, name: senderName })
                            }
                            className="ml-1 grid h-7 w-7 place-items-center rounded-md hover:bg-[var(--color-surface-raised)] sm:opacity-60 sm:hover:opacity-100"
                            title="Report peer"
                            aria-label="Report"
                          >
                            <Flag className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Floating Bottom Input Bar */}
        <div className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 sm:p-3">
          {membership.is_muted ? (
            <div className="max-w-2xl mx-auto p-3 rounded-full bg-[var(--color-surface)] border border-amber-500/20 text-center text-xs font-sans text-amber-500 flex items-center justify-center gap-2 shadow-sm">
              <VolumeX className="h-4 w-4" /> A moderator has muted you in this group.
            </div>
          ) : (
            <form
              onSubmit={handleSend}
              className={`mx-auto flex max-w-3xl items-center gap-2 rounded-xl border bg-[var(--color-bg)] py-1 pl-3 pr-1 focus-within:border-current ${duskBorder}`}
            >
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write a message…"
                aria-label="Write a message"
                className="min-h-11 min-w-0 flex-1 border-0 bg-transparent text-base text-[var(--color-text)] placeholder:text-[var(--color-muted)] focus:outline-none"
                disabled={sending}
              />

              <button
                type="submit"
                disabled={!text.trim() || sending}
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg disabled:opacity-40 ${duskAction}`}
                aria-label="Send message"
              >
                {sending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Right Drawer: Group Roster (Matching Image 2) */}
      {showMembers && (
        <aside className="hidden lg:flex flex-col w-80 border-l border-[var(--color-border)] bg-[var(--color-surface)] h-full overflow-y-auto shrink-0 select-none">
          <div className="p-4 border-b border-[var(--color-border)] flex items-center justify-between">
            <span className="font-sans text-xs normal-case tracking-normal text-[var(--color-muted)] font-semibold">
              Members ({memberCount})
            </span>
            <button
              type="button"
              onClick={() => setShowMembers(false)}
              className="p-1 rounded-md text-[var(--color-muted)] hover:text-[var(--color-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Group Dossier Header */}
          <div className="p-5 text-center border-b border-[var(--color-border)]">
            <div className="w-16 h-16 rounded-2xl bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-3xl mx-auto shadow-xs mb-2">
              {group.icon_url || '??'}
            </div>
            <h3 className="text-sm font-medium text-[var(--color-text)]">
              {group.name}
            </h3>
            {group.description && (
              <p className="text-xs text-[var(--color-muted)] mt-1 font-sans leading-relaxed">
                {group.description}
              </p>
            )}

            {/* Invite Token Action */}
            {!group.is_public && isAdmin && (
              <div className="mt-3 pt-3 border-t border-[var(--color-border)]">
                {inviteUrl ? (
                  <div className="flex gap-1">
                    <input
                      readOnly
                      value={inviteUrl}
                      className="flex-1 text-xs font-sans bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-md px-2 py-1 text-[var(--color-muted)] truncate"
                    />
                    <button
                      type="button"
                      onClick={copyInvite}
                      className="p-1.5 rounded-md bg-[var(--color-surface-raised)] border border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
                      title="Copy invite"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={generateInvite}
                    className="w-full rounded-full font-sans text-xs"
                  >
                    Generate Invite Link
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Members List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-1 font-sans">
            {members
              .filter((m) => m.status === 'active')
              .map((m) => {
                const avatarEmoji = avatarGlyph(m.profile?.avatar_url);
                const isMe = m.user_id === currentUserId;
                const canModerate =
                  isAdmin && !isMe && m.role !== 'owner' && (m.role !== 'admin' || isOwner);

                return (
                  <div
                    key={m.id}
                    className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-[var(--color-surface-raised)] group/member transition-colors"
                  >
                    <div className="relative shrink-0">
                      <div className="w-8 h-8 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-sm shadow-xs">
                        {avatarEmoji}
                      </div>
                      {m.profile?.is_online && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 border border-[var(--color-surface)]" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-[var(--color-text)] truncate font-sans">
                        {m.profile?.display_name ?? 'Anonymous'}
                      </p>
                      <p
                        className={`text-xs normal-case tracking-normal ${
                          m.role === 'owner'
                            ? 'text-amber-500 font-semibold'
                            : m.role === 'admin'
                            ? 'text-emerald-500 font-semibold'
                            : 'text-[var(--color-muted)]'
                        }`}
                      >
                        [{m.role}] {m.is_muted && ' muted'}
                      </p>
                    </div>

                    {canModerate && (
                      <button
                        type="button"
                        className="opacity-0 group-hover/member:opacity-100 p-1 rounded text-[var(--color-muted)] hover:text-[var(--color-text)] transition-opacity"
                        onClick={() =>
                          setPendingAction({
                            memberId: m.id,
                            userId: m.user_id,
                            name: m.profile?.display_name ?? 'User',
                            action: '',
                          })
                        }
                        aria-label="Moderate member"
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}

            {/* Pending clearance */}
            {isAdmin && members.some((m) => m.status === 'pending') && (
              <div className="pt-3 border-t border-[var(--color-border)] space-y-1.5">
                <p className="text-xs normal-case tracking-normal text-[var(--color-muted)] font-semibold px-1">
                  Pending Clearance ({members.filter((m) => m.status === 'pending').length})
                </p>
                {members
                  .filter((m) => m.status === 'pending')
                  .map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20"
                    >
                      <span className="text-xs text-[var(--color-text)] flex-1 truncate font-sans">
                        {m.profile?.display_name ?? 'Unknown'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleModerate('approve', m.user_id)}
                        className="text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModerate('ban', m.user_id)}
                        className="text-xs px-2 py-0.5 rounded bg-red-500/20 text-red-400 hover:bg-red-500/30"
                      >
                        Deny
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Leave collective */}
          {membership.role !== 'owner' && (
            <div className="p-3 border-t border-[var(--color-border)]">
              <button
                type="button"
                onClick={handleLeave}
                className="w-full text-xs font-sans py-2 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors flex items-center justify-center gap-1.5"
              >
                <UserMinus className="h-3.5 w-3.5" /> Leave group
              </button>
            </div>
          )}
        </aside>
      )}

      {/* Moderation Action Modal */}
      {pendingAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-xs rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] p-5 shadow-xl space-y-3 font-sans">
            <h3 className="font-semibold text-xs text-[var(--color-text)] normal-case tracking-normal">
              Moderate: {pendingAction.name}
            </h3>
            <div className="space-y-1.5">
              {[
                { action: 'mute', label: 'Mute broadcast', icon: VolumeX, color: 'text-amber-500' },
                { action: 'unmute', label: 'Unmute', icon: Volume2, color: 'text-emerald-500' },
                { action: 'remove', label: 'Eject from Group', icon: UserMinus, color: 'text-orange-500' },
                { action: 'ban', label: 'Ban from group', icon: Shield, color: 'text-red-500' },
                ...(isOwner
                  ? [
                      { action: 'promote', label: 'Promote to Admin', icon: ChevronRight, color: 'text-[var(--color-primary)]' },
                      { action: 'demote', label: 'Demote to Member', icon: ChevronRight, color: 'text-[var(--color-muted)]' },
                    ]
                  : []),
              ].map(({ action, label, icon: Icon, color }) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => handleModerate(action, pendingAction.userId)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[var(--color-surface-raised)] hover:bg-[var(--color-border)] text-xs ${color} transition-colors`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" /> {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="w-full text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] pt-1 text-center"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <ReportModal
          isOpen={true}
          onClose={() => setReportTarget(null)}
          targetUserId={reportTarget.id}
          targetUserName={reportTarget.name}
        />
      )}

      {/* Group Settings Modal */}
      {showSettings && group && (
        <GroupSettingsModal
          group={group}
          isOwner={isOwner}
          onClose={() => setShowSettings(false)}
          onUpdated={() => {
            loadGroup();
            setShowSettings(false);
          }}
          onDelete={() => {
            router.push('/dashboard/groups');
          }}
          groupId={groupId}
        />
      )}
    </div>
  );
}

function GroupSettingsModal({
  group,
  isOwner,
  onClose,
  onUpdated,
  onDelete,
  groupId,
}: {
  group: GroupInfo;
  isOwner: boolean;
  onClose: () => void;
  onUpdated: () => void;
  onDelete: () => void;
  groupId: string;
}) {
  const [name, setName] = useState(group.name);
  const [desc, setDesc] = useState(group.description ?? '');
  const [tags, setTags] = useState((group.tags ?? []).join(', '));
  const [isPublic, setIsPublic] = useState(group.is_public);
  const [loading, setLoading] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch(`/api/groups/${groupId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: desc.trim() || null,
          tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
          is_public: isPublic,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error);
        return;
      }
      toast.success('Group settings saved');
      onUpdated();
    } catch {
      toast.error('Could not save group');
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!confirm('Disband this collective permanently? All message archives will be purged.'))
      return;
    const res = await fetch(`/api/groups/${groupId}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error);
      return;
    }
    toast.success('Collective disbanded');
    onDelete();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] p-6 shadow-xl space-y-4 antialiased">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
          <h2 className="text-base font-medium text-[var(--color-text)]">
            Group settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--color-muted)] hover:text-[var(--color-text)] font-sans text-xs"
          >
            [ esc ]
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="text-xs font-sans normal-case text-[var(--color-muted)] block mb-1">
              Group name
            </label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              required
              className="font-sans text-xs"
            />
          </div>

          <div>
            <label className="text-xs font-sans normal-case text-[var(--color-muted)] block mb-1">
              Description
            </label>
            <textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              maxLength={500}
              rows={3}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-3 py-2 text-xs text-[var(--color-text)] resize-none focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs font-sans normal-case text-[var(--color-muted)] block mb-1">
              Tags
            </label>
            <Input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="e.g. music, gaming"
              className="font-sans text-xs"
            />
          </div>

          {isOwner && (
            <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)]">
              <button
                type="button"
                role="switch"
                aria-checked={isPublic}
                onClick={() => setIsPublic(!isPublic)}
                className={`relative w-9 h-5 rounded-full transition-colors ${
                  isPublic ? 'bg-emerald-500' : 'bg-[var(--color-border)]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                    isPublic ? 'translate-x-4' : ''
                  }`}
                />
              </button>
              <span className="text-xs font-sans text-[var(--color-text)]">
                {isPublic ? 'Public group' : 'Private group'}
              </span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--color-border)]">
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={onClose}
              disabled={loading}
              className="font-sans text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              type="submit"
              disabled={loading}
              className="font-sans text-xs"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
              Save Config
            </Button>
          </div>
        </form>

        {isOwner && (
          <div className="border-t border-[var(--color-border)] pt-3">
            <button
              type="button"
              onClick={handleDelete}
              className="w-full py-2 rounded-lg text-xs font-sans text-red-400 hover:bg-red-500/10 transition-colors"
            >
              Delete group
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

