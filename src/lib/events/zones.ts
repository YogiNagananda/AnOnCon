export type ZoneJoinMode = 'open' | 'approval';
export type ZoneRequestStatus = 'pending' | 'approved' | 'rejected' | null;
export type ZoneResult = 'joined' | 'requested';

export interface EventZone {
  id: string;
  name: string;
  description: string | null;
  venue_name: string | null;
  venue_address: string | null;
  latitude?: number | null;
  longitude?: number | null;
  radius_meters: number;
  capacity: number;
  member_count: number;
  is_joined: boolean;
  is_organizer: boolean;
  is_active?: boolean;
  organizer_id?: string;
  starts_at: string | null;
  ends_at: string | null;
  join_mode: ZoneJoinMode;
  has_passkey: boolean;
  request_status: ZoneRequestStatus;
  invite_token?: string | null;
}

export const EVENT_DIRECTORY_URL = '/dashboard/nearby?tab=zones';

export function eventInviteUrl(origin: string, id: string, token: string) {
  return new URL(`/nearby/invite/${encodeURIComponent(id)}#code=${encodeURIComponent(token)}`, origin).toString();
}

function coordinate(value: string, limit: number): number | null {
  const clean = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(clean)) return null;
  const number = Number(clean);
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

export function parseEventPin(latitude: string, longitude: string) {
  const lat = coordinate(latitude, 90);
  const lon = coordinate(longitude, 180);
  return lat === null || lon === null ? null : { latitude: lat, longitude: lon };
}

export function parsePastedEventPin(value: string) {
  const pieces = value.trim().split(/\s*[,;]\s*|\s+/);
  return pieces.length === 2 ? parseEventPin(pieces[0], pieces[1]) : null;
}

export function formatLocalTimeInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function eventSchedule(start: string, end: string) {
  if (!start || !end) return null;
  const a = Date.parse(start), b = Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  return { starts_at: new Date(a).toISOString(), ends_at: new Date(b).toISOString() };
}

export function eventStatus(zone: Pick<EventZone, 'is_active' | 'starts_at' | 'ends_at'>, now = Date.now()) {
  if (zone.is_active === false || (zone.ends_at && Date.parse(zone.ends_at) <= now)) return 'Closed';
  if (zone.starts_at && Date.parse(zone.starts_at) > now) return 'Upcoming';
  return 'Ongoing';
}

export function formatEventTime(start: string | null, end: string | null) {
  const format = (value: string) => new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(value));
  if (start && end) return `${format(start)} to ${format(end)}`;
  if (start) return `Starts ${format(start)}`;
  if (end) return `Ends ${format(end)}`;
  return 'Time not listed';
}

export function venueMapUrl(zone: Pick<EventZone, 'latitude' | 'longitude' | 'venue_address' | 'venue_name'>) {
  // Only opened from an explicit venue-map click. Never include the invite link or token.
  if (typeof zone.latitude === 'number' && typeof zone.longitude === 'number') {
    const lat = String(zone.latitude);
    const lon = String(zone.longitude);
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
  }
  const query = zone.venue_address || zone.venue_name;
  return query ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(query)}` : null;
}

export async function submitEventJoin(id: string, options: { passkey?: string; invite_token?: string } = {}): Promise<ZoneResult> {
  const res = await fetch(`/api/nearby/zones/${encodeURIComponent(id)}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'Could not join the event. Try again.');
  if (data?.status !== 'joined' && data?.status !== 'requested') throw new Error('The event response was unexpected. Refresh and try again.');
  return data.status;
}
