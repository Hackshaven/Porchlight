// Plants drawn in code: leaf cards for tree crowns and upright cards for tall grass.
import * as T from 'three';
import { el } from './dom.js';

/** A small repeatable random number source, so every visit draws the same leaves. */
const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

let leafTex;
/** Small cards of foliage set around a crown, so trees read as trees and not as balls. */
export function leaves() {
  if (leafTex) return leafTex;
  const rnd = random(7),
    c = el('canvas', { width: 128, height: 128 }),
    x = c.getContext('2d');
  for (let i = 0; i < 150; i++) {
    const a = rnd() * 6.283,
      r = Math.sqrt(rnd()) * 54,
      l = 62 + rnd() * 38;
    x.fillStyle = `hsl(0 0% ${l}%)`;
    x.beginPath();
    x.ellipse(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 3.5 + rnd() * 4.5, 2.2 + rnd() * 2.6, rnd() * 3.14, 0, 7);
    x.fill();
  }
  leafTex = new T.CanvasTexture(c);
  leafTex.colorSpace = T.SRGBColorSpace;
  return leafTex;
}

let stalks;
/** One clump of tall grass seen from the side: fine upright stems, a feathery seed head on most. */
export function straw() {
  if (stalks) return stalks;
  const rnd = random(5),
    c = el('canvas', { width: 256, height: 256 }),
    x = c.getContext('2d');
  x.lineCap = 'round';
  for (let i = 0; i < 150; i++) {
    const a = 128 + (rnd() - 0.5) * 46,
      u = rnd() - 0.5,
      b = 128 + u * 210,
      t = 8 + Math.abs(u) * 90 + rnd() * 70,
      l = 52 + rnd() * 46,
      low = i % 3 === 0,
      y = low ? 110 + rnd() * 60 : t;
    x.lineWidth = low ? 2.6 : 1.7;
    x.strokeStyle = `hsl(0 0% ${low ? l * 0.72 : l * 0.86}%)`;
    x.beginPath();
    x.moveTo(a, 256);
    x.quadraticCurveTo(a + (b - a) * 0.25, 150, b, y);
    x.stroke();
    if (!low) {
      x.lineWidth = 4.2;
      x.strokeStyle = `hsl(0 0% ${Math.min(100, l + 6)}%)`;
      x.beginPath();
      x.moveTo(b, t);
      x.lineTo(b - (b - a) * 0.16, t + 34);
      x.stroke();
    }
  }
  stalks = new T.CanvasTexture(c);
  stalks.colorSpace = T.SRGBColorSpace;
  stalks.anisotropy = 4;
  return stalks;
}

/** Three upright cards crossed at the middle. */
export function clump() {
  const P = [],
    N = [],
    U = [];
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3,
      c = Math.cos(a) / 2,
      d = Math.sin(a) / 2;
    for (const [m, z] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 0],
      [1, 1],
      [-1, 1],
    ]) {
      P.push(c * m, d * m, z);
      N.push(0, 0, 1);
      U.push((m + 1) / 2, z);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(U, 2));
  return g;
}

/** Leaf cards over a crown. at(v) gives [radius, height] of the crown's outline for v from -1 to 1. */
export function tufts(count, at, size) {
  const rnd = random(11),
    P = [],
    N = [],
    U = [],
    o = new T.Vector3(),
    a = new T.Vector3(),
    b = new T.Vector3(),
    d = new T.Vector3();
  for (let i = 0; i < count; i++) {
    const v = -1 + (2 * (i + 0.5)) / count,
      t = i * 2.39996,
      [r, z] = at(v),
      k = 0.66 + rnd() * 0.3;
    o.set(Math.cos(t) * r * k, Math.sin(t) * r * k, z * (0.8 + rnd() * 0.16));
    d.copy(o)
      .add(new T.Vector3(0, 0, 0.25))
      .normalize();
    a.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    b.copy(d).add(a.clone().multiplyScalar(0.9)).normalize();
    a.cross(b).normalize();
    const e = b.clone().cross(a),
      s = size * (0.75 + rnd() * 0.5),
      q = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([m, w]) => [o.x + (a.x * m + e.x * w) * s, o.y + (a.y * m + e.y * w) * s, o.z + (a.z * m + e.z * w) * s]);
    for (const j of [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]) {
      P.push(...q[j]);
      N.push(d.x, d.y, d.z);
      U.push(j === 1 || j === 2 ? 1 : 0, j > 1 ? 1 : 0);
    } // both sides, lit the same
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(U, 2));
  return g;
}
