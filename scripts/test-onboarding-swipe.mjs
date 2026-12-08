import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onboardingSwipe } from '../src/lib/auth/onboarding-swipe.ts';

test('identifies horizontal swipes for explicit choices', () => {
  assert.equal(onboardingSwipe(160, 200, 80, 220), 'left');
  assert.equal(onboardingSwipe(80, 200, 160, 190), 'right');
});

test('scroll, diagonal drag, and taps do not trigger a choice', () => {
  assert.equal(onboardingSwipe(80, 80, 165, 168), null);
  assert.equal(onboardingSwipe(80, 80, 85, 480), null);
  assert.equal(onboardingSwipe(80, 80, 88, 80), null);
});
