// The list of layers: a checkbox for each, and under a layer that is on, its color key,
// where the information comes from, and its items as buttons that fly to them.
import { waiting } from './added.js';
import { $, day, el, money } from './dom.js';
import { firstPoint, inkOn, local, shapeProblem, singles, startsIn } from './geo.js';
import { heart } from './places.js';
import { grassBed, show, visitSection } from './details.js';
import { flagged, icon } from './labels.js';
import { colorOf, here, modeOf, refresh, valueOf } from './layers.js';
import { aim, distanceFor, fly, marks } from './scene.js';
import { area, layerOf, layers, map, now } from './state.js';
import { open } from './app.js';

/** Tree layers all recolor the trees, and band layers all stripe the fences, so only one of each shows at a time. */
const oneAtATime = (l) => l.kind === 'trees' || l.kind === 'band';

export function turnOn(l) {
  l.on = true;
  if (oneAtATime(l)) for (const other of layers) if (other !== l && other.kind === l.kind) other.on = false;
}

/** The groups that are folded open. The first starts that way, and so do places, unless a link asks for another. */
const unfolded = new Set();

/** Turns on the layers a link names (?layer=flood or ?layer=flood,trees), with their groups folded open. */
export function askedFor(ids) {
  for (const l of layers.filter((q) => ids?.split(',').includes(q.id))) {
    turnOn(l);
    unfolded.add(l.group);
  }
}

function row(l) {
  const box = el('input', { type: 'checkbox', checked: Boolean(l.on), id: 'layer-' + l.id });
  box.onchange = async () => {
    if (box.checked) turnOn(l);
    else l.on = false;
    await refresh();
    panel();
    document.getElementById(box.id)?.focus({ preventScroll: true });
  };
  const node = el('div', { className: 'layer' }, el('label', {}, box, l.name));
  if (l.on) node.append(about(l));
  return node;
}

export function panel() {
  const side = $('.map .side');
  const scroll = side.scrollTop;
  const names = [...new Set(layers.map((l) => l.group))];
  if (!$('#layers').children.length && !unfolded.size) [names[0], ...layers.filter((l) => l.places || l.news).map((l) => l.group)].forEach((name) => unfolded.add(name));
  const groups = names.map((name) => {
    const own = layers.filter((l) => l.group === name);
    const on = own.filter((l) => l.on).length;
    const box = el('details', { className: 'group', open: unfolded.has(name) }, el('summary', {}, name, on ? el('span', { className: 'badge', textContent: `${on} on` }) : ''), ...own.map(row));
    box.ontoggle = () => (box.open ? unfolded.add(name) : unfolded.delete(name));
    return box;
  });
  $('#layers').replaceChildren(...groups);
  side.scrollTop = scroll;
}

export const say = (text, className = '') => el('p', { textContent: text, className });
const swatch = (color) => {
  const s = el('span', { className: 'swatch' });
  s.style.background = color;
  return s;
};

/** What shows under a layer that is on. */
function about(l) {
  const box = el('div', { className: 'about' });
  if (l.legend) box.append(...scale(l));
  const colors = l.news ? [] : keyOf(l); // each line of the news has its own picture and color
  if (colors.length) box.append(el('ul', { className: 'keys' }, ...colors.map(([label, color]) => el('li', {}, swatch(color), label))));
  if (l.note) box.append(say(l.note));
  if (l.source) box.append(say(`Source: ${l.source}${l.when ? `, ${l.when}` : l.asOf ? `, ${day(l.asOf)}` : ''}.${l.audience === 'board' ? ' Board only.' : ''}`));
  if (l.places || l.news) box.append(items(l.geo.features.map((f) => spotItem(l, f))));
  else if (l.geo?.features.length && l.kind === 'points') box.append(items(l.geo.features.map((f, i) => pointItem(l, f, i)).filter(Boolean)));
  else if (l.added) box.append(say('None on the map yet.'));
  if (l.added === 'requests') box.append(...waiting());
  if (l.geo && l.kind === 'grass') box.append(items(l.geo.features.map((f) => bedItem(l, f))));
  if (l.geo && l.flags) box.append(...sections(l));
  return box;
}

function scale(l) {
  const end = l.ramp.at(-1)[0];
  const bar = el('div', { className: 'ramp' });
  bar.style.background = `linear-gradient(90deg,${l.ramp.map(([v, c]) => `${c} ${(v / end) * 100}%`)})`;
  return [say(l.legend.title), bar, el('div', { className: 'ticks' }, ...l.legend.ticks.map((t) => el('span', { textContent: t })))];
}

function keyOf(l) {
  if (l.colors) return Object.entries(l.colors);
  const mode = l.kind === 'trees' && modeOf(l);
  if (!mode) return [];
  const counts = {};
  now.trees.forEach((t, i) => (counts[mode.keyOf(t, i)] = (counts[mode.keyOf(t, i)] || 0) + 1));
  return Object.entries(mode.colors).filter(([k]) => counts[k]).map(([k, color]) => [`${k}: ${counts[k]}`, color]);
}

export const items = (list) => el('ul', { className: 'items' }, ...list.map((node) => el('li', {}, node)));

/** Opens the area a shape is in, if it is not the one showing. Null if another area was chosen meanwhile. */
export async function goTo(f) {
  const a = map.areas.find((q) => startsIn(q, f));
  if (a && a !== area && !(await open(a))) return null;
  return local(area, firstPoint(f));
}

function pointItem(l, f, i) {
  const p = f.properties || {};
  // the same item can be drawn in several places; list it once
  const same = (q) => q.properties && q.properties.n != null && q.properties.n === p.n && q.properties.title === p.title;
  if (!l.added && l.geo.features.findIndex(same) < i && p.n != null) return null;
  const words = [el('b', { textContent: p.n ?? i + 1 }), el('span', { textContent: (p.title || 'Point') + (f.geometry ? '' : ' (not placed yet)') }), el('span', { className: 'cost', textContent: p.cost ? money(p.cost) : '' })];
  if (!f.geometry) return el('div', {}, ...words);
  const button = el('button', { type: 'button' }, ...words);
  button.onclick = () => visitPoint(l, f);
  return button;
}

/** A place in the list, or one with news and what the first of it is. */
function spotItem(l, f) {
  const p = f.properties;
  const picture = el('span', { className: 'swatch pict' }, icon(p.icon));
  picture.style.background = colorOf(l, f);
  picture.style.color = inkOn(colorOf(l, f));
  const button = el('button', { type: 'button' }, picture, el('span', {}, p.title, ...(p.news || []).map((n) => el('small', { textContent: `${n.title} · ${n.when}` }))));
  button.onclick = () => visitSpot(l, f);
  return button;
}

/** Goes to a place and opens its card. With `quietly` it only goes there. */
export async function visitSpot(l, f, quietly = false) {
  if (!(await goTo(f))) return;
  if (!l.on) {
    turnOn(l);
    await refresh();
    panel();
  }
  const { x, y, r } = heart(area, f);
  fly(x, y, Math.max(75, distanceFor(r * 1.5)));
  if (quietly) return;
  aim(null, { x, y, r, h: 0 });
  show(l, f, [...marks.children].find((m) => m.f?.properties.id === f.properties.id));
}

/** Goes to a point and opens its card. */
export async function visitPoint(l, f) {
  const spot = await goTo(f);
  if (!spot) return;
  const [x, y] = spot;
  fly(x, y, 110);
  aim(null, { x, y, r: 6, h: 0 });
  show(l, f, [...marks.children].find((m) => m.f === f || m.f?.properties === f.properties));
}

function bedItem(l, f) {
  const p = f.properties;
  const button = el('button', { type: 'button' }, swatch(colorOf(l, f)), el('span', {}, p.title, el('small', { textContent: `${p.count} clumps` })));
  button.onclick = async () => {
    const clumps = singles({ features: [f] });
    const spot = await goTo(clumps[clumps.length >> 1]);
    if (!spot) return;
    grassBed(l, f);
    fly(...spot, 34, [-0.75, 0.55, 0.55]);
  };
  return button;
}

/** For a fence layer that carries flags: a picker for every section, then the ones to look at, worst first. */
function sections(l) {
  const all = l.geo.features;
  const worst = Object.keys(l.colors);
  const pick = el(
    'select',
    { id: 'pick-section' },
    el('option', { value: '', textContent: 'Choose a section' }),
    ...map.areas.map((a) => el('optgroup', { label: a.name }, ...all.map((f, i) => [f, i]).filter(([f]) => startsIn(a, f)).map(([f, i]) => el('option', { value: i, textContent: f.properties.title })))),
  );
  pick.onchange = () => pick.value && visit(all[pick.value]);
  const buttons = flagged(l)
    .sort((p, q) => worst.indexOf(valueOf(l, q)) - worst.indexOf(valueOf(l, p)))
    .map((f) => {
      const b = el('button', { type: 'button' }, swatch(colorOf(l, f)), el('span', {}, f.properties.title, el('small', { textContent: valueOf(l, f) })));
      b.onclick = () => visit(f);
      return b;
    });
  return [el('label', { htmlFor: 'pick-section', textContent: 'Find a section' }), pick, say(`${buttons.length} of ${all.length} sections are flagged:`), items(buttons)];
}

export async function visit(f) {
  if (!(await goTo(f))) return;
  layerOf('fence').on = true;
  await refresh();
  panel();
  visitSection(f);
}

/** Opens a GeoJSON file from the visitor's own device. It is drawn here and sent nowhere. */
export async function openFile(f) {
  const said = $('#file-note');
  let l;
  try {
    const geo = JSON.parse(await f.text());
    if (geo.type !== 'FeatureCollection' || !Array.isArray(geo.features)) throw new Error('not a FeatureCollection');
    const bad = geo.features.map((q) => q?.geometry && shapeProblem(q.geometry)).find(Boolean);
    if (bad) throw new Error(bad);
    l = { id: 'file-' + layers.length, group: 'Opened files', name: f.name.replace(/\.(geo)?json$/i, ''), kind: 'shapes', opened: true, color: '#B0327A', opacity: 0.85, on: true, geo, source: 'a file you opened' };
    const n = singles(geo).filter(here).length;
    layers.push(l);
    unfolded.add(l.group);
    await refresh();
    panel();
    said.textContent = n ? `${n} item${n > 1 ? 's' : ''} from ${f.name} ${n > 1 ? 'are' : 'is'} on the map.` : `${f.name} opened, but nothing in it falls inside this area.`;
  } catch (err) {
    console.error(err);
    said.textContent = `${f.name} could not be read as GeoJSON.`;
    // if it got as far as being drawn, take it off again so the rest of the map keeps working
    if (layers.includes(l)) {
      layers.splice(layers.indexOf(l), 1);
      await refresh();
    }
  }
}
