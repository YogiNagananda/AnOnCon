import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { getLiveKitConfig } from '@/lib/calls/livekit-config';

// POST /api/calls — initiate a call
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // Do not ring another user when no media gateway can join the call.
    if (!getLiveKitConfig()) {
      return NextResponse.json({ error: 'Calls are temporarily unavailable because the audio service is not configured.' }, { status: 503 });
    }

    const limitCheck = checkRateLimit(user.id, 'calls');
    if (!limitCheck.success) {
      return NextResponse.json(
        { error: `Too many call attempts. Please wait ${limitCheck.resetSeconds}s.` },
        { status: 429, headers: { 'Retry-After': String(limitCheck.resetSeconds) } }
      );
    }

    const { chat_id, type } = await request.json();
    if (!chat_id) return NextResponse.json({ error: 'chat_id required' }, { status: 400 });

    const callType = type === 'video' ? 'video' : 'voice';

    // Verify chat exists and user is a participant
    const { data: chat } = await supabase
      .from('chats')
      .select('*')
      .eq('id', chat_id)
      .single();

    if (!chat || !chat.is_active) {
      return NextResponse.json({ error: 'Chat not found or inactive' }, { status: 404 });
    }
    if (chat.participant_1 !== user.id && chat.participant_2 !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const receiverId = chat.participant_1 === user.id ? chat.participant_2 : chat.participant_1;

    const [{ data: blocked, error: blockError }, { data: existingCall, error: existingError }] =
      await Promise.all([
        supabase.rpc('is_blocked', { user1: user.id, user2: receiverId }),
        supabase.from('calls').select('id').eq('chat_id', chat_id)
          .in('status', ['ringing', 'active']).limit(1).maybeSingle(),
      ]);
    if (blockError || existingError) {
      return NextResponse.json({ error: 'Could not check call availability' }, { status: 500 });
    }
    if (blocked) return NextResponse.json({ error: 'Cannot call. The other user is blocked.' }, { status: 403 });

    if (existingCall) {
      return NextResponse.json({ error: 'A call is already in progress for this chat' }, { status: 400 });
    }

    const { data: call, error } = await supabase
      .from('calls')
      .insert({
        chat_id,
        caller_id: user.id,
        receiver_id: receiverId,
        type: callType,
        status: 'ringing',
      })
      .select()
      .single();

    if (error) throw error;

    return NextResponse.json({ call }, { status: 201 });
  } catch (err) {
    console.error('POST /api/calls error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
