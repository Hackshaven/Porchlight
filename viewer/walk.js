// Walking: the map from eye level. Drag to look around, tap the ground to go there, and hold
// the arrow buttons to stroll. Homes are solid. A walk can go out on the streets drawn around the
// community, because that is where many homes are seen from, but not onto the neighbor's lot.
import * as T from 'three';
import { $ } from './dom.js';
import { footprint, inside } from './geo.js';
import { cam, canvas, ctl, distance, draw, fly, glide, height, lookThrough, scene, stage } from './scene.js';
import { area, now } from './state.js';

const EYES = 1.65;
/** Meters a second while a button or key is held: a jog, because the point is to get there. */
const PACE = 5;
/** How far a house number or a pin can be read from, in meters. */
const FAR = 70;

const box = $('#map');
/** Where the visitor stands, which way they face (0 is north, clockwise) and how far up they look, in radians, and `from`, how far away the camera was before. */
let me = null;
export const walking = () => Boolean(me);

const ahead = (way) => [Math.sin(way), Math.cos(way)];
/** Which way it is from one spot to another. */
const toward = ([x, y], [u, v]) => Math.atan2(u - x, v - y);

// ---------- where someone can stand

/** Half-meter squares and the number of the home that stands on each (0 is none), worked out the first time someone walks in an area. */
function walls() {
  if (now.walls) return now.walls;
  const [w, h] = now.a.size.map((m) => m * 2 + 1);
  const taken = new Uint16Array(w * h);
  now.homes.forEach((home, i) => {
    for (const [x, y] of footprint(home)) if (x >= 0 && y >= 0 && x * 2 < w && y * 2 < h) taken[y * 2 * w + x * 2] = i + 1;
  });
  return (now.walls = { w, h, taken });
}
/** The number of the home that stands on a spot, or 0. */
const solid = (x, y) => {
  const { w, h, taken } = walls();
  const [i, j] = [Math.round(x * 2), Math.round(y * 2)];
  return i >= 0 && j >= 0 && i < w && j < h ? taken[j * w + i] : 0;
};
/** The neighbor's land, drawn only so people can get their bearings. */
const theirs = (x, y) => Boolean(now.a.around?.lot) && inside(now.a.around.lot, x, y) && !inside(now.ring, x, y);
const open = (x, y) => inside(now.rim, x, y) && !theirs(x, y) && !solid(x, y);

/**
 * Whether nothing stands between two spots. The last `slack` meters don't count, because that is the
 * thing itself. A number belongs to the middle of its home, so that home's own walls count only from `deep` meters.
 */
function clear([x, y], [u, v], slack, deep = slack) {
  const d = Math.hypot(u - x, v - y);
  const own = solid(u, v);
  for (let s = 1; s < d - slack; s++) {
    const wall = solid(x + ((u - x) * s) / d, y + ((v - y) * s) / d);
    if (wall && (wall !== own || s < d - deep)) return false;
  }
  return true;
}

/** The nearest spot to stand on. */
function openNear(x, y) {
  for (let r = 0; r < 60; r += 1) for (let k = 0; k < 16; k++) {
    const [u, v] = [x + r * Math.cos((k * Math.PI) / 8), y + r * Math.sin((k * Math.PI) / 8)];
    if (open(u, v)) return [u, v];
  }
  return [x, y];
}

// ---------- drawing

const SKY = new T.Color('#cfe0ea');
let plain; // the flat land the community seems to stand on, so there is a horizon

/** Leaves out the crowns the visitor is standing in, so nobody looks at the inside of a tree. */
function part(on) {
  const parted = (now.parted ??= new Map());
  for (const m of now.crowns) {
    const near = on ? m.userData.list.flatMap((t, i) => (t.lo < 3.5 && Math.hypot(t.x - me.x, t.y - me.y) < t.r + 0.8 ? [i] : [])) : [];
    if (near.join() === (parted.get(m) || '')) continue;
    const matrices = m.instanceMatrix.array;
    m.userData.all ??= matrices.slice();
    matrices.set(m.userData.all);
    for (const i of near) matrices.fill(0, i * 16, i * 16 + 15);
    m.instanceMatrix.needsUpdate = true;
    parted.set(m, near.join());
  }
}

function pose() {
  part(true);
  const [dx, dy] = ahead(me.way);
  cam.position.set(me.x, me.y, height(now, me.x, me.y) + EYES);
  const c = Math.cos(me.pitch);
  ctl.target.set(dx * c, dy * c, Math.sin(me.pitch)).multiplyScalar(6).add(cam.position);
  ctl.update();
}

/** A phone held upright is narrow, so it gets a taller view to see as much from side to side. */
function lens() {
  const narrow = Math.min(1, stage.clientWidth / stage.clientHeight);
  cam.fov = Math.min(80, (Math.atan(Math.tan(Math.PI / 6) / narrow) * 360) / Math.PI);
  cam.updateProjectionMatrix();
}

/** House numbers and pins show only from close by, when nothing is in the way, and hang at about door height. */
const readable = (m, v) => {
  if (!['num', 'dot', 'here', 'cross'].some((c) => m.classList.contains(c))) return false;
  const d = Math.hypot(v.x - me.x, v.y - me.y);
  if (d > FAR || !clear([me.x, me.y], [v.x, v.y], 9, 16)) return false;
  v.z = Math.min(v.z, height(now, v.x, v.y) + 3.4);
  return true;
};

const NAMES = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
function tellWhere() {
  const near = area.addresses.map((a) => [a, Math.hypot(a.x - me.x, a.y - me.y)]).sort((p, q) => p[1] - q[1])[0]?.[0];
  const text = `${near ? `Near ${near.name}, f` : 'F'}acing ${NAMES[Math.round(((me.way / Math.PI) * 4 + 80) % 8) % 8]}`;
  if ($('#where').textContent !== text) $('#where').textContent = text;
}

// ---------- starting and stopping

/** Goes down to the ground at a spot, facing `way`. */
export async function walk(x, y, way = facing(), pitch = 0) {
  const spot = openNear(x, y);
  if (me) return go(...spot, way, pitch);
  const from = distance();
  const [dx, dy] = ahead(way);
  const landing = fly(spot[0] + dx * 8, spot[1] + dy * 8, 22, [-dx, -dy, 0.45], EYES);
  ctl.landing = true; // touches wait until it is down, so a second tap doesn't stop it halfway
  await landing;
  ctl.landing = false;
  me = { x: spot[0], y: spot[1], way, pitch, from };
  ctl.free = true;
  ctl.dispatchEvent({ type: 'walk' });
  box.classList.add('walking');
  if (!plain) {
    plain = new T.Mesh(new T.CircleGeometry(1400, 48), new T.MeshBasicMaterial({ color: '#c3c6ad' }));
    scene.add(plain);
  }
  plain.position.set(...now.mid, now.floor);
  plain.visible = true;
  scene.background.copy(SKY);
  Object.assign(cam, { near: 0.2, far: 1600 });
  lens();
  lookThrough(readable);
  pose();
  tellWhere();
  canvas.focus({ preventScroll: true }); // the button that was pressed is gone by now
}

/** Which way the camera faces over the map. */
export const facing = () => toward([cam.position.x, cam.position.y], [ctl.target.x, ctl.target.y]);

/** Back to the camera over the map, without moving it. */
function stop() {
  if (!me) return;
  const { x, y, way } = me;
  part(false);
  me = null;
  ctl.free = false;
  box.classList.remove('walking');
  plain.visible = false;
  scene.background.set(getComputedStyle(document.documentElement).getPropertyValue('--tint').trim());
  Object.assign(cam, { near: 2, far: 2500, fov: 32 });
  cam.updateProjectionMatrix();
  lookThrough(null);
  const [dx, dy] = ahead(way);
  ctl.target.set(x, y, height(now, x, y));
  cam.position.set(x - dx * 18, y - dy * 18, ctl.target.z + 12);
  ctl.update();
}
ctl.addEventListener('leave', stop);
ctl.addEventListener('resize', () => {
  lens();
  draw();
});

/** Rises above the spot where the visitor stands, about as far up as they were before. */
export function rise() {
  if (!me) return;
  const { x, y, from } = me;
  ctl.dispatchEvent({ type: 'leave' });
  fly(x, y, Math.min(170, Math.max(70, from)), undefined, 0);
  canvas.focus({ preventScroll: true });
}

/** Stands a few steps back from something, on the side the visitor sees now, where nothing is in the way. */
export function standBy({ x, y, r = 2, h = 3 }) {
  const here = me ? [me.x, me.y] : [cam.position.x, cam.position.y];
  const side = toward([x, y], here);
  const back = r + Math.max(7, h * 1.1);
  for (const far of [back, back + 4, back - 3, r + 3]) for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9, 2.5, -2.5, 3.1]) {
    const [dx, dy] = ahead(side + turn);
    const spot = [x + dx * far, y + dy * far];
    if (open(...spot) && clear(spot, [x, y], r + 1.5)) return walk(...spot, toward(spot, [x, y]), Math.atan((h * 0.5 - EYES) / far));
  }
  return walk(x, y);
}

// ---------- moving

/** Walks a straight line to a spot, as far as it can. */
export function go(x, y, way = me.way, pitch = me.pitch) {
  const from = { ...me };
  const far = Math.hypot(x - me.x, y - me.y);
  const turn = ((way - me.way + Math.PI * 5) % (Math.PI * 2)) - Math.PI;
  let reach = 1;
  for (let s = 0.5; s < far; s += 0.5) if (!open(me.x + ((x - me.x) * s) / far, me.y + ((y - me.y) * s) / far)) {
    reach = Math.max(0, s - 0.5) / far;
    break;
  }
  // someone who asked for a certain spot gets there, even around a corner
  const jump = reach < 1 && (way !== from.way || pitch !== from.pitch);
  return glide(Math.min(1800, 350 + far * 45), (k) => {
    if (!me) return;
    const s = jump ? (k < 0.5 ? 0 : 1) : k * reach;
    Object.assign(me, { x: from.x + (x - from.x) * s, y: from.y + (y - from.y) * s, way: from.way + turn * k, pitch: from.pitch + (pitch - from.pitch) * k });
    pose();
    tellWhere();
  });
}

/** Goes forward this many meters (back, below 0), sliding along a wall instead of stopping dead. */
export function stride(meters) {
  const [dx, dy] = ahead(me.way).map((v) => v * meters);
  if (open(me.x + dx, me.y + dy)) Object.assign(me, { x: me.x + dx, y: me.y + dy });
  else if (open(me.x + dx, me.y)) me.x += dx;
  else if (open(me.x, me.y + dy)) me.y += dy;
  pose();
  tellWhere();
}

export function turn(angle) {
  me.way = (me.way + angle + Math.PI * 2) % (Math.PI * 2);
  pose();
  tellWhere();
}

/** Drags the view: what is under the finger stays there. */
export function look(dx, dy) {
  const each = ((cam.fov * Math.PI) / 180) / canvas.clientHeight;
  me.pitch = Math.min(1.1, Math.max(-1.1, me.pitch + dy * each));
  turn(-dx * each);
}

/** What the arrow buttons and keys do: one step for a tap, or a stroll while they are held. `run` is how long, in seconds. */
export const strides = {
  ahead: (run) => stride(run ? PACE * run : 2.5),
  back: (run) => stride(run ? -PACE * run : -2.5),
  left: (run) => turn(run ? -1.3 * run : -0.35),
  right: (run) => turn(run ? 1.3 * run : 0.35),
};
