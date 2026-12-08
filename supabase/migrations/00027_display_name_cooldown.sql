-- Apply before rolling out the Settings UI. Dropping this trigger rolls back only
-- database enforcement; it does not clear cooldown timestamps already recorded.
create or replace function public.guard_profile_display_name()
returns trigger
language plpgsql
security invoker
set search_path = '' as $$
declare
  change_time timestamptz;
begin
  if TG_OP = 'INSERT' then
    new.display_name_changed_at := null;
    return new;
  end if;
  -- The clock is controlled by the database, not by the update's payload.
  new.display_name_changed_at := old.display_name_changed_at;
  if new.display_name is not distinct from old.display_name then
    return new;
  end if;
  -- Email and OAuth signup create exactly this placeholder before onboarding.
  -- Never exempt an ordinary anon_ name or a handle previously changed to this value.
  if old.display_name_changed_at is null and old.display_name = ('anon_' || pg_catalog.left(old.id::text, 8)) then
    return new;
  end if;
  change_time := pg_catalog.clock_timestamp();
  if old.display_name_changed_at is not null
     and change_time < old.display_name_changed_at + interval '336 hours' then
    raise exception using errcode = 'P0001', message = 'display_name_cooldown';
  end if;
  new.display_name_changed_at := change_time;
  return new;
end;
$$;

drop trigger if exists trg_profiles_display_name_cooldown on public.profiles;
create trigger trg_profiles_display_name_cooldown
  before insert or update on public.profiles
  for each row execute function public.guard_profile_display_name();
