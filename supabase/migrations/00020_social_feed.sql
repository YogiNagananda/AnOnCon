-- Social graph is independent of private chat connections.
alter table public.nearby_presence drop constraint if exists nearby_presence_radius_preference_check;
alter table public.nearby_presence add constraint nearby_presence_radius_preference_check check(radius_preference in (100,250,500,1000));
create table public.social_posts (
 id uuid primary key default gen_random_uuid(),
 author_id uuid not null references public.profiles(id) on delete cascade,
 body text not null check (char_length(trim(body)) between 1 and 500),
 created_at timestamptz not null default now()
);
create table public.social_follows (
 follower_id uuid references public.profiles(id) on delete cascade,
 following_id uuid references public.profiles(id) on delete cascade,
 primary key(follower_id, following_id), check(follower_id <> following_id)
);
create table public.social_likes (
 post_id uuid references public.social_posts(id) on delete cascade,
 user_id uuid references public.profiles(id) on delete cascade,
 primary key(post_id,user_id)
);
alter table public.social_posts enable row level security;
alter table public.social_follows enable row level security;
alter table public.social_likes enable row level security;
create policy posts_read on public.social_posts for select to authenticated using (
 not exists(select 1 from public.blocks b where (b.blocker_id=auth.uid() and b.blocked_id=author_id) or (b.blocked_id=auth.uid() and b.blocker_id=author_id))
);
create policy posts_write on public.social_posts for insert to authenticated with check(author_id=auth.uid());
create policy posts_delete on public.social_posts for delete to authenticated using(author_id=auth.uid());
create policy follows_read on public.social_follows for select to authenticated using(true);
create policy follows_write on public.social_follows for insert to authenticated with check(follower_id=auth.uid());
create policy follows_delete on public.social_follows for delete to authenticated using(follower_id=auth.uid());
create policy likes_read on public.social_likes for select to authenticated using(true);
create policy likes_write on public.social_likes for insert to authenticated with check(user_id=auth.uid());
create policy likes_delete on public.social_likes for delete to authenticated using(user_id=auth.uid());
create index social_posts_recent on public.social_posts(created_at desc);

