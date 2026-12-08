import { NextRequest, NextResponse } from 'next/server';
import { isZoneId } from '@/lib/event-zones/inputs';
import { getZoneSession, zoneOutcomeError } from '@/lib/event-zones/server';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const { id } = await params;
    if (!isZoneId(id)) return zoneOutcomeError('not_found');
    const { target_user_id, action } = await request.json().catch(() => ({})) ?? {};
    if (!isZoneId(target_user_id) || !['remove', 'ban', 'unban'].includes(action)) return zoneOutcomeError('invalid_action');
    const { data, error } = await session.admin.rpc('manage_event_zone_member', {
      p_zone: id, p_actor: session.userId, p_target: target_user_id, p_action: action,
    });
    if (error) return error.message === 'zone_full' ? zoneOutcomeError('full') : zoneOutcomeError(null);
    if (data !== 'ok') return zoneOutcomeError(data);
    return NextResponse.json({ success: true });
  } catch {
    return zoneOutcomeError(null);
  }
}
