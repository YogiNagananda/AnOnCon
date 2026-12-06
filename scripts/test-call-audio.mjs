import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getLiveKitConfig } from '../src/lib/calls/livekit-config.ts';
import { findCallSpeaker, microphoneFailure } from '../src/lib/calls/audio-devices.ts';

const fakeOutput = (deviceId, label) => ({ kind: 'audiooutput', deviceId, label });

test('does not pretend default, headphones, or Bluetooth earbuds are loudspeakers', () => {
  assert.equal(findCallSpeaker([
    fakeOutput('default', 'Default - Built-in speakers'),
    fakeOutput('bt', 'Bluetooth speaker headset'),
    fakeOutput('comm', 'Earpiece'),
    fakeOutput('silent', ''),
  ]), undefined);
  assert.equal(findCallSpeaker([fakeOutput('built-in', 'Built-in Speakers')]).deviceId, 'built-in');
});

test('reports the actionable reason Android could not publish a microphone', () => {
  assert.match(microphoneFailure(new DOMException('Denied', 'NotAllowedError')), /site settings/);
  assert.match(microphoneFailure(new DOMException('Missing', 'NotFoundError')), /No microphone/);
  assert.match(microphoneFailure(new DOMException('Busy', 'NotReadableError')), /Close other apps/);
});

test('requires all LiveKit settings and a secure configured endpoint', (t) => {
  const names = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'];
  const prior = Object.fromEntries(names.map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const key of names) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  });
  for (const key of names) delete process.env[key];
  assert.equal(getLiveKitConfig(), null);
  process.env.LIVEKIT_API_KEY = 'test-key';
  process.env.LIVEKIT_API_SECRET = 'test-secret';
  assert.equal(getLiveKitConfig(), null);
  for (const raw of ['ws://example.test', 'not a URL', 'wss://u:p@example.test']) {
    process.env.LIVEKIT_URL = raw;
    assert.equal(getLiveKitConfig(), null);
  }
  process.env.LIVEKIT_URL = ' wss://example.test ';
  assert.deepEqual(getLiveKitConfig(), { apiKey: 'test-key', apiSecret: 'test-secret', url: 'wss://example.test/' });
});
