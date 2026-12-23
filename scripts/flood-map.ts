// Puts FEMA's flood zones on a community's 3D map (docs/map.md, "Flood zones").
//
//   PACK_DIR=../my-settings/pack node scripts/flood-map.ts
//
// It asks FEMA for the zones around each area in the pack's map/map.json, cuts them to the
// area, and writes map/flood-zones.json. Then it prints the layer to put in map.json, or
// what to change in the one that's there. FEMA's data is free to use, for the US only.
// Run it again when FEMA puts a new map in force.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MapArea, MapLayer, MapManifest, Spot } from '../src/map.ts';
import { inside, local, lonlat } from '../viewer/geo.js';
import { FEMA, download } from './download.ts';

const FILE = 'flood-zones.json';
/** Zones that cover less of a community than this, in square meters, are only the ragged edge of a neighbor's. */
const LEAST = 10;
/** How many spots of a community's land to look up when asking which study it is in. */
const SPOTS = 40;

/** Each kind of zone, with the color it's painted, from the least risk to the most. */
export const RISKS: Record<string, string> = {
  'Risk not studied': '#8D8A82',
  'Behind a levee': '#8C6BB1',
  'Moderate risk': '#E2A400',
  'High risk': '#C8462F',
  Floodway: '#7A1F3D',
};

interface Zone {
  risk: string;
  title: string;
  detail: string;
}

/** What one of FEMA's zones means, or null for land outside every flood zone. */
export function zoneOf(a: Record<string, unknown>): Zone | null {
  const zone = String(a.FLD_ZONE || '');
  const note = String(a.ZONE_SUBTY || '').toUpperCase();
  const as = (risk: string, detail: string, more = '') => ({ risk, title: `${risk}${more} (Zone ${zone})`, detail });
  if (a.SFHA_TF === 'T') {
    if (note.includes('FLOODWAY')) return as('Floodway', 'The channel, and the land beside it that has to stay open so a flood can pass. Building or adding fill here is tightly limited.');
    return as('High risk', 'FEMA gives this land at least a 1 in 100 chance of flooding in any year, which comes to about 1 in 4 over a 30-year mortgage. Most lenders must require flood insurance on a building here.', zone.startsWith('V') ? ', with waves' : '');
  }
  if (zone === 'D') return as('Risk not studied', 'FEMA has not worked out how likely a flood is here.');
  if (note.includes('LEVEE')) return as('Behind a levee', 'A levee lowers the risk here. The land can still flood if water goes over the levee or breaks it.');
  if (/^(0\.2|1) PCT/.test(note)) return as('Moderate risk', 'Outside the high-risk area, but a larger or a shallow flood can reach it. Lenders don’t have to require flood insurance here.');
  return null;
}

/** Cuts a ring to a rectangle, one side at a time. */
export function cut(ring: Spot[], [x0, y0, x1, y1]: [number, number, number, number]): Spot[] {
  const sides: Array<[axis: 0 | 1, edge: number, keep: 1 | -1]> = [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]];
  return sides.reduce((points, [axis, edge, keep]) => {
    const past = (p: Spot) => (p[axis] - edge) * keep;
    return points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length];
      const [a, b] = [past(p), past(q)];
      const kept = a >= 0 ? [p] : [];
      if (a >= 0 === b >= 0) return kept;
      const t = a / (a - b);
      const crossing: Spot = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      crossing[axis] = edge;
      return [...kept, crossing];
    });
  }, ring);
}

/** Whether a spot is on any of these polygons. A spot in a hole is not. */
const on = (polygons: Spot[][][], [x, y]: Spot) => polygons.some((rings) => rings.filter((ring) => inside(ring, x, y)).length % 2 === 1);
/** Whether polygons cover enough of a piece of land to count. The land is given as spots a meter apart. */
const covers = (polygons: Spot[][][], land: Spot[]) => land.filter((spot) => on(polygons, spot)).length >= LEAST;

interface Found {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: any } | null;
}
export interface Answer {
  error?: { message?: string };
  exceededTransferLimit?: boolean;
  properties?: { exceededTransferLimit?: boolean };
  features?: Found[];
}
/** FEMA's map layers: the flood zones and the map panels. */
type Source = 28 | 3;
/** Asks one of them what is at some spots, or anywhere in the box around them when `shapes` is set. Then the answer has outlines, and leaves out the land with little risk. Spots are longitude and latitude. */
export type Ask = (layer: Source, spots: Spot[], fields: string, shapes: boolean) => Promise<Answer>;

export interface Panel {
  name: string;
  /** The day its map came into force. */
  since: string;
  /** Whether any of the community's flood zones are on it. */
  zones: boolean;
}

/** The zones on each area's land, one feature for each kind in each area, and the map panels they come from. */
export async function floodZones(areas: MapArea[], ask: Ask) {
  const features: Array<{ type: 'Feature'; properties: Zone; geometry: { type: 'MultiPolygon'; coordinates: Spot[][][] } }> = [];
  const panels: Panel[] = [];
  for (const a of areas) {
    const read = async (layer: Source, spots: Spot[], fields: string, shapes = false) => {
      const answer = await ask(layer, spots.map((p) => lonlat(a, p) as Spot), fields, shapes);
      if (!answer.features) throw new Error(answer.error?.message || 'FEMA’s answer had no features in it');
      if (answer.exceededTransferLimit || answer.properties?.exceededTransferLimit) throw new Error(`FEMA has more around "${a.id}" than it sends at once`);
      return answer.features;
    };
    // A meter in from the edge, so that every shape starts inside its area.
    const [x1, y1] = [a.size[0] - 1, a.size[1] - 1];
    const box: Spot[] = [[1, 1], [x1, 1], [x1, y1], [1, y1]];
    /** A shape's polygons in the area's meters, cut to the area. */
    const here = ({ geometry: g }: Found): Spot[][][] => (!g ? [] : g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates])
      .map((rings: Spot[][]) => rings.map((ring) => cut(ring.slice(0, -1).map((p) => local(a, p) as Spot), [1, 1, x1, y1])).filter((ring) => ring.length > 2))
      .filter((rings: Spot[][]) => rings.length);
    const land: Spot[] = [];
    for (let x = 0.5; x < a.size[0]; x++) for (let y = 0.5; y < a.size[1]; y++) if (inside(a.outline, x, y)) land.push([x, y]);

    const found = new Map<string, { zone: Zone; polygons: Spot[][][]; studies: unknown[] }>();
    for (const f of await read(28, box, 'FLD_ZONE,ZONE_SUBTY,SFHA_TF,DFIRM_ID', true)) {
      const zone = zoneOf(f.properties);
      const polygons = here(f);
      if (!zone || !polygons.length) continue;
      const mine = found.get(zone.title) || { zone, polygons: [], studies: [] };
      found.set(zone.title, mine);
      mine.polygons.push(...polygons);
      if (covers(polygons, land)) mine.studies.push(f.properties.DFIRM_ID);
    }
    const order = Object.keys(RISKS);
    const drawn = [...found.values()].filter(({ polygons }) => covers(polygons, land)).sort((p, q) => order.indexOf(p.zone.risk) - order.indexOf(q.zone.risk));
    for (const { zone, polygons } of drawn) {
      const coordinates = polygons.map((rings) => rings.map((ring) => [...ring, ring[0]].map((p) => lonlat(a, p).map((n) => Number(n.toFixed(7))) as Spot)));
      features.push({ type: 'Feature', properties: zone, geometry: { type: 'MultiPolygon', coordinates } });
    }

    // A neighboring county's panels can reach over the line, so only the ones from the same study as the land's zones count.
    const some = land.filter((_, i) => i % Math.ceil(land.length / SPOTS) === 0);
    const studies = new Set([...drawn.flatMap((d) => d.studies), ...(await read(28, some, 'DFIRM_ID')).map((f) => f.properties.DFIRM_ID)]);
    for (const f of await read(3, box, 'FIRM_PAN,EFF_DATE,DFIRM_ID', true)) {
      const { FIRM_PAN: name, EFF_DATE: since, DFIRM_ID: study } = f.properties;
      const sheet = here(f);
      if (!studies.has(study) || typeof since !== 'number' || !covers(sheet, land)) continue;
      const panel = panels.find((q) => q.name === name) || { name: String(name), since: new Date(since).toISOString().slice(0, 10), zones: false };
      if (!panels.includes(panel)) panels.push(panel);
      panel.zones ||= drawn.some((d) => covers(sheet, land.filter((spot) => on(d.polygons, spot))));
    }
  }
  return { geo: { type: 'FeatureCollection' as const, features }, panels };
}

/** The layer for map.json. */
export function floodLayer({ geo, panels }: Awaited<ReturnType<typeof floodZones>>, audience: MapLayer['audience']): MapLayer {
  const drawn = panels.filter((p) => p.zones);
  const used = new Set(geo.features.map((f) => f.properties.risk));
  return {
    id: 'flood', group: 'Water', name: 'FEMA flood zones', kind: 'shapes', audience, data: FILE,
    by: 'risk', colors: Object.fromEntries(Object.entries(RISKS).filter(([risk]) => used.has(risk)).reverse()),
    opacity: 0.42, edge: true, homes: true,
    source: `FEMA’s National Flood Hazard Layer${drawn.length ? `, ${drawn.length > 1 ? 'panels' : 'panel'} ${drawn.map((p) => p.name).join(' and ')}` : ''}`,
    asOf: drawn.map((p) => p.since).sort().at(-1),
    note: 'Tap a home to see which zone its building stands on. FEMA’s lines can be off by several feet, and a letter from FEMA can take one building out of a zone.',
  };
}

async function main(): Promise<void> {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const folder = join(resolve(process.env.PACK_DIR || join(root, 'packs', 'demo')), 'map');
  if (!existsSync(join(folder, 'map.json'))) throw new Error(`There is no map.json in ${folder}`);
  const map = JSON.parse(readFileSync(join(folder, 'map.json'), 'utf8')) as MapManifest;
  const found = await floodZones(map.areas, async (layer, spots, fields, shapes) => {
    const wanted = shapes && layer === 28 ? "SFHA_TF='T' OR FLD_ZONE='D' OR ZONE_SUBTY<>'AREA OF MINIMAL FLOOD HAZARD'" : '1=1';
    const points = spots.map((p) => p.map((n) => Number(n.toFixed(7))));
    const [lon, lat] = [0, 1].map((k) => points.map((p) => p[k]));
    const place = shapes
      ? { geometry: [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)].join(','), geometryType: 'esriGeometryEnvelope' }
      : { geometry: JSON.stringify({ points }), geometryType: 'esriGeometryMultipoint' };
    const query = new URLSearchParams({ where: wanted, ...place, inSR: '4326', outSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: fields, returnGeometry: String(shapes), f: 'geojson' });
    const answer = await download(`${FEMA}/${layer}/query?${query}`);
    if (!answer) throw new Error('FEMA’s flood map service has moved');
    return JSON.parse(answer.toString('utf8')) as Answer;
  });
  if (!found.panels.length && !found.geo.features.length) return void console.log('FEMA has no digital flood map for this place.');
  const since = found.panels.map((p) => `${p.name}, in force since ${p.since}`).join('; ');
  if (!found.geo.features.length) return void console.log(`FEMA maps no flood zone on this land (${since}), so there is nothing to draw. If map.json has a flood layer, take it out.`);
  writeFileSync(join(folder, FILE), JSON.stringify(found.geo));
  console.log(`Wrote ${join(folder, FILE)}: ${found.geo.features.map((f) => f.properties.title).join(', ')}. FEMA panel ${since || 'not found'}.`);
  const layer = floodLayer(found, map.audience);
  const old = map.layers.find((l) => l.data === FILE);
  if (!old) return void console.log(`Put this in the layers of map.json, and choose who may see it:\n\n${JSON.stringify(layer, null, 2)}\n`);
  if (layer.asOf && old.asOf !== layer.asOf) console.log(`FEMA’s map is newer than the one in map.json. Change the layer’s asOf to ${layer.asOf} and its source to "${layer.source}".`);
  const missing = Object.keys(layer.colors!).filter((risk) => !old.colors?.[risk]);
  if (missing.length) console.log(`Add to the layer’s colors: ${missing.map((risk) => `"${risk}": "${RISKS[risk]}"`).join(', ')}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
