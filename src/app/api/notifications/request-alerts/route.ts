import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// This is a claim rather than a GET: only one open browser may show each alert.
export async function POST(request: NextRequest) {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data, error } = await supabase.rpc('claim_connection_request_alerts');
    if (error) {
      // A preview can be deployed before its migration is applied.
      return NextResponse.json({ error: 'Connection alerts unavailable' }, { status: 503 });
    }
    return NextResponse.json({ alerts: data ?? [] }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Connection alerts unavailable' }, { status: 503 });
  }
}
