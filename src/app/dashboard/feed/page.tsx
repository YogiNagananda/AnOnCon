'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { Button } from '@/components/ui/button';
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
  const [reposts,setReposts] = useState<string[]>([]);
  const [replies,setReplies] = useState<Reply[]>([]);
  const [thread,setThread] = useState<string|null>(null);
  const [reply,setReply] = useState('');
  const [saving,setSaving] = useState(false);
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
    const [{data:followers},{data:chats},{data:shares,error:shareError}] = await Promise.all([
      db.from('social_follows').select('follower_id').eq('following_id',user.id),
      db.from('chats').select('participant_1,participant_2').eq('is_active',true).or(`participant_1.eq.${user.id},participant_2.eq.${user.id}`),
      db.from('social_reposts').select('post_id,user_id').order('created_at',{ascending:false}).limit(100),
    ]);
    if(shareError){setError('Apply database migration 00021 to enable replies and reposts.');return;}
    setReposts((shares||[]).filter(x=>x.user_id===user.id).map(x=>x.post_id));
    const familiar = new Set([...ids,...(followers||[]).map(x=>x.follower_id),...(chats||[]).map(x=>x.participant_1===user.id?x.participant_2:x.participant_1)]);
    const shared = new Set((shares||[]).filter(x=>familiar.has(x.user_id)).map(x=>x.post_id));
    const missingShared=[...shared].filter(id=>!rows.some(post=>post.id===id));
    if(missingShared.length){const {data:sharedPosts}=await db.from('social_posts').select('*').in('id',missingShared);rows.push(...((sharedPosts||[]) as Post[]));}
    // Reserve every third slot for discovery rather than ranking strangers out.
    const known = rows.filter(x=>familiar.has(x.author_id)||shared.has(x.id));
    const discovery = rows.filter(x=>!familiar.has(x.author_id)&&!shared.has(x.id));
    for(let i=discovery.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[discovery[i],discovery[j]]=[discovery[j],discovery[i]];}
    const mixed:Post[]=[];
    while(known.length||discovery.length){const source=mixed.length%3===2?discovery:known;const next=source.shift()||known.shift()||discovery.shift();if(next)mixed.push(next);}
    setPosts(mixed);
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
  return <main className="max-w-2xl mx-auto p-4 space-y-5">
    <header className="flex justify-between items-center"><div><h1 className="text-2xl font-semibold">For you</h1><p className="text-sm text-[var(--color-muted)]">Familiar voices. New perspectives.</p></div><button aria-label="Refresh feed" onClick={()=>void load()}><RefreshCw size={19}/></button></header>
    <section className="rounded-xl border border-[var(--color-border)] p-4 space-y-3"><label htmlFor="thought" className="font-medium">What's on your mind?</label><textarea id="thought" value={body} onChange={e=>setBody(e.target.value)} maxLength={500} rows={3} className="w-full bg-transparent resize-none outline-none" placeholder="Share a thought."/><div className="flex justify-between items-center"><span className="text-sm text-[var(--color-muted)]">{body.length}/500 � Posts are visible to members</span><Button disabled={busy || !uid || !body.trim()} onClick={publish}>{busy?'Posting.':'Post'}</Button></div></section>
    {error && <p role="alert">{error}</p>}
    {!error && !posts.length && <p className="py-12 text-center text-[var(--color-muted)]">No posts yet. Start the conversation.</p>}
    {posts.map(post=><article key={post.id} className="border-b border-[var(--color-border)] py-5 space-y-3">
      <div className="flex justify-between"><div><span className="font-semibold">{names[post.author_id] || 'Member'}</span><p className="text-xs text-[var(--color-muted)]">{new Date(post.created_at).toLocaleString()}</p></div>{post.author_id!==uid && <button className="text-sm" onClick={()=>void toggle('follow',post.author_id)}>{following.includes(post.author_id)?'Following':'Follow'}</button>}</div>
      <p className="whitespace-pre-wrap break-words">{post.body}</p>
      <div className="flex gap-6 text-sm">
        <button className="flex gap-2 items-center min-h-11" aria-label="Like post" aria-pressed={likes.includes(post.id)} onClick={()=>void toggle('like',post.id)}><Heart size={18} fill={likes.includes(post.id)?'currentColor':'none'}/>Like</button>
        <button className="flex gap-2 items-center min-h-11" aria-expanded={thread===post.id} onClick={()=>thread===post.id?setThread(null):void openThread(post.id)}><MessageCircle size={18}/>Reply</button>
        <button disabled={saving} className="flex gap-2 items-center min-h-11" aria-pressed={reposts.includes(post.id)} onClick={()=>void repost(post.id)}><Repeat2 size={18}/>{reposts.includes(post.id)?'Reposted':'Repost'}</button>
      </div>
      {thread===post.id && <section aria-label="Replies" className="border-l border-[var(--color-border)] pl-4 space-y-4">
        {replies.map(item=><div key={item.id}><p className="text-sm font-medium">{names[item.author_id]||'Member'}</p><p className="whitespace-pre-wrap break-words text-sm">{item.body}</p></div>)}
        {!replies.length && <p className="text-sm text-[var(--color-muted)]">Start the replies.</p>}
        <label className="block text-sm" htmlFor={`reply-${post.id}`}>Your reply</label><textarea id={`reply-${post.id}`} value={reply} onChange={e=>setReply(e.target.value)} maxLength={500} rows={2} className="w-full bg-transparent border border-[var(--color-border)] rounded-lg p-3"/>
        <Button disabled={saving||!reply.trim()} onClick={()=>void sendReply()}>Send reply</Button>
      </section>}
    </article>)}
  </main>;
}

