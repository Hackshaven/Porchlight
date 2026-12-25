// Places people look for and what is going on at them. A place is a feature of a layer marked
// `places` in the pack. News comes from the site (src/news-map.ts) as a layer of its own, whose
// features name a place or a home by its key.
import { get } from './dom.js';
import { local } from './geo.js';
import { homeKey } from './places.js';
import { layers, map } from './state.js';

/** Puts the news in front of the pack's layers. The map works without it. */
export async function fetchNews() {
  try {
    return (await get('news.json')).layers;
  } catch (err) {
    console.error(err);
    return [];
  }
}
export function takeNews(fresh) {
  const first = layers.findIndex((l) => !l.added);
  layers.splice(Math.max(0, first), 0, ...fresh);
}

const within = (key, mark) => {
  for (const l of layers) if (l[mark]) for (const f of l.geo?.features || []) if (f.properties.id === key) return [l, f];
  return null;
};
/** The layer and feature of a place, by its key. */
export const placeWith = (key) => within(key, 'places');
/** The same for its news, while that layer is on or when asked for by a link. */
export const newsWith = (key, always) => {
  const found = within(key, 'news');
  return found && (always || found[0].on) ? found : null;
};

/** Every place, in the pack's order. */
export const allPlaces = () => layers.filter((l) => l.places).flatMap((l) => (l.geo?.features || []).map((f) => [l, f]));

/** The place a small structure is, such as the shelter that holds the mailboxes: the same title at the same spot. */
export const placeBy = (area, { title, at }) => allPlaces().find(([, f]) => f.geometry.type === 'Point' && f.properties.title === title && Math.hypot(...local(area, f.geometry.coordinates).map((v, i) => v - at[i])) < 4);

/** Where a home is in the finder, from its key: "area:addresses:number". */
export function homeWith(key) {
  for (const [i, a] of map.areas.entries()) for (const [j, h] of a.addresses.entries()) if (homeKey(h.name) === key) return `${i}:addresses:${j}`;
  return '';
}
