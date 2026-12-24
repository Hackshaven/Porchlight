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

test('validation refuses unsafe artwork, odd links and unknown drawing spots', () => {
  const broken = structuredClone(built);
  broken.assets = { logo: '<svg onload="x()"><script>x()</script></svg>', hero: '<svg><image href="https://elsewhere.example/a.png"/></svg>' };
  broken.community.porch = { quickLinks: [{ label: 'Bad', href: 'javascript:alert(1)' }, { label: 'Other site', href: '//elsewhere.example' }] };
  broken.maintenance!.parts[0].spot = 'chimney' as never;
  broken.maintenance!.look = { castle: { body: 'red' } };
  const errors = validatePack(broken);
  assert.ok(errors.some((e) => e.includes('logo.svg must not contain script')));
  assert.ok(errors.some((e) => e.includes('logo.svg must not contain event handlers')));
  assert.ok(errors.some((e) => e.includes('hero.svg must not link to other files')));
  assert.ok(errors.some((e) => e.includes('quick link "Bad"')));
  assert.ok(errors.some((e) => e.includes('quick link "Other site"')));
  assert.ok(errors.some((e) => e.includes('spot "chimney"')));
  assert.ok(errors.some((e) => e.includes('unknown home type "castle"') && e.includes('look')));
  assert.ok(errors.some((e) => e.includes('look.castle.body')));
});

test('a pack can leave out the law pack, for a state that has none yet', () => {
  const pack = structuredClone(built);
  delete pack.community.lawPack;
  delete pack.law;
  // The demo's yearly list and review screen lean on Colorado's.
  delete pack.board!.records;
  delete pack.reviews!.law;
  assert.deepEqual(validatePack(pack), []);
  pack.community.lawPack = '../us-co';
  assert.match(validatePack(pack).join('\n'), /lawPack must be the name of a folder/);
});
