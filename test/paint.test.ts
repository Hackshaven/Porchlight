import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle } from '../src/index.ts';
import { validatePack } from '../src/validate.ts';
import type { Pack } from '../src/types.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;

test('the paint page shows a chip beside each color that has one', async () => {
  const body = await (await handle(new Request('http://localhost/paint'), {}, pack)).text();
  assert.match(body, /<span class="swatch" style="background:#8C8A80" aria-hidden="true"><\/span>River Stone<br><small>DEMO-101<\/small>/);
  assert.match(body, /<ul class="paint-key"><li><span class="swatch" style="background:#8C8A80"/);
  assert.match(body, /approximate screen colors, not paint matches\. Made-up colors for the demo\./);
});

test('no chips and no chip note without hex values', async () => {
  const plain: Pack = { ...pack, paint: { ...pack.paint!, colors: pack.paint!.colors.map(({ name, code }) => ({ name, code })) } };
  const body = await (await handle(new Request('http://localhost/paint'), {}, plain)).text();
  assert.doesNotMatch(body, /class="swatch"|approximate screen colors/);
});

test('a chip color must be a plain hex value', () => {
  const bad: Pack = { ...pack, paint: { ...pack.paint!, colors: [{ name: 'River Stone', code: 'DEMO-101', hex: 'red;background:url(x)' }, ...pack.paint!.colors.slice(1)] } };
  assert.ok(validatePack(bad).some((p) => /hex must look like/.test(p)));
});
