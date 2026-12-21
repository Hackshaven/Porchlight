import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spotMap } from '../src/house.ts';
import type { Part } from '../src/types.ts';

const rule = { who: 'owner' as const, what: 'x', approval: 'y' };
const part = (id: string, spot?: Part['spot']): Part => ({ id, label: id, spot, byHomeType: { a: rule } });

test('parts land on the drawing by spot, or by id when the id is a spot name', () => {
  const map = spotMap([part('roof'), part('lawns', 'common-areas'), part('chimney')]);
  assert.equal(map.get('roof')?.id, 'roof');
  assert.equal(map.get('common-areas')?.id, 'lawns');
  assert.equal(map.size, 2);
});

test('trim opens the siding part when a pack has no trim part', () => {
  assert.equal(spotMap([part('siding')]).get('trim')?.id, 'siding');
  assert.equal(spotMap([part('siding'), part('trim')]).get('trim')?.id, 'trim');
});
