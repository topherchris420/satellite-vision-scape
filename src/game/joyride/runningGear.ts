import * as fixed from "./deterministic";
import { freeBelt, beltImpulse, deflect } from "./tyreBelt";
import { Quaternion, Vector3 } from "three";
import { CARS, SKIN, SECTORS, type Frame, type Wheel } from "./structure";
import type { Lump, Stuff } from "./debris";
import type { Vec, WreckKind } from "./model";

export const RUBBER: Stuff = {
  bounce: 0.38,
  friction: 0.85,
  air: 0.084,
  settle: 0.22,
  solid: true,
};
export interface LooseWheel {
  body: Lump;
  kind: WreckKind;
  wheel: Wheel;
  owner: number;
  born: number;
  contact: number;
  push: number;
}
const TAU = Math.PI * 2;
const clamp = (x: number, l: number, h: number) => Math.max(l, Math.min(h, x));
const a = new Vector3(),
  b = new Vector3(),
  unit = new Vector3(),
  rel = new Vector3(),
  dir = new Vector3();
const up = new Vector3(),
  forward = new Vector3(),
  side = new Vector3();
const vx = new Vector3(),
  spin = new Vector3();
const axisX = new Vector3(1, 0, 0);
export function hubAt(x: Float64Array, w: Wheel, out: Vector3) {
  return out
    .fromArray(x, w.inner * 3)
    .add(a.fromArray(x, w.outer * 3))
    .multiplyScalar(0.5);
}

/** Compression past the column capacity permanently consumes damper
 * travel. The piston cannot shorten faster than the incident motion.
 * Both the corner solver and a free chassis use the same yield law. */
export function shorten(w: Wheel, dt: number, close: number, axial: number, available = Infinity) {
  const capacity = 24500 * w.scale;
  if (close <= 0 || axial <= capacity || w.strutSet >= 0.145) return 0;
  const plastic = Math.min(
    available / capacity,
    0.145 - w.strutSet,
    dt * close * 0.8,
    (dt * (axial - capacity)) / (3700 * w.scale),
  );
  w.strutSet += plastic;
  w.work += plastic * capacity;
  return plastic;
}

/** Load through the upper mount, with the opposite force at the upright.
 * Compression opens a damper blow-off, rebound is slower. A buckled strut
 * has less travel even when unloaded. Lengths in metres, forces in N. */
export function strut(f: Frame, w: Wheel, dt: number, driving = false) {
  const { x, v, f: force, rest } = f.net;
  const tower = w.tower * 3;
  const nominal = hubAt(rest, w, b).distanceTo(a.fromArray(rest, tower));
  unit.fromArray(x, tower).sub(hubAt(x, w, b));
  const length = Math.max(0.001, unit.length());
  unit.divideScalar(length);
  const close = hubAt(v, w, b).sub(a.fromArray(v, tower)).dot(unit);
  const spring = w.spring;
  const deflection = nominal - length - w.strutSet;
  w.stroke = deflection;
  const stop = Math.max(0, deflection - w.travel);
  const sprung = w.sprung;
  const damper = (close > 0 ? 0.31 : 0.46) * 2 * Math.sqrt(sprung * spring);
  // Valve blow-off limits the force over bumps. At crash piston speeds
  // the ports choke. Axial load above the column capacity consumes shaft
  // travel permanently, absorbing work at the plastic load. During
  // rebound a bent strut cannot unbend or keep shortening.
  const size = w.scale;
  const choke = Math.max(0, close - 3.8);
  const hydraulic = clamp(close * damper, -14000 * size, 10000 * size) + choke * 5800 * size;
  const demand =
    (driving ? 0 : sprung * 9.81) +
    deflection * spring +
    hydraulic +
    size * (620000 * stop + Math.min(0, deflection + 0.13) * 245000);
  // The fraction of the bearing impact transmitted up the piston
  // also contributes after bottoming, when the tyre itself has folded.
  const axial = Math.max(demand, 0.79 * w.axialLoad);
  const capacity = 24500 * size;
  let forceN = clamp(demand, -47000 * size, 78000 * size);
  const plastic = shorten(w, dt, close, axial);
  if (plastic) {
    forceN = Math.min(forceN, Math.max(capacity, forceN - (plastic / dt) * 3800 * size));
  }
  for (const i of [w.inner * 3, w.outer * 3, tower]) {
    const k = i === tower ? forceN : -forceN * 0.5;
    force[i] += unit.x * k;
    force[i + 1] += unit.y * k;
    force[i + 2] += unit.z * k;
  }
  w.normalLoad = w.axialLoad = 0;
  w.slip = 0;
  w.compression = 0;
  if (driving) return;
  w.angle = (w.angle + dt * w.omega) % TAU;
  // Bearing drag, tyre hysteresis and a seized brake after severe
  // damage. Finite dry friction brings slow rolling to an actual stop.
  const brake =
    5.8 +
    (1 - w.pressure) * 27 +
    w.failed * 16 +
    (((Math.min(1, Math.max(0, (f.time - 0.28) * 4)) * w.sprung) / w.unsprung) * 2.85) /
      (0.61 * CARS[f.kind].radius);
  w.omega -= clamp(w.omega, -brake * dt, brake * dt);
  w.omega *= 1 - 0.16 * dt;
  freeBelt(w, dt);
}

const steerTurn = new Quaternion();
function axis(f: Frame, w: Wheel) {
  const { x } = f.net;
  return side
    .fromArray(x, 3 * w.outer)
    .sub(a.fromArray(x, 3 * w.inner))
    .normalize()
    .multiplyScalar(w.side);
}

/** Contact location follows the road normal in wheel space. The material
 * sector under it advects with the spin, so a dent comes round every turn. */
function sector(w: Wheel, turn: Quaternion, into: Vector3) {
  forward.set(0, 0, 1).applyQuaternion(turn);
  up.crossVectors(forward, side).normalize();
  forward.crossVectors(side, up);
  const angle = fixed.atan2(into.dot(forward), into.dot(up)) - w.angle;
  return ((angle / TAU + 2) * SECTORS) % SECTORS;
}

export function buckle(
  w: Wheel,
  radius: number,
  at: number,
  normal: number,
  axial: number,
  available = Infinity,
) {
  // The alloy flows after the tyre bottoms. Ease the crease into adjoining
  // sectors. No pressure or lost material is restored by a second strike.
  const index = Math.round(at);
  const load = Math.min(radius * 0.36, Math.max(0, normal));
  const fold = clamp(axial, -radius * 0.26, radius * 0.26);
  const taper = (d: number) => (d === 0 ? 1 : Math.abs(d) === 1 ? 0.62 : 0.2);
  // The work cap applies to new deformation only. An incoming pulse
  // often spans multiple steps of the same sector of the rim.
  let work = 0;
  if (Number.isFinite(available))
    for (let d = -2; d <= 2; d++) {
      const i = (index + d + SECTORS) % SECTORS;
      work +=
        Math.max(0, load * taper(d) - w.radial[i]) * 39000 +
        Math.max(0, Math.abs(fold) * taper(d) - Math.abs(w.lateral[i])) * 22000;
    }
  const share = work > available ? available / work : 1;
  for (let d = -2; d <= 2; d++) {
    const i = (index + d + SECTORS) % SECTORS;
    const factor = taper(d);
    const radial = share * Math.max(0, load * factor - w.radial[i]);
    const lateral = share * Math.max(0, Math.abs(fold) * factor - Math.abs(w.lateral[i]));
    w.radial[i] += radial;
    if (lateral > 0) w.lateral[i] = Math.sign(fold) * (Math.abs(w.lateral[i]) + lateral);
    w.work += radial * 39000 + lateral * 22000;
    if (w.radial[i] > radius * 0.045 || Math.abs(w.lateral[i]) > radius * 0.08) w.pressure = 0;
  }
}

/** Collision with another vehicle. Feed the closest wheel the local share
 * of the impact. The same impulse also loads the control-arm lattice. */
export function strikeRim(f: Frame, local: Vec, joules: number) {
  const { radius, track, axles, lift } = CARS[f.kind];
  for (const [i, w] of f.wheels.entries()) {
    if (w.detached) continue;
    const x = local.x - track * w.side,
      y = local.y + lift - radius,
      z = local.z - axles[i >> 1];
    const r = fixed.hypot(y, z);
    const gap = fixed.hypot(x, Math.max(0, r - radius));
    if (gap > radius + 0.18) continue;
    const share = Math.min(0.12, 0.12 * (1 - gap / (radius + 0.18)) ** 2);
    const e = Math.max(0, joules * share - 1250);
    if (e === 0) continue;
    const at = ((2 + (fixed.atan2(z, y) - w.angle) / TAU) * SECTORS) % SECTORS;
    const sideLoad = Math.min(1, Math.abs(x) / 0.14);
    buckle(w, radius, at, e / 62000, (-w.side * e * sideLoad) / 52000, e);
  }
}

/** Resolve a compliant rolling cylinder against a plane. Radial compression
 * is distinct from suspension travel. The tangential impulse changes both
 * the hub velocity and wheel angular momentum, inside a friction circle. */
export function wheelContact(
  f: Frame,
  w: Wheel,
  turn: Quaternion,
  normal: Vector3,
  distance: number,
  h: number,
  wet: boolean,
  settling = false,
) {
  const { radius, width } = CARS[f.kind];
  if (distance > radius + width * 0.5) return 0;
  const { v, x } = f.net;
  axis(f, w);
  if (f.steer && w.inner === f.wheels[w.side === 1 ? 0 : 1].inner && !f.net.broken[w.links[3]])
    side.applyQuaternion(
      fixed.axisAngle(steerTurn, up.set(0, 1, 0).applyQuaternion(turn), -f.steer * 0.56),
    );
  const lean = normal.dot(side);
  const radial = Math.sqrt(Math.max(0, 1 - lean * lean));
  dir.copy(side).multiplyScalar(lean).sub(normal).normalize();
  const k = sector(w, turn, dir);
  const i = Math.floor(k),
    j = (i + 1) % SECTORS;
  const runout = w.radial[i] * (1 - (k - i)) + w.radial[j] * (k - i);
  const lateral = w.lateral[i] * (1 - (k - i)) + w.lateral[j] * (k - i);
  const rolling = radius - runout * 0.68;
  const overlap = rolling * radial + Math.abs(lean) * width * 0.5 - lean * lateral - distance;
  if (overlap <= -0.03) return 0;
  hubAt(v, w, rel);
  const normalSpeed = rel.dot(normal),
    m = w.unsprung;
  const squash = Math.max(0, Math.min(radius * 0.236, overlap)) * radial;
  const pinch = Math.max(0, overlap - radius * (0.205 * radial + 0.089 * Math.abs(lean)));
  // When a car is lying on its side the hub and rim face can support
  // its weight. The patch then spans much of the face. A single point
  // on a soft sidewall would let the centre pass through the road and
  // jump from one sector to the opposite one as the axle moves.
  const rim = radius * 0.61 * radial + Math.abs(lean) * width * 0.425 - distance;
  // Broadside, the loaded sidewall spans many sectors. In the static
  // limit the direction of a single lowest sector is indeterminate.
  // Support the whole face against the ground at its compressed width,
  // with a split correction that cannot inject spring energy.
  const broad = settling && Math.abs(lean) > 0.85;
  const patch = broad
    ? Math.max(rim, radius * 0.74 * radial + Math.abs(lean) * width * 0.45 - distance)
    : rim;
  const face = patch > 0 && Math.abs(lean) > 0.85;
  if (broad && !face) return 0;
  const push = face
    ? Math.max(0, -normalSpeed * m)
    : beltImpulse(w, k, radial, lean, overlap, normalSpeed, radius, h);
  if (push === 0 && !face) return 0;
  w.compression = Math.max(w.compression, squash);
  w.normalLoad += push / h;
  const lift = unit
    .fromArray(x, w.tower * 3)
    .sub(hubAt(x, w, b))
    .normalize()
    .dot(normal);
  w.axialLoad += (Math.max(0, lift) * push) / h;
  if (pinch > 0 || push / h > 35000) {
    const crush = pinch * 0.7 + Math.max(0, -normalSpeed - 10) * 0.0035;
    buckle(w, radius, k, crush * radial, lean * crush);
  }
  const r = Math.max(0.1, rolling - squash);
  forward.crossVectors(side, normal).normalize();
  const inertia = 0.61 * m * radius * radius;
  const slip = rel.dot(forward) - w.omega * r;
  w.slip = Math.abs(slip);
  const drive = -slip / (1 / m + (r * r) / inertia);
  // The contact pad can stick to the road while the bearing is still
  // sliding. Solve the lateral speed of the material, including its
  // shear velocity and effective mass. Limit both impulses to one cone.
  const tangent = up.copy(side).addScaledVector(normal, -lean).normalize();
  const blend = k - i;
  const flex = w.axialSpeed[i] * (1 - blend) + w.axialSpeed[j] * blend;
  const across = rel.dot(tangent);
  const shear = -(across + flex * radial) / (1 / m + w.axialResponse * radial * radial);
  rel.copy(tangent).multiplyScalar(shear).addScaledVector(forward, drive);
  const mu =
    (wet ? 0.56 : 0.76) + (wet ? 0.18 : 0.17) * fixed.exp(-0.16 * fixed.hypot(slip, across));
  rel.clampLength(0, push * mu);
  const sideLoad = (rel.dot(tangent) * radial) / ((1 - blend) ** 2 + blend * blend);
  if (sideLoad) {
    deflect(w, i, 0, sideLoad * (1 - blend), h, radius);
    deflect(w, j, 0, sideLoad * blend, h, radius);
  }
  w.omega = clamp(w.omega - (rel.dot(forward) * r) / inertia, -270, 270);
  // Apply the edge load on the nearer bearing. On the tread it is shared.
  const edge = face ? 0 : clamp(lean * w.side * 2, -0.75, 0.75);
  for (const index of w.upright) {
    const o = index * 3;
    const ratio = 1 + (index === w.inner ? edge : index === w.outer ? -edge : 0);
    vx.copy(rel)
      .addScaledVector(normal, push * ratio)
      .divideScalar(m);
    v[o] += vx.x;
    v[o + 1] += vx.y;
    v[o + 2] += vx.z;
    // The correction is kept out of the velocity update.
    if (face || overlap > radius * 0.27) {
      const lift = Math.min(0.038, face ? patch * 0.72 : (overlap - radius * 0.27) * 0.63);
      x[o] += lift * normal.x;
      x[o + 1] += lift * normal.y;
      x[o + 2] += lift * normal.z;
    }
  }
  return push;
}

/** The back of a turning wheel fouls the inner arch before the upright
 * can turn inside out. This angular stop compares the bearing axis with
 * the deformed crossmember. The four gradients sum to zero and put an
 * equal counter-torque on the frame. */
export function wheelWell(f: Frame, w: Wheel, h: number, turn: Quaternion) {
  if (w.detached) return;
  const { net: n } = f;
  const { x, prev, w: inv } = n;
  const { radius, width } = CARS[f.kind];
  const outer = w.outer * 3,
    inner = w.inner * 3;
  const base = w.base * 3,
    tunnel = w.tunnel * 3;
  side.fromArray(x, outer).sub(a.fromArray(x, inner));
  unit.fromArray(x, base).sub(a.fromArray(x, tunnel));
  const span = Math.max(0.065, side.length()),
    axle = Math.max(0.2, unit.length());
  side.divideScalar(span);
  unit.divideScalar(axle);
  const dot = side.dot(unit);
  const limit = (w === f.wheels[0] || w === f.wheels[1] ? 0.825 : 0.935) - 0.034 * w.failed;
  if (dot < limit) {
    const g1 = rel.copy(unit).addScaledVector(side, -dot).divideScalar(span);
    const g2 = dir.copy(side).addScaledVector(unit, -dot).divideScalar(axle);
    const mass =
      g1.lengthSq() * (inv[w.inner] + inv[w.outer]) + g2.lengthSq() * (inv[w.base] + inv[w.tunnel]);
    const j = (limit - dot) / (mass + 1 / (h * h * 195000 * w.scale));
    for (const i of [w.outer, w.inner, w.base, w.tunnel]) {
      const g = i === w.outer || i === w.inner ? g1 : g2;
      const k = j * inv[i] * (i === w.outer || i === w.base ? 1 : -1);
      x[3 * i] += k * g.x;
      x[3 * i + 1] += k * g.y;
      x[3 * i + 2] += k * g.z;
    }
  }
  // During longitudinal collapse the end of a rail can hit a wheel
  // from behind. Resolve the tread against the advancing member with
  // the actual unsprung mass. Only closing travel can be removed.
  side.multiplyScalar(w.side);
  const hub = hubAt(x, w, b);
  const extent = radius + SKIN;
  const across = 0.5 * width + SKIN;
  for (const i of w.arch) {
    const o = 3 * i;
    dir.fromArray(x, o).sub(hub);
    if (dir.lengthSq() > extent * extent + across * across) continue;
    const lateral = dir.dot(side);
    if (Math.abs(lateral) > across) continue;
    dir.addScaledVector(side, -lateral);
    const r = dir.length();
    if (r >= extent || r < 0.001) continue;
    dir.divideScalar(r);
    const closure = rel
      .fromArray(prev, o)
      .sub(vx.fromArray(x, o))
      .add(hub)
      .sub(spin.fromArray(prev, inner).lerp(a.fromArray(prev, outer), 0.5))
      .dot(dir);
    if (closure <= 0) continue;
    const depth = extent - r;
    const flow = Math.max(0, depth - radius * 0.19);
    const stiff = (flow > 0 ? 1360000 : 320000) * w.scale;
    const j = Math.min(
      closure / (inv[i] + 1 / w.unsprung),
      depth / (inv[i] + 1 / w.unsprung + 1 / (stiff * h * h)),
    );
    const k = j * inv[i];
    x[o] += k * dir.x;
    x[o + 1] += k * dir.y;
    x[o + 2] += k * dir.z;
    for (const node of w.upright) {
      x[3 * node] -= (j * dir.x) / w.unsprung;
      x[3 * node + 1] -= (j * dir.y) / w.unsprung;
      x[3 * node + 2] -= (j * dir.z) / w.unsprung;
    }
    hub.addScaledVector(dir, -j / w.unsprung);
    if (flow > 0) buckle(w, radius, sector(w, turn, dir), flow * 0.65, lateral * flow * 0.75);
  }
}

/** Failure follows stretched links, a torn mount or a folded upright. */
export function checkLinks(f: Frame, w: Wheel) {
  const { net: n } = f;
  const { x } = n;
  let broken = 0,
    damage = 0;
  for (let i = 0; i < w.links.length; i++) {
    const e = w.links[i];
    const flow = Math.abs(n.length[e] / n.length0[e] - 1);
    const tolerance = i === 3 ? 0.054 : i === 5 ? 0.14 : 0.098;
    // A control arm can tear in extension or buckle and lever a ball
    // joint out of its socket. The thinner steering tie fails first.
    if (flow > tolerance) n.broken[e] = 1;
    if (n.broken[e]) broken++;
    damage += Math.min(1, flow / tolerance) ** 2;
  }
  w.failed = broken;
  const separation = hubAt(x, w, b).distanceTo(a.fromArray(x, w.tower * 3));
  const nominal = hubAt(n.rest, w, b).distanceTo(a.fromArray(n.rest, w.tower * 3));
  // Joint travel beyond the socket's angular range is a second
  // failure mode. Use the current axle, not the drawn wheel rotation.
  const base = w.pivots[0] * 3;
  unit
    .fromArray(x, w.inner * 3)
    .sub(a.fromArray(x, base))
    .normalize();
  const dot = axis(f, w).dot(unit) * w.side;
  return (
    broken >= 3 ||
    (damage > 2.1 && broken > 0) ||
    (dot < -0.12 && broken > 0) ||
    separation > nominal + 0.39
  );
}

export function separate(
  f: Frame,
  w: Wheel,
  turn: Quaternion,
  owner: number,
  s: number,
  now: number,
): LooseWheel {
  const { net: n } = f;
  const { width, radius } = CARS[f.kind];
  const p = new Vector3(),
    v = new Vector3();
  for (const i of w.upright) {
    p.addScaledVector(a.fromArray(n.x, i * 3), n.mass[i] / w.unsprung);
    v.addScaledVector(a.fromArray(n.v, i * 3), n.mass[i] / w.unsprung);
  }
  const orient = new Quaternion()
    .setFromUnitVectors(axisX.clone().applyQuaternion(turn), axis(f, w))
    .multiply(turn)
    .multiply(fixed.axisAngle(new Quaternion(), axisX, w.angle));
  // Spin about the bearing plus its precession from the relative velocity.
  const span = unit.fromArray(n.x, w.outer * 3).sub(a.fromArray(n.x, w.inner * 3));
  rel.fromArray(n.v, w.outer * 3).sub(a.fromArray(n.v, w.inner * 3));
  spin
    .crossVectors(span, rel)
    .divideScalar(Math.max(0.03, span.lengthSq()))
    .addScaledVector(side, w.omega);
  w.detached = true;
  f.lost |= 1 << f.wheels.indexOf(w);
  f.mass -= w.unsprung;
  for (const i of w.upright) {
    n.mass[i] = n.w[i] = 0;
    n.v.fill(0, i * 3, i * 3 + 3);
  }
  for (const e of w.links) n.broken[e] = 1;
  const body: Lump = {
    p,
    v,
    spin: spin.clone().clampLength(0, 280),
    turn: orient,
    half: new Vector3(width * 0.5, radius, radius),
    s,
    still: 0,
    anchor: p.clone(),
    rest: false,
    tyre: true,
  };
  return { body, kind: f.kind, wheel: w, owner, born: now, contact: -1, push: 0 };
}
