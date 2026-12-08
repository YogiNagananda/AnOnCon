'use client';

import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { eventStatus, submitEventJoin, type EventZone } from '@/lib/events/zones';

export function EventZoneJoin({ zone, onChange, directory = false }: { zone: EventZone; onChange(): void; directory?: boolean }) {
  const router = useRouter();
  const [showPasskey, setShowPasskey] = useState(false);
  const [passkey, setPasskey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requested, setRequested] = useState(false);
  const lock = useRef(false);
  const detail = `/dashboard/nearby/zones/${encodeURIComponent(zone.id)}`;

  async function join(event?: FormEvent) {
    event?.preventDefault();
    if (lock.current) return;
    if (zone.has_passkey && !showPasskey) {
      setShowPasskey(true);
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await submitEventJoin(zone.id, { passkey: passkey.trim() || undefined });
      setPasskey('');
      setShowPasskey(false);
      if (result === 'joined' && directory) router.push(detail);
      else {
        setRequested(result === 'requested');
        onChange();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join the event. Try again.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (zone.is_organizer || zone.is_joined) {
    return directory ? <Link href={detail} className="inline-flex min-h-11 items-center rounded-md border border-[var(--color-border)] px-3 text-sm font-medium">View event</Link> : null;
  }

  if (zone.request_status === 'pending' || (requested && zone.request_status !== 'rejected')) return <p role="status" className="text-sm text-[var(--color-muted)]">Request pending</p>;
  if (zone.request_status === 'rejected') return <p role="status" className="text-sm text-[var(--color-muted)]">Request declined</p>;
  if (eventStatus(zone) === 'Closed') return <p role="status" className="text-sm text-[var(--color-muted)]">This event is closed.</p>;
  if (zone.member_count >= zone.capacity) return <p role="status" className="text-sm text-[var(--color-muted)]">Event full</p>;
  const action = zone.join_mode === 'approval' && zone.request_status !== 'approved' ? 'Request to join' : 'Join event';
  return (
    <div className="space-y-2">
      {showPasskey ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={join}>
          <div className="min-w-36 flex-1"><Input label="Event passkey" autoFocus autoComplete="off" type="password" maxLength={64} value={passkey} onChange={event => setPasskey(event.target.value)} className="min-h-11 text-base" /></div>
          <Button size="lg" type="submit" isLoading={busy} disabled={!passkey.trim()}>{action}</Button>
          <Button size="lg" type="button" variant="ghost" disabled={busy} onClick={() => { setShowPasskey(false); setError(''); setPasskey(''); }}>Cancel</Button>
        </form>
      ) : <Button size="lg" type="button" onClick={() => void join()} isLoading={busy}>{action}</Button>}
      {error && <p role="alert" className="text-sm">{error}</p>}
    </div>
  );
}
