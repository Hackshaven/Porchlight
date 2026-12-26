// Barn quilts: the painted squares that stand in for a photo on a neighbor card. Eight patterns in four
// sets of colors, drawn as one picture that each card shows a part of.

import type { Pack, QuiltColors } from './types.ts';

export const QUILTS = ['Barn door', 'Ohio star', 'Pinwheel', 'Flying geese', 'Sawtooth', 'Log cabin', 'Sunflower', "Bear's paw"] as const;

export const QUILT_PATH = '/neighbors/quilts.svg';

/** Used when the pack has none of its own. */
const COLORS: QuiltColors[] = [
  { name: 'Green', main: '#2e5e4e', center: '#d9a441', accent: '#7fa07a', ground: '#f7f1e3' },
  { name: 'Red', main: '#9c3b2e', center: '#d9a441', accent: '#2e5e4e', ground: '#f7f1e3' },
  { name: 'Blue', main: '#3b5b7a', center: '#d9a441', accent: '#9c3b2e', ground: '#f7f1e3' },
  { name: 'Gold', main: '#d9a441', center: '#f7f1e3', accent: '#9c3b2e', ground: '#3b5b7a' },
];
export const QUILT_SETS = COLORS.length;

export const quiltColors = (pack: Pack): QuiltColors[] => pack.community.neighbors?.quilts ?? COLORS;

/** What a quilt is called, for people who can't see it. */
export const quiltName = (pack: Pack, block: number, color: number): string => `${QUILTS[block] ?? QUILTS[0]}, ${(quiltColors(pack)[color] ?? quiltColors(pack)[0]).name.toLowerCase()}`;

/** Where a quilt is in the picture. */
export const quiltSpot = (block: number, color: number): string => `background-position:${((block / (QUILTS.length - 1)) * 100).toFixed(3)}% ${((color / (QUILT_SETS - 1)) * 100).toFixed(3)}%`;

const SIDE = 240;
const EDGE = 12;
const INNER = SIDE - 2 * EDGE;

type Point = [number, number];
type Draw = (points: Point[], fill: string) => string;

const round = (n: number) => Number(n.toFixed(2));
const shape: Draw = (points, fill) => `<path d="M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z" fill="${fill}"/>`;
/** Draws on a grid of n by n squares. */
const grid = (n: number): Draw => (points, fill) => shape(points.map(([x, y]) => [(x * INNER) / n, (y * INNER) / n]), fill);
const box = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** A color part of the way between two others. */
function between(a: string, b: string, share: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(part(a, i) + (part(b, i) - part(a, i)) * share).toString(16).padStart(2, '0')).join('')}`;
}

const PATTERNS: Array<(c: QuiltColors) => string[]> = [
  // Barn door
  ({ main, center, accent }) => {
    const p = grid(3);
    return [
      p([[0, 0], [1, 0], [0, 1]], main), p([[2, 0], [3, 0], [3, 1]], main), p([[0, 2], [0, 3], [1, 3]], main), p([[3, 2], [3, 3], [2, 3]], main),
      p(box(1, 0, 1, 0.5), center), p(box(1, 2.5, 1, 0.5), center), p(box(0, 1, 0.5, 1), center), p(box(2.5, 1, 0.5, 1), center),
      p([[1, 0], [1, 1], [0, 1]], accent), p([[2, 0], [2, 1], [3, 1]], accent), p([[1, 3], [1, 2], [0, 2]], accent), p([[2, 3], [2, 2], [3, 2]], accent),
    ];
  },
  // Ohio star
  ({ main, center, accent }) => {
    const p = grid(3);
    return [
      p(box(1, 1, 1, 1), center),
      ...[[1, 0], [1, 2]].flatMap(([a, b]) => [p([[a, b], [a, b + 1], [a + 0.5, b + 0.5]], main), p([[a + 1, b], [a + 1, b + 1], [a + 0.5, b + 0.5]], main)]),
      ...[[0, 1], [2, 1]].flatMap(([a, b]) => [p([[a, b], [a + 1, b], [a + 0.5, b + 0.5]], main), p([[a, b + 1], [a + 1, b + 1], [a + 0.5, b + 0.5]], main)]),
      p([[1, 0], [2, 0], [1.5, 0.5]], accent), p([[1, 3], [2, 3], [1.5, 2.5]], accent), p([[0, 1], [0, 2], [0.5, 1.5]], accent), p([[3, 1], [3, 2], [2.5, 1.5]], accent),
    ];
  },
  // Pinwheel
  ({ main, center }) => {
    const p = grid(2);
    return [
      p([[0, 0], [1, 0], [1, 1]], main), p([[2, 0], [2, 1], [1, 1]], main), p([[2, 2], [1, 2], [1, 1]], main), p([[0, 2], [0, 1], [1, 1]], main),
      p([[1, 0], [1.5, 0.5], [1, 1]], center), p([[2, 1], [1.5, 1.5], [1, 1]], center), p([[1, 2], [0.5, 1.5], [1, 1]], center), p([[0, 1], [0.5, 0.5], [1, 1]], center),
    ];
  },
  // Flying geese
  ({ main, center, accent, ground }) => {
    const p = grid(4);
    const rows = [0, 1, 2, 3];
    const diamond = (x: number, y: number) => p([[x, y + 0.5], [x + 0.5, y], [x + 1, y + 0.5], [x + 0.5, y + 1]], ground);
    return [p(box(0, 0, 1, 4), accent), p(box(3, 0, 1, 4), accent), ...rows.map((i) => p([[1, i + 1], [3, i + 1], [2, i]], i % 2 ? center : main)), ...rows.flatMap((i) => [diamond(0, i), diamond(3, i)])];
  },
  // Sawtooth
  ({ main, center, accent }) => {
    const p = grid(4);
    const teeth: Point[][] = [
      [[1, 1], [1, 0], [2, 1]], [[3, 1], [3, 0], [2, 1]], [[1, 3], [1, 4], [2, 3]], [[3, 3], [3, 4], [2, 3]],
      [[1, 1], [0, 1], [1, 2]], [[1, 3], [0, 3], [1, 2]], [[3, 1], [4, 1], [3, 2]], [[3, 3], [4, 3], [3, 2]],
    ];
    return [p(box(1, 1, 2, 2), center), p([[2, 1], [3, 2], [2, 3], [1, 2]], accent), ...teeth.map((t) => p(t, main))];
  },
  // Log cabin
  ({ main, center, accent, ground }) => {
    const p = grid(9);
    const pale = between(center, ground, 0.6);
    return [p(box(4, 4, 1, 1), center), ...[0, 1, 2, 3].flatMap((k) => {
      const [a, b] = [4 - k, 5 + k];
      const [dark, light] = k % 2 ? [accent, ground] : [main, pale];
      return [p(box(a - 1, a - 1, 1, b - a + 1), dark), p(box(a, a - 1, b - a + 1, 1), light), p(box(b, a, 1, b - a + 1), light), p(box(a - 1, b, b - a + 1, 1), dark)];
    })];
  },
  // Sunflower
  ({ main, center, accent }) => {
    const c = INNER / 2;
    const petals = (n: number, from: number, to: number, wide: number, fill: string, turn = 0) =>
      Array.from({ length: n }, (_, i) => {
        const t = (2 * Math.PI * (i + turn)) / n;
        const at = (r: number, angle: number): Point => [c + r * Math.cos(angle), c + r * Math.sin(angle)];
        return shape([at(from, t), at((from + to) / 2, t - wide), at(to, t), at((from + to) / 2, t + wide)], fill);
      });
    return [...petals(12, 34, 104, 0.235, accent, 0.5), ...petals(12, 24, 104, 0.2, main), `<circle cx="${c}" cy="${c}" r="33" fill="${center}"/><circle cx="${c}" cy="${c}" r="17" fill="${accent}"/>`];
  },
  // Bear's paw
  ({ main, center, accent }) => {
    const p = grid(7);
    const paw = (right: boolean, low: boolean) => {
      const f = (points: Point[]): Point[] => points.map(([x, y]) => [right ? 7 - x : x, low ? 7 - y : y]);
      return [p(f(box(1, 1, 2, 2)), main), p(f(box(0, 0, 1, 1)), center), ...[1, 2].flatMap((i) => [p(f([[i, 1], [i + 1, 1], [i + 1, 0]]), accent), p(f([[1, i], [1, i + 1], [0, i + 1]]), accent)])];
    };
    return [p(box(3, 3, 1, 1), center), ...paw(false, false), ...paw(false, true), ...paw(true, false), ...paw(true, true)];
  },
];

/** The one picture with every quilt: a column for each pattern and a row for each set of colors. */
export function quiltPicture(pack: Pack): string {
  const [w, h] = [SIDE * QUILTS.length, SIDE * QUILT_SETS];
  const squares = quiltColors(pack).flatMap((colors, row) =>
    PATTERNS.map((draw, col) => `<g transform="translate(${col * SIDE} ${row * SIDE})"><path d="M0 0H${SIDE}V${SIDE}H0Z" fill="#fff"/><g transform="translate(${EDGE} ${EDGE})">${shape(box(0, 0, INNER, INNER), colors.ground)}${draw(colors).join('')}</g></g>`));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${squares.join('')}</svg>`;
}
