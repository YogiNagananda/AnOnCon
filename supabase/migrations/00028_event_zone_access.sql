-- Event Zone writes and protected reads now go through server APIs. Prevent direct
-- table writes and reads (including joins against the formerly public join_code).
revoke all on public.event_zones, public.event_zone_members from public, anon, authenticated;
grant select, insert, update, delete on public.event_zones, public.event_zone_members to service_role;

alter table public.event_zones
  add column if not exists venue_name text,
  add column if not exists venue_address text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists capacity integer not null default 100 check (capacity in (50, 100)),
  add column if not exists join_mode text not null default 'open' check (join_mode in ('open', 'approval')),
  add column if not exists admission_managed boolean not null default false;

-- Never place current credentials on the legacy row: older service-role
-- previews can still read the entire row when this additive migration lands.
create table if not exists public.event_zone_admission (
  zone_id uuid primary key references public.event_zones(id) on delete cascade,
  invite_token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  passkey_hash text
);
alter table public.event_zone_admission enable row level security;
revoke all on public.event_zone_admission from public, anon, authenticated;
grant select, insert, update, delete on public.event_zone_admission to service_role;
revoke select (join_code) on public.event_zones from public, anon, authenticated;

-- Previously exposed legacy join codes are not accepted as new invites.
insert into public.event_zone_admission(zone_id) select id from public.event_zones
on conflict (zone_id) do nothing;

update public.event_zone_members set is_banned = false where is_banned is null;
alter table public.event_zone_members alter column is_banned set default false, alter column is_banned set not null;

create table if not exists public.event_zone_join_requests (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.event_zones(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (zone_id, user_id)
);
create index if not exists event_zone_pending_requests_idx
  on public.event_zone_join_requests(zone_id, created_at) where status = 'pending';
alter table public.event_zone_join_requests enable row level security;
revoke all on public.event_zone_join_requests from public, anon, authenticated;
grant select, insert, update, delete on public.event_zone_join_requests to service_role;

create table if not exists public.event_zone_passkey_attempts (
  zone_id uuid not null references public.event_zones(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  attempts int not null,
  first_attempt_at timestamptz not null,
  primary key(zone_id, user_id)
);
alter table public.event_zone_passkey_attempts enable row level security;
revoke all on public.event_zone_passkey_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.event_zone_passkey_attempts to service_role;

create or replace function public.event_zone_actor_allowed(p_actor uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (select from public.profiles p where p.id = p_actor
    and p.is_banned is not true
    and (p.is_suspended is not true or p.suspended_until <= now()));
$$;

-- Same member-list result contract, now restricted to admitted members on active zones.
-- Explicitly keep its service-only ACL, the actor ID comes from the authenticated API.
create or replace function public.get_zone_members_list(p_zone_id uuid, p_user_id uuid)
returns table (user_id uuid, display_name text, avatar_url text, age_range text,
  gender text, bio text, interests text[], is_banned boolean, joined_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select p.id, p.display_name, p.avatar_url, p.age_range, p.gender, p.bio,
         p.interests, member.is_banned, member.created_at
    from public.event_zones z
    join public.event_zone_members member on member.zone_id = z.id
    join public.public_profiles p on p.id = member.user_id
   where z.id = p_zone_id and z.is_active is true and (z.ends_at is null or z.ends_at > now())
     and public.event_zone_actor_allowed(p_user_id)
     and (z.organizer_id = p_user_id or exists (
        select from public.event_zone_members a where a.zone_id = z.id
          and a.user_id = p_user_id and a.is_banned is false
     ))
     and member.is_banned is false and p.is_visible is true
     and public.event_zone_actor_allowed(p.id)
     and not public.is_blocked(p_user_id, p.id)
   order by member.created_at desc;
$$;
revoke all on function public.get_zone_members_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_zone_members_list(uuid, uuid) to service_role;

create or replace function public.event_zone_member_count(p_zone uuid, p_host uuid)
returns integer language sql volatile security invoker set search_path = ''
as $$
  select (case when p_host is null then 0 else 1 end) + count(*)::int
  from public.event_zone_members m
  where m.zone_id = p_zone and m.is_banned is false and m.user_id is not null and m.user_id is distinct from p_host;
$$;

-- Backstop the capacity invariant even for privileged server imports or unbans.
-- The public role cannot write directly, and transactional API writes first
-- lock the same zone row before reading approvals/bans/counts.
create or replace function public.enforce_event_zone_capacity()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare z public.event_zones%rowtype;
begin
  if TG_OP = 'UPDATE' and (old.zone_id is distinct from new.zone_id or old.user_id is distinct from new.user_id) then
    raise exception 'zone_membership_identity_immutable' using errcode = '23514';
  end if;
  if new.is_banned or (TG_OP = 'UPDATE' and old.is_banned is false) then return new; end if;
  select * into z from public.event_zones where id = new.zone_id for update;
  if not found then return new; end if;
  if new.user_id is distinct from z.organizer_id then
    if not public.event_zone_actor_allowed(new.user_id) then
      raise exception 'zone_member_forbidden' using errcode = '42501';
    end if;
    if z.is_active is not true or (z.ends_at is not null and z.ends_at <= clock_timestamp()) then
      raise exception 'zone_ended' using errcode = '23514';
    end if;
  end if;
  if new.user_id is distinct from z.organizer_id and
     (z.admission_managed or z.join_mode = 'approval' or
       exists (select from public.event_zone_admission a where a.zone_id = z.id and a.passkey_hash is not null)) and
     current_setting('app.event_zone_admit', true) is distinct from (z.id::text || ':' || new.user_id::text) then
    raise exception 'zone_admission_required' using errcode = '23514';
  end if;
  -- The organizer is always counted, including while the host row is installed.
  if new.user_id is distinct from z.organizer_id and public.event_zone_member_count(z.id, z.organizer_id) >= z.capacity then
    raise exception 'zone_full' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists event_zone_capacity_guard on public.event_zone_members;
create trigger event_zone_capacity_guard before insert or update on public.event_zone_members
  for each row execute function public.enforce_event_zone_capacity();

create or replace function public.protect_event_zone_ban()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if old.is_banned and pg_trigger_depth() = 1 and
     exists (select from public.event_zones z where z.id = old.zone_id and z.admission_managed) then
    raise exception 'zone_ban_must_be_resolved_by_host' using errcode = '23514';
  end if;
  return old;
end;
$$;
drop trigger if exists event_zone_ban_guard on public.event_zone_members;
create trigger event_zone_ban_guard before delete on public.event_zone_members
  for each row execute function public.protect_event_zone_ban();

create or replace function public.attach_event_zone_host()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.event_zone_admission(zone_id) values (new.id) on conflict (zone_id) do nothing;
  if new.organizer_id is not null then
    insert into public.event_zone_members(zone_id, user_id, is_banned)
    values (new.id, new.organizer_id, false) on conflict (zone_id, user_id) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists event_zone_attach_host on public.event_zones;
create trigger event_zone_attach_host after insert on public.event_zones
  for each row execute function public.attach_event_zone_host();

insert into public.event_zone_members(zone_id, user_id, is_banned)
select id, organizer_id, false from public.event_zones where organizer_id is not null
on conflict (zone_id, user_id) do nothing;

create or replace function public.create_event_zone(
  p_actor uuid, p_event jsonb, p_legacy_code text, p_invite text, p_passkey_hash text default null
)
returns table (id uuid, created_at timestamptz)
language plpgsql security invoker set search_path = ''
as $$
declare
  e public.event_zones%rowtype;
  new_zone_id uuid;
  new_created_at timestamptz;
begin
  if not public.event_zone_actor_allowed(p_actor) then
    raise exception 'zone_forbidden' using errcode = '42501';
  end if;
  -- Convert the EWKT value using the actual center column type to accommodate
  -- hosts that installed PostGIS in either the public or extensions schema.
  e := jsonb_populate_record(null::public.event_zones, p_event);
  if e.capacity is null or e.capacity not in (50, 100) or e.join_mode is null or e.join_mode not in ('open', 'approval')
     or nullif(btrim(e.venue_name), '') is null or nullif(btrim(e.venue_address), '') is null
     or p_invite is null or length(p_invite) < 43 then
    raise exception 'invalid_zone' using errcode = '22023';
  end if;
  insert into public.event_zones(name, description, venue_name, venue_address, latitude, longitude, center, radius_meters,
    capacity, join_mode, join_code, starts_at, ends_at, organizer_id, is_active, admission_managed)
  values (e.name, e.description, e.venue_name, e.venue_address, e.latitude, e.longitude, e.center, e.radius_meters,
    e.capacity, e.join_mode, p_legacy_code, e.starts_at, e.ends_at, p_actor, true, true)
  returning event_zones.id, event_zones.created_at into new_zone_id, new_created_at;
  update public.event_zone_admission a set invite_token = p_invite, passkey_hash = p_passkey_hash where a.zone_id = new_zone_id;
  return query select new_zone_id, new_created_at;
end;
$$;

create or replace function public.read_event_zone_directory(p_actor uuid, p_zone uuid default null)
returns jsonb language sql volatile security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', z.id, 'name', z.name, 'description', z.description,
      'venue_name', z.venue_name, 'venue_address', z.venue_address,
      'latitude', z.latitude, 'longitude', z.longitude, 'radius_meters', z.radius_meters,
      'capacity', z.capacity, 'member_count', public.event_zone_member_count(z.id, z.organizer_id),
      'organizer_id', z.organizer_id, 'is_active', z.is_active,
      'is_joined', (coalesce(z.organizer_id = p_actor, false) or coalesce(m.is_banned = false, false)),
      'is_organizer', coalesce(z.organizer_id = p_actor, false),
      'starts_at', z.starts_at, 'ends_at', z.ends_at, 'created_at', z.created_at,
      'join_mode', z.join_mode, 'has_passkey', a.passkey_hash is not null, 'request_status', r.status
    ) || case when z.organizer_id = p_actor then jsonb_build_object('invite_token', a.invite_token) else '{}'::jsonb end
    order by coalesce(z.starts_at, z.created_at) asc nulls last, z.id
  ), '[]'::jsonb)
  from public.event_zones z
  left join public.event_zone_admission a on a.zone_id = z.id
  left join public.event_zone_members m on m.zone_id = z.id and m.user_id = p_actor
  left join public.event_zone_join_requests r on r.zone_id = z.id and r.user_id = p_actor
  where (p_zone is not null and z.id = p_zone)
     or (p_zone is null and z.is_active is true and (z.ends_at is null or z.ends_at > now())
       and m.is_banned is not true);
$$;

create or replace function public.join_event_zone(
  p_zone uuid, p_actor uuid, p_invite text default null, p_verified_hash text default null
)
returns text language plpgsql security invoker set search_path = ''
as $$
declare
  z public.event_zones%rowtype;
  member_banned boolean;
  invite_valid boolean := false;
  pending_status text;
  recent_failures integer := 0;
  credentials public.event_zone_admission%rowtype;
begin
  if not public.event_zone_actor_allowed(p_actor) then return 'forbidden'; end if;
  select * into z from public.event_zones where id = p_zone for update;
  if not found or z.is_active is not true then return 'not_found'; end if;
  if z.ends_at is not null and z.ends_at <= clock_timestamp() then return 'ended'; end if;

  select is_banned into member_banned from public.event_zone_members where zone_id = p_zone and user_id = p_actor;
  if member_banned then return 'banned'; end if;
  select * into credentials from public.event_zone_admission where zone_id = p_zone;
  if p_invite is not null then
    if p_invite is distinct from credentials.invite_token then return 'invalid_invite'; end if;
    invite_valid := true;
  end if;
  if member_banned is false or z.organizer_id = p_actor then return 'joined'; end if;
  if not invite_valid and credentials.passkey_hash is not null then
    select attempts into recent_failures from public.event_zone_passkey_attempts
      where zone_id = p_zone and user_id = p_actor
        and first_attempt_at > clock_timestamp() - interval '15 minutes';
    if recent_failures >= 10 then return 'too_many_attempts'; end if;
    if credentials.passkey_hash is distinct from p_verified_hash then
      insert into public.event_zone_passkey_attempts(zone_id, user_id, attempts, first_attempt_at)
      values (p_zone, p_actor, 1, clock_timestamp())
      on conflict (zone_id, user_id) do update set
        attempts = case when public.event_zone_passkey_attempts.first_attempt_at <= clock_timestamp() - interval '15 minutes'
                        then 1 else public.event_zone_passkey_attempts.attempts + 1 end,
        first_attempt_at = case when public.event_zone_passkey_attempts.first_attempt_at <= clock_timestamp() - interval '15 minutes'
                                then clock_timestamp() else public.event_zone_passkey_attempts.first_attempt_at end;
      return 'invalid_passkey';
    end if;
    delete from public.event_zone_passkey_attempts where zone_id = p_zone and user_id = p_actor;
  end if;
  if not invite_valid and z.join_mode = 'approval' then
    select status into pending_status from public.event_zone_join_requests where zone_id = p_zone and user_id = p_actor;
    if pending_status = 'pending' then return 'requested'; end if;
    if pending_status = 'rejected' then return 'rejected'; end if;
  end if;
  if public.event_zone_member_count(z.id, z.organizer_id) >= z.capacity then return 'full'; end if;

  if not invite_valid and z.join_mode = 'approval' then
    insert into public.event_zone_join_requests(zone_id, user_id, status)
    values (p_zone, p_actor, 'pending')
    on conflict (zone_id, user_id) do update set status = 'pending', created_at = clock_timestamp(), decided_at = null
    where public.event_zone_join_requests.status = 'approved';
    return 'requested';
  end if;

  perform set_config('app.event_zone_admit', p_zone::text || ':' || p_actor::text, true);
  insert into public.event_zone_members(zone_id, user_id, is_banned) values (p_zone, p_actor, false);
  perform set_config('app.event_zone_admit', '', true);
  update public.event_zone_join_requests set status = 'approved', decided_at = clock_timestamp()
   where zone_id = p_zone and user_id = p_actor and status <> 'approved';
  return 'joined';
end;
$$;

create or replace function public.decide_event_zone_request(
  p_zone uuid, p_actor uuid, p_request uuid, p_action text
)
returns text language plpgsql security invoker set search_path = ''
as $$
declare
  z public.event_zones%rowtype;
  req public.event_zone_join_requests%rowtype;
  member_banned boolean;
begin
  if not public.event_zone_actor_allowed(p_actor) then return 'forbidden'; end if;
  select * into z from public.event_zones where id = p_zone for update;
  if not found then return 'not_found'; end if;
  if z.organizer_id is distinct from p_actor then return 'forbidden'; end if;
  if z.is_active is not true or (z.ends_at is not null and z.ends_at <= clock_timestamp()) then return 'ended'; end if;
  select * into req from public.event_zone_join_requests where id = p_request and zone_id = p_zone;
  if not found then return 'request_not_found'; end if;
  if p_action not in ('approve', 'reject') or p_action is null then return 'invalid_action'; end if;
  if req.status <> 'pending' then
    if (p_action = 'approve' and req.status = 'approved') or (p_action = 'reject' and req.status = 'rejected') then
      return req.status;
    end if;
    return 'request_closed';
  end if;

  if p_action = 'reject' then
    update public.event_zone_join_requests set status = 'rejected', decided_at = clock_timestamp() where id = p_request;
    return 'rejected';
  end if;
  select is_banned into member_banned from public.event_zone_members where zone_id = p_zone and user_id = req.user_id;
  if member_banned or not public.event_zone_actor_allowed(req.user_id) then return 'banned'; end if;
  if member_banned is null and req.user_id is distinct from z.organizer_id then
    if public.event_zone_member_count(z.id, z.organizer_id) >= z.capacity then return 'full'; end if;
    perform set_config('app.event_zone_admit', p_zone::text || ':' || req.user_id::text, true);
    insert into public.event_zone_members(zone_id, user_id, is_banned) values (p_zone, req.user_id, false);
    perform set_config('app.event_zone_admit', '', true);
  end if;
  update public.event_zone_join_requests set status = 'approved', decided_at = clock_timestamp() where id = p_request;
  return 'approved';
end;
$$;

create or replace function public.manage_event_zone_member(
  p_zone uuid, p_actor uuid, p_target uuid, p_action text
)
returns text language plpgsql security invoker set search_path = ''
as $$
declare z public.event_zones%rowtype;
begin
  select * into z from public.event_zones where id = p_zone for update;
  if not found then return 'not_found'; end if;
  if p_action = 'leave' and p_actor = p_target then
    if z.organizer_id = p_actor then return 'host_cannot_leave'; end if;
    delete from public.event_zone_members where zone_id = p_zone and user_id = p_actor and is_banned is false;
    return 'ok';
  end if;
  if not public.event_zone_actor_allowed(p_actor) or z.organizer_id is distinct from p_actor then
    return 'forbidden';
  end if;
  if p_target = z.organizer_id then return 'invalid_action'; end if;
  if p_action = 'remove' then
    -- Do not erase existing bans through the remove/leave operations.
    delete from public.event_zone_members where zone_id = p_zone and user_id = p_target and is_banned is false;
  elsif p_action = 'ban' then
    if not exists (select from public.profiles where id = p_target) then return 'request_not_found'; end if;
    insert into public.event_zone_members(zone_id, user_id, is_banned) values (p_zone, p_target, true)
    on conflict (zone_id, user_id) do update set is_banned = true;
    update public.event_zone_join_requests set status = 'rejected', decided_at = clock_timestamp()
     where zone_id = p_zone and user_id = p_target and status = 'pending';
  elsif p_action = 'unban' then
    if z.is_active is not true or (z.ends_at is not null and z.ends_at <= clock_timestamp()) then return 'ended'; end if;
    if not public.event_zone_actor_allowed(p_target) then return 'banned'; end if;
    if exists (select from public.event_zone_members where zone_id = p_zone and user_id = p_target and is_banned) then
      if public.event_zone_member_count(z.id, z.organizer_id) >= z.capacity then return 'full'; end if;
      perform set_config('app.event_zone_admit', p_zone::text || ':' || p_target::text, true);
      update public.event_zone_members set is_banned = false where zone_id = p_zone and user_id = p_target;
      perform set_config('app.event_zone_admit', '', true);
    end if;
  else
    return 'invalid_action';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.event_zone_actor_allowed(uuid),
  public.event_zone_member_count(uuid, uuid), public.enforce_event_zone_capacity(), public.protect_event_zone_ban(),
  public.attach_event_zone_host(), public.create_event_zone(uuid, jsonb, text, text, text), public.read_event_zone_directory(uuid, uuid),
  public.join_event_zone(uuid, uuid, text, text), public.decide_event_zone_request(uuid, uuid, uuid, text),
  public.manage_event_zone_member(uuid, uuid, uuid, text)
from public, anon, authenticated;
grant execute on function public.event_zone_actor_allowed(uuid),
  public.event_zone_member_count(uuid, uuid), public.enforce_event_zone_capacity(), public.protect_event_zone_ban(),
  public.attach_event_zone_host(), public.create_event_zone(uuid, jsonb, text, text, text), public.read_event_zone_directory(uuid, uuid),
  public.join_event_zone(uuid, uuid, text, text), public.decide_event_zone_request(uuid, uuid, uuid, text),
  public.manage_event_zone_member(uuid, uuid, uuid, text)
to service_role;
