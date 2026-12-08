import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { MAX_BIO_LENGTH } from '@/lib/constants';
import { DISPLAY_NAME_COOLDOWN_DAYS, displayNameLock, planDisplayNameChange } from '@/lib/profile/display-name';
import { checkRateLimit } from '@/lib/security/rateLimit';
import type { Profile, ProfileUpdate } from '@/lib/supabase/types';

const NAME_SNAPSHOT = 'display_name, display_name_changed_at';
const EDIT_FIELDS = 'display_name, display_name_changed_at, bio, gender, interests, languages, is_visible, read_receipts_visible';

function nameLocked(availableAt: string, current: Pick<Profile, 'display_name' | 'display_name_changed_at'>) {
  return NextResponse.json({
    error: `Display names can be changed once every ${DISPLAY_NAME_COOLDOWN_DAYS} days.`,
    code: 'DISPLAY_NAME_COOLDOWN',
    availableAt,
    profile: current,
  }, { status: 429 });
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const limitCheck = checkRateLimit(user.id, 'profile_update');
    if (!limitCheck.success) {
      return NextResponse.json(
        { error: `Too many profile updates. Please wait ${limitCheck.resetSeconds}s.` },
        { status: 429, headers: { 'Retry-After': String(limitCheck.resetSeconds) } }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid profile settings' }, { status: 400 });
    }
    const updates: ProfileUpdate = {};
    let nameGuard: Pick<Profile, 'display_name' | 'display_name_changed_at'> | null = null;

    if (body.display_name !== undefined) {
      if (typeof body.display_name !== 'string') {
        return NextResponse.json({ error: 'Invalid display name format' }, { status: 400 });
      }
      const { data: current, error } = await supabase
        .from('profiles').select(NAME_SNAPSHOT).eq('id', user.id).maybeSingle();
      if (error) return NextResponse.json({ error: 'Could not check display name availability' }, { status: 500 });
      if (!current) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });

      const plan = planDisplayNameChange(body.display_name, current, Date.now(), user.id);
      if (plan.kind === 'locked') return nameLocked(plan.availableAt, current);
      if (plan.kind === 'invalid') {
        return NextResponse.json({ error: 'Use 3–30 letters, numbers, or underscores.' }, { status: 400 });
      }
      if (plan.kind === 'change') {
        nameGuard = current;
        updates.display_name = plan.value;
        // The database trigger is authoritative once deployed. Keep the same cooldown
        // on the HTTP path even when a preview is ahead of the database migration.
        updates.display_name_changed_at = plan.changedAt;
      }
    }

    if (body.bio !== undefined) {
      if (body.bio !== null && (typeof body.bio !== 'string' || body.bio.length > MAX_BIO_LENGTH)) {
        return NextResponse.json({ error: 'Invalid bio or bio is too long' }, { status: 400 });
      }
      updates.bio = body.bio || null;
    }

    if (body.gender) updates.gender = body.gender as Profile['gender'];
    if (body.interests) updates.interests = body.interests as string[];
    if (body.languages) updates.languages = body.languages as string[];
    if (typeof body.is_visible === 'boolean') updates.is_visible = body.is_visible;
    if (typeof body.read_receipts_visible === 'boolean') updates.read_receipts_visible = body.read_receipts_visible;

    if (Object.keys(updates).length === 0) return NextResponse.json({ success: true });

    let query = supabase.from('profiles').update(updates).eq('id', user.id);
    if (nameGuard) {
      query = query.eq('display_name', nameGuard.display_name);
      query = nameGuard.display_name_changed_at === null
        ? query.is('display_name_changed_at', null)
        : query.eq('display_name_changed_at', nameGuard.display_name_changed_at);
    }

    const { data: profile, error } = await query.select(EDIT_FIELDS).maybeSingle();
    if (nameGuard && error?.code === '23505') {
      return NextResponse.json({ error: 'Display name is already taken' }, { status: 409 });
    }
    if (nameGuard && ((!error && !profile) || error?.message === 'display_name_cooldown')) {
      const { data: latest } = await supabase.from('profiles').select(NAME_SNAPSHOT).eq('id', user.id).maybeSingle();
      const lockedUntil = displayNameLock(latest?.display_name_changed_at, Date.now());
      if (latest && lockedUntil) return nameLocked(lockedUntil.toISOString(), latest);
      return NextResponse.json({ error: 'Your profile changed in another session. Reload and try again.' }, { status: 409 });
    }
    if (error || !profile) return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });

    return NextResponse.json({ success: true, profile });
  } catch (err) {
    console.error('Settings error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
