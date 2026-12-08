import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DISPLAY_NAME_COOLDOWN_MS, displayNameAvailableAt, displayNameLocalTime, displayNameLock, planDisplayNameChange } from '../src/lib/profile/display-name.ts';

const account = 'faceb00c-1111-4000-8000-001122334455';
const at = '2026-03-04T16:30:20.123Z';
const captured = { display_name: 'anon_stargazer', display_name_changed_at: at };
const firstAllowed = Date.parse(at) + 336 * 60 * 60 * 1000;

test('expires at exactly 336 hours even when the period crosses a DST change', () => {
  assert.equal(DISPLAY_NAME_COOLDOWN_MS, firstAllowed - Date.parse(at));
  assert.equal(displayNameAvailableAt(at).toISOString(), '2026-03-18T16:30:20.123Z');
  assert(displayNameLock(at, firstAllowed - 1));
  assert.equal(displayNameLock(at, firstAllowed), null);
  assert.equal(planDisplayNameChange('new_name', captured, firstAllowed - 1, account).kind, 'locked');
  assert.equal(planDisplayNameChange('new_name', captured, firstAllowed, account).kind, 'change');
  assert.match(displayNameLocalTime(displayNameAvailableAt(at)), /2026/);
});

test('same name with surrounding whitespace is not a name change even during a lock', () => {
  assert.deepEqual(planDisplayNameChange('  anon_stargazer ', captured, Date.parse(at) + 100, account), { kind: 'unchanged' });
});

test('onboarding only exempts an unedited exact own-account placeholder', () => {
  const now = Date.parse(at);
  const own = { display_name: 'anon_faceb00c', display_name_changed_at: null };
  assert.equal(planDisplayNameChange('first_handle', own, now, account).changedAt, null);
  assert.equal(planDisplayNameChange('new_handle', { ...own, display_name: 'anon_other' }, now, account).changedAt, at);
  assert.equal(planDisplayNameChange('new_handle', { ...own, display_name: 'first_handle' }, now, account).changedAt, at);
  assert.equal(planDisplayNameChange('new_handle', { ...own, display_name_changed_at: at }, now, account).kind, 'locked');
});

test('blank or invalid edits do not start locks', () => {
  assert.equal(planDisplayNameChange(' ', captured, firstAllowed, account).kind, 'invalid');
  assert.equal(planDisplayNameChange('name with spaces', captured, firstAllowed, account).kind, 'invalid');
});
