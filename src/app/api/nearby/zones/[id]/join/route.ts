import { NextRequest, NextResponse } from 'next/server';
import { isZoneId, isZoneInvite, isZonePasskey, verifyZonePasskey } from '@/lib/event-zones/inputs';
import { getZoneSession, zoneError, zoneOutcomeError } from '@/lib/event-zones/server';
import { checkRateLimit } from '@/lib/security/rateLimit';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const { id } = await params;
    if (!isZoneId(id)) return zoneOutcomeError('not_found');
    const rate = checkRateLimit(`event-zone-join:${session.userId}`, 'discovery');
    if (!rate.success) return NextResponse.json({ error: 'Too many attempts. Try again shortly.' }, {
      status: 429, headers: { 'Retry-After': String(rate.resetSeconds) },
    });

    const body: unknown = await request.json().catch(() => ({}));
    if (!body || typeof body !== 'object' || Array.isArray(body)) return zoneError('Invalid join request', 400);
    const { invite_token, passkey, join_code } = body as Record<string, unknown>;
    if (join_code !== undefined) return zoneOutcomeError('invalid_invite'); // public legacy codes are no longer valid
    if (invite_token !== undefined && !isZoneInvite(invite_token)) return zoneOutcomeError('invalid_invite');
    if (invite_token === undefined && passkey !== undefined && !isZonePasskey(passkey)) return zoneOutcomeError('invalid_passkey');

    // Scrypt runs in the API, with only a verified hash accepted by the
    // service-only SQL. The transaction rechecks it against the locked zone.
    let verifiedHash: string | undefined;
    if (invite_token === undefined && isZonePasskey(passkey)) {
      const { data: zone, error } = await session.admin.from('event_zone_admission').select('passkey_hash').eq('zone_id', id).maybeSingle();
      if (error) return zoneError('Could not check the event passkey', 500);
      if (zone?.passkey_hash && await verifyZonePasskey(passkey, zone.passkey_hash)) verifiedHash = zone.passkey_hash;
    }

    const { data: status, error } = await session.admin.rpc('join_event_zone', {
      p_zone: id, p_actor: session.userId,
      ...(isZoneInvite(invite_token) ? { p_invite: invite_token } : {}),
      ...(verifiedHash ? { p_verified_hash: verifiedHash } : {}),
    });
    if (error) return error.message === 'zone_full' ? zoneOutcomeError('full') : zoneOutcomeError(null);
    if (status !== 'joined' && status !== 'requested') return zoneOutcomeError(status);
    return NextResponse.json({ status }, { status: status === 'requested' ? 202 : 200 });
  } catch {
    return zoneOutcomeError(null);
  }
}
