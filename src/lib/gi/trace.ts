import { GI_BOX, GI_CYLINDER, GI_PRIMITIVE_STRIDE as S, GI_SPHERE, type GiScene } from "./scene";

const FAR = 1e9;
const LEAF = 2;

/**
 * Ray casting against the site's proxies. Primitives are intersected
 * analytically, found through a small bounding volume hierarchy; the ground is
 * marched as a height field. The last hit is left in the public fields, so a
 * query allocates nothing.
 */
export class GiTracer {
  /** Distance, normal and primitive index (-1 for the ground) of the last hit. */
  t = 0;
  nx = 0;
  ny = 1;
  nz = 0;
  primitive = -1;

  private readonly bounds: Float32Array;
  /** Per node: left child, or ~first; right child, or count. */
  private readonly links: Int32Array;
  private readonly order: Int32Array;
  private readonly stack = new Int32Array(64);
  private nodes = 0;

  constructor(
    private readonly scene: GiScene,
    private readonly spacing: number,
  ) {
    const n = scene.kinds.length;
    this.order = Int32Array.from({ length: n }, (_, i) => i);
    this.bounds = new Float32Array(Math.max(1, 2 * n) * 6);
    this.links = new Int32Array(Math.max(1, 2 * n) * 2);
    const boxes = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) primitiveBounds(scene, i, boxes);
    if (n > 0) this.build(boxes, 0, n);
  }

  private build(boxes: Float32Array, first: number, count: number): number {
    const node = this.nodes++;
    const b = this.bounds;
    const o = node * 6;
    for (let k = 0; k < 3; k++) {
      b[o + k] = Infinity;
      b[o + 3 + k] = -Infinity;
    }
    for (let i = first; i < first + count; i++) {
      const p = this.order[i] * 6;
      for (let k = 0; k < 3; k++) {
        b[o + k] = Math.min(b[o + k], boxes[p + k]);
        b[o + 3 + k] = Math.max(b[o + 3 + k], boxes[p + 3 + k]);
      }
    }
    if (count <= LEAF) {
      this.links[node * 2] = ~first;
      this.links[node * 2 + 1] = count;
      return node;
    }
    // The site is flat, so the longer horizontal axis is always the one to split.
    const axis = b[o + 3] - b[o] > b[o + 5] - b[o + 2] ? 0 : 2;
    const slice = Array.from(this.order.subarray(first, first + count));
    slice.sort(
      (p, q) => boxes[p * 6 + axis] + boxes[p * 6 + axis + 3] - boxes[q * 6 + axis] - boxes[q * 6 + axis + 3] || p - q,
    );
    this.order.set(slice, first);
    const half = count >> 1;
    const left = this.build(boxes, first, half);
    const right = this.build(boxes, first + half, count - half);
    this.links[node * 2] = left;
    this.links[node * 2 + 1] = right;
    return node;
  }

  /** Nearest structure or ground along a ray. Returns false for open sky. */
  cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): boolean {
    this.t = FAR;
    this.primitive = -1;
    this.structures(ox, oy, oz, dx, dy, dz, false);
    if (dy < 0.12) this.groundHit(ox, oy, oz, dx, dy, dz);
    return this.t < FAR;
  }

  /** Whether any structure stands between a point and a light `reach` away. */
  blocked(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number): boolean {
    this.t = reach;
    this.primitive = -1;
    return this.structures(ox, oy, oz, dx, dy, dz, true);
  }

  /** Whether a point is inside any structure. */
  inside(x: number, y: number, z: number): boolean {
    const { kinds, primitives: p } = this.scene;
    for (let i = 0; i < kinds.length; i++) {
      const o = i * S;
      const rx = x - p[o];
      const rz = z - p[o + 2];
      if (kinds[i] === GI_SPHERE) {
        const ry = y - p[o + 4];
        if (rx * rx + ry * ry + rz * rz < p[o + 3] * p[o + 3]) return true;
        continue;
      }
      if (y < p[o + 1] || y > p[o + 4]) continue;
      if (kinds[i] === GI_CYLINDER) {
        if (rx * rx + rz * rz < p[o + 3] * p[o + 3]) return true;
      } else {
        const c = p[o + 6];
        const s = p[o + 7];
        if (Math.abs(rx * c - rz * s) < p[o + 3] && Math.abs(rx * s + rz * c) < p[o + 5]) return true;
      }
    }
    return false;
  }

  private structures(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    any: boolean,
  ): boolean {
    if (this.nodes === 0) return false;
    const b = this.bounds;
    const ix = 1 / (Math.abs(dx) < 1e-7 ? 1e-7 : dx);
    const iy = 1 / (Math.abs(dy) < 1e-7 ? 1e-7 : dy);
    const iz = 1 / (Math.abs(dz) < 1e-7 ? 1e-7 : dz);
    let top = 0;
    this.stack[top++] = 0;
    let found = false;
    while (top > 0) {
      const node = this.stack[--top];
      const o = node * 6;
      const x0 = (b[o] - ox) * ix;
      const x1 = (b[o + 3] - ox) * ix;
      const y0 = (b[o + 1] - oy) * iy;
      const y1 = (b[o + 4] - oy) * iy;
      const z0 = (b[o + 2] - oz) * iz;
      const z1 = (b[o + 5] - oz) * iz;
      const enter = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      const leave = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), this.t);
      if (enter > leave) continue;
      const a = this.links[node * 2];
      const c = this.links[node * 2 + 1];
      if (a >= 0) {
        this.stack[top++] = a;
        this.stack[top++] = c;
        continue;
      }
      for (let k = 0; k < c; k++) {
        if (this.hit(this.order[~a + k], ox, oy, oz, dx, dy, dz)) {
          if (any) return true;
          found = true;
        }
      }
    }
    return found;
  }

  private hit(i: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): boolean {
    const p = this.scene.primitives;
    const o = i * S;
    const kind = this.scene.kinds[i];
    const rx = ox - p[o];
    const rz = oz - p[o + 2];
    if (kind === GI_SPHERE) {
      const r = p[o + 3];
      const ry = oy - p[o + 4];
      const half = rx * dx + ry * dy + rz * dz;
      const c = rx * rx + ry * ry + rz * rz - r * r;
      const d = half * half - c;
      if (d <= 0) return false;
      const t = -half - Math.sqrt(d);
      if (t <= 1e-3 || t >= this.t) return false;
      this.t = t;
      this.nx = (rx + dx * t) / r;
      this.ny = (ry + dy * t) / r;
      this.nz = (rz + dz * t) / r;
      this.primitive = i;
      return true;
    }
    const y0 = p[o + 1];
    const y1 = p[o + 4];
    if (kind === GI_CYLINDER) {
      const r = p[o + 3];
      const a = dx * dx + dz * dz;
      const half = rx * dx + rz * dz;
      const c = rx * rx + rz * rz - r * r;
      const d = half * half - a * c;
      if (a > 1e-9 && d > 0) {
        const t = (-half - Math.sqrt(d)) / a;
        const y = oy + dy * t;
        if (t > 1e-3 && t < this.t && y > y0 && y < y1) {
          this.t = t;
          this.nx = (rx + dx * t) / r;
          this.ny = 0;
          this.nz = (rz + dz * t) / r;
          this.primitive = i;
          return true;
        }
      }
      if (dy < -1e-6 && oy > y1) {
        const t = (y1 - oy) / dy;
        const hx = rx + dx * t;
        const hz = rz + dz * t;
        if (t < this.t && hx * hx + hz * hz < r * r) {
          this.t = t;
          this.nx = this.nz = 0;
          this.ny = 1;
          this.primitive = i;
          return true;
        }
      }
      return false;
    }
    // Box: slabs in its own frame.
    const c = p[o + 6];
    const s = p[o + 7];
    const lx = rx * c - rz * s;
    const lz = rx * s + rz * c;
    const ux = dx * c - dz * s;
    const uz = dx * s + dz * c;
    const ix = 1 / (Math.abs(ux) < 1e-7 ? 1e-7 : ux);
    const iy = 1 / (Math.abs(dy) < 1e-7 ? 1e-7 : dy);
    const iz = 1 / (Math.abs(uz) < 1e-7 ? 1e-7 : uz);
    const tx = -lx * ix - Math.abs(p[o + 3] * ix);
    const ty = ((y0 + y1) / 2 - oy) * iy - Math.abs(((y1 - y0) / 2) * iy);
    const tz = -lz * iz - Math.abs(p[o + 5] * iz);
    const enter = Math.max(tx, ty, tz);
    const leave = Math.min(
      -lx * ix + Math.abs(p[o + 3] * ix),
      ((y0 + y1) / 2 - oy) * iy + Math.abs(((y1 - y0) / 2) * iy),
      -lz * iz + Math.abs(p[o + 5] * iz),
    );
    if (enter > leave || enter <= 1e-3 || enter >= this.t) return false;
    this.t = enter;
    this.primitive = i;
    if (enter === ty) {
      this.nx = this.nz = 0;
      this.ny = dy > 0 ? -1 : 1;
    } else {
      const ax = enter === tx ? (ux > 0 ? -1 : 1) : 0;
      const az = enter === tx ? 0 : uz > 0 ? -1 : 1;
      this.nx = ax * c + az * s;
      this.ny = 0;
      this.nz = -ax * s + az * c;
    }
    return true;
  }

  /** Height of the ground, held level beyond the edge of the volume. */
  groundAt(x: number, z: number): number {
    const { grid, ground } = this.scene;
    const fx = Math.min(grid.nx - 1.001, Math.max(0, (x - grid.minX) / this.spacing));
    const fz = Math.min(grid.nz - 1.001, Math.max(0, (z - grid.minZ) / this.spacing));
    const i = fx | 0;
    const j = fz | 0;
    const u = fx - i;
    const v = fz - j;
    const k = j * grid.nx + i;
    return (
      (ground[k] * (1 - u) + ground[k + 1] * u) * (1 - v) +
      (ground[k + grid.nx] * (1 - u) + ground[k + grid.nx + 1] * u) * v
    );
  }

  private groundHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): void {
    const reach = Math.min(this.t, 900);
    let t = 0;
    let above = oy - this.groundAt(ox, oz);
    for (let i = 0; i < 40 && t < reach; i++) {
      // The site's ground rises by less than one in four, which bounds how
      // soon a ray at this height can meet it.
      const step = Math.max(0.6, above / (0.25 - Math.min(dy, 0) + 1e-3));
      const next = t + step;
      const h = oy + dy * next - this.groundAt(ox + dx * next, oz + dz * next);
      if (h <= 0) {
        t += (step * above) / (above - h);
        if (t >= this.t) return;
        const x = ox + dx * t;
        const z = oz + dz * t;
        const e = this.spacing * 0.5;
        const gx = (this.groundAt(x + e, z) - this.groundAt(x - e, z)) / (2 * e);
        const gz = (this.groundAt(x, z + e) - this.groundAt(x, z - e)) / (2 * e);
        const l = 1 / Math.sqrt(gx * gx + gz * gz + 1);
        this.t = t;
        this.nx = -gx * l;
        this.ny = l;
        this.nz = -gz * l;
        this.primitive = -1;
        return;
      }
      t = next;
      above = h;
    }
    // A downward ray always lands somewhere; past the march it is the far plain.
    if (dy < -1e-3 && this.t >= FAR) {
      this.t = Math.max(t, above / -dy);
      this.nx = this.nz = 0;
      this.ny = 1;
      this.primitive = -1;
    }
  }
}

function primitiveBounds(scene: GiScene, i: number, out: Float32Array): void {
  const p = scene.primitives;
  const o = i * S;
  const kind = scene.kinds[i];
  let ex = p[o + 3];
  let ez = p[o + 3];
  if (kind === GI_BOX) {
    const c = Math.abs(p[o + 6]);
    const s = Math.abs(p[o + 7]);
    ex = p[o + 3] * c + p[o + 5] * s;
    ez = p[o + 3] * s + p[o + 5] * c;
  }
  const y0 = kind === GI_SPHERE ? p[o + 4] - p[o + 3] : p[o + 1];
  const y1 = kind === GI_SPHERE ? p[o + 4] + p[o + 3] : p[o + 4];
  out.set([p[o] - ex, y0, p[o + 2] - ez, p[o] + ex, y1, p[o + 2] + ez], i * 6);
}
