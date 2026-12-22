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
