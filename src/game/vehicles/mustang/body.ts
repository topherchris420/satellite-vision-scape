/**
 * A 1990-93 Mustang LX 5.0 convertible, top down. The published numbers are used as
 * they are: 2,553 mm wheelbase, 4,562 mm long, 1,735 mm wide, 225/55 tyres on 16-inch
 * five-spokes. The body is a set of smooth surfaces cut against each other and
 * contoured with every crease kept; lamps, mouldings and trim are laid on top of it.
 * Car space: x forward, y up, z to the right, origin on the ground between the axles.
 */
import { clamp, computeNormals, lathe, lerp, normalize, type MeshData, type Vec3 } from "./meshkit";

export const WHEEL = { radius: 0.327, width: 0.222, frontX: 1.3, rearX: -1.253, track: 0.722 };
export const DRIVER_EYE: Vec3 = [-0.44, 1.135, -0.36];
export const STEERING = { hub: [0.155, 0.85, -0.36] as Vec3, tilt: 0.42 };
/** Rev counter and speedometer: face centre, sweep start and radius. */
export const DIALS = { x: 0.2585, y: 0.873, tach: -0.45, speed: -0.3, radius: 0.052, tilt: -0.15 };

export type CarPart =
  | "paint" | "trim" | "seat" | "boot" | "carpet" | "chrome" | "alloy"
  | "rubber" | "dark" | "lamp" | "amber" | "lens" | "dial" | "glass"; // prettier-ignore

type Field = (x: number, y: number, z: number) => number;
const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};
const roundBox = (x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number) => {
  const a = Math.abs(x) - hx + r;
  const b = Math.abs(y) - hy + r;
  const c = Math.abs(z) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
/** Cubic through the points, so long panels reflect without ripples. */
const curve = (pts: [number, number][]) => {
  const slope = pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x: number) => {
    const n = pts.length - 1;
    if (x <= pts[0][0]) return pts[0][1] + slope[0] * (x - pts[0][0]);
    if (x >= pts[n][0]) return pts[n][1] + slope[n] * (x - pts[n][0]);
    let i = 1;
    while (x > pts[i][0]) i++;
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const h = x1 - x0;
    const t = (x - x0) / h;
    const u = 1 - t;
    return y0 * (1 + 2 * t) * u * u + slope[i - 1] * h * t * u * u + y1 * t * t * (3 - 2 * t) - slope[i] * h * t * t * u;
  };
};

const plan = curve([[-2.31, 0.765], [-2.05, 0.82], [-1.7, 0.846], [-1.25, 0.86], [-0.3, 0.8665], [0.7, 0.862], [1.3, 0.85], [1.8, 0.826], [2.1, 0.795], [2.26, 0.77]]); // prettier-ignore
const top = curve([[-2.3, 0.945], [-1.95, 0.962], [-1.5, 0.966], [-1.1, 0.945], [-0.6, 0.928], [0.2, 0.93], [0.78, 0.928], [1.2, 0.876], [1.65, 0.812], [2.0, 0.752], [2.2, 0.705]]); // prettier-ignore
const nose = curve([[0.16, 2.1], [0.22, 2.18], [0.3, 2.24], [0.4, 2.256], [0.5, 2.254], [0.56, 2.222], [0.64, 2.185], [0.72, 2.13], [0.8, 2.05]]); // prettier-ignore
const tail = curve([[0.24, 2.2], [0.31, 2.28], [0.4, 2.304], [0.52, 2.3], [0.6, 2.262], [0.72, 2.246], [0.9, 2.236], [1.0, 2.225]]); // prettier-ignore
const floorLine = curve([[-2.3, 0.3], [-1.7, 0.24], [-0.8, 0.195], [0.8, 0.19], [1.8, 0.19], [2.3, 0.2]]);

/** Half-width of the body side at a height: widest at the moulding, tucked in above and below. */
export const side = (x: number, y: number) => {
  const lip = (cx: number) => {
    const r = Math.hypot(x - cx, y - 0.335) - 0.392;
    return 0.013 * Math.exp(-((r / 0.05) ** 2));
  };
  const up = Math.max(0, y - 0.56);
  const down = Math.max(0, 0.45 - y);
  return plan(x) - 0.34 * up * up - 0.6 * down * down + lip(WHEEL.frontX) + lip(WHEEL.rearX);
};
const skin: Field = (x, y, z) => {
  const a = Math.abs(z);
  const across = a / 0.8;
  const s = a - side(x, y);
  const t = y - top(x) + 0.026 * across * across;
  const f = x - nose(y) + 0.17 * across ** 3.4;
  const r = -x - tail(y) + 0.085 * across ** 4;
  return smax(smax(s, t, 0.075), smax(f, r, 0.01), 0.07);
};
const under: Field = (x, y) => floorLine(x) - y;
const arch = (x: number, y: number, z: number, grow: number) =>
  Math.max(
    Math.min(Math.hypot(x - WHEEL.frontX, y - 0.335) - 0.382, Math.hypot(x - WHEEL.rearX, y - 0.335) - 0.374) - grow,
    0.5 - grow - Math.abs(z),
  );
const wells: Field = (x, y, z) => arch(x, y, z, 0);
/** The cabin, and the trimmed ledge along the top of the doors. */
const tub: Field = (x, y, z) =>
  Math.min(
    // The rear wheel houses bulge into it.
    Math.max(roundBox(x + 0.235, y - 0.86, z, 0.895, 0.56, 0.69, 0.07), -arch(x, y, z, 0.055)),
    roundBox(x + 0.235, y - 1.1, z, 0.87, 0.215, 0.73, 0.012),
  );
const grille: Field = (x, y, z) => roundBox(x - 2.2, y - 0.64, z, 0.11, 0.037, 0.372, 0.012);
const intake: Field = (x, y, z) => roundBox(x - 2.22, y - 0.339, z, 0.1, 0.04, 0.42, 0.02);
const solid: Field = (x, y, z) => Math.max(skin(x, y, z), under(x, y, z));

/** The door's outline, in car space: hinge edge, latch edge, sill and how deep it reaches in. */
export const DOOR = { front: 0.56, back: -0.74, sill: 0.332, inner: 0.6 };
/** Half the gap between a door and its opening. */
const SHUT = 0.0025;
const doorway: Field = (x, y, z) =>
  Math.max(x - DOOR.front, DOOR.back - x, DOOR.sill - y, DOOR.inner - Math.abs(z)) - SHUT;

/** The outer shape alone: what the other car collides with. */
export const shellField = solid;
export const bodyProfile = (x: number) => ({ top: top(x), bottom: floorLine(x), half: plan(x) - 0.03 });

const gradient = (f: Field, p: Vec3): Vec3 => {
  const e = 0.003;
  return [
    (f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2])) / (2 * e),
    (f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2])) / (2 * e),
    (f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)) / (2 * e),
  ];
};
const pull = (f: Field, p: Vec3): Vec3 => {
  const g = gradient(f, p);
  const s = f(...p) / (g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1);
  return [p[0] - g[0] * s, p[1] - g[1] * s, p[2] - g[2] * s];
};

interface Face {
  field: Field;
  part: CarPart;
}

/**
 * Dual contouring of max(faces). One vertex per crossed cell; where two or three of
 * the surfaces meet inside a cell its vertex goes exactly onto the meeting line or
 * point. The mesh is then split along those lines, one piece per surface.
 */
function contour(faces: Face[], lo: Vec3, hi: Vec3, cell: number): { mesh: MeshData; part: CarPart }[] {
  const f: Field = (x, y, z) => faces.reduce((m, q) => Math.max(m, q.field(x, y, z)), -Infinity);
  const n = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / cell) + 1);
  const at = (i: number, j: number, k: number) => (k * n[1] + j) * n[0] + i;
  const v = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++)
        v[at(i, j, k)] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  /** True where the grid is too coarse to have seen any surface around a point. */
  const unseen = (p: Vec3): boolean => {
    const c = p.map((x, a) => Math.floor((x - lo[a]) / cell));
    if (c.some((x, a) => x < 0 || x > n[a] - 2)) return false;
    const inside = v[at(c[0], c[1], c[2])] < 0;
    for (let m = 1; m < 8; m++)
      if (v[at(c[0] + (m & 1), c[1] + ((m >> 1) & 1), c[2] + (m >> 2))] < 0 !== inside) return false;
    return true;
  };
  const id = new Int32Array(v.length).fill(-1);
  const verts: Vec3[] = [];
  for (let k = 0; k < n[2] - 1; k++)
    for (let j = 0; j < n[1] - 1; j++)
      for (let i = 0; i < n[0] - 1; i++) {
        const p: Vec3 = [0, 0, 0];
        let c = 0;
        for (let a = 0; a < 3; a++)
          for (let m = 0; m < 4; m++) {
            const q = [0, 0, 0];
            q[(a + 1) % 3] = m & 1;
            q[(a + 2) % 3] = m >> 1;
            const s0 = v[at(i + q[0], j + q[1], k + q[2])];
            const r = [...q];
            r[a] = 1;
            const s1 = v[at(i + r[0], j + r[1], k + r[2])];
            if (s0 < 0 === s1 < 0) continue;
            q[a] = s0 / (s0 - s1);
            for (let b = 0; b < 3; b++) p[b] += q[b];
            c++;
          }
        if (!c) continue;
        const start: Vec3 = [lo[0] + (i + p[0] / c) * cell, lo[1] + (j + p[1] / c) * cell, lo[2] + (k + p[2] / c) * cell]; // prettier-ignore
        const mid: Vec3 = [lo[0] + (i + 0.5) * cell, lo[1] + (j + 0.5) * cell, lo[2] + (k + 0.5) * cell];
        const near = faces.map((q) => q.field).filter((g) => Math.abs(g(...mid)) / Math.max(1, Math.hypot(...gradient(g, mid))) < cell);
        const sets: Field[][] = [];
        for (let a = 0; a < near.length; a++)
          for (let b = a + 1; b < near.length; b++) {
            for (let d = b + 1; d < near.length; d++) sets.unshift([near[a], near[b], near[d]]);
            sets.push([near[a], near[b]]);
          }
        let best: Vec3 | null = null;
        let beyond: Vec3 | null = null;
        for (const set of sets) {
          let q = start;
          for (let it = 0; it < 24; it++) for (const g of set) q = pull(g, q);
          const out = Math.max(...[0, 1, 2].map((a) => Math.abs(q[a] - mid[a])));
          if (out > cell * 1.55 || Math.abs(f(...q)) > 0.002 || set.some((g) => Math.abs(g(...q)) > 0.002)) continue;
          if (out <= cell * 0.74) {
            best = q;
            break;
          }
          // The lip of a thin panel can end in a cell that never saw it. Its neighbour takes it on.
          if (!beyond && unseen(q)) beyond = q;
        }
        best ??= beyond;
        if (!best) {
          best = start;
          for (let it = 0; it < 4; it++) best = pull(f, best);
          best = best.map((x, a) => clamp(x, mid[a] - cell * 0.6, mid[a] + cell * 0.6)) as Vec3;
        }
        id[at(i, j, k)] = verts.length;
        verts.push(best);
      }
  const out = faces.map((q) => ({
    mesh: { positions: [], normals: [], uvs: [], indices: [] } as MeshData,
    part: q.part,
    known: new Map<number, number>(),
  }));
  const emit = (t: number[]) => {
    const m = [0, 1, 2].map((a) => t.reduce((s, k) => s + verts[k][a], 0) / 3) as Vec3;
    let which = 0;
    let least = Infinity;
    faces.forEach((q, k) => {
      const s = t.reduce((sum, w) => sum + Math.abs(q.field(...verts[w])), 0) + Math.abs(q.field(...m));
      if (s < least) [least, which] = [s, k];
    });
    const o = out[which];
    // Which way the triangle faces decides how its shut lines are measured.
    const nn = normalize(gradient(faces[which].field, m));
    const map = Math.abs(nn[2]) > 0.62 ? 1 : Math.abs(nn[0]) > 0.7 ? 2 : 0;
    for (const w of t) {
      const key = w * 3 + map;
      let q = o.known.get(key);
      if (q === undefined) {
        q = o.mesh.positions.length / 3;
        o.known.set(key, q);
        const p = verts[w];
        o.mesh.positions.push(...p);
        o.mesh.normals.push(...normalize(gradient(faces[which].field, p)));
        o.mesh.uvs.push(...(map === 1 ? [p[0] + 10, p[1]] : map === 2 ? [p[2] + 20, p[1]] : [p[0], p[2]]));
      }
      o.mesh.indices.push(q);
    }
  };
  for (let k = 1; k < n[2] - 1; k++)
    for (let j = 1; j < n[1] - 1; j++)
      for (let i = 1; i < n[0] - 1; i++)
        for (let a = 0; a < 3; a++) {
          const o = [i, j, k];
          const s0 = v[at(i, j, k)] < 0;
          o[a]++;
          if (s0 === v[at(o[0], o[1], o[2])] < 0) continue;
          const d1 = [0, 0, 0];
          const d2 = [0, 0, 0];
          d1[(a + 1) % 3] = 1;
          d2[(a + 2) % 3] = 1;
          const c = (x: number, y: number) =>
            id[at(i - x * d1[0] - y * d2[0], j - x * d1[1] - y * d2[1], k - x * d1[2] - y * d2[2])];
          const q = [c(0, 0), c(1, 0), c(1, 1), c(0, 1)];
          if (q.some((w) => w < 0)) continue;
          if (!s0) q.reverse();
          // Cut each quad along its shorter diagonal.
          const len = (s: number, t: number) => Math.hypot(...verts[s].map((x, m) => x - verts[t][m]));
          if (len(q[0], q[2]) < len(q[1], q[3])) {
            emit([q[0], q[1], q[2]]);
            emit([q[0], q[2], q[3]]);
          } else {
            emit([q[0], q[1], q[3]]);
            emit([q[1], q[2], q[3]]);
          }
        }
  return out;
}

export interface CarMesh {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  /** One entry per triangle. */
  part: CarPart[];
  /** -1 body, 0..3 wheels, 4 steering wheel, 5 rev counter needle, 6 speedometer needle, 7 left door, 8 right door. */
  owner: number[];
}

/**
 * Points spread over the outer skin and the windshield frame that stand for the hull
 * in a collision. The corners that hit things first are always among them.
 */
export function hullPoints(spacing = 0.24): number[] {
  const shell = contour([{ field: skin, part: "paint" }, { field: under, part: "dark" }], [-2.45, 0.06, -1], [2.45, 1.08, 1], 0.11); // prettier-ignore
  const all: Vec3[] = [];
  for (const u of [-1, 0, 1]) all.push(screen(u, 1), screen(u, 0.5));
  for (const { mesh } of shell)
    for (let i = 0; i < mesh.positions.length; i += 3)
      all.push([mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]);
  const reach = (p: Vec3) => (p[1] > 1.05 ? 99 : Math.floor(Math.max(Math.abs(p[0]) / 2.3, Math.abs(p[2]) / 0.87) * 8));
  const picked: number[] = [];
  for (const p of all.map((q, i) => ({ q, i, r: reach(q) })).sort((a, b) => b.r - a.r || a.i - b.i)) {
    let clear = true;
    for (let i = 0; i < picked.length && clear; i += 3)
      clear = Math.hypot(picked[i] - p.q[0], picked[i + 1] - p.q[1], picked[i + 2] - p.q[2]) > spacing;
    if (clear) picked.push(...p.q);
  }
  return picked;
}

type Map3 = (p: Vec3, dir: boolean) => Vec3;
const empty = (): MeshData => ({ positions: [], normals: [], uvs: [], indices: [] });

/** Box with rounded edges, optionally tilted about z and turned about y. */
function block(c: Vec3, h: Vec3, r = 0, tilt = 0, turn = 0): MeshData {
  const m = empty();
  const [ct, st, cy, sy] = [Math.cos(tilt), Math.sin(tilt), Math.cos(turn), Math.sin(turn)];
  const place = (p: number[]): Vec3 => {
    const x = p[0] * ct - p[1] * st;
    const y = p[0] * st + p[1] * ct;
    return [x * cy + p[2] * sy, y, -x * sy + p[2] * cy];
  };
  for (let a = 0; a < 3; a++)
    for (const s of [-1, 1]) {
      const [b, d] = [(a + 1) % 3, (a + 2) % 3];
      const line = (k: number) => (r > 0 ? [-h[k], -h[k] + r, h[k] - r, h[k]] : [-h[k], h[k]]);
      const [us, vs] = [line(b), line(d)];
      const base = m.positions.length / 3;
      for (const v of vs)
        for (const u of us) {
          const q = [0, 0, 0];
          q[a] = s * h[a];
          q[b] = u;
          q[d] = v;
          let nn = [0, 0, 0];
          nn[a] = s;
          if (r > 0) {
            const inner = q.map((x, k) => clamp(x, -h[k] + r, h[k] - r));
            nn = normalize(q.map((x, k) => x - inner[k]) as Vec3);
            for (let k = 0; k < 3; k++) q[k] = inner[k] + nn[k] * r;
          }
          const p = place(q);
          m.positions.push(p[0] + c[0], p[1] + c[1], p[2] + c[2]);
          m.normals.push(...place(nn));
          m.uvs.push(u + (a ? 0 : 0.31), v);
        }
      const w = us.length;
      for (let j = 0; j < vs.length - 1; j++)
        for (let i = 0; i < w - 1; i++) {
          const q = base + j * w + i;
          if (s > 0) m.indices.push(q, q + 1, q + w + 1, q, q + w + 1, q + w);
          else m.indices.push(q, q + w + 1, q + 1, q, q + w, q + w + 1);
        }
    }
  return m;
}

/** Sweeps an elliptical section along a path. */
function sweep(path: Vec3[], ra: number, rb: number, sides: number, closed = false, up: Vec3 = [0, 1, 0]): MeshData {
  const m = empty();
  const n = path.length;
  path.forEach((p, j) => {
    const a = path[closed ? (j + n - 1) % n : Math.max(0, j - 1)];
    const b = path[closed ? (j + 1) % n : Math.min(n - 1, j + 1)];
    const d = normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const ref: Vec3 = Math.abs(d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) > 0.95 ? [1, 0, 0.01] : up;
    const u = normalize([d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]]); // prettier-ignore
    const w: Vec3 = [u[1] * d[2] - u[2] * d[1], u[2] * d[0] - u[0] * d[2], u[0] * d[1] - u[1] * d[0]]; // prettier-ignore
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      const [cs, sn] = [Math.cos(t), Math.sin(t)];
      m.positions.push(...([0, 1, 2].map((k) => p[k] + u[k] * cs * ra + w[k] * sn * rb) as Vec3));
      m.normals.push(...normalize([0, 1, 2].map((k) => (u[k] * cs) / ra + (w[k] * sn) / rb) as Vec3));
      m.uvs.push(j * 0.03, i / sides);
    }
  });
  const rings = closed ? n : n - 1;
  for (let j = 0; j < rings; j++)
    for (let i = 0; i < sides; i++) {
      const a = j * sides + i;
      const b = j * sides + ((i + 1) % sides);
      const c = ((j + 1) % n) * sides + i;
      const d = ((j + 1) % n) * sides + ((i + 1) % sides);
      m.indices.push(a, c, b, b, c, d);
    }
  // The winding must agree with the normals whichever way the frame came out.
  const flat = computeNormals(m.positions, m.indices);
  let agree = 0;
  for (let i = 0; i < flat.length; i++) agree += flat[i] * m.normals[i];
  if (agree < 0) for (let i = 0; i < m.indices.length; i += 3) [m.indices[i], m.indices[i + 1]] = [m.indices[i + 1], m.indices[i]]; // prettier-ignore
  return m;
}
const tube = (path: Vec3[], r: number, sides: number, closed = false) => sweep(path, r, r, sides, closed);

/** Where the sweep of a wrapped panel is centred, ahead of (dir 1) or behind (-1) the wheels. */
const WRAP = { ahead: 1.72, behind: -1.67 };

/**
 * A raised panel that follows the bodywork, found by walking in from outside.
 * axis 0: seen from the front (dir 1) or back (-1), u = z, v = y. axis 2: from the side, u = x, v = y.
 * axis 1: wrapped around the nose (dir 1) or tail (-1), u = angle from straight ahead or behind.
 */
function patch(
  axis: 0 | 1 | 2,
  dir: number,
  [u0, v0, u1, v1]: [number, number, number, number],
  nu: number,
  nv: number,
  lift: number,
  flute = 0,
): MeshData {
  const m = empty();
  const point = (u: number, v: number): [Vec3, Vec3] => {
    const ray: Vec3 =
      axis === 0 ? [dir, 0, 0] : axis === 2 ? [0, 0, dir] : [dir * Math.cos(u), 0, Math.sin(u)];
    const p: Vec3 =
      axis === 0 ? [dir * 2.5, v, u]
      : axis === 2 ? [u, v, dir * 1.1]
      : [(dir > 0 ? WRAP.ahead : WRAP.behind) + ray[0] * 1.2, v, ray[2] * 1.2]; // prettier-ignore
    const walk = (d: number): Vec3 => [p[0] + ray[0] * d, p[1], p[2] + ray[2] * d];
    for (let i = 0; i < 24; i++) {
      const s = skin(...p);
      if (Math.abs(s) < 1e-4) break;
      const d = s / Math.max(0.2, (skin(...walk(0.002)) - s) / 0.002);
      p[0] -= ray[0] * d;
      p[2] -= ray[2] * d;
    }
    return [p, normalize(gradient(skin, p))];
  };
  const w = nu + 3;
  for (let j = -1; j <= nv + 1; j++)
    for (let i = -1; i <= nu + 1; i++) {
      const u = lerp(u0, u1, clamp(i, 0, nu) / nu);
      const v = lerp(v0, v1, clamp(j, 0, nv) / nv);
      const [p, g] = point(u, v);
      const rim = i < 0 || i > nu || j < 0 || j > nv;
      const l = rim ? -0.012 : lift;
      const n: Vec3 = [...g];
      // The way u grows along the panel.
      const t: Vec3 = axis === 0 ? [0, 0, 1] : axis === 2 ? [1, 0, 0] : [-dir * Math.sin(u), 0, Math.cos(u)];
      const slope =
        (flute && !rim ? flute * (i & 1 ? 1 : -1) : 0) +
        (i <= 0 || i >= nu ? (i <= 0 ? -1 : 1) * Math.sign(u1 - u0) * (rim ? 3 : 0.5) : 0);
      n[0] += t[0] * slope;
      n[2] += t[2] * slope;
      if (j <= 0 || j >= nv) n[1] += (j <= 0 ? -1 : 1) * (rim ? 3 : 0.5);
      m.positions.push(p[0] + g[0] * l, p[1] + g[1] * l, p[2] + g[2] * l);
      m.normals.push(...normalize(n));
      m.uvs.push(u, v);
    }
  for (let j = 0; j < nv + 2; j++)
    for (let i = 0; i < nu + 2; i++) {
      const a = j * w + i;
      const flip = (axis === 2 ? dir : -dir) * Math.sign(u1 - u0) > 0;
      if (flip) m.indices.push(a, a + 1, a + w + 1, a, a + w + 1, a + w);
      else m.indices.push(a, a + w + 1, a + 1, a, a + w, a + w + 1);
    }
  return m;
}

/** Point on the windshield: u across (-1..1), v from cowl to header. */
const screen = (u: number, v: number): Vec3 => {
  const bow = 0.018 * Math.sin(v * Math.PI);
  return [
    lerp(0.74 - 0.12 * u * u, 0.075 - 0.075 * u * u, v) + bow * 0.8,
    lerp(0.93 - 0.012 * u * u, 1.268 - 0.022 * u * u, v) + bow * 0.5,
    u * lerp(0.672, 0.568, v),
  ];
};

export function buildCarMesh(cell = 0.045): CarMesh {
  const out: CarMesh = { positions: [], normals: [], uvs: [], indices: [], part: [], owner: [] };
  const put = (m: MeshData, part: CarPart | ((c: Vec3, n: Vec3) => CarPart), owner: number | ((p: Vec3) => number) = -1, map?: Map3) => {
    const base = out.positions.length / 3;
    for (let i = 0; i < m.positions.length / 3; i++) {
      let p: Vec3 = [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]];
      let n: Vec3 = [m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]];
      if (map) {
        p = map(p, false);
        n = normalize(map(n, true));
      }
      out.positions.push(...p);
      out.normals.push(...n);
      out.uvs.push(m.uvs[i * 2] ?? p[0], m.uvs[i * 2 + 1] ?? p[2]);
      out.owner.push(typeof owner === "number" ? owner : owner(p));
    }
    for (let i = 0; i < m.indices.length; i += 3) {
      const t = [m.indices[i], m.indices[i + 1], m.indices[i + 2]].map((k) => k + base);
      out.indices.push(...t);
      if (typeof part === "string") out.part.push(part);
      else {
        const mean = (a: number[]) => [0, 1, 2].map((k) => t.reduce((s, q) => s + a[q * 3 + k], 0) / 3) as Vec3;
        out.part.push(part(mean(out.positions), mean(out.normals)));
      }
    }
  };
  /** The same piece on the left and the right. */
  const both = (f: (s: number) => void) => [-1, 1].forEach(f);

  // ── Shell ─────────────────────────────────────────────────────────────────
  const cut = (f: Field): Field => (x, y, z) => -f(x, y, z);
  const faces: Face[] = [
    { field: skin, part: "paint" },
    { field: under, part: "dark" },
    { field: cut(wells), part: "dark" },
    { field: cut(tub), part: "trim" },
    { field: cut(grille), part: "dark" },
    { field: cut(intake), part: "dark" },
    { field: cut(doorway), part: "paint" },
  ];
  // Carpet on the floor, vinyl above it, and no bare paint where the door gaps show in the cabin.
  const lining = (part: CarPart, edge = false) =>
    part === "trim" ? (c: Vec3, n: Vec3): CarPart => ((n[1] > 0.6 && c[1] < 0.6) || c[1] < 0.42 ? "carpet" : "trim")
    : edge ? (c: Vec3): CarPart => (Math.abs(c[2]) < 0.75 ? "dark" : "paint")
    : part; // prettier-ignore
  contour(faces, [-2.42, 0.08, -0.96], [2.38, 1.06, 0.96], cell).forEach((f, i) => put(f.mesh, lining(f.part, i === 6)));

  // The doors are the same solid, cut the other way, so the gaps are real.
  const doorOf = (p: Vec3) => (p[2] < 0 ? 7 : 8);
  const doors: Face[] = [
    { field: skin, part: "paint" },
    { field: cut(tub), part: "trim" },
    { field: (x) => x - DOOR.front + SHUT, part: "paint" },
    { field: (x) => DOOR.back + SHUT - x, part: "paint" },
    { field: (_, y) => DOOR.sill + SHUT - y, part: "paint" },
    { field: (_, __, z) => DOOR.inner + SHUT - Math.abs(z), part: "dark" },
  ];
  contour(doors, [-0.82, 0.14, -0.96], [0.68, 1.06, 0.96], cell).forEach((f, i) => put(f.mesh, lining(f.part, i > 1), doorOf));

  // ── Nose: flush lamps either side of a slim grille ────────────────────────
  put(block([2.115, 0.64, 0], [0.006, 0.006, 0.37]), "chrome");
  put(patch(1, 1, [-Math.PI / 2, 0.468, Math.PI / 2, 0.52], 60, 1, 0.012), "dark");
  both((s) => {
    put(patch(0, 1, [s * 0.375, 0.59, s * 0.717, 0.714], 26, 4, 0.0025), "dark");
    put(patch(0, 1, [s * 0.387, 0.602, s * 0.705, 0.702], 26, 4, 0.009, 0.1), "lamp");
    put(patch(1, 1, [s * 1.055, 0.602, s * 1.3, 0.694], 14, 3, 0.007, 0.1), "amber");
  });

  // ── Tail: wide lamps in three bands, plate, twin pipes ────────────────────
  put(patch(1, -1, [-Math.PI / 2, 0.465, Math.PI / 2, 0.517], 60, 1, 0.012), "dark");
  both((s) => {
    const z = (a: number, b: number): [number, number] => [s * a, s * b];
    const lampAt = (za: number, zb: number, y0: number, y1: number, part: CarPart, nu: number) => {
      const [a, b] = z(za, zb);
      put(patch(0, -1, [a, y0, b, y1], nu, 2, 0.01, 0.06), part);
    };
    put(patch(0, -1, [s * 0.345, 0.65, s * 0.782, 0.872], 28, 8, 0.003), "dark");
    lampAt(0.355, 0.772, 0.803, 0.863, "lens", 18);
    lampAt(0.355, 0.56, 0.735, 0.796, "lamp", 10);
    lampAt(0.568, 0.772, 0.735, 0.796, "amber", 10);
    lampAt(0.355, 0.772, 0.659, 0.728, "lens", 18);
    put(patch(2, s, [-2.12, 0.62, -2.0, 0.67], 6, 1, 0.004, 0.1), "lens");
    put(tube([[-1.7, 0.245, s * 0.52], [-2.12, 0.262, s * 0.54], [-2.262, 0.246, s * 0.54]], 0.029, 14), "chrome"); // prettier-ignore
    put(tube([[-2.1, 0.259, s * 0.54], [-2.26, 0.2458, s * 0.54]], 0.025, 12), "dark");
  });
  put(block([-2.262, 0.745, 0], [0.004, 0.076, 0.152], 0.003), "dial");

  // ── Flanks ────────────────────────────────────────────────────────────────
  both((s) => {
    const door = s < 0 ? 7 : 8;
    for (const [a, b] of [[-0.84, -0.748], [-0.732, 0.552], [0.568, 0.88]] as const)
      put(patch(2, s, [a, 0.468, b, 0.52], Math.ceil((b - a) / 0.14), 1, 0.012), "dark", a === -0.732 ? door : -1);
    const h = side(-0.52, 0.8);
    put(block([-0.52, 0.795, s * (h + 0.004)], [0.085, 0.021, 0.013], 0.008), "dark", door);
    // Belt moulding along the top of the door.
    put(block([-0.11, 0.924, s * 0.735], [0.61, 0.008, 0.012], 0.005), "dark", door);
    // Door mirrors.
    put(block([0.5, 0.955, s * 0.83], [0.05, 0.03, 0.05], 0.018), "paint", door);
    put(block([0.47, 0.995, s * 0.905], [0.052, 0.054, 0.088], 0.028), "paint", door);
    put(block([0.417, 0.995, s * 0.905], [0.003, 0.043, 0.075], 0.002), "chrome", door);
    // "5.0" on the front wing, drawn with strokes.
    const badge = side(0.78, 0.6) + 0.003;
    const stroke = (u: number, v: number, w: number, k: number) =>
      put(block([0.78 + (u - 0.045) * (s > 0 ? 1 : -1), 0.6 + v, s * badge], [w, k, 0.0025]), "chrome");
    const five: [number, number, number, number][] = [[0, 0.018, 0.012, 0.003], [-0.0095, 0.009, 0.0025, 0.009], [0, 0, 0.012, 0.003], [0.0095, -0.009, 0.0025, 0.009], [0, -0.018, 0.012, 0.003]]; // prettier-ignore
    const zero: [number, number, number, number][] = [[0.052, 0.018, 0.012, 0.003], [0.052, -0.018, 0.012, 0.003], [0.0425, 0, 0.0025, 0.018], [0.0615, 0, 0.0025, 0.018]]; // prettier-ignore
    for (const q of [...five, ...zero]) stroke(...q);
    stroke(0.026, -0.018, 0.003, 0.003);
  });

  // ── Windshield ────────────────────────────────────────────────────────────
  const along = <T,>(n: number, f: (t: number) => T): T[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  const inside = (p: Vec3, d: number): Vec3 => [p[0] - d, p[1] - d * 0.6, p[2] * (1 - d * 0.25)];
  // Up one pillar, round the corner, along the header and down the other side.
  const frame = (u: number, v: number, f: (p: Vec3) => Vec3 = (p) => p): Vec3[] => {
    const half = [
      ...along(9, (t): [number, number] => [-u, lerp(-0.02, v - 0.13, t)]),
      ...along(6, (t): [number, number] => {
        const [a, b, c] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
        return [-u * (a + b) - (u - 0.09) * c, (v - 0.13) * a + v * (b + c)];
      }).slice(1),
      ...along(6, (t): [number, number] => [lerp(-(u - 0.09), 0, t), v]).slice(1),
    ];
    const whole = [...half, ...half.slice(0, -1).reverse().map(([a, b]): [number, number] => [-a, b])];
    return whole.map(([a, b]) => f(screen(a, b)));
  };
  put(sweep(frame(1.015, 1.01), 0.027, 0.0185, 12), "paint");
  put(sweep(frame(0.99, 0.985, (p) => inside(p, 0.03)), 0.0235, 0.0165, 10), "trim");
  both((s) => {
    put(tube([screen(s * 0.7, -0.005), screen(s * 0.7 - 0.62, 0.075)], 0.006, 4), "dark");
  });
  put(sweep(along(14, (t) => screen(t * 2 - 1, 0.0)), 0.02, 0.012, 8), "dark");
  const eye = screen(0, 0.86);
  put(block([eye[0] - 0.075, eye[1] - 0.02, 0], [0.013, 0.032, 0.122], 0.011), "dark");
  put(block([eye[0] - 0.09, eye[1] - 0.02, 0], [0.002, 0.026, 0.114]), "chrome");
  put(tube([[eye[0] - 0.06, eye[1] - 0.01, 0], [eye[0] + 0.0, eye[1] + 0.03, 0]], 0.007, 5), "dark");
  const pane = empty();
  const [gu, gv] = [16, 8];
  for (let j = 0; j <= gv; j++)
    for (let i = 0; i <= gu; i++) {
      const [u, v] = [(i / gu) * 2 - 1, j / gv];
      pane.positions.push(...screen(u, v));
      pane.uvs.push(u, v);
      if (i < gu && j < gv) {
        const a = j * (gu + 1) + i;
        pane.indices.push(a, a + gu + 2, a + 1, a, a + gu + 1, a + gu + 2);
      }
    }
  pane.normals = computeNormals(pane.positions, pane.indices);
  put(pane, "glass");

  // ── Cabin ─────────────────────────────────────────────────────────────────
  // Dash: padded top, hood over the instruments, centre stack, glovebox.
  put(block([0.5, 0.888, 0], [0.19, 0.045, 0.682], 0.03, 0.05), "trim");
  put(block([0.475, 0.75, 0], [0.12, 0.115, 0.682], 0.03, -0.12), "trim");
  put(block([0.355, 0.945, -0.375], [0.125, 0.022, 0.21], 0.018, 0.06), "trim");
  both((s) => put(block([0.35, 0.89, -0.375 + s * 0.198], [0.115, 0.06, 0.013], 0.01, 0.06), "trim"));
  put(block([0.33, 0.873, -0.375], [0.06, 0.066, 0.19], 0.004, DIALS.tilt), "dark");
  put(block([0.34, 0.7, 0], [0.075, 0.21, 0.135], 0.025, -0.2), "trim");
  put(block([0.266, 0.73, 0], [0.012, 0.034, 0.105], 0.004, -0.2), "dark");
  put(block([0.279, 0.645, 0], [0.012, 0.03, 0.105], 0.004, -0.2), "dark");
  for (const z of [-0.62, -0.075, 0.075, 0.6]) {
    put(block([0.313, 0.855, z], [0.008, 0.03, 0.058], 0.004), "dark");
    for (const k of [-1, 0, 1]) put(block([0.303, 0.855 + k * 0.017, z], [0.004, 0.0022, 0.054]), "trim");
  }
  put(block([0.351, 0.745, 0.4], [0.006, 0.07, 0.19], 0.004, -0.12), "trim");
  put(block([0.342, 0.79, 0.4], [0.006, 0.006, 0.03], 0.002, -0.12), "chrome");
  // Two large dials and two small, with real needles.
  const face: Map3 = (p, dir) => {
    const [c, s] = [Math.cos(DIALS.tilt), Math.sin(DIALS.tilt)];
    const q: Vec3 = [-p[1] * c - p[0] * s, -p[1] * s + p[0] * c, p[2]];
    return dir ? q : [DIALS.x + 0.0045 + q[0], DIALS.y + q[1], q[2]];
  };
  const dial = (z: number, r: number, ticks: number, y = 0) => {
    const shift: Map3 = (p, dir) => face(dir ? p : [p[0] + y, p[1], p[2] + z], dir);
    put(lathe([[r * 1.08, 0], [r * 1.08, 0.004], [r * 1.02, 0.0045], [r, 0.001], [0.001, 0.001]], [0, 0, 0], 26), (c) => // prettier-ignore
      Math.hypot(c[1] - DIALS.y - y, c[2] - z) > r ? "chrome" : "dark", -1, shift);
    for (let i = 0; i <= ticks; i++) {
      const a = -2.3 + (4.6 * i) / ticks;
      const long = i % 2 === 0 ? 0.13 : 0.07;
      const m = block([0, 0.0022, 0], [r * long, 0.0004, r * 0.018]);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      put(m, "dial", -1, (p, dir) => {
        const u = p[0] + (dir ? 0 : r * (0.92 - long));
        return shift([u * c - p[2] * s, p[1], u * s + p[2] * c], dir);
      });
    }
  };
  dial(DIALS.tach, DIALS.radius, 14);
  dial(DIALS.speed, DIALS.radius, 16);
  dial(-0.525, 0.02, 4, 0.028);
  dial(-0.225, 0.02, 4, 0.028);
  [DIALS.tach, DIALS.speed].forEach((z, i) =>
    put(block([DIALS.radius * 0.36, 0.0045, 0], [DIALS.radius * 0.5, 0.0006, 0.0011]), "amber", 5 + i, (p, dir) =>
      face(dir ? p : [p[0], p[1], p[2] + z], dir),
    ),
  );
  // Console, shifter, handbrake.
  put(block([-0.2, 0.45, 0], [0.5, 0.115, 0.105], 0.025), "trim");
  put(block([-0.47, 0.585, 0], [0.17, 0.035, 0.09], 0.025), "seat");
  put(block([0.05, 0.567, 0], [0.09, 0.006, 0.065], 0.004), "dark");
  put(tube([[0.05, 0.56, 0], [0.02, 0.7, 0]], 0.0065, 8), "chrome");
  put(lathe([[0.008, -0.03], [0.021, -0.012], [0.025, 0.004], [0.019, 0.02], [0.001, 0.027]], [0.016, 0.72, 0], 14), "dark"); // prettier-ignore
  put(tube([[-0.12, 0.575, 0.06], [-0.27, 0.62, 0.06]], 0.011, 8), "dark");
  // Seats.
  const seat = (z: number) => {
    const back = 0.3;
    const up = (d: number, t: number): [number, number] => [
      -0.6 - d * Math.sin(back) + t * Math.cos(back),
      0.5 + d * Math.cos(back) + t * Math.sin(back),
    ];
    const b = (d: number, t: number, dz: number, h: Vec3, r: number, part: CarPart = "seat") => {
      const [x, y] = up(d, t);
      put(block([x, y, z + dz], h, r, back), part);
    };
    put(block([-0.36, 0.4, z], [0.24, 0.06, 0.2], 0.02), "carpet");
    put(block([-0.35, 0.49, z], [0.27, 0.055, 0.16], 0.03, 0.1), "seat");
    put(block([-0.2, 0.505, z], [0.13, 0.05, 0.155], 0.035, 0.18), "seat");
    both((s) => {
      put(block([-0.34, 0.505, z + s * 0.2], [0.27, 0.075, 0.052], 0.04, 0.1), "seat");
      b(0.27, 0.035, s * 0.195, [0.075, 0.24, 0.05], 0.04);
    });
    b(0.16, 0.012, 0, [0.055, 0.125, 0.155], 0.035);
    b(0.4, 0.005, 0, [0.05, 0.12, 0.155], 0.035);
    b(0.54, -0.005, 0, [0.045, 0.05, 0.19], 0.035);
    b(0.29, -0.045, 0, [0.03, 0.29, 0.21], 0.025, "trim");
    b(0.68, 0.0, 0, [0.042, 0.07, 0.125], 0.034);
    both((s) => b(0.6, 0, s * 0.05, [0.005, 0.04, 0.005], 0, "chrome"));
  };
  seat(-0.36);
  seat(0.36);
  both((s) => {
    put(block([-0.92, 0.55, s * 0.3], [0.17, 0.07, 0.265], 0.04, 0.12), "seat");
    put(block([-1.075, 0.74, s * 0.3], [0.055, 0.19, 0.265], 0.035, 0.22), "seat");
  });
  put(block([-0.93, 0.53, 0], [0.16, 0.06, 0.05], 0.03, 0.12), "trim");
  // Folded top under its boot.
  put(block([-1.265, 0.965, 0], [0.165, 0.06, 0.655], 0.05), "boot");
  // Door cards.
  both((s) => {
    const door = s < 0 ? 7 : 8;
    put(block([0.0, 0.735, s * 0.684], [0.44, 0.075, 0.012], 0.01), "seat", door);
    put(block([-0.06, 0.632, s * 0.655], [0.33, 0.026, 0.045], 0.02), "trim", door);
    put(block([0.27, 0.77, s * 0.664], [0.05, 0.012, 0.008], 0.004), "chrome", door);
    put(block([0.02, 0.47, s * 0.683], [0.48, 0.09, 0.012], 0.01), "carpet", door);
  });

  // ── Steering wheel: the 1990-on wheel with the airbag pad ─────────────────
  const { hub, tilt } = STEERING;
  const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
  // Wheel plane: local x up the wheel, y along the column towards the driver, z right.
  const wheelMap: Map3 = (p, dir) => {
    const q: Vec3 = [-p[1] * ct + p[0] * st, p[1] * st + p[0] * ct, p[2]];
    return dir ? q : [hub[0] + q[0], hub[1] + q[1], hub[2] + q[2]];
  };
  const rim = Array.from({ length: 36 }, (_, i): Vec3 => {
    const a = (i / 36) * Math.PI * 2;
    return [Math.cos(a) * 0.187, 0, Math.sin(a) * 0.187];
  });
  put(tube(rim, 0.0155, 9, true), "trim", 4, wheelMap);
  put(block([-0.012, 0.012, 0], [0.066, 0.03, 0.1], 0.024), "trim", 4, wheelMap);
  both((s) => {
    put(block([0.004, -0.004, s * 0.132], [0.026, 0.012, 0.052], 0.01), "trim", 4, wheelMap);
    put(block([-0.105, -0.004, s * 0.082], [0.062, 0.01, 0.018], 0.009, 0, s * 0.45), "trim", 4, wheelMap);
  });
  put(tube([[hub[0] + 0.01, hub[1] - 0.005, hub[2]], [hub[0] + 0.24, hub[1] - 0.11, hub[2]]], 0.034, 10), "trim"); // prettier-ignore
  both((s) => put(tube([[hub[0] + 0.07, hub[1] - 0.03, hub[2]], [hub[0] + 0.05, hub[1] + 0.0, hub[2] + s * 0.16]], 0.006, 6), "dark")); // prettier-ignore

  // ── Wheels: 225/55 on five-spoke alloys ───────────────────────────────────
  const { radius: R, width } = WHEEL;
  const hw = width / 2;
  const rr = 0.212;
  const tyre = lathe([
    [rr * 0.97, -hw * 0.82], [rr * 1.07, -hw * 0.96], [R * 0.84, -hw], [R * 0.94, -hw * 0.95], [R * 0.988, -hw * 0.84], [R, -hw * 0.66],
    [R, hw * 0.66], [R * 0.988, hw * 0.84], [R * 0.94, hw * 0.95], [R * 0.84, hw], [rr * 1.07, hw * 0.96], [rr * 0.97, hw * 0.82],
  ], [0, 0, 0], 40); // prettier-ignore
  const barrel = lathe([
    [rr * 0.9, -hw * 0.8], [rr * 1.0, hw * 0.82], [rr * 1.02, hw * 0.88], [rr * 1.0, hw * 0.92], [rr * 0.94, hw * 0.88], [rr * 0.9, hw * 0.55], [rr * 0.85, 0], [rr * 0.86, -hw * 0.7],
  ], [0, 0, 0], 40); // prettier-ignore
  const cap = lathe([[0.056, 0.02], [0.056, 0.07], [0.05, 0.079], [0.034, 0.082], [0.031, 0.077], [0.001, 0.079]], [0, 0, 0], 20); // prettier-ignore
  const disc = lathe([[0.001, -0.02], [0.138, -0.02], [0.138, 0.004], [0.001, 0.004]], [0, 0, 0], 28);
  disc.normals = computeNormals(disc.positions, disc.indices);
  const spoke = block([0.123, 0.066, 0], [0.083, 0.017, 0.036], 0.009);
  for (let w = 0; w < 4; w++) {
    const s = w & 1 ? 1 : -1;
    const o: Vec3 = [w < 2 ? WHEEL.frontX : WHEEL.rearX, R, s * WHEEL.track];
    const place: Map3 = (p, dir) =>
      dir ? [p[0], -p[2] * s, p[1] * s] : [o[0] + p[0], o[1] - p[2] * s, o[2] + p[1] * s];
    put(tyre, "rubber", w, place);
    put(barrel, "alloy", w, place);
    put(cap, "alloy", w, place);
    put(disc, (c) => (Math.hypot(c[0] - o[0], c[1] - o[1]) > 0.09 ? "chrome" : "dark"), w, place);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.31;
      const [c, sn] = [Math.cos(a), Math.sin(a)];
      put(spoke, "alloy", w, (p, dir) => {
        // Spokes flare into the rim and dish towards the hub.
        const t = dir ? 0 : clamp((p[0] - 0.04) / 0.166, 0, 1);
        const wide = dir ? 1 : 0.92 + 0.42 * t * t;
        const y = p[1] + (dir ? 0 : 0.016 * t * t);
        const z = p[2] * wide;
        return place([p[0] * c - z * sn, y, p[0] * sn + z * c], dir);
      });
    }
  }
  return out;
}
