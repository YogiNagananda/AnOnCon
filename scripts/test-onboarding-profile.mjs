import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';

const require = createRequire(import.meta.url);
function loadTs(filename) {
  const url = new URL(filename, import.meta.url);
  const source = ts.transpileModule(fs.readFileSync(url, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const output = {};
  new Function('exports', 'require', source)(output, (name) =>
    name === './constants' ? loadTs('../src/lib/constants.ts') : require(name));
  return output;
}

const { profileSchema } = loadTs('../src/lib/validations.ts');
const profile = {
  display_name: 'preview_tester',
  gender: 'prefer-not-to-say',
  interests: ['Music'],
  languages: ['English'],
};

test('allows an omitted or blank bio with a skipped or entered location', () => {
  for (const area of [null, { country: 'India' }]) {
    for (const bio of [undefined, null, '', 'Testing calls']) {
      const result = profileSchema.safeParse({ ...profile, bio, area });
      assert.equal(result.success, true);
    }
  }
});

test('still rejects invalid bio types and overlength bios', () => {
  for (const bio of [42, 'x'.repeat(2048)]) {
    const result = profileSchema.safeParse({ ...profile, bio });
    assert.equal(result.success, false);
    assert.equal(result.error.issues[0].path[0], 'bio');
  }
});
