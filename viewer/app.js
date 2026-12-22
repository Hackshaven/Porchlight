// The 3D map page: loads the map file, opens an area and connects the buttons.
// The page itself (src/pages-map.ts) has every control in its HTML; this file brings them to life.
import * as T from 'three';
import { $, el, get } from './dom.js';
import { home, place, shut, tap } from './details.js';
import { points } from './labels.js';
import { refresh } from './layers.js';
import { build, discard } from './model.js';
import { openFile, panel } from './panel.js';
import { cam, canvas, ctl, draw, fly, frame, height, marks, reshadow, scene, spin, sun, zoom } from './scene.js';
import { area, layers, map, now, setArea, setMap, setNow } from './state.js';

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
  shut();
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
  shut();
  frame(top);
};
const actions = { in: () => zoom(0.75), out: () => zoom(1.33), left: () => spin(0.35), right: () => spin(-0.35), top: () => standBack(true), home: () => standBack(false) };
const keys = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'in', ArrowDown: 'out', '+': 'in', '=': 'in', '-': 'out' };

const box = $('#map');

/** Lets the map cover the whole screen, or puts it back in the page. What is behind it can't be reached meanwhile. */
function fill(on) {
  box.classList.toggle('full', on);
  $('#full').setAttribute('aria-pressed', on);
  $('#full span').textContent = on ? 'Exit full screen' : 'Full screen';
  for (let node = box; node !== document.body; node = node.parentElement) for (const other of node.parentElement.children) if (other !== node) other.inert = on;
}
const full = () => box.classList.contains('full');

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
  $('#tools').onclick = (e) => actions[e.target.closest('button')?.dataset.do]?.();
  $('#full').onclick = () => fill(!full());
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if ($('#card').hidden) fill(false);
    else shut();
  });
  canvas.addEventListener('keydown', (e) => {
    if (!keys[e.key] || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    actions[keys[e.key]]();
  });
  let down = null;
  canvas.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  canvas.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) tap(e); // a tap, not a drag
    down = null;
  });
  $('#card-close').onclick = () => {
    shut();
    canvas.focus({ preventScroll: true });
  };
  $('#file').onchange = async (e) => {
    if (e.target.files[0]) await openFile(e.target.files[0]);
    e.target.value = '';
  };
  $('#find').onchange = (e) => find(e.target.value);
}

/** The address and place picker. Each choice is "area:list:number". */
function fillFinder() {
  const options = (list) => map.areas.flatMap((a, i) => (a[list] || []).map((p, j) => el('option', { value: `${i}:${list}:${j}`, textContent: p.name })));
  $('#find').append(...options('addresses'), ...options('places'));
}

async function find(value) {
  if (!value) return;
  const [i, list, j] = value.split(':');
  const a = map.areas[i];
  const spot = a[list][j];
  if (a !== area && !(await open(a))) return;
  points();
  if (list === 'places') return place(spot);
  const m = el('div', { className: 'tag here', textContent: spot.name });
  m.at = new T.Vector3(spot.x, spot.y, height(now, spot.x, spot.y) + 13);
  marks.append(m);
  fly(spot.x, spot.y, 125);
  // a building can hold several addresses; match on the whole address, then on the number
  const number = (s) => s.split(' ')[0];
  const building = now.homes.find((h) => h.addresses.includes(spot.name)) || now.homes.find((h) => h.addresses.some((s) => number(s) === number(spot.name)));
  if (building) home(building, spot.name);
}

export async function start() {
  setMap(await get('map.json'));
  connect();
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
  await open(map.areas[0]);
}

/** For checks in a real browser: enough to open an area, switch layers and place the camera. */
window.porchlightMap = {
  open, refresh, panel, draw, height, cam, ctl,
  get map() { return map; },
  get area() { return area; },
  get layers() { return layers; },
  get now() { return now; },
};
