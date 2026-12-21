import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePack } from '../src/validate.ts';
import type { Pack } from '../src/types.ts';

const built = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;

test('the demo pack is valid', () => {
  assert.deepEqual(validatePack(built), []);
});

test('validation catches the usual mistakes', () => {
  const broken = structuredClone(built);
  broken.theme.colors.brand = 'green';
  broken.maintenance!.parts[0].byHomeType.castle = { who: 'nobody' as never, what: '', approval: '' };
  const errors = validatePack(broken);
  assert.ok(errors.some((e) => e.includes('theme.colors.brand')));
  assert.ok(errors.some((e) => e.includes('unknown home type "castle"')));
  assert.ok(errors.some((e) => e.includes('has who "nobody"')));
});
