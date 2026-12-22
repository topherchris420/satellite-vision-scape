import type * as THREE from "three";
import { clamp } from "../../core/math";
import type { VehicleSpec } from "../VehicleSpec";
import { Dents } from "./Dents";
import { Lattice, type Beam } from "./lattice";

const STEP = 1 / 1200;
/** Longest stretch of frame time simulated at once (s). */
const MAX_FRAME = 1 / 20;
/** The panels stop ringing this long after the last blow (s). */
const RING = 0.9;
/** Half-width of what the vehicle is struck by (m). */
const BLOW = 0.62;
const MAX_CRUSH = 0.62;

interface Blow {
  /** Where the bodywork was met, and the way it is pushed. */
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  from: number;
  depth: number;
  time: number;
  t: number;
}

/**
 * Bodywork for a vehicle whose handling is a rigid body. A blow reported by that
 * physics is replayed on a lattice of the car's structure: the thing it hit is driven
 * in over the time the vehicle took to stop, the beams resist, fold and spring back,
 * and the panels follow. It only listens. Nothing here reaches the simulation, so a
 * recorded run is the same run whether or not anyone is there to see the dents.
 */
export class SoftSkin {
  readonly lattice: Lattice;
  private readonly dents: Dents[] = [];
  private readonly blows: Blow[] = [];
  private readonly shift: Float32Array;
  private readonly halfX: number;
  private readonly halfZ: number;
  private readonly centreZ: number;
  private quiet = Infinity;

  constructor(spec: VehicleSpec) {
    const c = spec.collider;
    this.halfX = c.halfWidth;
    this.halfZ = c.halfLength;
    this.centreZ = c.centerZ;
    const xs = [-1, -0.36, 0.36, 1].map((u) => u * c.halfWidth);
    const zs = Array.from({ length: 8 }, (_, i) => c.centerZ + c.halfLength * ((i / 7) * 2 - 1));
    const ys = [c.clearance + 0.08, c.height * 0.55, c.height * 0.98];
    const rest: number[] = [];
    const mass: number[] = [];
    const cabin: boolean[] = [];
    ys.forEach((y, row) =>
      zs.forEach((z, k) => {
        // No roof over the bonnet.
        if (row === 2 && (k > 5 || k < 1)) return;
        for (const x of xs) {
          rest.push(x, y, z);
          mass.push(spec.mass / 80);
          cabin.push(k > 1 && k < 6);
        }
      }),
    );
    const n = mass.length;
    const reach = Math.max(xs[3] - xs[2], xs[2] - xs[1], zs[1] - zs[0], ys[1] - ys[0], ys[2] - ys[1]) * 1.55;
    const beams: Beam[] = [];
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) {
        const d = Math.hypot(
          rest[a * 3] - rest[b * 3],
          rest[a * 3 + 1] - rest[b * 3 + 1],
          rest[a * 3 + 2] - rest[b * 3 + 2],
        );
        if (d > reach) continue;
        // The ends are built to fold; the cell between them is not.
        const hard = cabin[a] && cabin[b];
        beams.push({ a, b, stiffness: hard ? 5e6 : 1.4e6, yield: hard ? 0.02 : 0.005, limit: 9, damping: 0.05 });
      }
    this.lattice = new Lattice(rest, mass, beams);
    // The frame under the cabin is what the rigid body stands for: it stays put.
    for (let i = 0; i < n; i++) {
      const inner = Math.abs(rest[i * 3]) < c.halfWidth * 0.5;
      if (inner && cabin[i] && rest[i * 3 + 1] === ys[0]) this.lattice.w[i] = 0;
    }
    this.shift = new Float32Array(n * 3);
  }

  get pieces(): number {
    return this.dents.length;
  }

  /** Bind a mesh; `place` takes it, as modelled, to the body frame. */
  wrap(geometry: THREE.BufferGeometry, place: THREE.Matrix4): void {
    this.dents.push(new Dents(geometry, place, this.lattice, this.lattice.count));
    geometry.computeBoundingSphere();
    if (geometry.boundingSphere) geometry.boundingSphere.radius += MAX_CRUSH;
  }

  /** Metres of crush a blow leaves room for: little below walking pace, half a metre at 50 km/h. */
  static crush(speed: number): number {
    return speed < 1.5 ? 0 : clamp(0.0022 * speed * speed + 0.008 * (speed - 1.5), 0, MAX_CRUSH);
  }

  strike(x: number, y: number, z: number, speed: number): void {
    const depth = SoftSkin.crush(speed);
    if (depth < 0.004) return;
    // Which face was met, read from how near the point is to each. Corners share.
    const u = clamp(x / this.halfX, -1.2, 1.2);
    const w = clamp((z - this.centreZ) / this.halfZ, -1.2, 1.2);
    const k = 10;
    const a = Math.sign(u) * Math.abs(u) ** k;
    const b = Math.sign(w) * Math.abs(w) ** k;
    const l = Math.hypot(a, b);
    if (l < 1e-6) return;
    const [nx, nz] = [-a / l, -b / l];
    const cx = clamp(x, -this.halfX, this.halfX);
    const cz = this.centreZ + clamp(z - this.centreZ, -this.halfZ, this.halfZ);
    // A second blow in the same place starts from the bottom of the first.
    const { x: p } = this.lattice;
    let from = Infinity;
    for (let i = 0; i < this.lattice.count; i++) {
      const [dx, dy, dz] = [p[i * 3] - cx, p[i * 3 + 1] - y, p[i * 3 + 2] - cz];
      const along = dx * nx + dz * nz;
      if (Math.hypot(dx - along * nx, dy, dz - along * nz) < BLOW * 1.2) from = Math.min(from, along);
    }
    from = clamp(from === Infinity ? 0 : from, 0, MAX_CRUSH);
    const room = Math.min(depth, MAX_CRUSH - from);
    if (room <= 0) return;
    this.blows.push({ x: cx, y, z: cz, nx, nz, from, depth: room, time: clamp((2 * depth) / speed, 0.02, 0.12), t: 0 });
    if (this.blows.length > 4) this.blows.shift();
    this.quiet = 0;
  }

  /** One rendered frame. True if the shape changed. */
  advance(frame: number): boolean {
    const dt = Math.min(frame, MAX_FRAME);
    if (this.quiet > RING || dt <= 0) return false;
    const { lattice: l, blows } = this;
    const steps = Math.max(1, Math.round(dt / STEP));
    for (let s = 0; s < steps; s++) {
      l.integrate(STEP, 0);
      l.solveBeams(STEP);
      for (const b of blows) this.push(b);
      l.finish(STEP);
    }
    for (let i = blows.length - 1; i >= 0; i--) if (blows[i].t >= blows[i].time) blows.splice(i, 1);
    this.quiet = blows.length > 0 ? 0 : this.quiet + dt;
    return true;
  }

  /** One step of whatever was hit moving into the bodywork, slowing as the vehicle does. */
  private push(b: Blow): void {
    b.t += STEP;
    if (b.t > b.time) return;
    const left = 1 - b.t / b.time;
    const reach = b.from + b.depth * (1 - left * left);
    const { x, w, count } = this.lattice;
    for (let i = 0; i < count; i++) {
      if (w[i] === 0) continue;
      const o = i * 3;
      const [dx, dy, dz] = [x[o] - b.x, x[o + 1] - b.y, x[o + 2] - b.z];
      const along = dx * b.nx + dz * b.nz;
      const aside = Math.hypot(dx - along * b.nx, dz - along * b.nz);
      const face = reach * Math.exp(-((aside / BLOW) ** 2) * 0.5 - (dy / 0.9) ** 2);
      if (along >= face) continue;
      x[o] += b.nx * (face - along);
      x[o + 2] += b.nz * (face - along);
    }
  }

  /** Carry the panels along, once the metal has moved enough to see. */
  apply(): void {
    const { x, rest, damage } = this.lattice;
    let most = 0;
    for (let i = 0; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - rest[i] - this.shift[i]));
    if (most < (this.quiet > RING ? 5e-4 : 6e-3)) return;
    for (let i = 0; i < x.length; i++) this.shift[i] = x[i] - rest[i];
    for (const d of this.dents) d.apply(this.shift, damage);
  }

  /** How far the structure around a point has moved. */
  moved(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const { rest, x: p, count } = this.lattice;
    let sum = 0;
    out.set(0, 0, 0);
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      const d2 = (rest[o] - x) ** 2 + (rest[o + 1] - y) ** 2 + (rest[o + 2] - z) ** 2;
      const k = Math.exp(-d2 / 0.18);
      sum += k;
      out.x += (p[o] - rest[o]) * k;
      out.y += (p[o + 1] - rest[o + 1]) * k;
      out.z += (p[o + 2] - rest[o + 2]) * k;
    }
    return out.multiplyScalar(1 / (sum + 1e-9));
  }
}
