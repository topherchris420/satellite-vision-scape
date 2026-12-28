import type { Impact, JoyrideState } from "./model";

/** Scuffs mark the score more than the car. A crumpled panel costs four times as much. */
const WEAR: Partial<Record<Impact["kind"], number>> = {
  barricade: 0.03,
  landing: 0.03,
  blast: 0.07,
  crater: 0.09,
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
  state.lastImpact = state.elapsed;
  state.damage = Math.min(1, state.damage + force * (WEAR[kind] ?? 0.13));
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
