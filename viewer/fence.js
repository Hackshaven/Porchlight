// Fences and walls. Each section is built from its line, its kind and the ground under
// it, plus an unseen panel that is easier to tap than thin rails.
import * as T from 'three';
import { FENCE_KINDS } from './fence-kinds.js';
import { local } from './geo.js';
import { height } from './scene.js';
import { area, now } from './state.js';
import { solidOf } from './surfaces.js';

const TONES = ['#8D8272', '#FFFFFF', '#C9BCA9', '#ffffff'];
const [WOOD, WHITE, CAPSTONE, STONE] = [0, 1, 2, 3];
/** Post spacing, in meters. */
const BAY = 2.4;

/** A fence section's lines, in local meters. */
export const linesOf = (f) => {
  const { type, coordinates } = f.geometry;
  return (type === 'LineString' ? [coordinates] : coordinates).map((line) => line.map((p) => local(area, p)));
};

/** Returns [body, glow]: the fence, and a see-through panel that lights up when it is picked. */
export function fence(f) {
  const kind = FENCE_KINDS[f.properties.k];
  const tone = kind.white ? WHITE : WOOD;
  const lines = linesOf(f);
  const origin = lines[0][0];
  const base = height(now, ...origin);
  const beams = [];
  const sheets = [];
  const panel = [];
  const faces = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 0.05) continue;
      const bays = Math.max(1, Math.round(length / BAY));
      const along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const side = [-along[1], along[0]];
      const spot = (s) => {
        const [x, y] = [a[0] + along[0] * s, a[1] + along[1] * s];
        return [x, y, height(now, x, y)];
      };
      /** A point above a spot, `out` meters to the side, measured from the section's origin. */
      const up = (p, h, out = 0) => [p[0] + side[0] * out - origin[0], p[1] + side[1] * out - origin[1], p[2] + h - base];
      const bar = (p, h0, q, h1, w, t, color, out = 0) => beams.push([...up(p, h0, out), ...up(q, h1, out), w, t, color]);
      const post = (p, h0, h1, w, out = 0) => beams.push([...up(p, h0, out), ...up(p, h1, out), w, w, tone, ...along]);
      for (let j = 0; j <= bays; j++) {
        const s = (length * j) / bays;
        const end = Math.min(length, s + length / bays);
        const p = spot(s);
        const q = spot(end);
        if (kind.post && (j < bays || i === line.length - 1)) {
          post(p, -0.2, kind.post, 0.11);
          if (kind.cap) post(p, kind.post, kind.post + 0.04, 0.15);
        }
        if (j === bays) break;
        for (const h of kind.rails || []) bar(p, h, q, h, 0.04, 0.13, tone, 0.05);
        if (kind.pickets) {
          for (let u = s + 0.09; u < end; u += 0.17) {
            const [c, d] = [spot(u - 0.045), spot(u + 0.045)];
            sheets.push([[up(c, 0.1, 0.09), up(c, 0.92, 0.09), up(d, 0.92, 0.09), up(d, 0.1, 0.09)], tone, 0]);
          }
        }
        if (kind.board) {
          const [u0, u1] = [s / 1.2, end / 1.2];
          sheets.push([[up(p, 0.04, 0.06), up(p, kind.board, 0.06), up(q, kind.board, 0.06), up(q, 0.04, 0.06)], tone, 1, [[u0, 0], [u0, 0.7], [u1, 0.7], [u1, 0]]]);
          bar(p, kind.board, q, kind.board, 0.07, 0.09, tone, 0.05);
        }
        if (kind.lattice) {
          bar(p, 1.8, q, 1.8, 0.09, 0.05, tone, 0.05);
          for (let u = s + 0.12; u < end; u += 0.2) post(spot(u), kind.board, 1.8, 0.04, 0.05);
        }
        if (kind.stone) {
          const w = 0.2;
          const [u0, u1] = [s / 2.4, end / 2.4];
          for (const v of [-w, w]) sheets.push([[up(p, -0.2, v), up(p, 0.7, v), up(q, 0.7, v), up(q, -0.2, v)], STONE, 3, [[u0, 0], [u0, 0.6], [u1, 0.6], [u1, 0]]]);
          bar(p, 0.73, q, 0.73, 0.5, 0.07, CAPSTONE);
          const closed = [...(j === 0 ? [p] : []), ...(j === bays - 1 ? [q] : [])];
          for (const r of closed) sheets.push([[up(r, -0.2, -w), up(r, 0.7, -w), up(r, 0.7, w), up(r, -0.2, w)], STONE, 3, [[0, 0], [0, 0.6], [0.17, 0.6], [0.17, 0]]]);
        }
        const m = panel.length / 3;
        panel.push(...up(p, -0.1), ...up(p, kind.high + 0.2), ...up(q, kind.high + 0.2), ...up(q, -0.1));
        faces.push(m, m + 1, m + 2, m, m + 2, m + 3);
      }
    }
  }
  const body = solidOf(beams, sheets, TONES);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(panel, 3));
  g.setIndex(faces);
  const glow = new T.Mesh(g, new T.MeshBasicMaterial({ color: '#FFD34D', transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false }));
  glow.visible = false;
  for (const m of [body, glow]) {
    m.position.set(...origin, base);
    m.userData = { kind: 'fence', f };
  }
  return [body, glow];
}
