import { NextRequest, NextResponse } from 'next/server';
import { isZoneId } from '@/lib/event-zones/inputs';
import { getZoneSession, readZones, zoneError } from '@/lib/event-zones/server';

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const { id } = await params;
    if (!isZoneId(id)) return zoneError('Event zone not found', 404);
    const [zone] = await readZones(session.admin, session.userId, id);
    if (!zone) return zoneError('Event zone not found', 404);

    const open = zone.is_active && (!zone.ends_at || Date.parse(zone.ends_at) > Date.now());
    let members: Awaited<ReturnType<typeof session.admin.rpc<'get_zone_members_list'>>>['data'] = [];
    if (open && zone.is_joined) {
      const { data, error } = await session.admin.rpc('get_zone_members_list', { p_zone_id: id, p_user_id: session.userId });
      if (error) return zoneError('Could not load event members', 500);
      members = data;
    }
    return NextResponse.json({ zone, is_member: zone.is_joined, is_organizer: zone.is_organizer, members: members ?? [] },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return zoneError('Could not load the event zone', 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const { id } = await params;
    if (!isZoneId(id)) return zoneError('Event zone not found', 404);
    const { data, error } = await session.admin.from('event_zones').update({ is_active: false })
      .eq('id', id).eq('organizer_id', session.userId).select('id').maybeSingle();
    if (error) return zoneError('Could not close the event zone', 500);
    if (!data) return zoneError('Only the organizer can close this event', 403);
    return NextResponse.json({ success: true, message: 'Event zone closed' });
  } catch {
    return zoneError('Could not close the event zone', 500);
  }
}
