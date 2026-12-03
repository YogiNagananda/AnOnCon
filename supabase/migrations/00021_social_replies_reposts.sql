create table public.social_replies (
 id uuid primary key default gen_random_uuid(),
 post_id uuid not null references public.social_posts(id) on delete cascade,
 author_id uuid not null references public.profiles(id) on delete cascade,
 body text not null check(char_length(trim(body)) between 1 and 500),
 created_at timestamptz not null default now()
);
create table public.social_reposts (
 post_id uuid references public.social_posts(id) on delete cascade,
 user_id uuid references public.profiles(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(post_id,user_id)
);
alter table public.social_replies enable row level security;
alter table public.social_reposts enable row level security;
create policy replies_read on public.social_replies for select to authenticated using (
 exists(select 1 from public.social_posts p where p.id=post_id)
 and not exists(select 1 from public.blocks b where (b.blocker_id=auth.uid() and b.blocked_id=author_id) or (b.blocked_id=auth.uid() and b.blocker_id=author_id))
);
create policy replies_insert on public.social_replies for insert to authenticated with check (
 author_id=auth.uid() and exists(select 1 from public.social_posts p where p.id=post_id)
);
create policy replies_delete on public.social_replies for delete to authenticated using(author_id=auth.uid());
create policy reposts_read on public.social_reposts for select to authenticated using(exists(select 1 from public.social_posts p where p.id=post_id));
create policy reposts_insert on public.social_reposts for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.social_posts p where p.id=post_id));
create policy reposts_delete on public.social_reposts for delete to authenticated using(user_id=auth.uid());
create index social_replies_thread on public.social_replies(post_id,created_at);
create index social_reposts_recent on public.social_reposts(created_at desc);

