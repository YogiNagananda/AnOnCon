import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasAcknowledgedSafety, SAFETY_AGREEMENT_VERSION } from '../src/lib/auth/safety-agreement.ts';

test('only an account acknowledgment for the current version opens the app', () => {
  for (const metadata of [null, {}, { safety_agreement_version: true }, { safety_agreement_version: 'old' }]) {
    assert.equal(hasAcknowledgedSafety(metadata), false);
  }
  assert.equal(hasAcknowledgedSafety({ safety_agreement_version: SAFETY_AGREEMENT_VERSION }), true);
});
