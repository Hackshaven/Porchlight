// Plain facts about places: the pictures a pin can wear, the key a link names a place or a home
// by, and where in a shape its pin goes. The pack build uses these too, so links always match.
import { inside, local, lonlat } from './geo.js';

/** What a pin can show instead of a number: 24 x 24 paths, drawn in the pin's text color. */
export const PIN_ICONS = {
  place: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  parking: 'M8 20V4h5.5a4.75 4.75 0 0 1 0 9.5H8',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  dog: 'M12 12.5c-2.6 0-5 2.7-5 5 0 1.7 1.3 2.5 2.7 2.5.9 0 1.5-.4 2.3-.4s1.4.4 2.3.4c1.4 0 2.7-.8 2.7-2.5 0-2.3-2.4-5-5-5zM5 9.5v1.5M9 5v2M15 5v2M19 9.5v1.5',
  garden: 'M12 21v-9M12 12c0-4-3-6-8-6 0 5 3 7 8 6zM12 15c0-3.5 3-5.5 8-5.5 0 4.5-3 6.5-8 5.5z',
  park: 'M12 21v-6M12 3 6 10h3l-4 5h14l-4-5h3z',
  pool: 'M3 16c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M3 20c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M8 13V6a2 2 0 0 1 4 0M16 13V6a2 2 0 0 1 4 0M8 9h8',
  gate: 'M4 21V6M20 21V6M4 9h16M4 17h16M9 9v8M15 9v8',
  trash: 'M5 7h14M9.5 7V4h5v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5',
  event: 'M4 6h16v14H4zM4 10.5h16M8 3.5V8M16 3.5V8M9 15.5l2 2 4-4',
  work: 'M14.5 9.5 5 19a1.4 1.4 0 0 1-2-2l9.5-9.5a5 5 0 0 1 6.5-6L15.5 5 17 7l3.5-3.5a5 5 0 0 1-6 6z',
  snow: 'M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2 3.8 16.8M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  news: 'M4 10v4h3l8 4.5v-13L7 10zM18 9.5a4 4 0 0 1 0 5M8 14.5 9.5 20h2.5l-1.3-4',
};

/** The key of a home, such as "home-12-cider-lane". A place's key is its id. */
export const homeKey = (address) => `home-${address.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

/** How far a spot is from the edge of a shape's rings. */
const toEdge = (rings, x, y) => {
  let least = Infinity;
  for (const ring of rings) {
    ring.forEach(([c, d], i) => {
      const [a, b] = ring[(i || ring.length) - 1];
      const [u, v] = [c - a, d - b];
      const t = Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)));
      least = Math.min(least, Math.hypot(x - a - u * t, y - b - v * t));
    });
  }
  return least;
};

/**
 * Where a place's pin goes, in the area's meters, and how far the place reaches from there. In a
 * polygon it is the spot deepest inside, so the pin of a bent parking lot is on its pavement.
 */
export function heart(area, { geometry: { type, coordinates } }) {
  if (type === 'Point') return { x: local(area, coordinates)[0], y: local(area, coordinates)[1], r: 5 };
  const rings = coordinates.map((ring) => ring.map((p) => local(area, p)));
  const [xs, ys] = [0, 1].map((i) => rings[0].map((p) => p[i]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, deep: -1 };
  const keep = (x, y) => {
    const deep = toEdge(rings, x, y);
    if (deep > best.deep + 0.01) best = { x, y, deep };
  };
  const steps = 40;
  for (let i = 1; i < steps; i++) {
    for (let j = 1; j < steps; j++) {
      const [x, y] = [x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * j) / steps];
      if (rings.filter((ring) => inside(ring, x, y)).length % 2) keep(x, y);
    }
  }
  if (best.deep < 0) {
    // a strip can be thinner than the grid, but a line drawn between the heights of two corners always has a stretch inside
    const heights = [...new Set(rings.flat().map((p) => p[1]))].sort((a, b) => a - b);
    heights.slice(1).forEach((top, i) => {
      const y = (heights[i] + top) / 2;
      const edges = rings.flatMap((ring) => ring.flatMap(([c, d], k) => {
        const [a, b] = ring[(k || ring.length) - 1];
        return b > y !== d > y ? [a + ((y - b) / (d - b)) * (c - a)] : [];
      })).sort((a, b) => a - b);
      for (let k = 1; k < edges.length; k += 2) keep((edges[k - 1] + edges[k]) / 2, y);
    });
  }
  return { x: best.x, y: best.y, r: Math.max(5, Math.hypot(x1 - x0, y1 - y0) / 2) };
}

/** Longitude and latitude, to about a hand's width. */
export const degrees = (area, x, y) => lonlat(area, [x, y]).map((v) => Math.round(v * 1e6) / 1e6);

/** Links that open directions to a spot in a map app, from wherever the person is. Nothing is sent until one is tapped. */
export const directions = ([lon, lat]) => [
  ['Google Maps', `https://www.google.com/maps/dir/?api=1&destination=${lat}%2C${lon}`],
  ['Apple Maps', `https://maps.apple.com/directions?destination=${lat},${lon}`],
];
