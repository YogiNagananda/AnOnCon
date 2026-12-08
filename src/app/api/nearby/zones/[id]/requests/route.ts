import { NextRequest, NextResponse } from 'next/server';
import { isZoneId } from '@/lib/event-zones/inputs';
import { getZoneSession, zoneError, zoneOutcomeError } from '@/lib/event-zones/server';

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const { id } = await params;
    if (!isZoneId(id)) return zoneOutcomeError('not_found');
    const scope = await session.admin.from('event_zones').select('id')
      .eq('id', id).eq('organizer_id', session.userId).maybeSingle();
    if (scope.error) return zoneError('Could not check event ownership', 500);
    if (!scope.data) return zoneOutcomeError('forbidden');
    const pending = await session.admin.from('event_zone_join_requests').select('id, user_id, created_at, status')
      .eq('zone_id', id).eq('status', 'pending').order('created_at', { ascending: true });
    if (pending.error) return zoneError('Could not load join requests', 500);
    const ids = pending.data.map((item) => item.user_id);
    const people = ids.length
      ? await session.admin.from('public_profiles').select('id, display_name, avatar_url').in('id', ids)
      : { data: [], error: null };
    if (people.error) return zoneError('Could not load request profiles', 500);
    const byId = new Map(people.data.map((person) => [person.id,person]));
    return NextResponse.json({
      requests: pending.data.map((item) => ({
        ...item,
        display_name: byId.get(item.user_id)?.display_name ?? 'Anonymous',
        avatar_url: byId.get(item.user_id)?.avatar_url ?? null,
      })),
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return zoneError('Could not load join requests', 500);
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const session = await getZoneSession();
    if (session.response) return session.response;
    const { id } = await params;
    if (!isZoneId(id)) return zoneOutcomeError('not_found');
    const { request_id, action } = await request.json().catch(() => ({})) ?? {};
    if (!isZoneId(request_id) || (action !== 'approve' && action !== 'reject')) return zoneOutcomeError('invalid_action');
    const { data: status, error } = await session.admin.rpc('decide_event_zone_request', {
      p_zone: id, p_actor: session.userId, p_request: request_id, p_action: action,
    });
    if (error) return error.message === 'zone_full' ? zoneOutcomeError('full') : zoneOutcomeError(null);
    if (status !== 'approved' && status !== 'rejected') return zoneOutcomeError(status);
    return NextResponse.json({ status });
  } catch {
    return zoneOutcomeError(null);
  }
}
