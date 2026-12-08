import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/types';

type ChatAccess =
  | { ok: true; createdAt: string }
  | { ok: false; status: 403 | 404 | 500; error: string };

const notFound = { ok: false, status: 404, error: 'Chat not found or inactive' } as const;
const forbidden = { ok: false, status: 403, error: 'Forbidden' } as const;
const blockedChat = { ok: false, status: 403, error: 'Cannot send message to this user' } as const;
const accessFailed = { ok: false, status: 500, error: 'Failed to check chat access' } as const;

export async function getSendChatAccess(
  supabase: Pick<SupabaseClient<Database>, 'from' | 'rpc'>,
  chatId: string,
  userId: string,
): Promise<ChatAccess> {
  const { data, error } = await supabase.rpc('get_chat_access', { target_chat_id: chatId }).maybeSingle();
  if (!error) {
    if (!data) return notFound;
    if (data.participant_1 !== userId && data.participant_2 !== userId) return forbidden;
    if (data.blocked === true) return blockedChat;
    if (data.blocked !== false) return accessFailed;
    return { ok: true, createdAt: data.created_at };
  }
  // Keep the existing checks during deployments where the schema is not yet updated.
  // Do not retry permission, network or unexpected database errors through a different path.
  if (error.code !== 'PGRST202') return accessFailed;

  const { data: chat, error: chatError } = await supabase.from('chats')
    .select('participant_1, participant_2, created_at')
    .eq('id', chatId).eq('is_active', true).maybeSingle();
  if (chatError) return accessFailed;
  if (!chat) return notFound;
  if (chat.participant_1 !== userId && chat.participant_2 !== userId) return forbidden;
  const peer = chat.participant_1 === userId ? chat.participant_2 : chat.participant_1;
  const { data: blocked, error: blockError } = await supabase.rpc('is_blocked', { user1: userId, user2: peer });
  if (blockError || typeof blocked !== 'boolean') return accessFailed;
  if (blocked) return blockedChat;
  return { ok: true, createdAt: chat.created_at };
}
