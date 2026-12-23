/**
 * The Mustang as nodes and beams. The lattice is the whole car: the engine is a few
 * heavy nodes, the suspension arms are beams that can bend, and the tyres push on
 * four hub nodes. Weight transfer, crumpling and a car that pulls to one side after
 * a crash all follow from that; none of them is scripted.
 *
 * Space: x forward, y up, z to the right. World space is the game's own.
 * Deterministic: no clock and no random number, only the fixed step it is given.
 */
import { clamp, lerp } from "../../core/math";
import {
  createGroundSample,
  SURFACE_PROPERTIES,
  type GroundQuery,
  type GroundSample,
} from "../../world/GroundQuery";
import type { Collider } from "../../world/colliders";
import { anchor, Lattice, type Anchors, type Beam } from "../softbody/lattice";
import { bodyProfile, hullPoints, shellField, WHEEL } from "./body";

const SECTIONS = [-2.17, -1.75, WHEEL.rearX, -0.75, -0.2, 0.35, 0.85, WHEEL.frontX, 1.77, 2.2];
const PER = 6;
/** Node of section s: column 0 left, 1 centre, 2 right; row 0 low, 1 high. */
const at = (s: number, column: number, row: number) => s * PER + column + row * 3;
const REAR = 2;
const FRONT = 7;
/** Nodes of the body; the four hubs follow. */
export const BODY_NODES = SECTIONS.length * PER;
const HUB_MASS = 35;

/** Substeps per second. Beams this stiff need about a kilohertz. */
const RATE = 1200;
/** Overall ratios with the 3.08 axle; first is a crawler, fifth an overdrive. */
const RATIOS = [10.3, 5.95, 3.97, 3.08, 2.09];
const REVERSE = 9.7;
export const REDLINE = 5800;
const IDLE = 750;
const SHIFT_TIME = 0.22;
const TYRE_STIFFNESS = 240000;
/** Structure thinner than the gap between two hull probes is widened to this. */
const PROBE_REACH = 0.13;
/** Overlap (m) in one step from which a contact leaves its full mark on the paint. */
const PRESSED = 0.0004;

export interface SoftCarInput {
  /** 0..1 accelerator in the selected direction. */
  throttle: number;
  brake: number;
  /** Road-wheel angle the driver asks for, radians, positive to the right. */
  steer: number;
  /** How fast the road wheels may turn, rad/s. */
  steerRate: number;
  handbrake: boolean;
  reverse: boolean;
}

/** A rigid body the car can push: the game's other vehicles. */
export interface RigidBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
  yawRate: number;
  readonly spec: { mass: number; yawInertia: number };
  wake(): void;
}

/** One solid shape near the car this step, with whatever stands behind it. */
export interface Obstacle {
  shape: Collider;
  rigid: RigidBody | null;
  soft: SoftCar | null;
}

export interface SoftWheel {
  hub: number;
  strut: number;
  outer: number;
  outerFar: number;
  fore: number;
  aft: number;
  front: boolean;
  right: number;
  spin: number;
  omega: number;
  load: number;
  /** Combined slip over the peak: above 1 the tyre is sliding. */
  slip: number;
  /** Suspension length at rest, metres. */
  rest: number;
  spring: number;
  damper: number;
  preload: number;
  squeeze: number;
  /** Rest frame inverse, and the current rotation of the upright (row-major). */
  m0: Float64Array;
  q: Float64Array;
  ground: GroundSample;
  /** Ground height the tyre feels; climbs at a limited rate so a kerb is not a hammer. */
  height: number;
  hx: number;
  hz: number;
  /** Rolling resistance and grip of the surface underneath. */
  grip: number;
  rolling: number;
  /** Position and row-major rotation of the wheel in car space, for the visual. */
  pose: Float64Array;
}

/** Upright frame from its arms. Columns: forward, up, right. */
function uprightFrame(x: Float64Array, f: number, a: number, h: number, side: number, out: Float64Array): void {
  frameFrom(
    x[f * 3] - x[a * 3],
    x[f * 3 + 1] - x[a * 3 + 1],
    x[f * 3 + 2] - x[a * 3 + 2],
    (x[h * 3] - (x[f * 3] + x[a * 3]) / 2) * side,
    (x[h * 3 + 1] - (x[f * 3 + 1] + x[a * 3 + 1]) / 2) * side,
    (x[h * 3 + 2] - (x[f * 3 + 2] + x[a * 3 + 2]) / 2) * side,
    out,
  );
}

/** Orthonormal frame with `a` as forward and `c` made square to it as right. */
function frameFrom(ax: number, ay: number, az: number, cx: number, cy: number, cz: number, out: Float64Array): void {
  let l = 1 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
  ax *= l;
  ay *= l;
  az *= l;
  const d = cx * ax + cy * ay + cz * az;
  cx -= ax * d;
  cy -= ay * d;
  cz -= az * d;
  l = 1 / (Math.sqrt(cx * cx + cy * cy + cz * cz) || 1);
  cx *= l;
  cy *= l;
  cz *= l;
  out[0] = ax;
  out[3] = ay;
  out[6] = az;
  out[1] = cy * az - cz * ay;
  out[4] = cz * ax - cx * az;
  out[7] = cx * ay - cy * ax;
  out[2] = cx;
  out[5] = cy;
  out[8] = cz;
}

let hull: number[] | null = null;

export class SoftCar {
  readonly lattice: Lattice;
  readonly wheels: SoftWheel[] = [];
  readonly probes: Anchors;
  /** Where the probes sit on the undamaged car. */
  readonly probeRest: ArrayLike<number>;
  /**
   * How far each probe has been dragged across what it hit (m), along the car's own x, y
   * and z. Kept for the paint alone: nothing in the simulation reads it.
   */
  readonly scuff: Float32Array;
  /** Goes up whenever `scuff` does. */
  scuffed = 0;
  /** Road-wheel angle, radians, positive to the right. */
  steer = 0;
  /** 0-based forward gear. */
  gear = 0;
  rpm = IDLE;
  /** Signed forward speed, m/s, and the world velocity of the mass centre. */
  speed = 0;
  readonly velocity = new Float64Array(3);
  /** Fastest contact of the last step (m/s) and where it was. */
  impact = 0;
  readonly impactAt = new Float64Array(3);
  impactBody: Obstacle | null = null;
  /** World bounds of the nodes. */
  readonly lo = new Float64Array(3);
  readonly hi = new Float64Array(3);
  private shift = 0;
  private traction = 1;
  private readonly m = new Float64Array(9);
  private readonly probeHeight: Float64Array;
  private readonly probeNormal: Float64Array;
  private readonly sample = createGroundSample();
  private readonly hit = { nx: 0, ny: 0, nz: 0, depth: 0 };

  constructor(private readonly ground: GroundQuery) {
    const rest: number[] = [];
    const mass: number[] = [];
    SECTIONS.forEach((x, s) => {
      const b = bodyProfile(x);
      const open = s >= 3 && s <= 5;
      // The cabin has no roof to carry load: its upper rail is the door top.
      const high = (x > -1.2 && x < 0.6 ? 0.82 : b.top) - 0.05;
      for (let row = 0; row < 2; row++)
        for (let c = 0; c < 3; c++) {
          rest.push(x, row ? (open && c === 1 ? 0.52 : high) : b.bottom + 0.05, (c - 1) * b.half * 0.94);
          let m = row ? 17.5 : 10;
          // The 302 and its accessories stand as tall as the wings.
          if (s === 6 || s === 7) m += (c === 1 ? 58 : 22) * (row ? 0.85 : 1);
          if (!row && s === 5) m += c === 1 ? 45 : 8; // gearbox and bulkhead
          if (!row && s === 4) m += c === 0 ? 30 : 10; // driver and seats
          if (row && s === 4) m += c === 0 ? 32 : 2;
          if (!row && s === 1) m += 14; // fuel and spare
          if (row && s === 8) m += 6; // radiator, bonnet
          mass.push(m);
        }
    });
    for (let w = 0; w < 4; w++) {
      rest.push(w < 2 ? WHEEL.frontX : WHEEL.rearX, WHEEL.radius, (w & 1 ? 1 : -1) * WHEEL.track);
      mass.push(HUB_MASS);
    }
    const beams: Beam[] = [];
    const join = (a: number, b: number, k = 1) => {
      const x = (rest[a * 3] + rest[b * 3]) / 2;
      // Soft nose and tail, stiff ring around the driver.
      const cabin = 1 - Math.min(1, Math.max(0, (Math.abs(x + 0.15) - 0.85) / 0.8));
      beams.push({
        a,
        b,
        stiffness: lerp(1.5e6, 8e6, cabin) * k,
        yield: lerp(0.0032, 0.034, cabin),
        limit: 0.7,
        damping: 0.07,
      });
    };
    for (let s = 0; s < SECTIONS.length; s++) {
      for (let i = 0; i < PER; i++)
        for (let j = i + 1; j < PER; j++) join(at(s, 0, 0) + i, at(s, 0, 0) + j);
      if (s + 1 < SECTIONS.length)
        for (let i = 0; i < PER; i++)
          for (let j = 0; j < PER; j++) join(at(s, 0, 0) + i, at(s + 1, 0, 0) + j, i === j ? 1.4 : 0.8);
      if (s + 2 < SECTIONS.length) for (let i = 0; i < PER; i++) join(at(s, 0, 0) + i, at(s + 2, 0, 0) + i, 0.6);
    }
    const arm = (a: number, b: number, stiffness: number, bend: number) =>
      beams.push({ a, b, stiffness, yield: bend, limit: 9, damping: 0.1 });
    const [rl, rr] = [BODY_NODES + 2, BODY_NODES + 3];
    // The solid rear axle: one stiff tube, a trailing arm each side, and the two
    // angled upper arms that keep it central.
    arm(rl, rr, 1.2e7, 0.03);
    for (const [hub, column] of [[rl, 0], [rr, 2]] as const) {
      arm(hub, at(3, column, 0), 4.5e6, 0.016);
      arm(hub, at(3, 1, 0), 1.6e6, 0.03);
      arm(hub, at(1, column, 0), 0.5e6, 0.05);
    }
    for (let w = 0; w < 4; w++) {
      const s = w < 2 ? FRONT : REAR;
      const col = w & 1 ? 2 : 0;
      const hub = BODY_NODES + w;
      const [fore, aft] = [at(s + 1, 1, 0), at(s - 1, 1, 0)];
      if (w < 2) for (const n of [fore, aft]) arm(hub, n, 4.8e6, 0.0135);
      this.wheels.push({
        hub, fore, aft, strut: at(s, col, 1), outer: at(s, col, 0), outerFar: at(s, 2 - col, 0),
        front: w < 2, right: w & 1 ? 1 : -1, spin: 0, omega: 0, rest: 0, spring: 0, damper: 0, preload: 0,
        squeeze: 0, load: 0, slip: 0, m0: new Float64Array(9), q: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
        ground: createGroundSample(), height: 0, hx: 0, hz: 0, grip: 1, rolling: 0.016, pose: new Float64Array(12),
      }); // prettier-ignore
    }
    this.lattice = new Lattice(rest, mass, beams);
    const { x } = this.lattice;
    // Springs are set for the load each corner really carries.
    const { spring } = this.balance();
    this.wheels.forEach((w, i) => {
      uprightFrame(x, w.fore, w.aft, w.hub, w.right, w.m0);
      const corner = spring[i];
      const f = w.front ? 1.38 : 1.45;
      w.spring = corner * (2 * Math.PI * f) ** 2;
      w.damper = 2 * 0.32 * Math.sqrt(w.spring * corner);
      const o = w.strut * 3;
      const h = w.hub * 3;
      w.rest = Math.hypot(x[o] - x[h], x[o + 1] - x[h + 1], x[o + 2] - x[h + 2]);
      w.preload = corner * 9.81;
    });
    hull ??= hullPoints();
    this.probes = anchor(hull, this.lattice, Array.from({ length: BODY_NODES }, (_, i) => i), 4);
    this.probeRest = hull;
    this.scuff = new Float32Array(this.probes.count * 3);
    this.probeHeight = new Float64Array(this.probes.count).fill(-Infinity);
    this.probeNormal = new Float64Array(this.probes.count * 3);
    this.updateBounds();
  }

  /** Sprung mass over each wheel, from where the weight sits. */
  private balance(): { spring: number[] } {
    const { rest, mass } = this.lattice;
    let m = 0;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < BODY_NODES; i++) {
      m += mass[i];
      cx += rest[i * 3] * mass[i];
      cz += rest[i * 3 + 2] * mass[i];
    }
    const front = (cx / m - WHEEL.rearX) / (WHEEL.frontX - WHEEL.rearX);
    const right = 0.5 + cz / m / (2 * WHEEL.track);
    return {
      spring: [0, 1, 2, 3].map((i) => m * (i < 2 ? front : 1 - front) * (i & 1 ? right : 1 - right)),
    };
  }

  /** Undamaged and at rest, with its origin at a point and a row-major rotation. */
  place(px: number, py: number, pz: number, rotation: ArrayLike<number>): void {
    this.lattice.place(px, py, pz, rotation);
    for (const w of this.wheels) {
      w.omega = w.spin = w.slip = w.load = 0;
      w.height = Infinity;
    }
    this.steer = this.speed = this.gear = this.shift = 0;
    this.traction = 1;
    this.rpm = IDLE;
    this.velocity.fill(0);
    this.lattice.crushed = 0;
    this.scuff.fill(0);
    this.scuffed = 0;
    this.updateBounds();
    this.updatePoses();
  }

  /** Total plastic flow, 0 for a car as it left the workshop. */
  get damage(): number {
    let d = 0;
    for (let i = 0; i < BODY_NODES; i++) d += this.lattice.damage[i];
    return d / BODY_NODES;
  }

  /** How much the engine still gives: a crushed engine bay costs power. */
  get engineHealth(): number {
    let d = 0;
    for (const s of [6, 7]) for (let c = 0; c < 3; c++) d += this.lattice.damage[at(s, c, 0)] / 6;
    return 1 - 0.75 * clamp((d - 0.15) / 0.6, 0, 1);
  }

  get rolledOver(): boolean {
    return this.lattice.rot[4] < 0.25;
  }

  private updateBounds(): void {
    const { x } = this.lattice;
    this.lo.fill(Infinity);
    this.hi.fill(-Infinity);
    for (let i = 0; i < x.length; i++) {
      const a = i % 3;
      if (x[i] < this.lo[a]) this.lo[a] = x[i];
      if (x[i] > this.hi[a]) this.hi[a] = x[i];
    }
  }

  private updateVelocity(): void {
    const l = this.lattice;
    const u = this.velocity;
    u.fill(0);
    for (let i = 0; i < l.count; i++) for (let k = 0; k < 3; k++) u[k] += l.v[i * 3 + k] * l.mass[i];
    for (let k = 0; k < 3; k++) u[k] /= l.totalMass;
    const r = l.rot;
    this.speed = u[0] * r[0] + u[1] * r[3] + u[2] * r[6];
  }

  /** Current rotation of an upright: from its arms in front, from the axle at the back. */
  private upright(w: SoftWheel): void {
    const { x, rot: r } = this.lattice;
    const m = this.m;
    const q = w.q;
    if (!w.front) {
      const [a, b] = [(BODY_NODES + 3) * 3, (BODY_NODES + 2) * 3];
      const [cx, cy, cz] = [x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]];
      const l2 = cx * cx + cy * cy + cz * cz || 1;
      // The body's forward, made square to the axle.
      const d = (r[0] * cx + r[3] * cy + r[6] * cz) / l2;
      frameFrom(r[0] - cx * d, r[3] - cy * d, r[6] - cz * d, cx, cy, cz, q);
      return;
    }
    uprightFrame(x, w.fore, w.aft, w.hub, w.right, m);
    const a = w.m0;
    for (let i = 0; i < 3; i++)
      for (let k = 0; k < 3; k++)
        q[i * 3 + k] = m[i * 3] * a[k * 3] + m[i * 3 + 1] * a[k * 3 + 1] + m[i * 3 + 2] * a[k * 3 + 2];
  }

  /** Where each wheel is and how it is turned, in car space, for drawing. */
  private updatePoses(): void {
    const { x, rot: r, centre: c, restCentre: rc } = this.lattice;
    for (const w of this.wheels) {
      this.upright(w);
      const h = w.hub * 3;
      const [dx, dy, dz] = [x[h] - c[0], x[h + 1] - c[1], x[h + 2] - c[2]];
      const p = w.pose;
      const q = w.q;
      const delta = w.front ? this.steer * (1 + 0.12 * this.steer * w.right) : 0;
      const [cs, sn] = [Math.cos(delta), Math.sin(delta)];
      for (let i = 0; i < 3; i++) {
        p[i] = r[i] * dx + r[3 + i] * dy + r[6 + i] * dz + rc[i];
        const f = r[i] * q[0] + r[3 + i] * q[3] + r[6 + i] * q[6];
        const u = r[i] * q[1] + r[3 + i] * q[4] + r[6 + i] * q[7];
        const s = r[i] * q[2] + r[3 + i] * q[5] + r[6 + i] * q[8];
        // Steer about the upright's own up axis.
        p[3 + i * 3] = f * cs + s * sn;
        p[4 + i * 3] = u;
        p[5 + i * 3] = -f * sn + s * cs;
      }
    }
  }

  /** Turns the road wheels towards the driver's angle; also used while the car stands still. */
  turnWheels(input: SoftCarInput, dt: number): void {
    const step = input.steerRate * dt;
    this.steer += clamp(input.steer - this.steer, -step, step);
  }

  /** Per-step preparation: surfaces, gearbox, right foot. */
  private begin(dt: number, input: SoftCarInput): void {
    const { x } = this.lattice;
    this.turnWheels(input, dt);
    const flat = Math.hypot(this.velocity[0], this.velocity[2]);
    for (const w of this.wheels) {
      const h = w.hub * 3;
      this.ground.sample(x[h], x[h + 2], w.ground);
      w.hx = x[h];
      w.hz = x[h + 2];
      const target = w.ground.height;
      w.height = w.height === Infinity ? target : Math.min(target, w.height + (0.6 * flat + 0.6) * dt);
      const s = SURFACE_PROPERTIES[w.ground.kind];
      w.grip = s.grip;
      w.rolling = s.rolling;
    }
    // Hull probes near the ground get the ground under them.
    const P = this.probes;
    const r = this.lattice.rot;
    const skim = Math.min(...this.wheels.map((w) => w.height)) - 1;
    for (let i = 0; i < P.count; i++) {
      let px = 0;
      let py = 0;
      let pz = 0;
      for (let k = i * P.per, e = k + P.per; k < e; k++) {
        const o = P.node[k] * 3;
        px += P.weight[k] * x[o];
        py += P.weight[k] * x[o + 1];
        pz += P.weight[k] * x[o + 2];
      }
      const [a, b, c] = [P.offset[i * 3], P.offset[i * 3 + 1], P.offset[i * 3 + 2]];
      px += r[0] * a + r[1] * b + r[2] * c;
      py += r[3] * a + r[4] * b + r[5] * c;
      pz += r[6] * a + r[7] * b + r[8] * c;
      this.probeHeight[i] = -Infinity;
      if (py > skim + 1.9) continue;
      this.ground.sample(px, pz, this.sample);
      if (py > this.sample.height + 0.45) continue;
      const n = this.sample;
      // Plane through the ground at the probe: n·p = this.
      this.probeHeight[i] = n.nx * px + n.ny * n.height + n.nz * pz;
      this.probeNormal[i * 3] = n.nx;
      this.probeNormal[i * 3 + 1] = n.ny;
      this.probeNormal[i * 3 + 2] = n.nz;
    }

    // Gearbox: a manual, shifted by a driver who listens to the engine.
    const drive = Math.abs(this.wheels[2].omega + this.wheels[3].omega) / 2;
    const rolling = Math.max(Math.abs(this.speed) / WHEEL.radius, Math.min(drive, Math.abs(this.speed) / WHEEL.radius + 9));
    this.shift = Math.max(0, this.shift - dt);
    if (!input.reverse && this.shift === 0) {
      const now = rolling * RATIOS[this.gear] * 9.549;
      const up = lerp(2300, 5250, input.throttle);
      if (now > up && this.gear < RATIOS.length - 1) {
        this.gear++;
        this.shift = SHIFT_TIME;
      } else if (this.gear > 0) {
        const below = rolling * RATIOS[this.gear - 1] * 9.549;
        if (below < lerp(1500, 4100, input.throttle)) {
          this.gear--;
          this.shift = SHIFT_TIME * 0.6;
        }
      }
    }
    const turning = drive * (input.reverse ? REVERSE : RATIOS[this.gear]) * 9.549;
    const free = IDLE + input.throttle * 1900;
    const target = Math.min(REDLINE + 150, Math.max(free, turning));
    this.rpm = lerp(this.rpm, target, 1 - Math.exp(-dt * 16));
    // A right foot that eases off when the tyres let go, unless the handbrake says otherwise.
    const [l, k] = [this.wheels[2], this.wheels[3]];
    const spinning = (l.slip * l.load + k.slip * k.load) / Math.max(1, l.load + k.load);
    const wanted = input.handbrake ? 1 : clamp(2.05 - spinning * 0.9, 0.12, 1);
    this.traction = lerp(this.traction, wanted, 1 - Math.exp(-dt * (wanted < this.traction ? 22 : 5)));
  }

  /** Torque at the crank, Nm: 300 lb-ft at 3,200 rpm and 225 hp at 4,200. */
  private engineTorque(input: SoftCarInput): number {
    const rpm = this.rpm;
    const pedal = this.shift > 0 ? 0 : input.throttle * this.traction * this.engineHealth;
    const full = rpm > REDLINE ? 0 : Math.max(0, 407 * (1 - ((rpm - 3200) / 4300) ** 2));
    const drag = (18 + rpm * 0.009) * Math.min(1, Math.abs(this.speed) / 3);
    return pedal * full - (1 - Math.min(1, input.throttle * 4)) * drag;
  }

  /** Forces that do not belong to the lattice: springs, tyres, engine, air. */
  private forces(h: number, input: SoftCarInput, near: readonly Obstacle[]): void {
    const l = this.lattice;
    const { x, v, f } = l;
    const ratio = input.reverse ? -REVERSE : RATIOS[this.gear];
    const crank = this.engineTorque(input) * ratio * 0.88;
    const [rl, rr] = [this.wheels[2], this.wheels[3]];
    // Traction-Lok: clutches that resist one wheel running away from the other.
    const lock = clamp((rl.omega - rr.omega) * 60, -420, 420);
    // Struts first, so the anti-roll bars can see both sides.
    for (const w of this.wheels) {
      const o = w.hub * 3;
      const s = w.strut * 3;
      w.squeeze = w.rest - Math.hypot(x[s] - x[o], x[s + 1] - x[o + 1], x[s + 2] - x[o + 2]);
    }
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const o = w.hub * 3;
      const s = w.strut * 3;
      let dx = x[s] - x[o];
      let dy = x[s + 1] - x[o + 1];
      let dz = x[s + 2] - x[o + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      dx /= len;
      dy /= len;
      dz /= len;
      const vel = (v[s] - v[o]) * dx + (v[s + 1] - v[o + 1]) * dy + (v[s + 2] - v[o + 2]) * dz;
      const q0 = w.squeeze;
      const bar = (w.front ? 34000 : 0) * (q0 - this.wheels[i ^ 1].squeeze);
      let push = w.preload + w.spring * q0 - w.damper * vel + bar;
      if (q0 > 0.07) push += 230000 * (q0 - 0.07) - 1800 * vel;
      if (q0 < -0.085) push += 150000 * (q0 + 0.085);
      f[s] += dx * push;
      f[s + 1] += dy * push;
      f[s + 2] += dz * push;
      f[o] -= dx * push;
      f[o + 1] -= dy * push;
      f[o + 2] -= dz * push;

      // Which way the wheel points comes from the arms as they are now, bent or not.
      this.upright(w);
      const q = w.q;
      const delta = w.front ? this.steer * (1 + 0.12 * this.steer * w.right) : 0;
      const cs = Math.cos(delta);
      const sn = Math.sin(delta);
      const ax = -q[0] * sn + q[2] * cs;
      const ay = -q[3] * sn + q[5] * cs;
      const az = -q[6] * sn + q[8] * cs;

      const R = WHEEL.radius;
      const hw = WHEEL.width / 2 + 0.01;
      const hx = x[o];
      const hy = x[o + 1];
      const hz = x[o + 2];
      // Ground below, and anything beside the wheel.
      const g = w.ground;
      const reachOf = (nx: number, ny: number, nz: number) => {
        const along = nx * ax + ny * ay + nz * az;
        return Math.sqrt(R * R * Math.max(0, 1 - along * along) + hw * hw * along * along);
      };
      const gap = (hx - w.hx) * g.nx + (hy - w.height) * g.ny + (hz - w.hz) * g.nz;
      const gp = Math.min(0.12, reachOf(g.nx, g.ny, g.nz) - gap);
      let sp = 0, sx = 0, sy = 0, sz = 0; // prettier-ignore
      for (let b = 0; b < near.length; b++) {
        const c = near[b].shape;
        if (hy > c.y1 + R || hy < c.y0 - R) continue;
        let px: number;
        let pz: number;
        if (c.shape === "box") {
          const [ex, ez] = [hx - c.x, hz - c.z];
          const lx = ex * c.cos - ez * c.sin;
          const lz = ex * c.sin + ez * c.cos;
          const ox = lx - clamp(lx, -c.hx, c.hx);
          const oz = lz - clamp(lz, -c.hz, c.hz);
          px = ox * c.cos + oz * c.sin;
          pz = -ox * c.sin + oz * c.cos;
        } else {
          const [ex, ez] = [hx - c.x, hz - c.z];
          const d = Math.hypot(ex, ez) || 1e-9;
          const out = Math.max(0, d - c.r);
          px = (ex / d) * out;
          pz = (ez / d) * out;
        }
        let py = hy - clamp(hy, c.y0, c.y1);
        const d2 = px * px + py * py + pz * pz;
        if (d2 > R * R || d2 < 1e-10) continue;
        const d = Math.sqrt(d2);
        px /= d;
        py /= d;
        pz /= d;
        const pen = reachOf(px, py, pz) - d;
        if (pen > sp) [sp, sx, sy, sz] = [pen, px, py, pz];
      }
      w.load = 0;
      w.slip = 0;
      const drivetrain = w.front ? 0 : crank / 2 + (i === 2 ? -lock : lock);
      const stopper =
        input.brake * (w.front ? 1350 : 650) +
        (!w.front && input.handbrake ? 1700 : 0) +
        w.rolling * R * (TYRE_STIFFNESS * Math.max(0, gp));
      let tyre = 0;
      let grip = 0;
      for (let pass = 0; pass < 2; pass++) {
        const pen = pass ? sp : gp;
        if (pen <= 0) continue;
        const nx = pass ? sx : g.nx;
        const ny = pass ? sy : g.ny;
        const nz = pass ? sz : g.nz;
        const vn = v[o] * nx + v[o + 1] * ny + v[o + 2] * nz;
        const N = Math.max(0, TYRE_STIFFNESS * pen - 700 * vn);
        if (N <= 0) continue;
        // Rolling direction in the contact plane: axle x normal.
        let fx = ny * az - nz * ay;
        let fy = nz * ax - nx * az;
        let fz = nx * ay - ny * ax;
        const fl = Math.sqrt(fx * fx + fy * fy + fz * fz);
        if (fl < 0.2) {
          f[o] += nx * N;
          f[o + 1] += ny * N;
          f[o + 2] += nz * N;
          continue;
        }
        const sg = (fx * q[0] + fy * q[3] + fz * q[6] < 0 ? -1 : 1) / fl;
        fx *= sg;
        fy *= sg;
        fz *= sg;
        const lx = fy * nz - fz * ny;
        const ly = fz * nx - fx * nz;
        const lz = fx * ny - fy * nx;
        const vl = v[o] * fx + v[o + 1] * fy + v[o + 2] * fz;
        const vs = v[o] * lx + v[o + 1] * ly + v[o + 2] * lz;
        const ref = Math.max(Math.abs(vl), 2.2);
        const kx = (w.omega * R - vl) / ref;
        const ky = -vs / ref;
        // Loose ground lets go later and less suddenly than tarmac.
        const loose = pass ? 0 : clamp((0.95 - w.grip) / 0.25, 0, 1);
        const px = lerp(0.11, 0.19, loose);
        const py = lerp(0.135, 0.21, loose) * (w.front ? 1 : 0.8);
        const sum = Math.sqrt((kx / px) ** 2 + (ky / py) ** 2) + 1e-9;
        const relative = N / Math.max(1, w.preload);
        const peak = 0.98 * (pass ? 0.6 : w.grip) * (w.front ? 0.93 : 1.1) * (1 - 0.07 * clamp(relative - 1, -1, 2));
        const mu = peak * (sum < 1 ? sum * (1.5 - 0.5 * sum * sum) : 0.82 + 0.18 / (0.4 + 0.6 * sum * sum));
        const Fx = (N * mu * (kx / px)) / sum;
        const Fy = (N * mu * (ky / py)) / sum;
        f[o] += nx * N + fx * Fx + lx * Fy;
        f[o + 1] += ny * N + fy * Fx + ly * Fy;
        f[o + 2] += nz * N + fz * Fx + lz * Fy;
        tyre += Fx;
        grip += (N * mu) / (sum * px * ref);
        w.load += N;
        w.slip = Math.max(w.slip, sum * Math.min(1, (Math.abs(vl) + Math.abs(w.omega * R)) * 0.5));
        // The patch is a wheel's radius below the hub. In front that couple rolls the
        // body through the strut; behind, the solid axle takes it.
        const couple = Fy * (lx * q[2] + ly * q[5] + lz * q[8]) * R;
        if (w.front) {
          const roll = couple / 1.5;
          const [on, off] = i & 1 ? [w.outer, w.outerFar] : [w.outerFar, w.outer];
          f[on * 3 + 1] += roll;
          f[off * 3 + 1] -= roll;
        } else {
          const roll = couple / (2 * WHEEL.track);
          f[(BODY_NODES + 3) * 3 + 1] += roll;
          f[(BODY_NODES + 2) * 3 + 1] -= roll;
        }
      }
      // Wheel spin, implicit in the tyre's slope so it cannot chatter.
      const I = w.front ? 1.1 : 1.1 + 0.0009 * ratio * ratio;
      const before = w.omega;
      const free = before + (h / I) * (drivetrain - tyre * R);
      let next = before + (free - before) / (1 + (h * grip * R * R) / I);
      const hold = (h * stopper) / I;
      const stop = clamp(-next, -hold, hold);
      next += stop;
      w.omega = next;
      w.spin = (w.spin + w.omega * h) % (Math.PI * 2);
      // Engine and brakes hang on the chassis, so it feels the opposite torque.
      const react = (drivetrain + (stop * I) / h) / (w.front ? 0.9 : 1.0);
      const p = w.fore * 3;
      const t = w.aft * 3;
      f[p] += q[1] * react;
      f[p + 1] += q[4] * react;
      f[p + 2] += q[7] * react;
      f[t] -= q[1] * react;
      f[t + 1] -= q[4] * react;
      f[t + 2] -= q[7] * react;
    }
    // Air: drag along the body, spread by mass so it cannot bend anything.
    const u = this.velocity;
    const drag = (0.52 * Math.hypot(u[0], u[1], u[2])) / l.totalMass;
    for (let i = 0; i < l.count; i++) {
      const o = i * 3;
      const k = l.mass[i] * drag;
      f[o] -= v[o] * k;
      f[o + 1] -= v[o + 1] * k;
      f[o + 2] -= v[o + 2] * k;
    }
  }

  /** How deep a point is in a shape and the way out. */
  private inside(c: Collider, px: number, py: number, pz: number): boolean {
    const out = this.hit;
    const [ex, ez] = [px - c.x, pz - c.z];
    if (c.shape === "sphere") {
      const ey = py - c.cy;
      const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (d >= c.r || d < 1e-6) return false;
      out.nx = ex / d;
      out.ny = ey / d;
      out.nz = ez / d;
      out.depth = c.r - d;
      return true;
    }
    const roof = c.y1 - py;
    const under = py - c.y0;
    if (roof <= 0 || under <= 0) return false;
    if (c.shape === "circle") {
      const r = Math.max(c.r, PROBE_REACH);
      const d = Math.sqrt(ex * ex + ez * ez);
      if (d >= r) return false;
      if (d < 1e-6 || (roof < r - d && roof < 0.08)) {
        out.nx = out.nz = 0;
        out.ny = 1;
        out.depth = roof;
        return true;
      }
      out.nx = ex / d;
      out.ny = 0;
      out.nz = ez / d;
      out.depth = r - d;
      return true;
    }
    const lx = ex * c.cos - ez * c.sin;
    const lz = ex * c.sin + ez * c.cos;
    const wx = Math.max(c.hx, PROBE_REACH);
    const wz = Math.max(c.hz, PROBE_REACH);
    let gx = wx - Math.abs(lx);
    let gz = wz - Math.abs(lz);
    if (gx <= 0 || gz <= 0) return false;
    let sideX = lx < 0 ? -1 : 1;
    let sideZ = lz < 0 ? -1 : 1;
    // A fence is thinner than a fast car's step: leave on the side the car is on.
    const centre = this.lattice.centre;
    if (wx < 0.3 || wz < 0.3) {
      const [bx, bz] = [centre[0] - c.x, centre[2] - c.z];
      if (wx < 0.3) {
        sideX = bx * c.cos - bz * c.sin < 0 ? -1 : 1;
        gx = wx - lx * sideX;
      }
      if (wz < 0.3) {
        sideZ = bx * c.sin + bz * c.cos < 0 ? -1 : 1;
        gz = wz - lz * sideZ;
      }
    }
    if (roof < gx && roof < gz && roof < 0.1) {
      out.nx = out.nz = 0;
      out.ny = 1;
      out.depth = roof;
    } else if (gx < gz) {
      out.nx = c.cos * sideX;
      out.ny = 0;
      out.nz = -c.sin * sideX;
      out.depth = gx;
    } else {
      out.nx = c.sin * sideZ;
      out.ny = 0;
      out.nz = c.cos * sideZ;
      out.depth = gz;
    }
    return true;
  }

  /** Pushes the hull out of the ground, the site and other vehicles, with friction. */
  private collide(h: number, near: readonly Obstacle[]): void {
    const l = this.lattice;
    const { x, prev, w: im, rot: r } = l;
    const P = this.probes;
    const hit = this.hit;
    for (let i = 0; i < P.count; i++) {
      let px = 0, py = 0, pz = 0, ox = 0, oy = 0, oz = 0, inv = 0; // prettier-ignore
      const e = (i + 1) * P.per;
      for (let k = i * P.per; k < e; k++) {
        const w = P.weight[k];
        const n = P.node[k];
        const o = n * 3;
        px += w * x[o];
        py += w * x[o + 1];
        pz += w * x[o + 2];
        ox += w * (x[o] - prev[o]);
        oy += w * (x[o + 1] - prev[o + 1]);
        oz += w * (x[o + 2] - prev[o + 2]);
        inv += w * w * im[n];
      }
      const a = P.offset[i * 3];
      const b = P.offset[i * 3 + 1];
      const c = P.offset[i * 3 + 2];
      px += r[0] * a + r[1] * b + r[2] * c;
      py += r[3] * a + r[4] * b + r[5] * c;
      pz += r[6] * a + r[7] * b + r[8] * c;
      for (let j = -1; j < near.length; j++) {
        let body: Obstacle | null = null;
        if (j < 0) {
          const plane = this.probeHeight[i];
          if (plane === -Infinity) continue;
          hit.nx = this.probeNormal[i * 3];
          hit.ny = this.probeNormal[i * 3 + 1];
          hit.nz = this.probeNormal[i * 3 + 2];
          hit.depth = plane - (hit.nx * px + hit.ny * py + hit.nz * pz);
          if (hit.depth <= 0) continue;
        } else {
          body = near[j];
          if (body.soft ? !body.soft.touched(px, py, pz, hit) : !this.inside(body.shape, px, py, pz)) continue;
        }
        const { nx, ny, nz } = hit;
        // Velocity of whatever is being hit, at the contact.
        let bx = 0;
        let by = 0;
        let bz = 0;
        let invB = 0;
        let armN = 0;
        const rigid = body?.rigid ?? null;
        if (body?.soft) {
          invB = body.soft.nearestVelocity(NEAR_V);
          [bx, by, bz] = NEAR_V;
        } else if (rigid) {
          const rx = px - rigid.x;
          const rz = pz - rigid.z;
          bx = rigid.vx + rigid.yawRate * rz;
          bz = rigid.vz - rigid.yawRate * rx;
          armN = rz * nx - rx * nz;
          invB = (nx * nx + nz * nz) / rigid.spec.mass + (armN * armN) / rigid.spec.yawInertia;
        }
        const dx = ox - bx * h;
        const dy = oy - by * h;
        const dz = oz - bz * h;
        const closing = -(dx * nx + dy * ny + dz * nz);
        // Never throw a deeply buried probe out in one go.
        const s = Math.min(hit.depth, Math.max(0.006, closing * 1.5));
        const tx = dx + nx * closing;
        const ty = dy + ny * closing;
        const tz = dz + nz * closing;
        const vt = Math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-9;
        const rub = Math.min(1, ((j < 0 ? 0.55 : 0.4) * s) / vt);
        const push = 1 / (inv + invB);
        const cx = (nx * s - tx * rub) * push;
        const cy = (ny * s - ty * rub) * push;
        const cz = (nz * s - tz * rub) * push;
        for (let k = i * P.per; k < e; k++) {
          const n = P.node[k];
          const g = P.weight[k] * im[n];
          x[n * 3] += cx * g;
          x[n * 3 + 1] += cy * g;
          x[n * 3 + 2] += cz * g;
        }
        if (body?.soft) body.soft.takeImpulse(-cx / h, -cy / h, -cz / h);
        else if (rigid) {
          const rx = px - rigid.x;
          const rz = pz - rigid.z;
          rigid.vx -= cx / h / rigid.spec.mass;
          rigid.vz -= cz / h / rigid.spec.mass;
          rigid.yawRate -= (rz * cx - rx * cz) / h / rigid.spec.yawInertia;
          rigid.wake();
        }
        // A probe that only brushes past marks less than one that is pressed in.
        const drag = Math.min(1, s / PRESSED);
        this.scuff[i * 3] += drag * Math.abs(r[0] * tx + r[3] * ty + r[6] * tz);
        this.scuff[i * 3 + 1] += drag * Math.abs(r[1] * tx + r[4] * ty + r[7] * tz);
        this.scuff[i * 3 + 2] += drag * Math.abs(r[2] * tx + r[5] * ty + r[8] * tz);
        this.scuffed += drag * vt;
        const speed = closing / h;
        if (speed > this.impact) {
          this.impact = speed;
          this.impactAt[0] = px;
          this.impactAt[1] = py;
          this.impactAt[2] = pz;
          this.impactBody = body;
        }
        break;
      }
    }
  }

  private readonly pickN = new Int32Array(4);
  private readonly pickD = new Float64Array(4);
  private readonly pickW = new Float64Array(4);

  /** Whether a world point is inside this car as it is now, dents and all. */
  touched(wx: number, wy: number, wz: number, out: { nx: number; ny: number; nz: number; depth: number }): boolean {
    const m = this.lattice;
    const q = m.rot;
    const rc = m.restCentre;
    const [cx, cy, cz] = m.centre;
    const [px, py, pz] = [wx - cx, wy - cy, wz - cz];
    let u = q[0] * px + q[3] * py + q[6] * pz + rc[0];
    let v = q[1] * px + q[4] * py + q[7] * pz + rc[1];
    let t = q[2] * px + q[5] * py + q[8] * pz + rc[2];
    if (Math.abs(u) > 2.4 || v < 0 || v > 1.1 || Math.abs(t) > 0.95) return false;
    // Undo the dents, using the nodes nearest the contact.
    const { pickN: N, pickD: D, pickW: W } = this;
    D.fill(1e9);
    for (let n = 0; n < BODY_NODES; n++) {
      const d = (m.rest[n * 3] - u) ** 2 + (m.rest[n * 3 + 1] - v) ** 2 + (m.rest[n * 3 + 2] - t) ** 2;
      if (d >= D[3]) continue;
      let k = 3;
      for (; k > 0 && D[k - 1] > d; k--) {
        D[k] = D[k - 1];
        N[k] = N[k - 1];
      }
      D[k] = d;
      N[k] = n;
    }
    let sum = 0;
    let ex = 0;
    let ey = 0;
    let ez = 0;
    for (let k = 0; k < 4; k++) {
      const n = N[k] * 3;
      const w = 1 / (D[k] + 0.01);
      W[k] = w;
      sum += w;
      const [a, b, c] = [m.rest[n] - rc[0], m.rest[n + 1] - rc[1], m.rest[n + 2] - rc[2]];
      ex += w * (m.x[n] - cx - (q[0] * a + q[1] * b + q[2] * c));
      ey += w * (m.x[n + 1] - cy - (q[3] * a + q[4] * b + q[5] * c));
      ez += w * (m.x[n + 2] - cz - (q[6] * a + q[7] * b + q[8] * c));
    }
    for (let k = 0; k < 4; k++) W[k] /= sum;
    ex /= sum;
    ey /= sum;
    ez /= sum;
    u -= q[0] * ex + q[3] * ey + q[6] * ez;
    v -= q[1] * ex + q[4] * ey + q[7] * ez;
    t -= q[2] * ex + q[5] * ey + q[8] * ez;
    const d = shellField(u, v, t);
    if (d >= 0) return false;
    const E = 0.02;
    let gx = shellField(u + E, v, t) - shellField(u - E, v, t);
    let gy = (shellField(u, v + E, t) - shellField(u, v - E, t)) * 0.35;
    let gz = shellField(u, v, t + E) - shellField(u, v, t - E);
    const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    gx /= gl;
    gy /= gl;
    gz /= gl;
    out.nx = q[0] * gx + q[1] * gy + q[2] * gz;
    out.ny = q[3] * gx + q[4] * gy + q[5] * gz;
    out.nz = q[6] * gx + q[7] * gy + q[8] * gz;
    out.depth = -d;
    return true;
  }

  /** Velocity and inverse mass of the patch `touched` last found. */
  private nearestVelocity(out: number[]): number {
    const m = this.lattice;
    out[0] = out[1] = out[2] = 0;
    let inv = 0;
    for (let k = 0; k < 4; k++) {
      const n = this.pickN[k];
      const w = this.pickW[k];
      for (let a = 0; a < 3; a++) out[a] += w * m.v[n * 3 + a];
      inv += w * w * m.w[n];
    }
    return inv;
  }

  /** Set when another car has hit this one, so its owner can wake it. */
  struck = false;

  /** Impulse (N·s) into the patch `touched` last found. */
  private takeImpulse(jx: number, jy: number, jz: number): void {
    const m = this.lattice;
    for (let k = 0; k < 4; k++) {
      const n = this.pickN[k];
      const g = this.pickW[k] * m.w[n];
      m.v[n * 3] += jx * g;
      m.v[n * 3 + 1] += jy * g;
      m.v[n * 3 + 2] += jz * g;
    }
    this.struck = true;
  }

  step(dt: number, input: SoftCarInput, near: readonly Obstacle[], bound = Infinity): void {
    const n = Math.max(1, Math.round(dt * RATE));
    const h = dt / n;
    const l = this.lattice;
    this.impact = 0;
    this.impactBody = null;
    this.begin(dt, input);
    for (let s = 0; s < n; s++) {
      this.forces(h, input, near);
      l.integrate(h);
      l.solveBeams(h);
      this.collide(h, near);
      l.finish(h);
      if ((s & 3) === 3) l.fit(2);
    }
    if (Math.abs(l.centre[0]) > bound || Math.abs(l.centre[2]) > bound) this.fence(bound);
    l.fit();
    this.updateVelocity();
    this.updateBounds();
    this.updatePoses();
  }

  /** The edge of the world: the car is stopped there, not crushed. */
  private fence(bound: number): void {
    const l = this.lattice;
    for (const k of [0, 2]) {
      const over = l.centre[k] - clamp(l.centre[k], -bound, bound);
      if (over === 0) continue;
      for (let i = 0; i < l.count; i++) {
        l.x[i * 3 + k] -= over;
        l.v[i * 3 + k] *= 0.2;
      }
    }
  }

  /** How far each body node has moved from where it was built, in car space. */
  shape(out: Float32Array): void {
    const { x, rest, rot: r, centre: c, restCentre: o } = this.lattice;
    for (let i = 0; i < BODY_NODES; i++) {
      const k = i * 3;
      const [dx, dy, dz] = [x[k] - c[0], x[k + 1] - c[1], x[k + 2] - c[2]];
      out[k] = r[0] * dx + r[3] * dy + r[6] * dz + o[0] - rest[k];
      out[k + 1] = r[1] * dx + r[4] * dy + r[7] * dz + o[1] - rest[k + 1];
      out[k + 2] = r[2] * dx + r[5] * dy + r[8] * dz + o[2] - rest[k + 2];
    }
  }

  /** Kinetic energy per kilogram, to tell a car at rest. */
  get restlessness(): number {
    return this.lattice.kineticEnergy() / this.lattice.totalMass;
  }

  freeze(): void {
    this.lattice.v.fill(0);
    this.velocity.fill(0);
    this.speed = 0;
    for (const w of this.wheels) w.omega = w.slip = 0;
    this.updatePoses();
  }
}

const NEAR_V = [0, 0, 0];
