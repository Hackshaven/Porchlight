// The 3D map page: loads the map file, opens an area and connects the buttons.
// The page itself (src/pages-map.ts) has every control in its HTML; this file brings them to life.
import * as T from 'three';
import { asking, busy, connectAdded, fetchAdded, linked, take, tapped, useMiddle } from './added.js';
import { $, el, get } from './dom.js';
import { closer, home, place, shut, spotAt, tap, tapTwice, treeAt, unitOf } from './details.js';
import { points } from './labels.js';
import { loadPlaces, refresh } from './layers.js';
import { addMiddle, connectMeasure, measured, measuring, stop, undo } from './measure.js';
import { build, discard } from './model.js';
import { askedFor, openFile, panel, visitSpot } from './panel.js';
import { startsIn } from './geo.js';
import { holdable, listen } from './moves.js';
import { aim, cam, canvas, ctl, draw, fly, frame, glide, height, hold, marks, reshadow, scene, slide, spin, subject, sun, tip, zoom } from './scene.js';
import { allPlaces, fetchNews, homeWith, newsWith, placeWith, takeNews } from './spots.js';
import { area, layerOf, layers, map, now, setArea, setMap, setNow } from './state.js';
import { look, rise, standBy, stride, strides, walk, walking } from './walk.js';

const status = $('#load');
/** The area asked for last. Loading takes a moment, so someone may ask for another before it is done. */
let wanted;

/** Opens an area. Resolves to false if another was asked for in the meantime; the last one asked for wins. */
export async function open(a) {
  wanted = a;
  status.hidden = false;
  status.textContent = `Loading ${a.name}…`;
  if (a !== area && !(await show(a))) return false;
  status.hidden = true;
  return true;
}

async function show(a) {
  const next = await build(a);
  if (a !== wanted || a === area) {
    discard(next);
    return a === wanted;
  }
  if (walking()) ctl.dispatchEvent({ type: 'leave' });
  setArea(a);
  if (now) {
    scene.remove(now.group);
    discard(now);
  }
  setNow(next);
  scene.add(now.group);
  const [x, y] = now.mid;
  const z = height(now, x, y);
  const r = now.span * 0.72;
  const [dx, dy, dz] = a.sun || [120, -178, 238]; // where the sun stood when the ground picture was taken
  sun.position.set(x + dx, y + dy, z + dz);
  sun.target.position.set(x, y, z);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 20, far: 700 });
  sun.shadow.camera.updateProjectionMatrix();
  reshadow();
  for (const b of $('#areas').children) b.setAttribute('aria-pressed', b.a === a);
  if (!asking()) shut(); // someone choosing a spot may be looking for it in the other area
  await refresh();
  if (a !== area) return false;
  panel();
  frame(false);
  return a === wanted;
}

/** For the area buttons: opens one, and says so if its files can't be fetched. */
async function choose(a) {
  try {
    await open(a);
  } catch (err) {
    console.error(err);
    if (a !== wanted) return;
    wanted = area;
    status.textContent = `${a.name} could not load. Check the connection and try again.`;
  }
}

// ---------- controls

/** Stand back to see everything, and put away what was picked. */
const standBack = (top) => {
  if (!busy()) shut();
  frame(top);
};
/** One step of a button: a short glide, so it is clear where the map went. */
const ease = (total, move) => {
  let done = 0;
  glide(220, (k) => {
    move(total * (k - done));
    done = k;
  });
};
const zoomBy = (k) => ease(Math.log(k), (by) => zoom(Math.exp(by)));
/** Buttons and keys that move the map: one step, and what they do each moment while held (`s` is in seconds). */
const moves = {
  in: [() => zoomBy(0.65), (s) => zoom(Math.exp(-1.1 * s))],
  out: [() => zoomBy(1.5), (s) => zoom(Math.exp(1.1 * s))],
  left: [() => (walking() ? strides.left() : ease(0.45, spin)), (s) => (walking() ? strides.left(s) : spin(0.9 * s))],
  right: [() => (walking() ? strides.right() : ease(-0.45, spin)), (s) => (walking() ? strides.right(s) : spin(-0.9 * s))],
  ahead: [() => strides.ahead(), strides.ahead],
  back: [() => strides.back(), strides.back],
};

/** Starts a walk: in front of what is picked, or else wherever is tapped next. While a pin is being placed a tap is for that, so then it starts in the middle. */
function startWalk() {
  if (ctl.landing) return;
  if (busy()) return walk(ctl.target.x, ctl.target.y);
  stop();
  if (!subject) return void ($('#stand').hidden = false);
  const about = subject;
  shut();
  standBy(about);
}
/** Whether the next tap says where to stand. */
const choosingStand = () => !$('#stand').hidden;

const actions = {
  top: () => standBack(true),
  home: () => standBack(false),
  walk: startWalk,
  leave: () => {
    shut();
    rise();
  },
};
/** While a spot is being chosen or measured, the arrow keys move the map under the mark and Enter picks what it is on. */
const nudges = { ArrowLeft: () => slide(-1, 0), ArrowRight: () => slide(1, 0), ArrowUp: () => slide(0, 1), ArrowDown: () => slide(0, -1) };
const choosing = { ...nudges, Enter: useMiddle };
const ruling = { ...nudges, Enter: addMiddle, Backspace: undo };
const keys = { '+': 'in', '=': 'in', '-': 'out' };
const slides = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
const steps = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'ahead', ArrowDown: 'back', a: 'left', d: 'right', w: 'ahead', s: 'back' };

/** Keys that are down while walking. Walking goes on until they are let go, without waiting for the keyboard to repeat. */
const pressed = new Set();
function stroll() {
  let before = performance.now();
  const go = (t) => {
    if (!walking()) pressed.clear();
    if (!pressed.size) return;
    const s = Math.min(0.05, Math.max(0, t - before) / 1000);
    before = t;
    for (const name of pressed) strides[name](s || 0.001);
    requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
}

const box = $('#map');

/** Lets the map cover the whole screen, or puts it back in the page. What is behind it can't be reached meanwhile. */
function fill(on) {
  box.classList.toggle('full', on);
  $('#full').setAttribute('aria-pressed', on);
  $('#full span').textContent = on ? 'Exit full screen' : 'Full screen';
  for (let node = box; node !== document.body; node = node.parentElement) for (const other of node.parentElement.children) if (other !== node) other.inert = on;
}
const full = () => box.classList.contains('full');
/** On a phone the picture is small, so walking and measuring get the whole screen, and give it back at the end. */
let filled = false;
let scrolled = 0;
function spread() {
  if (full() || !matchMedia('(max-width: 820px)').matches) return;
  filled = true;
  scrolled = scrollY;
  fill(true);
}
function fold() {
  if (!filled) return;
  filled = false;
  fill(false);
  scrollTo(0, scrolled);
}
ctl.addEventListener('walk', spread);
ctl.addEventListener('leave', fold);
ctl.addEventListener('measure', ({ on }) => (on ? spread() : fold()));

/** Scrolling moves the page until someone starts using the map; from then on it zooms, until the pointer leaves. */
function shareWheel() {
  let using = false;
  let timer;
  box.addEventListener('pointerdown', () => (using = true));
  box.addEventListener('pointerleave', () => (using = false));
  $('#stage').addEventListener('wheel', (e) => {
    if (using || full() || e.ctrlKey || e.metaKey) return;
    e.stopPropagation();
    $('#hint').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => ($('#hint').hidden = true), 1500);
  }, { capture: true, passive: true });
}

function connect() {
  shareWheel();
  for (const b of $('#tools').querySelectorAll('[data-do]')) {
    const name = b.dataset.do;
    if (moves[name]) holdable(b, ...moves[name]);
    else b.onclick = () => now && actions[name]();
  }
  $('#stand-here').onclick = () => {
    $('#stand').hidden = true;
    walk(ctl.target.x, ctl.target.y);
  };
  $('#stand-stop').onclick = () => {
    $('#stand').hidden = true;
    canvas.focus({ preventScroll: true });
  };
  $('#full').onclick = () => fill(!full());
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (choosingStand()) $('#stand').hidden = true;
    else if (!$('#card').hidden || busy()) shut();
    else if (measuring()) stop();
    else if (walking()) rise();
    else fill(false);
  });
  canvas.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = walking() && steps[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (step) {
      e.preventDefault();
      hold();
      const was = pressed.size;
      pressed.add(step);
      if (!was) stroll();
      return;
    }
    const way = slides[e.key];
    const act = (asking() && choosing[e.key]) || (measuring() && !e.shiftKey && ruling[e.key]) || (keys[e.key] && moves[keys[e.key]][0]) || (way && (e.shiftKey ? () => (way[0] ? ease(way[0] * -0.45, spin) : ease(way[1] * 0.2, tip)) : () => slide(way[0] * 2, way[1] * 2)));
    if (!act || (walking() && e.key !== 'Enter')) return;
    e.preventDefault();
    hold();
    act();
  });
  canvas.addEventListener('keyup', (e) => pressed.delete(steps[e.key.length === 1 ? e.key.toLowerCase() : e.key]));
  canvas.addEventListener('blur', () => pressed.clear());
  listen({
    get walker() {
      return walking() && { look, stride };
    },
    tap(e) {
      $('#tip').hidden = true;
      if (choosingStand()) {
        const spot = spotAt(e);
        if (!spot) return;
        $('#stand').hidden = true;
        walk(...spot);
      } else if (!measured(e) && !tapped(e)) tap(e);
    },
    double: (e) => measured(e, true) || tapped(e) || tapTwice(),
  });
  $('#stage').addEventListener('pointerdown', () => ($('#tip').hidden = true), { once: true });
  $('#card-close').onclick = () => {
    shut();
    canvas.focus({ preventScroll: true });
  };
  const own = $('#file');
  if (own) {
    own.onchange = async () => {
      if (own.files[0]) await openFile(own.files[0]);
      own.value = '';
    };
  }
  $('#find').onchange = (e) => find(e.target.value);
}

/** The picker for places and homes. Each choice is "at:" and a place's key, or "area:list:number". */
function fillFinder() {
  const options = (a, list, skip = []) => (a[list] || []).map((p, j) => [p.name, `${map.areas.indexOf(a)}:${list}:${j}`]).filter(([name]) => !skip.includes(name));
  const titles = allPlaces().map(([, f]) => [f.properties.title, `at:${f.properties.id}`]);
  const group = (label, list) => (list.length ? [el('optgroup', { label }, ...list.map(([textContent, value]) => el('option', { value, textContent })))] : []);
  const places = map.areas.flatMap((a) => options(a, 'places', titles.map(([name]) => name)));
  $('#find').append(
    ...group('Places', titles),
    ...group(titles.length ? 'More to see' : 'Places', places),
    ...map.areas.flatMap((a) => group(map.areas.length > 1 ? `Homes: ${a.name}` : 'Homes', options(a, 'addresses'))),
  );
}

async function find(value) {
  if (!value) return;
  if (value.startsWith('at:')) return visitSpot(...(newsWith(value.slice(3)) || placeWith(value.slice(3))), busy() || measuring());
  const [i, list, j] = value.split(':');
  const a = map.areas[i];
  const spot = a[list][j];
  if (a !== area && !(await open(a))) return;
  points();
  if (list === 'places' && !busy() && !measuring()) {
    const trees = layerOf('show-trees');
    if (trees && !trees.on && treeAt(spot)) {
      trees.on = true; // asking for a tree brings the trees back
      await refresh();
      panel();
    }
    return place(spot);
  }
  // a building can hold several addresses; match on the whole address, then on the number
  const number = (s) => s.split(' ')[0];
  const building = now.homes.find((h) => h.addresses.includes(spot.name)) || now.homes.find((h) => h.addresses.some((s) => number(s) === number(spot.name)));
  const m = el('div', { className: 'tag here', textContent: spot.name });
  m.at = new T.Vector3(spot.x, spot.y, height(now, spot.x, spot.y) + (building?.height ?? 9) + 2);
  marks.append(m);
  if (!building || busy() || measuring()) return fly(spot.x, spot.y, 90);
  const about = unitOf(building, spot.name);
  aim(null, about);
  home(building, spot.name);
  closer(about);
}

/** What a link names (?at=dog-park): a place, the news there, or a home. */
function askedAt(key) {
  if (!key) return null;
  const spot = newsWith(key, true) || placeWith(key);
  if (spot) return { f: spot[1], go: () => visitSpot(...spot) };
  const home = homeWith(key);
  return home ? { a: map.areas[parseInt(home, 10)], go: () => find(home) } : { go: () => gone('The place that link points to is not on the map now.') };
}

/** Says something over the picture for a moment. */
function gone(text) {
  status.textContent = text;
  status.hidden = false;
  setTimeout(() => status.textContent === text && (status.hidden = true), 5000);
}

export async function start() {
  const [adding, telling] = [fetchAdded(), fetchNews()];
  setMap(await get('map.json'));
  take(await adding);
  takeNews(await telling);
  await loadPlaces();
  connect();
  connectAdded();
  connectMeasure();
  fillFinder();
  if (map.areas.length > 1) {
    for (const a of map.areas) {
      const b = el('button', { type: 'button', textContent: a.name });
      b.a = a;
      b.onclick = () => a !== wanted && choose(a);
      $('#areas').append(b);
    }
  }
  // street names are drawn as pictures, so their font has to be here first
  await document.fonts?.load(`700 72px ${getComputedStyle(document.body).fontFamily}`).catch(() => {});
  const asked = new URLSearchParams(location.search);
  askedFor(asked.get('layer'));
  const link = linked() || askedAt(asked.get('at'));
  await open(link?.a || (link?.f && map.areas.find((a) => startsIn(a, link.f))) || map.areas[0]);
  if (asked.get('at')) box.scrollIntoView({ block: 'nearest' });
  await link?.go();
}

/** For checks in a real browser: enough to open an area, switch layers and place the camera. */
window.porchlightMap = {
  open, refresh, panel, draw, height, cam, ctl,
  get map() { return map; },
  get area() { return area; },
  get layers() { return layers; },
  get now() { return now; },
};
