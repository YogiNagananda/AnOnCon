import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearEventInvite, eventInvitePath, parseEventInvite, pendingEventInvite, postPasswordSignInPath, rememberEventInvite } from '../src/lib/location/event-invite.ts';

const id = '12345678-1234-1234-1234-123456789012';
const token = 'synthetic-token_1234567890123456789012345678901234567890';
const invite = { zoneId: id, token };
const memory = () => {
  const data = new Map();
  return { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
};

test('direct event invitation reads only a valid id and fragment capability', () => {
  assert.deepEqual(parseEventInvite(id, `#code=${token}`), invite);
  assert.equal(parseEventInvite('//untrusted.invalid', `#code=${token}`), null);
  assert.equal(parseEventInvite(id, '#code=public'), null);
  assert.equal(eventInvitePath(id), `/nearby/invite/${id}`);
  assert.ok(!eventInvitePath(id).includes(token), 'resume URL must not carry the bearer code');
});

test('return from sign-in uses a time-limited tab draft and clears on completed joins', () => {
  const storage = memory();
  assert.equal(rememberEventInvite(storage, invite, 10), true);
  assert.deepEqual(pendingEventInvite(storage, 11), invite);
  assert.equal(pendingEventInvite(storage, 10 + 60 * 60 * 1000 + 1), null);
  clearEventInvite(storage);
  assert.equal(pendingEventInvite(storage, 11), null);
});

test('storage restrictions cannot put the bearer in the resume URL', () => {
  const fail = () => { throw new Error('private'); };
  const storage = { getItem: fail, setItem: fail, removeItem: fail };
  assert.equal(rememberEventInvite(storage, invite), false);
  assert.equal(pendingEventInvite(storage), null);
});

test('password sign-in preserves the mandatory safety step and resumes a saved invite', () => {
  assert.equal(postPasswordSignInPath(false, invite), '/safety-agreement');
  assert.equal(postPasswordSignInPath(true, invite), eventInvitePath(id));
  assert.equal(postPasswordSignInPath(true, null), '/dashboard');
  assert.equal(postPasswordSignInPath(true, { ...invite, zoneId: '//example.invalid' }), '/dashboard');
});
