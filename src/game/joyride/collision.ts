import { Matrix4, Vector3 } from "three";
import type { Lump } from "./debris";
import type { Frame } from "./structure";

/**
 * Narrow phase for tumbling cars, in world metres. A face makes a patch of
 * contacts, a pair of edges makes one. A single set of scratch buffers serves
 * every pair in the fixed step. Callers copy out an impact before the next pair.
 */
const matrix = new Matrix4();
const axis = new Vector3(),
  normal = new Vector3(),
  delta = new Vector3();
const work = new Vector3(),
  cross = new Vector3(),
  tangent = new Vector3();
const vectors = (n: number) => Array.from({ length: n }, () => new Vector3());
const clamp = (n: number, h: number) => Math.min(h, Math.max(-h, n));

class Box {
  body!: Lump;
  axes = vectors(3);
  extent = new Vector3();
  centre = new Vector3();
  cg = new Vector3();
  frame?: Frame;
  inverse = new Vector3();
  invMass = 0;

  set(body: Lump, mass: number, frame?: Frame) {
    this.body = body;
    const [x, y, z] = this.axes;
    matrix.makeRotationFromQuaternion(body.turn).extractBasis(x, y, z);
    this.extent.copy(body.half);
    this.centre.copy(body.p);
    this.cg.copy(body.p);
    this.frame = frame;
    if (frame) {
      this.cg.add(frame.cg);
      this.centre.add(work.copy(frame.centre).applyQuaternion(body.turn));
    }
    const a = body.half.x ** 2,
      b = body.half.y ** 2,
      c = body.half.z ** 2;
    this.invMass = 1 / mass;
    this.inverse.set(3 / (b + c), 3 / (a + c), 3 / (a + b)).multiplyScalar(this.invMass);
  }

  radius(n: Vector3) {
    const [x, y, z] = this.axes;
    return (
      Math.abs(n.dot(x)) * this.extent.x +
      Math.abs(n.dot(y)) * this.extent.y +
      Math.abs(n.dot(z)) * this.extent.z
    );
  }

  /** World inverse inertia tensor in the moving box basis. */
  rotate(v: Vector3) {
    if (this.frame) return work.copy(v).applyMatrix3(this.frame.inverse);
    const [x, y, z] = this.axes;
    return work
      .set(0, 0, 0)
      .addScaledVector(x, x.dot(v) * this.inverse.x)
      .addScaledVector(y, y.dot(v) * this.inverse.y)
      .addScaledVector(z, z.dot(v) * this.inverse.z);
  }

  massTerm(r: Vector3, n: Vector3) {
    if (!this.invMass) return 0;
    cross.crossVectors(r, n);
    return this.invMass + cross.dot(this.rotate(cross));
  }

  kick(r: Vector3, n: Vector3, impulse: number) {
    if (!this.invMass) return;
    this.body.v.addScaledVector(n, impulse * this.invMass);
    this.body.spin.addScaledVector(this.rotate(cross.crossVectors(r, n)), impulse);
  }

  /** Midpoint of the edge facing the other car, or the support vertex. */
  support(out: Vector3, sign: number, edge = -1) {
    out.copy(this.centre);
    for (let i = 0; i < 3; i++) {
      if (i === edge) continue;
      const dir = this.axes[i];
      out.addScaledVector(
        dir,
        (dir.dot(normal) * sign >= 0 ? 1 : -1) * this.extent.getComponent(i),
      );
    }
    return out;
  }
}
const a = new Box(),
  b = new Box();
let depth = Infinity,
  face = 0,
  edgeA = -1,
  edgeB = -1;

/** Test all 15 separating axes. Prefer stable face contacts for nearly parallel edges. */
function overlaps() {
  depth = Infinity;
  edgeA = edgeB = -1;
  delta.subVectors(b.centre, a.centre);
  // A bumper can move farther in one tick than the width of a
  // quarter-panel overlap. Sweep the relative translation back one
  // tick. The face crossed last is the one which struck first, even
  // when the shallowest static axis now points out through the door.
  let entry = 1 / 120;
  let crossed = false;
  const swept = !!(a.frame && b.frame);
  if (swept) work.subVectors(a.body.v, b.body.v);
  for (let k = 0; k < 15; k++) {
    const i = k % 3,
      j = Math.floor((k - 6) / 3);
    if (k < 6) axis.copy((k < 3 ? a : b).axes[i]);
    else {
      axis.crossVectors(a.axes[i], b.axes[j]);
      if (axis.lengthSq() < 1e-8) continue;
      axis.normalize();
    }
    const d = delta.dot(axis);
    const overlap = a.radius(axis) + b.radius(axis) - Math.abs(d);
    if (overlap <= 0) return false;
    const closing = swept ? work.dot(axis) * (d < 0 ? -1 : 1) : 0;
    const time = closing > 3 ? overlap / closing : Infinity;
    const enters = time + (k < 6 ? 0 : 0.0001) < entry;
    if (enters || (!crossed && overlap + (k < 6 ? 0 : 0.003) < depth)) {
      if (enters) {
        crossed = true;
        entry = time;
      }
      normal.copy(axis).multiplyScalar(d < 0 ? -1 : 1);
      depth = overlap;
      face = k;
      if (k >= 6) {
        edgeA = i;
        edgeB = j;
      }
    }
  }
  return true;
}

const points = vectors(12),
  clipped = vectors(12);
const incident = new Vector3(),
  refNormal = new Vector3();

/** Clip the incident quad against the four sides and face of the reference box. */
function patch(ref: Box, other: Box, k: number, sign: number) {
  refNormal.copy(normal).multiplyScalar(sign);
  let f = 0;
  for (let i = 1; i < 3; i++)
    if (Math.abs(other.axes[i].dot(refNormal)) > Math.abs(other.axes[f].dot(refNormal))) f = i;
  const u = (f + 1) % 3,
    v = (f + 2) % 3;
  const reach = other.extent.getComponent(f);
  incident
    .copy(other.centre)
    .addScaledVector(other.axes[f], other.axes[f].dot(refNormal) > 0 ? -reach : reach);
  for (let i = 0; i < 4; i++)
    points[i]
      .copy(incident)
      .addScaledVector(other.axes[u], (i < 2 ? 1 : -1) * other.extent.getComponent(u))
      .addScaledVector(other.axes[v], (i === 1 || i === 2 ? 1 : -1) * other.extent.getComponent(v));
  let count = 4;
  for (let s = 0; s < 4 && count; s++) {
    const i = (k + 1 + (s >> 1)) % 3;
    axis.copy(ref.axes[i]).multiplyScalar(s % 2 ? -1 : 1);
    const plane = axis.dot(ref.centre) + ref.extent.getComponent(i);
    let n = 0;
    let prev = points[count - 1],
      distance = prev.dot(axis) - plane;
    for (let p = 0; p < count; p++) {
      const next = points[p],
        d = next.dot(axis) - plane;
      if (d > 0 !== distance > 0) clipped[n++].lerpVectors(prev, next, distance / (distance - d));
      if (d <= 0) clipped[n++].copy(next);
      prev = next;
      distance = d;
    }
    count = n;
    for (let p = 0; p < count; p++) points[p].copy(clipped[p]);
  }
  const plane = ref.centre.dot(refNormal) + ref.extent.getComponent(k);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const penetration = plane - points[i].dot(refNormal);
    if (penetration >= -0.001)
      points[n++].copy(points[i]).addScaledVector(refNormal, penetration * 0.5);
  }
  return n;
}

/** Closest points on the two support edges. Clamp when an end touches first. */
function edge() {
  const pa = a.support(points[0], 1, edgeA),
    pb = b.support(points[1], -1, edgeB);
  if (edgeA >= 0) {
    const da = a.axes[edgeA],
      db = b.axes[edgeB];
    delta.subVectors(pb, pa);
    const dot = da.dot(db),
      u = delta.dot(da),
      v = delta.dot(db);
    const sa = clamp((u - dot * v) / (1 - dot * dot), a.extent.getComponent(edgeA));
    const sb = clamp(sa * dot - v, b.extent.getComponent(edgeB));
    pa.addScaledVector(da, clamp(u + sb * dot, a.extent.getComponent(edgeA)));
    pb.addScaledVector(db, sb);
  }
  pa.lerp(pb, 0.5);
  return 1;
}

const contacts = points.map(() => ({
  r: new Vector3(),
  s: new Vector3(),
  friction: new Vector3(),
  push: 0,
  mass: 0,
  rebound: 0,
}));
type Contact = (typeof contacts)[number];
const relative = (c: Contact) =>
  delta
    .crossVectors(a.body.spin, c.r)
    .add(a.body.v)
    .sub(work.crossVectors(b.body.spin, c.s))
    .sub(b.body.v);
const strike = {
  incoming: [
    { v: new Vector3(), spin: new Vector3() },
    { v: new Vector3(), spin: new Vector3() },
  ],
  normal,
  at: new Vector3(),
  velocity: new Vector3(),
  speed: 0,
  impulse: 0,
  energy: 0,
};

/**
 * Accumulated normal impulses and a Coulomb friction disk. Separate position
 * correction never feeds overlap back as kinetic energy. Returns null for
 * separated boxes and a borrowed result (N·s, J, m/s) otherwise.
 */
export function collide(x: Lump, mx: number, y: Lump, my: number, frameA?: Frame, frameB?: Frame) {
  if (
    (x.rest && y.rest) ||
    Math.abs(x.p.y - y.p.y) > 9 ||
    x.p.distanceToSquared(y.p) >
      (x.half.length() +
        y.half.length() +
        (frameA?.centre.length() ?? 0) +
        (frameB?.centre.length() ?? 0)) **
        2
  )
    return null;
  a.set(x, mx, frameA);
  b.set(y, my, frameB);
  if (!overlaps()) return null;
  // Don't let a settling neighbour's sub-millimetre corrections wake the
  // entire queue again. Include corner speed so a spinning roof still hits.
  if ((x.rest || y.rest) && depth < 0.045) {
    const moving = x.rest ? y : x;
    // A resting car still supports the weight of another. Use the
    // static contact until a real hit has enough speed to wake both.
    const speed = moving.v.length() + moving.spin.length() * moving.half.length();
    if (speed < 0.48) {
      if (!frameA || !frameB) {
        if (speed < 0.18) return null;
      } else (x.rest ? a : b).invMass = 0;
    }
  }
  const n =
    face >= 6 ? edge() : (face < 3 ? patch(a, b, face, 1) : patch(b, a, face - 3, -1)) || edge();
  // Keep the incident motion. When both bodies have a deformable
  // structure, this solve predicts severity and locates the contact
  // patch. The actual exchange then happens between the masses.
  strike.incoming[0].v.copy(x.v);
  strike.incoming[0].spin.copy(x.spin);
  strike.incoming[1].v.copy(y.v);
  strike.incoming[1].spin.copy(y.spin);
  strike.speed = strike.impulse = strike.energy = 0;
  strike.at.set(0, 0, 0);
  strike.velocity.copy(x.v).lerp(y.v, my / (mx + my));
  for (let i = 0; i < n; i++) {
    const c = contacts[i];
    c.r.subVectors(points[i], a.cg);
    c.s.subVectors(points[i], b.cg);
    c.mass = 1 / (a.massTerm(c.r, normal) + b.massTerm(c.s, normal));
    c.push = 0;
    c.friction.set(0, 0, 0);
    const approach = relative(c).dot(normal);
    c.rebound = approach > 1 ? approach * 0.19 : 0;
    strike.speed = Math.max(strike.speed, approach);
  }
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < n; i++) {
      const c = contacts[i];
      const v = relative(c).dot(normal);
      const j = Math.max(-c.push, (v + c.rebound) * c.mass);
      c.push += j;
      a.kick(c.r, normal, -j);
      b.kick(c.s, normal, j);
      strike.energy += j * (v - (0.5 * j) / c.mass);
      relative(c);
      const slip = delta.addScaledVector(normal, -delta.dot(normal)).length();
      if (slip < 1e-7 && c.friction.length() <= c.push * 0.42) continue;
      tangent.copy(delta).normalize();
      const inv = a.massTerm(c.r, tangent) + b.massTerm(c.s, tangent);
      tangent
        .multiplyScalar(slip / inv)
        .add(c.friction)
        .clampLength(0, c.push * 0.42);
      cross.subVectors(tangent, c.friction);
      c.friction.copy(tangent);
      const amount = cross.length();
      if (amount < 1e-8) continue;
      tangent.copy(cross).divideScalar(amount);
      strike.energy +=
        amount *
        (delta.dot(tangent) - 0.5 * amount * (a.massTerm(c.r, tangent) + b.massTerm(c.s, tangent)));
      a.kick(c.r, tangent, -amount);
      b.kick(c.s, tangent, amount);
    }
  }
  for (let i = 0; i < n; i++) {
    strike.impulse += contacts[i].push;
    strike.at.addScaledVector(points[i], contacts[i].push);
  }
  if (strike.impulse > 0) strike.at.divideScalar(strike.impulse);
  else strike.at.copy(points[0]);
  // A fitted box encloses voids behind a crumpled corner. Never move
  // two lattices apart by more than a skin plus the intervening motion.
  const limit = frameA && frameB ? 0.045 + strike.speed / 140 : Infinity;
  const correction = Math.min(limit, Math.max(0, depth - 0.014) * 0.64);
  const total = a.invMass + b.invMass;
  x.p.addScaledVector(normal, (-correction * a.invMass) / total);
  y.p.addScaledVector(normal, (correction * b.invMass) / total);
  if (strike.impulse > 0 || correction > 0) {
    for (const collider of [a, b]) {
      if (!collider.invMass) continue;
      const l = collider.body;
      if (l.rest || strike.speed > 0.5) l.still = 0;
      l.rest = false;
    }
  }
  return strike;
}
