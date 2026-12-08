import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const invite = /^[A-Za-z0-9_-]{43,128}$/;
export const isZoneId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
export const isZoneInvite = (value: unknown): value is string => typeof value === 'string' && invite.test(value);
export const createZoneInvite = () => randomBytes(32).toString('base64url');

export function isZonePasskey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && Buffer.byteLength(value, 'utf8') <= 128;
}

export async function hashZonePasskey(value: string) {
  const salt = randomBytes(16);
  const hash = (await derive(value, salt, 32)) as Buffer;
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyZonePasskey(value: string, stored: string) {
  const format = /^scrypt:([0-9a-f]{32}):([0-9a-f]{64})$/.exec(stored);
  if (!isZonePasskey(value) || !format) return false;
  const actual = (await derive(value, Buffer.from(format[1], 'hex'), 32)) as Buffer;
  return timingSafeEqual(actual, Buffer.from(format[2], 'hex'));
}

export class ZoneInputError extends Error {}
const fail = (message: string): never => { throw new ZoneInputError(message); };

function optionalText(value: unknown, max: number, label: string) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > max) return fail(`${label} is too long or invalid`);
  return value.trim() || null;
}

function optionalDate(value: unknown, label: string) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    return fail(`${label} must include the date, time and time zone`);
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fail(`${label} is invalid`);
}

export function parseEventZoneInput(value: unknown, now = Date.now()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Invalid event details');
  const body = value as Record<string, unknown>;
  const name = optionalText(body.name, 80, 'Event name');
  if (!name || name.length < 2) return fail('Event name must be 2–80 characters');
  const venue_name = optionalText(body.venue_name, 120, 'Venue name');
  const venue_address = optionalText(body.venue_address, 250, 'Venue address');
  if (!venue_name || !venue_address) return fail('Enter a venue name and address');
  const capacity = body.capacity;
  if (capacity !== 50 && capacity !== 100) return fail('Choose a capacity of 50 or 100');
  const join_mode = body.join_mode;
  if (join_mode !== 'open' && join_mode !== 'approval') return fail('Choose open joining or organizer approval');

  const latitude = body.latitude ?? null;
  const longitude = body.longitude ?? null;
  if ((latitude === null) !== (longitude === null) ||
      (latitude !== null && (typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90)) ||
      (longitude !== null && (typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180))) {
    return fail('Enter valid latitude and longitude together');
  }
  const radius_meters = body.radius_meters ?? 500;
  if (typeof radius_meters !== 'number' || !Number.isInteger(radius_meters) || radius_meters < 50 || radius_meters > 2000) {
    return fail('Radius must be between 50 and 2,000 metres');
  }
  const starts_at = optionalDate(body.starts_at, 'Start') ?? new Date(now).toISOString();
  const ends_at = optionalDate(body.ends_at, 'End');
  if (ends_at && (Date.parse(ends_at) <= Date.parse(starts_at) || Date.parse(ends_at) <= now)) {
    return fail('The end must be after the start and in the future');
  }
  const passkey = body.passkey === undefined || body.passkey === null || body.passkey === '' ? null : body.passkey;
  if (passkey !== null && (!isZonePasskey(passkey) || passkey.trim().length < 4)) {
    return fail('Passkey must contain at least 4 characters and be at most 128 bytes');
  }

  return {
    name,
    description: optionalText(body.description, 1000, 'Description'),
    venue_name, venue_address,
    latitude, longitude, radius_meters, capacity, join_mode, starts_at, ends_at, passkey,
  } as const;
}
