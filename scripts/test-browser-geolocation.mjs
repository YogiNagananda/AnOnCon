import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getBrowserLocation, hasGrantedBrowserLocation } from '../src/lib/location/browser-geolocation.ts';

const position = { coords: { latitude: 0, longitude: 1, accuracy: 180 } };
const issue = (code) => (error) => error.issue === code;

function fakeGeolocation(...outcomes) {
  const attempts = [];
  return {
    attempts,
    getCurrentPosition(resolve, reject, options) {
      const outcome = outcomes[attempts.length];
      attempts.push(options);
      queueMicrotask(() => typeof outcome === 'number' ? reject({ code: outcome }) : resolve(outcome));
    },
  };
}

test('starts location on the tap and accepts approximate coordinates', async () => {
  const geolocation = fakeGeolocation(position);
  const location = getBrowserLocation({ secure: true, geolocation });
  assert.equal(geolocation.attempts.length, 1, 'location must start before the first await');
  assert.equal(geolocation.attempts[0].enableHighAccuracy, false);
  assert.deepEqual(await location, { lat: 0, lon: 1, accuracy: 180 });
});

test('retries a timeout with a fresh, high-accuracy fix', async () => {
  const geolocation = fakeGeolocation(3, position);
  await getBrowserLocation({ secure: true, geolocation });
  assert.deepEqual(geolocation.attempts.map((attempt) => attempt.enableHighAccuracy), [false, true]);
  assert.equal(geolocation.attempts[1].maximumAge, 0);
});

test('a short search can start precise and fall back to approximate', async () => {
  const geolocation = fakeGeolocation(2, position);
  await getBrowserLocation({ secure: true, geolocation }, true);
  assert.deepEqual(geolocation.attempts.map((attempt) => attempt.enableHighAccuracy), [true, false]);
});

test('preserves denial without retrying and reports unavailable separately', async () => {
  const denied = fakeGeolocation(1);
  await assert.rejects(getBrowserLocation({ secure: true, geolocation: denied }), issue('denied'));
  assert.equal(denied.attempts.length, 1);
  await assert.rejects(getBrowserLocation({ secure: true, geolocation: fakeGeolocation(2, 2) }), issue('unavailable'));
  await assert.rejects(getBrowserLocation({ secure: true, geolocation: fakeGeolocation(3, 3) }), issue('timeout'));
});

test('does not call geolocation in an insecure or policy-blocked context', async () => {
  const geolocation = fakeGeolocation(position);
  await assert.rejects(getBrowserLocation({ secure: false, geolocation }), issue('insecure'));
  await assert.rejects(getBrowserLocation({ secure: true, geolocation, policyAllows: false }), issue('policy'));
  await assert.rejects(getBrowserLocation({ secure: true }), issue('unsupported'));
  assert.equal(geolocation.attempts.length, 0);
});

test('presence auto-resume uses location only when permission is already granted', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    for (const state of ['prompt', 'denied', 'granted']) {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
        permissions: { query: async ({ name }) => { assert.equal(name, 'geolocation'); return { state }; } },
      }});
      assert.equal(await hasGrantedBrowserLocation(), state === 'granted');
    }
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
    assert.equal(await hasGrantedBrowserLocation(), false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});
