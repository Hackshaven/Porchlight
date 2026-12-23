// The 3D scene, camera and light, and the drawing of each frame. Frames are drawn only
// when something changes, so an open map doesn't run down a phone's battery.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { $, cssVar } from './dom.js';
import { groundAt } from './geo.js';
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
export const ctl = new OrbitControls(cam, canvas);
Object.assign(ctl, { enableDamping: false, maxPolarAngle: 1.45, minDistance: 14, maxDistance: 900, zoomToCursor: true });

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

export function paint() {
  queued = false;
  gl.render(scene, cam);
  if (twice) {
    twice = false;
    draw();
  }
  placeMarks();
}

/** Moves each HTML mark to its spot in the picture. A label that would cover another waits until you zoom in. */
function placeMarks() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const v = new T.Vector3();
  const taken = [];
  const size = (m) => (m.half ??= [m.offsetWidth / 2 + 2, m.offsetHeight / 2 + 1]);
  const fits = (m, x, y) => {
    const [a, b] = size(m);
    if (taken.some(([p, q, c, d]) => Math.abs(p - x) < a + c && Math.abs(q - y) < b + d)) return false;
    taken.push([x, y, a, b]);
    return true;
  };
  // the chosen home first, then house numbers, then names
  const rank = (m) => (m.classList.contains('here') ? 2 : m.classList.contains('num') ? 1 : 0);
  for (const m of [...marks.children].sort((p, q) => rank(q) - rank(p))) {
    v.copy(m.at).project(cam);
    let x = ((v.x + 1) * w) / 2;
    const y = ((1 - v.y) * h) / 2;
    const tag = m.classList.contains('tag');
    // a name at the edge of the screen moves in enough to be read
    const edge = w - covered;
    if (tag && x > 0 && x < edge + size(m)[0]) x = Math.min(edge - size(m)[0], Math.max(size(m)[0], x));
    const off = (tag && x > edge) || v.z > 1 || v.x < -1.05 || v.x > 1.05 || v.y < -1.05 || v.y > 1.1;
    m.style.visibility = off || (tag && !fits(m, x, y)) ? 'hidden' : 'visible';
    m.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)${tag ? ' translate(-50%,-50%)' : ''}`;
    m.style.zIndex = Math.round((1 - v.z) * 1e5) + (m.classList.contains('sel') ? 1e5 : 0);
  }
}

ctl.addEventListener('change', draw);

// ---------- keeping the middle of the view in the middle of what can be seen

const stage = $('#stage');
/** How many pixels of the picture's right side are behind the layer list. None on a phone, where the list is below. */
let covered = 0;
/** How far the picture is moved up, in pixels. */
let lift = 0;
/** Set while the whole area is in view and nobody has moved the camera, so a new size can fit it again. */
let framed = null;
ctl.addEventListener('start', () => (framed = null));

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
  const side = $('.map .side').getBoundingClientRect();
  covered = side.width && right - side.left < w / 2 ? right - side.left : 0;
  gl.setSize(w, h, false);
  const narrow = Math.min(1, cam.aspect);
  cancelAnimationFrame(sliding);
  setLift(usual());
  if (now && framed) frame(framed.top);
  else if (now) zoom(narrow / Math.min(1, cam.aspect)); // a taller, narrower picture shows the same width of ground
  setLift(clearance());
}).observe(stage);

/** The spot that was tapped, once a card is open for it. Null when the card is about the middle of the view. */
let picked = null;
/** A spot that was just tapped, until the card for it opens. */
let aimed = null;
/** The next card is about this spot, so keep it in view. Without this the card is about the middle of the view. */
export const aim = (spot) => (aimed = spot);

/** How many pixels of the picture's bottom are behind the open card. None on a wide screen, where the card is at the side. */
function hidden() {
  const card = $('#card').getBoundingClientRect();
  const { width, bottom } = stage.getBoundingClientRect();
  return card.width > width / 2 ? Math.max(0, bottom - card.top) : 0;
}

/** How far to stand back so that something this many meters from its middle to its edge fits in the part of the picture that shows. */
export function distanceFor(radius) {
  const { clientWidth: w, clientHeight: h } = stage;
  const seen = Math.max(0.2, Math.min(h - hidden(), w - covered) / h);
  const slope = Math.tan((cam.fov * Math.PI) / 360) * seen;
  return (radius * Math.hypot(1, slope)) / slope;
}

/** How far up the picture has to be so that the open card doesn't hide what it is about. */
function clearance() {
  const h = stage.clientHeight;
  const under = hidden();
  if (!under) return usual();
  if (!picked) return under / 2;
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
  aimed = null;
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

/** Glides to look at a spot from `dist` meters. `from` is the side to look from, as an [x, y, z] direction. `up` is how far above the ground to look. */
export function fly(x, y, dist = 90, from, up = from ? 0.3 : 4) {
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
  const go = (k) => {
    cam.position.lerpVectors(cam0, cam1, k);
    ctl.target.lerpVectors(target0, to, k);
    ctl.update();
    draw();
  };
  if (calm.matches) return go(1);
  const start = performance.now();
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - start) / 600));
    go(1 - (1 - k) ** 3);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Shows the whole area, from the south or from straight above. */
export function frame(top) {
  framed = { top };
  const [x, y] = now.mid;
  const z = height(now, x, y);
  const half = Math.tan((cam.fov * Math.PI) / 360);
  const wide = cam.aspect * (1 - covered / canvas.clientWidth);
  const d = ((now.span * 0.56) / half / Math.min(1, wide * 1.05)) * (top ? 1.16 : 0.97);
  ctl.target.set(x, y, z);
  cam.position.set(x + (top ? 0 : d * 0.12), y - (top ? 0.01 : d * 0.66), z + (top ? d : d * 0.74));
  ctl.update();
  draw();
}

const moveCamera = (change) => {
  framed = null;
  const offset = cam.position.clone().sub(ctl.target);
  change(offset);
  cam.position.copy(ctl.target).add(offset);
  ctl.update();
  draw();
};
/** Moves over the ground, `right` and `up` as seen on the screen, in shorter steps from closer by. */
export function slide(right, up) {
  framed = null;
  const step = distance() * 0.04;
  const across = new T.Vector3().setFromMatrixColumn(cam.matrix, 0); // always level
  const ahead = new T.Vector3(0, 0, 1).cross(across);
  const by = across.multiplyScalar(right * step).addScaledVector(ahead, up * step);
  cam.position.add(by);
  ctl.target.add(by);
  ctl.update();
  draw();
}
export const spin = (angle) => moveCamera((o) => o.applyAxisAngle(new T.Vector3(0, 0, 1), angle));
export const zoom = (k) => moveCamera((o) => o.setLength(Math.min(ctl.maxDistance, Math.max(ctl.minDistance, o.length() * k))));
