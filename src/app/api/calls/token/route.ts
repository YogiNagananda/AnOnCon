import { NextRequest, NextResponse } from 'next/server';
import { AccessToken } from 'livekit-server-sdk';
import { createClient } from '@/lib/supabase/server';
import { getLiveKitConfig } from '@/lib/calls/livekit-config';

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { chat_id, call_id } = await request.json();
    if (!chat_id || !call_id) {
      return NextResponse.json({ error: 'chat_id and call_id required' }, { status: 400 });
    }

    const gateway = getLiveKitConfig();
    if (!gateway) {
      return NextResponse.json({ error: 'Calls are temporarily unavailable because the audio service is not configured.' }, { status: 503 });
    }

    // Both lookups use the authenticated client so the database still enforces participation.
    const [{ data: chat }, { data: call }] = await Promise.all([
      supabase.from('chats').select('id, is_active').eq('id', chat_id).single(),
      supabase.from('calls').select('caller_id, receiver_id, status, livekit_room_name')
        .eq('id', call_id).eq('chat_id', chat_id).single(),
    ]);
    if (!chat?.is_active) {
      return NextResponse.json({ error: 'Chat is not active or accepted' }, { status: 403 });
    }
    if (!call) return NextResponse.json({ error: 'Call not found' }, { status: 404 });
    if (call.caller_id !== user.id && call.receiver_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (call.status !== 'active') {
      return NextResponse.json({ error: 'Call is not active' }, { status: 409 });
    }

    const peerId = call.caller_id === user.id ? call.receiver_id : call.caller_id;
    const { data: blocked, error: blockError } = await supabase.rpc('is_blocked', {
      user1: user.id, user2: peerId,
    });
    if (blockError) return NextResponse.json({ error: 'Could not check call access' }, { status: 500 });
    if (blocked) return NextResponse.json({ error: 'Cannot join call. The other user is blocked.' }, { status: 403 });

    // Both callers derive the same fallback name without a redundant write.
    const roomName = call.livekit_room_name ?? `call_${call_id}`;

    const at = new AccessToken(gateway.apiKey, gateway.apiSecret, {
      identity: user.id,
      ttl: '1h',
    });

    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const token = await at.toJwt();

    return NextResponse.json({
      token,
      room_name: roomName,
      livekit_url: gateway.url,
    });
  } catch (err) {
    console.error('POST /api/calls/token error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
