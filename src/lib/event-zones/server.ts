import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export type ZoneSummary = {
  id: string;
  name: string;
  description: string | null;
  venue_name: string | null;
  venue_address: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_meters: number;
  organizer_id: string;
  is_active: boolean;
  capacity: 50 | 100;
  member_count: number;
  is_joined: boolean;
  is_organizer: boolean;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  join_mode: 'open' | 'approval';
  has_passkey: boolean;
  request_status: 'pending' | 'approved' | 'rejected' | null;
  invite_token?: string;
};

export function zoneError(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, ...(code ? { code } : {}) }, { status });
}

export async function getZoneSession() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { response: zoneError('Unauthorized', 401, 'UNAUTHORIZED') } as const;
  const admin = await createAdminClient();
  const { data, error } = await admin.rpc('event_zone_actor_allowed', { p_actor: user.id });
  if (error) return { response: zoneError('Event Zones are not available right now', 503, 'ZONE_UNAVAILABLE') } as const;
  if (!data) return { response: zoneError('This account cannot access Event Zones', 403, 'FORBIDDEN') } as const;
  return { admin, userId: user.id } as const;
}

export async function readZones(admin: Awaited<ReturnType<typeof createAdminClient>>, userId: string, zoneId?: string) {
  const { data, error } = await admin.rpc('read_event_zone_directory', { p_actor: userId, ...(zoneId ? { p_zone: zoneId } : {}) });
  if (error || !Array.isArray(data)) throw new Error('Could not load event zones');
  // The RPC explicitly enumerates its return fields and only gives the host.invite_token.
  return data as ZoneSummary[];
}

const outcomes: Record<string, [number, string, string]> = {
  not_found: [404, 'ZONE_NOT_FOUND', 'Event zone not found or closed'],
  ended: [410, 'ZONE_ENDED', 'This event zone has ended'],
  full: [409, 'ZONE_FULL', 'This event zone is full'],
  banned: [403, 'ZONE_BANNED', 'This account is banned from the event zone'],
  forbidden: [403, 'FORBIDDEN', 'You do not have permission to do that'],
  invalid_invite: [403, 'INVALID_INVITE', 'This event invite is invalid or expired'],
  too_many_attempts: [429, 'TOO_MANY_ATTEMPTS', 'Too many incorrect passkeys. Try again in 15 minutes'],
  invalid_passkey: [403, 'INVALID_PASSKEY', 'Enter the correct event passkey'],
  rejected: [403, 'REQUEST_REJECTED', 'The organizer declined your request'],
  request_not_found: [404, 'REQUEST_NOT_FOUND', 'The requested record was not found'],
  request_closed: [409, 'REQUEST_CLOSED', 'This request has already been decided'],
  invalid_action: [400, 'INVALID_ACTION', 'Invalid action'],
  host_cannot_leave: [400, 'HOST_CANNOT_LEAVE', 'Close your event zone to end it instead of leaving'],
};

export function zoneOutcomeError(result: string | null) {
  const match = result && Object.hasOwn(outcomes, result) ? outcomes[result] : null;
  return match ? zoneError(match[2], match[0], match[1]) : zoneError('Could not update the event zone', 500);
}
