import * as fixed from "./deterministic";
import type { JoyrideState } from "./model";

/** All visual timing follows the race clock. Weather cannot change a replay. */
export const VIEWS = ["Chase", "Hood", "Cockpit", "Wide"] as const;
export const nextView = (index: number) => (index + 1) % VIEWS.length;

/** Drop drift and range of downward speeds, m/s. Shared by sight and sound. */
export const RAIN = { x: 2.8, z: 1.6, low: 14, span: 7 } as const;

export function weatherAt(t: number) {
  const shower = 0.5 - 0.5 * fixed.cos((t * Math.PI) / 10);
  const dusk = Math.min(1, t / 62);
  const rain = 0.18 + 0.82 * shower;
  return { rain, dusk, mist: 0.0029 + 0.0053 * rain, night: 0.26 * rain + 0.74 * dusk };
}

/** The storm breaks over the last act, whatever the race clock says. */
export function conditions(t: number, s: number, dry = false) {
  if (dry) return { rain: 0, night: 0, dusk: 0, mist: 0.0017, storm: 0 };
  const weather = weatherAt(t);
  const storm = Math.max(0, Math.min(1, (s - 1660) / 160));
  return { ...weather, storm, rain: weather.rain + (1 - weather.rain) * 0.75 * storm };
}

/**
 * Lightning by position on the course, so every run of the finale has the same
 * strikes in the same places. `age` is the time since the strike; the flash is
 * one bright frame group with a single echo, well under three per second.
 */
const STRIKES = [1705, 1842, 1996, 2074, 2214, 2368, 2452];
export function strikeAt(s: number): number {
  let i = -1;
  while (i + 1 < STRIKES.length && s >= STRIKES[i + 1]) i++;
  return i;
}
export function flash(age: number): number {
  if (age < 0 || age > 0.55) return 0;
  return age < 0.16 ? 1 - age * 3.4 : 0.46 * (1 - (age - 0.16) / 0.39);
}

/** Seconds since the last strike the car drove under. Each listener keeps its own. */
export function strikeClock() {
  let index = -1,
    at = -9,
    last = -1;
  return (state: JoyrideState) => {
    if (state.elapsed < last) index = -1;
    last = state.elapsed;
    const next = state.takedown?.dry ? -1 : strikeAt(state.car.s);
    if (next !== index) {
      index = next;
      at = next < 0 ? -9 : state.elapsed;
    }
    return { index, age: index < 0 ? Infinity : state.elapsed - at };
  };
}

/** Measure elapsed display time, never the clamped physics delta. Allow
 * headroom at 60 Hz and avoid chasing isolated frames during shader warmup. */
export function displayBudget(ceiling: number) {
  const floor = 185000;
  let pixels = ceiling,
    fps = 0,
    frames = 0,
    seconds = 0,
    fast = 0;
  function reset() {
    fps = frames = seconds = fast = 0;
  }
  return {
    reset,
    /** The player's own ceiling. A lower one applies at once, a higher one is earned back. */
    limit(next: number) {
      pixels = pixels === ceiling ? next : Math.min(pixels, next);
      ceiling = next;
    },
    get fps() {
      return fps;
    },
    get pixels() {
      return pixels;
    },
    sample(dt: number) {
      if (dt <= 0) return;
      seconds += dt;
      frames++;
      if (seconds < 0.8) return;
      fps = frames / seconds;
      fast = fps > 57 ? fast + 1 : 0;
      if (fps < 52)
        pixels = Math.max(Math.min(floor, ceiling), Math.floor(pixels * Math.max(0.68, fps / 58)));
      if (fast >= 4) {
        pixels = Math.min(ceiling, Math.round(pixels * 1.08));
        fast = 0;
      }
      frames = seconds = 0;
    },
  };
}

/** Accumulate the actual intervals between presented animation callbacks.
 * Exclude pauses (the first callback has no previous timestamp). Keep a
 * bounded histogram, never per-frame allocations or a device identifier. */
export function frameReport() {
  const bins = new Uint32Array(1002);
  let seconds = 0,
    frames = 0,
    withinBudget = 0;
  return {
    clear() {
      seconds = frames = withinBudget = 0;
      bins.fill(0);
    },
    record(dt: number) {
      if (!(dt > 0 && Number.isFinite(dt))) return;
      frames++;
      seconds += dt;
      if (dt <= 0.02) withinBudget++;
      bins[Math.min(1001, Math.round(dt * 1000))]++;
    },
    summary() {
      if (!frames) return null;
      let left = Math.ceil(frames * 0.95),
        p95 = 0;
      while (left > bins[p95]) left -= bins[p95++];
      return { fps: frames / seconds, frames, seconds, p95, withinBudget: withinBudget / frames };
    },
  };
}
