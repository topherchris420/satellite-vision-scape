import { clamp } from "../core/math";

// All coordinates, loads and velocities are in the sprung body's local frame.
// The four inner sill anchors remove rigid motion, already integrated by VehiclePhysics.
export type Part = "nose" | "tail" | "hood" | "left" | "right" | "fl" | "fr" | "rl" | "rr";
export const wheels: Part[] = ["fl", "fr", "rl", "rr"];
export class Joint {
  vx = 0;
  vy = 0;
  vz = 0;
  fx = 0;
  fy = 0;
  fz = 0;
  x: number;
  y: number;
  z: number;
  constructor(
    readonly ox: number,
    readonly oy: number,
    readonly oz: number,
    readonly mass: number,
    readonly fixed = false,
    readonly part?: Part,
  ) {
    this.x = ox;
    this.y = oy;
    this.z = oz;
  }
  get distortion() {
    return Math.hypot(this.x - this.ox, this.y - this.oy, this.z - this.oz);
  }
}
type Role = "crush" | "rail" | "cage" | "mount";
export class Beam {
  readonly length: number;
  rest: number;
  broken = false;
  yielded = false;
  readonly stiffness: number;
  readonly damping: number;
  readonly yieldAt: number;
  readonly rupture: number;
  constructor(
    readonly a: Joint,
    readonly b: Joint,
    readonly role: Role,
    rupture?: number,
  ) {
    this.rest = this.length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const soft = role === "crush",
      mount = role === "mount";
    this.stiffness = soft ? 46000 : mount ? 38000 : 84000;
    this.damping = soft ? 680 : mount ? 520 : 1050;
    this.yieldAt = soft ? 0.052 : mount ? 0.09 : 0.085;
    this.rupture = rupture ?? (soft ? 0.57 : 0.48);
  }
  accumulate() {
    if (this.broken) return;
    const a = this.a,
      b = this.b;
    const x = b.x - a.x,
      y = b.y - a.y,
      z = b.z - a.z;
    const d = Math.sqrt(x * x + y * y + z * z) || 1e-6;
    const extension = d - this.rest;
    if (Math.abs(d - this.length) > this.rupture * this.length) {
      this.broken = true;
      return;
    }
    const excess = Math.abs(extension) - this.yieldAt * this.length;
    if (excess > 0) {
      this.yielded = true;
      this.rest += Math.sign(extension) * excess * 0.52;
    }
    const v = ((b.vx - a.vx) * x + (b.vy - a.vy) * y + (b.vz - a.vz) * z) / d;
    const f = ((d - this.rest) * this.stiffness + v * this.damping) / d;
    a.fx += x * f;
    a.fy += y * f;
    a.fz += z * f;
    b.fx -= x * f;
    b.fy -= y * f;
    b.fz -= z * f;
  }
}

export class Structure {
  readonly nodes: Joint[] = [];
  readonly beams: Beam[] = [];
  readonly mounts = new Map<Part, { node: Joint; links: Beam[] }>();
  readonly released = new Set<Part>();
  readonly damage = {
    front: 0,
    rear: 0,
    left: 0,
    right: 0,
    cooling: 0,
    tank: 0,
    wheels: [0, 0, 0, 0],
  };
  revision = 0;
  private active = 0;
  private loaded = false;
  private readonly slices: Joint[][] = [];
  constructor() {
    const link = (a: Joint, b: Joint, role: Role, limit?: number) => {
      const beam = new Beam(a, b, role, limit);
      this.beams.push(beam);
      return beam;
    };
    for (const [i, z] of [-2.39, -1.48, -0.56, 0.8, 1.47, 2.39].entries()) {
      const slice: Joint[] = [];
      const end = i === 0 || i === 5,
        cab = i === 2 || i === 3;
      for (const y of cab ? [0.52, 1.13, 1.95] : [0.52, 1.13]) {
        for (const x of [0.9, -0.9]) {
          const n = new Joint(x, y, z, end ? 34 : 63, cab && y === 0.52);
          this.nodes.push(n);
          slice.push(n);
        }
      }
      this.slices.push(slice);
      for (let j = 0; j < slice.length; j++) {
        for (let k = 0; k < j; k++)
          if (j - k <= 3 || k >= 2) link(slice[j], slice[k], end ? "crush" : "cage");
        if (i === 0) continue;
        const prev = this.slices[i - 1];
        for (let k = 0; k < prev.length; k++) {
          if ((k < 4 && j < 4) || k === j || (k ^ j) === 1 || Math.abs(k - j) === 2)
            link(slice[j], prev[k], i === 1 || i === 5 ? "crush" : "rail");
        }
      }
    }
    const mount = (
      part: Part,
      x: number,
      y: number,
      z: number,
      mass: number,
      anchors: Joint[],
      limit: number,
    ) => {
      const node = new Joint(x, y, z, mass, false, part);
      this.nodes.push(node);
      this.mounts.set(part, { node, links: anchors.map((a) => link(a, node, "mount", limit)) });
    };
    const s = this.slices;
    mount("nose", 0, 0.68, 2.47, 28, [s[5][0], s[5][1], s[4][2], s[4][3]], 0.063);
    mount("tail", 0, 0.6, -2.43, 22, [s[0][0], s[0][1], s[1][2], s[1][3]], 0.074);
    mount("hood", 0, 1.18, 1.66, 18, [s[5][2], s[5][3], s[3][2], s[3][3]], 0.098);
    for (const i of [0, 1]) {
      const side = i === 0 ? 1 : -1;
      mount(
        i ? "right" : "left",
        side * 0.98,
        1.13,
        0.43,
        36,
        [s[3][i], s[3][i + 2], s[2][i + 2], s[3][i + 4]],
        0.19,
      );
      for (const j of [0, 1]) {
        const a = j ? 1 : 4,
          b = j ? 0 : 5;
        mount(
          wheels[j * 2 + i],
          0.81 * side,
          0.4,
          j ? -1.48 : 1.47,
          47,
          [s[a][i], s[a][i + 2], s[b][i], s[a][1 - i]],
          0.23,
        );
      }
    }
  }

  strike(x: number, y: number, z: number, nx: number, ny: number, nz: number, speed: number) {
    if (speed < 3) return;
    this.active = 1.6;
    for (const n of this.nodes) {
      if (n.fixed || (n.part && this.released.has(n.part))) continue;
      const r2 = (n.x - x) ** 2 + (n.y - y) ** 2 + (n.z - z) ** 2;
      const gain =
        Math.min(42, speed) *
        Math.exp(-r2 / 1.55) *
        (n.part ? 0.48 : 1.65) *
        Math.sqrt(34 / n.mass);
      n.vx += gain * nx;
      n.vy += gain * (ny + (n.y > 1 ? 0.18 : -0.045));
      n.vz += gain * nz;
    }
  }

  step(dt: number, ax: number, az: number, release: (n: Joint) => void) {
    // A preloaded sill supports static weight. Wake under manoeuvre loads,
    // then sleep only after the residual elastic motion has damped.
    const loaded = Math.abs(ax) + Math.abs(az) > 1;
    if (loaded || this.loaded) this.active = Math.max(this.active, 0.75);
    this.loaded = loaded;
    if (this.active <= 0) return;
    this.revision++;
    this.active -= dt;
    const h = dt / 3;
    for (let i = 0; i < 3; i++) {
      for (const n of this.nodes) {
        // The rigid suspension takes the bulk of acceleration. Small
        // bushing forces prevent freely rotating planar panel mounts.
        const k = n.part ? 620 : 135;
        n.fx = -n.mass * (0.22 * ax + 7 * n.vx + clamp(k * (n.x - n.ox), -4, 4));
        n.fy = -n.mass * (0.65 + 10 * n.vy + clamp(k * (n.y - n.oy), -4, 4));
        n.fz = -n.mass * (0.22 * az + 7 * n.vz + clamp(k * (n.z - n.oz), -4, 4));
      }
      for (const b of this.beams) b.accumulate();
      for (const [part, m] of this.mounts) {
        if (this.released.has(part)) continue;
        let count = 0;
        for (const b of m.links) if (b.broken) count++;
        if (count >= 2) {
          for (const b of m.links) b.broken = true;
          this.released.add(part);
          release(m.node);
        }
      }
      for (const n of this.nodes) {
        if (n.fixed || (n.part && this.released.has(n.part))) continue;
        n.vx += (h * n.fx) / n.mass;
        n.vy += (h * n.fy) / n.mass;
        n.vz += (h * n.fz) / n.mass;
        n.x = clamp(n.x + h * n.vx, n.ox - 0.7, n.ox + 0.7);
        n.y = clamp(n.y + h * n.vy, Math.max(0.18, n.oy - 0.51), n.oy + 0.48);
        n.z = clamp(n.z + h * n.vz, n.oz - 0.87, n.oz + 0.87);
        if (this.active <= 0) n.vx = n.vy = n.vz = 0;
      }
    }
    if (!this.yielded && !this.broken) return;
    const d = this.damage,
      s = this.slices;
    // Persistent crush is measured in body space. Elastic excursions below
    // yield do not accumulate damage just because a car drives for longer.
    for (const b of this.beams) {
      if (!b.yielded && !b.broken) continue;
      const n = b.a;
      if (n.part) continue;
      const value = clamp((n.distortion - 0.045) / 0.55, 0, 1);
      if (n.oz > 1.3) d.front = Math.max(d.front, value);
      else if (n.oz < -1.3) d.rear = Math.max(d.rear, value);
      else if (n.ox > 0) d.left = Math.max(d.left, value);
      else d.right = Math.max(d.right, value);
    }
    d.cooling = Math.max(d.cooling, clamp((d.front - 0.2) * 1.4, 0, 1));
    d.tank = Math.max(d.tank, clamp((d.rear - 0.25) * 1.7, 0, 1));
    for (let i = 0; i < 4; i++) {
      const mount = this.mounts.get(wheels[i])!;
      const distortion = s[i < 2 ? 4 : 1][i % 2].distortion;
      d.wheels[i] = this.released.has(wheels[i])
        ? 1
        : Math.max(
            d.wheels[i],
            clamp((distortion - 0.04) * 4, 0, 0.9),
            mount.links.some((b) => b.broken) ? 0.64 : 0,
          );
    }
  }
  get yielded() {
    let count = 0;
    for (const b of this.beams) if (b.yielded) count++;
    return count;
  }
  get broken() {
    let count = 0;
    for (const b of this.beams) if (b.broken) count++;
    return count;
  }
}
