import { ARM, DROOP } from "./roadContact";
import { rollBelt } from "./tyreBelt";
import { Quaternion, Vector3 } from "three";
import type { Lump } from "./debris";
import type { Impact, JoyrideState } from "./model";
import { checkLinks, wheelWell, strikeRim, strut } from "./runningGear";
import {
  CARS,
  hubShift,
  SECTORS,
  compress,
  crushSpace,
  fitFrame,
  newFrame,
  stress,
  type Frame,
} from "./structure";

/** While the driver is in control, the lane, tyre and ride solvers own
 * translation and roll. Solve the structural modes in that moving frame.
 * Their elastic motion, plastic lengths, broken links and rim profile
 * carry over intact if this car later leaves its wheels. */
const origin: Lump = {
  p: new Vector3(),
  v: new Vector3(),
  spin: new Vector3(),
  turn: new Quaternion(),
  half: CARS.mustang.half.clone(),
  s: 0,
  still: 0,
  anchor: new Vector3(),
  rest: false,
};
const delta = new Vector3(),
  q = new Quaternion(),
  temp = new Vector3();
const spec = CARS.mustang;
const threshold = 0.24;

export function loadDriver(
  state: JoyrideState,
  kind: Impact["kind"],
  force: number,
  x: number,
  z: number,
) {
  const game = state.takedown;
  if (!game || game.crash || force < threshold || kind === "tumble" || kind === "missile") return;
  if (!game.rig) {
    game.rig = newFrame("mustang");
    for (const w of game.rig.wheels) w.angle = (state.car.s / spec.radius) % (2 * Math.PI);
  }
  const frame = game.rig;
  frame.time = 0;
  origin.p.setScalar(0);
  origin.turn.identity();
  const under = kind === "crater" || kind === "landing";
  const side = !under && Math.abs(x) > 0.62 && Math.abs(z) < 0.94;
  // Scale from the same normal-speed ranges used for scoring the
  // original knocks. A tap on a breakaway sign cannot buckle a rail.
  const speed =
    force * (kind === "barricade" ? 4 : kind === "wall" ? 13 : kind === "cruiser" ? 9 : 12);
  const energy = 0.5 * spec.mass * speed ** 2 * game.tune.armour;
  if (under) {
    const both = kind === "landing";
    for (const [i, w] of frame.wheels.entries()) {
      if (!both && (w.side * x > 0 || (i < 2 ? z < 0 : z > 0))) continue;
      const at = { x: w.side * spec.track, y: -spec.lift, z: spec.axles[i >> 1] };
      stress(frame, origin, at, energy * (both ? 0.056 : 0.17), { x: 0, y: 1, z: 0 });
      // The bottom of the tyre is its current contact sector.
      strikeRim(frame, at, energy * (both ? 0.12 : 0.44));
    }
  } else {
    const at = {
      x: -x * spec.half.x,
      y: side ? -0.13 : -0.065,
      z: side ? z * 1.83 : Math.sign(z || 1) * spec.half.z,
    };
    stress(frame, origin, at, energy * 0.62);
    if (side) strikeRim(frame, at, energy);
  }
}

/** Keep the cabin reference fixed without anchoring any individual
 * rail. Remove only translation and rotation, retaining elastic waves. */
function coRotate(f: Frame) {
  fitFrame(f, origin);
  q.copy(origin.turn).invert();
  const { x, v } = f.net;
  for (let j = 0; j < x.length; j += 3) {
    delta.fromArray(x, j).sub(origin.p);
    temp.copy(delta).applyQuaternion(q).toArray(x, j);
    delta.sub(f.cg);
    temp.crossVectors(origin.spin, delta).add(origin.v);
    delta.fromArray(v, j).sub(temp).applyQuaternion(q).toArray(v, j);
  }
  for (const load of f.loads)
    delta.fromArray(load.direction).applyQuaternion(q).toArray(load.direction);
}

/** Run after inputs, while the structure is still settling. Inertial
 * forces and the standing weight are already in the ride solution. */
export function settleDriver(state: JoyrideState, dt: number) {
  const f = state.takedown?.rig;
  if (!f) return;
  const { net: n } = f;
  const active = f.time < 0.62 || f.loads.length;
  if (active) {
    // The last solve removed this rigid rotation from every point. A live
    // drive and a scrubbed replay must both start in local coordinates.
    origin.turn.identity();
    const count = f.time < 0.18 ? 6 : 4;
    const h = dt / count;
    for (let step = 0; step < count; step++) {
      if (f.loads.length) compress(f, h);
      for (const w of f.wheels) strut(f, w, h, true);
      n.integrate(h, 0);
      n.solveBeams(h);
      if (n.crushed > 1000) {
        crushSpace(n);
        for (const w of f.wheels) wheelWell(f, w, h, origin.turn);
      }
      n.finish(h);
      for (let i = 0; i < n.v.length; i++) n.v[i] *= 1 - h * 9;
    }
    coRotate(f);
    f.time += dt;
    for (const w of f.wheels) {
      // A broken upright cannot keep following a driven line. Release
      // it in world space on the first free step of the damaged car.
      if (checkLinks(f, w)) f.crippled = true;
      const through = hubShift(f, w, temp).y;
      w.seat = Math.max(-0.08, Math.min(0.13, Math.abs(through) > 0.004 ? through : 0));
    }
  }
  let drag = 0,
    loss = 0,
    pull = 0;
  f.uneven = false;
  for (const [i, w] of f.wheels.entries()) {
    // Store the running position of each upright in the display and
    // hand-off pose. The local beam solve keeps its own elastic deflection
    // in net.x so this travel is never applied twice.
    const { ride } = state;
    const lever = i < 2 ? ARM : -ARM;
    const free = state.airtime > 0;
    const travel = free
      ? -DROOP
      : state.ramp >= 0
        ? 0
        : ride.hub[i] - ride.y - ride.pitch * lever - ride.roll * w.side * spec.track;
    const dy = Math.max(-0.14, Math.min(0.22, travel)) - hubShift(f, w, temp).y;
    for (const j of w.upright) f.offset[j * 3 + 1] += dy;
    const deflated = 1 - w.pressure;
    const radius = spec.radius - w.loss;
    const front = i < 2;
    const locked = state.drifting && !front ? 0.45 : state.lock;
    if (!state.airtime) w.omega = ((1 - locked) * state.car.speed) / radius;
    const load = Math.max(
      0,
      1 + (front ? 0.31 : -0.31) * state.transfer + w.side * state.car.roll * 3,
    );
    w.normalLoad = state.airtime ? 0 : w.roadLoad * load;
    w.slip = Math.abs(w.omega * radius - state.car.speed);
    const corner = Math.max(-0.9, Math.min(0.9, -state.car.steer * 1.7 + state.lateral * 0.09));
    rollBelt(w, spec.radius, dt, w.normalLoad * corner * Math.min(1, state.car.speed / 20));
    // A damaged tyre rolls on its remaining circumference. Sample the
    // actual sector now touching the road, including a recurring flat.
    const k = ((1.5 - w.angle / (2 * Math.PI)) * SECTORS) % SECTORS;
    const a = Math.floor(k),
      b = (a + 1) % SECTORS,
      blend = k - a;
    const runout = w.radial[a] * (1 - blend) + w.radial[b] * blend;
    // The contact has finite length. Filter high-frequency rim lobes
    // through the carcass before exciting the much slower sprung mass.
    const lost = runout * 0.68;
    w.loss += (lost - w.loss) * Math.min(1, dt * 38);
    if (w.loss > 0 || w.seat !== 0 || !w.pressure) f.uneven = true;
    const toe = Math.sign(w.toe) * Math.max(0, Math.abs(w.toe) - 0.019);
    const camber = Math.max(0, Math.abs(w.camber) - 0.045);
    const scuff = Math.min(
      1,
      Math.abs(toe) * 1.9 + camber * 0.65 + deflated * 0.54 + 0.06 * w.failed,
    );
    loss += scuff * 0.16;
    drag += scuff * 0.67;
    pull -= Math.max(-0.22, Math.min(0.22, toe)) * (i < 2 ? 2.8 : -1.45) + w.side * scuff * 0.3;
  }
  f.grip = 1 - Math.min(0.37, loss);
  f.resistance = drag;
  f.pull = pull;
}

/** Apply the unsprung vertical velocities once on transfer. Subtract
 * body velocity at the hub. release() adds it at each individual node. */
export function releaseCorners(state: JoyrideState, f: Frame) {
  const { ride } = state;
  const { v } = f.net;
  for (const [i, w] of f.wheels.entries()) {
    const relative =
      state.airtime || state.ramp >= 0
        ? 0
        : ride.drop[i] - ride.vy - ride.vp * (i < 2 ? ARM : -ARM) - ride.vr * w.side * spec.track;
    const dv = relative - 0.5 * (v[w.inner * 3 + 1] + v[w.outer * 3 + 1]);
    for (const j of w.upright) v[3 * j + 1] += dv;
  }
}
