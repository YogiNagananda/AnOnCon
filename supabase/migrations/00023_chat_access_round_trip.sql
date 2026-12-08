-- Read chat membership and the existing block decision in one request.
-- SECURITY INVOKER leaves all chat-table row policies in effect.
create or replace function public.get_chat_access(target_chat_id uuid)
returns table (chat_id uuid, participant_1 uuid, participant_2 uuid, created_at timestamptz, blocked boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id, c.participant_1, c.participant_2, c.created_at,
    public.is_blocked(
      auth.uid(),
      case when c.participant_1 = auth.uid() then c.participant_2 else c.participant_1 end
    )
  from public.chats c
  where c.id = target_chat_id
    and c.is_active is true
    and (c.participant_1 = auth.uid() or c.participant_2 = auth.uid());
$$;

revoke all on function public.get_chat_access(uuid) from public, anon;
grant execute on function public.get_chat_access(uuid) to authenticated;
