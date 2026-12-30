import { Vector3 } from "three";
import type { Vec } from "../model";

export const SOUND_SPEED = 343;

/** Solve |source - listener - velocity * t| = c * t on a subsonic segment. */
export function flight(distance: Vector3, v: Vector3) {
  const a = SOUND_SPEED * SOUND_SPEED - v.lengthSq(),
    b = distance.dot(v);
  return (Math.sqrt(b * b + a * distance.lengthSq()) - b) / a;
}

const span = new Vector3(),
  rel = new Vector3(),
  other = new Vector3();
// 0.6 s of propagation even on a 360 Hz display. At racing speeds a car
// can cover a bend or reverse its direction in the time sound takes to arrive.
const COUNT = 256,
  STRIDE = 10;
const index = (n: number) => (n & (COUNT - 1)) * STRIDE;

class Wave {
  /** Position and radiation axis at the instant of emission. */
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly axis = new Vector3();
  seconds = 0;
}

/** Positions are on the presentation clock, so a slow-motion shot changes
 * propagation speed relative to the vehicles without changing the mixer rate. */
export class Motion {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  private readonly axis = new Vector3();
  private readonly wave = new Wave();
  private started = false;
  private samples?: Float64Array;
  private count = 0;
  private now = 0;

  constructor(private readonly track = true) {}

  private record() {
    const data = (this.samples ??= new Float64Array(COUNT * STRIDE));
    const k = index(this.count++);
    data[k] = this.now;
    this.position.toArray(data, k + 1);
    this.velocity.toArray(data, k + 4);
    this.axis.toArray(data, k + 7);
  }

  move(p: Vec, dt: number, cut = false, axis?: Vector3) {
    span.set(p.x, p.y, p.z).sub(this.position);
    const limit = Math.min(135 * dt + 0.15, 240 * dt);
    const jump = !this.started || cut || dt > 0.2 || span.lengthSq() > limit * limit;
    if (jump) {
      this.velocity.set(0, 0, 0);
      this.count = this.now = 0;
    } else if (dt > 1e-5) {
      // Stationary one-shots never need a ring.
      if (this.track && !this.count) this.record();
      this.velocity.lerp(span.divideScalar(dt).clampLength(0, 135), 1 - Math.exp(-dt * 42));
      this.now += dt;
    }
    this.position.set(p.x, p.y, p.z);
    if (axis) this.axis.copy(axis);
    this.started = true;
    if (this.track && !jump && dt > 1e-5) this.record();
    return jump;
  }

  /** Continue a fading engine while the final samples travel to the listener. */
  coast(dt: number) {
    this.move(other.copy(this.position).addScaledVector(this.velocity, dt), dt);
  }

  /** Find the interval whose wave reaches the receiver now. The radius
   * grows faster than the source can move, so there is only one crossing.
   * 'leg' reserves travel time from a curved reflector to the ear. The
   * result is borrowed until the next call on this source. */
  arrival(ear: Vector3, leg = 0) {
    const w = this.wave,
      data = this.samples;
    if (!data || this.count < 2) {
      w.velocity.copy(this.velocity);
      w.axis.copy(this.axis);
      rel.subVectors(this.position, ear).addScaledVector(this.velocity, -leg);
      w.seconds = leg + flight(rel, w.velocity);
      w.position.copy(this.position).addScaledVector(this.velocity, -w.seconds);
      return w;
    }
    let older = Math.max(0, this.count - COUNT),
      newer = this.count - 1;
    while (newer - older > 1) {
      const i = (older + newer) >>> 1,
        k = index(i);
      const radius = (this.now - data[k] - leg) * SOUND_SPEED;
      if (radius >= 0 && rel.fromArray(data, k + 1).distanceToSquared(ear) <= radius * radius)
        older = i;
      else newer = i;
    }
    const a = index(older),
      b = index(newer);
    const age = this.now - data[b],
      dt = data[b] - data[a];
    w.position.fromArray(data, b + 1);
    span.subVectors(w.position, other.fromArray(data, a + 1)).divideScalar(dt);
    rel.subVectors(w.position, ear).addScaledVector(span, age - leg);
    w.seconds = leg + flight(rel, span);
    w.position.addScaledVector(span, age - w.seconds);
    // Exact positions for timing, smoothed velocities for pitch prediction
    // between packets. Before the first real arrival extend the oldest segment.
    const f = Math.min(1, Math.max(0, (w.seconds - age) / dt));
    w.velocity.fromArray(data, b + 4).lerp(other.fromArray(data, a + 4), f);
    w.axis
      .fromArray(data, b + 7)
      .lerp(other.fromArray(data, a + 7), f)
      .normalize();
    return w;
  }
}
