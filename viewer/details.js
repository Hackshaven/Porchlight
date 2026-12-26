// The card that opens when something is picked, and working out what a tap landed on.
import * as T from 'three';
import { addedCard, leave, sectionTools } from './added.js';
import { $, day, el, feet, money, since } from './dom.js';
import { linesOf } from './fence.js';
import { footprint, inside, local, onPolygon, singles, standsOn, toPath, toSegment } from './geo.js';
import { middle } from './labels.js';
import { degrees, directions, heart } from './places.js';
import { newsWith, placeBy, placeWith } from './spots.js';
import { flagOf, here, valueOf } from './layers.js';
import { stop } from './measure.js';
import { aim, cam, canvas, centered, distance, distanceFor, draw, drawTwice, fly, height, makeRoom, marks, nextSubject, reshadow } from './scene.js';
import { area, layerOf, layers, map, now } from './state.js';
import { go, standBy, walking } from './walk.js';
import { LISTS_DISAGREE, compareKey, listById, nameOn } from './treelists.js';

// ---------- the card

/** Hides the trees that would cover a line of spots while its card is open, except `keep`. With no line, brings them all back. */
function clearTrees(line, keep) {
  if (!line && !now.cleared) return;
  now.cleared = Boolean(line);
  now.parted = null; // walk.js looks again at which crowns to leave out
  for (const m of now.wood) {
    const matrices = m.instanceMatrix.array;
    m.userData.all ??= matrices.slice();
    matrices.set(m.userData.all);
    if (line) m.userData.list.forEach((t, i) => t !== keep && toPath(line, t.x, t.y) < t.r + 1.2 && matrices.fill(0, i * 16, i * 16 + 15));
    m.instanceMatrix.needsUpdate = true;
  }
  reshadow();
  drawTwice();
}

/** Lights up one fence section, or none. */
function light(f) {
  for (const [, glow] of now?.fences || []) glow.visible = Boolean(f) && glow.userData.f.properties === f.properties;
  draw();
}

const unpick = () => marks.querySelectorAll('.sel').forEach((m) => m.classList.remove('sel'));

export function shut() {
  leave();
  $('#stand').hidden = true;
  $('#card').hidden = true;
  $('#card-body').replaceChildren(); // the page is laid out differently while there is a form in the card
  makeRoom();
  clearTrees();
  light();
  unpick();
}

/** [name, value] rows as a list, without the empty ones. */
function factList(rows) {
  const said = rows.filter(([, value]) => value != null && value !== '');
  return said.length ? [el('dl', { className: 'facts' }, ...said.flatMap(([name, value]) => [el('dt', { textContent: name }), el('dd', { textContent: value })]))] : [];
}

/** Opens the card: a small label saying what kind of thing it is, a title, [name, value] rows (empty values are skipped), then paragraphs and anything already built. */
export function card(kind, title, rows = [], ...rest) {
  leave();
  stop();
  clearTrees();
  light();
  $('#stand').hidden = true;
  $('#card-kind').textContent = kind === title ? '' : kind;
  $('#card-title').textContent = title;
  const about = nextSubject();
  const facts = factList(rows);
  const closeUp = about ? [ways(about)] : [];
  // the board's own buttons are always in sight at the bottom, so there the facts come first
  const board = rest.some((p) => p instanceof Node && p.matches('.inline-form'));
  $('#card-body').replaceChildren(...(board ? [...facts, ...closeUp] : [...closeUp, ...facts]), ...rest.filter(Boolean).map((p) => (p instanceof Node ? p : el('p', { textContent: p }))));
  $('#card').hidden = false;
  $('#card').scrollTop = 0;
  makeRoom();
}

/** Two ways to see what the card is about up close. */
function ways(about) {
  const button = (text, onclick) => el('button', { type: 'button', className: 'btn outline', textContent: text, onclick });
  return el('div', { className: 'ways' }, button('Zoom to it', () => closer(about)), button(walking() ? 'Walk up to it' : 'See it from the ground', () => {
    shut(); // on a phone the card would cover half of what they came to see
    standBy(about);
  }));
}

/** Buttons that open other sites, under a heading. */
const elsewhere = (title, links) =>
  el('div', { className: 'there', role: 'group', ariaLabel: title }, el('strong', { textContent: title }), el('div', { className: 'ways' }, ...links.map(([name, href]) => el('a', { className: 'btn outline', href, target: '_blank', rel: 'noopener noreferrer', textContent: name }))));
const wayThere = (spot) => elsewhere('Directions', directions(spot));
/** The county's own pages about a home. Only the board's map is sent any. */
const countyRecord = (name) => map.county?.[name] && elsewhere('County record', map.county[name].map((p) => [p.name, p.href]));

/** One announcement or date, with a link to where the site says it. */
const notice = (n) =>
  el('article', { className: 'notice' }, el('p', { className: 'label', textContent: `${n.pin} · ${n.when}` }), el('h3', { textContent: n.title }), ...(n.text ? [el('p', { textContent: n.text })] : []), el('a', { href: n.href, textContent: n.href.startsWith('/calendar') ? 'See it on the calendar' : 'Read the announcement' }));

/** A place or a home with news: what is going on there first, then what it is, how to get there and its measurements. */
function spotCard(l, f) {
  const news = newsWith(f.properties.id)?.[1].properties.news || [];
  const [, place] = placeWith(f.properties.id) || [];
  const p = (place || f).properties;
  const { x, y } = heart(area, place || f);
  const t = place && now.solid.find((o) => o.userData.t && placeBy(area, o.userData.t)?.[1] === place)?.userData.t;
  card(news.length ? 'Happening here' : l.name, p.title, [], ...news.map(notice), p.detail, wayThere(p.arrive || degrees(area, x, y)), countyRecord(p.title), ...factList([...(p.rows || []), ...thingRows(t)]), t?.detail !== p.detail && t?.detail, t?.board?.detail);
}

/** What a small structure's card says. The board gets more. */
const thingRows = (t) => [...(t?.rows || []), ...(t?.board?.rows || [])];
function thing(t) {
  const place = placeBy(area, t);
  return place ? spotCard(...place) : card('Small structure', t.title, thingRows(t), t.detail, t.board?.detail);
}

/** Comes close enough for something to fill most of the picture. */
export function closer({ x, y, r = 4, h = 0 }) {
  centered();
  return fly(x, y, Math.max(24, distanceFor(Math.max(r, h / 2) * 1.25)), undefined, h / 2);
}

/** What a home, a tree or a small structure measures, for zooming to it and standing in front of it. */
const measures = new WeakMap();
export function sizeOf(h) {
  if (!measures.has(h)) {
    const spots = footprint(h);
    const [xs, ys] = [0, 1].map((k) => spots.map((s) => s[k]));
    const [x0, x1, y0, y1] = [xs, ys].flatMap((v) => [v.reduce((a, b) => Math.min(a, b)), v.reduce((a, b) => Math.max(a, b))]);
    measures.set(h, { x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: Math.hypot(x1 - x0, y1 - y0) / 2, h: h.height });
  }
  return measures.get(h);
}
/** One address: its own part of a building that holds several. */
export const unitOf = (h, name) => {
  const a = area.addresses.find((q) => q.name === name);
  return a && h.addresses.length > 1 ? { x: a.x, y: a.y, r: 10, h: h.height } : sizeOf(h);
};

/** The nearest address to a spot. */
export const nearest = (x, y) => area.addresses.map((a) => [a, Math.hypot(a.x - x, a.y - y)]).sort((p, q) => p[1] - q[1])[0]?.[0];

/** A point, a route, or a shape painted on the ground. */
export function show(l, f, m) {
  unpick();
  m?.classList.add('sel');
  const p = f.properties || {};
  if (l.added) {
    addedCard(l, f);
  } else if (l.places || l.news) {
    spotCard(l, f);
  } else if (l.opened) {
    // a file the visitor opened: show whatever it says
    const rows = Object.entries(p).slice(0, 12).map(([k, v]) => [k, String(v)]);
    card('From your file', p.title || p.name || l.name, rows);
  } else if (l.kind === 'points') {
    card(l.name, p.title || 'Point', [['Cost', p.cost && money(p.cost)], ['Status', p.status], ['As of', l.when || day(l.asOf)]], p.detail);
  } else if (l.kind === 'path') {
    card(l.name, `${p.n}. ${p.title}`, p.rows, l.note);
  } else {
    const rows = [
      ['What', p.what === p.title ? '' : p.what],
      ['Length', p.length && `${feet(p.length)} ft`],
      ['Width', p.length && p.width && `about ${Math.round(p.width * 6.56168) / 2} ft`],
      ['As of', l.when || day(l.asOf)],
    ];
    card(l.name, p.title || p.who || p.what || l.name, rows, p.detail, l.source && `Source: ${l.source}`);
  }
  draw();
}

/** One stretch of fence. */
export function section(f) {
  const p = f.properties;
  const flags = layers.find((l) => l.flags);
  const set = flagOf(flags, f);
  unpick();
  if (!nextSubject()) {
    const [x, y] = middle(f);
    aim(null, { x, y, r: 6, h: 1.5 });
  }
  const rows = [
    ['Condition', flags && valueOf(flags, f)],
    ['What they saw', set?.note],
    ['Set by', set && `${set.actor}, ${since(set.at)}`],
    ['Type', p.what],
    ['Length', p.ft && `${p.ft} ft`],
    ['Height', p.height],
    ['Who maintains it', p.who],
    ['Reserve study replaces it', p.due && `about ${p.due}`],
    ['Placement', p.seen],
  ];
  card(layerOf('fence')?.name || 'Fence', p.title, rows, set && p.note ? `Earlier: ${p.note}` : p.note, p.past, sectionTools(f));
  pickOut(f);
}

/** Makes one fence section stand out: lit up, with no trees over it. */
export function pickOut(f) {
  light(f);
  clearTrees(linesOf(f).flat());
}

export const grassBed = (l, f) => card(l.name, f.properties.title, [['Clumps counted', f.properties.count], ['Looks like', f.properties.kind]], f.properties.seen, l.cardNote);

/** Which of a layer's shapes a building stands on, in words, the one painted on top first. */
const standing = (l, h) => standsOn(area, h, l.geo).reverse().map(([f, share]) => `${f.properties.title || f.properties.who || f.properties.what || valueOf(l, f) || l.name}${share === 'part' ? ', under part of the building' : ''}`).join('; ') || 'None under this building';

export function home(h, name) {
  const paint = (map.paint || []).find((g) => g.id === String(h.paint));
  const rows = [
    ['Building height', `${feet(h.height)} ft`],
    ...layers.filter((l) => l.homes && l.on && l.geo).map((l) => [l.name, standing(l, h)]),
    ['Paint group', paint && (paint.label || paint.id)],
    ...Object.entries(paint?.parts || {}),
  ];
  const at = area.addresses.find((a) => a.name === name);
  card('Home', name, [], at && wayThere(degrees(area, at.x, at.y)), countyRecord(name), ...factList(rows), map.buildingNotes?.[h.note]);
}

function tree(t) {
  const trees = map.trees || {};
  const lists = trees.lists || [];
  const named = lists.filter((l) => nameOn(t, l.id));
  const compared = layers.find((l) => l.mode === 'compare');
  const differ = compared && compareKey(trees, compared.lists.map((id) => listById(trees, id)), t) === LISTS_DISAGREE;
  const names = [...new Set(named.map((l) => nameOn(t, l.id)))];
  const near = layers.find((l) => l.distances?.[area.id])?.distances[area.id][t.index];
  const rows = [
    ...named.flatMap((l) => {
      const { name, no, likely, where } = t.names[l.id];
      return [[l.name, name + (no ? `, no. ${no}` : '') + (likely ? ' (likely match)' : '')], [`Where ${l.short} puts it`, where]];
    }),
    [trees.measured ? `Height in ${trees.measured}` : 'Height', `${feet(t.h)} ft`],
    ['Crown width', `${feet(t.r * 2)} ft`],
    ['Nearest building', near == null ? '' : near < 0.5 ? 'Touching or over it' : `${feet(near)} ft away`],
    ['Nearest home', nearest(t.x, t.y)?.name],
  ];
  const says = differ
    ? 'The two lists disagree, so check this one on a walk.'
    : lists.length && !named.length
      ? lists.length > 1 ? 'On neither tree list.' : `Not on ${lists[0].short}.`
      : lists.filter((l) => l.missing && !named.includes(l)).map((l) => l.missing).join(' ');
  const kind = differ ? names.join(' or ') + '?' : names[0] || 'Tree';
  card(t.title ? kind : 'Tree', t.title || kind, rows, says, trees.source);
}

/** The tree a place in the finder is about, if it is one: the same title at the same spot. */
export const treeAt = (spot) => now.crowns.flatMap((m) => m.userData.list).find((t) => t.title === spot.name && Math.hypot(t.x - spot.x, t.y - spot.y) < 1);

/** Shows a small structure or a tree with a name of its own, seen from its front. `spot` is its entry in the area's places. */
export function place(spot) {
  const named = treeAt(spot);
  const t = !named && now.solid.find((o) => o.userData.t?.title === spot.name)?.userData.t;
  aim(null, named ? { x: named.x, y: named.y, r: named.r, h: named.h } : { x: spot.x, y: spot.y, r: 3, h: 3 });
  if (named) tree(named);
  else if (t) thing(t);
  // the card is open by now, so a tree can be fitted beside or above it
  const back = named ? distanceFor(Math.max(named.h / 2, named.r) * 1.4) : 19;
  fly(spot.x, spot.y, back, spot.from, named ? named.h / 2 : undefined);
  const [dx, dy] = spot.from || [0, 0];
  clearTrees([[spot.x, spot.y], [spot.x + dx * back, spot.y + dy * back]], named);
}

/** Stands back from a fence section, on the side with the fewest homes in the way. */
export function visitSection(f) {
  const spots = linesOf(f).flat();
  const mean = (i) => spots.reduce((s, p) => s + p[i], 0) / spots.length;
  const [x, y] = [mean(0), mean(1)];
  const back = Math.max(12, ...spots.map((p) => Math.hypot(p[0] - x, p[1] - y) * 2.6));
  const blocked = ([dx, dy]) => {
    const view = [[x, y], [x + dx * back * 1.4, y + dy * back * 1.4]];
    return area.addresses.filter((a) => toPath(view, a.x, a.y) < 7).length + (dy > 0 ? 0.5 : 0); // from the south when it is a tie: better light
  };
  const ways = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]);
  const [dx, dy] = ways.map((d) => [d, blocked(d)]).sort((p, q) => p[1] - q[1])[0][0];
  section(f);
  clearTrees([...spots, [x + dx * back * 1.6, y + dy * back * 1.6]]);
  fly(x, y, back * 1.7, [dx, dy, 0.7]);
}

// ---------- taps

const ray = new T.Raycaster();

function hit(e) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), cam);
  const fences = now.fences?.[0]?.[0].visible ? now.fences.map(([, panel]) => panel) : [];
  const routes = now.stems.children.filter((s) => s.userData.kind === 'path');
  const crowns = now.wood[0].visible ? now.crowns : [];
  const grass = (now.grass || []).filter((g) => g.visible);
  return ray.intersectObjects([now.land, ...now.solid, ...fences, ...routes, ...crowns, ...grass], false).find((h) => h.object !== now.land || inside(now.rim, h.point.x, h.point.y));
}

/** The spot on the ground under a tap, in the area's own meters. A tree counts as where its trunk stands. */
export function spotAt(e) {
  const spot = landed(e);
  return spot && [spot.x, spot.y];
}

/** The same with its height, which on a home or a small structure is where the tap landed on it. */
export function landed(e) {
  touched = null; // this tap is for the spot, not for what stands there
  const h = hit(e);
  if (!h) return null;
  const { kind, list } = h.object.userData;
  const { x, y } = kind === 'tree' ? list[h.instanceId] : h.point;
  const ground = kind !== 'home' && kind !== 'thing';
  return { x, y, z: ground ? height(now, x, y) : h.point.z, ground };
}

/** The ground that was tapped last, for a second tap on it: by then a card may have moved the picture. */
let touched = null;

export function tap(e) {
  const h = hit(e);
  touched = null;
  if (!h) return;
  const { x, y } = h.point;
  const { kind, l, f, t, h: building, list } = h.object.userData;
  const name = kind === 'home' && (nearest(x, y)?.name || building.addresses[0]);
  const about =
    kind === 'home' ? unitOf(building, building.addresses.includes(name) ? name : '')
    : kind === 'tree' ? { x: list[h.instanceId].x, y: list[h.instanceId].y, r: list[h.instanceId].r, h: list[h.instanceId].h }
    : kind === 'thing' ? { x: t.at[0], y: t.at[1], r: 3, h: 3 }
    : { x, y, r: 6, h: kind === 'fence' ? 1.5 : 0 };
  touched = about;
  const ground = !['home', 'tree', 'thing', 'fence', 'grass', 'path'].includes(kind);
  if (walking() && ground) {
    shut();
    go(x, y);
    return;
  }
  if (kind === 'around' || (kind === 'land' && !inside(now.ring, x, y))) {
    aim(h.point);
    return outside(x, y);
  }
  aim(h.point, about);
  if (kind === 'path') return show(l, f, [...marks.children].find((m) => m.f === f));
  if (kind === 'fence') return section(f);
  if (kind === 'grass') return grassBed(layerOf('grass'), f);
  if (kind === 'thing') return thing(t);
  if (kind === 'home') return home(building, name);
  if (kind === 'tree') return tree(list[h.instanceId]);

  // The ground. Grass is thin, so a tap beside a clump counts; then whatever is painted here; then a fence close by.
  const bed = now.grass?.find((g) => g.visible && g.userData.list.some(([p, q]) => Math.hypot(p - x, q - y) < 0.9));
  if (bed) return grassBed(layerOf('grass'), bed.userData.f);
  for (const layer of layers.filter((q) => q.on && q.kind === 'shapes').reverse()) {
    const shape = singles(layer.geo).reverse().find((s) => covers(s, x, y));
    if (shape) return show(layer, shape);
  }
  const reach = Math.min(3, Math.max(0.8, h.distance * 0.008));
  const fences = layers.some((q) => q.on && (q.kind === 'fence' || q.kind === 'band')) ? layerOf('fence')?.geo?.features || [] : [];
  const closest = fences.filter(here).map((s) => [s, Math.min(...linesOf(s).map((line) => toPath(line, x, y)))]).sort((p, q) => p[1] - q[1])[0];
  if (closest && closest[1] < reach) return section(closest[0]);
  aim(null);
  shut();
}

/** A second tap on the same spot: go there. A thing fills the picture; bare ground comes a good step closer each time. */
export function tapTwice() {
  if (!touched) return;
  if (walking()) return standBy(touched);
  if (touched.h) return closer(touched);
  centered();
  fly(touched.x, touched.y, Math.max(24, distance() * 0.45), undefined, 0);
}

function covers(f, x, y) {
  const { type, coordinates } = f.geometry;
  if (type === 'Polygon') return onPolygon(area, coordinates, x, y);
  if (type !== 'LineString') return false;
  const line = coordinates.map((p) => local(area, p));
  return line.some((p, i) => i && toSegment(x, y, line[i - 1], p) < (f.properties?.width || 1.2) / 2 + 0.6);
}

/** Land drawn for reference, past the community's edge. */
function outside(x, y) {
  const o = area.around;
  if (!o) return shut();
  if (o.road.some((ring) => inside(ring, x, y))) return card('Around the map', 'Road', [], 'Shown so you can find your way. It is not part of the model.');
  if (inside(o.lot, x, y) || !o.edge) return card('Around the map', 'Not part of the community', [], o.note);
  return card('Around the map', 'Outside the community', [], o.edge);
}
