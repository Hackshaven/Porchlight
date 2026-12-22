// Building surfaces drawn in code, not photographed: painted siding, corrugated metal,
// stone, doors and windows. Also the solid shapes used for fences and small structures.
import * as T from 'three';
import { el } from './dom.js';
import { gl } from './scene.js';

// ---------- wall surfaces drawn here, not photographed: painted siding, corrugated metal, stone, and one sheet of doors and windows
let walls;
export function surfaces() {
  if (walls) return walls;
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tile = (w, h, paintIt) => {
    const c = el('canvas', { width: w, height: h }),
      x = c.getContext('2d');
    paintIt(x, w, h);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = gl.capabilities.getMaxAnisotropy();
    return t;
  };
  const g = (v) => `rgb(${v},${v},${v})`,
    grain = (x, w, h, k) => {
      for (let i = 0; i < k; i++) {
        x.fillStyle = `rgba(0,0,0,${rnd() * 0.05})`;
        x.fillRect(rnd() * w, rnd() * h, 1.5, 10 + rnd() * 50);
      }
    };
  const batten = tile(256, 256, (x, w, h) => {
    x.fillStyle = g(240);
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 90);
    for (let i = 0; i < 3; i++) {
      const a = ((i + 0.5) * w) / 3;
      x.fillStyle = g(255);
      x.fillRect(a - 6, 0, 11, h);
      x.fillStyle = 'rgba(0,0,0,.42)';
      x.fillRect(a + 5, 0, 5, h);
      x.fillStyle = 'rgba(0,0,0,.16)';
      x.fillRect(a - 8, 0, 2, h);
    }
  });
  const lap = tile(256, 256, (x, w, h) => {
    for (let i = 0; i < 4; i++) {
      const y = i * 64,
        k = x.createLinearGradient(0, y, 0, y + 64);
      k.addColorStop(0, g(236));
      k.addColorStop(0.86, g(255));
      k.addColorStop(0.87, g(150));
      k.addColorStop(1, g(205));
      x.fillStyle = k;
      x.fillRect(0, y, w, 64);
      x.fillStyle = 'rgba(0,0,0,.12)';
      x.fillRect(rnd() * w, y, 1.5, 55);
    }
  });
  const corr = tile(256, 256, (x, w, h) => {
    for (let y = 0; y < h; y++) {
      const s = Math.sin((y / h) * 4 * 6.2832);
      x.fillStyle = g(Math.round(214 + 41 * s));
      x.fillRect(0, y, w, 1);
    }
    x.fillStyle = 'rgba(60,70,80,.16)';
    x.fillRect(0, 0, 2, h);
  });
  const stone = tile(512, 256, (x, w, h) => {
    x.fillStyle = '#8f857a';
    x.fillRect(0, 0, w, h);
    const col = ['#c9b39d', '#b9a08c', '#ab9a90', '#d2c0a8', '#a88f7f', '#bfae9f', '#c7a98a', '#9f958f'];
    for (let r = 0; r < 6; r++) {
      const y = (r * h) / 6;
      let a = -rnd() * 40;
      while (a < w) {
        const b = 42 + rnd() * 62;
        if (a + b > w - 14) {
          x.fillStyle = col[Math.floor(rnd() * 8)];
          x.fillRect(a + 2, y + 2, w - a - 4, h / 6 - 4);
          break;
        }
        x.fillStyle = col[Math.floor(rnd() * 8)];
        x.fillRect(a + 2, y + 2, b - 4, h / 6 - 4);
        x.fillStyle = 'rgba(255,255,255,.18)';
        x.fillRect(a + 2, y + 2, b - 4, 4);
        x.fillStyle = 'rgba(0,0,0,.16)';
        x.fillRect(a + 2, y + h / 6 - 7, b - 4, 5);
        a += b;
      }
    }
  });
  // the sheet: 4 x 4 cells of 256
  const cells = {},
    sheet = el('canvas', { width: 1024, height: 1024 }),
    x = sheet.getContext('2d');
  let at = 0;
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 1024, 1024);
  const cell = (name, f) => {
    const i = (at % 4) * 256,
      j = (at >> 2) * 256;
    at++;
    cells[name] = [(i + 3) / 1024, 1 - (j + 253) / 1024, (i + 253) / 1024, 1 - (j + 3) / 1024];
    x.save();
    x.beginPath();
    x.rect(i, j, 256, 256);
    x.clip();
    x.translate(i, j);
    f();
    x.restore();
  };
  const glass = (a, b, w, h) => {
    const k = x.createLinearGradient(a, b, a + w * 0.5, b + h);
    k.addColorStop(0, '#9fb4c2');
    k.addColorStop(0.45, '#61737f');
    k.addColorStop(1, '#3a464e');
    x.fillStyle = k;
    x.fillRect(a, b, w, h);
  };
  const pane = (name, cols, rows, bar = 9) =>
    cell('w:' + name, () => {
      x.fillStyle = '#f7f7f3';
      x.fillRect(0, 0, 256, 256);
      const f = 13,
        w = (256 - 2 * f - (cols - 1) * bar) / cols,
        h = (256 - 2 * f - (rows - 1) * bar) / rows;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) glass(f + i * (w + bar), f + j * (h + bar), w, h);
    });
  pane('one', 1, 1);
  pane('double', 1, 2);
  pane('pair', 2, 2, 12);
  pane('slide', 2, 1);
  pane('three', 3, 1, 12);
  pane('four', 4, 1, 10);
  cell('garage', () => {
    x.fillStyle = '#fff';
    x.fillRect(0, 0, 256, 256);
    for (let r = 1; r < 4; r++) {
      x.fillStyle = 'rgba(0,0,0,.28)';
      x.fillRect(0, r * 64 - 2, 256, 3);
    }
    for (let i = 0; i < 64; i++) {
      x.fillStyle = 'rgba(0,0,0,.09)';
      if (i % 16 > 1 && i % 16 < 15) x.fillRect(i * 4, 72, 1.4, 184);
    }
    for (let p = 0; p < 4; p++)
      for (let q = 0; q < 3; q++) {
        x.fillStyle = '#2d3336';
        x.fillRect(p * 64 + 6 + q * 19, 14, 14, 36);
      }
  });
  cell('door', () => {
    x.fillStyle = '#fff';
    x.fillRect(0, 0, 256, 256);
    glass(56, 24, 144, 96);
    x.strokeStyle = 'rgba(0,0,0,.3)';
    x.lineWidth = 5;
    x.strokeRect(50, 145, 66, 90);
    x.strokeRect(140, 145, 66, 90);
  });
  const slats = (name, k, gap, dark) =>
    cell(name, () => {
      x.fillStyle = dark;
      x.fillRect(0, 0, 256, 256);
      const h = 256 / k;
      for (let i = 0; i < k; i++) {
        const q = x.createLinearGradient(0, i * h, 0, (i + 1) * h);
        q.addColorStop(0, '#fff');
        q.addColorStop(1, '#d9d9d9');
        x.fillStyle = q;
        x.fillRect(0, i * h, 256, h * (1 - gap));
      }
    });
  slats('louver', 9, 0.2, '#7c7c7c');
  slats('vent', 6, 0.3, '#4e4e4e');
  slats('slat', 8, 0.26, '#4a4a48');
  const sheetTex = new T.CanvasTexture(sheet);
  sheetTex.colorSpace = T.SRGBColorSpace;
  sheetTex.anisotropy = 8;
  const mat = (map) => new T.MeshLambertMaterial({ map, vertexColors: true, side: T.DoubleSide });
  // ribs for the metal roofs, running down the slope
  const ribs = tile(128, 4, (x, w, h) => {
    for (let i = 0; i < w; i++) {
      x.fillStyle = g(Math.round(224 + 28 * Math.cos((i / w) * 4 * 6.2832)));
      x.fillRect(i, 0, 1, h);
    }
  });
  ribs.channel = 1;
  return (walls = {
    mats: [mat(null), mat(batten), mat(lap), mat(corr), mat(stone), mat(sheetTex)],
    size: [
      [1, 1],
      [1.2, 2.4],
      [2.4, 0.72],
      [1, 0.4],
      [2.4, 1.2],
    ],
    cells,
    ribs,
  });
}
// a building whose walls are written as surfaces and parts: [surface, tone, x1, y1, low1, high1, x2, y2, low2, high2] and [kind, tone, casing, x1, y1, x2, y2, low, high, depth], in cm
export function facade(h) {
  const s = surfaces(),
    tone = h.tones.map((c) => new T.Color(c)),
    G = s.mats.map(() => ({ P: [], N: [], U: [], C: [] }));
  const quad = (m, t, q, n, uv) => {
    const o = G[m],
      c = tone[t];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      o.P.push(...q[i]);
      o.N.push(...n);
      o.U.push(...uv[i]);
      o.C.push(c.r, c.g, c.b);
    }
  };
  const flat = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    lit = (a, b) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0];
    };
  for (const w of h.walls) {
    const [m, t, x1, y1, l1, h1, x2, y2, l2, h2] = w.map((v, i) => (i > 1 ? v / 100 : v)),
      L = Math.hypot(x2 - x1, y2 - y1),
      d = [(x2 - x1) / L, (y2 - y1) / L],
      u = x1 * d[0] + y1 * d[1],
      [a, b] = s.size[m] || [1, 1],
      o = 0.015; // neighbors overlap a little, so no light shows at the seams
    quad(
      m,
      m === 3 ? 3 : m === 4 ? 0 : t,
      [
        [x1 - d[0] * o, y1 - d[1] * o, l1],
        [x2 + d[0] * o, y2 + d[1] * o, l2],
        [x2 + d[0] * o, y2 + d[1] * o, h2],
        [x1 - d[0] * o, y1 - d[1] * o, h1],
      ],
      lit([x1, y1], [x2, y2]),
      [
        [u / a, l1 / b],
        [(u + L) / a, l2 / b],
        [(u + L) / a, h2 / b],
        [u / a, h1 / b],
      ],
    );
  }
  // a shallow box: four corners on the wall plane, pushed out by depth
  const slab = (m, t, side, a, b, z0, z1, out, back, uv) => {
    const n = lit(a, b),
      f = (p, z, k) => [p[0] + n[0] * k, p[1] + n[1] * k, z],
      q = [f(a, z0, out), f(b, z0, out), f(b, z1, out), f(a, z1, out)],
      r = [f(a, z0, back), f(b, z0, back), f(b, z1, back), f(a, z1, back)],
      along = [n[1], -n[0], 0];
    quad(m, t, q, n, uv || flat);
    if (side < 0) return;
    quad(0, side, [r[3], q[3], q[2], r[2]], [0, 0, 1], flat);
    quad(0, side, [r[0], r[1], q[1], q[0]], [0, 0, -1], flat);
    quad(0, side, [r[0], q[0], q[3], r[3]], along, flat);
    quad(
      0,
      side,
      [r[1], r[2], q[2], q[1]],
      along.map((v) => -v),
      flat,
    );
  };
  for (const p of h.parts) {
    const [kind, t, cs] = p,
      [x1, y1, x2, y2, z0, z1, d] = p.slice(3).map((v) => v / 100),
      a = [x1, y1],
      b = [x2, y2],
      L = Math.hypot(x2 - x1, y2 - y1),
      e = [(x2 - x1) / L, (y2 - y1) / L],
      n = lit(a, b),
      grow = (k) => [
        [x1 - e[0] * k, y1 - e[1] * k],
        [x2 + e[0] * k, y2 + e[1] * k],
      ],
      cell = s.cells[kind];
    const uv = cell && [
      [cell[0], cell[1]],
      [cell[2], cell[1]],
      [cell[2], cell[3]],
      [cell[0], cell[3]],
    ];
    if (kind === 'pent' || kind === 'pents') {
      // a narrow lean-to roof: high at the wall, low at the edge
      const o = (q, k, z) => [q[0] + n[0] * k, q[1] + n[1] * k, z],
        up = [n[0] * 0.53, n[1] * 0.53, 0.85],
        ru = [
          [0, 0],
          [L, 0],
          [L, 1],
          [0, 1],
        ],
        tn = kind === 'pent' ? 3 : 9;
      const m = kind === 'pent' ? 3 : 0;
      quad(m, tn, [o(a, d, z0), o(b, d, z0), o(b, -0.4, z1 + 0.24), o(a, -0.4, z1 + 0.24)], up, [
        [0, 0],
        [0, L / 0.4],
        [1, L / 0.4],
        [1, 0],
      ]);
      quad(0, 3, [o(a, d, z0 - 0.16), o(b, d, z0 - 0.16), o(b, d, z0), o(a, d, z0)], n, flat);
      quad(0, 2, [o(a, 0, z0 - 0.1), o(b, 0, z0 - 0.1), o(b, d, z0 - 0.1), o(a, d, z0 - 0.1)], [0, 0, -1], flat);
      quad(0, 2, [o(a, 0, z0 - 0.1), o(a, d, z0 - 0.1), o(a, d, z0), o(a, 0, z1)], [-e[0], -e[1], 0], flat);
      quad(0, 2, [o(b, 0, z0 - 0.1), o(b, d, z0 - 0.1), o(b, d, z0), o(b, 0, z1)], [e[0], e[1], 0], flat);
      continue;
    }
    if (kind === 'corr') {
      slab(3, 3, 3, a, b, z0, z1, d, -1.6, [
        [0, z0 / 0.4],
        [L, z0 / 0.4],
        [L, z1 / 0.4],
        [0, z1 / 0.4],
      ]);
      continue;
    }
    if (cs >= 0) {
      const [i, j] = grow(0.1);
      slab(0, cs, cs, i, j, z0 - (kind === 'garage' ? 0 : 0.1), z1 + 0.1, d, -0.9);
    }
    if (cell) slab(5, t, kind === 'slat' ? t : -1, a, b, z0, z1, d + (cs >= 0 ? 0.02 : 0), 0, uv);
    else slab(0, t, t, a, b, z0, z1, d, -0.9);
  }
  // light boxes
  for (const q of h.boxes) {
    const [cx, cy, ct, st, hx, hy, z0, z1] = q.map((v) => v / 100),
      at = (u, v, z) => [cx + ct * u - st * v, cy + st * u + ct * v, z],
      ev = z1 - 0.3,
      K = [
        [-hx, -hy],
        [hx, -hy],
        [hx, hy],
        [-hx, hy],
      ],
      o = 0.22,
      e2 = ev - 0.05;
    K.forEach(([u, v], i) => {
      const [p, r] = K[(i + 1) % 4],
        n = lit(at(u, v, 0), at(p, r, 0)),
        w = Math.hypot(p - u, r - v);
      quad(2, 1, [at(u, v, z0), at(p, r, z0), at(p, r, ev), at(u, v, ev)], n, [
        [0, z0 / 0.72],
        [w / 2.4, z0 / 0.72],
        [w / 2.4, ev / 0.72],
        [0, ev / 0.72],
      ]);
    });
    for (const k of [-1, 1]) {
      const n = [-st * k * 0.32, ct * k * 0.32, 0.95];
      quad(3, 3, [at(-hx - o, (hy + o) * k, e2), at(hx + o, (hy + o) * k, e2), at(hx + o, 0, z1 + 0.08), at(-hx - o, 0, z1 + 0.08)], n, [
        [0, 0],
        [0, (2 * hx + 2 * o) / 0.4],
        [1, (2 * hx + 2 * o) / 0.4],
        [1, 0],
      ]);
      quad(0, 2, [at(hx * k, -hy, ev), at(hx * k, hy, ev), at(hx * k, 0, z1), at(hx * k, 0, z1)], [ct * k, st * k, 0], flat);
      quad(
        0,
        3,
        [at(-hx - o, (hy + o) * k, e2 - 0.12), at(hx + o, (hy + o) * k, e2 - 0.12), at(hx + o, (hy + o) * k, e2), at(-hx - o, (hy + o) * k, e2)],
        [-st * k, ct * k, 0],
        flat,
      );
    }
  }
  const geo = new T.BufferGeometry(),
    all = { P: [], N: [], U: [], C: [] };
  let from = 0;
  G.forEach((o, i) => {
    const c = o.P.length / 3;
    if (!c) return;
    geo.addGroup(from, c, i);
    from += c;
    for (const k in all) for (const v of o[k]) all[k].push(v);
  });
  for (const [name, d, w] of [
    ['position', all.P, 3],
    ['normal', all.N, 3],
    ['uv', all.U, 2],
    ['color', all.C, 3],
  ])
    geo.setAttribute(name, new T.Float32BufferAttribute(d, w));
  return new T.Mesh(geo, s.mats);
}

// small built things (mail shelters, fences): square bars from point to point, and flat sheets, all in meters
export function solidOf(beams, sheets, tones) {
  // beam: [x1, y1, z1, x2, y2, z2, width, height, tone]; sheet: [four corners, tone, surface]
  const s = surfaces(),
    tone = tones.map((c) => new T.Color(c)),
    use = [0, 1, 3, 4],
    G = use.map(() => ({ P: [], N: [], U: [], C: [] })),
    a = new T.Vector3(),
    b = new T.Vector3(),
    d = new T.Vector3(),
    r = new T.Vector3(),
    u = new T.Vector3(),
    up = new T.Vector3(0, 0, 1);
  const quad = (g, q, n, uv, c) => {
      const o = G[g],
        [[a0, a1, a2], [b0, b1, b2], [c0, c1, c2]] = q,
        front =
          ((b1 - a1) * (c2 - a2) - (b2 - a2) * (c1 - a1)) * n.x +
            ((b2 - a2) * (c0 - a0) - (b0 - a0) * (c2 - a2)) * n.y +
            ((b0 - a0) * (c1 - a1) - (b1 - a1) * (c0 - a0)) * n.z >=
          0;
      for (const i of front ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
        // corners run the way the face looks, or the light falls on the wrong side
        o.P.push(...q[i]);
        o.N.push(n.x, n.y, n.z);
        o.U.push(...uv[i]);
        o.C.push(c.r, c.g, c.b);
      }
    },
    flat = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
  for (const m of beams) {
    a.fromArray(m);
    b.fromArray(m, 3);
    d.copy(b).sub(a).normalize();
    if (Math.abs(d.z) > 0.98) r.set(1, 0, 0).addScaledVector(d, -d.x).normalize();
    else r.crossVectors(d, up).normalize();
    if (m.length > 9) r.set(m[9], m[10], 0);
    u.crossVectors(r, d).normalize();
    const w = m[6] / 2,
      h = m[7] / 2,
      c = tone[m[8]],
      at = (p, i, j) => [p.x + r.x * w * i + u.x * h * j, p.y + r.y * w * i + u.y * h * j, p.z + r.z * w * i + u.z * h * j],
      K = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ],
      away = (i, j) => r.clone().multiplyScalar(i).addScaledVector(u, j);
    K.forEach(([i, j], k) => {
      const [e, f] = K[(k + 1) % 4];
      quad(0, [at(a, i, j), at(a, e, f), at(b, e, f), at(b, i, j)], away((i + e) / 2, (j + f) / 2), flat, c);
    });
    quad(
      0,
      K.map(([i, j]) => at(a, i, j)),
      d.clone().negate(),
      flat,
      c,
    );
    quad(
      0,
      K.map(([i, j]) => at(b, i, j)),
      d,
      flat,
      c,
    );
  }
  for (const [q, c, g = 2, uv] of sheets) {
    a.fromArray(q[1]).sub(b.fromArray(q[0]));
    d.fromArray(q[3]).sub(b);
    const L = a.length(),
      n = a.clone().cross(d).normalize();
    if (n.z < -0.01) n.negate();
    quad(
      g,
      q,
      n,
      uv || [
        [0, 0],
        [0, L / 0.4],
        [1, L / 0.4],
        [1, 0],
      ],
      tone[c],
    );
  }
  const geo = new T.BufferGeometry(),
    all = { P: [], N: [], U: [], C: [] };
  let from = 0;
  G.forEach((o, i) => {
    const c = o.P.length / 3;
    if (!c) return;
    geo.addGroup(from, c, use[i]);
    from += c;
    for (const k in all) for (const v of o[k]) all[k].push(v);
  });
  for (const [name, v, w] of [
    ['position', all.P, 3],
    ['normal', all.N, 3],
    ['uv', all.U, 2],
    ['color', all.C, 3],
  ])
    geo.setAttribute(name, new T.Float32BufferAttribute(v, w));
  const m = new T.Mesh(geo, s.mats);
  m.castShadow = m.receiveShadow = true;
  return m;
}
