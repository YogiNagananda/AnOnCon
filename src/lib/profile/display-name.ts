export const DISPLAY_NAME_COOLDOWN_DAYS = 14;

export const DISPLAY_NAME_COOLDOWN_MS = DISPLAY_NAME_COOLDOWN_DAYS * 86_400_000;

export function displayNameAvailableAt(lastChange: string | null | undefined) {
  if (!lastChange) return null;
  const changed = Date.parse(lastChange);
  return Number.isFinite(changed) ? new Date(changed + DISPLAY_NAME_COOLDOWN_MS) : null;
}

export function displayNameLock(lastChange: string | null | undefined, now: number) {
  const availableAt = displayNameAvailableAt(lastChange);
  return availableAt && now < availableAt.getTime() ? availableAt : null;
}

export function planDisplayNameChange(
  desired: string,
  current: { display_name: string; display_name_changed_at: string | null },
  now: number,
  userId: string,
) {
  const value = desired.trim();
  if (value === current.display_name) return { kind: 'unchanged' } as const;
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(value)) return { kind: 'invalid' } as const;
  const lock = displayNameLock(current.display_name_changed_at, now);
  if (lock) return { kind: 'locked', availableAt: lock.toISOString() } as const;
  const initialClaim = current.display_name_changed_at === null && current.display_name === `anon_${userId.slice(0, 8)}`;
  return { kind: 'change', value, changedAt: initialClaim ? null : new Date(now).toISOString() } as const;
}

export function displayNameLocalTime(time: Date) {
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  }).format(time);
}
