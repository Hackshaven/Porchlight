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
    if (tag && Math.abs(v.x) < 1) x = Math.min(w - size(m)[0], Math.max(size(m)[0], x));
    const off = v.z > 1 || v.x < -1.05 || v.x > 1.05 || v.y < -1.05 || v.y > 1.1;
    m.style.visibility = off || (tag && !fits(m, x, y)) ? 'hidden' : 'visible';
    m.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)${tag ? ' translate(-50%,-50%)' : ''}`;
    m.style.zIndex = Math.round((1 - v.z) * 1e5) + (m.classList.contains('sel') ? 1e5 : 0);
  }
}

ctl.addEventListener('change', draw);
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = $('#stage');
  gl.setSize(w, h, false);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
  draw();
}).observe($('#stage'));
scene.background = new T.Color(cssVar('--sky'));

// ---------- moving around

/** Glides to look at a spot from `dist` meters. `from` is the side to look from, as an [x, y, z] direction. */
export function fly(x, y, dist = 90, from) {
  const to = new T.Vector3(x, y, height(now, x, y) + (from ? 0.3 : 4));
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
  const [x, y] = now.mid;
  const z = height(now, x, y);
  const half = Math.tan((cam.fov * Math.PI) / 360);
  // on a narrow screen the buttons take a strip on the right, so the area sits beside them
  const strip = cam.aspect < 1 ? 70 / canvas.clientWidth : 0;
  const d = ((now.span * 0.56) / half / Math.min(1, cam.aspect * (1 - strip) * 1.05)) * (top ? 1.16 : 0.97);
  const right = d * half * cam.aspect * strip;
  ctl.target.set(x + right, y, z);
  cam.position.set(x + right + (top ? 0 : d * 0.12), y - (top ? 0.01 : d * 0.66), z + (top ? d : d * 0.74));
  ctl.update();
  draw();
}

const moveCamera = (change) => {
  const offset = cam.position.clone().sub(ctl.target);
  change(offset);
  cam.position.copy(ctl.target).add(offset);
  ctl.update();
  draw();
};
export const spin = (angle) => moveCamera((o) => o.applyAxisAngle(new T.Vector3(0, 0, 1), angle));
export const zoom = (k) => moveCamera((o) => o.setLength(Math.min(ctl.maxDistance, Math.max(ctl.minDistance, o.length() * k))));
