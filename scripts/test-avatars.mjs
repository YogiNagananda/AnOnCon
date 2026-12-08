import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AVATAR_OPTIONS, avatarGlyph } from '../src/lib/avatars.ts';

test('all existing avatar choices have distinct non-placeholder glyphs', () => {
  assert.equal(AVATAR_OPTIONS.length, 12);
  assert.equal(new Set(AVATAR_OPTIONS.map(({ glyph }) => glyph)).size, 12);
  for (const { id, glyph } of AVATAR_OPTIONS) {
    assert.equal(avatarGlyph(id), glyph);
    assert.doesNotMatch(glyph, /\?/);
  }
});

test('unknown or empty profile avatars use a safe default', () => {
  assert.equal(avatarGlyph(undefined), avatarGlyph(null));
  assert.equal(avatarGlyph('__proto__'), avatarGlyph(null));
});
