import { NextRequest, NextResponse } from 'next/server';
import { getSendChatAccess } from '@/lib/chat/send-access';
import { createClient } from '@/lib/supabase/server';
import { filterMessageContent } from '@/lib/safety/messageFilter';
import { checkRateLimit } from '@/lib/security/rateLimit';

type Params = { params: Promise<{ id: string }> };
const MESSAGE_LIMIT = 4000;

async function mutateMessage(request: NextRequest, { params }: Params, action: 'edit' | 'delete') {
  try {
    const { id: messageId } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(messageId)) {
      return NextResponse.json({ error: 'Invalid message ID' }, { status: 400 });
    }
    const rate = checkRateLimit(user.id, 'messages');
    if (!rate.success) {
      return NextResponse.json({ error: `Wait ${rate.resetSeconds}s before trying again.` }, {
        status: 429, headers: { 'Retry-After': String(rate.resetSeconds) },
      });
    }

    let content = 'This message was deleted';
    if (action === 'edit') {
      const payload: unknown = await request.json().catch(() => null);
      content = payload && typeof payload === 'object' && 'content' in payload && typeof payload.content === 'string'
        ? payload.content.trim() : '';
      if (!content || content.length > MESSAGE_LIMIT) {
        return NextResponse.json({ error: `Enter a message between 1 and ${MESSAGE_LIMIT} characters.` }, { status: 400 });
      }
    }

    const { data: original, error: lookupError } = await supabase.from('messages')
      .select('chat_id, sender_id, is_deleted')
      .eq('id', messageId).maybeSingle();
    if (lookupError) return NextResponse.json({ error: 'Could not check message access' }, { status: 500 });
    if (!original) return NextResponse.json({ error: 'Message not found' }, { status: 404 });
    if (original.sender_id !== user.id) {
      return NextResponse.json({ error: 'You can only change your own messages' }, { status: 403 });
    }

    const access = await getSendChatAccess(supabase, original.chat_id, user.id);
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
    if (original.is_deleted) return NextResponse.json({ error: 'This message was already deleted' }, { status: 409 });
    if (action === 'edit') {
      const filter = filterMessageContent(content, access.createdAt);
      if (!filter.allowed) return NextResponse.json({ error: filter.friendlyMessage || 'Message not allowed' }, { status: 422 });
    }

    const { data: message, error } = await supabase.from('messages')
      .update(action === 'delete' ? { content, is_deleted: true } : { content })
      .eq('id', messageId).eq('chat_id', original.chat_id).eq('sender_id', user.id)
      .not('is_deleted', 'is', true).select().maybeSingle();
    if (error?.code === '42501') return NextResponse.json({ error: 'You cannot change this message' }, { status: 403 });
    if (error) return NextResponse.json({ error: 'Failed to update message' }, { status: 500 });
    if (!message) return NextResponse.json({ error: 'This message is no longer available to change' }, { status: 409 });
    return NextResponse.json({ success: true, message });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, params: Params) {
  return mutateMessage(request, params, 'edit');
}

export async function DELETE(request: NextRequest, params: Params) {
  return mutateMessage(request, params, 'delete');
}
