'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Heart, RefreshCw } from 'lucide-react';

interface Post { id: string; author_id: string; body: string; created_at: string }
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
  const load = useCallback(async () => {
    setError('');
    const {data:{user}} = await db.auth.getUser();
    if (!user) { setError('Sign in to see posts.'); return; }
    setUid(user.id);
    const {data,error} = await db.from('social_posts').select('*').order('created_at',{ascending:false}).limit(100);
    if(error) {setError('The feed is not available yet. Apply the social feed database migration.');return;}
    const rows = (data || []) as Post[];
    const {data:follows} = await db.from('social_follows').select('following_id').eq('follower_id',user.id);
    const ids = (follows || []).map(x=>x.following_id as string);
    setFollowing(ids);
    // Blend fresh discovery posts with followed authors without hiding strangers.
    setPosts(rows.sort((a,b)=> (Date.parse(b.created_at)/3600000 + (ids.includes(b.author_id)?4:0)) - (Date.parse(a.created_at)/3600000 + (ids.includes(a.author_id)?4:0))));
    if(rows.length) {
      const {data:profiles} = await db.from('profiles').select('id,display_name').in('id',[...new Set(rows.map(x=>x.author_id))]);
      setNames(Object.fromEntries((profiles || []).map(x=>[x.id,x.display_name])));
    }
    const {data:liked} = await db.from('social_likes').select('post_id').eq('user_id',user.id);
    setLikes((liked || []).map(x=>x.post_id));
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
  return <main className="max-w-2xl mx-auto p-4 space-y-5">
    <header className="flex justify-between items-center"><div><h1 className="text-2xl font-semibold">For you</h1><p className="text-sm text-[var(--color-muted)]">Familiar voices. New perspectives.</p></div><button aria-label="Refresh feed" onClick={()=>void load()}><RefreshCw size={19}/></button></header>
    <section className="rounded-xl border border-[var(--color-border)] p-4 space-y-3"><label htmlFor="thought" className="font-medium">What's on your mind?</label><textarea id="thought" value={body} onChange={e=>setBody(e.target.value)} maxLength={500} rows={3} className="w-full bg-transparent resize-none outline-none" placeholder="Share a thought."/><div className="flex justify-between items-center"><span className="text-sm text-[var(--color-muted)]">{body.length}/500 � Posts are visible to members</span><Button disabled={busy || !uid || !body.trim()} onClick={publish}>{busy?'Posting.':'Post'}</Button></div></section>
    {error && <p role="alert">{error}</p>}
    {!error && !posts.length && <p className="py-12 text-center text-[var(--color-muted)]">No posts yet. Start the conversation.</p>}
    {posts.map(post=><article key={post.id} className="border-b border-[var(--color-border)] py-5 space-y-3"><div className="flex justify-between"><div><span className="font-semibold">{names[post.author_id] || 'Member'}</span><p className="text-xs text-[var(--color-muted)]">{new Date(post.created_at).toLocaleString()}</p></div>{post.author_id!==uid && <button className="text-sm" onClick={()=>void toggle('follow',post.author_id)}>{following.includes(post.author_id)?'Following':'Follow'}</button>}</div><p className="whitespace-pre-wrap break-words">{post.body}</p><button aria-label="Like post" aria-pressed={likes.includes(post.id)} onClick={()=>void toggle('like',post.id)}><Heart size={18} fill={likes.includes(post.id)?'currentColor':'none'}/></button></article>)}
  </main>;
}

