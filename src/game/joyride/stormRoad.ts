import type { JoyrideState } from "./model";

/** Authored scenery cues on the imaginary race strip. These are game-art dimensions,
 * not a model of an aircraft, projectile, explosive or real damage mechanism. */
export const STORM_SCARS = [
  { reveal: 1660, s: 1798, x: -2.8, length: 7.5, width: 2.4 },
  { reveal: 1858, s: 1992, x: 2.9, length: 6.5, width: 2.4 },
  { reveal: 2208, s: 2343, x: -2.8, length: 7, width: 2.4 },
] as const;
export const ROAD_CUE_SECONDS = 0.85;
export type StormScar = (typeof STORM_SCARS)[number];

export function roadRadius(scar: StormScar, s: number, x: number) {
  return Math.hypot((s - scar.s) / scar.length, (x - scar.x) / scar.width);
}

/** Smooth, raised torn pavement around a recessed centre. The visual surface
 * and game's tyre response share this authored profile. */
export function scarHeight(radius: number) {
  if (radius >= 1) return 0;
  return 0.026 * (1 - radius) + 0.3 * Math.sin(Math.PI * radius) ** 4 * radius;
}

export function scarSurface(state: JoyrideState, s: number, x: number) {
  let rough = 0,
    height = 0;
  if (!state.aerialFinale) return { rough, height };
  for (const [i, scar] of STORM_SCARS.entries()) {
    if (state.scars[i] < 0 || state.elapsed - state.scars[i] < ROAD_CUE_SECONDS) continue;
    const r = roadRadius(scar, s, x);
    if (r >= 1) continue;
    rough = Math.max(rough, (1 - r * r) ** 0.7);
    height = Math.max(height, scarHeight(r));
  }
  return { rough, height };
}

/** The stage reveals fixed obstacles, independent of steering and weather.
 * No targeting, projectile dynamics, or feedback from the renderer. */
export function revealScars(state: JoyrideState) {
  if (!state.aerialFinale) return;
  for (const [i, scar] of STORM_SCARS.entries()) {
    if (state.car.s >= scar.reveal && state.scars[i] < 0) state.scars[i] = state.elapsed;
  }
}

export function upcomingScar(state: JoyrideState) {
  if (!state.aerialFinale) return undefined;
  return STORM_SCARS.find(
    (scar, i) =>
      state.scars[i] >= 0 && scar.s >= state.car.s - scar.length && scar.s - state.car.s <= 145,
  );
}
