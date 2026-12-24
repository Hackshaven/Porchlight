// What people add to the 3D map: staff's pins, the condition of a fence section, and where a
// request is, which its sender can mark on a form's photo. It lives in the records database and
// only the desk's map shows it. The pack's own map files never change here, and nothing in this
// file renders HTML.

import { local, lonlat } from '../viewer/geo.js';
import type { Database } from './db.ts';
import { splitAddress } from './homes.ts';
import { nearestHome, type BuiltMap, type FlatPhoto, type MapArea, type MapLayer, type Spot } from './map.ts';
import { KINDS, STATUSES, type Kind, type RequestRow, type Status, type Urgency } from './requests.ts';

export const PIN_KINDS = {
  problem: { label: 'Problem', color: '#C8462F' },
  proposal: { label: 'Proposal', color: '#2B62C9' },
  box: { label: 'Box, valve or meter', color: '#1E8F86' },
  note: { label: 'Note', color: '#6E5AA8' },
} as const;
export type PinKind = keyof typeof PIN_KINDS;

const URGENCY: Record<Urgency, { label: string; color: string }> = {
  routine: { label: 'Routine', color: '#4E5F78' },
  soon: { label: 'Soon', color: '#E2A400' },
  urgent: { label: 'Urgent', color: '#C8462F' },
};

export const NOTE_LIMITS = { title: 120, note: 1000 };

export interface PinRow {
  id: number;
  lon: number;
  lat: number;
  kind: PinKind;
  title: string;
  note: string | null;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

export interface FlagRow {
  id: number;
  layer_id: string;
  section_id: string;
  section_title: string;
  state: string;
  note: string | null;
  at: string;
  actor: string;
}

export interface PlaceRow {
  request_id: string;
  lon: number;
  lat: number;
  source: 'map' | 'address' | 'photo';
  at: string;
  /** Who put it there, or 'requester' when the sender marked it. */
  actor: string;
}

type OpenRequest = Pick<RequestRow, 'id' | 'kind' | 'title' | 'status' | 'urgency' | 'where_text' | 'created_at'> & { lon: number | null; lat: number | null; home: string | null };

export interface MapNotes {
  pins: PinRow[];
  /** The newest flag for each section. */
  flags: FlagRow[];
  /** Open requests, placed or not. */
  requests: OpenRequest[];
}

/** Whose requests go on the map: `none` for someone who can't open requests, `shared` without the ones only the board sees. */
export type MapRequests = 'all' | 'shared' | 'none';
const SEEN: Record<MapRequests, string> = { all: '', shared: ' AND r.board_only IS NULL', none: ' AND 0' };

export async function mapNotes(db: Database, show: MapRequests = 'all'): Promise<MapNotes> {
  const pins = db.prepare('SELECT * FROM map_pins WHERE removed_at IS NULL ORDER BY id DESC').all<PinRow>();
  const flags = db.prepare('SELECT * FROM map_flags WHERE id IN (SELECT MAX(id) FROM map_flags GROUP BY layer_id, section_id) ORDER BY id DESC').all<FlagRow>();
  const requests = db
    .prepare(
      `SELECT r.id, r.kind, r.title, r.status, r.urgency, r.where_text, r.created_at, h.label AS home, p.lon, p.lat
       FROM requests r LEFT JOIN map_places p ON p.request_id = r.id LEFT JOIN homes h ON h.id = r.home_id
       WHERE r.status <> 'closed'${SEEN[show]} ORDER BY r.created_at DESC`,
    )
    .all<OpenRequest>();
  return { pins: (await pins).results, flags: (await flags).results, requests: (await requests).results };
}

export async function placeOf(db: Database, requestId: string): Promise<PlaceRow | null> {
  return db.prepare('SELECT * FROM map_places WHERE request_id = ?').bind(requestId).first<PlaceRow>();
}

// ---------- where things are

/** The area a longitude and latitude falls in, and the spot in its own meters. Null when it isn't on the map. */
export function spotOn(map: BuiltMap, lon: number, lat: number): { area: MapArea; spot: Spot } | null {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  for (const area of map.manifest.areas) {
    const spot = local(area, [lon, lat]) as Spot;
    if (spot[0] >= 0 && spot[1] >= 0 && spot[0] <= area.size[0] && spot[1] <= area.size[1]) return { area, spot };
  }
  return null;
}

/** The flat photo a spot is on, if any. */
export function photoOf(map: BuiltMap | undefined, lon: number, lat: number): { area: MapArea; photo: FlatPhoto; spot: Spot } | null {
  if (!map || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  for (const area of map.manifest.areas) {
    const photo = map.manifest.flat?.areas[area.id];
    const spot = local(area, [lon, lat]) as Spot;
    if (photo && onPhoto(photo, spot)) return { area, photo, spot };
  }
  return null;
}

const onPhoto = ({ from, to }: FlatPhoto, [x, y]: Spot) => x >= from[0] && y >= from[1] && x <= to[0] && y <= to[1];

/** Whether the pack has photos from above, so a request can come with a spot marked on one. */
export const hasPhotos = (map: BuiltMap | undefined): boolean => Object.keys(map?.manifest.flat?.areas || {}).length > 0;

/** A spot someone marked on a form's photo, sent as "area:x,y" in the area's meters. Null when it isn't on one. */
export function markedSpot(map: BuiltMap | undefined, sent: string): { area: MapArea; lon: number; lat: number } | null {
  const [, id, x, y] = /^([a-z0-9-]{1,64}):(\d{1,5}(?:\.\d{1,2})?),(\d{1,5}(?:\.\d{1,2})?)$/.exec(sent) || [];
  const area = map?.manifest.areas.find((a) => a.id === id);
  const photo = area && map!.manifest.flat?.areas[area.id];
  if (!photo || !onPhoto(photo, [Number(x), Number(y)])) return null;
  const [lon, lat] = lonlat(area, [Number(x), Number(y)]);
  return { area, lon: round(lon), lat: round(lat) };
}

export function nearWords(map: BuiltMap, lon: number, lat: number): string | undefined {
  const on = spotOn(map, lon, lat);
  return on ? nearestHome(on.area, on.spot) : undefined;
}

/** Every address on the map, for choosing one from a list. The value is "area:number". */
export const addressChoices = (map: BuiltMap): Array<{ value: string; name: string }> =>
  map.manifest.areas.flatMap((a) => a.addresses.map((h, i) => ({ value: `${a.id}:${i}`, name: h.name })));

/** Each map's choices by house number and street, so a long list of requests is quick to match. */
const byAddress = new WeakMap<BuiltMap, Map<string, string>>();
const addressKey = (text: string) => {
  const a = splitAddress(text);
  return a && `${a.number} ${a.street}`;
};

/** The choice that matches an address someone typed, or '' when none does. */
export function addressChoice(map: BuiltMap, ...typed: Array<string | null | undefined>): string {
  let known = byAddress.get(map);
  if (!known) {
    known = new Map();
    for (const { value, name } of addressChoices(map)) {
      const key = addressKey(name);
      if (key && !known.has(key)) known.set(key, value);
    }
    byAddress.set(map, known);
  }
  for (const text of typed) {
    const found = known.get((text && addressKey(text)) || '');
    if (found) return found;
  }
  return '';
}

export function addressPlace(map: BuiltMap, choice: string): [number, number] | null {
  const [id, i] = choice.split(':');
  const area = map.manifest.areas.find((a) => a.id === id);
  const home = area && /^\d{1,5}$/.test(i || '') ? area.addresses[Number(i)] : undefined;
  return home ? (lonlat(area!, [home.x, home.y]) as [number, number]) : null;
}

// ---------- changes

export type SaveResult = { problem: string; status: 409 | 422 } | { saved: { kind: 'pin' | 'flag' | 'request'; id: string } };

const refuse = (problem: string, status: 409 | 422 = 422): SaveResult => ({ problem, status });
const OFF_MAP = "That spot isn't on the map.";
const NO_REQUEST = 'That request no longer exists.';
const CHANGED = 'Someone else changed this since you opened it. Close this card and open it again to see what they wrote.';
/** About 1 cm. Anything finer is noise. */
const round = (degrees: number) => Math.round(degrees * 1e7) / 1e7;

/**
 * Makes one change from the map's own forms and logs who did it. Pins and flags carry `seen`,
 * the version the person was looking at, so two people can't overwrite each other unnoticed.
 * `show` is which requests this person may read, and so may place.
 */
export async function saveNote(db: Database, map: BuiltMap, actor: string, form: FormData, now = new Date(), show: MapRequests = 'all'): Promise<SaveResult> {
  const get = (k: string) => String(form.get(k) ?? '').trim();
  const [lon, lat] = ['lon', 'lat'].map((k) => (get(k) ? round(Number(get(k))) : NaN));
  const note = get('note').replace(/\r\n?/g, '\n');
  if (note.length > NOTE_LIMITS.note) return refuse(`Keep the note under ${NOTE_LIMITS.note} characters.`);

  const act = get('do');

  switch (act) {
    case 'pin': {
      const kind = get('kind');
      const title = get('title').replace(/\s+/g, ' ');
      if (!Object.hasOwn(PIN_KINDS, kind)) return refuse('Choose what kind of pin it is.');
      if (!title) return refuse('Give the pin a name.');
      if (title.length > NOTE_LIMITS.title) return refuse(`Keep the name under ${NOTE_LIMITS.title} characters.`);
      if (!spotOn(map, lon, lat)) return refuse(OFF_MAP);
      const pin = { lon, lat, kind: kind as PinKind, title, note };
      return get('id') ? changePin(db, actor, Number(get('id')) || 0, get('seen'), pin, now) : addPin(db, actor, pin, now);
    }
    case 'pin-remove':
      return removePin(db, actor, Number(get('id')) || 0, get('seen'), now);
    case 'pin-restore':
      return restorePin(db, actor, Number(get('id')) || 0, now);
    case 'flag':
      return flagSection(db, map, actor, { layer: get('layer'), section: get('section'), state: get('state'), note, seen: Number(get('seen')) || 0 }, now);
    case 'place':
      return placeRequest(db, map, actor, get('request'), lon, lat, 'map', now, show);
    case 'unplace':
      return unplaceRequest(db, actor, get('request'), now, show);
  }
  return refuse('Unknown action.');
}

type Pin = Pick<PinRow, 'lon' | 'lat' | 'kind' | 'title'> & { note: string };

const LOG = 'INSERT INTO audit_log (at, actor, action, target)';
/** The log keeps whole seconds; pins keep milliseconds, because a pin's `updated_at` is also its version. */
const seconds = (now: Date) => now.toISOString().slice(0, 19) + 'Z';

async function addPin(db: Database, actor: string, p: Pin, now: Date): Promise<SaveResult> {
  const at = now.toISOString();
  const [added] = await db.batch<{ id: number }>([
    db
      .prepare('INSERT INTO map_pins (lon, lat, kind, title, note, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(p.lon, p.lat, p.kind, p.title, p.note || null, at, actor, at, actor),
    db.prepare(`${LOG} SELECT ?, ?, 'map:pin-add', 'pin ' || MAX(id) FROM map_pins`).bind(seconds(now), actor),
  ]);
  return { saved: { kind: 'pin', id: String(added.results[0].id) } };
}

/** Changes a pin only if it is still as the person saw it. The log goes first, while the old version still matches. */
async function editPin(db: Database, actor: string, id: number, seen: string, action: string, set: string, values: unknown[], now: Date): Promise<SaveResult> {
  const at = now.toISOString();
  const same = 'WHERE id = ? AND updated_at = ? AND removed_at IS NULL';
  const [, changed] = await db.batch([
    db.prepare(`${LOG} SELECT ?, ?, ?, 'pin ' || id FROM map_pins ${same}`).bind(seconds(now), actor, action, id, seen),
    db.prepare(`UPDATE map_pins SET ${set}, updated_at = ?, updated_by = ? ${same} RETURNING id`).bind(...values, at, actor, id, seen),
  ]);
  return changed.results.length ? { saved: { kind: 'pin', id: String(id) } } : refuse(CHANGED, 409);
}

const changePin = (db: Database, actor: string, id: number, seen: string, p: Pin, now: Date) =>
  editPin(db, actor, id, seen, 'map:pin-change', 'lon = ?, lat = ?, kind = ?, title = ?, note = ?', [p.lon, p.lat, p.kind, p.title, p.note || null], now);

const removePin = (db: Database, actor: string, id: number, seen: string, now: Date) =>
  editPin(db, actor, id, seen, 'map:pin-remove', 'removed_at = ?, removed_by = ?', [now.toISOString(), actor], now);

/** Undo for a removal. Putting back a pin that is already there changes nothing. */
async function restorePin(db: Database, actor: string, id: number, now: Date): Promise<SaveResult> {
  if (!(await db.prepare('SELECT id FROM map_pins WHERE id = ?').bind(id).first())) return refuse('That pin no longer exists.');
  await db.batch([
    db.prepare(`${LOG} SELECT ?, ?, 'map:pin-restore', 'pin ' || id FROM map_pins WHERE id = ? AND removed_at IS NOT NULL`).bind(seconds(now), actor, id),
    db.prepare('UPDATE map_pins SET removed_at = NULL, removed_by = NULL, updated_at = ?, updated_by = ? WHERE id = ? AND removed_at IS NOT NULL').bind(now.toISOString(), actor, id),
  ]);
  return { saved: { kind: 'pin', id: String(id) } };
}

export interface Flag {
  layer: string;
  section: string;
  state: string;
  note: string;
  /** The newest flag's id when the form was opened, 0 for none. */
  seen: number;
}

export async function flagSection(db: Database, map: BuiltMap, actor: string, f: Flag, now = new Date()): Promise<SaveResult> {
  const layer = map.manifest.layers.find((l) => l.flags && l.id === f.layer);
  const known = map.sections?.[layer?.id || ''] || {};
  if (!layer || !Object.hasOwn(known, f.section)) return refuse("That section isn't on the map.");
  if (!Object.hasOwn(layer.colors || {}, f.state)) return refuse('Choose a condition from the list.');
  const at = seconds(now);
  const newest = '(SELECT COALESCE(MAX(id), 0) FROM map_flags WHERE layer_id = ? AND section_id = ?)';
  const target = `${layer.id} ${f.section}`;
  const [, added] = await db.batch([
    db.prepare(`${LOG} SELECT ?, ?, ?, ? WHERE ${newest} = ?`).bind(at, actor, `map:flag:${f.state}`, target, layer.id, f.section, f.seen),
    db
      .prepare(`INSERT INTO map_flags (layer_id, section_id, section_title, state, note, at, actor) SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${newest} = ? RETURNING id`)
      .bind(layer.id, f.section, known[f.section].title, f.state, f.note || null, at, actor, layer.id, f.section, f.seen),
  ]);
  return added.results.length ? { saved: { kind: 'flag', id: f.section } } : refuse(CHANGED, 409);
}

/** Puts a request on the map, or moves it, if this person may still read it. Also used by the desk's own page for the request. */
export async function placeRequest(db: Database, map: BuiltMap, actor: string, id: string, lon: number, lat: number, source: PlaceRow['source'], now = new Date(), show: MapRequests = 'all'): Promise<SaveResult> {
  if (!spotOn(map, lon, lat)) return refuse(OFF_MAP);
  const at = seconds(now);
  const its = `FROM requests r WHERE r.id = ?${SEEN[show]}`;
  const [placed] = await db.batch([
    db
      .prepare(
        `INSERT INTO map_places (request_id, lon, lat, source, at, actor) SELECT r.id, ?, ?, ?, ?, ? ${its}
         ON CONFLICT(request_id) DO UPDATE SET lon = excluded.lon, lat = excluded.lat, source = excluded.source, at = excluded.at, actor = excluded.actor RETURNING request_id`,
      )
      .bind(round(lon), round(lat), source, at, actor, id),
    db.prepare(`${LOG} SELECT ?, ?, ?, r.id ${its}`).bind(at, actor, `map:place:${source}`, id),
  ]);
  if (!placed.results.length) return refuse(NO_REQUEST);
  return { saved: { kind: 'request', id } };
}

/** Takes a request off the map, if this person may still read it. One that isn't on it stays off. */
export async function unplaceRequest(db: Database, actor: string, id: string, now = new Date(), show: MapRequests = 'all'): Promise<SaveResult> {
  const at = seconds(now);
  const its = `FROM requests r WHERE r.id = ?${SEEN[show]}`;
  const [seen] = await db.batch([
    db.prepare(`SELECT r.id ${its}`).bind(id),
    db.prepare(`${LOG} SELECT ?, ?, 'map:unplace', request_id FROM map_places WHERE request_id IN (SELECT r.id ${its})`).bind(at, actor, id),
    db.prepare(`DELETE FROM map_places WHERE request_id IN (SELECT r.id ${its})`).bind(id),
  ]);
  if (!seen.results.length) return refuse(NO_REQUEST);
  return { saved: { kind: 'request', id } };
}

// ---------- what the viewer gets

const point = (lon: number, lat: number, properties: Record<string, unknown>) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });

/** "M7" for M-0007. Past two digits only the letter fits on a pin; its card has the whole number. */
const short = (id: string) => (Number(id.slice(2)) < 100 ? `${id[0]}${Number(id.slice(2))}` : id[0]);

const words = (r: OpenRequest) => ({
  id: r.id,
  title: r.title,
  about: KINDS[r.kind as Kind].label,
  status: STATUSES[r.status as Status],
  urgency: URGENCY[r.urgency].label,
  where: r.where_text || r.home || '',
  sent: r.created_at,
});

/** Whether a request has a spot that is still on the map, which could have been redrawn since. */
export const isPlaced = (map: BuiltMap, r: Pick<OpenRequest, 'lon' | 'lat'>): boolean => r.lon !== null && r.lat !== null && spotOn(map, r.lon, r.lat) !== null;

/** Two layers like any other in the map, the newest flag of each section by layer, and the open requests with no place yet. */
export function notesForViewer(map: BuiltMap, { pins, flags, requests }: MapNotes) {
  const placed = requests.filter((r) => isPlaced(map, r));
  const colors = (list: Array<{ label: string; color: string }>) => Object.fromEntries(list.map((k) => [k.label, k.color]));
  const layer = (added: string, name: string, by: string, key: Record<string, string>, features: unknown[]): Partial<MapLayer> & Record<string, unknown> => ({
    id: `added-${added}`, added, group: 'Added by the board', name, kind: 'points', audience: 'board', on: true, by, colors: key, geo: { type: 'FeatureCollection', features },
  });
  const byLayer: Record<string, Record<string, Pick<FlagRow, 'id' | 'state' | 'note' | 'at' | 'actor'>>> = {};
  for (const { layer_id, section_id, id, state, note, at, actor } of flags) (byLayer[layer_id] ??= {})[section_id] = { id, state, note, at, actor };
  return {
    layers: [
      layer('pins', 'Pins', 'kind', colors(Object.values(PIN_KINDS)), pins.map((p) => point(p.lon, p.lat, { ...p, n: p.id, kind: PIN_KINDS[p.kind].label, value: p.kind }))),
      layer('requests', 'Open requests', 'urgency', colors(Object.values(URGENCY)), placed.map((r) => point(r.lon!, r.lat!, { ...words(r), n: short(r.id) }))),
    ],
    kinds: Object.entries(PIN_KINDS).map(([value, { label }]) => ({ value, label })),
    flags: byLayer,
    unplaced: requests.filter((r) => !placed.includes(r)).map((r) => ({ ...words(r), at: addressPlace(map, addressChoice(map, r.where_text, r.home)) })),
  };
}
