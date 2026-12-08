const ZONE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVITE_TOKEN = /^[A-Za-z0-9_-]{43,128}$/;
const STORAGE_KEY = 'anoncon:pending-event-invite';
const INVITE_RESUME_MS = 60 * 60 * 1000;

type InviteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type EventInvite = { zoneId: string; token: string };

export function isEventZoneId(value: string) {
  return ZONE_ID.test(value);
}

export function parseEventInvite(zoneId: string, hash: string): EventInvite | null {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('code');
  return isEventZoneId(zoneId) && token && INVITE_TOKEN.test(token) ? { zoneId, token } : null;
}

export function pendingEventInvite(storage: InviteStorage, now = Date.now()): EventInvite | null {
  try {
    const saved = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null') as {
      zoneId?: unknown; token?: unknown; savedAt?: unknown;
    } | null;
    if (
      !saved || typeof saved.zoneId !== 'string' || !isEventZoneId(saved.zoneId) ||
      typeof saved.token !== 'string' || !INVITE_TOKEN.test(saved.token) ||
      typeof saved.savedAt !== 'number' || saved.savedAt > now || now - saved.savedAt > INVITE_RESUME_MS
    ) return null;
    return { zoneId: saved.zoneId, token: saved.token };
  } catch {
    return null;
  }
}

export function rememberEventInvite(storage: InviteStorage, invite: EventInvite, now = Date.now()) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...invite, savedAt: now }));
    return true;
  } catch {
    return false;
  }
}

export function clearEventInvite(storage: InviteStorage) {
  try { storage.removeItem(STORAGE_KEY); } catch {}
}

export function eventInvitePath(zoneId: string) {
  return `/nearby/invite/${encodeURIComponent(zoneId)}`;
}

/** Choose a same-origin landing immediately after a successful password sign-in. */
export function postPasswordSignInPath(safetyAcknowledged: boolean, invite?: EventInvite | null) {
  if (!safetyAcknowledged) return '/safety-agreement';
  return invite && isEventZoneId(invite.zoneId) ? eventInvitePath(invite.zoneId) : '/dashboard';
}
