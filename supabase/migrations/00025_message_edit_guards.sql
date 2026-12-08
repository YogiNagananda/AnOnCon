alter table public.messages add column if not exists edited_at timestamptz;

-- Preserve receiver receipts while limiting message changes to their original sender.
create or replace function public.guard_message_edit()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is not null and (
    new.id is distinct from old.id or new.chat_id is distinct from old.chat_id
    or new.sender_id is distinct from old.sender_id or new.created_at is distinct from old.created_at
  ) then
    raise exception using errcode = '42501', message = 'Message identity cannot be changed';
  end if;

  new.edited_at := old.edited_at;
  if new.content is distinct from old.content or new.is_deleted is distinct from old.is_deleted then
    if actor is not null and (
      actor is distinct from old.sender_id or not exists (
        select 1 from public.chats c
        where c.id = old.chat_id and c.is_active is true
          and actor in (c.participant_1, c.participant_2)
          and not public.is_blocked(c.participant_1, c.participant_2)
      )
    ) then
      raise exception using errcode = '42501', message = 'Message cannot be changed by this user';
    end if;
    if old.is_deleted is true then
      raise exception using errcode = '42501', message = 'Deleted messages cannot be changed';
    end if;
    if new.is_deleted is true then
      new.content := 'This message was deleted';
    elsif new.content is distinct from old.content then
      new.edited_at := statement_timestamp();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_messages_edit_guard on public.messages;
create trigger trg_messages_edit_guard before update on public.messages
  for each row execute function public.guard_message_edit();
