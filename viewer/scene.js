// The 3D scene, camera and light, and the drawing of each frame. Frames are drawn only
// when something changes, so an open map doesn't run down a phone's battery.
import * as T from 'three';
import { $, cssVar } from './dom.js';
import { apart, groundAt, keepInside } from './geo.js';
import { now } from './state.js';

export const canvas = $('#view');
/** Holds everything drawn as HTML over the picture: pins, house numbers and names. */
export const marks = $('#marks');
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

export const gl = new T.WebGLRenderer({ canvas, antialias: true });
gl.setPixelRatio(Math.min(devicePixelRatio, 2));
gl.shadowMap.enabled = true;
gl.shadowMap.type = T.PCFShadowMap;
gl.shadowMap.autoUpdate = false;

export const scene = new T.Scene();
export const cam = new T.PerspectiveCamera(32, 1, 2, 2500);
cam.up.set(0, 0, 1); // height is z
/** How low and how high the camera may stand over what it looks at, in radians: never level with the ground, and never quite straight above, so there is always a way up. */
const LOWEST = 0.12;
const HIGHEST = 1.569;
/** What the camera looks at. `free` is for walking, where walk.js places the camera by itself, and `landing` is on the way down to it. */
export const ctl = Object.assign(new T.EventDispatcher(), {
  target: new T.Vector3(),
  minDistance: 10,
  maxDistance: 900,
  free: false,
  landing: false,
  /** Points the camera at the target, within the limits, and says that the view has changed. */
  update() {
    if (!this.free) {
      const o = cam.position.clone().sub(this.target);
      const far = Math.min(this.maxDistance, Math.max(this.minDistance, o.length()));
      const high = Math.min(HIGHEST, Math.max(LOWEST, Math.asin(o.z / (o.length() || 1))));
      const way = Math.atan2(o.y, o.x);
      cam.position.set(Math.cos(way) * Math.cos(high), Math.sin(way) * Math.cos(high), Math.sin(high)).multiplyScalar(far).add(this.target);
    }
    cam.lookAt(this.target);
    cam.updateMatrixWorld();
    this.dispatchEvent({ type: 'change' });
  },
});

// Tuned so a flat surface in the sun shows its picture's own color.
scene.add(new T.HemisphereLight(0xf6f9ff, 0xcfc6b4, 1.62));
export const sun = new T.DirectionalLight(0xfff8ec, 2.25);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.12;
scene.add(sun, sun.target);

export const height = (b, x, y) => groundAt(b.a.grid, b.z, x, y);
/** How far away the visitor is looking from, in meters. */
export const distance = () => cam.position.distanceTo(ctl.target);
/** Ask for the shadows to be worked out again on the next frame. */
export const reshadow = () => (gl.shadowMap.needsUpdate = true);

let queued = false;
let twice = false;
export const draw = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(paint);
};
/** three.js uploads new colors on repeated shapes one frame late, so draw a second frame after changing them. */
export const drawTwice = () => {
  twice = true;
  draw();
};

/** While walking: says whether a mark can be seen from where the visitor stands, and moves it down to eye level. */
let sees = null;
export const lookThrough = (test) => (sees = test);

export function paint() {
  queued = false;
  gl.render(scene, cam);
  if (twice) {
    twice = false;
    draw();
  }
  placeMarks();
}

/** How far apart pins are kept on the screen, in pixels: enough to tap each one. */
const PIN_GAP = 40;
/** Half a pin's button. A pin that makes room for another stays this far inside the picture. */
const PIN_HALF = 22;
const CONTROLS = ['#areas', '#finder', '#tools'].map($);

/** Moves each HTML mark to its spot in the picture. Pins make room for each other, and a label that would cover another waits until you zoom in. */
function placeMarks() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const v = new T.Vector3();
  // the buttons over the picture cover what is behind them
  const { left, top } = canvas.getBoundingClientRect();
  const taken = CONTROLS.map((c) => c.getBoundingClientRect()).filter((c) => c.width).map((c) => [c.x + c.width / 2 - left, c.y + c.height / 2 - top, c.width / 2, c.height / 2]);
  const size = (m) => (m.half ??= [m.offsetWidth / 2 + 2, m.offsetHeight / 2 + 1]);
  const fits = (m, x, y) => {
    const [a, b] = size(m);
    if (taken.some(([p, q, c, d]) => Math.abs(p - x) < a + c && Math.abs(q - y) < b + d)) return false;
    taken.push([x, y, a, b]);
    return true;
  };
  // pins first, so no label covers one: what is picked, then news; then the chosen home and what is being measured, then house numbers, then street names
  const rank = (m) => (m.matches('.dot') ? (m.matches('.sel') ? 5 : m.matches('.hot') ? 4 : 3) : m.matches('.here, .long') ? 2 : m.matches('.num') ? 1 : 0);
  const spots = [];
  for (const m of [...marks.children].sort((p, q) => rank(q) - rank(p))) {
    v.copy(m.at);
    if (sees && !sees(m, v)) {
      m.style.visibility = 'hidden';
      continue;
    }
    v.project(cam);
    const out = v.z > 1 || v.x < -1.05 || v.x > 1.05 || v.y < -1.05 || v.y > 1.1;
    spots.push({ m, out, z: v.z, x: ((v.x + 1) * w) / 2, y: ((1 - v.y) * h) / 2, still: m.classList.contains('sel') });
  }
  const pins = new Map(apart(spots.filter((s) => !s.out && s.m.classList.contains('dot')), PIN_GAP, [PIN_HALF, PIN_HALF, w - covered - PIN_HALF, h - PIN_HALF]).map((s) => [s.m, s]));
  for (const { x, y } of pins.values()) taken.push([x, y, 17, 17]);
  // the name of a place goes under its pin, or above it, or waits until there is room. From far away only news has its name.
  for (const [m, { x, y }] of pins) {
    const name = m.querySelector('.tag');
    if (!name) continue;
    const half = (m.wide ??= name.offsetWidth / 2);
    const side = (m.matches('.hot, .sel') || marks.classList.contains('named')) && [28, -30].find((up) => !taken.some(([p, q, c, d]) => Math.abs(p - x) < half + c && Math.abs(q - y - up) < 9 + d));
    m.classList.toggle('titled', Boolean(side));
    m.classList.toggle('above', side < 0);
    if (side) taken.push([x, y + side, half, 10]);
  }
  for (const s of spots) {
    const { m, out, z } = s;
    let { x, y } = pins.get(m) || s;
    const tag = m.classList.contains('tag');
    // a name at the edge of the screen moves in enough to be read
    const edge = w - covered;
    if (tag && x > 0 && x < edge + size(m)[0]) x = Math.min(edge - size(m)[0], Math.max(size(m)[0], x));
    const off = out || (tag && x > edge);
    m.style.visibility = off || (tag && !fits(m, x, y) && !m.matches('.here, .long')) ? 'hidden' : 'visible';
    m.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)${tag ? ' translate(-50%,-50%)' : ''}`;
    m.style.zIndex = Math.round((1 - z) * 1e5) + (m.classList.contains('sel') ? 2e5 : m.classList.contains('hot') ? 1e5 : 0); // what is picked, then news, then the closest
  }
}

ctl.addEventListener('change', draw);

// ---------- keeping the middle of the view in the middle of what can be seen

export const stage = $('#stage');
/** How many pixels of the picture's right side are behind the layer list. None on a phone, where the list is below. */
let covered = 0;
/** How far the picture is moved up, in pixels. */
let lift = 0;
/** Set while the whole area is in view and nobody has moved the camera, so a new size can fit it again. */
let framed = null;

function setLift(value) {
  lift = value;
  const { clientWidth: w, clientHeight: h } = stage;
  cam.setViewOffset(w, h, covered / 2, lift, w, h);
  draw();
}

/** Things near the bottom look bigger, so the whole area sits better a little high. */
const usual = () => stage.clientHeight * 0.045;

new ResizeObserver(() => {
  const { right, width: w, height: h } = stage.getBoundingClientRect();
  if (!w || !h) return; // hidden for a moment: nothing to fit, and the view has to come back as it was
  const side = $('.map .side').getBoundingClientRect();
  covered = side.width && right - side.left < w / 2 ? right - side.left : 0;
  gl.setSize(w, h, false);
  const narrow = Math.min(1, cam.aspect);
  cancelAnimationFrame(sliding);
  setLift(usual());
  if (ctl.free) ctl.dispatchEvent({ type: 'resize' });
  else if (now && framed) frame(framed.top);
  else if (now) {
    // a taller, narrower picture shows the same width of ground, around the same spot, so that turning a phone and back ends where it began
    cam.position.sub(ctl.target).multiplyScalar(narrow / Math.min(1, cam.aspect)).add(ctl.target);
    ctl.update();
  }
  setLift(clearance());
}).observe(stage);

/** The spot that was tapped, once a card is open for it. Null when the card is about the middle of the view. */
let picked = null;
/** A spot that was just tapped, until the card for it opens. */
let aimed = null;
/**
 * The next card is about this spot, so keep it in view. Without this the card is about the middle of the view.
 * `about` is the thing itself: its middle (x, y), how far it reaches from there (r) and its height (h), in meters.
 */
export const aim = (spot, about) => {
  aimed = spot;
  aimedAt = about || null;
};
let aimedAt = null;
/** The thing the open card is about, if it was tapped or looked up. Turning the map goes around it. */
export let subject = null;
export const nextSubject = () => aimedAt;

/** How many pixels of the picture's bottom are behind the open card or the measuring panel. None on a wide screen, where they are at the side. */
function hidden() {
  const { width, bottom } = stage.getBoundingClientRect();
  return Math.max(...['#card', '#measuring'].map((id) => {
    const over = $(id).getBoundingClientRect();
    return over.width > width / 2 ? Math.max(0, bottom - over.top) : 0;
  }));
}

/** How many pixels of the picture's top are behind the finder. None on a wide screen, where there is room beside it. */
function roofed() {
  const { width, top } = stage.getBoundingClientRect();
  const finder = $('#finder').getBoundingClientRect();
  return finder.width > width / 2 ? finder.bottom - top : 0;
}

/** How far to stand back so that something this many meters from its middle to its edge fits in the part of the picture that shows. */
export function distanceFor(radius) {
  const { clientWidth: w, clientHeight: h } = stage;
  const seen = Math.max(0.2, Math.min(h - hidden() - roofed(), w - covered) / h);
  const slope = Math.tan((cam.fov * Math.PI) / 360) * seen;
  return (radius * Math.hypot(1, slope)) / slope;
}

/** How far up the picture has to be so that the open card doesn't hide what it is about. */
function clearance() {
  const h = stage.clientHeight;
  const under = hidden();
  if (!under) return usual();
  if (!picked) return (under - roofed()) / 2;
  cam.updateMatrixWorld();
  const y = ((1 - picked.clone().project(cam).y) * h) / 2;
  return Math.min(h, lift + Math.max(0, y - Math.max(40, h - under - 50)));
}

/** Whether the card sits under the picture instead of over it, as a form does on a phone. */
export const cardBelow = () => $('#card').getBoundingClientRect().top >= stage.getBoundingClientRect().bottom;

let sliding = 0;

/** On a phone the card covers the bottom of the picture. Moves the picture up so what was picked still shows, and back when the card closes. */
export function makeRoom() {
  picked = aimed;
  subject = aimedAt;
  aimed = aimedAt = null;
  slideRoom();
}

/** The camera is on its way to what the card is about, so keep the middle of the view clear of the card instead of the spot that was tapped. */
export function centered() {
  picked = null;
  slideRoom();
}

function slideRoom() {
  cancelAnimationFrame(sliding);
  const from = lift;
  const to = clearance();
  if (Math.abs(to - from) < 1) return;
  if (calm.matches) return setLift(to);
  const start = performance.now();
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - start) / 250));
    setLift(from + (to - from) * k);
    if (k < 1) sliding = requestAnimationFrame(step);
  };
  sliding = requestAnimationFrame(step);
}
scene.background = new T.Color(cssVar('--tint'));

// ---------- moving around

let moving = 0;
/** Stops whatever the camera is doing by itself. */
export const hold = () => {
  cancelAnimationFrame(moving);
  ctl.landing = false;
};

/** Calls `step(time)` on every frame until it returns false. Anything else that moves the camera ends it. */
export function roll(step) {
  hold();
  const go = (t) => {
    if (step(t)) moving = requestAnimationFrame(go);
  };
  moving = requestAnimationFrame(go);
}

/** Runs `go(0 to 1)` over some milliseconds, easing to a stop. Anything else that moves the camera ends it. Resolves when it gets there. */
export function glide(ms, go) {
  hold();
  if (calm.matches) return Promise.resolve(go(1));
  const start = performance.now();
  return new Promise((done) => {
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - start) / ms));
      go(1 - (1 - k) ** 3);
      if (k < 1) moving = requestAnimationFrame(step);
      else done();
    };
    moving = requestAnimationFrame(step);
  });
}

/** Glides to look at a spot from `dist` meters. `from` is the side to look from, as an [x, y, z] direction. `up` is how far above the ground to look. */
export function fly(x, y, dist = 90, from, up = from ? 0.3 : 4) {
  if (ctl.free) ctl.dispatchEvent({ type: 'leave' });
  framed = null;
  const to = new T.Vector3(x, y, height(now, x, y) + up);
  const dir = from ? new T.Vector3(...from).normalize() : cam.position.clone().sub(ctl.target).normalize();
  if (!from && dir.z < 0.5) {
    dir.z = 0.5;
    dir.normalize();
  }
  const cam0 = cam.position.clone();
  const target0 = ctl.target.clone();
  const cam1 = to.clone().addScaledVector(dir, dist);
  return glide(600, (k) => {
    cam.position.lerpVectors(cam0, cam1, k);
    ctl.target.lerpVectors(target0, to, k);
    ctl.update();
  });
}

/** Shows the whole area, from the south or from straight above. */
export function frame(top) {
  hold();
  if (ctl.free) ctl.dispatchEvent({ type: 'leave' });
  framed = { top };
  const [x, y] = now.mid;
  const z = height(now, x, y);
  const half = Math.tan((cam.fov * Math.PI) / 360);
  const wide = cam.aspect * (1 - covered / canvas.clientWidth);
  const d = ((now.span * 0.56) / half / Math.min(1, wide * 1.05)) * (top ? 1.16 : 0.97);
  ctl.target.set(x, y, z);
  cam.position.set(x + (top ? 0 : d * 0.12), y - (top ? 0.01 : d * 0.66), z + (top ? d : d * 0.74));
  ctl.update();
}

const ray = new T.Raycaster();
const UP = new T.Vector3(0, 0, 1);

/** Where a line of sight meets the ground, or null if it points at the sky. */
function meets({ origin, direction }) {
  if (direction.z > -0.03) return null;
  const p = ctl.target.clone();
  for (let i = 0; i < 6; i++) {
    const z = height(now, p.x, p.y);
    p.copy(origin).addScaledVector(direction, (z - origin.z) / direction.z);
  }
  return p;
}

/** A line of sight through a spot on the screen. */
export function sight(x, y) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new T.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), cam);
  return ray;
}

/** The ground under a spot on the screen, or what is in the middle of the view if that spot is sky. */
export function groundUnder(x, y) {
  const p = meets(sight(x, y).ray);
  return p && p.distanceTo(cam.position) < distance() * 5 ? p : ctl.target.clone();
}

/** Ends a move: what the camera looks at is always on the ground, and always over the community, so the map can't be lost off the edge of the screen. */
function settle() {
  if (!now) return; // still loading
  framed = null;
  const p = meets({ origin: cam.position, direction: ctl.target.clone().sub(cam.position).normalize() });
  if (p && p.distanceTo(cam.position) < Math.max(ctl.minDistance, distance()) * 3) ctl.target.copy(p);
  const back = new T.Vector3(...keepInside(now.rim, ctl.target.x, ctl.target.y), ctl.target.z).sub(ctl.target);
  ctl.target.add(back);
  cam.position.add(back);
  ctl.update();
}

/** Drags the ground: the spot `held` ends up under this place on the screen. */
export function drag(held, x, y) {
  const { origin, direction } = sight(x, y).ray;
  const t = direction.z < -0.03 ? (held.z - origin.z) / direction.z : Infinity;
  if (t < 0 || t > distance() * 5) return;
  const by = held.clone().sub(origin).addScaledVector(direction, -t);
  shift(by.x, by.y);
}

/** Moves the camera over the ground, in meters. */
export function shift(dx, dy) {
  for (const p of [cam.position, ctl.target]) p.set(p.x + dx, p.y + dy, p.z);
  settle();
}

/** Comes closer to a spot, or backs away from it. It stays where it is on the screen. */
export function zoomAt(spot, k) {
  const by = Math.min(ctl.maxDistance, Math.max(ctl.minDistance, distance() * k)) / distance();
  for (const p of [cam.position, ctl.target]) p.sub(spot).multiplyScalar(by).add(spot);
  settle();
}

/** Turns the map around a spot, and tips it: `tip` above 0 looks from higher up. The spot stays where it is on the screen. */
export function turnAt(spot, turn, tip = 0) {
  const o = cam.position.clone().sub(ctl.target);
  const high = Math.asin(o.z / o.length());
  const by = Math.min(1.5, Math.max(LOWEST, high + tip)) - high;
  const across = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).applyAxisAngle(UP, turn);
  for (const p of [cam.position, ctl.target]) p.sub(spot).applyAxisAngle(UP, turn).applyAxisAngle(across, tip ? -by : 0).add(spot);
  settle();
}

/** What turning goes around: the thing the open card is about while it is in view, or else `other`. */
export function pivot(other = ctl.target) {
  if (!subject) return other.clone();
  const at = new T.Vector3(subject.x, subject.y, height(now, subject.x, subject.y));
  const v = at.clone().project(cam);
  return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1 ? at : other.clone();
}

/** Moves over the ground, `right` and `up` as seen on the screen, in shorter steps from closer by. */
export function slide(right, up) {
  const step = distance() * 0.04;
  const across = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0); // always level
  const ahead = UP.clone().cross(across);
  const by = across.multiplyScalar(right * step).addScaledVector(ahead, up * step);
  shift(by.x, by.y);
}
export const spin = (angle) => turnAt(pivot(), angle);
/** Looks from higher up, or from lower down with a number below 0. */
export const tip = (angle) => turnAt(pivot(), 0, angle);
export const zoom = (k) => zoomAt(ctl.target.clone(), k);
