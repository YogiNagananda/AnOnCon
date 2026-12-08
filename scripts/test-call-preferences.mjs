import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CALL_AUDIO_CAPTURE, CALL_SAFETY_METADATA_KEY, canCaptureCallVideo, claimFirstCallTip, getCallAudioProcessing } from '../src/lib/calls/call-preferences.ts';

test('the call tip is suppressed by saved account metadata and isolated per account', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  assert.equal(claimFirstCallTip('already-saved', true, storage), false);
  assert.equal(claimFirstCallTip('first-account', false, storage), true);
  assert.equal(values.get(`${CALL_SAFETY_METADATA_KEY}:first-account`), 'yes');
  assert.equal(claimFirstCallTip('first-account', false, storage), false);
  assert.equal(claimFirstCallTip('other-account', false, storage), true);
});

test('browser-only fallback still suppresses repeats when storage is restricted', () => {
  const restricted = { getItem: () => { throw new Error('denied'); }, setItem: () => {} };
  assert.equal(claimFirstCallTip('restricted', false, restricted), true);
  assert.equal(claimFirstCallTip('restricted', false, restricted), false);
});

test('camera publication requires local confirmation and both consent flags', () => {
  for (const confirmed of [false, true]) for (const local of [false, true]) for (const remote of [false, true]) {
    assert.equal(canCaptureCallVideo(confirmed, local, remote), confirmed && local && remote);
  }
});

test('echo controls are requested, but the interface only reports actual mic settings', () => {
  assert.deepEqual(CALL_AUDIO_CAPTURE, { echoCancellation: true, noiseSuppression: true, autoGainControl: true });
  assert.equal(getCallAudioProcessing(), null);
  assert.deepEqual(getCallAudioProcessing({ getSettings: () => ({ echoCancellation: true, noiseSuppression: false }) }),
    { echoCancellation: true, noiseSuppression: false });
  assert.deepEqual(getCallAudioProcessing({ getSettings: () => ({}) }), { echoCancellation: null, noiseSuppression: null });
});
