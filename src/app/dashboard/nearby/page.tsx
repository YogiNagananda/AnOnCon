'use client';

import { avatarGlyph } from '@/lib/avatars';
import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { SendRequestModal } from '@/components/requests/send-request-modal';
import { EventZoneDirectory } from '@/components/events/event-zone-directory';
import {
  MapPin,
  RefreshCw,
  Users,
  Clock,
  Loader2,
  EyeOff,
  Radio,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BrowserLocationError,
  getBrowserLocation,
  getBrowserLocationContext,
  type BrowserLocation,
  type LocationIssue,
} from '@/lib/location/browser-geolocation';
import {
  DEFAULT_NEARBY_RADIUS, formatNearbyRadius, NEARBY_RADII, parseNearbyRadius,
  type NearbyDistanceBand, type NearbyRadius,
} from '@/lib/location/nearby-range';
import { startNearbyRefreshLoop } from '@/lib/location/nearby-refresh';

interface NearbyUser {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  age_range: string;
  gender: string | null;
  bio: string | null;
  interests: string[] | null;
  languages: string[] | null;
  distance_band: NearbyDistanceBand;
  last_seen_at: string;
}

export default function NearbyPage() {
  const requestedTab = useSearchParams().get('tab');
  const [selectedTab, setActiveTab] = useState<'nearby' | 'zones' | null>(null);
  const activeTab = selectedTab ?? (requestedTab === 'zones' ? 'zones' : 'nearby');

  // Nearby Mode State
  const [isNearbyActive, setIsNearbyActive] = useState(false);
  const [radiusPref, setRadiusPref] = useState<NearbyRadius>(DEFAULT_NEARBY_RADIUS);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [checkingPresence, setCheckingPresence] = useState(true);
  const [searchFailed, setSearchFailed] = useState(false);
  const [nearbyUsers, setNearbyUsers] = useState<NearbyUser[]>([]);
  const [loadingNearby, setLoadingNearby] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationIssue, setLocationIssue] = useState<LocationIssue | null>(null);
  const [savingPresence, setSavingPresence] = useState(false);
  const userChangedPresence = useRef(false);
  const nearbyRequest = useRef<AbortController | null>(null);
  const isNearbyViewActive = useRef(false);
  const [targetUser, setTargetUser] = useState<NearbyUser | null>(null);

  // Reuse the active, fuzzed server-side location. A page load never calls GPS.
  useEffect(() => {
    const controller = new AbortController();
    async function checkStatus() {
      try {
        const res = await fetch('/api/nearby/presence', { signal: controller.signal, cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (!data.is_active || controller.signal.aborted || userChangedPresence.current) return;
        setIsNearbyActive(true);
        setRadiusPref(parseNearbyRadius(data.radius_preference) ?? DEFAULT_NEARBY_RADIUS);
      } catch {
        // The user can still enable Nearby directly if a presence check fails.
      } finally {
        if (!controller.signal.aborted) setCheckingPresence(false);
      }
    }
    void checkStatus();
    return () => controller.abort();
  }, []);

  async function savePresence(coords: BrowserLocation, radius: NearbyRadius) {
    const res = await fetch('/api/nearby/presence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        latitude: coords.lat,
        longitude: coords.lon,
        radius_preference: radius,
        is_active: true,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || 'Could not update Nearby. Try again.');
    }
  }

  async function handleEnableNearby() {
    if (checkingPresence || locating || savingPresence) return;
    userChangedPresence.current = true;
    setLocating(true);
    setLocationIssue(null);
    try {
      const shortRange = radiusPref <= 250;
      const coords = await getBrowserLocation(getBrowserLocationContext(), shortRange, shortRange ? radiusPref / 2 : undefined);
      await savePresence(coords, radiusPref);
      setLocationAccuracy(coords.accuracy);
      setIsNearbyActive(true);
      if (isNearbyActive) {
        toast.success('Location updated');
        void fetchNearbyUsers();
      } else toast.success('Nearby is on');
    } catch (error) {
      if (error instanceof BrowserLocationError) {
        setLocationIssue(error.issue);
      } else toast.error(error instanceof Error ? error.message : 'Could not turn on Nearby');
    } finally {
      setLocating(false);
    }
  }

  async function handleDisableNearby() {
    if (locating || savingPresence) return;
    userChangedPresence.current = true;
    setSavingPresence(true);
    try {
      const res = await fetch('/api/nearby/presence', { method: 'DELETE' });
      if (!res.ok) throw new Error();
      nearbyRequest.current?.abort();
      setIsNearbyActive(false);
      setLocationAccuracy(null);
      setSearchFailed(false);
      setLocationIssue(null);
      setLoadingNearby(false);
      setNearbyUsers([]);
      toast.info('Nearby presence cleared');
    } catch {
      toast.error('Could not turn off Nearby. Try again.');
    } finally {
      setSavingPresence(false);
    }
  }

  async function handleRadiusChange(newRadius: NearbyRadius) {
    if (locating || savingPresence || radiusPref === newRadius) return;
    if (!isNearbyActive) {
      setRadiusPref(newRadius);
      return;
    }

    userChangedPresence.current = true;
    setSavingPresence(true);
    try {
      const res = await fetch('/api/nearby/presence', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ radius_preference: newRadius }),
      });
      if (res.status === 409) {
        nearbyRequest.current?.abort();
        setIsNearbyActive(false);
        setLocationAccuracy(null);
        setNearbyUsers([]);
        setLoadingNearby(false);
        setRadiusPref(newRadius);
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'Could not change search radius');
      }
      setRadiusPref(newRadius);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not change search radius');
    } finally {
      setSavingPresence(false);
    }
  }

  const fetchNearbyUsers = useCallback(async () => {
    if (!isNearbyViewActive.current || document.visibilityState !== 'visible' || !navigator.onLine) return;
    nearbyRequest.current?.abort();
    const controller = new AbortController();
    nearbyRequest.current = controller;
    setLoadingNearby(true);
    try {
      const res = await fetch(`/api/nearby?radius=${radiusPref}`, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (controller.signal.aborted) return;
      setSearchFailed(false);
      if (data.nearby_active === false) {
        setIsNearbyActive(false);
        setLocationAccuracy(null);
      }
      setNearbyUsers(data.users || []);
    } catch {
      if (!controller.signal.aborted) {
        setSearchFailed(true);
        setNearbyUsers([]);
      }
    } finally {
      if (!controller.signal.aborted) setLoadingNearby(false);
    }
  }, [radiusPref]);

  useEffect(() => {
    if (!isNearbyActive || activeTab !== 'nearby') return;
    isNearbyViewActive.current = true;
    const stop = startNearbyRefreshLoop({
      availability: {
        canRefresh: () => document.visibilityState === 'visible' && navigator.onLine,
        subscribe(listener) {
          document.addEventListener('visibilitychange', listener);
          window.addEventListener('online', listener);
          window.addEventListener('offline', listener);
          return () => {
            document.removeEventListener('visibilitychange', listener);
            window.removeEventListener('online', listener);
            window.removeEventListener('offline', listener);
          };
        },
      },
      refresh: () => { void fetchNearbyUsers(); },
      pause: () => nearbyRequest.current?.abort(),
    });
    return () => {
      isNearbyViewActive.current = false;
      stop();
    };
  }, [activeTab, isNearbyActive, fetchNearbyUsers]);


  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6 antialiased selection:bg-[var(--color-primary)] selection:text-[var(--color-primary-foreground)]">
      {/* Top Header & Tab Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--color-border)] pb-5">
        <div>
          <div className="flex items-center gap-2 font-sans text-xs text-[var(--color-primary)] normal-case tracking-normal mb-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-primary)]" />
            <span>Nearby is optional</span>
          </div>
          <h1 className="text-xl font-medium tracking-tight text-[var(--color-text)]">
            Nearby & events
          </h1>
          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            Find people around you or join an event. Location is shared as approximate distance bands.
          </p>
          <Link href="/dashboard/discover" className="text-sm underline">Discover globally - no location needed</Link>
        </div>

        <div className="inline-flex items-center self-start sm:self-auto p-1 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] font-sans text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('nearby')}
            className={`px-3 py-1.5 rounded-md transition-colors ${
              activeTab === 'nearby'
                ? 'bg-[var(--color-surface)] text-[var(--color-text)] font-medium shadow-sm border border-[var(--color-border)]'
                : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            Nearby Mode
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('zones')}
            className={`px-3 py-1.5 rounded-md transition-colors ${
              activeTab === 'zones'
                ? 'bg-[var(--color-surface)] text-[var(--color-text)] font-medium shadow-sm border border-[var(--color-border)]'
                : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            Event Zones
          </button>
        </div>
      </div>

      {/* ���������������� TAB 1: NEARBY MODE ���������������� */}
      {activeTab === 'nearby' && (
        <div className="space-y-6">
          {!isNearbyActive ? (
            /* Opt-in Screen when Nearby Mode is OFF */
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8 space-y-6 shadow-sm">
              <div className="space-y-1">
                <span className="font-sans text-xs text-[var(--color-primary)] normal-case">
                  You control when you're visible
                </span>
                <h2 className="text-lg font-medium text-[var(--color-text)]">
                  See who's nearby
                </h2>
                <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed max-w-xl">
                  Nearby uses your location to find other members. The server converts coordinates to an approximate grid, and other members see a distance band. Never share your address, contact details, or payment information with strangers.
                </p>
              </div>

              {/* 3 Privacy Pillar Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] space-y-1.5">
                  <div className="flex items-center gap-1.5 font-sans text-xs text-[var(--color-primary)] font-medium">
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Approximate location</span>
                  </div>
                  <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                    Locations are rounded to a grid of roughly 110 metres. This reduces precision but does not guarantee that your location cannot be inferred.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] space-y-1.5">
                  <div className="flex items-center gap-1.5 font-sans text-xs text-emerald-500 font-medium">
                    <Radio className="h-3.5 w-3.5" />
                    <span>Distance bands</span>
                  </div>
                  <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                    Users only see approximate distances, such as &ldquo;within 500 m&rdquo; or &ldquo;within 10 km&rdquo;.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] space-y-1.5">
                  <div className="flex items-center gap-1.5 font-sans text-xs text-amber-500 font-medium">
                    <Clock className="h-3.5 w-3.5" />
                    <span>30-minute visibility</span>
                  </div>
                  <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                    You stop appearing in Nearby 30 minutes after sharing or updating your location.
                  </p>
                </div>
              </div>

              <div className="pt-2 space-y-3">
                {locationIssue && <LocationHelp issue={locationIssue} />}
                <Button
                  onClick={handleEnableNearby}
                  disabled={checkingPresence || locating || savingPresence}
                  aria-busy={checkingPresence || locating}
                  className="font-sans text-xs px-6 py-2"
                >
                  {checkingPresence ? 'Checking Nearby…' : locating ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      Getting your location…
                    </>
                  ) : locationIssue ? 'Try location again' : 'Use my location'}
                </Button>
              </div>
            </div>
          ) : (
            /* Active Nearby Mode Dashboard */
            <div className="space-y-4">
              {/* Active Control Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] gap-4 shadow-sm font-sans">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-emerald-500">
                    <Radio className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-semibold text-[var(--color-text)] normal-case tracking-normal">
                        Nearby is on
                      </h3>
                      <span className="px-1.5 py-0.2 rounded text-xs bg-emerald-500/15 border border-emerald-500/30 text-emerald-500">
                        Presence expires after 30 minutes
                      </span>
                    </div>
                    <p className="text-xs text-[var(--color-muted)] mt-0.5">
                      Results recheck once after 6 seconds, then every 30 seconds while Nearby is open.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 self-end sm:self-auto">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => fetchNearbyUsers()}
                    disabled={loadingNearby || locating || savingPresence}
                    className="text-xs font-sans h-8"
                    title="Refresh vicinity"
                  >
                    <RefreshCw className={`h-3 w-3 mr-1.5 ${loadingNearby ? 'animate-spin' : ''}`} />
                    Refresh
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleEnableNearby}
                    disabled={locating || savingPresence}
                    className="text-xs font-sans h-8"
                  >
                    {locating ? 'Updating location…' : 'Update location'}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={handleDisableNearby}
                    disabled={locating || savingPresence}
                    className="text-xs font-sans h-8"
                  >
                    Turn Off
                  </Button>
                </div>
              </div>

              {locationIssue && <LocationHelp issue={locationIssue} />}
              {locationAccuracy !== null && locationAccuracy > radiusPref && (
                <p className="text-xs text-[var(--color-muted)]">
                  Your device’s location reading was less precise than this search radius. Enable precise location for the browser, then tap Update location, or try 1 km.
                </p>
              )}

              {/* Radius Preference Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] font-sans text-xs">
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  <span className="normal-case tracking-normal text-[var(--color-muted)]">
                    Search radius
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Search radius">
                  {NEARBY_RADII.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => handleRadiusChange(r)}
                      aria-pressed={radiusPref === r}
                      disabled={locating || savingPresence}
                      className={`px-3 py-1 rounded text-xs transition-colors ${
                        radiusPref === r
                          ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] font-medium shadow-sm'
                          : 'bg-[var(--color-surface-raised)] text-[var(--color-muted)] hover:text-[var(--color-text)] border border-[var(--color-border)]'
                      }`}
                    >
                      {formatNearbyRadius(r)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Nearby Users List */}
              {searchFailed && !loadingNearby ? (
                <p role="alert" className="rounded-xl border border-[var(--color-border)] p-4 text-sm">Could not load Nearby results. Tap Refresh to try again.</p>
              ) : loadingNearby && nearbyUsers.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 font-sans text-xs text-[var(--color-muted)]">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary)] mb-2" />
                  <p>Looking for people nearby…</p>
                </div>
              ) : nearbyUsers.length === 0 ? (
                <div className="text-center py-16 rounded-xl border border-dashed border-[var(--color-border)] p-6 space-y-2 font-sans text-[var(--color-muted)]">
                  <Users className="h-8 w-8 mx-auto opacity-40" />
                  <p className="text-xs normal-case tracking-normal">
                    No approximate matches within {formatNearbyRadius(radiusPref)}.
                  </p>
                  <p className="text-xs text-[var(--color-muted)]">
                    {radiusPref <= 250
                      ? 'Location estimates can miss very close devices. Try Update location on both devices or select 1 km.'
                      : radiusPref < 10000 ? 'Try a wider radius or check back later.' : 'Check back later or use Discover to meet people farther away.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {nearbyUsers.map((u) => {
                    const avatar = avatarGlyph(u.avatar_url);

                    return (
                      <div
                        key={u.user_id}
                        className="p-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-[var(--color-border)]/90 transition-colors space-y-3 shadow-sm flex flex-col justify-between"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border)] flex items-center justify-center text-xl shrink-0 select-none">
                                {avatar}
                              </div>
                              <div className="min-w-0">
                                <h3 className="font-semibold text-sm text-[var(--color-text)] truncate">
                                  {u.display_name}
                                </h3>
                                <p className="text-xs font-sans text-[var(--color-muted)]">
                                  {u.age_range} {u.gender ? `// ${u.gender}` : ''}
                                </p>
                              </div>
                            </div>

                            {/* Distance Band Pill */}
                            <span className="shrink-0 px-2 py-0.5 rounded font-sans text-xs bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 font-medium">
                              {u.distance_band}
                            </span>
                          </div>

                          {u.bio && (
                            <p className="text-xs text-[var(--color-text-secondary)] line-clamp-2 leading-relaxed font-sans">
                              {u.bio}
                            </p>
                          )}

                          {u.interests && u.interests.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {u.interests.slice(0, 4).map((tag) => (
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

                        <div className="pt-2 border-t border-[var(--color-border)] flex justify-end">
                          <Button
                            size="sm"
                            onClick={() => setTargetUser(u)}
                            className="font-sans text-xs h-7 px-3"
                          >
                            <UserPlus className="h-3 w-3 mr-1" /> Connect
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ���������������� TAB 2: EVENT ZONES ���������������� */}
      {activeTab === 'zones' && <EventZoneDirectory />}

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

function LocationHelp({ issue }: { issue: LocationIssue }) {
  const help: Record<LocationIssue, { title: string; details: string }> = {
    denied: {
      title: 'Location access is blocked',
      details: 'In Android Chrome, tap the icon beside the address bar → Permissions → Location → Allow. Also turn on phone Location and allow location for Chrome in Android Settings → Apps → Chrome → Permissions. Then come back and try again.',
    },
    timeout: {
      title: 'Getting a location took too long',
      details: 'Check that your phone’s Location is on. Try again near a window or outdoors.',
    },
    unavailable: {
      title: 'Your device couldn’t find its location',
      details: 'Turn on Location in your phone settings, check the connection, and try again.',
    },
    policy: {
      title: 'This view doesn’t allow location',
      details: 'Open Anon Connect directly in Chrome or another browser, not inside another app or an embedded preview.',
    },
    insecure: {
      title: 'Location requires a secure page',
      details: 'Open the HTTPS address for Anon Connect and try again.',
    },
    unsupported: {
      title: 'This browser doesn’t support location here',
      details: 'Open Anon Connect directly in a current browser such as Chrome.',
    },
  };
  const { title, details } = help[issue];
  return (
    <div role="alert" className="rounded-lg border border-amber-500/40 p-3 text-sm space-y-1">
      <p className="font-semibold">{title}</p>
      <p>{details}</p>
      <Link href="/dashboard/discover" className="inline-block underline">Discover globally instead</Link>
    </div>
  );
}
