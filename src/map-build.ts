// Turns a community's map/ folder into what the app serves: checks map.json and every
// file it names, gives each file an unguessable name, notes who may fetch it, and writes
// the plain list that sits beside the map. Runs only in scripts/build-pack.ts.

import { createHash } from 'node:crypto';
import { artPathProblem, imageSize } from './art.ts';
import { LAYER_KINDS, MAP_AUDIENCES, nearestHome, rank, type AreaItems, type BuiltMap, type MapArea, type MapAudience, type MapItem, type MapLayer, type MapManifest, type MapSection, type MapSpot, type TreeList } from './map.ts';
import type { Pack } from './types.ts';
// The viewer's own plain functions, so the list and the picture always agree.
import { FENCE_KINDS } from '../viewer/fence-kinds.js';
import { local, shapeProblem, standsOn, startsIn } from '../viewer/geo.js';
import { PIN_ICONS, degrees, heart, homeKey } from '../viewer/places.js';
import { LISTS_DISAGREE, compareKey, isCone, listById, nameOn, treeMode } from '../viewer/treelists.js';

/** Cloudflare's limit for one static file is 25 MiB. Keep well under it: phones have to load these. */
export const MAP_FILE_MAX = 10_000_000;

const HEX = /^#[0-9a-fA-F]{6}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const TYPES = /\.(json|png|jpg|webp)$/;
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** Reads a file in the map folder, or gives undefined when it isn't there. */
export type ReadMapFile = (path: string) => Uint8Array | undefined;

interface Feature {
  properties: Record<string, any>;
  geometry: { type: string; coordinates: any } | null;
}

export interface MapBuild {
  map?: Omit<BuiltMap, 'viewer'>;
  /** What to write to the site's static files, by public name. */
  output: Map<string, Uint8Array>;
  errors: string[];
}

export function buildMap(source: MapManifest, pack: Pick<Pack, 'community' | 'paint'>, read: ReadMapFile): MapBuild {
  const manifest = structuredClone(source);
  const errors = checkManifest(manifest, pack);
  if (!errors.length) errors.push(...flatProblems(manifest, read));
  const output = new Map<string, Uint8Array>();
  if (errors.length) return { output, errors };

  // Who may fetch a file: the most open audience that uses it, but never more open than the map.
  const files: Record<string, MapAudience> = {};
  const loaded = new Map<string, Uint8Array>();
  const parsed = new Map<string, any>();
  /** Reads and checks a file. What is wrong with it goes to the errors. */
  const load = (path: string, where: string): Uint8Array | undefined => {
    if (loaded.has(path)) return loaded.get(path);
    const outside = pathProblem(path);
    const bytes = outside ? undefined : read(path);
    const problem = outside || fileProblem(path, bytes);
    if (problem || !bytes) return void errors.push(`${where}: ${path} ${problem}`);
    if (path.endsWith('.json')) {
      try {
        parsed.set(path, JSON.parse(new TextDecoder().decode(bytes)));
      } catch {
        return void errors.push(`${where}: ${path} is not valid JSON`);
      }
    }
    loaded.set(path, bytes);
    return bytes;
  };
  const serve = (bytes: Uint8Array, type: string, audience: MapAudience): string => {
    const level = rank(audience) < rank(manifest.audience) ? manifest.audience : audience;
    const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${type}`;
    output.set(name, bytes);
    if (!(name in files) || rank(level) < rank(files[name])) files[name] = level;
    return name;
  };
  const serveJson = (value: unknown, audience: MapAudience) => serve(new TextEncoder().encode(JSON.stringify(value)), 'json', audience);
  const use = (path: string, where: string, audience: MapAudience): string => {
    const bytes = load(path, where);
    return bytes ? serve(bytes, path.split('.').pop()!, audience) : path;
  };

  const listing: Listing = { manifest, areas: {}, layers: {} };
  for (const a of manifest.areas) {
    const { trees, things, ...plain } = a.files;
    const buildings = a.files.buildings;
    const where = `map area "${a.id}"`;
    for (const [key, path] of Object.entries(plain)) a.files[key as 'ground'] = use(path, where, manifest.audience);
    if (a.around?.models) a.around.models = use(a.around.models, where, manifest.audience);
    load(trees, where);
    if (things) load(things, where);
    listing.areas[a.id] = { trees: parsed.get(trees) || [], buildings: parsed.get(buildings) || [], things: (things && parsed.get(things)?.items) || [] };
    // What fewer people may read is taken out of the file everyone gets, and goes in one of its own.
    const kept = (manifest.trees?.lists || []).filter((l) => isStricter(manifest, l));
    if (!kept.length || !Array.isArray(parsed.get(trees))) a.files.trees = use(trees, where, manifest.audience);
    else {
      a.files.trees = serveJson(withoutNames(parsed.get(trees), manifest.trees!, kept), manifest.audience);
      for (const l of kept) (l.files ??= {})[a.id] = serveJson(parsed.get(trees).map((t: any) => t.names?.[l.id] ?? 0), l.audience!);
    }
    if (things) {
      const { items = [], ...shared } = parsed.get(things) || {};
      if (manifest.audience === 'board' || !items.some((t: any) => t?.board)) a.files.things = use(things, where, manifest.audience);
      else {
        a.files.things = serveJson({ ...shared, items: items.map(({ board, ...t }: any) => t) }, manifest.audience);
        a.files.more = serveJson(items.map((t: any) => t.board ?? 0), 'board');
      }
    }
    if (parsed.has(buildings)) errors.push(...buildingProblems(a, parsed.get(buildings), manifest));
  }
  for (const l of manifest.layers) {
    const where = `map layer "${l.id}"`;
    const perArea = (group: Record<string, string>) => Object.fromEntries(Object.entries(group).map(([id, path]) => [id, use(path, where, l.audience)]));
    const entry: LayerFiles = {};
    if (typeof l.data === 'string') {
      const path = l.data;
      l.data = use(path, where, l.audience);
      entry.file = path;
      entry.geo = parsed.get(path);
    } else if (l.data) l.data = perArea(l.data);
    if (l.mask) l.mask = perArea(l.mask);
    if (l.facts) {
      const path = l.facts;
      l.facts = use(path, where, l.audience);
      entry.facts = parsed.get(path);
    }
    if (l.near) {
      const paths = l.near;
      l.near = perArea(paths);
      entry.near = Object.fromEntries(Object.entries(paths).map(([id, path]) => [id, parsed.get(path) || []]));
    }
    listing.layers[l.id] = entry;
  }
  if (errors.length) return { output, errors };
  for (const l of manifest.layers) errors.push(...layerDataProblems(l, listing, files));
  if (errors.length) return { output, errors };

  const items: Record<string, MapItem[]> = {};
  for (const l of manifest.layers) {
    const list = itemsOf(l, listing);
    if (list.length) items[l.id] = list;
  }
  const insideAt = (level: MapAudience) => Object.fromEntries(manifest.areas.map((a) => [a.id, areaItems(a, listing, pack, level)]));
  const inside = insideAt(manifest.audience);
  const insideFor: NonNullable<BuiltMap['insideFor']> = {};
  let before = JSON.stringify(inside);
  for (const level of MAP_AUDIENCES.slice(rank(manifest.audience) + 1)) {
    const own = insideAt(level);
    if (JSON.stringify(own) !== before) insideFor[level] = own;
    before = JSON.stringify(own);
  }
  const sections = Object.fromEntries(manifest.layers.filter((l) => l.flags).map((l) => [l.id, sectionsOf(l, listing)]));
  return { map: { manifest, files, items, inside, ...(Object.keys(insideFor).length ? { insideFor } : {}), spots: spotsOf(listing), sections }, output, errors };
}

/** Whether a tree list is for fewer people than the map. */
const isStricter = (m: MapManifest, l: TreeList): boolean => rank(l.audience || m.audience) > rank(m.audience);

/** The trees without what some lists call them. A name can decide a tree's shape, so the shape is written down first. */
function withoutNames(trees: any[], lists: NonNullable<MapManifest['trees']>, kept: TreeList[]): any[] {
  const gone = new Set(kept.map((l) => l.id));
  return trees.map(({ names, ...t }) => {
    const left = Object.entries(names || {}).filter(([id]) => !gone.has(id));
    return { ...t, cone: isCone(lists, { ...t, names }), ...(left.length ? { names: Object.fromEntries(left) } : {}) };
  });
}

/** Every place and home by its key, for links and for news. */
function spotsOf({ manifest, layers }: Listing): Record<string, MapSpot> {
  const spots: Record<string, MapSpot> = {};
  for (const l of manifest.layers.filter((q) => q.places)) {
    for (const f of layers[l.id].geo?.features || []) {
      const a = manifest.areas.find((q) => startsIn(q, f))!;
      const { x, y } = heart(a, f as { geometry: { type: string; coordinates: any } });
      spots[f.properties.id] = { title: f.properties.title, area: a.id, at: degrees(a, x, y) as [number, number], audience: rank(l.audience) < rank(manifest.audience) ? manifest.audience : l.audience, layer: l.id, ...(f.properties.arrive ? { arrive: f.properties.arrive } : {}) };
    }
  }
  for (const a of manifest.areas) for (const h of a.addresses) spots[homeKey(h.name)] ??= { title: h.name, area: a.id, at: degrees(a, h.x, h.y) as [number, number], audience: manifest.audience };
  return spots;
}

// ---------- checks

function pathProblem(path: string): string | null {
  if (!isText(path) || path.startsWith('/') || path.includes('\\') || path.split('/').includes('..')) return 'must be a path inside the map folder';
  return TYPES.test(path) ? null : 'must be a .json, .png, .jpg or .webp file';
}

function fileProblem(path: string, bytes: Uint8Array | undefined): string | null {
  if (!bytes) return 'is missing';
  if (bytes.length > MAP_FILE_MAX) return `is over ${MAP_FILE_MAX / 1_000_000} MB; make it smaller`;
  if (!path.endsWith('.json') && !imageSize(bytes, path)) return "isn't a readable picture of the type its name says";
  return null;
}

function checkManifest(m: MapManifest, pack: Pick<Pack, 'community'>): string[] {
  const errors: string[] = [];
  const audience = (value: unknown, where: string) => {
    if (!(MAP_AUDIENCES as readonly unknown[]).includes(value)) errors.push(`${where} needs an audience: ${MAP_AUDIENCES.join(', ')}`);
  };
  const color = (value: unknown, where: string) => {
    if (!HEX.test(String(value))) errors.push(`${where} must be a #rrggbb color`);
  };
  if (m.version !== 1) errors.push('map.json: version must be 1');
  if (!isText(m.title)) errors.push('map.json needs a title');
  audience(m.audience, 'map.json');
  if (!Array.isArray(m.areas) || !m.areas.length) errors.push('map.json needs at least one area');
  if (!Array.isArray(m.layers)) errors.push('map.json needs a list of layers');
  if (errors.length) return errors;

  const seen = new Set<string>();
  const id = (value: string, where: string) => {
    if (!SLUG.test(String(value))) errors.push(`${where} "${value}" needs an id of lower case letters, digits and dashes`);
    if (seen.has(value)) errors.push(`${where} "${value}" is listed twice`);
    seen.add(value);
  };
  for (const a of m.areas) {
    id(a.id, 'map area');
    const where = `map area "${a.id}"`;
    if (!isText(a.name)) errors.push(`${where} needs a name`);
    for (const key of ['origin', 'toLocal', 'size', 'grid', 'outline', 'addresses'] as const) if (!Array.isArray(a[key])) errors.push(`${where} needs ${key}`);
    for (const key of ['terrain', 'ground', 'roofs', 'buildings', 'trees'] as const) if (!isText(a.files?.[key])) errors.push(`${where} needs files.${key}`);
    if (Array.isArray(a.outline) && a.outline.length < 3) errors.push(`${where}: outline needs three or more points`);
    for (const line of a.around?.lines || []) color(line.color, `${where}: around.lines color`);
  }

  seen.clear();
  const areaIds = new Set(m.areas.map((a) => a.id));
  const lists = new Set((m.trees?.lists || []).map((l) => l.id));
  for (const l of m.trees?.lists || []) {
    for (const [name, value] of Object.entries(l.colors || {})) color(value, `tree list "${l.id}": ${name}`);
    if (l.audience !== undefined) audience(l.audience, `tree list "${l.id}"`);
    for (const key of ['other', 'none'] as const) if (!isText(l[key]?.label) || !HEX.test(String(l[key]?.color))) errors.push(`tree list "${l.id}" needs ${key} with a label and a color`);
  }
  for (const l of m.layers) {
    id(l.id, 'map layer');
    const where = `map layer "${l.id}"`;
    if (!isText(l.name) || !isText(l.group)) errors.push(`${where} needs a name and a group`);
    audience(l.audience, where);
    if (!(LAYER_KINDS as readonly string[]).includes(l.kind)) {
      errors.push(`${where} has kind "${l.kind}"; use one of ${LAYER_KINDS.join(', ')}`);
      continue;
    }
    if (l.color !== undefined) color(l.color, `${where}: color`);
    for (const [name, value] of Object.entries(l.colors || {})) color(value, `${where}: colors.${name}`);
    for (const stop of l.ramp || []) color(stop[1], `${where}: ramp`);
    for (const group of [l.mask, l.near, typeof l.data === 'object' ? l.data : undefined]) {
      for (const key of Object.keys(group || {})) if (!areaIds.has(key)) errors.push(`${where} names unknown area "${key}"`);
    }
    const drawn = ['shapes', 'points', 'path', 'fence', 'band', 'grass'].includes(l.kind);
    if (drawn && typeof l.data !== 'string') errors.push(`${where} needs data, the name of a GeoJSON file`);
    if (drawn && !l.color && !l.colors && l.kind !== 'fence') errors.push(`${where} needs color, or by and colors`);
    if (l.colors && l.kind !== 'trees' && !isText(l.by)) errors.push(`${where} has colors, so it needs by: the property they belong to`);
    if (l.kind === 'grid' && (typeof l.data !== 'object' || !l.ramp || l.ramp.length < 2 || !(Number(l.scale) > 0))) errors.push(`${where} needs data for each area, a ramp of two or more colors and a scale`);
    if (l.flags && (!isText(l.quiet) || !l.colors?.[l.quiet])) errors.push(`${where} has flags, so quiet must be one of its colors`);
    if (l.homes && (l.kind !== 'shapes' || typeof l.data !== 'string')) errors.push(`${where} has homes, so it needs to be of kind "shapes" with data`);
    if (l.places && !(['points', 'shapes'].includes(l.kind) && typeof l.data === 'string')) errors.push(`${where} has places, so it needs to be of kind "points" or "shapes" with data`);
    if (l.facts && typeof l.data !== 'string') errors.push(`${where} has facts but no data for them to join`);
    if (l.kind === 'trees') {
      if (!['list', 'compare', 'close'].includes(String(l.mode))) errors.push(`${where} needs mode: list, compare or close`);
      const used = l.mode === 'list' ? [l.list] : l.mode === 'compare' ? l.lists || [undefined] : [];
      if (l.mode === 'compare' && l.lists?.length !== 2) errors.push(`${where} compares two lists; name both in lists`);
      for (const name of used) if (!lists.has(String(name))) errors.push(`${where} names unknown tree list "${name}"`);
      if (l.mode === 'close' && (!l.near || !(Number(l.within) > 0))) errors.push(`${where} needs near and within`);
    }
  }
  for (const kind of ['fence', 'grass', 'show-trees']) {
    if (m.layers.filter((l) => l.kind === kind).length > 1) errors.push(`map.json: only one layer can be of kind "${kind}"`);
  }
  for (const p of m.planned || []) audience(p.audience, `planned layer "${p.name}"`);
  for (const t of m.trust || []) {
    if (typeof t === 'string') continue;
    if (!isText(t?.text)) errors.push('map.json: each line in trust is a sentence, or a text with an audience');
    audience(t?.audience, 'a line in trust');
  }
  const signIn = m.audience === 'residents' || [...m.layers, ...(m.trees?.lists || [])].some((l) => l.audience === 'residents');
  if (signIn && !pack.community?.signIn) errors.push('map.json has parts for residents, so community.signIn is needed for them to sign in');
  return errors;
}

/** The photos people mark a spot on. The build checks their type and size with the pack's other pictures. */
function flatProblems(m: MapManifest, read: ReadMapFile): string[] {
  if (m.flat === undefined) return [];
  const photos = Object.entries(m.flat?.areas || {});
  if (!photos.length) return ['map.json: flat needs areas, with a photo for one or more'];
  return photos.flatMap(([id, photo]) => {
    const where = `flat photo "${id}"`;
    const a = m.areas.find((x) => x.id === id);
    if (!a) return [`${where} names an unknown area`];
    const [x0, y0, x1, y1] = [photo?.from, photo?.to].flatMap((c) => (Array.isArray(c) && c.length === 2 && c.every(Number.isFinite) ? c : [NaN, NaN]));
    if (!(x0 >= 0 && y0 >= 0 && x0 < x1 && y0 < y1 && x1 <= a.size[0] && y1 <= a.size[1])) return [`${where} needs from and to: the southwest and northeast corners of what it shows, in meters, inside the area`];
    const bytes = isText(photo.file) && !artPathProblem(photo.file) ? read(photo.file) : undefined;
    const size = bytes && imageSize(bytes, photo.file);
    return size && Math.abs((size.width * (y1 - y0)) / (size.height * (x1 - x0)) - 1) > 0.01 ? [`${where}: ${photo.file} is ${size.width} by ${size.height} pixels, which isn't the shape of from and to`] : [];
  });
}

function buildingProblems(a: MapArea, buildings: any[], m: MapManifest): string[] {
  const errors: string[] = [];
  const where = `map area "${a.id}"`;
  if (!Array.isArray(buildings)) return [`${where}: the buildings file must be a list`];
  buildings.forEach((b, i) => {
    const n = b?.mesh?.kind?.length;
    if (!n || b.mesh.v?.length !== n * 9 || b.mesh.n?.length !== n * 3 || b.mesh.uv?.length !== n * 6) errors.push(`${where}: building ${i + 1} has a mesh whose lists don't match`);
    for (const value of [b?.body, b?.trim, ...(b?.tones || [])]) if (!HEX.test(String(value))) errors.push(`${where}: building ${i + 1} has a color that is not #rrggbb`);
    if (b?.walls) {
      if (!(Array.isArray(b.parts) && Array.isArray(b.boxes) && b.tones?.length === 10)) errors.push(`${where}: building ${i + 1} has walls, so it needs parts, boxes and ten tones`);
      // a part's casing may be -1, for none
      else if ([...b.walls.map((w: number[]) => w[1]), ...b.parts.flatMap((p: number[]) => [p[1], Math.max(0, p[2])])].some((tone) => !b.tones[tone])) errors.push(`${where}: building ${i + 1} uses a tone it doesn't have; tones are numbered 0 to 9`);
    }
    if (b?.note && !m.buildingNotes?.[b.note]) errors.push(`${where}: building ${i + 1} has note "${b.note}", which is not in buildingNotes`);
  });
  return errors;
}

/** The shapes each kind of layer can draw. Kinds not listed can draw any. */
const SHAPES: Partial<Record<MapLayer['kind'], string[]>> = {
  points: ['Point'],
  path: ['LineString'],
  fence: ['LineString', 'MultiLineString'],
  band: ['LineString', 'MultiLineString'],
  grass: ['MultiPoint'],
};

/** Problems in a layer's own data, and anything that would show a stricter layer's facts to more people. */
function layerDataProblems(l: MapLayer, listing: Listing, files: Record<string, MapAudience>): string[] {
  const errors = audienceProblems(l, listing, files);
  const where = `map layer "${l.id}"`;
  const { geo, facts, file } = listing.layers[l.id];
  if (typeof l.data !== 'string') return errors;
  if (geo?.type !== 'FeatureCollection' || !Array.isArray(geo.features)) return [...errors, `${where}: ${file} is not a GeoJSON FeatureCollection`];
  const features = geo.features as Feature[];
  if (facts) {
    const ids = new Set(features.map((f) => f.properties?.id));
    for (const id of Object.keys(facts)) if (!ids.has(id)) errors.push(`${where}: ${id} in its facts file is not in ${file}`);
  }
  if (l.places) errors.push(...placeProblems(l, features, listing));
  features.forEach((f, i) => {
    const name = f?.properties?.title || `item ${i + 1}`;
    if (!f?.properties) return errors.push(`${where}: ${name} is not a GeoJSON feature`);
    const shape = f.geometry && (shapeProblem(f.geometry) || (SHAPES[l.kind]?.includes(f.geometry.type) === false && `is a ${f.geometry.type}, which a "${l.kind}" layer can't draw`));
    if (shape) return errors.push(`${where}: ${name} ${shape}`);
    if (l.kind === 'fence' && !Object.hasOwn(FENCE_KINDS, f.properties.k)) errors.push(`${where}: ${name} has k "${f.properties.k}"; use one of ${Object.keys(FENCE_KINDS).join(', ')}`);
    if (l.kind === 'path' && !Array.isArray(f.properties.rows)) errors.push(`${where}: ${name} needs rows`);
    const value = l.by && ({ ...f.properties, ...facts?.[f.properties.id] }[l.by] ?? l.quiet);
    if (l.by && l.colors && !Object.hasOwn(l.colors, String(value))) errors.push(`${where}: ${name} has ${l.by} "${value}", which has no color`);
  });
  return errors;
}

/** What keeps a place from being found, linked to or driven to. */
function placeProblems(l: MapLayer, features: Feature[], { manifest, layers }: Listing): string[] {
  const where = `map layer "${l.id}"`;
  const others = manifest.layers.filter((q) => q.places).flatMap((q) => layers[q.id].geo?.features || []).map((f: Feature) => f?.properties?.id);
  return features.flatMap((f, i) => {
    const p = f?.properties || {};
    const name = p.title || `item ${i + 1}`;
    const out: string[] = [];
    if (!isText(p.title)) out.push(`${where}: ${name} needs a title`);
    if (!isText(p.id) || !SLUG.test(p.id) || p.id.startsWith('home-')) out.push(`${where}: ${name} needs an id of lower case letters, digits and dashes that doesn't start with "home-"`);
    else if (others.filter((id) => id === p.id).length > 1) out.push(`${where}: the place id "${p.id}" is used twice`);
    if (p.icon !== undefined && !Object.hasOwn(PIN_ICONS, p.icon)) out.push(`${where}: ${name} has icon "${p.icon}"; use one of ${Object.keys(PIN_ICONS).join(', ')}`);
    if (p.arrive !== undefined && !(Array.isArray(p.arrive) && p.arrive.length === 2 && p.arrive.every(Number.isFinite) && Math.abs(p.arrive[0]) <= 180 && Math.abs(p.arrive[1]) <= 90)) out.push(`${where}: ${name} has arrive, so it must be a longitude and a latitude`);
    if (!f?.geometry || !['Point', 'Polygon'].includes(f.geometry.type)) out.push(`${where}: ${name} needs a Point or a Polygon`);
    else if (!shapeProblem(f.geometry) && !manifest.areas.some((a) => startsIn(a, f))) out.push(`${where}: ${name} is not in any of the areas`);
    return out;
  });
}

/**
 * Whether everything a layer shows is really kept to its audience. A layer's name is only
 * in the manifest of people who may see it, but a file, or a part of map.json, that more
 * people get would still give its content away.
 */
function audienceProblems(l: MapLayer, { manifest, layers }: Listing, files: Record<string, MapAudience>): string[] {
  const errors: string[] = [];
  const where = `map layer "${l.id}" is for the ${l.audience}, but`;
  const tree = l.kind === 'trees' ? (l.mode === 'list' ? [l.list] : l.mode === 'compare' ? l.lists || [] : []).map((id) => listById(manifest.trees, id)!) : [];
  const closed = tree.filter((q) => rank(q.audience || manifest.audience) > Math.max(rank(l.audience), rank(manifest.audience)));
  if (closed.length) errors.push(`map layer "${l.id}" shows the tree list ${closed.map((q) => `"${q.id}"`).join(' and ')} to more people than the list's own audience`);
  if (rank(l.audience) <= rank(manifest.audience)) return errors;
  // names in map.json go to everyone who can open the map, and so do the tree lists without an audience of their own
  if (l.kind === 'addresses' || l.kind === 'streets') errors.push(`${where} everyone with the map gets the ${l.kind}; open the layer up, or leave the names out of the area`);
  const shown = (list: TreeList) => isStricter(manifest, list) || manifest.layers.some((q) => q.mode === 'list' && q.list === list.id && rank(q.audience) <= rank(manifest.audience));
  const kept = tree.filter((list) => !shown(list));
  if (kept.length) errors.push(`${where} its tree names (${kept.map((q) => q.id).join(', ')}) are in a file everyone with the map can read; give the list an audience too, or open the layer up`);
  const more = (name: string) => rank(files[name]) < rank(l.audience);
  const own = [l.facts, ...[l.mask, l.near, typeof l.data === 'object' ? l.data : undefined].flatMap((group) => Object.values(group || {}))];
  if (own.some((name) => name && more(name))) errors.push(`${where} a more open layer uses one of its files too; give each its own`);
  if (typeof l.data === 'string' && more(l.data)) {
    const { geo, file } = layers[l.id];
    // sharing the shapes is fine when what is private about them is in a facts file
    if (!l.facts) errors.push(`${where} a more open layer uses ${file} too; move what is private to a facts file`);
    else if (l.by && geo?.features?.some((f) => f.properties && l.by! in f.properties)) errors.push(`${where} its "${l.by}" values are in ${file}, which a more open layer uses too; move them to the facts file`);
  }
  return errors;
}

// ---------- the plain list

interface LayerFiles {
  file?: string;
  geo?: { type: string; features: Feature[] };
  facts?: Record<string, Record<string, unknown>>;
  near?: Record<string, number[]>;
}
interface Listing {
  manifest: MapManifest;
  areas: Record<string, { trees: any[]; buildings: any[]; things: any[] }>;
  layers: Record<string, LayerFiles>;
}

const feet = (meters: number) => Math.round(meters * 3.28084).toLocaleString('en-US');

/** The middle of a shape's points, near enough to say which home it is by. */
function middle(a: MapArea, coordinates: any): number[] {
  const spots: number[][] = [];
  const walk = (c: any) => (Array.isArray(c[0]) ? c.forEach(walk) : spots.push(local(a, c)));
  walk(coordinates);
  return [0, 1].map((i) => spots.reduce((s, p) => s + p[i], 0) / spots.length);
}

/** "Name: value" for each row of a card. */
const spoken = (rows: unknown): string[] => (Array.isArray(rows) ? rows : []).filter((r) => isText(String(r?.[1] ?? ''))).map(([k, v]) => `${k}: ${v}`);

/** A layer's lines. They say what the item's card says on the map (viewer/details.js). */
function itemsOf(l: MapLayer, listing: Listing): MapItem[] {
  if (l.kind === 'trees') return treeItems(l, listing);
  const { geo, facts } = listing.layers[l.id];
  if (!geo) return [];
  const { areas } = listing.manifest;
  const fence = l.kind === 'fence' || l.kind === 'band';
  const standing = l.homes ? homesOn(geo, listing) : undefined;
  const lines = geo.features.map((f): MapItem & { length: number } => {
    const p = { ...f.properties, ...facts?.[f.properties.id] };
    const a = f.geometry ? areas.find((q) => startsIn(q, f)) : undefined;
    const value = l.by ? String(p[l.by] ?? l.quiet) : '';
    // a long fence is drawn as "East fence, part 1 of 4" and so on; the list names it once
    const title = (fence ? String(p.title || '').replace(/, part \d+ of \d+$/, '') : p.title) || p.who || p.what || value || l.name;
    const said = [
      String(title).includes(value) ? '' : value,
      p.what !== title && p.what !== value ? p.what : '',
      p.height && `height: ${p.height}`,
      p.length && p.width && `about ${Math.round(p.width * 6.56168) / 2} ft wide`,
      fence && p.who && l.by !== 'who' ? `maintained by: ${p.who}` : '',
      fence && p.due ? `the reserve study replaces it about ${p.due}` : '',
      p.count && `${p.count} clumps`,
      p.cost && `$${Number(p.cost).toLocaleString('en-US')}`,
      p.status,
      p.detail,
      ...(standing?.get(f) || []),
      p.note,
      p.past,
      p.seen,
      ...spoken(p.rows),
      f.geometry ? '' : 'not placed on the map yet',
    ];
    const numbered = p.n !== undefined && p.title ? `${p.n}. ` : '';
    const length = Number(p.length) || Number(p.ft) / 3.28084 || 0;
    return { area: a?.id, title: numbered + title, facts: said.filter(isText), near: a && f.geometry && !standing ? nearestHome(a, middle(a, f.geometry.coordinates)) : undefined, count: 1, length, ...(l.places ? { key: p.id } : {}) };
  });
  return together(lines);
}

/** For a layer with `homes`: which homes are in a building that stands on each shape, in words. */
function homesOn(geo: { features: Feature[] }, { manifest, areas }: Listing): Map<Feature, string[]> {
  const all = new Map<Feature, { all: string[]; part: string[] }>(geo.features.map((f) => [f, { all: [], part: [] }]));
  for (const a of manifest.areas) {
    for (const b of areas[a.id].buildings) for (const [f, share] of standsOn(a, b, geo) as Array<[Feature, 'all' | 'part']>) all.get(f)![share].push(...b.addresses);
  }
  return new Map([...all].map(([f, on]) => [f, [
    on.all.length || on.part.length ? '' : 'no homes on it',
    on.all.length && `homes on it: ${on.all.join(', ')}`,
    on.part.length && `homes in a building that is partly on it: ${on.part.join(', ')}`,
  ].filter(isText)]));
}

/** What staff can flag in a layer. Items need an `id` for that; the condition people set is kept under it. */
function sectionsOf(l: MapLayer, listing: Listing): Record<string, MapSection> {
  const { areas } = listing.manifest;
  const sections: Record<string, MapSection> = {};
  for (const f of listing.layers[l.id].geo?.features || []) {
    const { id, title } = f.properties;
    if (!isText(id) || !f.geometry) continue;
    const a = areas.find((q) => startsIn(q, f));
    sections[id] = { title: title || id, near: a && nearestHome(a, middle(a, f.geometry.coordinates)) };
  }
  return sections;
}

/** What stands in an area whichever layers are on: the homes, the small structures and the trees. */
function areaItems(a: MapArea, { manifest, areas }: Listing, { paint }: Pick<Pack, 'paint'>, level: MapAudience): AreaItems {
  const { buildings, things, trees } = areas[a.id];
  const lists = listsFor(manifest, level);
  const own = (t: any) => (level === 'board' && t.board) || {};
  return {
    homes: buildings.map((b) => {
      const group = paint?.groups.find((g) => g.id === String(b.paint));
      const facts = [`${feet(b.height)} ft tall`, group && `paint group: ${group.label || group.id}`, ...spoken(Object.entries(group?.parts || {})), b.note && `drawn as: ${b.note}`];
      return { title: b.addresses.join(', '), facts: facts.filter(isText), count: 1 };
    }),
    things: things.map((t) => ({ title: t.title, facts: [...spoken(t.rows), t.detail, ...spoken(own(t).rows), own(t).detail].filter(isText), near: nearestHome(a, t.at), count: 1 })),
    trees: together(
      trees.map((t) => {
        const named = lists.filter((l) => nameOn(t, l.id));
        const where = named.map((l) => {
          const { name, no, likely, where: place } = t.names[l.id];
          return `${l.name}: ${name}${no ? `, no. ${no}` : ''}${likely ? ' (likely match)' : ''}${place ? `, ${place}` : ''}`;
        });
        const names = [...new Set(named.map((l) => nameOn(t, l.id)))];
        const kind = names.join(' or ') || 'Tree';
        return { title: t.title || kind, facts: [t.title && kind, `${feet(t.h)} ft tall`, `${feet(t.r * 2)} ft wide`, ...where].filter(isText), near: nearestHome(a, [t.x, t.y]), count: 1, length: 0 };
      }),
    ),
  };
}

/** The tree lists people at a level may read. */
const listsFor = (m: MapManifest, level: MapAudience): TreeList[] => (m.trees?.lists || []).filter((l) => rank(l.audience || m.audience) <= Math.max(rank(level), rank(m.audience)));

/** Joins lines that would read the same, adding up their lengths. */
function together(lines: Array<MapItem & { length: number }>): MapItem[] {
  const found = new Map<string, MapItem & { length: number }>();
  for (const line of lines) {
    const key = JSON.stringify([line.area, line.title, line.facts, line.key]);
    const same = found.get(key);
    if (!same) found.set(key, { ...line });
    else {
      same.count++;
      same.length += line.length;
      if (same.near !== line.near) same.near = undefined;
    }
  }
  return [...found.values()].map(({ length, ...item }) => ({ ...item, facts: length ? [`${feet(length)} ft`, ...item.facts] : item.facts }));
}

/** Tree layers: how many trees fall on each line of the key, then each tree to look at: the ones two lists disagree about, or the ones too close. */
function treeItems(l: MapLayer, { manifest, areas, layers }: Listing): MapItem[] {
  const lines: MapItem[] = [];
  for (const a of manifest.areas) {
    const trees = areas[a.id].trees;
    const mode = treeMode(manifest.trees || {}, l, layers[l.id].near?.[a.id]);
    const counts = new Map<string, number>();
    trees.forEach((t, i) => counts.set(mode!.keyOf(t, i), (counts.get(mode!.keyOf(t, i)) || 0) + 1));
    for (const name of Object.keys(mode!.colors)) if (counts.has(name)) lines.push({ area: a.id, title: name, facts: [`${counts.get(name)} ${counts.get(name) === 1 ? 'tree' : 'trees'}`], count: 1 });
    if (l.mode === 'close') {
      const near = layers[l.id].near?.[a.id] || [];
      const close = Object.keys(mode!.colors)[0];
      const names = (t: any) => [...new Set(listsFor(manifest, l.audience).map((q) => nameOn(t, q.id)).filter(Boolean))].join(' or ') || 'Tree';
      trees.forEach((t, i) => mode!.keyOf(t, i) === close && lines.push({ area: a.id, title: names(t), facts: [near[i] < 0.5 ? 'touching a building or over it' : `${feet(near[i])} ft from a building`], near: nearestHome(a, [t.x, t.y]), count: 1 }));
    }
    if (l.mode !== 'compare') continue;
    const [one, two] = l.lists!.map((id) => listById(manifest.trees, id)!);
    const odd = trees.filter((t) => compareKey(manifest.trees, [one, two], t) === LISTS_DISAGREE);
    lines.push(...together(odd.map((t) => ({ area: a.id, title: `${nameOn(t, one.id)} or ${nameOn(t, two.id)}?`, facts: [], near: nearestHome(a, [t.x, t.y]), count: 1, length: 0 }))));
  }
  return lines;
}
