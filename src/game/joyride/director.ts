import { Vector3, type PerspectiveCamera } from "three";
import { path, RAMPS } from "./course";
import type { JoyrideState, Wreck } from "./model";

/**
 * Decides how fast time runs and where a big hit is seen from. It reads the
 * run and never writes to it: the clock that the records are kept by is the
 * race's own, so slow motion costs nothing and gains nothing.
 */
const SLOW = 0.24;
/** Seconds of your own time that a takedown is shown for, and until the next may be. */
const SHOWN = 1.15;
const REST = 4;
const EASE = 0.4;

export type Cut = "takedown" | "crash";
export interface Choice {
  reducedMotion: boolean;
  /** Leave the car to show a takedown. */
  cuts: boolean;
  /** The boost is held. In a crash that stretches time, to aim the wreck. */
  hold: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
/** Nowhere a camera can stand: inside a ramp or the containers behind it. */
const shut = (s: number) => RAMPS.some((r) => s > r.s - r.length - 3 && s < r.blockade + 6);

const other = new Vector3();
/** How high a camera at `eye` has to be to clear the nearest car, on its wheels or not. */
export function over(state: JoyrideState, eye: Vector3, subject?: Wreck): number {
  let top = eye.y;
  const clear = (x: number, y: number, z: number, half: number) => {
    if (Math.hypot(x - eye.x, z - eye.z) < 3.9 && y + half + 1 > eye.y && y - half - 1 < eye.y)
      top = Math.max(top, y + half + 1);
  };
  const game = state.takedown!;
  for (const o of [state.car, ...state.police, ...game.civilians]) {
    if (!o.active || (o === state.car && game.crash)) continue;
    const { x, y, z } = path(o.s, o.x, o.y + 1, other);
    clear(x, y, z, 1.1);
  }
  for (const { id, body, reach } of game.wrecks)
    if (id !== subject?.id) clear(body.p.x, body.p.y, body.p.z, reach.y);
  return top;
}

export function director() {
  let clock = 0,
    heard = 0,
    last = -1,
    pace = 1,
    crashed = -1,
    dip = -9,
    cut: { wreck: number; since: number; ahead: number; side: number; up: number } | null = null,
    rested = -9,
    /** How far the crash camera has been lifted over something. */
    lift = 0;
  /** From the wreck to the crash camera: along, across, up. */
  const off = new Vector3();
  const eye = new Vector3(),
    look = new Vector3();

  function reset() {
    heard = clock = 0;
    last = crashed = -1;
    dip = rested = -9;
    pace = 1;
    cut = null;
  }
  const find = (state: JoyrideState, id: number) =>
    state.takedown?.wrecks.find((w) => w.id === id) ?? null;

  /** Room for the camera, with the wreck in front of it and light on what it sees. */
  function stage(state: JoyrideState, w: Wreck) {
    const side = Math.sign(state.car.x - w.x) || 1;
    // Ahead of it first: the sun is down the road, so that is the lit side.
    const ahead = [9.5, -8.5].find((d) => !shut(w.body.s + d) && !shut(w.body.s + d + 6));
    if (ahead === undefined || Math.abs(w.body.s - state.car.s) > 45) return null;
    return { wreck: w.id, since: clock, ahead, side, up: 1.15 };
  }

  return {
    reset,
    get cut(): Cut | null {
      return crashed >= 0 ? "crash" : cut ? "takedown" : null;
    },
    /** How fast the race runs for the next `dt` seconds of the player's own time. */
    pace(state: JoyrideState, dt: number, choice: Choice): number {
      const game = state.takedown;
      if (state.elapsed < last) reset();
      last = state.elapsed;
      clock += dt;
      if (!game) return 1;
      const fresh = heard < game.log.length ? game.log.at(-1)! : null;
      heard = game.log.length;
      if (choice.reducedMotion) {
        cut = null;
        crashed = -1;
        return (pace = 1);
      }
      if (game.crash) {
        if (crashed < 0) {
          crashed = clock;
          off.set(-7.4, state.car.x * -0.05, 2.7);
          lift = 0;
        }
        cut = null;
      } else crashed = -1;
      if (fresh) {
        const w = find(state, fresh.wreck);
        const ready = choice.cuts && crashed < 0 && clock - rested > REST && !cut;
        const next = ready && w && fresh.how !== "pileup" ? stage(state, w) : null;
        if (next) cut = next;
        else dip = clock;
      }
      if (cut && (clock - cut.since > SHOWN || !find(state, cut.wreck))) {
        cut = null;
        rested = clock;
      }
      let goal = 1;
      if (crashed >= 0) goal = clock - crashed < 1 ? 0.3 : choice.hold ? 0.42 : 0.86;
      else if (cut) goal = SLOW;
      // Time comes back over a moment, so you have the road again before the speed.
      else if (clock - rested < EASE) goal = 0.45;
      if (clock - dip < 0.24) goal = Math.min(goal, 0.32);
      pace += (goal - pace) * (1 - Math.exp(-dt * (goal < pace ? 26 : 7)));
      return pace;
    },
    /**
     * Points the camera at the hit. False leaves it with the driver. The result
     * is how far away the subject is, for the lens.
     */
    frame(state: JoyrideState, dt: number, camera: PerspectiveCamera): number {
      const mine = crashed >= 0 ? state.takedown?.crash?.wreck : null;
      const w = mine ?? (cut && find(state, cut.wreck));
      if (!w) return 0;
      const { p } = w.body;
      const portrait = Math.max(0, 1 - camera.aspect);
      if (mine) {
        // Behind and above, where you can see what to steer it into.
        const k = 1 - Math.exp(-dt * 3);
        off.x += (-8.4 - portrait * 3 - off.x) * k;
        off.y += (clamp(-w.x * 0.35, -2.4, 2.4) - off.y) * k;
        off.z += (2.3 - off.z) * k;
        path(w.body.s + off.x, clamp(w.x + off.y, -6.6, 6.6), 0, eye);
        eye.y = Math.max(eye.y + 1.1, eye.y + p.y * 0.45 + off.z);
        const up = over(state, eye, w) - eye.y;
        // Up at once, down gently.
        lift = Math.max(up, lift + (up - lift) * k * 0.7);
        eye.y += lift;
        look.copy(p).lerp(path(w.body.s + 9, w.x * 0.8, 0.6), 0.22);
        camera.fov = 56 + portrait * 25;
      } else {
        const t = (clock - cut!.since) / SHOWN;
        const s = w.body.s + cut!.ahead * (1 - 0.16 * t);
        const x = clamp(w.x + cut!.side * (3.1 - 1.5 * t), -6.2, 6.2);
        path(s, x, 0, eye);
        eye.y += cut!.up + 0.5 * t;
        eye.y = over(state, eye, w);
        // You are in the picture too.
        path(state.car.s, state.car.x, state.car.y + 0.7, look).lerp(p, 0.72);
        camera.fov = 50 - 7 * t + portrait * 25;
      }
      camera.position.copy(eye);
      camera.up.set(0, 1, 0);
      camera.lookAt(look);
      if (!mine) camera.rotateZ(0.045 * cut!.side);
      return Math.max(1.5, eye.distanceTo(p));
    },
  };
}
