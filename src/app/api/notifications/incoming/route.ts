import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Use server time to avoid missing messages when a phone clock is skewed.
  const checkedAt = new Date().toISOString();
  const since = request.nextUrl.searchParams.get('since');
  if (!since) return NextResponse.json({ checkedAt, messages: [], requests: [] });
  const time = Date.parse(since);
  if (!Number.isFinite(time)) return NextResponse.json({ error: 'Invalid timestamp' }, { status: 400 });
  const from = new Date(Math.max(time, Date.parse(checkedAt) - 5 * 60 * 1000)).toISOString();

  const [{ data: chats, error: chatError }, { data: requests, error: requestError }] = await Promise.all([
    supabase.from('chats')
      .select('id, participant_1, participant_2, cleared_at_p1, cleared_at_p2')
      .or(`participant_1.eq.${user.id},participant_2.eq.${user.id}`)
      .eq('is_active', true),
    supabase.from('connection_requests').select('id, sender_id, created_at')
      .eq('receiver_id', user.id).eq('status', 'pending').gt('expires_at', checkedAt)
      .gte('created_at', from).order('created_at', { ascending: false }).limit(100),
  ]);
  if (chatError || requestError) return NextResponse.json({ error: 'Could not check incoming activity' }, { status: 503 });

  const { data: rows, error: messageError } = chats?.length ? await supabase.from('messages')
    .select('id, chat_id, sender_id, created_at, deleted_by_users, read_at')
    .in('chat_id', chats.map(({ id }) => id))
    .neq('sender_id', user.id)
    .eq('is_deleted', false)
    .gte('created_at', from)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(100) : { data: [], error: null };
  if (messageError) return NextResponse.json({ error: 'Could not check incoming messages' }, { status: 503 });

  const chatById = new Map((chats ?? []).map((chat) => [chat.id, chat]));
  const candidates = (rows ?? []).flatMap((row) => {
    const chat = chatById.get(row.chat_id);
    if (!chat || row.deleted_by_users?.includes(user.id)) return [];
    const first = chat.participant_1 === user.id;
    const cutoff = first ? chat.cleared_at_p1 : chat.cleared_at_p2;
    const peer = first ? chat.participant_2 : chat.participant_1;
    if (row.sender_id !== peer || (cutoff && Date.parse(row.created_at) <= Date.parse(cutoff))) return [];
    return [{ id: row.id, chat_id: row.chat_id, created_at: row.created_at, read_at: row.read_at, peer }];
  });
  const incomingRequests = (requests ?? []).filter((entry) => entry.sender_id !== user.id);
  const peers = [...new Set([
    ...candidates.map(({ peer }) => peer),
    ...incomingRequests.map(({ sender_id }) => sender_id),
  ])];
  const allowed = new Set((await Promise.all(peers.map(async (peer) => {
    const { data: blocked, error } = await supabase.rpc('is_blocked', { user1: user.id, user2: peer });
    return !error && blocked === false ? peer : null;
  }))).filter(Boolean));
  return NextResponse.json({
    checkedAt,
    requests: incomingRequests.filter(({ sender_id }) => allowed.has(sender_id))
      .map(({ id, created_at }) => ({ id, created_at })),
    messages: candidates.filter(({ peer }) => allowed.has(peer))
      .map(({ id, chat_id, created_at, read_at }) => ({ id, chat_id, created_at, read_at })),
  });
}
