import { Euler, Quaternion, Vector3, type Object3D } from "three";
import { CONTAINERS, curvature, heading, path } from "../course";
import type { JoyrideState, Rider, WreckKind } from "../model";
import { CARS, roadVector } from "../wreck";
import type { EdgePath } from "./diffraction";

export type SoundScene = Pick<JoyrideState, "water" | "takedown"> &
  Partial<Pick<JoyrideState, "police" | "roadblocks" | "lateral" | "vertical">> & {
    car: Pick<Rider, "s"> | Rider;
  };
export type Chassis = Pick<Object3D, "position" | "quaternion">;
const unit = (x: number) => Math.max(0, Math.min(1, x));

class Screen {
  readonly p = new Vector3();
  readonly velocity = new Vector3();
  readonly inverse = new Quaternion();
  readonly axis = new Vector3(0, 1, 0);
  readonly half = new Vector3();
  rate = 0;
  radius2 = 0;
  attached = false;
}
const containers = CONTAINERS.map((box) => {
  const b = new Screen();
  path(box.s, box.x, 1.3, b.p);
  b.inverse.setFromAxisAngle(b.axis, heading(box.s));
  b.half.set(box.width, 1.3, box.length);
  b.radius2 = b.half.lengthSq();
  return b;
});

const origin = new Vector3(),
  delta = new Vector3(),
  closest = new Vector3();
const basis = new Quaternion(),
  turn = new Quaternion(),
  angles = new Euler();

/** Trace backwards from each ear to the source at emission. In a frame
 * translating with the blocker this is an ordinary segment. Its angular
 * pose is sampled at the point of closest approach to that segment. */
function coverage(
  b: Screen,
  ear: Vector3,
  from: Vector3,
  seconds: number,
  lag: number,
  emitter: boolean,
) {
  // On the far leg of a reflection the receiver is the bounce point at
  // the earlier instant when the wave hit it, not at the listening time.
  origin.subVectors(ear, b.p).addScaledVector(b.velocity, lag);
  delta.subVectors(from, ear).addScaledVector(b.velocity, seconds);
  const fraction = unit(-origin.dot(delta) / Math.max(1e-8, delta.lengthSq()));
  if (closest.copy(origin).addScaledVector(delta, fraction).lengthSq() > b.radius2) return 0;
  basis.copy(b.inverse);
  if (b.rate) basis.multiply(turn.setFromAxisAngle(b.axis, b.rate * (lag + seconds * fraction)));
  origin.applyQuaternion(basis);
  delta.applyQuaternion(basis);
  const { half } = b;

  // Sirens and exhausts sit just outside the body shell they belong to.
  if (
    emitter &&
    b.attached &&
    Math.abs(origin.x + delta.x) < half.x + 0.18 &&
    Math.abs(origin.y + delta.y) < half.y + 0.18 &&
    Math.abs(origin.z + delta.z) < half.z + 0.18
  )
    return 0;

  let enter = 0,
    leave = 1;
  function slab(a: number, d: number, h: number) {
    if (Math.abs(d) < 1e-6) return Math.abs(a) < h;
    const mid = -a / d;
    const span = h / Math.abs(d);
    enter = Math.max(enter, mid - span);
    leave = Math.min(leave, mid + span);
    return leave > enter;
  }
  if (
    !slab(origin.x, delta.x, half.x) ||
    !slab(origin.y, delta.y, half.y) ||
    !slab(origin.z, delta.z, half.z) ||
    enter < 0.001 ||
    (emitter && leave > 0.999)
  )
    return 0;
  // Give each ear a small finite aperture. At a grazing edge fade the
  // high-frequency shadow over the last 30 mm instead of switching it.
  closest.copy(origin).addScaledVector(delta, (enter + leave) * 0.5);
  const margin = Math.min(
    half.x - Math.abs(closest.x),
    half.y - Math.abs(closest.y),
    half.z - Math.abs(closest.z),
  );
  const f = unit(margin / 0.03);
  return f * f * (3 - 2 * f);
}

/** Reuse the actual car hulls. Velocity in metres per second of presentation
 * time includes slow motion. No object in the simulation gets written to. */
export class Screens {
  private readonly cars: Screen[] = [];
  private count = 0;
  private speed = 1;
  private box(half: Vector3) {
    const b = (this.cars[this.count++] ??= new Screen());
    b.half.copy(half);
    b.radius2 = half.lengthSq();
    return b;
  }
  private vehicle(c: Rider, type: WreckKind, across = 0, up = 0, body?: Chassis) {
    if (!c.active) return;
    const { half, lift } = CARS[type];
    const b = this.box(half);
    if (body) {
      b.p.copy(body.position);
      b.inverse.copy(body.quaternion);
    } else {
      path(c.s, c.x, c.y, b.p);
      b.inverse.setFromEuler(angles.set(-c.pitch, Math.PI - heading(c.s) - c.yaw, c.roll, "YXZ"));
    }
    b.p.add(closest.set(0, lift, 0).applyQuaternion(b.inverse));
    b.inverse.invert();
    b.attached = true;
    roadVector(c.s, c.speed, across, up, b.velocity).multiplyScalar(this.speed);
    b.rate = -curvature(c.s) * c.speed * this.speed;
    b.axis.set(0, 1, 0);
  }

  begin(state: SoundScene, eye: Vector3, scale: number, chassis?: Chassis) {
    this.count = 0;
    this.speed = scale;
    const game = state.takedown;
    const near = (r: Rider) => Math.abs(r.s - state.car.s) < 115;
    if (chassis && !game?.crash && "speed" in state.car)
      this.vehicle(state.car, "mustang", state.lateral, state.vertical, chassis);
    for (const r of state.police ?? [])
      if (near(r))
        this.vehicle(
          r,
          r.rival ? "coupe" : "cruiser",
          r.lateral,
          r.rival ? game?.duel?.vertical : 0,
        );
    for (const c of state.roadblocks ?? []) if (near(c)) this.vehicle(c, "cruiser");
    for (const c of game?.civilians ?? []) if (near(c)) this.vehicle(c, c.kind, c.lateral);
    for (const { body } of game?.wrecks ?? []) {
      if (body.p.distanceToSquared(eye) > 115 ** 2) continue;
      const b = this.box(body.half);
      b.attached = true;
      b.p.copy(body.p);
      b.inverse.copy(body.turn).invert();
      b.velocity.copy(body.v).multiplyScalar(scale);
      b.axis.copy(body.spin).normalize();
      b.rate = body.spin.length() * scale;
    }
  }

  shade(ear: Vector3, from: Vector3, seconds: number, lag = 0, emitter = true) {
    let amount = 0;
    for (const b of containers)
      amount = Math.max(amount, coverage(b, ear, from, seconds, lag, emitter));
    for (let i = 0; i < this.count && amount < 1; i++)
      amount = Math.max(amount, coverage(this.cars[i], ear, from, seconds, lag, emitter));
    return amount;
  }

  /** A single-box approximation cannot account for paths around a second
   * obstacle. Keep just transmission and reflections in a deep pile-up. */
  detour(eye: Vector3, from: Vector3, seconds: number, path: EdgePath, prefer: number) {
    let blocker: Screen | undefined;
    for (let i = -containers.length; i < this.count; i++) {
      const box = i < 0 ? containers[i + containers.length] : this.cars[i];
      if (coverage(box, eye, from, seconds, 0, true) <= 0) continue;
      if (blocker) return false;
      blocker = box;
    }
    return !!blocker && path.find(blocker, eye, from, seconds, prefer);
  }
}
