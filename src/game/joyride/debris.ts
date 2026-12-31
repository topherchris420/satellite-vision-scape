import * as fixed from "./deterministic";
import { Matrix4, Quaternion, Vector3 } from "three";
import { groundHeight, groundSlope, heading, HALF_WIDTH, locate, rightEdge } from "./course";
import { roadHeight, roadSlope } from "./craters";
import type { JoyrideState } from "./model";
import type { Wheel } from "./structure";

/**
 * Lumps of road as rigid boxes. The contact solver is the one Jolt Physics
 * uses (github.com/jrouwe/JoltPhysics, MIT), cut down to loose boxes on one
 * height field: a non-penetration impulse at each corner that touches, friction
 * limited by it, no bounce below a set speed, a little overlap allowed, and
 * sleep once a body has stopped moving. Loose wheels use their own tread profile.
 */
const G = 9.81;

/** What a box is made of, and whether the rails and ramps are there for it. */
export interface Stuff {
  bounce: number;
  friction: number;
  /** Share of speed and of spin lost a second. */
  air: number;
  settle: number;
  solid: boolean;
}
/** Stone on broken stone loses spin faster than a clean shape would. */
export const STONE: Stuff = { bounce: 0.28, friction: 0.72, air: 0.05, settle: 0.6, solid: false };
/** Jolt's defaults. Below this closing speed a contact does not bounce, m/s. */
const MIN_BOUNCE = 1;
const SLOP = 0.02;
const BAUMGARTE = 0.2;
const SLEEP_AFTER = 0.5;
const SLEEP_SPEED = 0.03;
const ROUNDS = 6;
export const DEBRIS_STEP = 1 / 90;

export interface Lump {
  p: Vector3;
  v: Vector3;
  turn: Quaternion;
  spin: Vector3;
  /** Half extents. On a tyre X is the axle, Y and Z are its radius. */
  half: Vector3;
  tyre?: boolean;
  s: number;
  /** Seconds it has been still, and where it was when that began. */
  still: number;
  anchor: Vector3;
  rest: boolean;
}

interface Contact {
  r: Vector3;
  n: Vector3;
  t1: Vector3;
  t2: Vector3;
  bounce: number;
  push: number;
  drag1: number;
  drag2: number;
}

const basis = new Matrix4(),
  ex = new Vector3(),
  ey = new Vector3(),
  ez = new Vector3(),
  arm = new Vector3(),
  at = new Vector3(),
  tmp = new Vector3(),
  dv = new Vector3(),
  step = new Quaternion();

/** World inverse inertia times a vector. The box's own axes diagonalise it. */
function inverseInertia(l: Lump, v: Vector3, out: Vector3): Vector3 {
  const { x, y, z } = l.half;
  // Tyre and rim as a thick-walled cylinder with a bore of 0.64 R.
  const ring = l.tyre ? (1 + 0.64 ** 2) * y * y : 0;
  const ix = ring ? 2 / ring : 3 / (y * y + z * z),
    iy = ring ? 12 / (3 * ring + 4 * x * x) : 3 / (x * x + z * z),
    iz = ring ? iy : 3 / (x * x + y * y);
  const a = v.dot(ex) * ix,
    b = v.dot(ey) * iy,
    c = v.dot(ez) * iz;
  return out.set(0, 0, 0).addScaledVector(ex, a).addScaledVector(ey, b).addScaledVector(ez, c);
}

/** Speed of a point on the lump along `n`. */
const along = (l: Lump, r: Vector3, n: Vector3) => dv.crossVectors(l.spin, r).add(l.v).dot(n);

function massAt(l: Lump, r: Vector3, n: Vector3): number {
  tmp.crossVectors(r, n);
  return 1 / (1 + inverseInertia(l, tmp, dv).dot(tmp));
}

function apply(l: Lump, r: Vector3, n: Vector3, impulse: number) {
  l.v.addScaledVector(n, impulse);
  tmp.crossVectors(r, n).multiplyScalar(impulse);
  l.spin.add(inverseInertia(l, tmp, dv));
}

/** The road for loose stones, and with the ramps on it for anything the size of a car. */
function ground(state: Pick<JoyrideState, "craters">, s: number, x: number, solid: boolean) {
  const height = roadHeight(state, s, x);
  return solid ? Math.max(height, groundHeight(s, x)) : height;
}

/** Centre of pressure on a struck surface, before the body advances. Normal
 * impulses are per unit mass here. The most heavily struck surface wins when a
 * car touches a rail and the ground on the same step. */
export interface GroundContact {
  at: Vector3;
  local: Vector3;
  push: number;
  rail: boolean;
}

export function tumble(
  l: Lump,
  state: Pick<JoyrideState, "craters">,
  dt: number,
  stuff = STONE,
  contact?: GroundContact,
  wheel?: Wheel,
) {
  if (contact) contact.push = 0;
  if (l.rest) return;
  l.v.y -= G * dt;
  l.v.multiplyScalar(Math.max(0, 1 - stuff.air * dt));
  l.spin.multiplyScalar(Math.max(0, 1 - stuff.settle * dt));

  const size = l.half.length();
  let deepest = 0,
    out: Vector3 | null = null;
  if (stuff.solid || l.p.y < size + 0.25) {
    basis.makeRotationFromQuaternion(l.turn).extractBasis(ex, ey, ez);
    const { s, x } = locate(l.p, l.s);
    l.s = s;
    const a = heading(s),
      sin = fixed.sin(a),
      cos = fixed.cos(a);
    const contacts: Contact[] = [];
    const touch = (r: Vector3, n: Vector3, deep: number) => {
      const closing = along(l, r, n);
      const t1 = new Vector3(n.y, -n.x, 0);
      // A wall that runs across the view has no slope to take the tangent from.
      if (t1.lengthSq() < 1e-6) t1.set(0, 1, 0);
      t1.normalize();
      const t2 = new Vector3().crossVectors(n, t1);
      const bounce = closing < -MIN_BOUNCE ? -stuff.bounce * closing : 0;
      contacts.push({ r, n, t1, t2, bounce, push: 0, drag1: 0, drag2: 0 });
      if (deep > deepest) {
        deepest = deep;
        out = n;
      }
    };
    // The bottom of a spinning tyre does not rise and fall with its spokes.
    // Project the road normal into the wheel plane. When it falls onto its
    // side, support the flat face at four points around the rim.
    let roadAngle = 0,
      wallAngle = 0,
      count = 8,
      groundPoints = 8;
    if (l.tyre) {
      const slope = roadSlope(state, s, x);
      const rise = slope.ds + (stuff.solid ? groundSlope(s, x) : 0);
      const down = tmp
        .set(slope.dx * cos + rise * sin, -1, slope.dx * sin - rise * cos)
        .normalize();
      roadAngle = fixed.atan2(down.dot(ez), down.dot(ey));
      count = groundPoints = Math.abs(ex.dot(down)) > 0.94 ? 8 : 2;
      if (stuff.solid && (x + size > rightEdge(s) || x - size < -HALF_WIDTH)) {
        const outward = tmp.set(cos, 0, sin).multiplyScalar(Math.sign(x));
        wallAngle = fixed.atan2(outward.dot(ez), outward.dot(ey));
        count += Math.abs(ex.dot(outward)) > 0.94 ? 8 : 2;
      }
    }
    for (let i = 0; i < count; i++) {
      const railOnly = i >= groundPoints;
      arm.set(0, 0, 0).addScaledVector(ex, i & 1 ? l.half.x : -l.half.x);
      if (l.tyre) {
        const angle =
          (railOnly ? wallAngle : roadAngle) +
          ((railOnly ? i - groundPoints : i) >> 1) * (Math.PI / 2);
        let radius = l.half.y;
        if (wheel) {
          const n = wheel.radial.length,
            k = ((1 + angle / (2 * Math.PI)) * n) % n;
          const a = Math.floor(k),
            b = (a + 1) % n,
            t = k - a;
          radius -=
            (0.68 * wheel.radial[a] + wheel.rubber[a]) * (1 - t) +
            (0.68 * wheel.radial[b] + wheel.rubber[b]) * t;
          arm.addScaledVector(
            ex,
            (wheel.lateral[a] + wheel.shear[a]) * (1 - t) + (wheel.lateral[b] + wheel.shear[b]) * t,
          );
        }
        arm
          .addScaledVector(ey, radius * fixed.cos(angle))
          .addScaledVector(ez, radius * fixed.sin(angle));
      } else {
        arm
          .addScaledVector(ey, i & 2 ? l.half.y : -l.half.y)
          .addScaledVector(ez, i & 4 ? l.half.z : -l.half.z);
      }
      at.copy(l.p).add(arm);
      const cs = s + arm.x * sin - arm.z * cos,
        cx = x + arm.x * cos + arm.z * sin;
      if (stuff.solid && (!l.tyre || railOnly)) {
        const right = rightEdge(cs);
        const over = cx > right ? cx - right : cx < -HALF_WIDTH ? -HALF_WIDTH - cx : 0;
        if (over > 0) {
          const inward = cx > 0 ? -1 : 1;
          touch(arm.clone(), new Vector3(inward * cos, 0, inward * sin), over);
        }
      }
      if (railOnly) continue;
      const gap = at.y - ground(state, cs, cx, stuff.solid);
      if (gap > 0) continue;
      const slope = roadSlope(state, cs, cx);
      if (stuff.solid) slope.ds += groundSlope(cs, cx);
      const n = new Vector3(
        -slope.dx * cos - slope.ds * sin,
        1,
        -slope.dx * sin + slope.ds * cos,
      ).normalize();
      touch(arm.clone(), n, -gap * n.y);
    }
    for (let k = 0; k < ROUNDS && contacts.length; k++) {
      for (const c of contacts) {
        // Friction first, from the push found last time round, as Jolt does.
        const most = stuff.friction * c.push;
        let was = c.drag1;
        c.drag1 = was - along(l, c.r, c.t1) * massAt(l, c.r, c.t1);
        let next = c.drag2 - along(l, c.r, c.t2) * massAt(l, c.r, c.t2);
        const pull = fixed.hypot(c.drag1, next);
        const k2 = pull > most ? most / pull : 1;
        c.drag1 *= k2;
        next *= k2;
        apply(l, c.r, c.t1, c.drag1 - was);
        was = c.drag2;
        c.drag2 = next;
        apply(l, c.r, c.t2, next - was);
        was = c.push;
        c.push = Math.max(0, was + (c.bounce - along(l, c.r, c.n)) * massAt(l, c.r, c.n));
        apply(l, c.r, c.n, c.push - was);
      }
    }
    if (contact && contacts.length) {
      let rail = 0,
        floor = 0;
      for (const c of contacts) {
        if (c.n.y === 0) rail += c.push;
        else floor += c.push;
      }
      contact.rail = rail > floor;
      contact.push = Math.max(rail, floor);
      if (contact.push > 0) {
        const r = contact.at.set(0, 0, 0);
        for (const c of contacts)
          if ((c.n.y === 0) === contact.rail) r.addScaledVector(c.r, c.push / contact.push);
        contact.local.set(r.dot(ex), r.dot(ey), r.dot(ez));
        contact.at.add(l.p);
      }
    }
  }
  l.p.addScaledVector(l.v, dt);
  const rate = l.spin.length();
  if (rate > 1e-4) {
    tmp.copy(l.spin).divideScalar(rate);
    l.turn.premultiply(fixed.axisAngle(step, tmp, rate * dt)).normalize();
  }
  if (out && deepest > SLOP) l.p.addScaledVector(out, BAUMGARTE * (deepest - SLOP));

  // Asleep once neither the middle nor a corner has gone anywhere for half a second.
  const reach = SLEEP_SPEED * SLEEP_AFTER;
  if (l.p.distanceTo(l.anchor) > reach || rate * size > SLEEP_SPEED * 6) {
    l.anchor.copy(l.p);
    l.still = 0;
  } else if ((l.still += dt) > SLEEP_AFTER) {
    l.rest = true;
    l.v.set(0, 0, 0);
    l.spin.set(0, 0, 0);
  }
}
