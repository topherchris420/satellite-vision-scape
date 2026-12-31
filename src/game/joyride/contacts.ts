import { loadDriver } from "./drivenFrame";
import type { Impact, JoyrideState, Rider } from "./model";
import { CARS } from "./wreck";

/** Leave enough time to countersteer after a shunt. A sustained high-speed
 * grind costs bodywork in proportion to the energy dissipated at the rail. */
export const GRIND_GRACE = 0.45;
export const GRIND_SPEED = 19;
export function grindWear(before: number, after: number) {
  const joules = 0.5 * CARS.mustang.mass * Math.max(0, before ** 2 - after ** 2);
  return (joules * 1.2) / 1e6;
}

/** The leading bumper owns the boards it touches. Adjacent boards can go
 * together but count as a single strike. The other driver sees the hole. */
export function breakBoards(state: JoyrideState, car: Rider, previousS: number) {
  let first: JoyrideState["panels"][number] | undefined;
  for (const panel of state.panels) {
    if (
      panel.hitAt >= 0 ||
      previousS + 2.15 > panel.s ||
      car.s + 2.15 < panel.s ||
      Math.abs(panel.x - car.x) > 0.92 + 0.93
    )
      continue;
    panel.hitAt = state.elapsed;
    first ??= panel;
  }
  if (first) car.speed *= 0.96;
  return first;
}

/** Scuffs mark the score more than the car. A crumpled panel costs four times as much. */
const WEAR: Partial<Record<Impact["kind"], number>> = {
  barricade: 0.03,
  landing: 0.03,
  blast: 0.07,
  crater: 0.09,
  // Paint traded on purpose. The slams are the point of the mode.
  slam: 0.02,
  traffic: 0.05,
  // Counted once by the crash itself, not at every bounce.
  tumble: 0,
};

/** Log a contact once, with its place on the car. Bodywork is worn, never repaired mid-run. */
export function hit(
  state: JoyrideState,
  kind: Impact["kind"],
  force: number,
  x: number,
  z: number,
) {
  state.impacts.push({ t: state.elapsed, kind, force, x, z });
  loadDriver(state, kind, force, x, z);
  state.lastImpact = state.elapsed;
  const armour = state.takedown?.tune.armour ?? 1;
  state.damage = Math.min(1, state.damage + force * (WEAR[kind] ?? 0.13) * armour);
}

export function crash(
  state: JoyrideState,
  kind: Impact["kind"],
  severity: number,
  force: number,
  x: number,
  z: number,
) {
  state.car.speed *= 1 - severity;
  state.lastCrash = state.elapsed;
  state.combo = state.turnLoad = state.driftMeters = state.driftAngle = 0;
  state.drifting = false;
  state.heat += 0.35;
  hit(state, kind, force, x, z);
}
