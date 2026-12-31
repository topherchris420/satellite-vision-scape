import * as fixed from "./deterministic";
import { Matrix3, Matrix4, Quaternion, Vector3 } from "three";
import { Lattice, type Beam } from "../vehicles/softbody/lattice";
import type { Lump } from "./debris";
import type { Vec, WreckKind } from "./model";

/** Model axes are X left, Y up and Z forward, in metres from the original
 * collision centre. Mount locations match the wheel meshes in the garage. */
export const CARS = {
  mustang: {
    half: new Vector3(0.94, 0.62, 2.28),
    lift: 0.66,
    mass: 1650,
    track: 0.757,
    radius: 0.327,
    width: 0.21,
    axles: [1.31, -1.263],
  },
  cruiser: {
    half: new Vector3(0.99, 0.84, 2.38),
    lift: 1,
    mass: 2100,
    track: 0.81,
    radius: 0.4,
    width: 0.29,
    axles: [1.47, -1.48],
  },
  coupe: {
    half: new Vector3(0.97, 0.61, 2.3),
    lift: 0.69,
    mass: 1560,
    track: 0.83,
    radius: 0.337,
    width: 0.265,
    axles: [1.4, -1.34],
  },
  sedan: {
    half: new Vector3(0.9, 0.64, 2.24),
    lift: 0.72,
    mass: 1350,
    track: 0.775,
    radius: 0.325,
    width: 0.215,
    axles: [1.37, -1.33],
  },
  van: {
    half: new Vector3(1, 1, 2.6),
    lift: 1.12,
    mass: 2300,
    track: 0.84,
    radius: 0.335,
    width: 0.215,
    axles: [1.75, -1.45],
  },
  truck: {
    half: new Vector3(1.2, 1.5, 3.9),
    lift: 1.68,
    mass: 8200,
    track: 0.98,
    radius: 0.48,
    width: 0.3,
    axles: [2.85, -1.75, -2.9],
  },
} satisfies Record<
  WreckKind,
  {
    half: Vector3;
    lift: number;
    mass: number;
    track: number;
    radius: number;
    width: number;
    axles: number[];
  }
>;

export const CELL = 5;
export const ROOF = 7 * CELL;
export const DOORS = ROOF + 6;
export const SHELL = DOORS + 12;
export const SECTORS = 16;
export const SKIN = 0.065;
const clamp = (n: number, b: number) => Math.min(b, Math.max(-b, n));
export type Member = "rail" | "cell" | "pillar" | "cross" | "arm" | "steering" | "axle" | "mount";
export type Bar = Beam & { part: Member };
export interface Upright {
  inner: number;
  outer: number;
  tower: number;
  ball: number;
  upper: number;
  knuckle: number;
  /** Points leaving with the wheel, and the inboard subframe pivots. */
  upright: number[];
  pivots: number[];
  /** Indices of the links locating this upright. */
  links: number[];
  /** Nearby end caps, sill and fender members around this arch. */
  arch: number[];
  base: number;
  tunnel: number;
  side: number;
  unsprung: number;
  sprung: number;
  spring: number;
  scale: number;
  travel: number;
}
export interface Wheel extends Upright {
  angle: number;
  omega: number;
  compression: number;
  strutSet: number;
  stroke: number;
  normalLoad: number;
  /** Driven hub height loss and change in spring seat, metres. */
  loss: number;
  seat: number;
  previousLoss: number;
  /** Filtered road reaction per corner while the car is being driven, N. */
  roadLoad: number;
  axialLoad: number;
  camber: number;
  toe: number;
  pressure: number;
  /** Elastic tyre travel and permanent rim runout in material coordinates. */
  radial: Float64Array;
  lateral: Float64Array;
  rubber: Float64Array;
  shear: Float64Array;
  radialSpeed: Float64Array;
  axialSpeed: Float64Array;
  radialResponse: number;
  axialResponse: number;
  flexing: boolean;
  detached: boolean;
  failed: number;
  /** Impact energy spent bending the rim and strut, joules. */
  work: number;
  slip: number;
}
interface Layout {
  rest: number[];
  masses: number[];
  beams: Bar[];
  mounts: Upright[];
}
const designs = new Map<WreckKind, Layout>();

/** Seven bulkheads. Each carries two sills, the transmission tunnel and two
 * waist rails. Triangulated panels transfer shear. The end rails yield sooner
 * than the sill/roof cage. The final six points follow the A, B and C pillars. */
export function layout(kind: WreckKind): Layout {
  const saved = designs.get(kind);
  if (saved) return saved;
  const { half, lift, axles, mass, track, radius } = CARS[kind];
  const { x: w, y: h, z: l } = half;
  const tall = kind === "truck" || kind === "van";
  const rear = axles[axles.length - 1];
  const stations = [-l + SKIN, rear, -0.39 * l, 0, 0.36 * l, axles[0], l - SKIN];
  const rest: number[] = [],
    masses: number[] = [],
    beams: Bar[] = [],
    mounts: Upright[] = [];
  const add = (x: number, y: number, z: number, m: number) => {
    rest.push(x, y - lift, z);
    return masses.push(m) - 1;
  };
  const scale = Math.fround(Math.pow(mass / 1650, 0.72));
  const bar = (
    a: number,
    b: number,
    part: Member,
    k: number,
    yieldStrain: number,
    limit = Infinity,
    damp = 0.052,
  ) =>
    beams.push({
      a,
      b,
      part,
      stiffness: k * 1e6 * scale,
      yield: yieldStrain,
      limit,
      damping: damp,
    }) - 1;
  const deck = radius * 0.77;
  for (const [s, z] of stations.entries()) {
    const tip = s === 0 || s === 6;
    const span = (w - SKIN) * (tip ? 0.91 : s === 1 || s === 5 ? 0.875 : 0.81);
    const waist = (tall && s < 5 ? 1.34 : 0.96) * lift + (tip ? 0.025 : 0.135);
    // More engine mass between the front towers, less at either overhang.
    const weight = [0.44, 1.35, 1.2, 1.15, 1.32, 1.78, 0.48][s];
    const a = add(span, deck, z, weight);
    add(-span, deck, z, weight);
    add(0, deck, z, weight * (s === 5 ? 2.35 : 1.05));
    add(span, waist, z, weight * 0.84);
    add(-span, waist, z, weight * 0.84);
    const stiff = tip ? 1.28 : 1.6;
    for (const [i, j] of [
      [0, 2],
      [1, 2],
      [0, 3],
      [1, 4],
      [3, 4],
      [2, 3],
      [2, 4],
    ])
      bar(
        a + i,
        a + j,
        "cross",
        (i === 0 && j === 3) || (i === 1 && j === 4) ? stiff * 1.4 : stiff * 0.42,
        tip ? 0.026 : 0.017,
      );
    if (!s) continue;
    const end = s === 1 || s === 6;
    const cell = s === 3 || s === 4;
    const strength = end ? 1 : cell ? 6.6 : 2.8;
    for (let i = 0; i < CELL; i++)
      bar(
        a + i - CELL,
        a + i,
        cell ? "cell" : "rail",
        strength,
        cell ? 0.048 : end ? 0.035 : 0.043,
      );
    for (const [i, j] of [
      [0, 2],
      [2, 1],
      [1, 2],
      [2, 0],
      [0, 3],
      [3, 0],
      [1, 4],
      [4, 1],
      [3, 4],
      [4, 3],
    ])
      bar(
        a + i - CELL,
        a + j,
        "cross",
        strength * (Math.abs(i - j) === 3 ? 0.43 : 0.22),
        0.024,
        cell ? 0.78 : 0.54,
      );
  }
  for (let s = 0; s < 3; s++) {
    const z = (tall ? [-0.89, 0, 0.58] : [-0.47, -0.08, 0.27])[s] * l;
    const left = add(0.79 * w, lift + h - SKIN, z, 0.51);
    add(-0.79 * w, lift + h - SKIN, z, 0.51);
    bar(left, left + 1, "pillar", 3.3, 0.034);
    for (const sign of [0, 1]) {
      const i = left + sign;
      const base = (s + 2) * CELL + 3 + sign;
      bar(i, base, "pillar", 3.2, 0.043);
      bar(i, base + (s === 2 ? CELL : -CELL), "pillar", 1.9, 0.033, 0.68);
      bar(i, base + (sign ? -1 : 1), "pillar", 0.82, 0.022, 0.63);
      if (s) {
        bar(i, i - 2, "cell", 4.3, 0.038);
        bar(i, i - 2 + (sign ? -1 : 1), "pillar", 1.38, 0.03, 0.5);
      }
    }
  }
  // Outboard sills and belt beams bridge the gaps between pillars. A
  // lateral strike first collapses the door cross-section, then loads the
  // much stronger inner sill and floor rails that locate the safety cell.
  for (let s = 2; s <= 4; s++) {
    for (const hand of [0, 1]) {
      const base = s * CELL + hand;
      const x = (hand ? -1 : 1) * (w - SKIN);
      const sill = add(x, deck, stations[s], 0.31);
      const belt = add(x, rest[(base + 3) * 3 + 1] + lift, stations[s], 0.24);
      bar(sill, belt, "pillar", 1.64, 0.028);
      for (const [i, j] of [
        [sill, base],
        [belt, base + 3],
      ]) {
        bar(i, j, "cross", 2.05, 0.061);
        bar(i, i === sill ? base + 3 : base, "cross", 0.82, 0.022, 0.44);
        if (s > 2) bar(i, i - 4, "rail", 1.86, 0.021);
        if (s !== 3) bar(i, j + (s === 2 ? -CELL : CELL), "rail", 0.92, 0.035, 0.39);
        else bar(i, j - CELL, "cross", 0.61, 0.019, 0.46);
      }
      bar(belt, ROOF + 2 * (s - 2) + hand, "pillar", 1.16, 0.024, 0.47);
    }
  }
  const unsprung = kind === "truck" ? 106 : kind === "cruiser" ? 57 : kind === "van" ? 54 : 42;
  const sprung = mass - unsprung * axles.length * 2;
  const free = new Set<number>();
  for (const [k, z] of axles.entries())
    for (const hand of [0, 1]) {
      const side = hand === 0 ? 1 : -1;
      const station = k === 0 ? 5 : k === axles.length - 1 ? 1 : 2;
      const base = station * CELL,
        tower = base + hand + 3;
      // Two lower wishbone bushes and the upper pickup are carried by
      // the crossmember. They move and crush with it. The forward bush
      // isn't anchored to the bumper itself.
      const pivots = [
        add(side * track * 0.42, radius * 0.64, z + 0.24, 0.56),
        add(side * track * 0.42, radius * 0.64, z - 0.24, 0.56),
        add(side * track * 0.45, radius * 1.43, z + 0.15, 0.37),
        add(side * track * 0.45, radius * 1.43, z - 0.18, 0.37),
        add(side * track * 0.437, radius * 1.014, z - 0.139, 0.42),
      ];
      const [front, aft, high, back, rack] = pivots;
      const mid = base + 2;
      for (const [i, anchor] of [
        [front, mid + CELL],
        [aft, mid - CELL],
      ]) {
        bar(i, mid, "mount", 4.2, 0.055);
        bar(i, base + hand, "mount", 4.2, 0.055);
        bar(i, i === front ? high : back, "mount", 3.6, 0.042);
        bar(i, anchor, "mount", 1.1, 0.038, 0.35);
      }
      bar(front, aft, "mount", 5.1, 0.046);
      bar(high, mid, "mount", 3.1, 0.057);
      bar(high, tower, "mount", 3.7, 0.056);
      bar(high, base + hand, "mount", 3.8, 0.054);
      bar(back, high, "mount", 4.2, 0.046);
      bar(back, tower, "mount", 3.6, 0.049);
      bar(back, mid, "mount", 3.6, 0.052);
      bar(back, base + hand, "mount", 3.4, 0.058);
      for (const pickup of [aft, high, back, mid, base + hand])
        bar(rack, pickup, "mount", 3.4, 0.055, 0.42);
      // Non-coplanar upright. Both bearings, upper and lower ball joints
      // and steering arm can move. Nothing prescribes camber or toe.
      const inner = add(side * (track - 0.117), radius, z, unsprung * 0.31);
      const outer = add(side * (track + 0.117), radius, z, unsprung * 0.31);
      const ball = add(side * (track - 0.105), radius * 0.61, z + 0.012, unsprung * 0.14);
      const upper = add(side * (track - 0.135), radius * 1.45, z - 0.016, unsprung * 0.14);
      const knuckle = add(side * (track - 0.092), radius * 0.95, z - 0.142, unsprung * 0.1);
      const upright = [inner, outer, ball, upper, knuckle];
      for (const i of upright) free.add(i);
      for (let i = 1; i < upright.length; i++)
        for (let j = 0; j < i; j++)
          bar(upright[i], upright[j], "axle", i === 1 ? 14 : 7.2, 0.071, Infinity, 0.095);
      const links = [
        bar(ball, front, "arm", 3.9, 0.031, 0.27),
        bar(ball, aft, "arm", 3.9, 0.031, 0.27),
        bar(upper, high, "arm", 3.6, 0.035, 0.29),
        bar(knuckle, rack, "steering", 3.2, 0.023, 0.225),
        bar(upper, back, "arm", 3.6, 0.035, 0.29),
        bar(inner, mid, "axle", 0.37, 0.071, 0.29),
        // A longitudinal radius link also resists steering kickback.
        // The trailing axle has no steering rack and is stiffer in toe.
        bar(
          outer,
          k === 0 ? base - CELL + hand : 3 * CELL + hand,
          "arm",
          k === 0 ? 0.14 : 0.28,
          0.049,
          0.21,
        ),
      ];
      const arch = [];
      for (let i = 0; i < SHELL; i++) {
        const j = i * 3,
          d = Math.abs(rest[j + 2] - z);
        // Omit the arch opening and the opposite side of the car.
        if (
          d > radius + 0.035 &&
          d < 1.7 &&
          Math.abs(rest[j] - side * track) < 0.49 &&
          Math.abs(rest[j + 1] + lift - radius) < radius + 0.22
        )
          arch.push(i);
      }
      const load = sprung / (axles.length * 2);
      mounts.push({
        inner,
        outer,
        ball,
        upper,
        knuckle,
        tower,
        upright,
        pivots,
        links,
        arch,
        base: base + hand,
        tunnel: mid,
        side,
        unsprung,
        sprung: load,
        scale: Math.fround((load / 370) ** 0.72),
        spring: load * (2 * Math.PI * 1.6) ** 2,
        travel: tall ? 0.145 : 0.105,
      });
    }
  const normalization = sprung / masses.reduce((a, b, i) => a + (free.has(i) ? 0 : b), 0);
  for (let i = 0; i < masses.length; i++) if (!free.has(i)) masses[i] *= normalization;
  const design = { rest, masses, beams, mounts };
  designs.set(kind, design);
  return design;
}

interface Crush {
  /** Normalised pressure distribution on the exposed material. */
  weights: Float64Array;
  direction: number[];
  speed: number;
  mass: number;
  travel: number;
  depth: number;
  age: number;
}

export interface Frame {
  loads: Crush[];
  centre: Vector3;
  /** Mass centre relative to the visual origin, in world axes. */
  cg: Vector3;
  inverse: Matrix3;
  kind: WreckKind;
  net: Lattice;
  wheels: Wheel[];
  /** Displacement from the undeformed model, with global rotation removed. */
  offset: Float32Array;
  /** Pose last handed to the car-to-car contact solver. */
  p: Vector3;
  v: Vector3;
  spin: Vector3;
  mass: number;
  lost: number;
  time: number;
  severity: number;
  sliding: boolean;
  steer: number;
  grip: number;
  resistance: number;
  pull: number;
  crippled: boolean;
  uneven: boolean;
}

export function newFrame(kind: WreckKind): Frame {
  const { rest, masses, beams, mounts } = layout(kind);
  return {
    kind,
    loads: [],
    centre: new Vector3(),
    cg: new Vector3(),
    inverse: new Matrix3(),
    net: new Lattice(rest, masses, beams),
    offset: new Float32Array(rest.length),
    wheels: mounts.map((m) => ({
      ...m,
      angle: 0,
      omega: 0,
      compression: 0,
      strutSet: 0,
      stroke: 0,
      normalLoad: 0,
      seat: 0,
      loss: 0,
      previousLoss: 0,
      roadLoad: (m.sprung + m.unsprung) * 9.81,
      axialLoad: 0,
      camber: 0,
      toe: 0,
      pressure: 1,
      detached: false,
      failed: 0,
      work: 0,
      slip: 0,
      radial: new Float64Array(SECTORS),
      lateral: new Float64Array(SECTORS),
      rubber: new Float64Array(SECTORS),
      shear: new Float64Array(SECTORS),
      radialSpeed: new Float64Array(SECTORS),
      axialSpeed: new Float64Array(SECTORS),
      radialResponse: 0,
      axialResponse: 0,
      flexing: false,
    })),
    p: new Vector3(),
    v: new Vector3(),
    spin: new Vector3(),
    mass: CARS[kind].mass,
    lost: 0,
    time: 0,
    severity: 0,
    sliding: false,
    steer: 0,
    grip: 1,
    resistance: 0,
    pull: 0,
    crippled: false,
    uneven: false,
  };
}

const r = new Vector3(),
  t = new Vector3(),
  dv = new Vector3(),
  dw = new Vector3(),
  dp = new Vector3();
const ex = new Vector3(),
  ey = new Vector3(),
  ez = new Vector3(),
  inv = new Quaternion();
const inertia = new Matrix3(),
  cm = new Vector3(),
  linear = new Vector3(),
  angular = new Vector3();
const axes = new Matrix4();
const lo = new Vector3(),
  hi = new Vector3();
const speed = new Vector3();

/** Initialise the nodes with the velocity at their actual lever arm. Can
 * also transfer a damaged, still-driveable frame to free flight. */
export function release(f: Frame, body: Lump, wheelSpeed: number, carry = false) {
  const { net: n } = f;
  for (let i = 0; i < n.x.length; i += 3) {
    r.fromArray(n.rest, i).add(t.fromArray(f.offset, i)).applyQuaternion(body.turn);
    r.add(body.p).toArray(n.x, i);
  }
  momentum(f, n.v);
  f.cg.subVectors(cm, body.p);
  f.inverse.copy(inertia);
  for (let i = 0; i < n.x.length; i += 3) {
    r.fromArray(n.x, i).sub(cm);
    t.crossVectors(body.spin, r).add(body.v);
    if (carry) t.add(speed.fromArray(n.v, i).applyQuaternion(body.turn));
    t.toArray(n.v, i);
  }
  if (carry) {
    f.time = 0;
    for (const load of f.loads)
      r.fromArray(load.direction).applyQuaternion(body.turn).toArray(load.direction);
  } else for (const w of f.wheels) w.omega = wheelSpeed / CARS[f.kind].radius;
  remember(f, body);
}

function remember(f: Frame, b: Lump) {
  f.p.copy(b.p);
  f.v.copy(b.v);
  f.spin.copy(b.spin);
}

/** External changes (contact impulses, penetration correction or a ram)
 * move all the masses. Positional corrections never become velocities. */
export function reconcile(f: Frame, b: Lump) {
  const { net: n } = f;
  dp.subVectors(b.p, f.p);
  dv.subVectors(b.v, f.v);
  dw.subVectors(b.spin, f.spin);
  if (dp.lengthSq() + dv.lengthSq() + dw.lengthSq() === 0) return;
  for (let i = 0; i < n.x.length; i += 3) {
    r.fromArray(n.x, i).sub(f.p).sub(f.cg);
    t.crossVectors(dw, r).add(dv);
    n.v[i] += t.x;
    n.v[i + 1] += t.y;
    n.v[i + 2] += t.z;
    n.x[i] += dp.x;
    n.x[i + 1] += dp.y;
    n.x[i + 2] += dp.z;
  }
  remember(f, b);
}

/** Fit linear and angular momentum about the mass centre, solving the
 * actual 3x3 inertia tensor. A separated upright no longer contributes. */
function momentum(f: Frame, velocity: Float64Array) {
  const { x, mass } = f.net;
  cm.setScalar(0);
  linear.setScalar(0);
  angular.setScalar(0);
  for (let i = 0; i < mass.length; i++) {
    const m = mass[i];
    cm.addScaledVector(r.fromArray(x, i * 3), m);
    linear.addScaledVector(t.fromArray(velocity, i * 3), m);
  }
  cm.multiplyScalar(1 / f.mass);
  linear.multiplyScalar(1 / f.mass);
  let xx = 0,
    yy = 0,
    zz = 0,
    xy = 0,
    xz = 0,
    yz = 0;
  for (let i = 0; i < mass.length; i++) {
    const m = mass[i];
    r.fromArray(x, i * 3).sub(cm);
    t.fromArray(velocity, i * 3).sub(linear);
    angular.addScaledVector(speed.crossVectors(r, t), m);
    xx += m * r.x * r.x;
    yy += m * r.y * r.y;
    zz += m * r.z * r.z;
    xy -= m * r.x * r.y;
    xz -= m * r.x * r.z;
    yz -= m * r.y * r.z;
  }
  angular.applyMatrix3(inertia.set(yy + zz, xy, xz, xy, xx + zz, yz, xz, yz, xx + yy).invert());
}

/** Refit after each compliant contact step. Locked wheels and detached
 * uprights have different participating inertia. */
export function massProperties(
  f: Frame,
  c: Vector3,
  omega: Vector3,
  inverse: Matrix3,
  speed: Vector3,
) {
  momentum(f, f.net.v);
  c.copy(cm);
  omega.copy(angular);
  inverse.copy(inertia);
  speed.copy(linear);
}

/** The lane solver already exchanged the cars' bulk momenta.
 * Couple the dissipated share to the struck material through an inelastic
 * moving platen. Its mass and speed give it a finite work budget. It can
 * press on the material over many substeps, but never pull it back out. */
export function stress(f: Frame, b: Lump, local: Vec, joules: number, normal?: Vec) {
  if (joules <= 0) return;
  const n = f.net;
  const target = new Vector3().copy(local).applyQuaternion(b.turn).add(b.p);
  const half = CARS[f.kind].half;
  const load = normal
    ? new Vector3().copy(normal)
    : new Vector3(local.x / half.x, local.y / half.y, local.z / half.z);
  if (!normal)
    load
      .set(load.x * load.x * load.x, load.y * load.y * load.y, load.z * load.z * load.z)
      .negate()
      .applyQuaternion(b.turn);
  if (load.lengthSq() < 1e-8) return;
  load.normalize();
  const width = 0.48 + Math.min(0.48, Math.sqrt(joules / f.mass) * 0.062);
  const weight = new Float64Array(n.count);
  let sum = 0;
  for (let i = 0; i < n.count; i++) {
    const d = r.fromArray(n.x, 3 * i).sub(target);
    const depth = d.dot(load);
    const radius2 = Math.max(0, d.lengthSq() - depth * depth);
    const k = n.mass[i]
      ? fixed.exp(-0.5 * ((depth * depth) / 0.176 ** 2 + radius2 / (width * width)))
      : 0;
    weight[i] = k;
    sum += k;
  }
  if (sum < 1e-8) return;
  for (let i = 0; i < n.count; i++) weight[i] /= sum;
  const mass = f.mass * 0.32;
  const end = Math.abs(local.z) > half.z * 0.7;
  f.loads.push({
    weights: weight,
    direction: load.toArray(),
    mass,
    speed: Math.min(68, Math.sqrt((2 * joules) / mass)),
    travel: 0,
    depth: end ? half.z * 0.56 : half.x * 0.56,
    age: 0,
  });
  b.rest = false;
  b.still = 0;
}

const push = new Vector3();
/** Project the pressure field off all six rigid modes. The remaining
 * internal impulse has zero resultant and zero moment. The reciprocal of
 * its effective mass is the mass-weighted squared norm of that field. */
export function compress(f: Frame, h: number) {
  const n = f.net,
    field = n.f;
  for (let j = f.loads.length - 1; j >= 0; j--) {
    const platen = f.loads[j];
    const { weights } = platen;
    push.fromArray(platen.direction);
    for (let i = 0; i < n.count; i++)
      r.copy(push)
        .multiplyScalar(weights[i] * n.w[i])
        .toArray(field, i * 3);
    momentum(f, field);
    let inv = 0,
      closing = platen.speed;
    for (let i = 0; i < n.count; i++) {
      const o = i * 3,
        m = n.mass[i];
      if (!m) continue;
      r.fromArray(n.x, o).sub(cm);
      t.fromArray(field, o).sub(linear).sub(speed.crossVectors(angular, r)).toArray(field, o);
      inv += m * t.lengthSq();
      closing -= m * t.dot(speed.fromArray(n.v, o));
    }
    if (closing > 0) {
      const impulse = closing / (inv + 1 / platen.mass);
      for (let i = 0; i < field.length; i++) n.v[i] += field[i] * impulse;
      platen.speed -= impulse / platen.mass;
    }
    field.fill(0);
    platen.travel += platen.speed * h;
    platen.age += h;
    if (platen.speed <= 0.02 || platen.travel > platen.depth || platen.age > 0.115)
      f.loads.splice(j, 1);
  }
}

const mid = new Vector3();
function mean(x: Float64Array, a: number, b: number, out: Vector3) {
  return out
    .fromArray(x, 3 * a)
    .add(mid.fromArray(x, 3 * b))
    .multiplyScalar(0.5);
}

/** The shell defines the pose, never the other way round. Fit the axes to
 * the passenger cell, so losing a wheel or a bumper cannot tip the camera. */
export function fitFrame(f: Frame, b: Lump) {
  const { net: n } = f;
  const { x, rest } = n;
  const spec = CARS[f.kind];
  mean(x, 20, 21, ez)
    .sub(mean(x, 10, 11, ex))
    .normalize();
  mean(x, 10, 20, ex).sub(mean(x, 11, 21, ey));
  ey.crossVectors(ez, ex).normalize();
  ex.crossVectors(ey, ez).normalize();
  axes.makeBasis(ex, ey, ez);
  if (axes.determinant() > 0.98) b.turn.setFromRotationMatrix(axes).normalize();
  inv.copy(b.turn).invert();
  momentum(f, n.v);
  b.v.copy(linear);
  b.spin.copy(angular);
  // Locate the reference at the mean of the fixed safety-cell points.
  b.p.setScalar(0);
  for (let i = 10; i < 25; i++)
    b.p.add(r.fromArray(x, i * 3).sub(t.fromArray(rest, i * 3).applyQuaternion(b.turn)));
  b.p.multiplyScalar(1 / 15);
  f.cg.subVectors(cm, b.p);
  f.inverse.copy(inertia);
  lo.setScalar(Infinity);
  hi.setScalar(-Infinity);
  let severity = 0;

  for (let i = 0; i < n.count; i++) {
    const o = i * 3;
    r.fromArray(x, o).sub(b.p).applyQuaternion(inv);
    if (i < SHELL) {
      lo.min(r);
      hi.max(r);
      severity = Math.max(severity, n.damage[i]);
    }
    r.sub(t.fromArray(rest, o)).toArray(f.offset, o);
  }
  lo.addScalar(-SKIN);
  hi.addScalar(SKIN);
  for (const w of f.wheels) {
    if (w.detached) continue;
    r.fromArray(x, w.outer * 3)
      .sub(t.fromArray(x, w.inner * 3))
      .applyQuaternion(inv)
      .normalize()
      .multiplyScalar(w.side);
    w.toe = clamp(-fixed.atan2(r.z, r.x), 1.5);
    w.camber = clamp(fixed.asin(clamp(r.y, 1)), 1.5);
    const radius = spec.radius;
    const reach = (u: number) =>
      Math.abs(u) * spec.width * 0.5 + radius * Math.sqrt(Math.max(0, 1 - u * u));
    const hw = reach(r.x),
      hh = reach(r.y),
      hl = reach(r.z);
    mean(x, w.outer, w.inner, r).sub(b.p).applyQuaternion(inv);
    lo.min(t.set(r.x - hw, r.y - hh + w.compression, r.z - hl));
    hi.max(t.set(r.x + hw, r.y + hh, r.z + hl));
  }
  f.centre.addVectors(hi, lo).multiplyScalar(0.5);
  b.half.subVectors(hi, lo).multiplyScalar(0.5);
  f.severity = severity;
  remember(f, b);
}

/** A folded crush box still takes up space. Stop successive bulkheads
 * from passing through one another or through the engine cradle. Clamp
 * to the closing displacement over this substep, so the unilateral stop
 * can remove energy but cannot launch a deeply folded nose. */
export function crushSpace(n: Lattice) {
  const { x, rest } = n;
  ez.fromArray(x, 22 * 3)
    .sub(t.fromArray(x, 12 * 3))
    .normalize();
  for (let i = 0; i < ROOF - CELL; i++) {
    const fraction = i < 5 || i >= 25 ? 0.21 : i < 10 || i >= 20 ? 0.42 : 0.53;
    stop(n, i, i + CELL, ez, (rest[(i + CELL) * 3 + 2] - rest[i * 3 + 2]) * fraction);
  }
  ex.fromArray(x, 15 * 3)
    .sub(t.fromArray(x, 16 * 3))
    .normalize();
  ey.crossVectors(ez, ex).normalize();
  for (let s = 0; s < 3; s++) {
    for (let hand = 0; hand < 2; hand++) {
      const base = (s + 2) * CELL + hand;
      const sill = DOORS + 4 * s + 2 * hand,
        roof = ROOF + 2 * s + hand;
      for (let i = 0; i < 2; i++) {
        const inner = base + i * 3,
          outer = sill + i;
        stop(n, hand ? outer : inner, hand ? inner : outer, ex, 0.028);
      }
      // Even completely collapsed pillars cannot put the roof through the floor.
      stop(n, base, roof, ey, 0.13);
    }
  }
}

function stop(n: Lattice, left: number, right: number, axis: Vector3, limit: number) {
  const { x, prev, w } = n;
  const a = 3 * left,
    b = 3 * right;
  const gap =
    (x[b] - x[a]) * axis.x + (x[b + 1] - x[a + 1]) * axis.y + (x[b + 2] - x[a + 2]) * axis.z;
  if (gap >= limit) return;
  const was =
    (prev[b] - prev[a]) * axis.x +
    (prev[b + 1] - prev[a + 1]) * axis.y +
    (prev[b + 2] - prev[a + 2]) * axis.z;
  if (was <= gap) return;
  const step = Math.min(was - gap, (limit - gap) * 0.82) / (w[left] + w[right]);
  const da = step * w[left],
    db = step * w[right];
  x[a] -= axis.x * da;
  x[a + 1] -= axis.y * da;
  x[a + 2] -= axis.z * da;
  x[b] += axis.x * db;
  x[b + 1] += axis.y * db;
  x[b + 2] += axis.z * db;
}

/** The bearing centre is halfway between both ends of the spindle. */
export function hubShift(f: Frame, w: Wheel, v: Vector3) {
  const d = f.offset,
    a = w.inner * 3,
    b = w.outer * 3;
  return v.set((d[a] + d[b]) * 0.5, (d[a + 1] + d[b + 1]) * 0.5, (d[a + 2] + d[b + 2]) * 0.5);
}
