import { Quaternion, Vector3, type PerspectiveCamera } from "three";
import { RADOME, RADOME_SHELL_LIFT } from "@/lib/site-layout";
import { CONTAINERS, GATES, heading, path, STREET } from "../course";
import { FACILITY } from "../facility";
import type { JoyrideState, Vec } from "../model";
import { weights } from "./hrtf";

export const SOUND_SPEED = 343;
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
  cos: number;
  sin: number;
  width: number;
  length: number;
  height: number;
}
const blocks = CONTAINERS.map((box) => ({
  p: path(box.s, box.x),
  cos: Math.cos(heading(box.s)),
  sin: Math.sin(heading(box.s)),
  width: box.width,
  length: box.length,
  height: 2.6,
}));

/** Segment vs oriented box. A source mounted on the vehicle is not behind it. */
function masks(b: Block, ear: Vector3, src: Vector3) {
  const x = ear.x - b.p.x,
    z = ear.z - b.p.z;
  const dx = src.x - ear.x,
    dz = src.z - ear.z;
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
    slab(x * b.cos + z * b.sin, dx * b.cos + dz * b.sin, b.width) &&
    slab(z * b.cos - x * b.sin, dz * b.cos - dx * b.sin, b.length) &&
    slab(ear.y - b.p.y - b.height / 2, src.y - ear.y, b.height / 2) &&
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
}

export class Ray {
  readonly local = new Vector3();
  delay = 0;
  derivative = 0;
  cutoff = 0;
  gain = 0;
  distance = 0;
  surface = 0;

  /** Write a path to the worklet. Near-field level correction uses the actual
   * distances to the ears relative to the 1.4 m measurement, not hard-panning. */
  write(out: Float32Array, at: number, id: number, cut: number, rate: number, head: number) {
    out[at] = id;
    out[at + 1] = this.delay * rate;
    out[at + 2] = this.derivative;
    out[at + 3] = Math.exp((-2 * Math.PI * this.cutoff) / rate);
    let balance = 1;
    if (this.distance < 1.4) {
      const d = Math.max(0.22, this.distance),
        r = 0.0875 * head;
      const side = (2 * d * r * this.local.x) / (d * d + r * r);
      const ref = (2 * 1.4 * r * this.local.x) / (1.4 ** 2 + r * r);
      balance = Math.pow(((1 + side) * (1 - ref)) / ((1 - side) * (1 + ref)), 0.25);
    }
    out[at + 4] = this.gain / balance;
    out[at + 5] = this.gain * balance;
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
  private readonly vehicles: Block[] = [];
  private count = 0;
  private shell = -1;
  private rib = false;
  private cabin = false;
  private wet = 0;
  cut = 0;
  private view = "";

  begin(
    state: JoyrideState,
    camera: Pick<PerspectiveCamera, "position" | "quaternion">,
    dt: number,
    view: string,
  ) {
    if (this.listener.move(camera.position, dt, view !== this.view)) this.cut++;
    this.view = view;
    this.inverse.copy(camera.quaternion).invert();
    this.cabin = view === "Cockpit";
    this.wet = state.water;
    this.count = 0;
    for (const c of state.takedown?.civilians ?? []) {
      if (c.kind === "sedan" || Math.abs(c.s - state.car.s) > 95) continue;
      const b = (this.vehicles[this.count] ??= {
        p: new Vector3(),
        width: 0,
        length: 0,
        height: 0,
        cos: 0,
        sin: 0,
      });
      this.count++;
      path(c.s, c.x, c.y, b.p);
      const a = heading(c.s) + c.yaw;
      b.cos = Math.cos(a);
      b.sin = Math.sin(a);
      b.width = c.kind === "truck" ? 1.2 : 1;
      b.length = c.kind === "truck" ? 3.9 : 2.6;
      b.height = c.kind === "truck" ? 3.1 : 2.1;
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

  private blocked(src: Vector3) {
    for (const b of blocks) if (masks(b, this.listener.position, src)) return true;
    for (let i = 0; i < this.count; i++)
      if (masks(this.vehicles[i], this.listener.position, src)) return true;
    return false;
  }

  private trace(to: Ray, p: Vector3, v: Vector3, send: Send, attenuation: number, cutoff: number) {
    direction.subVectors(p, this.listener.position);
    const seconds = flight(direction, v);
    direction.addScaledVector(v, -seconds);
    const distance = seconds * SOUND_SPEED;
    if (distance < 1e-4) direction.set(0, 0, -1);
    direction.normalize();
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

  paths(motion: Motion, send: Send, direct: Ray, reflection: Ray) {
    const { position: p, velocity: v } = motion;
    const covered = this.blocked(p);
    this.trace(direct, p, v, send, covered ? 0.42 : 1, covered ? 1150 : 20500);
    reflection.gain = 0;
    if (!send.bounce || direct.gain < 0.018) return;
    // One dominant first-order image per emitter, independently localised.
    // The canopy is sparse metal, the wet road stronger at grazing incidence.
    const eye = this.listener.position;
    if (this.rib && p.y < 7 && direct.distance < 35) {
      mirror.copy(p).y = 2 * STREET.rib.top - p.y;
      reflected.copy(v).y = -v.y;
      reflection.surface = 1;
      this.trace(reflection, mirror, reflected, send, 0.29, 7500);
      return;
    }
    if (this.shell >= 0) {
      const { centre, radius } = shells[this.shell];
      // Local tangent plane at the bisector of source and receiver. A convex
      // shell spreads the return, so it is quieter than a flat wall.
      axis
        .subVectors(eye, centre)
        .normalize()
        .add(point.subVectors(p, centre).normalize())
        .normalize();
      point.copy(centre).addScaledVector(axis, radius);
      const gap = axis.dot(p) - axis.dot(point);
      if (
        gap > 0 &&
        gap < 92 &&
        axis.dot(eye) > axis.dot(point) &&
        point.y >= RADOME.plinthHeight
      ) {
        mirror.copy(p).addScaledVector(axis, -2 * gap);
        reflected.copy(v).addScaledVector(axis, -2 * axis.dot(v));
        reflection.surface = this.shell + 3;
        this.trace(
          reflection,
          mirror,
          reflected,
          send,
          0.45 * Math.sqrt(radius / (radius + gap)),
          5100,
        );
        return;
      }
    }
    if (p.y < 0.15 || eye.y < 0.1) return;
    mirror.copy(p).y = -p.y;
    reflected.copy(v).y = -v.y;
    reflection.surface = 2;
    this.trace(reflection, mirror, reflected, send, 0.2 + 0.17 * this.wet, 5700 + 3200 * this.wet);
  }
}
