import { NextRequest, NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { parseNearbyRadius } from '@/lib/location/nearby-range';

// Match from the user's active, fuzzy server-side presence. No coordinates in this URL.
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const radius = request.nextUrl.searchParams.get('radius');
    const requestedRadius = parseNearbyRadius(radius);
    if (radius !== null && requestedRadius === null) {
      return NextResponse.json({ error: 'Unsupported search radius' }, { status: 400 });
    }

    const admin = await createAdminClient();
    const { data, error } = await admin.rpc('search_nearby_presence', {
      p_user_id: user.id,
      p_radius_meters: requestedRadius ?? undefined,
    });
    if (error) {
      console.error('Nearby search error:', error.code);
      return NextResponse.json({ error: 'Nearby search is unavailable. Try again.' }, { status: 503 });
    }
    return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not search Nearby' }, { status: 500 });
  }
}
