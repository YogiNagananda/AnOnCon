import { NextRequest, NextResponse } from 'next/server';
import { isZoneId } from '@/lib/event-zones/inputs';
import { getZoneSession, zoneOutcomeError } from '@/lib/event-zones/server';

type Params = { params: Promise<{ id: string }> };

export async function POST(_req: NextRequest, { params }: Params) {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const { id } = await params;
    if (!isZoneId(id)) return zoneOutcomeError('not_found');
    const { data, error } = await session.admin.rpc('manage_event_zone_member', {
      p_zone: id, p_actor: session.userId, p_target: session.userId, p_action: 'leave',
    });
    if (error || data !== 'ok') return zoneOutcomeError(error ? null : data);
    return NextResponse.json({ success: true });
  } catch {
    return zoneOutcomeError(null);
  }
}
