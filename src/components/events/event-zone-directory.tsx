'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarDays, Loader2, MapPin, Plus, RefreshCw, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CreateEventZone } from './create-event-zone';
import { EventZoneJoin } from './event-zone-join';
import { eventStatus, formatEventTime, type EventZone } from '@/lib/events/zones';

export function EventZoneDirectory() {
  const router = useRouter();
  const [zones, setZones] = useState<EventZone[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/nearby/zones', { signal, cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not load event zones.');
      if (!signal?.aborted) {
        setZones(data?.zones ?? []);
        setError('');
      }
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : 'Could not load event zones.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void load(controller.signal); });
    const wake = () => { if (document.visibilityState === 'visible') void load(controller.signal); };
    document.addEventListener('visibilitychange', wake);
    return () => { controller.abort(); document.removeEventListener('visibilitychange', wake); };
  }, [load]);

  return (
    <section aria-label="Event zones" className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
        <div><h2 className="text-xl font-semibold">Event zones</h2><p className="mt-1 text-sm text-[var(--color-muted)]">Find an event, see where it’s happening, and meet other attendees.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" variant="outline" onClick={() => void load()} aria-label="Refresh events"><RefreshCw aria-hidden size={17} /></Button>
          <Button size="lg" onClick={() => setShowCreate(true)}><Plus className="mr-2 h-4 w-4" /> Create event</Button>
        </div>
      </header>
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] p-3 text-sm"><p>{error}</p><Button variant="outline" size="lg" onClick={() => void load()}>Try again</Button></div>}
      {loading ? <p role="status" className="flex items-center gap-2 p-4 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Loading event zones…</p>
        : !zones.length && !error ? <p className="rounded-xl border border-dashed border-[var(--color-border)] p-7 text-center text-sm text-[var(--color-muted)]">No ongoing or upcoming events yet.</p>
          : <div className="grid gap-3 sm:grid-cols-2">
            {zones.map(zone => (
              <article key={zone.id} className="flex min-w-0 flex-col justify-between gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="min-w-0 break-words text-base font-semibold"><Link href={`/dashboard/nearby/zones/${zone.id}`} className="underline-offset-4 hover:underline">{zone.name}</Link></h3>
                    <span className="rounded-full border border-[var(--color-border)] px-2.5 py-0.5 text-xs">{eventStatus(zone)}</span>
                  </div>
                  {zone.description && <p className="line-clamp-3 break-words text-sm text-[var(--color-text-secondary)]">{zone.description}</p>}
                  <ul className="space-y-1.5 text-sm text-[var(--color-muted)]">
                    <li className="flex items-start gap-2"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0" /><span>{formatEventTime(zone.starts_at, zone.ends_at)}</span></li>
                    <li className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /><span>{[zone.venue_name, zone.venue_address].filter(Boolean).join(' · ') || 'Venue not listed'}</span></li>
                    <li className="flex items-center gap-2"><Users className="h-4 w-4 shrink-0" /><span>{zone.member_count} / {zone.capacity} people</span></li>
                  </ul>
                </div>
                <div className="border-t border-[var(--color-border)] pt-3">
                  <EventZoneJoin zone={zone} directory onChange={() => void load()} />
                </div>
              </article>
            ))}
          </div>}
      {showCreate && <CreateEventZone onClose={() => setShowCreate(false)} onCreated={zone => { setShowCreate(false); router.push(`/dashboard/nearby/zones/${zone.id}`); }} />}
    </section>
  );
}
