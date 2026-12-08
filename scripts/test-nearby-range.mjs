import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_NEARBY_RADIUS, formatNearbyRadius, NEARBY_RADII, parseNearbyRadius } from '../src/lib/location/nearby-range.ts';

test('Nearby preserves the previous choices and adds exactly 10 km', () => {
  assert.deepEqual(NEARBY_RADII, [100, 250, 500, 1000, 10000]);
  assert.deepEqual(NEARBY_RADII.map(formatNearbyRadius), ['100 m', '250 m', '500 m', '1 km', '10 km']);
  assert.equal(DEFAULT_NEARBY_RADIUS, 500);
});

test('both JSON and URL inputs accept 10,000 metres without rounding or clamping', () => {
  assert.equal(parseNearbyRadius(10000), 10000);
  assert.equal(parseNearbyRadius('10000'), 10000);
  for (const invalid of [10001, 9999, -10000, '10km', '1e4', NaN, Infinity, null, {}, true]) {
    assert.equal(parseNearbyRadius(invalid), null);
  }
});
