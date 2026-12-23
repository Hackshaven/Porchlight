import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { MapManifest } from '../src/map.ts';
import { cut, floodLayer, floodZones, RISKS, zoneOf, type Answer, type Ask } from '../scripts/flood-map.ts';
import { lonlat, startsIn } from '../viewer/geo.js';

const map = JSON.parse(readFileSync(new URL('../packs/demo/map/map.json', import.meta.url), 'utf8')) as MapManifest;
const [area] = map.areas;
const HIGH = { FLD_ZONE: 'AE', ZONE_SUBTY: null, SFHA_TF: 'T' };
const MODERATE = { FLD_ZONE: 'X', ZONE_SUBTY: '0.2 PCT ANNUAL CHANCE FLOOD HAZARD', SFHA_TF: 'F' };
const LOW = { FLD_ZONE: 'X', ZONE_SUBTY: 'AREA OF MINIMAL FLOOD HAZARD', SFHA_TF: 'F' };

/** A rectangle in the area's meters, as FEMA would send it. */
const block = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map((p) => lonlat(area, p));
const zone = (properties: Record<string, unknown>, ...rings: number[][][]) => ({ properties, geometry: { type: 'Polygon', coordinates: rings } });
const noon = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** Stands in for FEMA: these zones, on a panel of county 1, beside an older panel of county 2. */
const fema = (zones: Answer['features']): Ask => async (layer, _box, _fields, shapes) => {
  if (shapes) return { features: zones };
  if (layer === 28) return { features: [{ properties: { DFIRM_ID: '00001C' }, geometry: null }] };
  return { features: [
    { properties: { FIRM_PAN: '00002C0001A', EFF_DATE: noon('2021-03-04'), DFIRM_ID: '00002C' }, geometry: null },
    { properties: { FIRM_PAN: '00001C0005B', EFF_DATE: noon('2018-03-16'), DFIRM_ID: '00001C' }, geometry: null },
  ] };
};

test('FEMA’s zones are named by their risk', () => {
  const risk = (FLD_ZONE: string, ZONE_SUBTY: string | null, SFHA_TF = 'F') => zoneOf({ FLD_ZONE, ZONE_SUBTY, SFHA_TF })?.title;
  assert.equal(risk('AE', null, 'T'), 'High risk (Zone AE)');
  assert.equal(risk('VE', null, 'T'), 'High risk, with waves (Zone VE)');
  assert.equal(risk('AE', 'FLOODWAY', 'T'), 'Floodway (Zone AE)');
  assert.equal(risk('X', '0.2 PCT ANNUAL CHANCE FLOOD HAZARD'), 'Moderate risk (Zone X)');
  assert.equal(risk('X', '1 PCT DEPTH LESS THAN 1 FOOT'), 'Moderate risk (Zone X)');
  assert.equal(risk('X', 'AREA WITH REDUCED FLOOD RISK DUE TO LEVEE'), 'Behind a levee (Zone X)');
  assert.equal(risk('D', null), 'Risk not studied (Zone D)');
  assert.equal(risk('X', 'AREA OF MINIMAL FLOOD HAZARD'), undefined);
  assert.equal(risk('OPEN WATER', null), undefined);
});

test('a shape is cut to the rectangle', () => {
  const box = [0, 0, 10, 10] as [number, number, number, number];
  assert.deepEqual(cut([[2, 2], [4, 2], [4, 4]], box), [[2, 2], [4, 2], [4, 4]], 'inside, it stays whole');
  assert.deepEqual(cut([[20, 20], [30, 20], [30, 30]], box), [], 'outside, nothing is left');
  assert.deepEqual(cut([[-5, -5], [15, -5], [15, 15], [-5, 15]], box).sort(), [[0, 0], [0, 10], [10, 0], [10, 10]], 'around it, the rectangle is');
  assert.deepEqual(cut([[5, 5], [15, 5], [15, 8], [5, 8]], box), [[5, 5], [10, 5], [10, 8], [5, 8]]);
});

test('each kind of zone on the community’s land becomes one shape, highest risk on top', async () => {
  const found = await floodZones(map.areas, fema([
    zone(HIGH, block(-400, 20, 40, 50)),
    zone(HIGH, block(60, 20, 80, 50)),
    zone(MODERATE, block(-400, 10, 100, 70), block(-400, 20, 40, 50)),
    zone(LOW, block(-400, 70, 400, 400)),
    zone({ ...HIGH, ZONE_SUBTY: 'FLOODWAY' }, block(-20, 0, 5, 200)),
  ]));
  assert.deepEqual(found.geo.features.map((f) => [f.properties.title, f.geometry.coordinates.map((p) => p.length)]), [
    ['Moderate risk (Zone X)', [2]],
    ['High risk (Zone AE)', [1, 1]],
  ], 'low risk isn’t drawn, and neither is a floodway past the community’s edge');
  for (const f of found.geo.features) assert.ok(startsIn(area, f), 'the list has to say which area it is in');
  assert.deepEqual(found.panels, [{ name: '00001C0005B', since: '2018-03-16', zones: true }], 'not the next county’s panel');

  const layer = floodLayer(found, 'board');
  assert.deepEqual(layer.colors, { 'High risk': RISKS['High risk'], 'Moderate risk': RISKS['Moderate risk'] });
  assert.equal(layer.asOf, '2018-03-16');
  assert.match(layer.source!, /panel 00001C0005B$/);
  assert.equal(layer.audience, 'board');
});

test('land with no flood zone gives no shapes, and FEMA’s errors are passed on', async () => {
  const none = await floodZones(map.areas, fema([zone(LOW, block(-400, -400, 400, 400))]));
  assert.deepEqual(none, { geo: { type: 'FeatureCollection', features: [] }, panels: [{ name: '00001C0005B', since: '2018-03-16', zones: false }] });
  await assert.rejects(floodZones(map.areas, async () => ({ error: { message: 'Service is down' } })), /Service is down/);
  await assert.rejects(floodZones(map.areas, async () => ({ features: [], properties: { exceededTransferLimit: true } })), /more zones around "commons" than it sends at once/);
});
