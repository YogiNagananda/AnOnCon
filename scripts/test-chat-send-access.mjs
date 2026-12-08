import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getSendChatAccess } from '../src/lib/chat/send-access.ts';

const chat = { chat_id: 'chat', participant_1: 'alice', participant_2: 'bob', created_at: '2026-12-07T12:00:00Z' };

function mock({ result = { data: { ...chat, blocked: false }, error: null }, fallbackChat = chat, fallbackBlock = { data: false, error: null } } = {}) {
  const calls = [];
  const db = {
    rpc(name, args) {
      calls.push({ name, args });
      if (name === 'get_chat_access') return { maybeSingle: async () => result };
      assert.equal(name, 'is_blocked');
      return Promise.resolve(fallbackBlock);
    },
    from(table) {
      calls.push({ table });
      return { select: () => ({
        eq: (...args) => {
          assert.deepEqual(args, ['id', 'chat']);
          return { eq: (...flags) => {
            assert.deepEqual(flags, ['is_active', true]);
            return { maybeSingle: async () => ({ data: fallbackChat, error: null }) };
          } };
        },
      }) };
    },
  };
  return { db, calls };
}

test('send authorizes the active chat and its block decision in one database request', async () => {
  const { db, calls } = mock();
  assert.deepEqual(await getSendChatAccess(db, 'chat', 'alice'), { ok: true, createdAt: chat.created_at });
  assert.deepEqual(calls, [{ name: 'get_chat_access', args: { target_chat_id: 'chat' } }]);
});

test('blocks, missing conversations, and accidental disclosure of someone else’s chat fail closed', async () => {
  for (const [data, user, status] of [
    [{ ...chat, blocked: true }, 'alice', 403],
    [null, 'alice', 404],
    [{ ...chat, blocked: false }, 'outsider', 403],
    [{ ...chat, blocked: null }, 'alice', 500],
  ]) {
    const { db, calls } = mock({ result: { data, error: null } });
    assert.equal((await getSendChatAccess(db, 'chat', user)).status, status);
    assert.equal(calls.length, 1);
  }
});

test('a pending database migration retains original membership and block checks', async () => {
  const result = { data: null, error: { code: 'PGRST202' } };
  const { db, calls } = mock({ result });
  assert.deepEqual(await getSendChatAccess(db, 'chat', 'bob'), { ok: true, createdAt: chat.created_at });
  assert.deepEqual(calls.slice(1), [{ table: 'chats' }, { name: 'is_blocked', args: { user1: 'bob', user2: 'alice' } }]);
  const blocked = mock({ result, fallbackBlock: { data: true, error: null } });
  assert.equal((await getSendChatAccess(blocked.db, 'chat', 'alice')).status, 403);
});

test('permission and unexpected database errors never fall back to an allow decision', async () => {
  for (const code of ['42501', '42883', 'FETCH_ERROR']) {
    const { db, calls } = mock({ result: { data: null, error: { code } } });
    assert.equal((await getSendChatAccess(db, 'chat', 'alice')).status, 500);
    assert.equal(calls.length, 1);
  }
});
