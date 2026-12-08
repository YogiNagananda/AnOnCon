import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createZoneInvite, hashZonePasskey, isZoneInvite, parseEventZoneInput, verifyZonePasskey } from '../src/lib/event-zones/inputs.ts';

const at = Date.parse('2026-01-01T00:00:00Z');
const valid = { name: 'Staging Event', venue_name: 'Test Hall', venue_address: '1 Test Street', capacity: 50, join_mode: 'approval' };

test('requires venue details without requesting or inventing public location coordinates', () => {
  const zone = parseEventZoneInput(valid, at);
  assert.equal(zone.venue_name, valid.venue_name);
  assert.equal(zone.venue_address, valid.venue_address);
  assert.equal(zone.latitude, null);
  assert.equal(zone.longitude, null);
  assert.equal(zone.starts_at, '2026-01-01T00:00:00.000Z');
  assert.throws(() => parseEventZoneInput({ ...valid, venue_address: '' }, at), /venue name and address/);
  assert.throws(() => parseEventZoneInput({ ...valid, latitude: 12 }, at), /longitude together/);
  assert.equal(parseEventZoneInput({ ...valid, latitude: 0, longitude: 0 }, at).latitude, 0);
});

test('only supports configured 50/100 seat capacity and valid timeline', () => {
  assert.throws(() => parseEventZoneInput({ ...valid, capacity: 49 }, at), /50 or 100/);
  assert.throws(() => parseEventZoneInput({ ...valid, ends_at: '2025-01-01T00:00:00Z' }, at), /future/);
  assert.throws(() => parseEventZoneInput({ ...valid, starts_at: '2026-01-01T00:00' }, at), /time zone/);
  assert.equal(parseEventZoneInput({ ...valid, capacity: 100, starts_at: '2026-01-02T05:30:00+05:30' }, at).starts_at,
    '2026-01-02T00:00:00.000Z');
});

test('uses random, link-safe invite tokens and rejects old short bearer codes', () => {
  const first = createZoneInvite(), second = createZoneInvite();
  assert(isZoneInvite(first));
  assert.equal(first.length, 43);
  assert.notEqual(first, second);
  assert(!isZoneInvite('ABCDE1'));
});

test('optional passkeys are salted, hashed, and verified without normalizing user input', async () => {
  assert.equal(parseEventZoneInput(valid, at).passkey, null);
  assert.throws(() => parseEventZoneInput({ ...valid, passkey: '123' }, at), /at least 4/);
  const passkey = 'Alpha Secret';
  const first = await hashZonePasskey(passkey), second = await hashZonePasskey(passkey);
  assert.notEqual(first, second);
  assert(!first.includes(passkey));
  assert(await verifyZonePasskey(passkey, first));
  assert(!(await verifyZonePasskey('alpha secret', first)));
  assert(!(await verifyZonePasskey('alpha secret', 'not a hash')));
});
