import { CONTAINERS, curvature, GATES, LENGTH, STREET } from "./course";
import type { JoyrideState } from "./model";

/**
 * What speed does to the picture. A lens that never changes shows 130 and
 * 240 km/h as the same view, so everything here follows the car: the camera
 * sinks and falls back, the lens opens, the exposure lengthens and the horizon
 * leans in a bend. Like the rest of the camera it reads the run, never writes
 * to it, and reduced motion holds all of it still.
 */
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** m/s where the picture is at full stretch: a stock car on nitrous. */
export const TOP = 66;
/** Upgraded cars go further, and the lens with them. */
const BEYOND = 1.15;
/** The furthest the horizon tips, in radians. */
export const LEAN = 0.115;
/** The spring behind the nitrous: how stiff, and how much of a swing it keeps. */
const KICK = 95,
  DAMPING = 9.5;
const TICK = 1 / 240;

/** The square of speed: drag, wind and lean all grow with it, and so does the eye's alarm. */
export const rushAt = (speed: number) => Math.min(BEYOND, (speed / TOP) ** 2);

export interface Haste {
  /** 0 standing still, 1 at a stock car's top speed. */
  rush: number;
  /** The shove of the nitrous. It overshoots 1 as the shot lights. */
  surge: number;
  /** Radians. The view tips away from the bend, as the car does on its springs. */
  bank: number;
  /** Air and tarmac through the bodywork: metres, metres and radians. */
  side: number;
  up: number;
  roll: number;
}

export function speedRig() {
  const pose: Haste = { rush: 0, surge: 0, bank: 0, side: 0, up: 0, roll: 0 };
  let rate = 0,
    planted = 0,
    last = -1;
  function reset() {
    pose.rush = pose.surge = pose.bank = pose.side = pose.up = pose.roll = 0;
    rate = planted = 0;
    last = -1;
  }
  return {
    pose,
    reset,
    update(state: JoyrideState, dt: number, reduced: boolean): Haste {
      if (reduced || state.elapsed < last) reset();
      const first = last < 0;
      last = state.elapsed;
      if (reduced) return pose;
      const { car, elapsed: t } = state;
      const v = state.takedown?.crash ? 0 : Math.max(0, car.speed);
      const time = Math.min(dt, 0.1);
      const goal = rushAt(v);
      // A rolling start opens at speed. Losing it all to a wall is slower to sink in.
      pose.rush +=
        (goal - pose.rush) * (first ? 1 : 1 - Math.exp(-time * (goal > pose.rush ? 7 : 3.4)));
      const lit = state.boosting && v > 0 ? 1 : 0;
      for (let at = 0; at < time; at += TICK) {
        const h = Math.min(TICK, time - at);
        // Lights with a swing, goes out without one.
        const stiff = lit ? KICK : KICK * 0.3;
        const damp = lit ? DAMPING : 2 * Math.sqrt(stiff);
        rate += ((lit - pose.surge) * stiff - rate * damp) * h;
        pose.surge += rate * h;
      }
      const thrown = curvature(car.s) * v * v * 0.0023 + state.lateral * 0.0042;
      pose.bank += (clamp(thrown, -LEAN, LEAN) - pose.bank) * (1 - Math.exp(-time * 4.2));
      // Nothing shakes in the air. The quiet is half of what a jump feels like.
      planted += (Number(state.airtime <= 0) - planted) * (1 - Math.exp(-time * 14));
      const air = Math.pow(pose.rush, 1.5) * (1 + 0.7 * Math.max(0, pose.surge)) * planted;
      pose.side = 0.0024 * air * (Math.sin(t * 61) + 0.6 * Math.sin(t * 97));
      pose.up = 0.003 * air * (Math.sin(t * 73 + 1) + 0.5 * Math.sin(t * 109));
      pose.roll = 0.0008 * air * Math.sin(t * 53 + 2);
      return pose;
    },
  };
}

export interface Framing {
  /** Metres behind the car, and above its wheels. */
  back: number;
  up: number;
  /** The point it looks at: metres past the car, and up. */
  ahead: number;
  aim: number;
  fov: number;
}

/**
 * Where the chase camera stands. The ground streams past at speed over height,
 * so a camera a metre lower shows half as much speed again. The lens opens as
 * it falls back: the car shrinks into the road instead of sitting on it.
 */
export function framing({ rush, surge }: Haste, wide: boolean, still: boolean): Framing {
  if (still)
    return wide
      ? { back: 10.8, up: 3.75, ahead: 11, aim: 0.52, fov: 62 }
      : { back: 7.6, up: 2.72, ahead: 6, aim: 0.52, fov: 54 };
  const k = Math.min(1, rush);
  return wide
    ? {
        back: mix(9.9, 11.1, k) + 0.9 * surge,
        up: mix(3.6, 2.75, k),
        ahead: mix(11, 15, k),
        aim: mix(0.52, 0.95, k),
        fov: 60 + 12 * rush + 8 * surge,
      }
    : {
        back: mix(6.6, 7.5, k) + 0.85 * surge,
        up: mix(2.42, 1.78, k),
        ahead: mix(6, 12, k),
        aim: mix(0.52, 1, k),
        fov: 54 + 14 * rush + 10 * surge,
      };
}

/** How the frame is exposed. `shutter` is in frames of a 60 Hz display. */
export interface Streak {
  rush: number;
  shutter: number;
  /** 0 to 1: how far the glass splits colour at the edge of the picture. */
  fringe: number;
}
export const STILL: Streak = { rush: 0, shutter: 0.5, fringe: 0 };

export function streak({ rush, surge }: Haste): Streak {
  const kick = Math.max(0, surge);
  return {
    rush,
    shutter: 0.5 + 0.42 * rush + 0.3 * kick,
    fringe: clamp(0.3 * rush * rush + 0.6 * kick, 0, 1),
  };
}

/** Metres to the top of whatever can come between the car and the camera. */
const TALL = { sedan: 1.35, van: 2.1, truck: 3.1, cruiser: 2.2, coupe: 1.35, box: 2.6 };
/** No higher than this. It clears a cruiser with its lights on. */
const CLEAR = 3.7;
/** Halfway back, the view has to pass over the roof and still reach the car's own. */
const sight = (tall: number) => Math.min(CLEAR, 1.9 + 2 * (tall - 1.3));

/**
 * Metres to raise a camera that stands `back` behind the car and `up` above the
 * road, so that nothing hides the car. `dir` is -1 when looking back. A low
 * camera would otherwise end up inside whatever has just been overtaken, and
 * one that rises as far for a sedan as for a cruiser is never low in traffic.
 */
export function clearance(state: JoyrideState, back: number, up: number, dir: number): number {
  const { s, x, y } = state.car;
  // High enough in a jump to look down on all of it.
  if (y > 2.4) return 0;
  let most = 0;
  const thing = (at: number, across: number, long: number, half: number, tall: number) => {
    const behind = (s - at) * dir;
    if (behind < 1 - long || behind > back + 1 + long) return;
    const covers = clamp((half + 1.25 - Math.abs(across - x)) / 0.7, 0, 1);
    most = Math.max(most, covers * (sight(tall) - up));
  };
  for (const p of state.police)
    if (p.active) thing(p.s, p.x, 2.4, 1.05, p.rival ? TALL.coupe : TALL.cruiser);
  for (const b of state.roadblocks) if (b.active) thing(b.s, b.x, 2.4, 1.05, TALL.cruiser);
  for (const c of CONTAINERS) thing(c.s, c.x, c.length, c.width, TALL.box);
  const game = state.takedown;
  if (game) {
    for (const c of game.civilians) if (c.active) thing(c.s, c.x, 2.6, 0.95, TALL[c.kind]);
    for (const { body, x: across, reach } of game.wrecks) {
      // One that is still in the air is easier to see under than over.
      if (body.p.y - reach.y > 2.6) continue;
      thing(body.s, across, reach.s, reach.x, body.p.y + reach.top);
    }
  }
  return most;
}

/**
 * 0 to 1: how close the car is to being level with something tall, for the air
 * it throws back. They stand in pairs, one at each kerb. Lamps are a slow beat,
 * the ribs of a gate a flutter.
 */
export function whip(s: number): number {
  if (s < 0 || s > LENGTH) return 0;
  const gate = GATES.find(([start, end]) => s > start - 2 && s < end + 2);
  const gap = gate ? STREET.rib.gap : STREET.lamp.gap;
  const from = gate ? gate[0] : 0;
  const off = Math.abs(((((s - from) % gap) + gap * 1.5) % gap) - gap / 2);
  return Math.exp(-((off / (gate ? 1.2 : 2.2)) ** 2));
}
