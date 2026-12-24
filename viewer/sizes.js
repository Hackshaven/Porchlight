// Measuring on the map: lengths, areas and heights, and how to say them. Nothing here draws.
// Spots are { x, y, z } in an area's local meters. Lengths and areas are flat, the way a site plan
// shows them, so on a slope they come out a little short: half a percent on a 10% slope.

const FOOT = 0.3048;
const ACRE = 43560;

/**
 * Turns an area's local meters into true ones, east and north. A map projection stretches the ground
 * a little (UTM by up to 0.04%, web maps by a third in the middle of the United States), sometimes
 * more one way than the other, and `toLocal` carries that along. Going back through degrees undoes it.
 */
export function trueGround({ origin, toLocal: [[a, b], [c, d]] }) {
  const lat = (origin[1] * Math.PI) / 180;
  const k = 1 - 0.00669437999014 * Math.sin(lat) ** 2; // the earth's shape, as GPS has it
  const degree = (6378137 * Math.PI) / 180;
  const north = (degree * (1 - 0.00669437999014)) / k ** 1.5;
  const east = (degree * Math.cos(lat)) / Math.sqrt(k);
  const det = a * d - b * c;
  return ({ x, y }) => ({ x: ((d * x - b * y) / det) * east, y: ((a * y - c * x) / det) * north });
}

/** The length of a line through some spots. */
export const along = (spots) => spots.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - spots[i - 1].x, p.y - spots[i - 1].y) : 0), 0);

/** The area inside some corners, taken in order. */
export const within = (spots) => Math.abs(spots.reduce((sum, p, i) => sum + p.x * spots[(i + 1) % spots.length].y - spots[(i + 1) % spots.length].x * p.y, 0)) / 2;

/** Whether two sides of a shape cross, touch or lie on each other, so that it has no plain inside. Sides that follow each other share a corner, which is fine. */
export function crosses(spots) {
  const n = spots.length;
  // which side of the line a-b the spot c is on; 0 within a hundredth of a millimeter of it
  const side = (a, b, c) => {
    const off = ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
    return Math.abs(off) < 1e-5 ? 0 : Math.sign(off);
  };
  const beside = (a, b, c) => c.x > Math.min(a.x, b.x) - 1e-5 && c.x < Math.max(a.x, b.x) + 1e-5 && c.y > Math.min(a.y, b.y) - 1e-5 && c.y < Math.max(a.y, b.y) + 1e-5;
  const on = (a, b, c) => !side(a, b, c) && beside(a, b, c);
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue; // the last side ends where the first one starts
      const [a, b, c, d] = [spots[i], spots[i + 1], spots[j], spots[(j + 1) % n]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
      if (on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)) return true;
    }
  }
  return false;
}

// ---------- in words

const number = (n, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits });

/** Feet: to a tenth when it is short, and whole ones past 20, where the map isn't more exact than that. */
export const sayLength = (meters) => `${number(meters / FOOT, meters / FOOT < 20 ? 1 : 0)} ft`;

/** Square feet, and acres too once it is a quarter of one. */
export function sayArea(squareMeters) {
  const feet = squareMeters / FOOT ** 2;
  const step = feet < 1000 ? 1 : feet < 10000 ? 10 : 100;
  const acres = number(feet / ACRE, 2);
  return `${number(Math.round(feet / step) * step)} sq ft${feet >= ACRE / 4 ? ` (${acres} ${acres === '1' ? 'acre' : 'acres'})` : ''}`;
}

/** How much mulch or rock covers an area this many inches deep. It is sold by the cubic yard. */
export function sayFill(squareMeters, inches) {
  const n = Math.max(0.1, (squareMeters / FOOT ** 2) * (inches / 12) / 27);
  const words = number(n, n < 20 ? 1 : 0);
  return `${words} cubic ${words === '1' ? 'yard' : 'yards'}`;
}

/** How much higher one end is than the other. `run` is the length between them, for the slope; without it only the height is said. */
export function sayRise(rise, run) {
  const feet = Math.abs(rise) / FOOT;
  if (feet < 0.25) return 'The two ends are about level.';
  const slope = (Math.abs(rise) / run) * 100;
  const tilt = run ? `, a ${slope < 1 ? 'slope under 1%' : `${number(slope)}% slope`}` : '';
  return `The end is ${number(feet, 1)} ft ${rise > 0 ? 'higher' : 'lower'} than the start${tilt}.`;
}
