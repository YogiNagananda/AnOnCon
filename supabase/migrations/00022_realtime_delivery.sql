-- Restore the live channels on projects where publication setup was skipped.
-- Existing table RLS remains in effect; this grants no new table permissions.
do $$
declare
  table_name text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach table_name in array array['messages', 'chats', 'connection_requests', 'calls', 'message_reactions']
  loop
    if not exists (
      select 1 from pg_publication_tables t
      where t.pubname = 'supabase_realtime'
        and t.schemaname = 'public'
        and t.tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end $$;

create index if not exists idx_messages_chat_updated
  on public.messages (chat_id, updated_at);
