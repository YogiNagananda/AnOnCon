import { NextRequest, NextResponse } from 'next/server';
import { createZoneInvite, hashZonePasskey, parseEventZoneInput, ZoneInputError } from '@/lib/event-zones/inputs';
import { checkRateLimit } from '@/lib/security/rateLimit';
import { getZoneSession, readZones, zoneError } from '@/lib/event-zones/server';

export async function GET() {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const zones = await readZones(session.admin, session.userId);
    return NextResponse.json({ zones }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return zoneError('Could not load event zones', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const rate = checkRateLimit(`event-zone-create:${session.userId}`, 'requests');
    if (!rate.success) return NextResponse.json({ error: 'Too many zones created. Try again later.' }, {
      status: 429, headers: { 'Retry-After': String(rate.resetSeconds) },
    });
    const { passkey, ...event } = parseEventZoneInput(await request.json().catch(() => null));
    const token = createZoneInvite();
    const { data, error } = await session.admin.rpc('create_event_zone', {
      p_actor: session.userId,
      p_event: {
        ...event,
        // Legacy geography is non-null, but this default is not published as a venue pin.
        center: `SRID=4326;POINT(${event.longitude ?? 0} ${event.latitude ?? 0})`,
      },
      p_legacy_code: createZoneInvite(),
      p_invite: token,
      ...(passkey === null ? {} : { p_passkey_hash: await hashZonePasskey(passkey) }),
    }).single();

    if (error || !data) return zoneError('Could not create the event zone', 500);
    const zone = {
      ...event, id: data.id, created_at: data.created_at, organizer_id: session.userId,
      member_count: 1, is_active: true, is_organizer: true, is_joined: true,
      has_passkey: passkey !== null, request_status: null, invite_token: token,
    };
    return NextResponse.json({ zone }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return error instanceof ZoneInputError
      ? zoneError(error.message, 400, 'INVALID_ZONE')
      : zoneError('Could not create the event zone', 500);
  }
}
