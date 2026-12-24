// Draws the made-up 3D map for the demo community and writes it to packs/demo/map/.
//
//   node scripts/demo-map.ts
//
// Everything here is invented: the land, the homes, the trees and the records about them.
// The coordinates sit in the ocean off West Africa, at 0 degrees north and 0 degrees east,
// so nobody can mistake them for a real place. A real community's map comes from its own
// surveys, scans and photos; docs/map.md says what each file must hold. This script is also
// a small worked example of making one.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';
import type { MapManifest } from '../src/map.ts';
import { groundAt, inside, toPath } from '../viewer/geo.js';
import { RISKS, zoneOf } from './flood-map.ts';

type P = [number, number];
type P3 = [number, number, number];

const out = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'packs', 'demo', 'map');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const save = (name: string, value: unknown): string => {
  writeFileSync(join(out, name), JSON.stringify(value));
  return name;
};

// ---------- the land: 160 by 120 meters, sloping gently up to the northeast

const WIDE = 160;
const HIGH = 120;
const GRID: P = [WIDE + 1, HIGH + 1];
const M_PER_LON = 111_320;
const M_PER_LAT = 110_574;
const lonLat = ([x, y]: P): P => [Number((x / M_PER_LON).toFixed(8)), Number((y / M_PER_LAT).toFixed(8))];

const heights = Array.from({ length: GRID[0] * GRID[1] }, (_, k) => {
  const [x, y] = [k % GRID[0], Math.floor(k / GRID[0])];
  const hollow = 1.2 * Math.exp(-((x - 24) ** 2 + (y - 22) ** 2) / 160); // the mill pond
  return Math.round(100 * (2 + x * 0.012 + y * 0.018 + 0.25 * Math.sin(x / 17) * Math.cos(y / 13) - hollow));
});
save('terrain.json', { unit: 'cm above the lowest ground, each value is the change from the one before', d: heights.map((h, i) => h - (heights[i - 1] ?? 0)) });
const ground = (x: number, y: number): number => groundAt(GRID, heights.map((h) => h / 100), x, y);

const box = (x0: number, y0: number, x1: number, y1: number): P[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const circle = (x: number, y: number, r: number, n = 28): P[] => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i * 2 * Math.PI) / n), y + r * Math.sin((i * 2 * Math.PI) / n)]);

const EDGE: P[] = [[6, 14], [152, 14], [155, 17], [155, 78], [126, 80], [124, 112], [120, 116], [14, 116], [6, 106]];
const NEIGHBOR: P[] = [[126, 80], [155, 78], [155, 116], [122, 116], [124, 112]];
const MAIN_STREET = box(2, 2, 158, 11);
const LANES: P[][] = [box(8, 59, 108, 66), box(105, 11, 113, 92), circle(109, 96, 9)];
const DRIVES: P[][] = [box(20, 91, 62, 96), box(58, 66, 64, 96), box(18, 29, 72, 34), box(72, 29, 105, 34), box(113, 28, 121, 34), box(113, 48, 121, 54), box(113, 67, 121, 73), box(84, 92, 101, 98)];
const PARKING: P[][] = [box(76, 66, 98, 72)];
const WALKS: Array<{ title: string; what: string; width: number; line: P[] }> = [
  { title: 'Orchard Lane walk, north side', what: 'Shared walk', width: 1.6, line: [[10, 68], [57, 68]] },
  { title: 'Orchard Lane walk, south side', what: 'Shared walk', width: 1.6, line: [[10, 57], [103, 57]] },
  { title: 'Maple Court walk', what: 'Shared walk', width: 1.6, line: [[115, 16], [115, 88]] },
  { title: 'Commons loop', what: 'Garden path', width: 1.8, line: [[10, 57], [9, 40], [12, 20], [30, 17], [60, 18], [92, 18], [98, 26], [97, 44], [90, 57]] },
];

// ---------- homes: two rows of rowhomes and four detached houses, each a gable shape

interface Home {
  x: number;
  y: number;
  /** Half the length along the ridge and half the depth. */
  half: P;
  eave: number;
  ridge: number;
  /** Which side the front doors are on: -1 south, 1 north. */
  front: number;
  units: string[];
  siding: 1 | 2;
  body: string;
  trim: string;
  door: string;
  paint?: string;
}
const [STONE, BLUE, LINEN, RUST] = ['#8C8A80', '#3E5C76', '#EFE8DA', '#9A4A2B']; // the demo paint sheet
const HOMES: Home[] = [
  { x: 40, y: 80, half: [20, 6], eave: 6.2, ridge: 9.4, front: -1, units: [2, 4, 6, 8].map((n) => `${n} Orchard Lane`), siding: 1, body: STONE, trim: LINEN, door: BLUE, paint: 'A' },
  { x: 45, y: 45, half: [25, 6], eave: 6.2, ridge: 9.4, front: 1, units: [...[1, 3, 5, 7].map((n) => `${n} Orchard Lane`), '10 Maple Court'], siding: 2, body: LINEN, trim: STONE, door: RUST, paint: 'B' },
  { x: 129, y: 31, half: [7, 5], eave: 3.6, ridge: 6.6, front: -1, units: ['12 Maple Court'], siding: 2, body: '#C9B27C', trim: LINEN, door: RUST },
  { x: 129, y: 51, half: [7, 5], eave: 5.4, ridge: 8.4, front: -1, units: ['14 Maple Court'], siding: 2, body: '#7C8F7A', trim: LINEN, door: BLUE },
  { x: 129, y: 70, half: [7, 5], eave: 3.6, ridge: 6.6, front: -1, units: ['16 Maple Court'], siding: 2, body: '#A8B7BF', trim: LINEN, door: RUST },
  { x: 76, y: 97, half: [8, 5], eave: 5.4, ridge: 8.4, front: -1, units: ['18 Maple Court'], siding: 1, body: '#8A5F4D', trim: LINEN, door: BLUE },
];
const footprint = ({ x, y, half: [a, b] }: Home): P[] => box(x - a, y - b, x + a, y + b);
const cm = (v: number): number => Math.round(v * 100);

function building(h: Home) {
  const { x, y, half: [a, b], eave, ridge, front } = h;
  const base = ground(x, y);
  const over = 0.5; // the roof's overhang
  const slope = (ridge - eave) / b;
  const low = base + eave - over * slope;
  // the roof: two planes, each two triangles, wearing half of roofs.png
  const mesh = { v: [] as number[], uv: [] as number[], n: [] as number[], kind: [] as number[] };
  const shade = h.units.length > 1 ? 0 : 4096;
  for (const side of [-1, 1]) {
    const eaves: P3[] = [[x - a - over, y + side * (b + over), low], [x + a + over, y + side * (b + over), low]];
    const top: P3[] = [[x + a + over, y, base + ridge], [x - a - over, y, base + ridge]];
    const quad = [...eaves, ...top];
    const uv: P[] = [[60, 60], [8130, 60], [8130, 4030], [60, 4030]].map(([u, v]) => [u, v + shade]);
    const len = Math.hypot(slope, 1);
    for (const tri of side < 0 ? [[0, 1, 2], [0, 2, 3]] : [[1, 0, 3], [1, 3, 2]]) {
      for (const i of tri) {
        mesh.v.push(...quad[i].map(cm));
        mesh.uv.push(...uv[i]);
      }
      mesh.n.push(0, Math.round((side * slope * 100) / len), Math.round(100 / len));
      mesh.kind.push(0);
    }
  }
  // walls run counterclockwise, so their outsides face out; gable ends rise to the ridge
  const [x0, x1, y0, y1] = [cm(x - a), cm(x + a), cm(y - b), cm(y + b)];
  const foot = cm(base - 0.6);
  const e = cm(base + eave);
  const r = cm(base + ridge);
  const course = cm(base + 0.9); // a stone course along the bottom
  const SIDING = 1;
  const band = (surface: number, tone: number, from: P, to: P, lo: number, hi1: number, hi2: number) => [surface, tone, from[0], from[1], lo, hi1, to[0], to[1], lo, hi2];
  const mid = cm(y);
  const sides: Array<[P, P, number, number]> = [
    [[x0, y0], [x1, y0], e, e],
    [[x1, y0], [x1, mid], e, r],
    [[x1, mid], [x1, y1], r, e],
    [[x1, y1], [x0, y1], e, e],
    [[x0, y1], [x0, mid], e, r],
    [[x0, mid], [x0, y0], r, e],
  ];
  const walls = sides.flatMap(([p, q, h1, h2]) => [band(4, 0, p, q, foot, course, course), band(h.siding, SIDING, p, q, course, h1, h2)]);

  // doors, windows and garage doors: [kind, tone, casing tone, x1, y1, x2, y2, bottom, top, depth]
  const [WHITE, TRIM, GARAGE, DOOR] = [0, 2, 4, 5];
  const parts: Array<Array<string | number>> = [];
  const put = (kind: string, tone: number, side: number, center: number, width: number, bottom: number, top: number) => {
    const [from, to] = [center - width / 2, center + width / 2];
    const wall = side < 0 ? y0 : y1;
    // left to right as seen from outside
    parts.push([kind, tone, TRIM, cm(side < 0 ? from : to), wall, cm(side < 0 ? to : from), wall, cm(base + bottom), cm(base + top), 6]);
  };
  const wide = (2 * a) / h.units.length;
  const upstairs = eave > 5;
  h.units.forEach((_, i) => {
    const c = x - a + wide * (i + 0.5);
    put('door', DOOR, front, c - wide * 0.27, 1, 0.15, 2.25);
    put('w:pair', WHITE, front, c + wide * 0.15, 2.2, 0.95, 2.35);
    put('garage', GARAGE, -front, c, Math.min(4.6, wide * 0.55), 0.05, 2.3);
    if (upstairs) {
      for (const side of [-1, 1]) for (const k of [-0.25, 0.25]) put('w:double', WHITE, side, c + wide * k, 1.1, 3.7, 5.2);
    }
  });
  // a small roof over each front door
  h.units.forEach((_, i) => {
    const c = x - a + wide * (i + 0.5) - wide * 0.27;
    const wall = front < 0 ? y0 : y1;
    const [from, to] = front < 0 ? [c - 1, c + 1] : [c + 1, c - 1];
    parts.push(['pents', 3, -1, cm(from), wall, cm(to), wall, cm(base + 2.55), cm(base + 3.1), 110]);
  });
  // rowhomes have a rooftop light box over each unit
  const boxes = h.units.length > 1 ? h.units.map((_, i) => [cm(x - a + wide * (i + 0.5)), cm(y), 100, 0, 110, 90, cm(base + ridge - 0.7), cm(base + ridge + 1.3)]) : [];
  return {
    addresses: h.units,
    ...(h.paint ? { paint: h.paint } : {}),
    note: h.paint ? 'rowhome' : 'house',
    height: ridge,
    body: h.body,
    trim: h.trim,
    mesh,
    // white, siding, trim, metal, garage, door, rail, dark, accent, porch roof
    tones: ['#ffffff', h.body, h.trim, '#B9BEC0', h.trim, h.door, h.trim, '#3A3F42', h.door, '#5E5A55'],
    walls,
    parts,
    boxes,
  };
}
save('buildings.json', HOMES.map(building));

// ---------- the mail kiosk, from square bars and flat sheets, in centimeters from its middle

const KIOSK: P = [88, 76];
const kiosk = () => {
  const [POST, ROOF, BOX, DARK] = [0, 1, 2, 3];
  const posts = [[-150, -90], [150, -90], [150, 90], [-150, 90]].map(([x, y]) => [x, y, -20, x, y, 240, 14, 14, POST]);
  const beams = [[-160, -90, 160, -90], [-160, 90, 160, 90]].map(([x, y, u, v]) => [x, y, 246, u, v, 246, 12, 16, POST]);
  const units = [-75, 0, 75].map((x) => [x, 0, 30, x, 0, 160, 66, 48, BOX]);
  const legs = [-75, 0, 75].map((x) => [x, 0, -10, x, 0, 30, 16, 16, DARK]);
  const roof = [-1, 1].map((s) => [[-200, s * 140, 232], [200, s * 140, 232], [200, 0, 316], [-200, 0, 316], ROOF]);
  return { title: 'Mail kiosk', at: KIOSK, beams: [...posts, ...beams, ...units, ...legs], sheets: roof, rows: [['Height', '10.4 ft'], ['Boxes', '3 cluster units, 13 homes'], ['Looked after by', 'the association']], detail: 'Made up for the demo.', board: { rows: [['Replace', 'about 2034, per the reserve study (made up)']] } };
};
save('things.json', { tones: ['#6F5B45', '#56707A', '#9AA3A6', '#4A4F52'], items: [kiosk()] });

// ---------- trees, with two made-up lists that don't agree about all of them

let seed = 11;
const random = (): number => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
const KINDS: Record<string, { h: P; r: number; c: string; cone?: boolean }> = {
  'Red maple': { h: [8, 12], r: 0.36, c: '#4d6b3a' },
  'Bur oak': { h: [9, 13], r: 0.42, c: '#4a6638' },
  Crabapple: { h: [4, 6], r: 0.45, c: '#5b7a45' },
  Honeylocust: { h: [8, 11], r: 0.4, c: '#6d8a4a' },
  'Blue spruce': { h: [7, 12], r: 0.22, c: '#3f5f55', cone: true },
};
interface Tree { x: number; y: number; h: number; r: number; lo: number; pt: number; c: string; title?: string; leaf?: string; names?: Record<string, { name: string; no?: number; where?: string }> }
const trees: Tree[] = [];
// The one the neighborhood is named for. It's planted last, in a spot the others keep clear of.
const OLD_MAPLE = { kind: 'Sugar maple', x: 63, y: 23.9, h: 15.6, r: 4.7 };
const paved = [...LANES, ...DRIVES, ...PARKING, MAIN_STREET];
const clear = (x: number, y: number, r: number): boolean =>
  inside(EDGE, x, y) &&
  !paved.some((ring) => inside(ring, x, y)) &&
  !HOMES.some((h) => Math.abs(h.x - x) < h.half[0] + r + 0.6 && Math.abs(h.y - y) < h.half[1] + r + 0.6) &&
  WALKS.every((w) => toPath(w.line, x, y) > w.width / 2 + 0.4) &&
  Math.hypot(x - KIOSK[0], y - KIOSK[1]) > 5 &&
  Math.hypot(x - OLD_MAPLE.x, y - OLD_MAPLE.y) > OLD_MAPLE.r + r &&
  trees.every((t) => Math.hypot(t.x - x, t.y - y) > (t.r + r) * 0.8);
const plant = (kind: string, x: number, y: number): boolean => {
  const k = KINDS[kind];
  const h = k.h[0] + random() * (k.h[1] - k.h[0]);
  const r = h * k.r;
  if (!clear(x, y, r)) return false;
  const round = (v: number) => Math.round(v * 100) / 100;
  trees.push({ x: round(x), y: round(y), h: round(h), r: round(r), lo: round(k.cone ? 0.4 : h * 0.24), pt: k.cone ? 0.2 : 0.5, c: k.c, names: { 'inventory-2019': { name: kind, no: trees.length + 1 } } });
  return true;
};
for (let x = 14; x < 104; x += 9) plant('Crabapple', x, 70.8); // the row that gives Orchard Lane its name
for (let x = 14; x < 104; x += 9) plant('Crabapple', x, 54);
const others = Object.keys(KINDS).filter((k) => k !== 'Crabapple');
for (let i = 0; i < 900 && trees.length < 58; i++) plant(others[Math.floor(random() * others.length)], 8 + random() * 146, 16 + random() * 98);
// The arborist's visit named the trees near the homes. It calls three of them something else.
trees.forEach((t, i) => {
  if (i % 3 === 2) return;
  const listed = t.names!['inventory-2019'].name;
  const says = i === 4 || i === 13 ? 'Pear' : i === 27 ? 'Hackberry' : listed;
  t.names!['visit-2026'] = { name: says, where: i < 20 ? 'Orchard Lane row' : 'Commons and Maple Court' };
  if (i % 11 === 6) delete t.names!['inventory-2019'];
});
{
  const { kind: name, x, y, h, r } = OLD_MAPLE;
  trees.push({ x, y, h, r, lo: 3.4, pt: 0.5, c: '#B8401F', title: 'The Old Maple', leaf: '#D9421E', names: { 'inventory-2019': { name, no: trees.length + 1 }, 'visit-2026': { name, where: 'The green' } } });
}
save('trees.json', trees);
const wallGap = (t: Tree): number => Math.min(...HOMES.map((h) => Math.hypot(Math.max(0, Math.abs(h.x - t.x) - h.half[0]), Math.max(0, Math.abs(h.y - t.y) - h.half[1])))) - t.r;
save('near-buildings.json', trees.map((t) => Math.max(0, Math.round(wallGap(t) * 10) / 10)));

// ---------- pictures, drawn a shape at a time and written as PNG

class Picture {
  readonly data: Uint8Array;
  readonly wide: number;
  readonly high: number;
  /** Pixels per meter. y runs up in meters and down in the picture. */
  readonly scale: number;
  constructor(wide: number, high: number, scale: number, color: string) {
    [this.wide, this.high, this.scale] = [Math.round(wide * scale), Math.round(high * scale), scale];
    this.data = new Uint8Array(this.wide * this.high * 3);
    this.paint(box(0, 0, wide, high), color);
  }
  /** Fills a shape. With `keep` under 1, mixes the color into what is there. */
  paint(ring: P[], color: string | ((x: number, y: number) => string), keep = 0): void {
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    const [i0, i1] = [Math.max(0, Math.floor(Math.min(...xs) * this.scale)), Math.min(this.wide, Math.ceil(Math.max(...xs) * this.scale))];
    const [j0, j1] = [Math.max(0, this.high - Math.ceil(Math.max(...ys) * this.scale)), Math.min(this.high, this.high - Math.floor(Math.min(...ys) * this.scale))];
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const [x, y] = [(i + 0.5) / this.scale, (this.high - j - 0.5) / this.scale];
        if (!inside(ring, x, y)) continue;
        const c = typeof color === 'string' ? color : color(x, y);
        for (let k = 0; k < 3; k++) {
          const at = (j * this.wide + i) * 3 + k;
          this.data[at] = Math.round(this.data[at] * keep + parseInt(c.slice(1 + k * 2, 3 + k * 2), 16) * (1 - keep));
        }
      }
    }
  }
  /** A line with round ends, `width` meters across. */
  line(points: P[], width: number, color: string): void {
    points.slice(1).forEach(([x, y], i) => {
      const [u, v] = points[i];
      const len = Math.hypot(x - u, y - v);
      const [dx, dy] = [((x - u) / len) * (width / 2), ((y - v) / len) * (width / 2)];
      this.paint([[u - dy, v + dx], [u + dy, v - dx], [x + dy, y - dx], [x - dy, y + dx]], color);
      this.paint(circle(x, y, width / 2, 16), color);
    });
  }
  save(name: string): string {
    const rows = Buffer.alloc((this.wide * 3 + 1) * this.high);
    for (let j = 0; j < this.high; j++) rows.set(this.data.subarray(j * this.wide * 3, (j + 1) * this.wide * 3), j * (this.wide * 3 + 1) + 1);
    const chunk = (type: string, body: Buffer): Buffer => {
      const head = Buffer.from(type, 'latin1');
      const sizes = Buffer.alloc(8);
      sizes.writeUInt32BE(body.length, 0);
      sizes.writeUInt32BE(crc32(Buffer.concat([head, body])), 4);
      return Buffer.concat([sizes.subarray(0, 4), head, body, sizes.subarray(4)]);
    };
    const size = Buffer.alloc(13);
    size.writeUInt32BE(this.wide, 0);
    size.writeUInt32BE(this.high, 4);
    size.set([8, 2, 0, 0, 0], 8);
    writeFileSync(join(out, name), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', size), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
    return name;
  }
}

const LOTS: P[][] = [box(119, 20, 154, 40), box(119, 41, 154, 60), box(119, 61, 154, 78), box(66, 88, 98, 110)];
const picture = new Picture(WIDE, HIGH, 8, '#8FA765');
picture.paint(EDGE, (x) => (Math.floor(x / 3) % 2 ? '#8AA35F' : '#92AB68')); // mown in stripes
for (const lot of LOTS) picture.paint(lot, '#9DB374');
picture.paint(circle(24, 22, 9), '#74874F'); // the mill pond and its reeds
picture.paint(circle(24, 22, 6), '#5B8FB0');
for (const ring of [...LANES, ...PARKING]) picture.paint(ring, '#8B8D90');
for (const ring of DRIVES) picture.paint(ring, '#B9B7B0');
for (const w of WALKS) picture.line(w.line, w.width, '#D6D0C2');
for (const [x] of [[80], [84], [88], [92]]) picture.line([[x, 67], [x, 71.5]], 0.15, '#F2F0EA');
// Shadows, falling away from the same sun the viewer uses for its own.
const SUN: P3 = [120, -178, 238];
const cast = (z: number): P => [(-SUN[0] / SUN[2]) * z, (-SUN[1] / SUN[2]) * z];
const shadows = new Picture(WIDE, HIGH, 8, '#000000');
for (const h of HOMES) {
  for (let z = 0; z <= h.ridge; z += 0.1) {
    const b = z < h.eave ? h.half[1] : h.half[1] * (1 - (z - h.eave) / (h.ridge - h.eave));
    const [dx, dy] = cast(z);
    shadows.paint(box(h.x - h.half[0] + dx, h.y - b + dy, h.x + h.half[0] + dx, h.y + b + dy), '#ffffff');
  }
}
for (const t of trees) {
  const [dx, dy] = cast((t.h + t.lo) / 2);
  shadows.paint(circle(t.x + dx, t.y + dy, t.r * 0.9), '#ffffff');
}
shadows.data.forEach((v, i) => v && (picture.data[i] = Math.round(picture.data[i] * 0.62)));
picture.save('ground.png');

// The same picture with roofs and treetops, as a photo from a plane would show it. People mark a
// spot on it when they send a repair request.
picture.paint(MAIN_STREET, '#8B8D90');
picture.line([[2, 6.5], [158, 6.5]], 0.3, '#E3B23C');
for (const { x, y, half: [a, b], units } of HOMES) {
  const [sunny, shaded] = units.length > 1 ? ['#7C6B5E', '#665649'] : ['#868A8E', '#6F7377'];
  picture.paint(box(x - a - 0.5, y - b - 0.5, x + a + 0.5, y), sunny);
  picture.paint(box(x - a - 0.5, y, x + a + 0.5, y + b + 0.5), shaded);
  if (units.length > 1) for (let i = 1; i < units.length; i++) picture.line([[x - a + (2 * a * i) / units.length, y - b - 0.5], [x - a + (2 * a * i) / units.length, y + b + 0.5]], 0.2, '#574A3F');
}
picture.paint(box(KIOSK[0] - 2, KIOSK[1] - 1.4, KIOSK[0] + 2, KIOSK[1] + 1.4), '#56707A');
for (const t of trees) {
  picture.paint(circle(t.x, t.y, t.r), t.c);
  picture.paint(circle(t.x + t.r * 0.2, t.y - t.r * 0.25, t.r * 0.55), '#A9BF7E', 0.75); // the sunny side
}
picture.save('flat.png');

// Shingles: brown for the rowhomes in the bottom half, gray for the houses in the top half.
const roofs = new Picture(64, 64, 8, '#6B5D50');
for (let row = 0; row < 32; row++) {
  for (let i = 0; i < 40; i++) {
    const tone = Math.floor(random() * 26);
    const [r, g, b] = row < 16 ? [98, 82, 70] : [104, 107, 110];
    const hex = [r, g, b].map((v) => (v + tone).toString(16).padStart(2, '0')).join('');
    roofs.paint(box(i * 1.6 + (row % 2) * 0.8 - 0.8, row * 2 + 0.25, i * 1.6 + (row % 2) * 0.8 + 0.7, row * 2 + 2), `#${hex}`);
  }
}
roofs.save('roofs.png');

// Hours of sun at the winter solstice, from the homes' boxes: 20 steps of gray per hour, white for no value.
const sunny = new Picture(WIDE, HIGH, 1, '#ffffff');
const tall = (x: number, y: number): number => Math.max(0, ...HOMES.filter((h) => Math.abs(h.x - x) < h.half[0] && Math.abs(h.y - y) < h.half[1]).map((h) => h.eave));
const HOURS = [9, 10, 11, 12, 13, 14, 15].map((hour) => {
  const turn = ((hour - 12) * 15 * Math.PI) / 180;
  const up = Math.sin(0.46) - 0.12 * (1 - Math.cos(turn)) * 2; // low all day, lowest at the ends
  return { x: -Math.sin(turn), y: -Math.cos(turn), rise: Math.tan(Math.max(0.12, Math.asin(up))) };
});
sunny.paint(EDGE, (px, py) => {
  let hours = 0;
  for (const s of HOURS) {
    let lit = true;
    for (let d = 1; d < 40 && lit; d += 1) lit = tall(px + s.x * d, py + s.y * d) < d * s.rise;
    if (lit) hours++;
  }
  return `#${(hours * 20).toString(16).padStart(2, '0').repeat(3)}`;
});
sunny.save('winter-sun.png');

// What the association mows and waters: white inside the edge, black on lots, homes and pavement.
const common = new Picture(WIDE, HIGH, 2, '#000000');
common.paint(EDGE, '#ffffff');
for (const ring of [...LOTS, ...paved, ...HOMES.map(footprint)]) common.paint(ring, '#000000');
common.save('common-ground.png');

// ---------- layers

const collection = (features: Array<{ type: string; coordinates: unknown; properties: Record<string, unknown> } | { type: null; properties: Record<string, unknown> }>) => ({
  type: 'FeatureCollection',
  features: features.map((f) => ({ type: 'Feature', properties: f.properties, geometry: f.type === null ? null : { type: f.type, coordinates: (f as { coordinates: unknown }).coordinates } })),
});
const ring = (points: P[]) => [[...points, points[0]].map(lonLat)];
const length = (line: P[]) => line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);

save('walks.json', collection(WALKS.map((w) => ({ type: 'LineString', coordinates: w.line.map(lonLat), properties: { title: w.title, what: w.what, width: w.width, length: Math.round(length(w.line) * 10) / 10 } }))));
save('snow.json', collection([
  ...[...LANES.slice(0, 1), ...PARKING, ...DRIVES.slice(0, 4)].map((r) => ({ type: 'Polygon', coordinates: ring(r), properties: { who: 'Association', what: 'Lane, court or parking' } })),
  ...LANES.slice(1).map((r) => ({ type: 'Polygon', coordinates: ring(r), properties: { who: 'Example City', what: 'Public street' } })),
  ...WALKS.slice(0, 3).map((w) => ({ type: 'LineString', coordinates: w.line.map(lonLat), properties: { who: 'Association', what: 'Shared walk', width: w.width, length: Math.round(length(w.line)) } })),
]));

const FENCES: Array<{ title: string; k: string; what: string; height: string; who: string; due?: number; line: P[] }> = [
  { title: 'West rail fence, part 1 of 2', k: 'rail3', what: 'Three-rail wood fence', height: 'about 3.5 ft', who: 'Association', due: 2034, line: [[7, 18], [7, 60]] },
  { title: 'West rail fence, part 2 of 2', k: 'rail3', what: 'Three-rail wood fence', height: 'about 3.5 ft', who: 'Association', due: 2034, line: [[7, 68], [7, 104]] },
  { title: 'Entry wall, west side', k: 'wall', what: 'Low stone wall', height: 'about 2.5 ft', who: 'Association', line: [[82, 15.5], [103, 15.5]] },
  { title: 'Entry wall, east side', k: 'wall', what: 'Low stone wall', height: 'about 2.5 ft', who: 'Association', line: [[117, 15.5], [138, 15.5]] },
  { title: 'East privacy fence', k: 'privacy', what: 'Wood privacy fence', height: 'about 6 ft', who: 'Association', due: 2031, line: [[153.5, 20], [153.5, 76]] },
  ...[1, 3, 5, 7].map((n, i) => ({ title: `Yard fence at ${n} Orchard Lane`, k: 'picket', what: 'Picket fence', height: 'about 3 ft', who: 'Owner', line: [[20.5 + i * 10, 51.2], [20.5 + i * 10, 55.5], [29.5 + i * 10, 55.5], [29.5 + i * 10, 51.2]] as P[] })),
  { title: 'Lot fence at 14 Maple Court', k: 'vinyl', what: 'Solid white vinyl fence', height: 'about 5.5 ft', who: 'Owner', line: [[137, 44], [150, 44], [150, 58], [137, 58]] },
  { title: 'Lot fence at 18 Maple Court', k: 'rail2w', what: 'White two-rail fence', height: 'about 3 ft', who: 'Owner', line: [[68, 104], [68, 109], [96, 109], [96, 101]] },
  { title: 'Garden fence', k: 'rail2', what: 'Two-rail wood fence', height: 'about 3.5 ft', who: 'Association', due: 2036, line: [[72, 38], [92, 38], [92, 50], [72, 50]] },
  { title: 'Service gate', k: 'gate', what: 'Drive gate', height: 'about 4 ft', who: 'Association', line: [[7, 60.5], [7, 65.5]] },
];
save('fences.json', collection(FENCES.map(({ line, title, k, what, height, who, due }, i) => ({ type: 'MultiLineString', coordinates: [line.map(lonLat)], properties: { id: `F${i + 1}`, title, k, what, height, who, ft: Math.round(length(line) * 3.28084), ...(due ? { due } : {}) } }))));
// What only the board sees about a fence lives in its own file, joined to the fences by id.
save('fence-condition.json', {
  F1: { state: 'Good', past: 'Stained in 2024 (made up).' },
  F3: { state: 'Watch', note: 'A few loose capstones near the street (made up).' },
  F5: { state: 'Needs repair', note: 'Two posts leaning after the spring wind (made up).' },
  F12: { state: 'Repair under way', note: 'The gate latch is on order (made up).' },
});

const clumps = (x: number, y: number, n: number): P[] => Array.from({ length: n }, (_, i) => [x + (i % 8) * 1.5 + random() * 0.5, y + Math.floor(i / 8) * 1.4 + random() * 0.4]);
const beds = [{ title: 'Entry bed, west side', spots: clumps(85, 20.4, 16) }, { title: 'Entry bed, east side', spots: clumps(119, 17.2, 14) }];
save('grasses.json', collection(beds.map((b) => ({ type: 'MultiPoint', coordinates: b.spots.map(lonLat), properties: { title: b.title, kind: 'Feather reed grass', count: b.spots.length, seen: 'Planted in 2021 (made up).' } }))));

const at = (i: number): P => [trees[i].x, trees[i].y];
save('tree-bid.json', collection([
  { type: 'Point', coordinates: lonLat([OLD_MAPLE.x, OLD_MAPLE.y]), properties: { n: 1, title: 'Prune the Old Maple over the walk', cost: 480, status: 'Waiting for the board', detail: 'Lift the canopy to 8 feet over the walk.' } },
  { type: 'Point', coordinates: lonLat(at(31)), properties: { n: 2, title: 'Remove a dying tree', cost: 1250, status: 'Waiting for the board', detail: 'Includes grinding the stump.' } },
  { type: 'Point', coordinates: lonLat([40, 70.8]), properties: { n: 3, title: 'Shape the crabapple row', cost: 640, status: 'Waiting for the board' } },
  { type: null, properties: { n: 4, title: 'Deep water the new trees', cost: 300, status: 'Waiting for the board', detail: 'The bid does not say which trees.' } },
]));
// What people look for, each with a key that links and news can point to.
save('places.json', collection([
  { type: 'Point', coordinates: lonLat([OLD_MAPLE.x + 5, OLD_MAPLE.y - 3]), properties: { id: 'the-green', title: 'The green', icon: 'park', detail: 'Picnics, the potluck and the best shade in the neighborhood.' } },
  { type: 'Point', coordinates: lonLat(KIOSK), properties: { id: 'mail-kiosk', title: 'Mail kiosk', icon: 'mail', detail: 'Mail and packages for all 13 homes.', arrive: lonLat([88, 69]) } },
  { type: 'Point', coordinates: lonLat([82, 44]), properties: { id: 'community-garden', title: 'Community garden', icon: 'garden', detail: 'Eight shared beds. The tap is on from April to October.' } },
]));
save('parking.json', collection(PARKING.map((r) => ({ type: 'Polygon', coordinates: ring(r), properties: { id: 'guest-parking', title: 'Guest parking', icon: 'parking', detail: 'Six spots, first come, first served.' } }))));
save('water-shutoffs.json', collection([
  { type: 'Point', coordinates: lonLat([18, 76]), properties: { title: 'Water shutoff, Building A', detail: 'Green lid by the west corner. Turns with a curb key.' } },
  { type: 'Point', coordinates: lonLat([18, 45]), properties: { title: 'Water shutoff, Building B', detail: 'Green lid by the west corner. Turns with a curb key.' } },
]));
// The brook that fed the mill, as FEMA might map it. A real community's zones come from scripts/flood-map.ts.
const FLOOD: P[] = [[6, 14], [52, 14], [58, 20], [54, 28], [45, 35], [38, 43], [27, 45], [16, 42], [6, 44]];
const HIGH_WATER: P[] = [[6, 14], [70, 14], [73, 22], [64, 33], [52, 42], [42, 50], [27, 53], [14, 50], [6, 53]];
save('flood-zones.json', collection([
  { type: 'Polygon', coordinates: [...ring(HIGH_WATER), ...ring(FLOOD)], properties: { ...zoneOf({ FLD_ZONE: 'X', ZONE_SUBTY: '0.2 PCT ANNUAL CHANCE FLOOD HAZARD', SFHA_TF: 'F' }) } },
  { type: 'Polygon', coordinates: ring(FLOOD), properties: { ...zoneOf({ FLD_ZONE: 'AE', SFHA_TF: 'T' }) } },
]));
const loop: P[] = [[12, 30], [80, 30], [100, 60], [80, 104], [20, 104], [10, 70], [12, 30]];
save('photo-flight.json', collection([{ type: 'LineString', coordinates: loop.map(lonLat), properties: { n: 1, title: 'Roof photo loop', pass: 'High', z: 32, rows: [['Height', '100 ft above takeoff'], ['Length', `${Math.round(length(loop) * 3.28084).toLocaleString('en-US')} ft`]] } }]));

// The old cider mill next door, as bare triangles in centimeters.
const mill = (): number[] => {
  const [x0, x1, y0, y1] = [134, 146, 92, 104].map(cm);
  const base = ground(140, 98);
  const [lo, eave, ridge, mid] = [cm(base - 0.5), cm(base + 4.5), cm(base + 8), cm(140)];
  const quad = (a: P3, b: P3, c: P3, d: P3) => [...a, ...b, ...c, ...a, ...c, ...d];
  return [
    ...quad([x0, y0, lo], [x0, y0, eave], [x0, y1, eave], [x0, y1, lo]),
    ...quad([x1, y0, lo], [x1, y1, lo], [x1, y1, eave], [x1, y0, eave]),
    ...quad([x0, y0, lo], [x1, y0, lo], [x1, y0, eave], [x0, y0, eave]),
    ...quad([x1, y1, lo], [x0, y1, lo], [x0, y1, eave], [x1, y1, eave]),
    ...[[x0, y0, eave], [x1, y0, eave], [mid, y0, ridge], [x1, y1, eave], [x0, y1, eave], [mid, y1, ridge]].flat(),
    ...quad([x0, y0, eave], [mid, y0, ridge], [mid, y1, ridge], [x0, y1, eave]),
    ...quad([x1, y0, eave], [x1, y1, eave], [mid, y1, ridge], [mid, y0, ridge]),
  ];
};
save('neighbors.json', mill());

// ---------- map.json, the one file that ties the rest together

const area = 'commons';
const TREE_COLORS = { 'Sugar maple': '#8F1F12', 'Red maple': '#E07B39', 'Bur oak': '#8A5A2B', Crabapple: '#D77A9A', Honeylocust: '#E0B93A', 'Blue spruce': '#2F7A6A' };
const GRAY = '#A9AFA0';
const made = { source: 'Made up for the demo', asOf: '2026-12-01' };
const manifest: MapManifest = {
  version: 1,
  title: 'Maple Commons in 3D',
  audience: 'everyone',
  lead: 'A made-up neighborhood, drawn by a script to show what the map can do.',
  areas: [
    {
      id: area,
      name: 'Maple Commons',
      origin: [0, 0],
      toLocal: [[M_PER_LON, 0, 0], [0, M_PER_LAT, 0]],
      size: [WIDE, HIGH],
      grid: GRID,
      outline: EDGE,
      files: { terrain: 'terrain.json', ground: 'ground.png', roofs: 'roofs.png', buildings: 'buildings.json', trees: 'trees.json', things: 'things.json' },
      addresses: HOMES.flatMap((h) => h.units.map((name, i) => ({ name, x: h.x - h.half[0] + ((2 * h.half[0]) / h.units.length) * (i + 0.5), y: h.y, h: h.ridge + (h.units.length > 1 ? 1.4 : 0) }))),
      ranges: HOMES.map((h) => ({ name: h.units.length > 1 ? `Building ${h.paint}` : h.units[0].split(' ')[0], x: h.x, y: h.y, h: h.ridge + 1.4 })),
      streets: [{ name: 'Orchard Lane', x: 44, y: 62.5, turn: 0 }, { name: 'Maple Court', x: 109, y: 46, turn: 90 }, { name: 'Main Street', x: 60, y: 6.5, turn: 0 }],
      places: [{ name: 'The Old Maple', x: OLD_MAPLE.x, y: OLD_MAPLE.y, from: [-0.4, -0.9, 0.42] }, { name: 'Mail kiosk', x: KIOSK[0], y: KIOSK[1], from: [-0.4, -0.9, 0.42] }],
      sun: SUN,
      around: {
        plate: box(2, 2, 158, 118),
        lot: NEIGHBOR,
        road: [MAIN_STREET, box(105, 11, 113, 14.2)],
        lines: [{ points: [[2, 6.5], [158, 6.5]], width: 0.3, color: '#E3B23C', dash: [3, 3] }],
        models: 'neighbors.json',
        label: { name: 'Old cider mill,\nnext door', x: 139, y: 86, turn: 0, size: 3.6 },
        note: 'The old cider mill is a bakery now, on its own land. It’s drawn in plain gray because it isn’t part of Maple Commons.',
        edge: 'Drawn plain only to show where the street is.',
      },
    },
  ],
  layers: [
    { id: 'places', group: 'Around the neighborhood', name: 'Places', kind: 'points', audience: 'everyone', on: true, places: true, data: 'places.json', color: '#33691E', pinHeight: 6, ...made },
    { id: 'parking', group: 'Around the neighborhood', name: 'Guest parking', kind: 'shapes', audience: 'everyone', on: true, places: true, data: 'parking.json', color: '#2B62C9', opacity: 0.5, pinHeight: 6, ...made },
    { id: 'walks', group: 'Streets, walks and homes', name: 'Walks and paths', kind: 'shapes', audience: 'everyone', on: true, data: 'walks.json', by: 'what', colors: { 'Shared walk': '#F1E6CB', 'Garden path': '#C98F6A' }, opacity: 0.95, edge: true, ...made },
    { id: 'numbers', group: 'Streets, walks and homes', name: 'House numbers', kind: 'addresses', audience: 'everyone', on: true, note: 'From far away each building shows its name. Zoom in to see every home.' },
    { id: 'streets', group: 'Streets, walks and homes', name: 'Street names', kind: 'streets', audience: 'everyone', on: true },
    { id: 'shutoffs', group: 'Streets, walks and homes', name: 'Water shutoffs', kind: 'points', audience: 'residents', data: 'water-shutoffs.json', color: '#2B62C9', pinHeight: 5, note: 'Signed-in residents see this layer.', ...made },
    { id: 'fences', group: 'Fences and walls', name: 'Fences, walls and gates', kind: 'fence', audience: 'everyone', on: true, data: 'fences.json', note: 'Tap a fence for its type, length and who looks after it.', ...made },
    { id: 'fence-who', group: 'Fences and walls', name: 'Who maintains each fence', kind: 'band', audience: 'everyone', data: 'fences.json', by: 'who', colors: { Association: '#2B62C9', Owner: '#1E8F86' }, ...made },
    { id: 'fence-condition', group: 'Fences and walls', name: 'Fence condition', kind: 'band', audience: 'board', data: 'fences.json', facts: 'fence-condition.json', by: 'state', flags: true, quiet: 'Not checked', fine: 'Good', colors: { 'Not checked': '#8D8A82', Good: '#2E8B4F', Watch: '#E2A400', 'Repair under way': '#2B62C9', 'Needs repair': '#C8462F' }, note: 'Only staff see this layer, at the desk.', ...made },
    { id: 'tree-bid', group: 'Proposals and projects', name: 'Tree care bid', kind: 'points', audience: 'board', data: 'tree-bid.json', color: '#7A3E32', note: 'A bid the board is deciding on, with each item where it would happen.', ...made },
    { id: 'snow', group: 'Snow', name: 'Who clears the snow', kind: 'shapes', audience: 'everyone', data: 'snow.json', by: 'who', colors: { Association: '#2B62C9', 'Example City': '#D98A1F' }, opacity: 0.72, ...made },
    { id: 'winter-sun', group: 'Snow', name: 'Winter sun on the ground', kind: 'grid', audience: 'everyone', data: { [area]: 'winter-sun.png' }, scale: 20, ramp: [[0, '#1F3F8F'], [1, '#2F62B8'], [3, '#8FB4D9'], [5, '#F1DFA0'], [7, '#F0B63F']], opacity: 0.78, legend: { title: 'Hours of sun on the shortest day', ticks: ['0', '3', '7'] }, note: 'Ice lasts longest where the ground is blue.', source: 'Worked out from the homes’ shapes' },
    { id: 'flood', group: 'Water', name: 'FEMA flood zones', kind: 'shapes', audience: 'everyone', data: 'flood-zones.json', by: 'risk', colors: { 'High risk': RISKS['High risk'], 'Moderate risk': RISKS['Moderate risk'] }, opacity: 0.55, edge: true, homes: true, note: 'Tap a home to see which zone its building stands on.', source: 'Made up for the demo', asOf: '2018-03-16' },
    { id: 'common-ground', group: 'Trees and landscape', name: 'Landscape the association looks after', kind: 'shapes', audience: 'everyone', data: 'garden.json', mask: { [area]: 'common-ground.png' }, color: '#2E8B4F', opacity: 0.55, ...made },
    { id: 'grasses', group: 'Trees and landscape', name: 'Ornamental grasses', kind: 'grass', audience: 'everyone', on: true, data: 'grasses.json', by: 'kind', colors: { 'Feather reed grass': '#E3C58C' }, cardNote: 'Cut back once a year, in late winter.', ...made },
    { id: 'inventory', group: 'Trees and landscape', name: 'Tree inventory, 2019', kind: 'trees', audience: 'everyone', mode: 'list', list: 'inventory-2019', ...made, asOf: '2019-06-01' },
    { id: 'visit', group: 'Trees and landscape', name: 'Arborist’s visit, 2026', kind: 'trees', audience: 'everyone', mode: 'list', list: 'visit-2026', ...made, asOf: '2026-05-01' },
    { id: 'tree-check', group: 'Trees and landscape', name: 'Trees to check on a walk', kind: 'trees', audience: 'board', mode: 'compare', lists: ['visit-2026', 'inventory-2019'], note: 'Where the two tree lists disagree.', ...made },
    { id: 'close-trees', group: 'Trees and landscape', name: 'Branches within 4 feet of a home', kind: 'trees', audience: 'board', mode: 'close', within: 4, near: { [area]: 'near-buildings.json' }, ...made },
    { id: 'photo-flight', group: 'The model', name: 'Roof photo flight', kind: 'path', audience: 'board', data: 'photo-flight.json', by: 'pass', colors: { High: '#1E6FD9' }, note: 'A drone loop for photographing the roofs.', ...made },
    { id: 'trees', group: 'The model', name: 'Show trees', kind: 'show-trees', audience: 'everyone', on: true },
  ],
  trees: {
    source: 'Placed by a script for the demo.',
    families: { Oak: ['Bur oak'] },
    conifers: ['Blue spruce'],
    lists: [
      { id: 'visit-2026', name: 'Arborist’s visit, 2026', short: 'the arborist', colors: { ...TREE_COLORS, Pear: '#E8E2C4' }, other: { label: 'Other kind', color: '#7E57A6' }, none: { label: 'Not named on the visit', color: GRAY } },
      { id: 'inventory-2019', name: 'Inventory, 2019', short: 'the 2019 inventory', colors: TREE_COLORS, other: { label: 'Other kind', color: '#7E57A6' }, none: { label: 'Not in the 2019 inventory', color: GRAY } },
    ],
  },
  buildingNotes: {
    rowhome: 'Made up for the demo. Colors follow the demo paint sheet.',
    house: 'Made up for the demo. Owners of detached houses choose their own colors.',
  },
  planned: [
    { name: 'Sprinkler lines and valves', needs: 'The irrigation drawing, or a walk with the landscaper.', audience: 'board' },
    { name: 'New plantings', needs: 'Bed outlines and plant lists.', audience: 'everyone' },
  ],
  trust: ['Nothing here is real. The land, homes, trees and records were made up to show how the map works.', { text: 'The replacement years on the mail kiosk’s card are made up too.', audience: 'board' }],
  credits: 'Drawn by scripts/demo-map.ts. Viewer: three.js.',
  flat: { areas: { [area]: { file: 'flat.png', from: [0, 0], to: [WIDE, HIGH] } }, credit: 'The picture is drawn by a script for the demo.' },
};
save('garden.json', collection([{ type: 'Polygon', coordinates: ring(circle(24, 22, 9)), properties: { title: 'Mill pond', what: 'Once held water for the cider mill. Now it catches storm water' } }]));
writeFileSync(join(out, 'map.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Drew the demo map: ${HOMES.length} buildings, ${trees.length} trees, ${FENCES.length} fences, ${manifest.layers.length} layers.`);
