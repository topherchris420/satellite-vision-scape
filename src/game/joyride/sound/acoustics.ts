import { Quaternion, Vector3, type PerspectiveCamera } from "three";
import { RADOME, RADOME_SHELL_LIFT } from "@/lib/site-layout";
import { GATES, STREET } from "../course";
import { FACILITY } from "../facility";
import { Screens, type Chassis, type SoundScene } from "./screens";
import { weights } from "./hrtf";
import { airIndex, airCutoff } from "./air";
import type { EarProfile } from "./profile";
import { sphereImage } from "./reflections";
import { EdgePath } from "./diffraction";
import { Cabin } from "./cabin";
import { Motion, SOUND_SPEED } from "./trajectory";

export { Motion, flight, SOUND_SPEED } from "./trajectory";

const HEAD_RADIUS = 0.0875;
const MEASURED_AT = 1.4;
const COVER = 0.42;
const MUFFLED = 1150;
const clamp = (a: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, a));
const direction = new Vector3(),
  point = new Vector3(),
  axis = new Vector3();
const mirror = new Vector3(),
  reflected = new Vector3(),
  pivot = new Vector3(),
  imageEar = new Vector3();
const arrival = new Vector3(),
  along = new Vector3(),
  departure = new Vector3();
const shells = FACILITY.domes
  .filter((d) => !d.roof)
  .map(({ at, radius }) => ({
    centre: new Vector3(at[0], RADOME.plinthHeight + radius * RADOME_SHELL_LIFT, at[1]),
    radius,
  }));

/** The derivative of arrival delay. No second pitch bend on top of the delay line. */
export function slope(ray: Vector3, v: Vector3, eye: Vector3) {
  const away = ray.dot(v);
  return clamp((away - ray.dot(eye)) / (SOUND_SPEED + away), -0.6, 0.6);
}

const up = new Vector3(0, 1, 0);

export interface Send {
  /** Distance in metres where this voice drops by 3 dB. */
  radius: number;
  level: number;
  /** The engine and chassis couple to the cabin more strongly than outside sources. */
  own?: boolean;
  bounce?: boolean;
  /** Unit radiation axis for a directional emitter such as an open exhaust. */
  axis?: Vector3;
}

const near = new Vector3();
/** Continue a ray from one ear through a close emitter to the
 * measurement sphere. This preserves its incident angle at that pinna.
 * Return the change in path length relative to the centre-direction
 * measurement, so that timing and level can be corrected independently. */
function earWeights(
  out: Float32Array,
  at: number,
  dir: Vector3,
  d: number,
  x: number,
  range: number,
) {
  near.copy(dir).multiplyScalar(d);
  near.x -= x;
  const length = near.length();
  near.divideScalar(length);
  const dot = x * near.x;
  near.multiplyScalar(Math.sqrt(range ** 2 - x * x + dot * dot) - dot);
  near.x += x;
  weights(out, at, near);
  return length - Math.sqrt(range ** 2 + x * x - 2 * range * x * dir.x);
}

export class Ray {
  readonly local = new Vector3();
  delay = 0;
  derivative = 0;
  cutoff = 0;
  gain = 0;
  distance = 0;
  air = 0;
  surface = 0;
  private left = 1;
  private right = 1;
  private leftHz = Infinity;
  private rightHz = Infinity;

  get shadedEar() {
    return Math.sign(this.left - this.right);
  }
  clearFilters() {
    this.left = this.right = 1;
    this.leftHz = this.rightHz = Infinity;
  }

  /** The window frame can shade the other ear from a passing truck.
   * Combine both layers independently. Keep the louder channel as the
   * path level when ranking secondary arrivals for the convolution budget. */
  transmit(left: number, right: number, leftHz: number, rightHz: number) {
    const l = this.left * left;
    const r = this.right * right;
    const peak = Math.max(l, r);
    this.gain *= peak;
    this.left = peak ? l / peak : 0;
    this.right = peak ? r / peak : 0;
    this.leftHz = Math.min(this.leftHz, leftHz);
    this.rightHz = Math.min(this.rightHz, rightHz);
    this.cutoff = Math.min(this.cutoff, Math.max(this.leftHz, this.rightHz));
  }

  /** Apply shared loss once, then the residual level and filtering to the
   * more obscured pinna. The browser panner receives the mean response. */
  screen(left: number, right: number) {
    if (!left && !right) return;
    const edge = Math.min(MUFFLED, this.cutoff);
    const filter = (amount: number) =>
      !amount ? this.cutoff : amount === 1 ? edge : this.cutoff * (edge / this.cutoff) ** amount;
    this.transmit(1 - (1 - COVER) * left, 1 - (1 - COVER) * right, filter(left), filter(right));
  }

  get monoGain() {
    return this.gain * (this.left + this.right) * 0.5;
  }
  get monoCutoff() {
    const limit = Math.min(airCutoff(this.air), this.cutoff);
    return Math.sqrt(Math.min(limit, this.leftHz) * Math.min(limit, this.rightHz));
  }

  /** Write a path to the worklet. Near-field level correction uses the actual
   * distances to the ears relative to the measurement sphere, not hard-panning. */
  write(
    out: Float32Array,
    at: number,
    id: number,
    cut: number,
    rate: number,
    head: number,
    profile?: EarProfile,
  ) {
    out[at] = id;
    out[at + 1] = this.delay * rate;
    out[at + 2] = this.derivative;
    const factor = (-2 * Math.PI) / rate;
    const left = Math.min(this.cutoff, this.leftHz);
    const right = Math.min(this.cutoff, this.rightHz);
    out[at + 3] = Math.exp(factor * left);
    out[at + 16] = left === right ? out[at + 3] : Math.exp(factor * right);
    let balance = 1;
    const range = profile?.distance ?? MEASURED_AT;
    const close = this.distance < range;
    out[at + 17] = +close;
    out[at + 18] = 0;
    out[at + 19] = this.air;
    if (close) {
      const d = Math.max(0.22, this.distance),
        r = (profile?.ear ?? HEAD_RADIUS) * head;
      const side = (2 * d * r * this.local.x) / (d * d + r * r);
      const ref = (2 * range * r * this.local.x) / (range ** 2 + r * r);
      balance = Math.pow(((1 + side) * (1 - ref)) / ((1 - side) * (1 + ref)), 0.25);
      const left = earWeights(out, at + 20, this.local, d, -r, range);
      const right = earWeights(out, at + 28, this.local, d, r, range);
      out[at + 18] = ((right - left) * rate) / SOUND_SPEED;
    }
    out[at + 4] = (this.gain / balance) * this.left;
    out[at + 5] = this.gain * balance * this.right;
    out[at + 6] = head;
    out[at + 7] = cut * 64 + this.surface;
    weights(out, at + 8, this.local);
  }
}

/** A single head follows the camera through chase, look-back, cockpit and cuts.
 * Directions are transformed into its local frame for both audio backends. */
export class Acoustics {
  readonly listener = new Motion(false);
  readonly inverse = new Quaternion();
  private readonly left = new Vector3();
  private readonly right = new Vector3();
  private readonly screens = new Screens();
  private readonly edge = new EdgePath();
  private readonly car = new Cabin();
  private shell = -1;
  private rib = false;
  private cabin = false;
  private wet = 0;
  private dry = false;
  cut = 0;
  private view = "";

  begin(
    state: SoundScene,
    camera: Pick<PerspectiveCamera, "position" | "quaternion">,
    dt: number,
    view: string,
    head = 1,
    scale = 1,
    chassis?: Chassis,
    ear = HEAD_RADIUS,
  ) {
    if (this.listener.move(camera.position, dt, view !== this.view)) this.cut++;
    this.view = view;
    this.inverse.copy(camera.quaternion).invert();
    this.right.set(ear * head, 0, 0).applyQuaternion(camera.quaternion);
    this.left.copy(camera.position).sub(this.right);
    this.right.add(camera.position);
    this.cabin =
      view === "Cockpit" &&
      !!chassis &&
      this.car.begin(chassis, camera.position, this.listener.velocity, this.left, this.right);
    this.wet = state.water;
    this.dry = !!state.takedown?.dry;
    this.screens.begin(state, camera.position, scale, chassis);
    // Reflect the closest loud arrivals from the same shells seen on screen.
    this.shell = -1;
    let best = 83;
    for (let i = 0; i < shells.length; i++) {
      const shell = shells[i],
        gap = shell.centre.distanceTo(camera.position) - shell.radius;
      if (gap < best) {
        this.shell = i;
        best = gap;
      }
    }
    this.rib = GATES.some(([lo, hi]) => state.car.s >= lo && state.car.s <= hi);
  }

  private shade(ear: Vector3, motion: Motion) {
    const w = motion.arrival(ear);
    return this.screens.shade(ear, w.position, w.seconds);
  }

  /** Solve a separate image path for each ear. The dome's tangent at the
   * specular point is a local approximation across the width of the head. */
  private reflectedShade(ear: Vector3, motion: Motion, normal: Vector3, offset: number) {
    const gap = ear.dot(normal) - offset;
    imageEar.copy(ear).addScaledVector(normal, -2 * gap);
    const w = motion.arrival(imageEar);
    const t = gap / (gap + w.position.dot(normal) - offset);
    if (!(t > 0 && t < 1)) return 1;
    pivot.lerpVectors(imageEar, w.position, t);
    const leg = t * w.seconds;
    const near = this.screens.shade(ear, pivot, leg, 0, false);
    return near === 1
      ? near
      : Math.max(near, this.screens.shade(pivot, w.position, w.seconds - leg, leg));
  }

  private screenImage(ray: Ray, motion: Motion, normal: Vector3, offset: number) {
    ray.screen(
      this.reflectedShade(this.left, motion, normal, offset),
      this.reflectedShade(this.right, motion, normal, offset),
    );
  }

  private trace(
    to: Ray,
    p: Vector3,
    v: Vector3,
    send: Send,
    attenuation: number,
    cutoff: number,
    radiation: Vector3,
    plane?: Vector3,
    emitted?: Vector3,
    interior?: ReturnType<Cabin["echo"]>,
  ) {
    direction.subVectors(p, this.listener.position);
    const distance = direction.length();
    const seconds = distance / SOUND_SPEED;
    if (distance < 1e-4) direction.set(0, 0, -1);
    direction.normalize();
    if (send.axis) {
      // A mirror source also mirrors its radiation pattern. Keep the
      // long-wave rumble around the pipe and shade the hiss behind it.
      const source = radiation.lengthSq() ? radiation : send.axis;
      let cosine = -(emitted ?? direction).dot(source);
      if (plane) cosine += 2 * direction.dot(plane) * source.dot(plane);
      const facing = clamp((1 + cosine) * 0.5, 0, 1);
      attenuation *= 0.68 + 0.32 * facing;
      cutoff = Math.min(cutoff, 1580 + 18200 * facing * facing);
    }
    to.derivative = slope(direction, v, this.listener.velocity);
    to.local.copy(direction).applyQuaternion(this.inverse);
    to.distance = distance;
    // A minimum lag of 0.5 ms fits the interaural difference even inside the car.
    to.delay = clamp(seconds, 0.0005, 0.6);
    const range = distance / send.radius;
    to.gain = (send.level * attenuation) / Math.sqrt(1 + range * range);
    to.cutoff = cutoff;
    to.air = airIndex(distance, this.dry);
    to.clearFilters();
    if (interior) interior.transmit(to, !!send.own);
    else if (this.cabin) this.car.transmit(to, p, seconds, !!send.own);
  }

  private diffract(motion: Motion, send: Send, ray: Ray, straight: number, strength: number) {
    const eye = this.listener.position;
    const { a, b, va, vb, feature } = this.edge;
    arrival.subVectors(a, eye);
    along.subVectors(b, a);
    const leg = arrival.length();
    if (leg < 0.01) return;
    const w = motion.arrival(b, (leg + along.length()) / SOUND_SPEED);
    const distance = w.seconds * SOUND_SPEED;
    if (distance < straight || w.seconds > 0.6) return;
    this.edge.attenuate(distance - straight);
    departure.subVectors(w.position, b).normalize();
    arrival.divideScalar(leg);
    mirror.copy(eye).addScaledVector(arrival, distance);
    this.trace(
      ray,
      mirror,
      w.velocity,
      send,
      strength * this.edge.gain,
      this.edge.cutoff,
      w.axis,
      undefined,
      departure,
    );
    // The propagation distance includes all legs. The final edge sets the
    // incident direction and near-field parallax. Each leg changes pitch once.
    ray.surface = feature;
    ray.distance = leg;
    const rate =
      (1 - slope(arrival, va, this.listener.velocity)) *
      (1 - slope(along.normalize(), vb, va)) *
      (1 - slope(departure, w.velocity, vb));
    ray.derivative = clamp(1 - rate, -0.6, 0.6);
  }

  paths(
    motion: Motion,
    send: Send,
    direct: Ray,
    road: Ray,
    structure: Ray,
    edge?: Ray,
    interior?: Ray,
  ) {
    const eye = this.listener.position;
    const left = this.shade(this.left, motion);
    const right = this.shade(this.right, motion);
    const heard = motion.arrival(eye);
    this.trace(direct, heard.position, heard.velocity, send, 1, 20500, heard.axis);
    direct.screen(left, right);
    if (edge) {
      edge.gain = 0;
      const strength = Math.min(left, right);
      if (
        strength * direct.gain > 0.003 &&
        this.screens.detour(eye, heard.position, heard.seconds, this.edge, edge.surface)
      ) {
        this.diffract(motion, send, edge, direct.distance, strength);
      }
    }
    if (interior) {
      interior.gain = 0;
      if (this.cabin && direct.gain >= 0.018) {
        const straight = motion.arrival(eye);
        const r = this.car.echo(motion, straight.position, straight.seconds, interior.surface);
        if (r && r.seconds >= direct.delay) {
          this.trace(
            interior,
            r.image,
            r.velocity,
            send,
            r.level,
            r.hz,
            r.axis,
            undefined,
            r.departure,
            r,
          );
          // The reflecting panel travels with the listener. The incoming
          // leg is the only leg with a relative Doppler shift.
          interior.derivative = slope(r.departure, r.velocity, this.listener.velocity);
          interior.surface = r.surface;
          const cover = this.screens.shade(r.point, r.emitted, r.seconds - r.leg, r.leg);
          interior.screen(cover, cover);
        }
      }
    }
    road.gain = structure.gain = 0;
    if (!send.bounce || direct.gain < 0.018) return;
    const p = motion.position;
    // Mirror the receiver first. This selects the emission time for the
    // longer reflected path, which may precede a swerve or sudden stop.
    if (p.y > 0.05 && eye.y > 0.1) {
      imageEar.copy(eye).y = -eye.y;
      const bounce = motion.arrival(imageEar);
      mirror.copy(bounce.position).y *= -1;
      reflected.copy(bounce.velocity).y *= -1;
      const angle = 1 - Math.abs(eye.y - mirror.y) / Math.max(0.15, eye.distanceTo(mirror));
      const gain = 0.15 + 0.12 * angle + 0.16 * this.wet;
      road.surface = 2;
      this.trace(road, mirror, reflected, send, gain, 5700 + 3200 * this.wet, bounce.axis, up);
      this.screenImage(road, motion, up, 0);
    }
    if (this.rib && p.y < 7 && eye.y < STREET.rib.top && direct.distance < 35) {
      imageEar.copy(eye).y = 2 * STREET.rib.top - eye.y;
      const bounce = motion.arrival(imageEar);
      mirror.copy(bounce.position).y = 2 * STREET.rib.top - bounce.position.y;
      reflected.copy(bounce.velocity).y *= -1;
      structure.surface = 1;
      this.trace(structure, mirror, reflected, send, 0.27, 7500, bounce.axis, up);
      this.screenImage(structure, motion, up, STREET.rib.top);
      return;
    }
    if (this.shell < 0) return;
    const { centre, radius } = shells[this.shell];
    if (p.distanceTo(centre) - radius > 92) return;
    let spread = sphereImage(eye, p, centre, radius, point, axis);
    if (!spread) return;
    // The dome normal and emission time depend on each other.
    const bounce = motion.arrival(point, eye.distanceTo(point) / SOUND_SPEED);
    spread = sphereImage(eye, bounce.position, centre, radius, point, axis);
    if (!spread || point.y < RADOME.plinthHeight) return;
    const { position: origin, velocity: v } = bounce;
    const gap = axis.dot(origin) - axis.dot(point);
    mirror.copy(origin).addScaledVector(axis, -2 * gap);
    reflected.copy(v).addScaledVector(axis, -2 * axis.dot(v));
    structure.surface = this.shell + 3;
    this.trace(structure, mirror, reflected, send, 0.67 * spread, 5100, bounce.axis, axis);
    if (structure.distance > SOUND_SPEED * 0.6) structure.gain = 0;
    else this.screenImage(structure, motion, axis, axis.dot(point));
  }
}
