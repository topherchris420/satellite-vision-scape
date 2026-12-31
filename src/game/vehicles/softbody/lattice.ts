/**
 * Soft-body lattice. A body is nothing but point masses joined by beams: there is
 * no rigid body underneath deciding where it goes. Beams are solved as compliant
 * constraints (XPBD) at about a kilohertz, so their stiffness is a real spring rate
 * in N/m and does not depend on the step. Past its yield strain a beam flows and
 * keeps the new length; past its limit it breaks. A dent is simply what is left.
 * No clock and no random number: the same pushes always leave the same dent.
 */
export interface Beam {
  a: number;
  b: number;
  /** N/m. */
  stiffness: number;
  /** Strain at which the metal starts to flow. */
  yield: number;
  /** Strain (against the original length) at which it parts. */
  limit: number;
  /** Fraction of along-beam relative velocity removed per millisecond. */
  damping: number;
}

export class Lattice {
  readonly count: number;
  readonly x: Float64Array;
  readonly rest: Float64Array;
  readonly prev: Float64Array;
  readonly v: Float64Array;
  readonly f: Float64Array;
  readonly w: Float64Array;
  readonly mass: Float64Array;
  /** Accumulated plastic flow near each node, 0 to about 1. */
  readonly damage: Float64Array;
  readonly length: Float64Array;
  readonly length0: Float64Array;
  readonly broken: Uint8Array;
  /** Energy dissipated by plastic flow since the last read, in joules. */
  crushed = 0;
  /** Row-major best-fit rotation from rest space to the world. */
  readonly rot = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  readonly centre = new Float64Array(3);
  readonly restCentre = new Float64Array(3);
  readonly totalMass: number;
  private q = new Float64Array([0, 0, 0, 1]);
  private readonly moment = new Float64Array(9);
  private flip = false;

  constructor(
    rest: ArrayLike<number>,
    mass: ArrayLike<number>,
    readonly beams: Beam[],
  ) {
    this.count = rest.length / 3;
    this.rest = Float64Array.from(rest);
    this.x = this.rest.slice();
    this.prev = this.rest.slice();
    this.v = new Float64Array(rest.length);
    this.f = new Float64Array(rest.length);
    this.mass = Float64Array.from(mass);
    this.w = this.mass.map((m) => 1 / m);
    this.damage = new Float64Array(this.count);
    this.length0 = Float64Array.from(beams, (b) => {
      const o = b.a * 3;
      const p = b.b * 3;
      const x = rest[p] - rest[o],
        y = rest[p + 1] - rest[o + 1],
        z = rest[p + 2] - rest[o + 2];
      return Math.sqrt(x * x + y * y + z * z);
    });
    this.length = this.length0.slice();
    this.broken = new Uint8Array(beams.length);
    let m = 0;
    for (let i = 0; i < this.count; i++) {
      m += this.mass[i];
      for (let k = 0; k < 3; k++) this.restCentre[k] += this.rest[i * 3 + k] * this.mass[i];
    }
    for (let k = 0; k < 3; k++) this.restCentre[k] /= m;
    this.totalMass = m;
  }

  /** Places the undamaged body: its rest-space origin at a point, turned by a row-major rotation. */
  place(px: number, py: number, pz: number, r: ArrayLike<number>): void {
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      const [a, b, c] = [this.rest[o], this.rest[o + 1], this.rest[o + 2]];
      this.x[o] = px + r[0] * a + r[1] * b + r[2] * c;
      this.x[o + 1] = py + r[3] * a + r[4] * b + r[5] * c;
      this.x[o + 2] = pz + r[6] * a + r[7] * b + r[8] * c;
    }
    this.prev.set(this.x);
    this.v.fill(0);
    this.f.fill(0);
    this.damage.fill(0);
    this.broken.fill(0);
    this.length.set(this.length0);
    this.flip = false;
    // Start from the heading alone; the fit finds the rest.
    const half = Math.atan2(-r[6], r[0]) / 2;
    this.q.set([0, Math.sin(half), 0, Math.cos(half)]);
    this.fit(40);
  }

  /** Velocities and predicted positions from accumulated forces. */
  integrate(h: number, gravity = 9.81): void {
    const { x, prev, v, f, w } = this;
    prev.set(x);
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      const k = h * w[i];
      v[o] += f[o] * k;
      v[o + 1] += f[o + 1] * k - gravity * h;
      v[o + 2] += f[o + 2] * k;
      x[o] += v[o] * h;
      x[o + 1] += v[o + 1] * h;
      x[o + 2] += v[o + 2] * h;
    }
    f.fill(0);
  }

  solveBeams(h: number, alternating = true): void {
    const { x, w, beams, broken, length, length0, damage } = this;
    const n = beams.length;
    const inv = 1 / (h * h);
    // Switching order shares the impact load fairly. A nearly
    // stationary folded structure may have incompatible rest lengths.
    // Keep the same order there to converge to one loaded equilibrium.
    if (alternating) this.flip = !this.flip;
    for (let k = 0; k < n; k++) {
      // Alternate the sweep so no end of the car is systematically solved first.
      const i = this.flip ? k : n - 1 - k;
      if (broken[i]) continue;
      const b = beams[i];
      if (w[b.a] + w[b.b] === 0) continue;
      const p = b.a * 3;
      const q = b.b * 3;
      const dx = x[q] - x[p];
      const dy = x[q + 1] - x[p + 1];
      const dz = x[q + 2] - x[p + 2];
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      const L = length[i];
      const c = l - L;
      const alpha = inv / b.stiffness;
      const s = c / (w[b.a] + w[b.b] + alpha) / l;
      const wa = w[b.a] * s;
      const wb = w[b.b] * s;
      x[p] += dx * wa;
      x[p + 1] += dy * wa;
      x[p + 2] += dz * wa;
      x[q] -= dx * wb;
      x[q + 1] -= dy * wb;
      x[q + 2] -= dz * wb;
      // What the beam really carries is its elastic part: force / stiffness.
      const elastic = (s * l * inv) / b.stiffness;
      const over = Math.abs(elastic) - b.yield * L;
      if (over > 0) {
        const flow = Math.sign(elastic) * over * 0.8;
        // Metal can fold a long way but not through itself.
        const next = Math.min(length0[i] * 1.6, Math.max(length0[i] * 0.32, L + flow));
        const moved = Math.abs(next - L);
        length[i] = next;
        this.crushed += moved * b.yield * L * b.stiffness;
        const d = (moved / length0[i]) * 0.75;
        damage[b.a] = Math.min(1, damage[b.a] + d);
        damage[b.b] = Math.min(1, damage[b.b] + d);
      }
      if (l - length0[i] > b.limit * length0[i]) broken[i] = 1;
    }
  }

  /** Velocities from corrected positions, then damping along each beam. */
  finish(h: number): void {
    const { x, prev, v, w, beams, broken } = this;
    const inv = 1 / h;
    for (let i = 0; i < x.length; i++) v[i] = (x[i] - prev[i]) * inv;
    for (let i = 0; i < beams.length; i++) {
      if (broken[i]) continue;
      const b = beams[i];
      // Two fixed nodes have nothing to share out.
      if (w[b.a] + w[b.b] === 0) continue;
      const p = b.a * 3;
      const q = b.b * 3;
      const dx = x[q] - x[p];
      const dy = x[q + 1] - x[p + 1];
      const dz = x[q + 2] - x[p + 2];
      const l2 = dx * dx + dy * dy + dz * dz || 1e-9;
      const rel = (v[q] - v[p]) * dx + (v[q + 1] - v[p + 1]) * dy + (v[q + 2] - v[p + 2]) * dz;
      const s = (rel / l2) * Math.min(0.9, b.damping * h * 1000) * (1 / (w[b.a] + w[b.b]));
      const wa = w[b.a] * s;
      const wb = w[b.b] * s;
      v[p] += dx * wa;
      v[p + 1] += dy * wa;
      v[p + 2] += dz * wa;
      v[q] -= dx * wb;
      v[q + 1] -= dy * wb;
      v[q + 2] -= dz * wb;
    }
  }

  /** Mass centre and best rigid rotation (Müller's quaternion extraction). */
  fit(iterations = 6): void {
    const { x, rest, mass, restCentre: rc, centre: c, rot } = this;
    c.fill(0);
    for (let i = 0; i < this.count; i++) for (let k = 0; k < 3; k++) c[k] += x[i * 3 + k] * mass[i];
    for (let k = 0; k < 3; k++) c[k] /= this.totalMass;
    const A = this.moment.fill(0); // columns are the images of the rest axes
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      for (let col = 0; col < 3; col++) {
        const r = (rest[o + col] - rc[col]) * mass[i];
        for (let row = 0; row < 3; row++) A[col * 3 + row] += (x[o + row] - c[row]) * r;
      }
    }
    const q = this.q;
    for (let it = 0; it < iterations; it++) {
      toMatrix(q, rot);
      let ox = 0;
      let oy = 0;
      let oz = 0;
      let d = 0;
      for (let col = 0; col < 3; col++) {
        const rx = rot[col];
        const ry = rot[3 + col];
        const rz = rot[6 + col];
        const ax = A[col * 3];
        const ay = A[col * 3 + 1];
        const az = A[col * 3 + 2];
        ox += ry * az - rz * ay;
        oy += rz * ax - rx * az;
        oz += rx * ay - ry * ax;
        d += rx * ax + ry * ay + rz * az;
      }
      const s = 1 / (Math.abs(d) + 1e-9);
      const ang = Math.hypot(ox, oy, oz) * s;
      if (ang < 1e-9) break;
      const k = Math.sin(ang / 2) / (ang / s);
      const [dx, dy, dz, dw] = [ox * k, oy * k, oz * k, Math.cos(ang / 2)];
      const [qx, qy, qz, qw] = q;
      q[0] = dw * qx + dx * qw + dy * qz - dz * qy;
      q[1] = dw * qy - dx * qz + dy * qw + dz * qx;
      q[2] = dw * qz + dx * qy - dy * qx + dz * qw;
      q[3] = dw * qw - dx * qx - dy * qy - dz * qz;
      const l = 1 / Math.hypot(q[0], q[1], q[2], q[3]);
      for (let i = 0; i < 4; i++) q[i] *= l;
    }
    toMatrix(q, rot);
  }

  /** Rest-space direction to world space. */
  turn(x: number, y: number, z: number, out: Float64Array | number[], o = 0): void {
    const r = this.rot;
    out[o] = r[0] * x + r[1] * y + r[2] * z;
    out[o + 1] = r[3] * x + r[4] * y + r[5] * z;
    out[o + 2] = r[6] * x + r[7] * y + r[8] * z;
  }

  kineticEnergy(): number {
    let e = 0;
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      e += 0.5 * this.mass[i] * (this.v[o] ** 2 + this.v[o + 1] ** 2 + this.v[o + 2] ** 2);
    }
    return e;
  }
}

function toMatrix(q: Float64Array, m: Float64Array): void {
  const [x, y, z, w] = q;
  m[0] = 1 - 2 * (y * y + z * z);
  m[1] = 2 * (x * y - z * w);
  m[2] = 2 * (x * z + y * w);
  m[3] = 2 * (x * y + z * w);
  m[4] = 1 - 2 * (x * x + z * z);
  m[5] = 2 * (y * z - x * w);
  m[6] = 2 * (x * z - y * w);
  m[7] = 2 * (y * z + x * w);
  m[8] = 1 - 2 * (x * x + y * y);
}

/**
 * A point carried by the lattice: a weighted mix of nearby nodes plus an offset that
 * turns with the body. Skin vertices and collision probes are both anchors, so what
 * you see is what collides.
 */
export interface Anchors {
  count: number;
  per: number;
  node: Uint16Array;
  weight: Float32Array;
  offset: Float32Array;
}

export function anchor(
  points: ArrayLike<number>,
  lattice: Lattice,
  usable: number[],
  per = 5,
): Anchors {
  const count = points.length / 3;
  const node = new Uint16Array(count * per);
  const weight = new Float32Array(count * per);
  const offset = new Float32Array(count * 3);
  const { rest } = lattice;
  const near = new Int32Array(per + 1);
  const far = new Float64Array(per + 1);
  for (let i = 0; i < count; i++) {
    far.fill(Infinity);
    for (const n of usable) {
      const dx = points[i * 3] - rest[n * 3];
      const dy = points[i * 3 + 1] - rest[n * 3 + 1];
      const dz = points[i * 3 + 2] - rest[n * 3 + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d >= far[per]) continue;
      let k = per;
      for (; k > 0 && far[k - 1] > d; k--) {
        far[k] = far[k - 1];
        near[k] = near[k - 1];
      }
      far[k] = d;
      near[k] = n;
    }
    // Weights fall to zero at the first node left out, so the skin has no seams.
    const reach = far[per] * 1.001;
    let sum = 0;
    for (let k = 0; k < per; k++) {
      const w = Math.max(0, 1 - far[k] / reach) ** 2 / (far[k] * far[k] + 0.004);
      node[i * per + k] = near[k];
      weight[i * per + k] = w;
      sum += w;
    }
    for (let k = 0; k < per; k++) weight[i * per + k] /= sum;
    for (let a = 0; a < 3; a++) {
      let m = 0;
      for (let k = 0; k < per; k++) m += weight[i * per + k] * rest[node[i * per + k] * 3 + a];
      offset[i * 3 + a] = points[i * 3 + a] - m;
    }
  }
  return { count, per, node, weight, offset };
}

export function anchorPosition(
  a: Anchors,
  l: Lattice,
  i: number,
  out: Float64Array | Float32Array,
  o: number,
): void {
  const { x, rot: r } = l;
  let px = 0;
  let py = 0;
  let pz = 0;
  for (let k = i * a.per, e = k + a.per; k < e; k++) {
    const w = a.weight[k];
    const n = a.node[k] * 3;
    px += w * x[n];
    py += w * x[n + 1];
    pz += w * x[n + 2];
  }
  const u = a.offset[i * 3];
  const v = a.offset[i * 3 + 1];
  const t = a.offset[i * 3 + 2];
  out[o] = px + r[0] * u + r[1] * v + r[2] * t;
  out[o + 1] = py + r[3] * u + r[4] * v + r[5] * t;
  out[o + 2] = pz + r[6] * u + r[7] * v + r[8] * t;
}
