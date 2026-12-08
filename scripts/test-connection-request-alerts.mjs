import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectionRequestAlertCopy } from '../src/lib/chat/request-alerts.ts';

test('new request and reminders use distinct tags without exposing who sent them', () => {
  const alerts = [1, 2, 3].map((alert_number) => connectionRequestAlertCopy({ request_id: 'abc', alert_number }));
  assert.deepEqual(alerts.map((alert) => alert.id), ['incoming-request:abc:1', 'incoming-request:abc:2', 'incoming-request:abc:3']);
  assert.equal(alerts[0].title, 'New connection request');
  assert.equal(alerts[1].title, 'Connection request reminder');
  assert.equal(alerts[2].title, 'Connection request reminder');
  assert.equal(alerts[1].body, 'A connection request is still waiting for your response.');
});

test('malformed ordinals cannot show an extra alert', () => {
  for (const alert_number of [0, 4, NaN, '1', null]) {
    assert.equal(connectionRequestAlertCopy({ request_id: 'abc', alert_number }), null);
  }
});
