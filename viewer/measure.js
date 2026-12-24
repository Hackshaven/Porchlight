// Measuring: tap spots on the map, and it says how far, how big and how much higher. It works for
// everyone who can open the map, and nothing is saved or sent. The sums and the words are in sizes.js.
import * as T from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { cross, target } from './added.js';
import { landed, shut } from './details.js';
import { $, cssVar, el } from './dom.js';
import { points } from './labels.js';
import { centered, ctl, distance, draw, height, marks } from './scene.js';
import { area, now } from './state.js';
import { along, crosses, sayArea, sayFill, sayLength, sayRise, trueGround, within } from './sizes.js';

const panel = $('#measuring');
/** What has been tapped, as { x, y, z, ground }. It stays when the panel closes, until "Start over" or another area. */
let spots = [];
/** The area the spots are in. */
let of = null;
/** 'line' for a distance or 'area' for a shape, whose last corner joins its first. */
let kind = 'line';

export const measuring = () => !panel.hidden;
const closed = () => kind === 'area' && spots.length > 2;
/** The spots in order, back to the first one for a shape. */
const round = () => (closed() ? [...spots, spots[0]] : spots);

const redraw = () => {
  say();
  points();
  draw();
};

/** Opens the panel, or closes it. */
export function measure() {
  if (measuring()) return stop();
  shut();
  toggle(true);
}
export const stop = () => measuring() && toggle(false);

function toggle(on) {
  panel.hidden = !on;
  $('#map').classList.toggle('measuring', on);
  $('#measure').setAttribute('aria-pressed', on);
  redraw();
  ctl.dispatchEvent({ type: 'measure', on });
  centered();
}

/** `quick` is the second of two quick taps. It is a spot of its own unless it landed on the first one. */
function add(spot, quick) {
  const from = spots.at(-1);
  const near = (p, meters) => p && Math.hypot(p.x - spot.x, p.y - spot.y, p.z - spot.z) < meters;
  // the same spot again, or the first corner tapped to close the shape, which it does by itself
  if (near(from, quick ? distance() * 0.012 : 0.05) || (closed() && near(spots[0], distance() * 0.015))) return;
  spots.push(spot);
  redraw();
}

/** Uses a tap while measuring. */
export function measured(e, quick) {
  if (!measuring()) return false;
  const spot = landed(e);
  if (spot) add(spot, quick);
  return true;
}

/** Takes the spot under the mark in the middle of the picture. */
export const addMiddle = () => add({ x: target.x, y: target.y, z: target.z, ground: true });

export function undo() {
  spots.pop();
  redraw();
}

const NEXT = {
  line: ['Tap or click where to start.', 'Now the next spot.'],
  area: ['Tap or click the first corner.', 'Now the next corner.', 'One more corner.'],
};

/** Says what has been measured so far, or what to do next. */
function say() {
  if (of !== area) {
    of = area;
    spots = [];
  }
  const flat = trueGround(area);
  const inside = closed() ? within(spots.map(flat)) : 0;
  const [a, b] = [spots[0], spots.at(-1)];
  let size = '';
  let more = NEXT[kind][spots.length];
  if (closed() && crosses(spots)) more = 'Two sides cross or touch, so this shape has no area. Undo the last corner or start over.';
  else if (closed()) {
    size = sayArea(inside);
    more = `${sayLength(along(round().map(flat)))} around the edge`;
  } else if (kind === 'line' && spots.length > 1) {
    const run = along(spots.map(flat));
    size = sayLength(run);
    more = sayRise(b.z - a.z, a.ground && b.ground ? run : 0);
  }
  $('#measured').replaceChildren(...(size ? [el('strong', { textContent: size })] : []), el('span', { textContent: more }));
  $('#fill').hidden = kind !== 'area';
  $('#yards').textContent = closed() && size ? sayFill(inside, Number($('#deep').value)) : '';
  for (const b of panel.querySelectorAll('[data-measure]')) b.setAttribute('aria-pressed', b.dataset.measure === kind);
  for (const id of ['#measure-undo', '#measure-clear']) $(id).disabled = !spots.length;
}

// ---------- drawing

const at = (p) => new T.Vector3(p.x, p.y, p.z + 0.12);

/** A stretch that follows the ground, a meter at a time. One that touches a roof or a wall goes straight. It leaves out its end. */
function stretch(a, b) {
  const n = a.ground && b.ground ? Math.min(400, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y))) : 1;
  return Array.from({ length: n }, (_, i) => {
    const [x, y] = [a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n];
    return at(i ? { x, y, z: height(now, x, y) } : a);
  });
}

/** Draws the line or the shape over everything, so a tree or a roof can't hide part of it. Drawn again whenever the pins are. */
export function drawMeasure() {
  if (!measuring()) return;
  if (of !== area) say();
  marks.append(cross());
  for (const p of spots) marks.append(Object.assign(el('i', { className: 'knot' }), { at: at(p) }));
  const ring = round();
  if (ring.length < 2) return;
  const flat = trueGround(area);
  const path = ring.flatMap((p, i) => {
    if (!i) return [];
    const q = ring[i - 1];
    marks.append(Object.assign(el('div', { className: 'tag long', textContent: sayLength(along([q, p].map(flat))) }), { at: at(q).lerp(at(p), 0.5) }));
    return stretch(q, p);
  });
  if (closed() && !crosses(spots)) {
    const shape = new T.BufferGeometry().setFromPoints(path);
    shape.setIndex(T.ShapeUtils.triangulateShape(path.map((p) => new T.Vector2(p.x, p.y)), []).flat());
    top(new T.Mesh(shape, new T.MeshBasicMaterial({ color: cssVar('--accent'), opacity: 0.35, side: T.DoubleSide })), 1);
  }
  path.push(at(ring.at(-1)));
  const line = new LineGeometry().setPositions(path.flatMap((p) => p.toArray()));
  top(new Line2(line, new LineMaterial({ color: cssVar('--on-brand'), linewidth: 7 })), 2);
  top(new Line2(line, new LineMaterial({ color: cssVar('--brand'), linewidth: 3.5 })), 3);
}

/** Puts something over the rest of the picture, in this order. */
function top(o, order) {
  Object.assign(o.material, { transparent: true, depthTest: false, depthWrite: false });
  o.renderOrder = 10 + order;
  now.stems.add(o);
}

export function connectMeasure() {
  $('#measure').onclick = () => now && measure();
  $('#measure-stop').onclick = () => {
    stop();
    $('#measure').focus({ preventScroll: true });
  };
  $('#measure-here').onclick = addMiddle;
  $('#measure-undo').onclick = undo;
  $('#measure-clear').onclick = () => {
    spots = [];
    redraw();
  };
  $('#deep').onchange = say;
  for (const b of panel.querySelectorAll('[data-measure]'))
    b.onclick = () => {
      kind = b.dataset.measure;
      redraw();
      centered();
    };
}
