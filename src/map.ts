// The optional 3D map: what is in a community's map/ folder, and who may see each part.
// docs/map.md explains every field. The build (src/map-build.ts) checks the folder and
// copies its files; the Worker (index.ts, pages-map.ts) uses only what is in this file.

import type { PaintGroup, Pack } from './types.ts';
import { countyPages } from './property.ts';

/** Who may see the map, or one layer of it. Each level sees everything the ones before it see. */
export const MAP_AUDIENCES = ['everyone', 'residents', 'board'] as const;
export type MapAudience = (typeof MAP_AUDIENCES)[number];

export const rank = (audience: MapAudience): number => MAP_AUDIENCES.indexOf(audience);

export const LAYER_KINDS = ['addresses', 'streets', 'shapes', 'points', 'path', 'grid', 'fence', 'band', 'grass', 'trees', 'show-trees'] as const;
export type LayerKind = (typeof LAYER_KINDS)[number];

/** A spot in an area, in meters: x east and y north of its southwest corner. */
export type Spot = [number, number];

export interface MapAddress {
  name: string;
  x: number;
  y: number;
  /** Height of the building's top above the ground, so its number sits on the roof. */
  h: number;
}

/** Land drawn for reference around a community, such as the streets beside it. */
export interface MapSetting {
  plate: Spot[];
  lot: Spot[];
  road: Spot[][];
  island?: Spot[][];
  lines?: Array<{ points: Spot[]; width: number; color: string; dash?: number[] }>;
  shade?: Spot[][];
  /** A file of plain shapes for neighboring buildings. */
  models?: string;
  label?: { name: string; x: number; y: number; turn: number; size: number };
  note?: string;
  edge?: string;
}

export interface MapArea {
  id: string;
  name: string;
  /** Longitude and latitude of the point `toLocal` counts from. */
  origin: [number, number];
  /** Turns (longitude - origin, latitude - origin) into meters: two rows of three numbers. */
  toLocal: [[number, number, number], [number, number, number]];
  /** Width and height in meters, and the terrain's points across and up (one per meter). */
  size: [number, number];
  grid: [number, number];
  /** The community's edge. Everything outside it is cut away. */
  outline: Spot[];
  files: {
    terrain: string;
    ground: string;
    roofs: string;
    buildings: string;
    trees: string;
    things?: string;
    /** Written by the build: what only the board may read about the small structures. */
    more?: string;
  };
  addresses: MapAddress[];
  /** One label per building for when the map is far away. */
  ranges?: MapAddress[];
  streets?: Array<{ name: string; x: number; y: number; turn: number; edge?: boolean }>;
  /** Small structures, and trees with a title, to offer in the finder, with the direction to look from. */
  places?: Array<{ name: string; x: number; y: number; from: [number, number, number] }>;
  /** Where the sun stood when the ground picture was taken, as meters from the middle of the area. */
  sun?: [number, number, number];
  around?: MapSetting;
}

export interface MapLayer {
  id: string;
  group: string;
  name: string;
  kind: LayerKind;
  audience: MapAudience;
  on?: boolean;
  source?: string;
  /** The date the information was true, as YYYY-MM-DD, and words to show instead of it. */
  asOf?: string;
  when?: string;
  note?: string;
  /** Extra line on the card of an item in this layer. */
  cardNote?: string;
  /** A GeoJSON file, or for a grid one gray picture per area id. */
  data?: string | Record<string, string>;
  /** A black and white picture per area id, painted in the layer's color where it is white. */
  mask?: Record<string, string>;
  /** Facts that only this layer's audience may see, by the `id` of each item in `data`. */
  facts?: string;
  /** For "close" tree layers: each tree's distance to a building in meters, per area id. */
  near?: Record<string, string>;
  by?: string;
  colors?: Record<string, string>;
  color?: string;
  opacity?: number;
  /** For "shapes": outlines each one. */
  edge?: boolean;
  /** For "points" and "shapes": each one is a place people look for. It is in the finder, has directions and a link, and news can be put on it. */
  places?: boolean;
  /** For "shapes" with polygons, such as flood zones: says on each home's card and in the plain list which of them its building stands on. */
  homes?: boolean;
  ramp?: Array<[number, string]>;
  scale?: number;
  fade?: boolean;
  legend?: { title: string; ticks: string[] };
  pinHeight?: number;
  /** For a "band" that reports problems: its values that mean "nothing to report" and "checked, fine". */
  flags?: boolean;
  quiet?: string;
  fine?: string;
  /** How a tree layer sorts trees. */
  mode?: 'list' | 'compare' | 'close';
  list?: string;
  lists?: [string, string];
  within?: number;
}

export interface TreeList {
  id: string;
  name: string;
  /** How to say it in a sentence, such as "the 2020 inventory". */
  short: string;
  colors: Record<string, string>;
  other: { label: string; color: string };
  none: { label: string; color: string };
  /** What a tree's card says when only another list names it. */
  missing?: string;
  /** Who may see what this list calls each tree. Left out, that is everyone who can open the map. */
  audience?: MapAudience;
  /** Written by the build for a list with a stricter audience: its names in a file of their own per area, in the trees' order. */
  files?: Record<string, string>;
}

/** A plain photo of an area from straight above, north up, on which people can mark a spot. */
export interface FlatPhoto {
  /** A picture in the map folder. Unlike the map's other files it is public, like the pack's art. */
  file: string;
  /** The southwest and northeast corners of what it shows, in the area's meters. */
  from: Spot;
  to: Spot;
}

export interface MapManifest {
  version: 1;
  title: string;
  audience: MapAudience;
  lead?: string;
  areas: MapArea[];
  layers: MapLayer[];
  trees?: {
    measured?: string;
    source?: string;
    /** Names that count as the same kind of tree. */
    families?: Record<string, string[]>;
    conifers?: string[];
    lists?: TreeList[];
  };
  /** Sentences for a home's card, by the key in the building's `note`. */
  buildingNotes?: Record<string, string>;
  planned?: Array<{ name: string; needs: string; audience: MapAudience }>;
  /** How each part was made. One about a stricter layer needs its audience. */
  trust?: Array<string | { text: string; audience: MapAudience }>;
  credits?: string;
  /** Photos for a form's "spot" question, by area id (docs/map.md). Everyone who can open the form sees them. */
  flat?: { areas: Record<string, FlatPhoto>; credit?: string };
}

/** One line of the plain list beside the map. */
export interface MapItem {
  area?: string;
  title: string;
  facts: string[];
  /** The nearest address. */
  near?: string;
  /** How many identical items this line stands for. */
  count: number;
  /** For a place: its key in the map's spots. */
  key?: string;
}

/** What stands in an area, in words: the homes and small structures, and every tree. */
export interface AreaItems {
  homes: MapItem[];
  things: MapItem[];
  trees: MapItem[];
}

/** A place or a home on the map, by its key: what a link (/map?at=dog-park) or a piece of news points to. */
export interface MapSpot {
  title: string;
  area: string;
  /** Longitude and latitude of its pin, and of where to drive to when that is somewhere else. */
  at: [number, number];
  arrive?: [number, number];
  audience: MapAudience;
  /** The layer it is from. Homes have none. */
  layer?: string;
}

/** One section of a layer staff can flag, such as a stretch of fence. */
export interface MapSection {
  title: string;
  near?: string;
}

/** What the build puts in the pack: the manifest with each file's public name, and who may fetch each file. */
export interface BuiltMap {
  manifest: MapManifest;
  files: Record<string, MapAudience>;
  /** The plain list's lines, by layer id. */
  items: Record<string, MapItem[]>;
  /** The plain list's lines for what is in each area, by area id, as everyone who can open the map gets them. */
  inside: Record<string, AreaItems>;
  /** The same for people who get more, where that makes a difference. */
  insideFor?: Partial<Record<MapAudience, Record<string, AreaItems>>>;
  /** Places and homes by key. */
  spots?: Record<string, MapSpot>;
  /** For each layer staff can flag: its sections by id, so the Worker knows what a flag is about. */
  sections?: Record<string, Record<string, MapSection>>;
  /** `spot` is the script for marking a spot on a flat photo, when there are any. */
  viewer: { js: string; css: string; spot?: string };
}

export const mayOpen = (map: BuiltMap | undefined, level: MapAudience): map is BuiltMap => Boolean(map) && rank(level) >= rank(map!.manifest.audience);

/** The layers a person may see, in the pack's order. */
export const layersFor = (map: BuiltMap, level: MapAudience): MapLayer[] => map.manifest.layers.filter((l) => rank(l.audience) <= rank(level));

export const plannedFor = (map: BuiltMap, level: MapAudience) => (map.manifest.planned || []).filter((p) => rank(p.audience) <= rank(level));

/** What this person may read about how each part was made. */
export const trustFor = (map: BuiltMap, level: MapAudience): string[] =>
  (map.manifest.trust || []).flatMap((t) => (typeof t === 'string' ? [t] : rank(t.audience) <= rank(level) ? [t.text] : []));

/** What stands in an area, in as much detail as this person may have. */
export function insideFor(map: BuiltMap, area: string, level: MapAudience): AreaItems {
  const levels = MAP_AUDIENCES.slice(0, rank(level) + 1).reverse();
  return levels.map((l) => map.insideFor?.[l]?.[area]).find(Boolean) || map.inside[area];
}

/** Places and homes this person may be sent to, as [key, spot]. */
export const spotsFor = (map: BuiltMap, level: MapAudience): Array<[string, MapSpot]> => Object.entries(map.spots || {}).filter(([, s]) => rank(s.audience) <= rank(level));

/** Whether a person may fetch a map file. Names the build didn't make are refused too. */
export const mayFetch = (map: BuiltMap, name: string, level: MapAudience): boolean => Object.hasOwn(map.files, name) && rank(map.files[name]) <= rank(level);

/** The address closest to a spot, for saying where something is in words. */
export const nearestHome = (a: MapArea, [x, y]: number[]): string | undefined =>
  a.addresses.map((h) => ({ name: h.name, d: Math.hypot(h.x - x, h.y - y) })).sort((p, q) => p.d - q.d)[0]?.name;

/** Whether every visitor sees the same map, so its pages may be cached. */
export const sameForAll = ({ manifest }: BuiltMap): boolean =>
  manifest.audience === 'everyone' && ![...manifest.layers, ...(manifest.planned || []), ...(manifest.trees?.lists || []), ...(manifest.trust || [])].some((x) => typeof x !== 'string' && x.audience === 'residents');

/** The manifest the viewer gets: only this person's layers and tree lists, with the paint groups for the homes' cards. */
export function manifestFor(pack: Pack, map: BuiltMap, level: MapAudience): Partial<MapManifest> & { paint: Array<Pick<PaintGroup, 'id' | 'label' | 'parts'>>; county?: Record<string, ReturnType<typeof countyPages>> } {
  const { version, title, buildingNotes } = map.manifest;
  const areas = map.manifest.areas.map(({ files: { more, ...files }, ...a }) => ({ ...a, files: more && mayFetch(map, more, level) ? { ...files, more } : files }));
  const lists = map.manifest.trees?.lists?.filter((l) => rank(l.audience || map.manifest.audience) <= rank(level));
  // Families and conifers only sort the names on the lists, so they go with them.
  const { families, conifers, ...measured } = map.manifest.trees || {};
  const trees = map.manifest.trees && { ...measured, lists, ...(lists?.length ? { families, conifers } : {}) };
  const paint = (pack.paint?.groups || []).map(({ id, label, parts }) => ({ id, label, parts }));
  // The links are public pages, and still only the board's map points at someone's home with them.
  const county = level === 'board' && pack.property?.pages ? Object.fromEntries(Object.keys(pack.property.accounts).map((home) => [home, countyPages(pack.property, home)])) : undefined;
  return { version, title, areas, layers: layersFor(map, level), trees, buildingNotes, paint, county };
}

/**
 * Headers for the map's static files. The viewer is the same for everyone and is served
 * directly; map files normally go through the Worker, which checks who may have them and
 * sets its own headers (these apply only if a deployment leaves out run_worker_first).
 */
export const MAP_HEADERS = `
/map/viewer/*
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff
/map/files/*
  Cache-Control: private, no-store
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex
`;
