import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeMessages } from '../src/lib/chat/messages.ts';

const a = { id: 'a', created_at: '2026-01-01T12:00:00Z', updated_at: '2026-01-01T12:00:00Z', read_at: null };
const b = { ...a, id: 'b', created_at: '2026-01-01T12:00:01Z', updated_at: '2026-01-01T12:00:01Z' };

test('a message received through realtime and HTTP appears only once', () => {
  assert.deepEqual(mergeMessages([a], [a]), [a]);
});

test('an older HTTP snapshot does not undo a realtime receipt or deletion', () => {
  const changed = { ...a, updated_at: '2026-01-01T12:00:02Z', read_at: '2026-01-01T12:00:01Z', is_deleted: true };
  assert.deepEqual(mergeMessages([changed], [a]), [changed]);
});

test('a reconnect fills a gap without dropping already received messages', () => {
  assert.deepEqual(mergeMessages([b], [a, b]), [a, b]);
});

test('messages rendered with identical timestamps use a stable order', () => {
  const sameTime = { ...a, id: 'b' };
  assert.deepEqual(mergeMessages([sameTime], [a]), [a, sameTime]);
});
