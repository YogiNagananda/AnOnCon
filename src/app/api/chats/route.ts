import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const [{ data: chats, error: chatsError }, { data: blocks, error: blocksError }] = await Promise.all([
      supabase.from('chats').select('id, participant_1, participant_2, cleared_at_p1, cleared_at_p2, updated_at')
        .or(`participant_1.eq.${user.id},participant_2.eq.${user.id}`)
        .eq('is_active', true).order('updated_at', { ascending: false }),
      supabase.from('blocks').select('blocker_id, blocked_id')
        .or(`blocker_id.eq.${user.id},blocked_id.eq.${user.id}`),
    ]);

    if (chatsError || blocksError) {
      console.error('Fetch chats error:', chatsError ?? blocksError);
      return NextResponse.json({ error: 'Failed to fetch chats' }, { status: 500 });
    }

    const blocked = new Set(blocks?.map((block) =>
      block.blocker_id === user.id ? block.blocked_id : block.blocker_id));
    const active = (chats ?? []).map((chat) => {
      const isP1 = chat.participant_1 === user.id;
      return {
        chat,
        peerId: isP1 ? chat.participant_2 : chat.participant_1,
        clearedAt: isP1 ? chat.cleared_at_p1 : chat.cleared_at_p2,
      };
    }).filter(({ peerId }) => peerId && !blocked.has(peerId));

    if (!active.length) return NextResponse.json({ chats: [], currentUserId: user.id });

    const [profiles, summaries] = await Promise.all([
      supabase.from('public_profiles').select('id, display_name, avatar_url, is_online, last_seen_at')
        .in('id', [...new Set(active.map(({ peerId }) => peerId))]),
      Promise.all(active.map(async ({ chat, peerId, clearedAt }) => {
        let latest = supabase.from('messages').select('id, sender_id, content, created_at, read_at, is_deleted')
          .eq('chat_id', chat.id).eq('is_deleted', false);
        let unread = supabase.from('messages').select('id', { count: 'exact', head: true })
          .eq('chat_id', chat.id).eq('sender_id', peerId).is('read_at', null).eq('is_deleted', false);
        if (clearedAt) {
          latest = latest.gt('created_at', clearedAt);
          unread = unread.gt('created_at', clearedAt);
        }
        const [{ data: last, error: latestError }, { count, error: unreadError }] = await Promise.all([
          latest.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1),
          unread,
        ]);
        if (latestError || unreadError) throw latestError ?? unreadError;
        return {
          id: chat.id, peerId, lastMessage: last?.[0] ?? null,
          unreadCount: count ?? 0, updated_at: chat.updated_at,
        };
      })),
    ]);
    if (profiles.error) throw profiles.error;
    const byId = new Map(profiles.data.map((profile) => [profile.id, profile]));

    return NextResponse.json({
      currentUserId: user.id,
      chats: summaries.map(({ peerId, ...summary }) => ({
        ...summary, otherUser: byId.get(peerId) ?? null,
      })).sort((a, b) =>
        Date.parse(b.lastMessage?.created_at ?? b.updated_at) -
        Date.parse(a.lastMessage?.created_at ?? a.updated_at)
      ),
    });
  } catch (err) {
    console.error('Chats GET error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
