// Names, house numbers and pins. Most are HTML over the picture, so they stay sharp and
// the pins are real buttons. Street names lie on the pavement until you are far away.
import * as T from 'three';
import { drawDraft, moving } from './added.js';
import { el } from './dom.js';
import { linesOf } from './fence.js';
import { inkOn, local, singles } from './geo.js';
import { colorOf, here, valueOf } from './layers.js';
import { section, show } from './details.js';
import { PIN_ICONS, heart, homeKey } from './places.js';
import { newsWith } from './spots.js';
import { drawMeasure } from './measure.js';
import { aim, cam, ctl, distance, height, marks } from './scene.js';
import { area, isOn, layers, now } from './state.js';

// ---------- pins

const SVG = 'http://www.w3.org/2000/svg';
/** One of the pictures in places.js, in the color of the text around it. */
export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  const path = document.createElementNS(SVG, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  for (const [k, v] of Object.entries({ d: PIN_ICONS[name] || PIN_ICONS.place, fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) path.setAttribute(k, v);
  svg.append(path);
  return svg;
}

/** A pin with a number, or with a picture and a name under it, and a thin line from it down to the ground at (x, y). */
export function pin(at, x, y, { color = '#555555', text, picture, label, f, r = 6, open }) {
  // A map file can hold a number where a name goes.
  const words = String(label);
  const dot = el('i');
  dot.style.background = color;
  const sign = el('span', picture ? {} : { textContent: text });
  if (picture) sign.append(icon(picture));
  sign.style.color = inkOn(color);
  const m = el('button', { className: 'dot', type: 'button' }, dot, sign);
  if (picture) m.append(el('b', { className: 'tag', textContent: words }));
  // The number on the pin is part of its name, so someone can say what they see.
  else m.setAttribute('aria-label', words.startsWith(`${text}.`) ? words : `${text}. ${words}`);
  m.at = at;
  m.f = f;
  m.onclick = () => {
    aim(at, { x, y, r, h: 0 });
    open(m);
  };
  marks.append(m);
  const stem = new T.BufferGeometry().setFromPoints([new T.Vector3(x, y, height(now, x, y)), at]);
  now.stems.add(new T.Line(stem, new T.LineBasicMaterial({ color })));
  return m;
}

function pointPin(l, f, i) {
  if (moving(l, f)) return;
  const p = f.properties || {};
  const [x, y] = local(area, f.geometry.coordinates);
  const at = new T.Vector3(x, y, height(now, x, y) + (l.pinHeight ?? 14));
  const m = pin(at, x, y, { color: colorOf(l, f), text: String(p.n ?? i + 1).slice(0, 3), label: p.title || p.name || `Point ${i + 1}`, f, open: () => show(l, f, m) });
  m.classList.toggle('square', l.added === 'requests');
}

/** A place, or the news there, which takes the place's pin. */
function spotPin(l, f) {
  const p = f.properties;
  if (l.places && newsWith(p.id)) return;
  const { x, y, r } = heart(area, f);
  const home = l.news && area.addresses.find((a) => homeKey(a.name) === p.id); // above its number, which is on the roof
  const at = new T.Vector3(x, y, height(now, x, y) + (home ? home.h + 6 : (l.pinHeight ?? 8)));
  const m = pin(at, x, y, { color: colorOf(l, f), picture: p.icon || 'place', label: p.title, f, r, open: () => show(l, f, m) });
  m.classList.toggle('hot', Boolean(l.news));
}

/** A route through the air, such as a drone's: a tube at its height, with a pin at the start. */
function route(l, f) {
  const p = f.properties || {};
  const color = colorOf(l, f);
  const spots = f.geometry.coordinates.map((c) => {
    const [x, y] = local(area, c);
    return new T.Vector3(x, y, p.z ?? height(now, x, y) + 10);
  });
  const curve = new T.CurvePath();
  spots.forEach((q, i) => i && curve.add(new T.LineCurve3(spots[i - 1], q)));
  const tube = new T.Mesh(new T.TubeGeometry(curve, spots.length * 3, 0.55, 6), new T.MeshBasicMaterial({ color }));
  tube.userData = { kind: 'path', l, f };
  now.stems.add(tube);
  pin(spots[0], spots[0].x, spots[0].y, { color, text: String(p.n), label: `${p.n}. ${p.title}`, f, open: (m) => show(l, f, m) });
}

/** The middle of a section, on its longest line. */
export function middle(f) {
  const ends = (line) => Math.hypot(line[0][0] - line.at(-1)[0], line[0][1] - line.at(-1)[1]);
  const line = linesOf(f).sort((a, b) => ends(b) - ends(a))[0];
  if (line.length > 2) return line[line.length >> 1];
  const [a, b] = [line[0], line.at(-1)];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** The sections of a flagged layer that have something to report. */
export const flagged = (l) => l.geo.features.filter((f) => valueOf(l, f) !== l.quiet);

function flag(l, f) {
  const [x, y] = middle(f);
  const state = valueOf(l, f);
  const at = new T.Vector3(x, y, height(now, x, y) + 7);
  const open = (m) => {
    section(f);
    m.classList.add('sel');
  };
  pin(at, x, y, { color: colorOf(l, f), text: state === l.fine ? '\u2713' : '!', label: `${f.properties.title}: ${state}`, f, open });
}

/** Puts back every name, number and pin for the layers that are on. */
export function points() {
  marks.replaceChildren();
  for (const s of now.stems.children) {
    s.geometry.dispose();
    s.material.dispose();
  }
  now.stems.clear();
  now.said = '';
  names();
  for (const l of layers.filter((q) => q.on)) {
    if (l.places || l.news) l.geo.features.filter(here).forEach((f) => spotPin(l, f));
    else if (l.kind === 'path') singles(l.geo).filter(here).forEach((f) => route(l, f));
    else if (l.flags) flagged(l).filter(here).forEach((f) => flag(l, f));
    else if (l.kind === 'points' || l.kind === 'shapes') singles(l.geo).filter((f) => f.geometry.type === 'Point' && here(f)).forEach((f, i) => pointPin(l, f, i));
  }
  drawDraft();
  drawMeasure();
}

// ---------- names and numbers

/** Past this many homes, one label per building until the visitor zooms in. */
const MANY = 10;

function names() {
  const away = distance();
  marks.classList.toggle('named', away < 210);
  const far = away > 330;
  const ranges = area.addresses.length > MANY && area.ranges && away > 260;
  const size = away > 150 ? 4.4 : 2.6;
  const label = area.around?.label;
  const streets = isOn('streets') ? area.streets || [] : [];
  // Names are only rebuilt when something about them changes, not on every frame.
  const key = [isOn('streets'), isOn('addresses'), area.id, far, ranges, size, ...[...streets, ...(label ? [label] : [])].map((s) => upsideDown(s.turn))].join();
  if (now.said === key) return;
  now.said = key;
  now.words.children.forEach((m) => m.geometry.dispose());
  now.words.clear();
  marks.querySelectorAll('.place,.num').forEach((m) => m.remove());

  const tag = (className, text, x, y, up) => {
    const m = el('div', { className: `tag ${className}`, textContent: text });
    m.at = new T.Vector3(x, y, height(now, x, y) + up);
    marks.append(m);
  };
  if (isOn('addresses')) for (const a of ranges ? area.ranges : area.addresses) tag('num', ranges ? a.name : a.name.split(' ')[0], a.x, a.y, a.h + 1);
  const seen = new Set();
  for (const s of streets) {
    if (!s.edge && !far) lay(s, size);
    else if (!seen.has(s.name)) {
      seen.add(s.name);
      tag('place', s.name, s.x, s.y, 1);
    }
  }
  if (label) lay(label, label.size, true);
}
ctl.addEventListener('change', () => now && names());

/** Whether words laid at this angle would read upside down from where the visitor is. */
function upsideDown(turn) {
  const v = cam.position.clone().sub(ctl.target);
  const facing = (Math.atan2(v.x, -v.y) * 180) / Math.PI;
  return Math.abs(((((turn - facing) % 360) + 540) % 360) - 180) > 95;
}

/** Lays words on the ground, following its slope. */
function lay({ name, x, y, turn }, size, quiet = false) {
  const s = sign(name, quiet);
  const wide = size * s.wide;
  const n = Math.ceil(wide);
  const a = ((turn + (upsideDown(turn) ? 180 : 0)) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const P = [];
  const U = [];
  const I = [];
  for (let i = 0; i <= n; i++) {
    for (const k of [-0.5, 0.5]) {
      const u = (i / n - 0.5) * wide;
      const v = k * size;
      const [px, py] = [x + u * cos - v * sin, y + u * sin + v * cos];
      P.push(px, py, height(now, px, py) + 0.15);
      U.push(i / n, k + 0.5);
    }
    const q = i * 2;
    if (i < n) I.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  now.words.add(new T.Mesh(g, s.ghost), new T.Mesh(g, s.solid)); // faint where a tree or roof covers it
}

const signs = {};
/** Words as a picture. Quiet ones are plain gray, for land that is not the community's. */
function sign(text, quiet) {
  if (signs[text]) return signs[text];
  const rows = text.toUpperCase().split('\n');
  const c = el('canvas');
  const x = c.getContext('2d');
  const font = `700 72px ${getComputedStyle(document.body).fontFamily}`;
  x.font = font;
  c.width = Math.ceil(Math.max(...rows.map((r) => x.measureText(r).width + 26 + r.length * 5)));
  c.height = 96 * rows.length;
  Object.assign(x, { font, letterSpacing: '5px', textBaseline: 'middle', textAlign: 'center', lineJoin: 'round', lineWidth: 16, strokeStyle: '#2b2a27', fillStyle: quiet ? '#5d5c58' : '#fff' });
  rows.forEach((r, i) => {
    if (!quiet) x.strokeText(r, c.width / 2 + 2, 51 + i * 96);
    x.fillText(r, c.width / 2 + 2, 51 + i * 96);
  });
  const picture = new T.CanvasTexture(c);
  picture.colorSpace = T.SRGBColorSpace;
  picture.anisotropy = 8;
  const material = (o) => new T.MeshBasicMaterial({ map: picture, transparent: true, depthWrite: false, ...o });
  return (signs[text] = {
    wide: c.width / c.height,
    solid: material({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    ghost: material({ depthTest: false, opacity: 0.3, visible: !quiet }),
  });
}
