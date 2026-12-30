import { Quaternion, Vector3, type PerspectiveCamera } from "three";
import { RADOME, RADOME_SHELL_LIFT } from "@/lib/site-layout";
import { CONTAINERS, GATES, heading, path, STREET } from "../course";
import { FACILITY } from "../facility";
import type { JoyrideState, Vec } from "../model";
import { weights } from "./hrtf";
import { sphereImage } from "./reflections";

export const SOUND_SPEED = 343;
const HEAD_RADIUS = 0.0875;
const MEASURED_AT = 1.4;
const COVER = 0.42;
const MUFFLED = 1150;
export type SoundScene = Pick<JoyrideState, "water" | "takedown"> & {
  car: Pick<JoyrideState["car"], "s">;
};
const clamp = (a: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, a));
const direction = new Vector3(),
  point = new Vector3(),
  axis = new Vector3();
const mirror = new Vector3(),
  reflected = new Vector3(),
  rel = new Vector3();
const shells = FACILITY.domes
  .filter((d) => !d.roof)
  .map(({ at, radius }) => ({
    centre: new Vector3(at[0], RADOME.plinthHeight + radius * RADOME_SHELL_LIFT, at[1]),
    radius,
  }));

/** Velocity over display time, including bullet time. No derivative through a teleport. */
export class Motion {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  private started = false;
  move(p: Vec, dt: number, cut = false) {
    const v = rel.set(p.x, p.y, p.z).sub(this.position);
    const jump = !this.started || cut || dt > 0.2 || v.lengthSq() > (135 * dt + 0.15) ** 2;
    if (jump) this.velocity.set(0, 0, 0);
    else if (dt > 1e-5)
      this.velocity.lerp(v.divideScalar(dt).clampLength(0, 135), 1 - Math.exp(-dt * 42));
    this.position.set(p.x, p.y, p.z);
    this.started = true;
    return jump;
  }
}

/** Solve |source - listener - velocity * t| = c * t. v is subsonic.
 * Listen in the direction the car was in when it emitted the sample. */
export function flight(distance: Vector3, v: Vector3) {
  const a = SOUND_SPEED * SOUND_SPEED - v.lengthSq(),
    b = distance.dot(v);
  return (Math.sqrt(b * b + a * distance.lengthSq()) - b) / a;
}

/** The derivative of arrival delay. No second pitch bend on top of the delay line. */
export function slope(ray: Vector3, v: Vector3, eye: Vector3) {
  const away = ray.dot(v);
  return clamp((away - ray.dot(eye)) / (SOUND_SPEED + away), -0.6, 0.6);
}

interface Block {
  p: Vector3;
  inverse: Quaternion;
  half: Vector3;
}
const up = new Vector3(0, 1, 0),
  origin = new Vector3(),
  delta = new Vector3(),
  emitted = new Vector3();
const blocks = CONTAINERS.map((box) => ({
  p: path(box.s, box.x, 1.3),
  inverse: new Quaternion().setFromAxisAngle(up, heading(box.s)),
  half: new Vector3(box.width, 1.3, box.length),
}));

/** Segment vs oriented box. A source mounted on the vehicle is not behind it. */
function masks(b: Block, ear: Vector3, src: Vector3) {
  origin.subVectors(ear, b.p).applyQuaternion(b.inverse);
  delta.subVectors(src, ear).applyQuaternion(b.inverse);
  let enter = 0,
    leave = 1;
  const slab = (a: number, d: number, half: number) => {
    if (Math.abs(d) < 1e-5) return Math.abs(a) < half;
    const r = -a / d,
      h = half / Math.abs(d);
    enter = Math.max(enter, r - h);
    leave = Math.min(leave, r + h);
    return leave > enter;
  };
  return (
    slab(origin.x, delta.x, b.half.x) &&
    slab(origin.y, delta.y, b.half.y) &&
    slab(origin.z, delta.z, b.half.z) &&
    enter > 0.001 &&
    leave < 0.999
  );
}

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
/** Continue a ray from one ear through a close emitter to the 1.4 m
 * measurement sphere. This preserves its incident angle at that pinna.
 * Return the change in path length relative to the centre-direction
 * measurement, so that timing and level can be corrected independently. */
function earWeights(out: Float32Array, at: number, dir: Vector3, d: number, x: number) {
  near.copy(dir).multiplyScalar(d);
  near.x -= x;
  const length = near.length();
  near.divideScalar(length);
  const dot = x * near.x;
  near.multiplyScalar(Math.sqrt(MEASURED_AT ** 2 - x * x + dot * dot) - dot);
  near.x += x;
  weights(out, at, near);
  return length - Math.sqrt(MEASURED_AT ** 2 + x * x - 2 * MEASURED_AT * x * dir.x);
}

export class Ray {
  readonly local = new Vector3();
  delay = 0;
  derivative = 0;
  cutoff = 0;
  gain = 0;
  distance = 0;
  surface = 0;
  /** At a sightline grazing a screen just one ear can be behind it. */
  shadedEar = 0;

  get monoGain() {
    return this.gain * (this.shadedEar ? (1 + COVER) / 2 : 1);
  }
  get monoCutoff() {
    return this.shadedEar ? Math.sqrt(this.cutoff * MUFFLED) : this.cutoff;
  }

  /** Write a path to the worklet. Near-field level correction uses the actual
   * distances to the ears relative to the 1.4 m measurement, not hard-panning. */
  write(out: Float32Array, at: number, id: number, cut: number, rate: number, head: number) {
    out[at] = id;
    out[at + 1] = this.delay * rate;
    out[at + 2] = this.derivative;
    const pole = Math.exp((-2 * Math.PI * this.cutoff) / rate);
    const shaded = this.shadedEar
      ? Math.exp((-2 * Math.PI * Math.min(this.cutoff, MUFFLED)) / rate)
      : pole;
    out[at + 3] = this.shadedEar < 0 ? shaded : pole;
    out[at + 16] = this.shadedEar > 0 ? shaded : pole;
    let balance = 1;
    const close = this.distance < MEASURED_AT;
    out[at + 17] = +close;
    out[at + 18] = 0;
    if (close) {
      const d = Math.max(0.22, this.distance),
        r = HEAD_RADIUS * head;
      const side = (2 * d * r * this.local.x) / (d * d + r * r);
      const ref = (2 * MEASURED_AT * r * this.local.x) / (MEASURED_AT ** 2 + r * r);
      balance = Math.pow(((1 + side) * (1 - ref)) / ((1 - side) * (1 + ref)), 0.25);
      const left = earWeights(out, at + 20, this.local, d, -r);
      const right = earWeights(out, at + 28, this.local, d, r);
      out[at + 18] = ((right - left) * rate) / SOUND_SPEED;
    }
    out[at + 4] = (this.gain / balance) * (this.shadedEar < 0 ? COVER : 1);
    out[at + 5] = this.gain * balance * (this.shadedEar > 0 ? COVER : 1);
    out[at + 6] = head;
    out[at + 7] = cut * 64 + this.surface;
    weights(out, at + 8, this.local);
  }
}

/** A single head follows the camera through chase, look-back, cockpit and cuts.
 * Directions are transformed into its local frame for both audio backends. */
export class Acoustics {
  readonly listener = new Motion();
  readonly inverse = new Quaternion();
  private readonly left = new Vector3();
  private readonly right = new Vector3();
  private readonly vehicles: Block[] = [];
  private count = 0;
  private shell = -1;
  private rib = false;
  private cabin = false;
  private wet = 0;
  cut = 0;
  private view = "";

  private box() {
    return (this.vehicles[this.count++] ??= {
      p: new Vector3(),
      inverse: new Quaternion(),
      half: new Vector3(),
    });
  }

  begin(
    state: SoundScene,
    camera: Pick<PerspectiveCamera, "position" | "quaternion">,
    dt: number,
    view: string,
    head = 1,
  ) {
    if (this.listener.move(camera.position, dt, view !== this.view)) this.cut++;
    this.view = view;
    this.inverse.copy(camera.quaternion).invert();
    this.right.set(HEAD_RADIUS * head, 0, 0).applyQuaternion(camera.quaternion);
    this.left.copy(camera.position).sub(this.right);
    this.right.add(camera.position);
    this.cabin = view === "Cockpit";
    this.wet = state.water;
    this.count = 0;
    for (const c of state.takedown?.civilians ?? []) {
      if (c.kind === "sedan" || Math.abs(c.s - state.car.s) > 95) continue;
      const b = this.box();
      const truck = c.kind === "truck";
      b.half.set(truck ? 1.2 : 1, truck ? 1.5 : 1, truck ? 3.9 : 2.6);
      path(c.s, c.x, c.y + (truck ? 1.68 : 1.12), b.p);
      b.inverse.setFromAxisAngle(up, heading(c.s) + c.yaw);
    }
    // The same centre, half extents and orientation as the crash solver.
    for (const { body } of state.takedown?.wrecks ?? []) {
      if (body.p.distanceToSquared(camera.position) > 95 ** 2) continue;
      const b = this.box();
      b.p.copy(body.p);
      b.inverse.copy(body.turn).invert();
      b.half.copy(body.half);
    }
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

  private blocked(src: Vector3, ear = this.listener.position) {
    for (const b of blocks) if (masks(b, ear, src)) return true;
    for (let i = 0; i < this.count; i++) if (masks(this.vehicles[i], ear, src)) return true;
    return false;
  }

  private trace(
    to: Ray,
    p: Vector3,
    v: Vector3,
    send: Send,
    attenuation: number,
    cutoff: number,
    plane?: Vector3,
  ) {
    direction.subVectors(p, this.listener.position);
    const seconds = flight(direction, v);
    direction.addScaledVector(v, -seconds);
    const distance = seconds * SOUND_SPEED;
    if (distance < 1e-4) direction.set(0, 0, -1);
    direction.normalize();
    if (send.axis) {
      // A mirror source also mirrors its radiation pattern. Keep the
      // long-wave rumble around the pipe and shade the hiss behind it.
      let cosine = -direction.dot(send.axis);
      if (plane) cosine += 2 * direction.dot(plane) * send.axis.dot(plane);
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
    const cabin = !this.cabin ? 1 : send.own ? 0.91 : 0.63;
    to.gain = (send.level * cabin * attenuation) / Math.sqrt(1 + range * range);
    to.cutoff = Math.min(
      cutoff,
      20500 / (1 + distance * 0.011),
      this.cabin ? (send.own ? 5800 : 3100) : 20500,
    );
  }

  paths(motion: Motion, send: Send, direct: Ray, road: Ray, structure: Ray) {
    const { position: p, velocity: v } = motion;
    const left = this.blocked(p, this.left);
    const right = this.blocked(p, this.right);
    const covered = left && right;
    direct.shadedEar = Number(right) - Number(left);
    this.trace(direct, p, v, send, covered ? COVER : 1, covered ? MUFFLED : 20500);
    road.gain = structure.gain = 0;
    if (!send.bounce || direct.gain < 0.018) return;
    const eye = this.listener.position;
    // The road remains audible through every gate. Grazing incidence
    // strengthens the return, especially on wet asphalt.
    if (p.y > 0.05 && eye.y > 0.1) {
      mirror.copy(p).y = -p.y;
      reflected.copy(v).y = -v.y;
      const angle = 1 - (p.y + eye.y) / Math.max(0.15, eye.distanceTo(mirror));
      const gain = 0.15 + 0.12 * angle + 0.16 * this.wet;
      road.surface = 2;
      this.trace(
        road,
        mirror,
        reflected,
        send,
        covered ? gain * 0.3 : gain,
        covered ? 940 : 5700 + 3200 * this.wet,
        up,
      );
    }
    if (this.rib && p.y < 7 && eye.y < STREET.rib.top && direct.distance < 35) {
      mirror.copy(p).y = 2 * STREET.rib.top - p.y;
      reflected.copy(v).y = -v.y;
      structure.surface = 1;
      this.trace(structure, mirror, reflected, send, 0.27, 7500, up);
      return;
    }
    if (this.shell < 0) return;
    const { centre, radius } = shells[this.shell];
    if (p.distanceTo(centre) - radius > 92) return;
    // Refine the point with the emitter's position at emission time, not
    // its position when the wave reaches the moving camera.
    emitted.copy(p);
    let spread = sphereImage(eye, emitted, centre, radius, point, axis);
    if (!spread) return;
    if (v.lengthSq() > 0.04) {
      const leg = eye.distanceTo(point) / SOUND_SPEED;
      const duration = leg + flight(rel.subVectors(p, point).addScaledVector(v, -leg), v);
      emitted.addScaledVector(v, -duration);
      spread = sphereImage(eye, emitted, centre, radius, point, axis);
    }
    if (!spread || point.y < RADOME.plinthHeight || this.blocked(point)) return;
    const gap = axis.dot(p) - axis.dot(point);
    mirror.copy(p).addScaledVector(axis, -2 * gap);
    reflected.copy(v).addScaledVector(axis, -2 * axis.dot(v));
    structure.surface = this.shell + 3;
    this.trace(structure, mirror, reflected, send, 0.67 * spread, 5100, axis);
    if (structure.distance > SOUND_SPEED * 0.6) structure.gain = 0;
  }
}
