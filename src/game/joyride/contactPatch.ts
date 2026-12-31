import * as fixed from "./deterministic";
import { Matrix3, Vector3 } from "three";
import type { collide } from "./collision";
import type { Wreck } from "./model";
import { CARS, massProperties, reconcile, SHELL, type Frame } from "./structure";
import { hubAt } from "./runningGear";

type Hit = NonNullable<ReturnType<typeof collide>>;
interface Footprint {
  id: number;
  weight: Float64Array;
  offset: number[];
}

/** Two sets of material points pressed against one another. No pointers
 * to mutable scene objects or to a particular snapshot of the replay. */
export interface Patch {
  a: Footprint;
  b: Footprint;
  normal: number[];
  span: number;
  crush: number;
  age: number;
  impulse: number;
  friction: number;
  work: number;
}
const n = new Vector3(),
  t = new Vector3(),
  point = new Vector3(),
  impulse = new Vector3();
const temp = new Vector3(),
  u = new Vector3(),
  v = new Vector3(),
  delta = new Vector3();

/** Spread the contact over the outermost participating metal. Exclude
 * distant structure on the same plane. Tyres project past their bearings,
 * so a side blow at axle height can load the wheel before the frame. */
function footprint(w: Wreck, at: Vector3, normal: Vector3, sign: number, speed: number): Footprint {
  const { net, wheels } = w.frame;
  const { radius, width } = CARS[w.kind];
  const weight = new Float64Array(net.count);
  // A light tap stays shallow. A fast impact loads a broader section
  // of the crash box including the structure behind the bumper.
  const severity = Math.min(1, speed / 48);
  const patch = 0.64 + 0.33 * severity;
  const section = 0.24 + 0.2 * severity;
  let total = 0;
  const area = (p: Vector3, reach: number) => {
    const r = temp.subVectors(at, p);
    const dot = r.dot(normal) * sign;
    const transverse = r.lengthSq() - dot * dot;
    const depth = Math.max(0, dot - reach);
    return fixed.exp(-0.5 * ((depth * depth) / section ** 2 + transverse / patch ** 2));
  };
  u.setScalar(0);
  for (let i = 0; i < SHELL; i++) {
    point.fromArray(net.x, i * 3);
    const k = area(point, 0.065) * Math.fround(((net.mass[i] * net.count) / w.frame.mass) ** 0.64);
    total += k;
    weight[i] = k;
    u.addScaledVector(point, k);
  }
  for (const wheel of wheels) {
    if (wheel.detached) continue;
    hubAt(net.x, wheel, point);
    const axis = v
      .fromArray(net.x, wheel.outer * 3)
      .sub(temp.fromArray(net.x, wheel.inner * 3))
      .normalize();
    const lean = normal.dot(axis);
    const reach = width * 0.5 * Math.abs(lean) + radius * Math.sqrt(Math.max(0, 1 - lean * lean));
    const k = area(point, reach) * 0.82;
    total += k;
    for (const i of wheel.upright) {
      const amount = (k * net.mass[i]) / wheel.unsprung;
      weight[i] = amount;
      u.addScaledVector(temp.fromArray(net.x, i * 3), amount);
    }
  }
  u.multiplyScalar(1 / total);
  for (let i = 0; i < weight.length; i++) weight[i] /= total;
  return { id: w.id, weight, offset: temp.subVectors(at, u).toArray() };
}

/** Discard the instantaneous rigid response but retain the initial split
 * position correction. This correction is absent from every velocity. */
export function connect(a: Wreck, b: Wreck, hit: Hit, wet: boolean): Patch {
  for (const [i, w] of [a, b].entries()) {
    const start = hit.incoming[i];
    w.body.v.copy(start.v);
    w.body.spin.copy(start.spin);
    w.body.rest = false;
    w.body.still = 0;
    reconcile(w.frame, w.body);
  }
  return {
    a: footprint(a, hit.at, hit.normal, 1, hit.speed),
    b: footprint(b, hit.at, hit.normal, -1, hit.speed),
    // Sliding paint and folded metal have less shear grip than rubber
    // on tarmac. A wet, fast glancing contact slips most easily.
    friction: (wet ? 0.055 : 0.14) + (wet ? 0.15 : 0.21) * fixed.exp(-hit.speed / 25),
    normal: hit.normal.toArray(),
    span: temp.subVectors(b.body.p, a.body.p).add(b.frame.cg).sub(a.frame.cg).dot(hit.normal),
    crush: 0,
    age: 0,
    impulse: 0,
    work: 0,
  };
}

class Surface {
  private f!: Frame;
  private weight!: Float64Array;
  cm = new Vector3();
  private linear = new Vector3();
  private blend = 0;
  private omega = new Vector3();
  private inverse = new Matrix3();
  private r = new Vector3();
  private c = new Vector3();
  private offset = new Vector3();
  private inv = 0;
  p = new Vector3();
  at = new Vector3();
  speed = new Vector3();

  update(f: Frame, patch: Footprint) {
    const { x, v, w } = f.net;
    this.f = f;
    this.weight = patch.weight;
    this.p.setScalar(0);
    this.speed.setScalar(0);
    this.inv = 0;
    let sum = 0;
    for (let i = 0; i < patch.weight.length; i++) {
      const k = patch.weight[i];
      if (!k || !w[i]) continue;
      sum += k;
      this.p.addScaledVector(temp.fromArray(x, i * 3), k);
      this.speed.addScaledVector(temp.fromArray(v, i * 3), k);
      this.inv += k * k * w[i];
    }
    // A departing corner cannot carry a load for its former owner.
    if (sum < 0.42) return false;
    if (sum < 0.999999) {
      for (let i = 0; i < patch.weight.length; i++)
        patch.weight[i] = w[i] ? patch.weight[i] / sum : 0;
      this.p.divideScalar(sum);
      this.speed.divideScalar(sum);
      this.inv /= sum * sum;
    }
    this.at.fromArray(patch.offset).add(this.p);
    massProperties(f, this.cm, this.omega, this.inverse, this.linear);
    return true;
  }

  locate(point: Vector3, blend: number) {
    // As successive sections compact the footprint grows. Its weights
    // transition towards mass fractions. At full lock only the rigid
    // modes remain: there is no stroke left for a further local buckle.
    this.blend = blend;
    const centre = 1 / this.f.mass;
    this.inv = centre + (this.inv - centre) * (1 - blend) ** 2;
    this.c.subVectors(this.p, this.cm).multiplyScalar(1 - blend);
    this.r.subVectors(point, this.cm);
    this.offset.subVectors(this.r, this.c);
    this.speed.lerp(this.linear, blend);
    this.speed.add(temp.crossVectors(this.omega, this.offset));
  }

  // The internal pressure field already has the correct total force.
  // Replace its torque about C by the torque at the shared contact P.
  // The projected inverse mass is W + [P x]ᵀ I⁻¹ [P x] − [C x]ᵀ I⁻¹ [C x].
  mass(axis: Vector3, other: Vector3) {
    const p = u
      .crossVectors(this.r, axis)
      .applyMatrix3(this.inverse)
      .dot(v.crossVectors(this.r, other));
    const c = u
      .crossVectors(this.c, axis)
      .applyMatrix3(this.inverse)
      .dot(v.crossVectors(this.c, other));
    return (axis === other ? this.inv : 0) + p - c;
  }

  apply(j: Vector3, sign: number) {
    const { x, v, w } = this.f.net;
    const spin = u.crossVectors(this.offset, j).applyMatrix3(this.inverse).multiplyScalar(sign);
    for (let i = 0; i < w.length; i++) {
      if (!w[i]) continue;
      const k = (this.weight[i] * w[i] * (1 - this.blend) + this.blend / this.f.mass) * sign,
        o = i * 3;
      const dx = x[o] - this.cm.x,
        dy = x[o + 1] - this.cm.y,
        dz = x[o + 2] - this.cm.z;
      v[o] += k * j.x + spin.y * dz - spin.z * dy;
      v[o + 1] += k * j.y + spin.z * dx - spin.x * dz;
      v[o + 2] += k * j.z + spin.x * dy - spin.y * dx;
    }
  }
}
const left = new Surface(),
  right = new Surface();

/** Inelastic contact on the structural clock. Rebound comes from the
 * beams. The constraint transmits compression only. It cannot pull the
 * cars back together, even in a low-speed scrape or a glancing impact. */
export function transmit(p: Patch, a: Frame, b: Frame, h: number) {
  p.age += h;
  if (p.age > 0.145 || !left.update(a, p.a) || !right.update(b, p.b)) return false;
  n.fromArray(p.normal);
  delta.subVectors(right.at, left.at);
  const gap = delta.dot(n);
  if (gap > 0.09 || delta.lengthSq() > 0.93 ** 2) return false;
  point.lerpVectors(left.at, right.at, 0.5);
  p.crush = Math.max(p.crush, p.span - temp.subVectors(right.cm, left.cm).dot(n));
  const stroke = Math.max(0.34, Math.min(1.35, p.span * 0.26));
  const blend = Math.min(1, Math.max(0, (p.crush / stroke - 0.18) / 0.82));
  left.locate(point, blend);
  right.locate(point, blend);
  delta.subVectors(left.speed, right.speed);
  const approach = delta.dot(n);
  if (approach <= 0) return true;
  const inv = left.mass(n, n) + right.mass(n, n);
  const push = approach / inv;
  impulse.copy(n).multiplyScalar(push);
  p.impulse += push;
  p.work += 0.5 * push * approach;
  t.copy(delta).addScaledVector(n, -approach);
  const slip = t.length();
  if (slip > 1e-7) {
    t.divideScalar(slip);
    const lateral = slip - push * (left.mass(n, t) + right.mass(n, t));
    const invT = left.mass(t, t) + right.mass(t, t);
    const friction = Math.max(-p.friction * push, Math.min(p.friction * push, lateral / invT));
    impulse.addScaledVector(t, friction);
    p.work += friction * (lateral - 0.5 * friction * invT);
  }
  left.apply(impulse, -1);
  right.apply(impulse, 1);
  return true;
}
