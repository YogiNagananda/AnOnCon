'use client';

import { avatarGlyph } from '@/lib/avatars';
import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { EventZoneJoin } from '@/components/events/event-zone-join';
import { EventInvite, EventJoinRequests } from '@/components/events/event-host-tools';
import { EVENT_DIRECTORY_URL, eventStatus, formatEventTime, venueMapUrl, type EventZone } from '@/lib/events/zones';
import { SendRequestModal } from '@/components/requests/send-request-modal';
import {
  ArrowLeft,
  Users,
  MapPin,
  Clock,
  ShieldAlert,
  UserMinus,
  LogOut,
  Loader2,
  MoreVertical,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';

interface ZoneMember {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  age_range: string;
  gender: string | null;
  bio: string | null;
  interests: string[] | null;
  is_banned: boolean;
  joined_at: string;
}

export default function EventZoneDetailPage() {
  const params = useParams();
  const zoneId = params.id as string;
  const router = useRouter();

  const [zone, setZone] = useState<EventZone | null>(null);
  const [members, setMembers] = useState<ZoneMember[]>([]);
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [isMember, setIsMember] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [targetUser, setTargetUser] = useState<ZoneMember | null>(null);
  const [selectedMember, setSelectedMember] = useState<ZoneMember | null>(null);

  const loadZone = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/nearby/zones/${zoneId}`, { signal, cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.zone) throw new Error(data?.error || 'Could not load the event.');
      if (signal?.aborted) return;
      setZone({
        ...data.zone,
        is_organizer: data.is_organizer ?? data.zone.is_organizer,
        is_joined: data.is_member ?? data.zone.is_joined,
      });
      setMembers(data.members ?? []);
      setIsOrganizer(!!(data.is_organizer ?? data.zone.is_organizer));
      setIsMember(!!(data.is_member ?? data.zone.is_joined));
      setLoadError('');
    } catch (err) {
      if (!signal?.aborted) setLoadError(err instanceof Error ? err.message : 'Could not load the event.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [zoneId]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void loadZone(controller.signal); });
    const refresher = () => {
      if (document.visibilityState === 'visible') void loadZone(controller.signal);
    };
    const interval = window.setInterval(refresher, 20_000);
    document.addEventListener('visibilitychange', refresher);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresher);
    };
  }, [loadZone]);

  async function handleLeaveZone() {
    if (!confirm('Leave this event zone?')) return;
    try {
      const res = await fetch(`/api/nearby/zones/${zoneId}/leave`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to leave zone');
        return;
      }
      toast.info('Left event zone');
      router.push(EVENT_DIRECTORY_URL);
    } catch {
      toast.error('Error leaving zone');
    }
  }

  async function handleCloseZone() {
    if (!confirm('Close this event zone?')) return;
    try {
      const res = await fetch(`/api/nearby/zones/${zoneId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to close zone');
        return;
      }
      toast.success('Event closed');
      router.push(EVENT_DIRECTORY_URL);
    } catch {
      toast.error('Error closing zone');
    }
  }

  async function handleModerate(action: 'remove' | 'ban', userId: string) {
    try {
      const res = await fetch(`/api/nearby/zones/${zoneId}/members`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_user_id: userId, action }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Action failed');
        return;
      }
      toast.success(`User ${action === 'ban' ? 'banned' : 'removed'}`);
      setSelectedMember(null);
      loadZone();
    } catch {
      toast.error('Moderation action failed');
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] font-sans text-xs text-[var(--color-muted)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary)] mb-2" />
        <p>Loading event…</p>
      </div>
    );
  }

  if (!zone) return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <Link href={EVENT_DIRECTORY_URL} className="inline-flex min-h-11 items-center gap-2 text-sm underline"><ArrowLeft className="h-4 w-4" /> Event zones</Link>
      <p role="alert" className="rounded-xl border border-[var(--color-border)] p-4">{loadError || 'Event not available.'}</p>
      <Button size="lg" variant="outline" onClick={() => void loadZone()}>Try again</Button>
    </div>
  );

  const status = eventStatus(zone);
  const map = venueMapUrl(zone);
  const venue = [zone.venue_name, zone.venue_address].filter(Boolean).join(' · ') || 'Venue not listed';

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <Link href={EVENT_DIRECTORY_URL} className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium hover:underline"><ArrowLeft className="h-4 w-4" /> Event zones</Link>
      <header className="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words text-2xl font-semibold">{zone.name}</h1>
              <span className="rounded-full border border-[var(--color-border)] px-2.5 py-0.5 text-xs">{status}</span>
            </div>
            {zone.description && <p className="break-words text-sm leading-relaxed text-[var(--color-text-secondary)]">{zone.description}</p>}
          </div>
          {isOrganizer && status !== 'Closed' ? <Button size="lg" variant="destructive" onClick={() => void handleCloseZone()}>Close event</Button>
            : isMember && !isOrganizer ? <Button size="lg" variant="ghost" onClick={() => void handleLeaveZone()}><LogOut className="mr-1.5 h-4 w-4" /> Leave event</Button> : null}
        </div>
        <ul className="space-y-2 border-t border-[var(--color-border)] pt-3 text-sm text-[var(--color-muted)]">
          <li className="flex items-start gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0" /><span>{formatEventTime(zone.starts_at, zone.ends_at)}</span></li>
          <li className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /><span>{venue}{map && <> · <a href={map} target="_blank" rel="noopener noreferrer" className="underline">Open venue map</a></>}</span></li>
          <li className="flex items-start gap-2"><Users className="mt-0.5 h-4 w-4 shrink-0" /><span>{zone.member_count} / {zone.capacity} people{zone.radius_meters > 0 ? ` · ${zone.radius_meters >= 1000 ? `${zone.radius_meters / 1000} km` : `${zone.radius_meters} m`} geofence` : ''}</span></li>
        </ul>
        {!isOrganizer && !isMember && <EventZoneJoin zone={zone} onChange={() => void loadZone()} />}
        {loadError && <p role="alert" className="text-sm">{loadError}</p>}
      </header>

      {isOrganizer && status !== 'Closed' && <EventInvite zone={zone} />}
      {isOrganizer && zone.join_mode === 'approval' && status !== 'Closed' && <EventJoinRequests zoneId={zone.id} onChanged={() => void loadZone()} />}

      {/* "Who's Here" List */}
      {(isMember || isOrganizer) && <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">
            Attendees ({members.length})
          </h2>
          <span className="text-xs text-[var(--color-muted)]">
            Auto-refreshing 20s
          </span>
        </div>

        {members.length === 0 ? (
          <div className="text-center py-16 rounded-xl border border-dashed border-[var(--color-border)] p-6 space-y-2 font-sans text-[var(--color-muted)]">
            <Users className="h-8 w-8 mx-auto opacity-40" />
            <p className="text-sm">No other attendees yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {members.map((m) => {
              const avatar = avatarGlyph(m.avatar_url);

              return (
                <div
                  key={m.user_id}
                  className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-[var(--color-border)]/90 transition-colors space-y-3 shadow-sm flex flex-col justify-between group"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-xl shrink-0 select-none">
                          {avatar}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="font-semibold text-sm text-[var(--color-text)] truncate">
                              {m.display_name}
                            </h3>
                            {m.user_id === zone.organizer_id && (
                              <span className="px-1.5 py-0.2 rounded font-sans text-xs bg-[var(--color-primary)]/15 text-[var(--color-primary)] border border-[var(--color-primary)]/30 font-semibold normal-case">
                                Host
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-sans text-[var(--color-muted)]">
                            {m.age_range} {m.gender ? `// ${m.gender}` : ''}
                          </p>
                        </div>
                      </div>

                      {isOrganizer && m.user_id !== zone.organizer_id && (
                        <button
                          type="button"
                          onClick={() => setSelectedMember(m)}
                          className="p-1 rounded text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-raised)] transition-colors"
                          title="Moderate member"
                          aria-label="Moderate"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {m.bio && (
                      <p className="text-xs text-[var(--color-text-secondary)] line-clamp-2 leading-relaxed font-sans">
                        {m.bio}
                      </p>
                    )}

                    {m.interests && m.interests.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {m.interests.slice(0, 4).map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded font-sans text-xs bg-[var(--color-surface-raised)] border border-[var(--color-border)] text-[var(--color-text-secondary)]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[var(--color-border)] flex justify-end font-sans">
                    <Button
                      size="sm"
                      onClick={() => setTargetUser(m)}
                      className="text-xs h-7 px-3 font-sans"
                    >
                      <UserPlus className="h-3 w-3 mr-1" /> Connect
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>}

      {/* Organizer Moderation Modal */}
      {selectedMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-xs rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] p-5 shadow-2xl space-y-3 font-sans text-xs">
            <h3 className="font-semibold text-xs text-[var(--color-text)] normal-case tracking-normal">
              Moderate: {selectedMember.display_name}
            </h3>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => handleModerate('remove', selectedMember.user_id)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded bg-[var(--color-surface-raised)] hover:bg-[var(--color-border)] text-amber-500 transition-colors"
              >
                <UserMinus className="h-3.5 w-3.5" />
                <span>Remove from Zone</span>
              </button>
              <button
                type="button"
                onClick={() => handleModerate('ban', selectedMember.user_id)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded bg-[var(--color-surface-raised)] hover:bg-red-500/10 text-red-500 transition-colors"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Ban from Zone</span>
              </button>
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedMember(null)}
              className="w-full text-xs font-sans"
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {/* Send Connection Request Modal */}
      {targetUser && (
        <SendRequestModal
          isOpen={Boolean(targetUser)}
          onClose={() => setTargetUser(null)}
          targetUser={{
            id: targetUser.user_id,
            display_name: targetUser.display_name,
            avatar_url: targetUser.avatar_url,
          }}
        />
      )}
    </div>
  );
}

