import { Vector3, type Object3D } from "three";
import { path, railSide } from "../course";
import type { JoyrideState, Vec } from "../model";
import { conditions } from "../presentation";

export const COMMANDS = 24;
export const RECORD = 12;
export const LIGHTS = 4;
const STEEL = 0,
  BLAST = 1,
  WATER = 2,
  JET = 3,
  WOOD = 4,
  STONE = 5;
const still = new Vector3();
const here = new Vector3(),
  drift = new Vector3(),
  impulse = new Vector3();
const clamp = (a: number) => Math.max(0, Math.min(1, a));

/** Timed bursts go to GPU memory once. No GPU result affects the game or a replay. */
export class Emissions {
  readonly commands = new Float32Array(COMMANDS * RECORD);
  readonly lights = new Float32Array(4 * LIGHTS);
  count = 0;
  emitted = 0;
  until = 0;
  private cursor = 0;
  private serial = 0;
  private bangs = 0;
  private impacts = 0;
  private blasts = 0;
  private ram = -9;
  private last = -1;
  private nextSpray = 0;
  private lit = 0;
  private scale = 1;
  private flashing = true;

  constructor(readonly pool: number) {}

  reset() {
    this.lights.fill(0);
    this.cursor =
      this.serial =
      this.bangs =
      this.impacts =
      this.blasts =
      this.until =
      this.nextSpray =
      this.lit =
        0;
    this.last = -1;
    this.ram = -9;
  }

  private burst(at: Vec, v: Vec, material: number, power: number, amount: number, age = 0) {
    if (this.count >= COMMANDS || age > 0.4) return;
    const n = Math.min(this.pool - this.emitted, Math.round(amount * this.scale));
    if (n <= 0) return;
    const offset = this.count++ * RECORD;
    this.commands.set(
      [
        at.x,
        at.y,
        at.z,
        power,
        v.x,
        v.y,
        v.z,
        material,
        this.cursor,
        n,
        ++this.serial,
        Math.max(age, 0.00001),
      ],
      offset,
    );
    this.cursor = (this.cursor + n) % this.pool;
    this.emitted += n;
    this.until = Math.max(
      this.until,
      this.last + (material === WATER || material === JET ? 0.68 : 2.4),
    );
    if (
      this.flashing &&
      (material === BLAST || (material === STEEL && power > 0.44) || material === JET)
    ) {
      const radius = material === BLAST ? 9 : material === JET ? -2.55 : 3.8 * power;
      this.lights.set(
        [at.x, at.y + 0.12, at.z, radius * Math.exp(-age * 9)],
        4 * (this.lit++ % LIGHTS),
      );
    }
  }

  /** Return true when a time discontinuity also requires clearing the particle pool. */
  collect(r: JoyrideState, body: Object3D, lite: boolean, calm: boolean, flashing: boolean) {
    const t = r.elapsed;
    const restart = t < this.last || this.last < 0;
    if (restart) this.reset();
    const dt = restart ? 0 : t - this.last;
    this.count = this.emitted = 0;
    this.flashing = flashing;
    this.scale = (lite ? 0.52 : 1) * (calm ? 0.22 : 1);
    if (!flashing) this.lights.fill(0);
    else
      for (let i = 3; i < this.lights.length; i += 4) {
        this.lights[i] *= Math.exp(-dt * 8.5);
        if (Math.abs(this.lights[i]) < 0.2) this.lights[i] = 0;
      }
    this.last = t;
    const game = r.takedown;
    const at = (x: number, y: number, z: number) =>
      here.set(-x, y, z).applyQuaternion(body.quaternion).add(body.position);
    drift.set(0, 0, r.car.speed).applyQuaternion(body.quaternion);
    for (; this.blasts < r.blasts.length; this.blasts++) {
      const b = r.blasts[this.blasts];
      this.burst(path(b.s, b.x, b.y + 0.28, here), still, BLAST, 1, 680, t - b.t);
    }
    for (; this.impacts < r.impacts.length; this.impacts++) {
      const b = r.impacts[this.impacts],
        f = clamp(b.force);
      if (f < 0.08 || b.kind === "missile" || b.kind === "blast") continue;
      const ground = b.kind === "landing" || b.kind === "crater";
      const kind = b.kind === "barricade" ? WOOD : ground ? STONE : STEEL;
      impulse.copy(drift).multiplyScalar(0.42);
      this.burst(
        at(b.x * 1.06, ground ? 0.16 : 0.54, b.z * 2.19),
        impulse,
        kind,
        f,
        33 + f * 247,
        t - b.t,
      );
    }
    if (game) {
      for (; this.bangs < game.bangs.length; this.bangs++) {
        const b = game.bangs[this.bangs];
        if (b.force < 0.12 || body.position.distanceToSquared(here.copy(b.p)) > 130 ** 2) continue;
        impulse.copy(b.v).multiplyScalar(0.52);
        this.burst(
          b.p,
          impulse,
          b.surface === "wood" ? WOOD : STEEL,
          b.force,
          b.surface ? 12 + b.force * 58 : 29 + b.force * (b.pair ? 235 : 155),
          t - b.t,
        );
      }
      if (game.ram.fired > this.ram) {
        this.ram = game.ram.fired;
        const side = game.ram.side || game.ram.held;
        impulse.set(side * 9, 0, r.car.speed * 0.48).applyQuaternion(body.quaternion);
        this.burst(at(side * 0.92, 0.32, -1.41), impulse, JET, 0.94, 126, t - this.ram);
      }
    }
    if (!calm && dt > 0 && t >= this.nextSpray) {
      const frames = Math.min(3, Math.max(0.55, dt * 45));
      this.nextSpray = t + 1 / 90;
      if (r.scraping && r.car.speed > 9) {
        impulse.copy(drift).multiplyScalar(0.35);
        this.burst(at(railSide(r.car) * 1.1, 0.42, 0.7), impulse, STEEL, 0.39, frames * 16);
      }
      if (!game?.crash && !r.airtime && r.car.speed > 16) {
        const wet = clamp(
          Math.max(r.water, (conditions(t, r.car.s, r.takedown?.dry).rain - 0.48) * 1.5),
        );
        const gravel = r.roughRoad > 0.3 || r.yard === "in";
        if (gravel || wet > 0.05) {
          impulse.copy(drift).multiplyScalar(0.29);
          for (const side of [-1, 1])
            this.burst(
              at(side * 0.87, 0.15, -1.7),
              impulse,
              gravel ? STONE : WATER,
              gravel ? 0.32 : wet,
              (gravel ? 5 : 13 * wet) * frames,
            );
        }
      }
    }
    return restart;
  }
}
