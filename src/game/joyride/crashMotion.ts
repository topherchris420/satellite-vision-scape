import * as fixed from "./deterministic";
import { Matrix3, Quaternion, Vector3 } from "three";
import { CONTAINERS, curvature, heading, HALF_WIDTH, RAMPS, rightEdge, YARD } from "./course";
import { roadHeight, roadSlope, SKIRT } from "./craters";
import type { GroundContact } from "./debris";
import type { JoyrideState, Wreck } from "./model";
import { checkLinks, wheelWell, hubAt, separate, strut, wheelContact } from "./runningGear";
import {
  CARS,
  compress,
  crushSpace,
  fitFrame,
  reconcile,
  SHELL,
  SKIN,
  type Frame,
  type Wheel,
} from "./structure";

/** XPBD structural clock. This also keeps an 80 m/s impact within a tyre
 * radius per substep. Contacts respond at this rate, independent of drawing. */
export const SUBSTEPS = 6;
const YARD_WALLS = [
  ...CONTAINERS.map((b) => ({ ...b, height: 2.6 })),
  {
    s: (YARD.split + YARD.rejoin) / 2,
    x: YARD.divider,
    length: (YARD.rejoin - YARD.split) / 2,
    width: YARD.half - 1,
    height: 1.1,
  },
];
const point = new Vector3(),
  normal = new Vector3(),
  speed = new Vector3(),
  slide = new Vector3();
const back = new Quaternion(),
  inertia = new Matrix3();
const rail = new Vector3(),
  floor = new Vector3();
const eps = 0.0001;

/** A skin node against a plane. Use split position correction. It does not
 * appear in v and cannot turn deep initial overlap into a launch. The shell
 * itself stores the elastic rebound. There is no second spring in the wall. */
function steel(f: Frame, i: number, distance: number, wet: boolean) {
  const o = 3 * i;
  const { x, v, mass } = f.net;
  const depth = SKIN - distance;
  if (depth < 0) return 0;
  if (depth > eps) {
    const bias = Math.min(0.07, (depth - eps) * 0.92);
    x[o] += normal.x * bias;
    x[o + 1] += normal.y * bias;
    x[o + 2] += normal.z * bias;
  }
  const vn = speed.fromArray(v, o).dot(normal);
  if (vn >= 0) return 0;
  const dv = vn < -1 ? -vn * 1.035 : -vn;
  slide.copy(speed).addScaledVector(normal, -vn);
  speed.addScaledVector(normal, dv);
  speed.sub(slide.clampLength(0, dv * (wet ? 0.56 : 0.7))).toArray(v, o);
  return dv * mass[i];
}

/** Loads at the actual contact patches, combined by impulse for the
 * microphone, sparks and bodywork. The floor and rail stay separate. */
export function advanceFrame(
  state: JoyrideState,
  w: Wreck,
  dt: number,
  contact: GroundContact,
  coupled = false,
) {
  const { frame: f, body: b } = w;
  reconcile(f, b);
  const game = state.takedown!;
  const { net: n, wheels } = f;
  const { x, v } = n;
  const spec = CARS[w.kind];
  const wet = !game.dry;
  const line = heading(b.s),
    sin = fixed.sin(line),
    cos = fixed.cos(line);
  const curve = curvature(b.s),
    ratio = 1 / Math.max(0.5, 1 - w.x * curve);
  const yard = b.s > YARD.start - 8 && b.s < YARD.end + 8;
  const ramp = RAMPS.find((r) => b.s > r.s - r.length - 7 && b.s < r.s + 7);
  const uneven = state.craters.some((c) => Math.abs(b.s - c.s) < 7 + c.radius * SKIRT * 1.18);
  // Only simulation state selects the fixed subdivision. Impacts and
  // fast motion use 720 Hz. Smooth sliding runs at 360 Hz.
  // Static friction holds resting contacts after the oscillation decays.
  const transient =
    f.loads.length ||
    f.time < 0.28 ||
    Math.abs(b.v.y) > 1.7 ||
    b.spin.lengthSq() > 4 ||
    Math.abs(w.across) > 5 ||
    ((yard || ramp || uneven) && b.v.lengthSq() > 25);
  const settling =
    !transient && !coupled && f.time > 2.5 && b.v.lengthSq() < 1 && b.spin.lengthSq() < 1;
  const count = coupled || transient ? SUBSTEPS : 3;
  const h = dt / count;
  f.steer = game.crash?.wreck === w ? state.car.steer : 0;
  // Broadside or roof-first, a vehicle exposes much more area to the
  // air than it does nose-first. Cd × projected area of the current
  // extents. Apply at each node so tumbling also loses angular momentum.
  const wind = speed.copy(b.v).applyQuaternion(back.copy(b.turn).invert());
  const { x: width, y: height, z: length } = b.half;
  const cdA =
    4 *
    (Math.abs(wind.z) * width * height * 0.34 +
      Math.abs(wind.x) * length * height * 0.94 +
      Math.abs(wind.y) * width * length * 1.05);
  const drag = 1 - (0.5 * 1.16 * cdA * h) / f.mass;
  let onFloor = 0,
    onRail = 0;
  f.sliding = false;
  rail.setScalar(0);
  floor.setScalar(0);
  const touch = (i: number, wheel: Wheel | undefined, distance: number) => {
    const push = wheel
      ? wheelContact(f, wheel, b.turn, normal, distance, h, wet, settling)
      : steel(f, i, distance, wet);
    if (push <= 0) return;
    const wall = normal.y === 0;
    if (!wheel && !wall) f.sliding = true;
    (wall ? rail : floor).addScaledVector(point, push).addScaledVector(normal, -distance * push);
    if (wall) onRail += push;
    else onFloor += push;
  };
  function substep() {
    if (f.loads.length) compress(f, h);
    for (const wheel of wheels) if (!wheel.detached) strut(f, wheel, h);
    for (let j = 0; j < v.length; j++) v[j] *= drag;
    n.integrate(h);
    n.solveBeams(h, !settling);
    if (n.crushed > 1000) {
      crushSpace(n);
      for (const w of f.wheels) wheelWell(f, w, h, b.turn);
    }
    n.finish(h);
    for (let i = 0; i < SHELL + wheels.length; i++) {
      const wheel = i >= SHELL ? wheels[i - SHELL] : undefined;
      if (wheel) {
        if (wheel.detached) {
          // The removed masses have no links to the car. Keep their
          // placeholders bounded for a long replay.
          for (const k of wheel.upright) {
            b.p.toArray(x, k * 3);
            v.fill(0, k * 3, k * 3 + 3);
          }
          continue;
        }
        hubAt(x, wheel, point);
      } else point.fromArray(x, i * 3);
      const dx = point.x - b.p.x,
        dz = point.z - b.p.z;
      const along = dx * sin - dz * cos;
      const cs = b.s + along * ratio;
      const cx = w.x + dx * cos + dz * sin - 0.5 * curve * along * along * ratio;
      const bound = wheel ? spec.radius + spec.width * 0.5 : SKIN;
      // A curved road moves the rail normal too.
      const a = curve * along * ratio;
      const sn = sin + cos * a,
        co = cos - sin * a;
      const right = yard ? rightEdge(cs) : HALF_WIDTH;
      if (cx < -HALF_WIDTH + bound || cx > right - bound) {
        const side = cx > 0 ? -1 : 1;
        const slope = cx > 0 && yard ? (rightEdge(cs + 0.05) - rightEdge(cs - 0.05)) * 10 : 0;
        normal.set(side * co + slope * sn, 0, side * sn - slope * co).normalize();
        touch(i, wheel, cx > 0 ? right - cx : HALF_WIDTH + cx);
      }
      let height = uneven ? roadHeight(state, cs, cx) : 0;
      let ds = 0,
        across = 0;
      if (uneven && point.y < height + bound) {
        const slope = roadSlope(state, cs, cx);
        ds = slope.ds;
        across = slope.dx;
      }
      // Use the nearest face of each solid. Coming in from the side of
      // a ramp must not lift a car three metres onto its deck.
      if (ramp) {
        const end = cs - ramp.s,
          side = cx - ramp.x;
        const rise = ramp.height / ramp.length;
        const top = ramp.height + end * rise;
        const flank = Math.abs(side) - ramp.width * 0.5;
        if (end < bound && flank < bound && top > 0 && point.y < top + bound) {
          if (point.y - top >= Math.max(end, flank)) {
            height = top;
            ds = rise;
            across = 0;
          } else if (end >= flank) {
            normal.set(sn, 0, -co).normalize();
            touch(i, wheel, end);
          } else {
            normal
              .set(co, 0, sn)
              .normalize()
              .multiplyScalar(Math.sign(side) || 1);
            touch(i, wheel, flank);
          }
        }
      }
      if (yard)
        for (const box of YARD_WALLS) {
          const end = Math.abs(cs - box.s) - box.length;
          const flank = Math.abs(cx - box.x) - box.width;
          if (end > bound || flank > bound || point.y > box.height + bound) continue;
          if (point.y - box.height >= Math.max(end, flank)) {
            height = box.height;
            ds = across = 0;
          } else if (end > flank) {
            normal
              .set(sn, 0, -co)
              .normalize()
              .multiplyScalar(cs > box.s ? 1 : -1);
            touch(i, wheel, end);
          } else {
            normal
              .set(co, 0, sn)
              .normalize()
              .multiplyScalar(cx > box.x ? 1 : -1);
            touch(i, wheel, flank);
          }
        }
      if (point.y - height > bound) continue;
      normal.set(-across * co - ds * sn, 1, -across * sn + ds * co).normalize();
      touch(i, wheel, (point.y - height) * normal.y);
    }
    for (const wheel of wheels)
      if (!wheel.detached && checkLinks(f, wheel)) {
        game.loose.push(separate(f, wheel, b.turn, w.id, b.s, state.elapsed));
      }
  }
  if (coupled) return { substep, finish };
  for (let step = 0; step < count; step++) substep();
  finish();

  function finish() {
    contact.rail = onRail > onFloor;
    contact.push = Math.max(onRail, onFloor);
    if (contact.push > 0) {
      contact.at.copy(contact.rail ? rail : floor).divideScalar(contact.push);
      contact.local.subVectors(contact.at, b.p).applyQuaternion(back.copy(b.turn).invert());
      contact.push /= f.mass;
    }
    f.time += dt;
    fitFrame(f, b);
    // At crawling speeds static friction can hold a whole contact patch.
    // A permanently buckled beam stores residual stress. Without a static
    // mode its alternating reactions walk a stationary shell across the
    // asphalt. Bound the sticking impulse by the additional static grip,
    // leaving the individual masses free to flex relative to the cabin.
    const support = onFloor + (w.support?.push ?? 0);
    if (support && b.v.lengthSq() < 0.48 ** 2 && b.spin.lengthSq() < 0.32 ** 2) {
      const budget = ((wet ? 0.19 : 0.26) * support) / f.mass;
      // Static friction has a torque budget too. Convert the actual
      // angular momentum to the impulse needed across the footprint.
      // A roll about the long axis costs less than a turn in yaw.
      const arm = Math.max(0.4, 0.62 * fixed.hypot(b.half.x, b.half.z));
      const angular = speed.copy(b.spin).applyMatrix3(inertia.copy(f.inverse).invert()).length();
      const cost = fixed.hypot(b.v.x, b.v.z) + angular / (f.mass * arm);
      const k = Math.max(0, 1 - budget / Math.max(0.001, cost));
      b.v.x *= k;
      b.v.z *= k;
      b.spin.multiplyScalar(k);
      reconcile(f, b);
    }
    if (
      b.p.distanceToSquared(b.anchor) > 0.028 ** 2 ||
      b.spin.lengthSq() > 0.16 ** 2 ||
      b.v.lengthSq() > 0.25 ** 2
    ) {
      b.still = 0;
      b.anchor.copy(b.p);
    } else if (!support) {
      // An occasional zero-impulse tick between two loaded cars is
      // harmless. Never put an unsupported car to sleep.
      b.still = Math.max(0, b.still - 2 * dt);
    } else if ((b.still += dt) > 0.45) {
      b.rest = true;
      f.sliding = false;
      n.v.fill(0);
      b.v.setScalar(0);
      b.spin.setScalar(0);
      f.v.setScalar(0);
      f.spin.setScalar(0);
      for (const wheel of wheels) if (!wheel.detached) wheel.omega = 0;
    }
    if (!b.rest) w.support = undefined;
  }
}
