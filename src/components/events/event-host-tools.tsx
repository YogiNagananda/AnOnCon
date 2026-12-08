'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Copy, QrCode, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { eventInviteUrl, type EventZone } from '@/lib/events/zones';

export function EventInvite({ zone }: { zone: EventZone }) {
  const [qrImage, setQrImage] = useState<{ url: string; src: string } | null>(null);
  const [shareError, setShareError] = useState('');
  const [copied, setCopied] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);
  const token = zone.invite_token;

  // This section only renders after the client fetches host-only event details.
  const url = token && typeof window !== 'undefined' ? eventInviteUrl(window.location.origin, zone.id, token) : '';
  const shareSupported = !!url && typeof navigator.share === 'function';
  const qr = qrImage?.url === url ? qrImage.src : '';

  async function copy() {
    setShareError('');
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      linkRef.current?.select();
      setShareError('Copy was blocked. The link is selected so you can copy it manually.');
    }
  }

  async function share() {
    setShareError('');
    try {
      await navigator.share({ url, title: zone.name });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setShareError('Could not open sharing. Use Copy invite link instead.');
    }
  }

  async function showQr() {
    setShareError('');
    try {
      const { toDataURL } = await import('qrcode');
      setQrImage({ url, src: await toDataURL(url, { width: 300, margin: 3, errorCorrectionLevel: 'M' }) });
    } catch {
      setShareError('Could not generate a QR code. The invite link still works.');
    }
  }

  if (!token || !url) return null;
  return (
    <section aria-label="Share event invite" className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <h2 className="text-base font-semibold">Invite guests</h2>
      <p className="text-sm text-[var(--color-muted)]">Anyone with this link can join without a passkey or approval if space is available. Share it privately.</p>
      <input ref={linkRef} aria-label="Private invite link" readOnly value={url} className="w-full truncate rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 text-sm" />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="lg" onClick={() => void copy()}><Copy className="mr-1.5 h-4 w-4" />{copied ? 'Link copied' : 'Copy invite link'}</Button>
        {shareSupported && <Button type="button" variant="outline" size="lg" onClick={() => void share()}><Share2 className="mr-1.5 h-4 w-4" />Share invite</Button>}
        <Button type="button" variant="outline" size="lg" aria-expanded={!!qr} onClick={() => qr ? setQrImage(null) : void showQr()}><QrCode className="mr-1.5 h-4 w-4" />{qr ? 'Hide QR code' : 'Show QR code'}</Button>
      </div>
      {qr && <Image width={300} height={300} src={qr} alt="Scan to open this event’s private invite link" unoptimized className="block max-w-full rounded-md border border-[var(--color-border)] bg-white" />}
      {shareError && <p role="alert" className="text-sm">{shareError}</p>}
    </section>
  );
}

type JoinRequest = { id: string; user_id: string; display_name: string | null; created_at: string; status: 'pending' };

export function EventJoinRequests({ zoneId, onChanged }: { zoneId: string; onChanged(): void }) {
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  const api = `/api/nearby/zones/${encodeURIComponent(zoneId)}/requests`;

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(api, { signal, cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not load join requests.');
      if (!signal?.aborted) {
        setRequests(data?.requests ?? []);
        setError('');
      }
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : 'Could not load join requests.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void load(controller.signal); });
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !lock.current) void load(controller.signal);
    }, 20_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [load]);

  async function decide(requestId: string, action: 'approve' | 'reject') {
    if (lock.current) return;
    lock.current = true;
    setBusyId(requestId);
    setError('');
    try {
      const res = await fetch(api, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: requestId, action }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not update the request.');
      setRequests(previous => previous.filter(request => request.id !== requestId));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the request.');
    } finally {
      lock.current = false;
      setBusyId('');
    }
  }

  return (
    <section aria-label="Join requests" className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Join requests</h2>
        <Button size="lg" variant="ghost" disabled={!!busyId} onClick={() => void load()}>Refresh requests</Button>
      </header>
      {error && <p role="alert" className="text-sm">{error}</p>}
      {loading ? <p role="status" className="text-sm">Loading join requests…</p> : !requests.length && !error
        ? <p className="text-sm text-[var(--color-muted)]">No pending requests.</p> : (
          <ul className="divide-y divide-[var(--color-border)]">
            {requests.map(request => (
              <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="text-sm font-medium">{request.display_name || 'Anonymous member'}</span>
                <div className="flex flex-wrap gap-2">
                  <Button size="lg" variant="outline" disabled={!!busyId} onClick={() => void decide(request.id, 'reject')}>Decline</Button>
                  <Button size="lg" disabled={!!busyId} onClick={() => void decide(request.id, 'approve')}>Approve</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
