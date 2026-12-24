// Builds one area from its files: the terrain cut to the area's edge, homes, small
// structures, neighbors shown only for reference, and trees. docs/map.md describes the files.
import * as T from 'three';
import { el, file, picture } from './dom.js';
import { inside, terrainHeights } from './geo.js';
import { leaves, tufts } from './plants.js';
import { gl, height } from './scene.js';
import { map } from './state.js';
import { facade, solidOf, surfaces } from './surfaces.js';
import { isCone } from './treelists.js';

const geometry = (parts) => {
  const g = new T.BufferGeometry();
  for (const [name, values, size] of parts) g.setAttribute(name, new T.Float32BufferAttribute(values, size));
  return g;
};

/** A picture copied to a canvas first: three.js ignores flipY on the ImageBitmap itself. */
const canvasTexture = (canvas, anisotropy) => {
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
};

export async function build(a) {
  const [terrain, ground, homes, trees, roofs] = await Promise.all([file(a.files.terrain), picture(a.files.ground), file(a.files.buildings), file(a.files.trees), picture(a.files.roofs)]);
  await addNames(a, trees);
  const rim = a.around?.plate || a.outline;
  const b = {
    a,
    z: terrainHeights(terrain.d),
    ground,
    trees,
    homes,
    /** The community's edge, and the edge of what is drawn (wider when the setting is shown). */
    ring: a.outline,
    rim,
    /** Pixels per meter of the ground picture. */
    px: ground.width / a.size[0],
    group: new T.Group(),
    /** What a tap can land on, besides the ground and trees. */
    solid: [],
    stems: new T.Group(),
    words: new T.Group(),
  };
  addTerrain(b);
  addHomes(b, roofs);
  if (a.files.things) addThings(b, ...(await Promise.all([file(a.files.things), a.files.more ? file(a.files.more) : []])));
  if (a.around?.models) addNeighbors(b, await file(a.around.models));
  addTrees(b);
  b.group.add(b.stems, b.words);
  const xs = rim.map((p) => p[0]);
  const ys = rim.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  b.mid = [(x0 + x1) / 2, (y0 + y1) / 2];
  b.span = Math.max(x1 - x0, y1 - y0);
  return b;
}

/** What some tree lists call each tree comes in a file of its own, for the people who may read it. */
async function addNames(a, trees) {
  const own = (map.trees?.lists || []).filter((l) => l.files?.[a.id]);
  const names = await Promise.all(own.map((l) => file(l.files[a.id])));
  own.forEach((l, k) => trees.forEach((t, i) => names[k][i] && ((t.names ??= {})[l.id] = names[k][i])));
}

/** Frees an area's memory. The pictures are large, so only one area is kept at a time. */
export function discard(b) {
  b.group.traverse((o) => {
    o.geometry?.dispose();
    if (o.isInstancedMesh) o.dispose();
  });
  b.tex.dispose();
  b.skin.dispose();
  b.ground.close();
  b.paper.width = b.paper.height = 0;
}

function addTerrain(b) {
  const [w, h] = b.a.grid;
  const [wide, high] = b.a.size;
  const pos = new Float32Array(w * h * 3);
  const uv = new Float32Array(w * h * 2);
  const index = [];
  const near = (i, j) => [[-1, -1], [2, -1], [-1, 2], [2, 2], [0.5, 0.5]].some(([u, v]) => inside(b.rim, i + u, j + v));
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      pos.set([i, j, b.z[k]], k * 3);
      uv.set([i / wide, j / high], k * 2);
      if (i < w - 1 && j < h - 1 && near(i, j)) index.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // layers.js paints on this sheet: the photo first, then each layer
  b.paper = el('canvas', { width: b.ground.width, height: b.ground.height });
  b.tex = canvasTexture(b.paper, gl.capabilities.getMaxAnisotropy());
  b.land = new T.Mesh(g, new T.MeshBasicMaterial({ map: b.tex, alphaTest: 0.5 })); // the picture already holds the light and shadows
  b.land.userData.kind = 'land';

  // the cut edge: a skirt from the ground down to a flat floor
  const edge = b.rim.flatMap((p, i) => {
    const q = b.rim[(i + 1) % b.rim.length];
    const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1])));
    return Array.from({ length: n }, (_, s) => [p[0] + ((q[0] - p[0]) * s) / n, p[1] + ((q[1] - p[1]) * s) / n]);
  });
  const lowest = Math.min(...edge.map((p) => height(b, ...p)));
  b.floor = lowest - 0.3;
  const floor = lowest - 5;
  const skirt = [];
  const sides = [];
  [...edge, edge[0]].forEach(([x, y], i) => {
    skirt.push(x, y, height(b, x, y) + 0.02, x, y, floor);
    const k = i * 2;
    if (i) sides.push(k - 2, k - 1, k, k, k - 1, k + 1);
  });
  const s = geometry([['position', skirt, 3]]);
  s.setIndex(sides);
  s.computeVertexNormals();
  b.group.add(b.land, new T.Mesh(s, new T.MeshLambertMaterial({ color: 0x8b7355, side: T.DoubleSide })));
}

/** Homes: roofs wear the roof picture, walls their siding color or the drawn surfaces in facade(). */
function addHomes(b, picture) {
  const sheet = el('canvas', { width: picture.width, height: picture.height });
  sheet.getContext('2d').drawImage(picture, 0, 0);
  picture.close();
  b.skin = canvasTexture(sheet, 8);
  const pictured = new T.MeshLambertMaterial({ map: b.skin, vertexColors: true, side: T.DoubleSide });
  const ribbed = pictured.clone();
  ribbed.map = surfaces().ribs;
  for (const h of b.homes) {
    const add = (mesh, castOnly) => {
      mesh.castShadow = true;
      mesh.receiveShadow = !castOnly;
      mesh.userData = { kind: 'home', h };
      b.solid.push(mesh);
      b.group.add(mesh);
    };
    const roof = shell(h, (up, metal) => up && !(h.walls && metal));
    if (roof) add(new T.Mesh(roof, pictured), true);
    if (h.walls) {
      const metal = shell(h, (up, isMetal) => up && isMetal);
      if (metal) add(new T.Mesh(metal, ribbed), true);
      add(facade(h), false);
    } else {
      const walls = shell(h, (up) => !up);
      if (walls) add(new T.Mesh(walls, pictured), false);
    }
  }
}

/** The triangles of a home's measured shape that `keep(facesUp, isMetal)` accepts, or null if there are none. */
function shell(h, keep) {
  const { v, uv, n, kind } = h.mesh;
  const tones = [new T.Color('#fff'), new T.Color(h.body), new T.Color(h.trim), null, new T.Color('#D5DADB')];
  const P = [];
  const N = [];
  const U = [];
  const C = [];
  const R = []; // a second set of picture coordinates, so metal ribs run down the slope
  kind.forEach((k, i) => {
    const [nx, ny, nz] = n.slice(i * 3, i * 3 + 3);
    if (!keep(nz > 15, k === 4)) return;
    const tone = tones[k];
    const len = Math.hypot(nx, ny) || 1;
    for (let c = i * 3; c < i * 3 + 3; c++) {
      const x = v[c * 3] / 100;
      const y = v[c * 3 + 1] / 100;
      P.push(x, y, v[c * 3 + 2] / 100);
      U.push(uv[c * 2] / 8192, uv[c * 2 + 1] / 8192);
      R.push((x * -ny + y * nx) / len / 0.48, 0);
      N.push(nx / 100, ny / 100, nz / 100);
      C.push(tone.r, tone.g, tone.b);
    }
  });
  return P.length ? geometry([['position', P, 3], ['normal', N, 3], ['uv', U, 2], ['uv1', R, 2], ['color', C, 3]]) : null;
}

/** Small structures such as mail shelters, made of bars and flat sheets. */
function addThings(b, { tones, items }, more) {
  const m = (v) => v / 100;
  for (const [i, t] of items.entries()) {
    if (more[i]) t.board = more[i];
    const beams = t.beams.map((bar) => bar.map((v, i) => (i === 8 ? v : m(v)))); // the 9th number is a color, not a length
    const sheets = t.sheets.map(([p, q, r, s, tone]) => [[p, q, r, s].map((c) => c.map(m)), tone]);
    const o = solidOf(beams, sheets, tones);
    o.position.set(...t.at, height(b, ...t.at));
    o.userData = { kind: 'thing', t };
    b.solid.push(o);
    b.group.add(o);
  }
}

/** Plain gray shapes for what stands next to the community but is not part of it. */
function addNeighbors(b, points) {
  const g = geometry([['position', points.map((n) => n / 100), 3]]);
  g.computeVertexNormals();
  const o = new T.Mesh(g, new T.MeshLambertMaterial({ color: 0xb3b6b8, side: T.DoubleSide }));
  o.castShadow = true;
  o.userData.kind = 'around';
  b.solid.push(o);
  b.group.add(o);
}

function addTrees(b) {
  const lists = map.trees || {};
  const numbered = b.trees.map((t, index) => ({ ...t, index }));
  const round = tufts(120, (v) => [Math.sqrt(Math.max(0, 1 - v * v)), v], 0.34);
  const cone = tufts(110, (v) => [((1 - v) / 2) * 0.96 + 0.04, v], 0.3);
  const trunk = new T.CylinderGeometry(0.5, 0.7, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const at = new T.Matrix4();
  const turn = new T.Quaternion();
  const up = new T.Vector3(0, 0, 1);
  /** Crowns take a color from the tree layer that is on. Wood is crowns and trunks, to hide them together. */
  b.crowns = [];
  b.wood = [];
  for (const [shape, list] of [[round, numbered.filter((t) => !isCone(lists, t))], [cone, numbered.filter((t) => isCone(lists, t))]]) {
    const crowns = new T.InstancedMesh(shape, new T.MeshLambertMaterial({ map: leaves(), alphaTest: 0.5 }), list.length);
    const trunks = new T.InstancedMesh(trunk, new T.MeshLambertMaterial({ color: 0x6b5644 }), list.length);
    list.forEach((t, i) => {
      const z = height(b, t.x, t.y);
      const low = shape === cone ? Math.min(t.lo, 0.8) : t.lo;
      const r = Math.min(0.35, 0.05 + t.h * 0.018);
      turn.setFromAxisAngle(up, i * 2.4);
      crowns.setMatrixAt(i, at.compose(new T.Vector3(t.x, t.y, z + (t.h + low) / 2), turn, new T.Vector3(t.r, t.r, (t.h - low) / 2)));
      trunks.setMatrixAt(i, at.compose(new T.Vector3(t.x, t.y, z - 0.1), turn, new T.Vector3(r, r, low + (t.h - low) * 0.4)));
    });
    crowns.castShadow = trunks.castShadow = true;
    crowns.userData = { kind: 'tree', list, cone: shape === cone };
    trunks.userData = { list };
    b.crowns.push(crowns);
    b.wood.push(crowns, trunks);
    b.group.add(crowns, trunks);
  }
}
