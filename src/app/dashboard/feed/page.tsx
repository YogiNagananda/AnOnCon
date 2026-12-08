'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { Button } from '@/components/ui/button';
import { SocialInitial, duskAction, duskBorder, duskText, duskWash } from '@/components/social/dusk-style';
import { toast } from 'sonner';
import { Heart, RefreshCw, Repeat2, MessageCircle } from 'lucide-react';

interface Post { id: string; author_id: string; body: string; created_at: string }
interface Reply extends Post { post_id: string }
export default function FeedPage() {
  const db = useMemo(() => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'missing'), []);
  const [posts,setPosts] = useState<Post[]>([]);
  const [names,setNames] = useState<Record<string,string>>({});
  const [following,setFollowing] = useState<string[]>([]);
  const [likes,setLikes] = useState<string[]>([]);
  const [uid,setUid] = useState('');
  const [body,setBody] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [reposts,setReposts] = useState<string[]>([]);
  const [replies,setReplies] = useState<Reply[]>([]);
  const [thread,setThread] = useState<string|null>(null);
  const [reply,setReply] = useState('');
  const [saving,setSaving] = useState(false);
  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const { data: { user } } = await db.auth.getUser();
      if (!user) { setError('Sign in to see posts.'); return; }
      setUid(user.id);
      // These queries depend only on the signed-in user, not on one another.
      const [postResult, followResult, followerResult, chatResult, shareResult, likeResult] = await Promise.all([
        db.from('social_posts').select('id,author_id,body,created_at').order('created_at',{ascending:false}).limit(100),
        db.from('social_follows').select('following_id').eq('follower_id',user.id),
        db.from('social_follows').select('follower_id').eq('following_id',user.id),
        db.from('chats').select('participant_1,participant_2').eq('is_active',true).or(`participant_1.eq.${user.id},participant_2.eq.${user.id}`),
        db.from('social_reposts').select('post_id,user_id').order('created_at',{ascending:false}).limit(100),
        db.from('social_likes').select('post_id').eq('user_id',user.id),
      ]);
      if (postResult.error) { setError('Could not load the feed. Try refreshing.'); return; }
      if (shareResult.error) { setError('Could not load reposts. Try refreshing.'); return; }

      const rows = [...(postResult.data || [])] as Post[];
      const ids = (followResult.data || []).map(x=>x.following_id as string);
      const shares = shareResult.data || [];
      setFollowing(ids);
      setLikes((likeResult.data || []).map(x=>x.post_id));
      setReposts(shares.filter(x=>x.user_id===user.id).map(x=>x.post_id));

      const familiar = new Set([...ids,...(followerResult.data||[]).map(x=>x.follower_id),...(chatResult.data||[]).map(x=>x.participant_1===user.id?x.participant_2:x.participant_1)]);
      const shared = new Set(shares.filter(x=>familiar.has(x.user_id)).map(x=>x.post_id));
      const present = new Set(rows.map(post=>post.id));
      const missingShared = [...shared].filter(id=>!present.has(id));
      if (missingShared.length) {
        const { data: sharedPosts } = await db.from('social_posts').select('id,author_id,body,created_at').in('id', missingShared);
        rows.push(...((sharedPosts||[]) as Post[]));
      }
      // Reserve every third slot for discovery rather than ranking strangers out.
      const known = rows.filter(x=>familiar.has(x.author_id)||shared.has(x.id));
      const discovery = rows.filter(x=>!familiar.has(x.author_id)&&!shared.has(x.id));
      for(let i=discovery.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[discovery[i],discovery[j]]=[discovery[j],discovery[i]];}
      const mixed:Post[]=[];
      while(known.length||discovery.length){const source=mixed.length%3===2?discovery:known;const next=source.shift()||known.shift()||discovery.shift();if(next)mixed.push(next);}
      setPosts(mixed);
      setLoading(false);
      if (rows.length) {
        const {data:profiles} = await db.from('profiles').select('id,display_name').in('id',[...new Set(rows.map(x=>x.author_id))]);
        setNames(previous=>({...previous,...Object.fromEntries((profiles || []).map(x=>[x.id,x.display_name]))}));
      }
    } catch {
      setError('Could not load the feed. Try refreshing.');
    } finally {
      setLoading(false);
    }
  },[db]);
  useEffect(()=>{void load();},[load]);
  async function publish() {
    if(!body.trim() || busy)return;
    setBusy(true);
    const {error} = await db.from('social_posts').insert({author_id:uid,body:body.trim()});
    setBusy(false);
    if(error){toast.error('Could not publish. Please try again.');return;}
    setBody(''); await load();
  }
  async function toggle(kind:'follow'|'like',id:string) {
    const active = kind==='follow'?following.includes(id):likes.includes(id);
    const table = kind==='follow'?'social_follows':'social_likes';
    const record: Record<string,string> = kind==='follow'?{follower_id:uid,following_id:id}:{user_id:uid,post_id:id};
    const {error} = active?await db.from(table).delete().match(record):await db.from(table).insert(record);
    if(error)toast.error('Could not save. Please try again.');else await load();
  }
  async function repost(id:string) {
    if(saving)return;setSaving(true);
    const record={post_id:id,user_id:uid};
    const {error}=reposts.includes(id)?await db.from('social_reposts').delete().match(record):await db.from('social_reposts').insert(record);
    setSaving(false);if(error)toast.error('Could not repost.');else await load();
  }
  async function openThread(id:string) {
    setThread(id);setReply('');setReplies([]);
    const {data,error}=await db.from('social_replies').select('*').eq('post_id',id).order('created_at').limit(100);
    if(error){toast.error('Could not load replies.');return;}
    setReplies((data||[]) as Reply[]);
    const authorIds=[...new Set((data||[]).map(x=>x.author_id))];
    if(authorIds.length){const {data:people}=await db.from('profiles').select('id,display_name').in('id',authorIds);setNames(previous=>({...previous,...Object.fromEntries((people||[]).map(x=>[x.id,x.display_name]))}));}
  }
  async function sendReply() {
    if(!thread||!reply.trim()||saving)return;setSaving(true);
    const {error}=await db.from('social_replies').insert({post_id:thread,author_id:uid,body:reply.trim()});
    setSaving(false);if(error)toast.error('Could not send reply.');else await openThread(thread);
  }

  const actionStyle = 'inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-[var(--color-surface-raised)] disabled:opacity-50';
  const quiet = 'text-[var(--color-text-secondary)]';

  return (
    <div className="mx-auto max-w-2xl px-3 py-4 sm:px-6 sm:py-7">
      <header className={`flex items-center justify-between gap-2 rounded-xl border p-4 sm:p-5 ${duskWash} ${duskBorder}`}>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">For you</h1>
          <p className="mt-0.5 text-sm text-[var(--color-text-secondary)]">Posts from people you know and people you might like.</p>
        </div>
        <button type="button" className={`grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-[var(--color-surface)] ${duskText}`} aria-label="Refresh feed" onClick={() => void load()}>
          <RefreshCw aria-hidden="true" size={19} />
        </button>
      </header>

      <section className="my-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 sm:p-4">
        <label htmlFor="thought" className="font-medium">Write a post</label>
        <textarea id="thought" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} className="my-2 block w-full resize-y rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-base placeholder:text-[var(--color-muted)]" placeholder="What’s on your mind?" />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-[var(--color-muted)]">Visible to members <span aria-hidden="true">·</span> {body.length}/500</span>
          <Button size="lg" className={duskAction} disabled={busy || !uid || !body.trim()} onClick={publish}>{busy ? 'Posting…' : 'Post'}</Button>
        </div>
      </section>

      {error && <p role="alert" className="rounded-lg border border-[var(--color-border)] p-4 text-sm">{error}</p>}
      {!error && loading && !posts.length && <p role="status" className="px-4 py-10 text-center text-sm text-[var(--color-muted)]">Loading posts…</p>}
      {!error && !loading && uid && !posts.length && <p className="rounded-lg border border-dashed border-[var(--color-border)] px-4 py-10 text-center text-[var(--color-muted)]">No posts yet. Start the conversation.</p>}

      {!!posts.length && (
        <div className="divide-y divide-[var(--color-border)] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
          {posts.map((post) => {
            const name = names[post.author_id] || 'Member';
            const isFollowing = following.includes(post.author_id);
            const liked = likes.includes(post.id);
            const reposted = reposts.includes(post.id);
            return (
              <article key={post.id} className="min-w-0 px-3.5 pb-2 pt-4 sm:px-5 sm:pt-5">
                <header className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <SocialInitial name={name} className="h-9 w-9 text-sm" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{name}</p>
                      <time className="block text-xs text-[var(--color-muted)]" dateTime={post.created_at}>{new Date(post.created_at).toLocaleString()}</time>
                    </div>
                  </div>
                  {post.author_id !== uid && (
                    <button type="button" className={`min-h-11 shrink-0 rounded-full px-2.5 text-sm font-medium hover:bg-[var(--color-surface-raised)] ${duskText}`} aria-pressed={isFollowing} onClick={() => void toggle('follow', post.author_id)}>
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  )}
                </header>

                <p className="py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere] text-base leading-relaxed">{post.body}</p>
                <div className="flex flex-wrap gap-x-1 sm:gap-x-5">
                  <button type="button" className={`${actionStyle} ${liked ? duskText : quiet}`} aria-label="Like post" aria-pressed={liked} onClick={() => void toggle('like', post.id)}><Heart aria-hidden="true" size={18} fill={liked ? 'currentColor' : 'none'} /> Like</button>
                  <button type="button" className={`${actionStyle} ${quiet}`} aria-expanded={thread === post.id} onClick={() => thread === post.id ? setThread(null) : void openThread(post.id)}><MessageCircle aria-hidden="true" size={18} /> Reply</button>
                  <button type="button" className={`${actionStyle} ${quiet}`} disabled={saving} aria-pressed={reposted} onClick={() => void repost(post.id)}><Repeat2 aria-hidden="true" size={18} /> {reposted ? 'Reposted' : 'Repost'}</button>
                </div>

                {thread === post.id && (
                  <section aria-label="Replies" className={`my-3 space-y-3 border-l-2 pl-3 sm:pl-4 ${duskBorder}`}>
                    {replies.map((item) => (
                      <div key={item.id}>
                        <p className="text-sm font-semibold">{names[item.author_id] || 'Member'}</p>
                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed">{item.body}</p>
                      </div>
                    ))}
                    {!replies.length && <p className="text-sm text-[var(--color-muted)]">No replies yet.</p>}
                    <label className="block text-sm font-medium" htmlFor={`reply-${post.id}`}>Your reply</label>
                    <textarea id={`reply-${post.id}`} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={500} rows={2} className="block w-full resize-y rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-base" />
                    <Button size="lg" className={duskAction} disabled={saving || !reply.trim()} onClick={() => void sendReply()}>Send reply</Button>
                  </section>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
