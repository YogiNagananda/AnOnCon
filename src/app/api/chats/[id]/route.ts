import { after, NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { filterMessageContent } from '@/lib/safety/messageFilter';
import { checkRateLimit } from '@/lib/security/rateLimit';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: chatId } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // 1. Verify user is in chat and chat is active
    const { data: chat, error: chatError } = await supabase
      .from('chats')
      .select('*')
      .eq('id', chatId)
      .eq('is_active', true)
      .single();

    if (chatError || !chat) {
      return NextResponse.json({ error: 'Chat not found or inactive' }, { status: 404 });
    }

    if (chat.participant_1 !== user.id && chat.participant_2 !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const otherUserId = chat.participant_1 === user.id ? chat.participant_2 : chat.participant_1;

    // 2. Check blocks
    const { data: blocked, error: blockError } = await supabase.rpc('is_blocked', {
      user1: user.id,
      user2: otherUserId,
    });
    if (blockError) return NextResponse.json({ error: 'Failed to check chat access' }, { status: 500 });

    if (blocked) {
      return NextResponse.json({ error: 'This conversation has been closed' }, { status: 403 });
    }

    // The synchronization path only asks for the changed tail, not full history/reactions.
    const since = request.nextUrl.searchParams.get('since');
    const sinceMs = since === null ? null : Date.parse(since);
    if (sinceMs !== null && !Number.isFinite(sinceMs)) {
      return NextResponse.json({ error: 'Invalid message timestamp' }, { status: 400 });
    }
    const isP1 = chat.participant_1 === user.id;
    const clearedAt = isP1 ? chat.cleared_at_p1 : chat.cleared_at_p2;

    const checkedAt = new Date().toISOString();
    let msgQuery = supabase
      .from('messages')
      .select('*')
      .eq('chat_id', chatId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(sinceMs === null ? 1000 : 200);

    if (clearedAt) {
      msgQuery = msgQuery.gt('created_at', clearedAt);
    }

    if (sinceMs !== null) msgQuery = msgQuery.gte('updated_at', new Date(sinceMs).toISOString());

    const [{ data: messages, error: msgError }, { data: otherUser }, { data: myProfile }] = await Promise.all([
      msgQuery,
      sinceMs === null ? supabase.from('public_profiles').select('*').eq('id', otherUserId).single() : { data: null },
      supabase.from('profiles').select('read_receipts_visible').eq('id', user.id).maybeSingle(),
    ]);

    const readReceiptsVisible = myProfile?.read_receipts_visible === true;

    if (msgError) {
      return NextResponse.json({ error: 'Failed to load messages' }, { status: 500 });
    }

    // Filter out messages deleted specifically by this user
    const filteredMessages = (messages ?? []).reverse().filter(
      (m) => !(m.deleted_by_users && m.deleted_by_users.includes(user.id))
    );

    // 5. Mark other user's unread messages as read (unless user disabled read receipts)
    const unreadMessageIds = filteredMessages
      .filter((m) => m.sender_id === otherUserId && !m.read_at)
      .map((m) => m.id);

    if (unreadMessageIds.length > 0 && readReceiptsVisible) {
      after(async () => {
        const { error } = await supabase
          .from('messages')
          .update({ read_at: new Date().toISOString() })
          .in('id', unreadMessageIds)
          .is('read_at', null);
        if (error) console.error('Chat read receipt error:', error);
      });
    }

    // 6. Fetch message reactions (resilient if migration 00009 not yet applied)
    let reactions: Array<{ id: string; message_id: string; user_id: string; emoji: string; created_at: string }> = [];
    const messageIds = filteredMessages.map((m) => m.id);
    if (sinceMs === null && messageIds.length > 0) {
      const { data: reactionRows, error: reactionsError } = await supabase
        .from('message_reactions')
        .select('id, message_id, user_id, emoji, created_at')
        .in('message_id', messageIds);

      if (!reactionsError && reactionRows) {
        reactions = reactionRows;
      }
    }

    return NextResponse.json({
      chat,
      checkedAt,
      currentUserId: user.id,
      readReceiptsVisible,
      otherUser,
      messages: filteredMessages,
      reactions,
    });
  } catch (err) {
    console.error('Chat details error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: chatId } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const limitCheck = checkRateLimit(user.id, 'messages');
    if (!limitCheck.success) {
      return NextResponse.json(
        { error: `Sending messages too fast. Please wait ${limitCheck.resetSeconds}s.` },
        { status: 429, headers: { 'Retry-After': String(limitCheck.resetSeconds) } }
      );
    }

    const body = await request.json().catch(() => null);
    const content = typeof body?.content === 'string' ? body.content.trim() : '';
    const messageId = body?.id;
    if (messageId !== undefined && (typeof messageId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId))) {
      return NextResponse.json({ error: 'Invalid message ID' }, { status: 400 });
    }

    if (!content) {
      return NextResponse.json({ error: 'Message content cannot be empty' }, { status: 400 });
    }

    // Verify chat
    const { data: chat, error: chatError } = await supabase
      .from('chats')
      .select('*')
      .eq('id', chatId)
      .eq('is_active', true)
      .single();

    if (chatError || !chat) {
      return NextResponse.json({ error: 'Chat not found or inactive' }, { status: 404 });
    }

    if (chat.participant_1 !== user.id && chat.participant_2 !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const otherUserId = chat.participant_1 === user.id ? chat.participant_2 : chat.participant_1;

    // Check block
    const { data: blocked, error: blockError } = await supabase.rpc('is_blocked', {
      user1: user.id,
      user2: otherUserId,
    });
    if (blockError) return NextResponse.json({ error: 'Failed to check chat access' }, { status: 500 });

    if (blocked) {
      return NextResponse.json({ error: 'Cannot send message to this user' }, { status: 403 });
    }

    // Automated server-side content filter (bad words & 24h link/phone/email block)
    const filterCheck = filterMessageContent(content, chat.created_at);
    if (!filterCheck.allowed) {
      return NextResponse.json({
        error: filterCheck.friendlyMessage,
        code: 'CONTENT_FILTERED',
        reason: filterCheck.reason,
      }, { status: 422 });
    }

    // Insert message
    const { data: message, error: insertError } = await supabase
      .from('messages')
      .insert({
        ...(messageId ? { id: messageId } : {}),
        chat_id: chatId,
        sender_id: user.id,
        content,
        delivered_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (insertError?.code === '23505' && messageId) {
      const { data: existing } = await supabase.from('messages').select('*')
        .eq('id', messageId).eq('chat_id', chatId).eq('sender_id', user.id).maybeSingle();
      if (existing && existing.content === content && !existing.is_deleted) {
        return NextResponse.json({ success: true, message: existing });
      }
      return NextResponse.json({ error: 'Message ID already used' }, { status: 409 });
    }

    if (insertError) {
      console.error('Insert message error:', insertError);
      return NextResponse.json({ error: 'Failed to send message' }, { status: 500 });
    }

    // The approved message is committed; inbox bookkeeping must not delay the response.
    after(async () => {
      const { error } = await supabase.from('chats')
        .update({ updated_at: new Date().toISOString() }).eq('id', chatId);
      if (error) console.error('Chat inbox timestamp error:', error);
    });

    return NextResponse.json({ success: true, message }, { status: 201 });
  } catch (err) {
    console.error('Send message error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
