// Loads each layer's files the first time it is shown, and draws the layers: some are
// painted on the ground picture, some recolor the trees, some are built as shapes.
import * as T from 'three';
import { el, file, picture } from './dom.js';
import { fence, linesOf } from './fence.js';
import { local, rampColor, rgb, singles, startsIn } from './geo.js';
import { points } from './labels.js';
import { clump, straw } from './plants.js';
import { draw, drawTwice, height, reshadow } from './scene.js';
import { added, area, layerOf, layers, map, now } from './state.js';
import { treeMode } from './treelists.js';

export const here = (f) => startsIn(area, f, 20);
/** The newest condition staff gave a section, if they gave one. It counts over what the pack says. */
export const flagOf = (l, f) => l?.flags && added?.flags[l.id]?.[f.properties.id];
export const valueOf = (l, f) => flagOf(l, f)?.state ?? f.properties[l.by] ?? l.quiet;
export const colorOf = (l, f) => (l.by ? l.colors[valueOf(l, f)] || '#555555' : f.properties?.color || l.color);

// ---------- loading

const loaded = {};

/** A layer's features. Layers that name the same file share it, along with any facts another layer adds to it. */
async function features(name) {
  const geo = await file(name);
  const extra = [...new Set(layers.filter((l) => l.data === name && l.facts).map((l) => l.facts))];
  for (const facts of await Promise.all(extra.map(file))) for (const f of geo.features) Object.assign(f.properties, facts[f.properties.id]);
  return geo;
}

/** A gray picture turned into colors: colorOne(gray) gives [r, g, b, opacity]. */
async function tint(name, colorOne) {
  const image = await picture(name);
  const c = el('canvas', { width: image.width, height: image.height });
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(image, 0, 0);
  const { data } = x.getImageData(0, 0, c.width, c.height);
  for (let k = 0; k < data.length; k += 4) {
    const [r, g, b, a] = colorOne(data[k]);
    data.set([r, g, b, a * 255], k);
  }
  x.putImageData(new ImageData(data, c.width, c.height), 0, 0);
  return c;
}

async function ready(l) {
  const id = area.id;
  l.images ??= {};
  if (typeof l.data === 'string' && !l.geo) l.geo = await (loaded[l.data] ??= features(l.data));
  if (l.kind === 'grid' && l.data[id] && !l.images[id]) {
    // white means "no value here"
    l.images[id] = await tint(l.data[id], (v) => (v > 250 ? [0, 0, 0, 0] : [...rampColor(l.ramp, v / l.scale), l.fade ? Math.min(1, (v / l.scale) * 1.6) : 1]));
  }
  if (l.mask?.[id] && !l.images[id]) {
    const color = rgb(l.color);
    l.images[id] = await tint(l.mask[id], (v) => [...color, v > 120 ? 1 : 0]);
  }
  if (l.near?.[id]) (l.distances ??= {})[id] ??= await file(l.near[id]);
}

/** Loads what the finder and links need before an area is open: the places. */
export const loadPlaces = () => Promise.all(layers.filter((l) => l.places).map(async (l) => (l.geo = await (loaded[l.data] ??= features(l.data)))));

/** Loads what the switched-on layers need, then redraws everything they touch. */
export async function refresh() {
  await Promise.all(layers.filter((l) => l.on).map(ready));
  showFences();
  showGrasses();
  paintGround();
  colorTrees();
  points();
  const leafy = layerOf('show-trees')?.on !== false;
  if (now.wood[0].visible !== leafy) {
    now.wood.forEach((m) => (m.visible = leafy));
    reshadow();
  }
  draw();
}

// ---------- painted on the ground

function paintGround() {
  const c = now.paper;
  const x = c.getContext('2d');
  const px = now.px;
  const high = area.size[1];
  const spot = ([u, v]) => [u * px, (high - v) * px];
  const trace = (points, open, on = x) => {
    points.forEach((p, i) => on[i ? 'lineTo' : 'moveTo'](...spot(p)));
    if (!open) on.closePath();
  };
  const fill = (color, rings) => {
    x.fillStyle = color;
    x.beginPath();
    rings.forEach((r) => trace(r));
    x.fill();
  };
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalAlpha = 1;
  x.clearRect(0, 0, c.width, c.height);
  x.save();
  if (area.around) paintSetting(x, area.around, { px, trace, fill });
  x.beginPath();
  trace(now.ring);
  x.clip();
  x.drawImage(now.ground, 0, 0, c.width, c.height);
  x.lineCap = x.lineJoin = 'round';
  for (const l of layers.filter((q) => q.on)) {
    const image = l.images?.[area.id];
    x.globalAlpha = l.opacity ?? 0.85;
    if (image) x.drawImage(image, 0, 0, c.width, c.height);
    if (l.kind === 'band') paintBand(x, l, { px, trace });
    if (l.kind === 'shapes') paintShapes(x, l, { px, trace });
  }
  x.restore();
  now.tex.needsUpdate = true;
}

/** The setting: a plain plate, the roads, and the land that is not the community's, hatched. */
function paintSetting(x, o, { px, trace, fill }) {
  x.beginPath();
  trace(o.plate);
  x.clip();
  fill('#D9D6CC', [o.plate]);
  fill('#C4C1B9', [o.lot]);
  x.save();
  x.beginPath();
  trace(o.lot);
  x.clip();
  x.strokeStyle = '#B7B4AB';
  x.lineWidth = 0.5 * px;
  x.beginPath();
  const [wide, high] = area.size;
  for (let k = -high; k < wide; k += 5) trace([[k, 0], [k + high, high]], true);
  x.stroke();
  x.restore();
  fill('#858688', o.road);
  fill('#D9D6CC', o.island || []);
  x.lineCap = 'butt';
  for (const l of o.lines || []) {
    x.strokeStyle = l.color;
    x.lineWidth = l.width * px;
    x.setLineDash((l.dash || []).map((n) => n * px));
    x.beginPath();
    trace(l.points, true);
    x.stroke();
  }
  x.setLineDash([]);
  x.globalAlpha = 0.2;
  fill('#1d2430', o.shade || []);
  x.globalAlpha = 1;
  x.strokeStyle = '#FBF8EF';
  x.lineWidth = 1.6 * px;
  x.lineJoin = 'round';
  x.beginPath();
  trace(now.ring);
  x.stroke();
}

/** A colored stripe under each fence. Sections with nothing to report get a thin one. */
function paintBand(x, l, { px, trace }) {
  x.lineCap = 'butt';
  for (const f of (l.geo?.features || []).filter(here)) {
    x.strokeStyle = colorOf(l, f);
    x.lineWidth = (l.quiet && valueOf(l, f) === l.quiet ? 0.9 : 2.2) * px;
    for (const line of linesOf(f)) {
      x.beginPath();
      trace(line, true);
      x.stroke();
    }
  }
  x.lineCap = 'round';
}

function paintShapes(x, l, { px, trace }) {
  for (const f of singles(l.geo)) {
    const { type, coordinates } = f.geometry;
    if (type === 'Point') continue;
    const filled = type === 'Polygon';
    x.fillStyle = x.strokeStyle = colorOf(l, f);
    x.beginPath();
    for (const ring of filled ? coordinates : [coordinates]) trace(ring.map((p) => local(area, p)), !filled);
    if (filled) {
      x.fill('evenodd');
      continue;
    }
    const w = (f.properties?.width || 1.2) * px;
    if (l.edge) {
      x.strokeStyle = '#6E6250';
      x.lineWidth = w + 0.3 * px;
      x.stroke();
      x.strokeStyle = colorOf(l, f);
    }
    x.lineWidth = w;
    x.stroke();
  }
  if (l.edge) outline(x, l, { px, trace });
}

/** A line around a layer's polygons, just outside them. Where two of the same color meet, there is none between them. */
function outline(x, l, { px, trace }) {
  const shapes = singles(l.geo).filter((f) => f.geometry.type === 'Polygon');
  if (!shapes.length) return;
  const sheet = el('canvas', { width: x.canvas.width, height: x.canvas.height });
  const line = sheet.getContext('2d');
  line.lineWidth = 1.4 * px;
  line.lineJoin = 'round';
  x.globalAlpha = 1;
  for (const color of new Set(shapes.map((f) => colorOf(l, f)))) {
    line.clearRect(0, 0, sheet.width, sheet.height);
    line.strokeStyle = color;
    const own = shapes.filter((f) => colorOf(l, f) === color).map((f) => {
      const path = new Path2D();
      for (const ring of f.geometry.coordinates) trace(ring.map((p) => local(area, p)), false, path);
      return path;
    });
    line.globalCompositeOperation = 'source-over';
    own.forEach((path) => line.stroke(path));
    line.globalCompositeOperation = 'destination-out';
    own.forEach((path) => line.fill(path, 'evenodd'));
    x.drawImage(sheet, 0, 0);
  }
}

// ---------- shapes and tree colors

const setVisible = (meshes, on) => {
  if (!meshes.length || meshes[0].visible === on) return;
  meshes.forEach((m) => (m.visible = on));
  reshadow();
};

/** Fences are built the first time they are shown. */
function showFences() {
  const l = layerOf('fence');
  if (!l) return;
  if (l.on && !now.fences) {
    now.fences = l.geo.features.filter(here).map(fence);
    now.group.add(...now.fences.flat());
    reshadow();
  }
  if (now.fences) setVisible(now.fences.map(([body]) => body), Boolean(l.on));
}

/** Grasses too: one clump at each point. */
function showGrasses() {
  const l = layerOf('grass');
  if (!l) return;
  if (l.on && !now.grass) {
    now.grass = [];
    const at = new T.Matrix4();
    const turn = new T.Quaternion();
    const up = new T.Vector3(0, 0, 1);
    const tone = new T.Color();
    for (const f of l.geo.features) {
      const list = singles({ features: [f] }).filter(here).map((p) => local(area, p.geometry.coordinates));
      if (!list.length) continue;
      const m = new T.InstancedMesh(clump(), new T.MeshLambertMaterial({ map: straw(), alphaTest: 0.32, side: T.DoubleSide }), list.length);
      list.forEach(([x, y], i) => {
        const k = 0.86 + ((i * 37) % 29) / 100; // no two clumps quite the same
        turn.setFromAxisAngle(up, i * 2.4);
        m.setMatrixAt(i, at.compose(new T.Vector3(x, y, height(now, x, y) - 0.03), turn, new T.Vector3(1.35 * k, 1.35 * k, 1.25 * k)));
        m.setColorAt(i, tone.set(colorOf(l, f)).multiplyScalar(1.05 + ((i * 53) % 23) / 100));
      });
      m.castShadow = true;
      m.userData = { kind: 'grass', f, list };
      now.group.add(m);
      now.grass.push(m);
    }
    reshadow();
    drawTwice();
  }
  if (now.grass) setVisible(now.grass, Boolean(l.on));
}

/** How the switched-on tree layer sorts trees, or null when trees keep their own colors. */
export const modeOf = (l) => l && treeMode(map.trees || {}, l, l.distances?.[area.id]);

function colorTrees() {
  const mode = modeOf(layers.find((l) => l.kind === 'trees' && l.on));
  const c = new T.Color();
  for (const m of now.crowns) {
    m.userData.list.forEach((t, i) => m.setColorAt(i, mode ? c.set(mode.colors[mode.keyOf(t, t.index)]) : leafColor(c, t, m.userData.cone)));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  drawTwice();
}

/** A tree's color from the photo, kept to believable greens. Some crowns are too small to read in a photo. */
function leafColor(c, t, cone) {
  if (t.leaf) return c.set(t.leaf); // a tree that isn't green, such as a red maple in fall
  c.set(t.c).multiplyScalar(1.9);
  const { h, s, l } = c.getHSL({});
  if (!(h > 0.17 && h < 0.46 && s > 0.12)) return c.setHSL(0.29, 0.27, 0.3);
  return c.setHSL(Math.min(0.38, Math.max(0.2, h - 0.03)), Math.min(s, 0.34), Math.min(0.42, Math.max(cone ? 0.17 : 0.25, l)));
}
