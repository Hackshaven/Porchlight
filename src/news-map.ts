// News on the 3D map: which places an announcement or a date is at, and the pins people see there.
// Staff choose the places on the news forms (src/pages-news.ts); this file never renders HTML.

import { PIN_ICONS } from '../viewer/places.js';
import { dueDate, showDate } from './clocks.ts';
import type { Database } from './db.ts';
import { spotsFor, type BuiltMap, type MapAudience, type MapLayer } from './map.ts';
import { messageText } from './markdown.ts';
import { datesFrom, showing, type Announcement, type PublicDate } from './news.ts';

/** The kinds of pin, and what each is for. */
export const NEWS_PINS = {
  event: { label: 'Event', color: '#6E3FA0', icon: 'event' },
  work: { label: 'Maintenance', color: '#B4500F', icon: 'work' },
  snow: { label: 'Snow and parking', color: '#1F6FA8', icon: 'snow' },
  news: { label: 'News', color: '#8A2C4A', icon: 'news' },
} as const satisfies Record<string, { label: string; color: string; icon: keyof typeof PIN_ICONS }>;
export type NewsPin = keyof typeof NEWS_PINS;

/** How far ahead a date gets a pin. The calendar has the rest. */
export const DAYS_AHEAD = 60;
/** How many places one piece of news can be at. */
export const SPOTS_MAX = 30;

/** Where a piece of news is, as its row holds it. */
export interface OnMap {
  spots: string;
  pin: string;
}

export const keysOf = (row: OnMap): string[] => {
  try {
    const keys = JSON.parse(row.spots || '[]');
    return Array.isArray(keys) ? keys.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
};

/** The map residents can open, or undefined when there is none to put news on. */
export const newsMap = (map: BuiltMap | undefined): BuiltMap | undefined => (map && map.manifest.audience !== 'board' && Object.keys(map.spots || {}).length ? map : undefined);

/** The places and homes staff can choose from: everything on the map that isn't only the board's. */
export const choices = (map: BuiltMap) => spotsFor(map, 'residents');

/** What a form sent, kept to places that are on the map. A place that has left the map since is dropped. */
export function readOnMap(map: BuiltMap | undefined, keys: string[], pin: string): OnMap {
  if (!map) return { spots: '[]', pin: '' };
  const known = new Set(choices(map).map(([key]) => key));
  const spots = [...new Set(keys)].filter((k) => known.has(k)).slice(0, SPOTS_MAX);
  return { spots: JSON.stringify(spots), pin: Object.hasOwn(NEWS_PINS, pin) ? pin : '' };
}

/** The names of the places in a row, for the "Where" line. The calendar can be open to anyone, so only names everyone may see. */
export function placeNames(map: BuiltMap | undefined, row: OnMap): string[] {
  const open = new Map(map && spotsFor(map, 'everyone'));
  return keysOf(row).flatMap((k) => open.get(k)?.title ?? []);
}

/**
 * The address that opens the map at a piece of news, or '' when it isn't on the map. The home page and
 * the calendar show it to everyone who can open the map, so a place that fewer people see gets no link.
 */
export function mapHref(map: BuiltMap | undefined, row: OnMap): string {
  const open = newsMap(map) && new Set(spotsFor(map!, map!.manifest.audience).map(([key]) => key));
  const key = open && keysOf(row).find((k) => open.has(k));
  return key ? `/map?at=${encodeURIComponent(key)}` : '';
}

/** One piece of news at a place. */
export interface SpotNews {
  pin: NewsPin;
  title: string;
  when: string;
  text: string;
  /** Where the site says it. */
  href: string;
}

/** A place with what is going on there, the most pressing first. */
export interface NewsSpot {
  key: string;
  title: string;
  area: string;
  at: [number, number];
  news: SpotNews[];
}

const pinOf = (value: string, otherwise: NewsPin): NewsPin => (Object.hasOwn(NEWS_PINS, value) ? (value as NewsPin) : otherwise);

/** Joins what is showing now and the dates ahead by place, for one person's view of the map. */
export function newsSpots(map: BuiltMap, level: MapAudience, announcements: Announcement[], dates: PublicDate[], day: string): NewsSpot[] {
  const found = new Map<string, NewsSpot>();
  const spots = new Map(spotsFor(map, level));
  const put = (row: OnMap, news: SpotNews) => {
    for (const key of keysOf(row)) {
      const s = spots.get(key);
      if (!s) continue;
      if (!found.has(key)) found.set(key, { key, title: s.title, area: s.area, at: s.at, news: [] });
      found.get(key)!.news.push(news);
    }
  };
  // what is on today comes before notices, and notices before what is ahead
  const event = (d: PublicDate) => put(d, { pin: pinOf(d.pin, 'event'), title: d.title, when: [d.on_date === day ? 'Today' : showDate(d.on_date), d.time].filter(Boolean).join(', '), text: d.note, href: `/calendar#date-${d.id}` });
  const last = dueDate(day, DAYS_AHEAD, 'calendar');
  dates.filter((d) => d.on_date === day).forEach(event);
  for (const a of announcements) put(a, { pin: pinOf(a.pin, 'news'), title: a.title, when: `Until ${showDate(a.show_until)}`, text: messageText(a.body.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'), ''), href: `/#news-${a.id}` });
  dates.filter((d) => d.on_date > day && d.on_date <= last).forEach(event);
  return [...found.values()];
}

/** The news a person sees on the map on `day`. */
export async function newsOnMap(db: Database | undefined, map: BuiltMap, level: MapAudience, day: string, calendar: boolean): Promise<NewsSpot[]> {
  if (!db || !newsMap(map)) return [];
  const [announcements, dates] = await Promise.all([showing(db, day), calendar ? datesFrom(db, day) : []]);
  return newsSpots(map, level, announcements, dates, day);
}

/** The news as one more layer for the viewer: a pin for each place, in the color of what comes first there. */
export function newsLayer(spots: NewsSpot[]): Partial<MapLayer> & Record<string, unknown> {
  return {
    id: 'news', news: true, group: 'Happening now', name: 'Events and notices', kind: 'points', audience: 'everyone', on: true, by: 'kind', pinHeight: 9,
    colors: Object.fromEntries(Object.values(NEWS_PINS).filter(({ label }) => spots.some((s) => NEWS_PINS[s.news[0].pin].label === label)).map(({ label, color }) => [label, color])),
    geo: {
      type: 'FeatureCollection',
      features: spots.map(({ key, title, at, news }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: at },
        properties: { id: key, title, kind: NEWS_PINS[news[0].pin].label, icon: NEWS_PINS[news[0].pin].icon, news: news.map((n) => ({ ...n, pin: NEWS_PINS[n.pin].label })) },
      })),
    },
  };
}
