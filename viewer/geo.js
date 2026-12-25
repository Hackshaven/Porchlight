// Plain geometry with no drawing in it. Local coordinates are meters: x east, y north,
// from the corner of an area. Heights are meters above the lowest ground.

/** Longitude and latitude to local meters, with the area's own 2 x 3 matrix. */
export const local = (area, [lon, lat]) => {
  const u = lon - area.origin[0];
  const v = lat - area.origin[1];
  const [p, q] = area.toLocal;
  return [p[0] * u + p[1] * v + p[2], q[0] * u + q[1] * v + q[2]];
};

/** Local meters back to longitude and latitude. */
export const lonlat = (area, [x, y]) => {
  const [[a, b, c], [d, e, f]] = area.toLocal;
  const k = a * e - b * d;
  return [area.origin[0] + (e * (x - c) - b * (y - f)) / k, area.origin[1] + (a * (y - f) - d * (x - c)) / k];
};

export const inside = (ring, x, y) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i];
    const [p, q] = ring[j];
    if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c;
  }
  return c;
};

/** Whether a spot is on a GeoJSON Polygon's rings. A spot in one of its holes is not, the same as when it's painted. */
export const onPolygon = (area, rings, x, y) => rings.filter((ring) => inside(ring.map((p) => local(area, p)), x, y)).length % 2 === 1;

/** Spots half a meter apart all over a building's footprint. Its mesh is triangles in centimeters. */
export function footprint({ mesh: { v } }) {
  const spots = new Map();
  for (let i = 0; i < v.length; i += 9) {
    const triangle = [0, 3, 6].map((k) => [v[i + k] / 50, v[i + k + 1] / 50]);
    const [x0, x1, y0, y1] = [0, 1].flatMap((k) => [Math.min(...triangle.map((p) => p[k])), Math.max(...triangle.map((p) => p[k]))]);
    for (let x = Math.ceil(x0); x <= x1; x++) for (let y = Math.ceil(y0); y <= y1; y++) if (inside(triangle, x, y)) spots.set(`${x} ${y}`, [x / 2, y / 2]);
  }
  return [...spots.values()];
}

/** The shapes a building stands on, as [feature, "all" or "part"]. A sliver under a fiftieth of it doesn't count: map lines aren't that exact. */
export function standsOn(area, building, geo) {
  const spots = footprint(building);
  return (geo?.features || []).flatMap((f) => {
    const polygons = singles({ features: [f] }).filter((s) => s.geometry.type === 'Polygon');
    const share = spots.filter(([x, y]) => polygons.some((s) => onPolygon(area, s.geometry.coordinates, x, y))).length / (spots.length || 1);
    return share < 0.02 ? [] : [[f, share > 0.98 ? 'all' : 'part']];
  });
}

/** Distance from a point to the segment between two others. */
export const toSegment = (x, y, [a, b], [c, d]) => {
  const u = c - a;
  const v = d - b;
  const t = Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)));
  return Math.hypot(x - a - u * t, y - b - v * t);
};

/** Distance from a point to a line of points. */
export const toPath = (points, x, y) =>
  points.reduce((best, q, i) => Math.min(best, i ? toSegment(x, y, points[i - 1], q) : Math.hypot(x - q[0], y - q[1])), 1e9);

/** The closest spot inside a ring: the spot itself if it is in there already, or else the nearest one on the edge. */
export const keepInside = (ring, x, y) => {
  if (inside(ring, x, y)) return [x, y];
  let best = [x, y];
  let least = Infinity;
  ring.forEach(([c, d], i) => {
    const [a, b] = ring[(i || ring.length) - 1];
    const [u, v] = [c - a, d - b];
    const t = Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)));
    const far = Math.hypot(x - a - u * t, y - b - v * t);
    if (far < least) [least, best] = [far, [a + u * t, b + v * t]];
  });
  return best;
};

/** Ground height at a spot, blended from the four terrain points around it. `heights` has one point per meter. */
export const groundAt = ([w, h], heights, x, y) => {
  const i = Math.min(w - 2, Math.max(0, Math.floor(x)));
  const j = Math.min(h - 2, Math.max(0, Math.floor(y)));
  const u = Math.min(1, Math.max(0, x - i));
  const v = Math.min(1, Math.max(0, y - j));
  const z = (p, q) => heights[q * w + p];
  return (z(i, j) * (1 - u) + z(i + 1, j) * u) * (1 - v) + (z(i, j + 1) * (1 - u) + z(i + 1, j + 1) * u) * v;
};

/** Terrain files hold whole centimeters, each value as the change from the one before. */
export const terrainHeights = (deltas) => {
  let n = 0;
  return Float32Array.from(deltas, (d) => (n += d) / 100);
};

export const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));

/** The color for a value on a ramp of [value, "#rrggbb"] stops. */
export const rampColor = (ramp, value) => {
  let i = 0;
  while (i < ramp.length - 2 && value > ramp[i + 1][0]) i++;
  const t = Math.min(1, Math.max(0, (value - ramp[i][0]) / (ramp[i + 1][0] - ramp[i][0])));
  const a = rgb(ramp[i][1]);
  const b = rgb(ramp[i + 1][1]);
  return a.map((c, k) => c + (b[k] - c) * t);
};

/** A layer's features one shape at a time: a MultiLineString becomes several LineStrings. Items with no place are left out. */
export const singles = (geo) =>
  (geo?.features || [])
    .filter((f) => f.geometry)
    .flatMap((f) => {
      const { type, coordinates } = f.geometry;
      return type.startsWith('Multi') ? coordinates.map((c) => ({ ...f, geometry: { type: type.slice(5), coordinates: c } })) : [f];
    });

/** The first coordinate of any shape. */
export const firstPoint = (f) => {
  let c = f.geometry.coordinates;
  while (Array.isArray(c[0])) c = c[0];
  return c;
};

/** Whether a shape starts inside an area, give or take `slack` meters. */
export const startsIn = (area, f, slack = 0) => {
  const [x, y] = local(area, firstPoint(f));
  return x > -slack && y > -slack && x < area.size[0] + slack && y < area.size[1] + slack;
};

const isSpot = (c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]);
const isLine = (c, least) => Array.isArray(c) && c.length >= least && c.every(isSpot);
const isPolygon = (c) => Array.isArray(c) && c.length > 0 && c.every((ring) => isLine(ring, 4));
const isMany = (each) => (c) => Array.isArray(c) && c.length > 0 && c.every(each);
const SHAPES = {
  Point: isSpot,
  LineString: (c) => isLine(c, 2),
  Polygon: isPolygon,
  MultiPoint: isMany(isSpot),
  MultiLineString: isMany((c) => isLine(c, 2)),
  MultiPolygon: isMany(isPolygon),
};

/** What keeps a GeoJSON shape from being drawn, or null when it is fine. */
export const shapeProblem = ({ type, coordinates }) =>
  !Object.hasOwn(SHAPES, type) ? `has a shape of type "${type}"` : SHAPES[type](coordinates) ? null : `has a ${type} whose coordinates don't fit that type`;

/** Black or white, whichever is easier to read on a color. One of them always meets WCAG AA. */
export const inkOn = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
};

/**
 * Moves spots on the screen away from each other until they are about `gap` apart, so a pin next to
 * another can still be tapped. Close spots share the way, and one that is `still` stays. Each result
 * follows from where the spots are, so pins drift apart as the map zooms out instead of jumping.
 * Nothing is pushed out of the box [left, top, right, bottom]: at its edge a spot slides along it.
 */
export function apart(spots, gap, [left, top, right, bottom] = [-Infinity, -Infinity, Infinity, Infinity]) {
  const out = spots.map((s) => ({ ...s }));
  // a spot that starts outside the box may stay there, and goes no farther out
  const limits = spots.map(({ x, y }) => [[Math.min(x, left), Math.max(x, right)], [Math.min(y, top), Math.max(y, bottom)]]);
  const push = (i, dx, dy) => {
    const s = out[i];
    const [x, y] = [[s.x + dx, limits[i][0]], [s.y + dy, limits[i][1]]].map(([to, [low, high]]) => {
      const at = Math.min(high, Math.max(low, to));
      return { at, lost: Math.abs(to - at), low, high };
    });
    // what the edge stops goes along it, the way the spot was already going unless a corner is there
    const slide = ({ at, low, high }, by, way) => {
      const to = at + (way < 0 ? -by : by);
      return Math.min(high, Math.max(low, to < low ? at + by : to > high ? at - by : to));
    };
    s.x = slide(x, y.lost, dx);
    s.y = slide(y, x.lost, dy);
  };
  for (let pass = 0; pass < 30; pass++) {
    let close = false;
    for (let j = 1; j < out.length; j++) {
      for (let i = 0; i < j; i++) {
        const [a, b] = [out[i], out[j]];
        let [dx, dy] = [b.x - a.x, b.y - a.y];
        let far = Math.hypot(dx, dy);
        if (far >= gap - 0.1 || (a.still && b.still)) continue;
        close = true;
        const by = gap - far;
        if (far < 0.01) [dx, dy, far] = [Math.cos(j * 2.4), Math.sin(j * 2.4), 1]; // on the same spot, so any way will do
        const share = a.still ? 0 : b.still ? 1 : 0.5;
        if (share) push(i, (-dx / far) * by * share, (-dy / far) * by * share);
        if (share < 1) push(j, (dx / far) * by * (1 - share), (dy / far) * by * (1 - share));
      }
    }
    if (!close) break;
  }
  return out;
}
