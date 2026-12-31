import type { JoyrideState } from "./model";
import { bang, roadVector, shove } from "./wreck";
import { Vector3 } from "three";

/** One jab across a lane. No target search or teleport, even on the easiest setting. */
export const RAM_COST = 16;
export const RAM_WAIT = 0.92;
export const RAM_MIN = 16;
export const RAM_TIME = 0.23;
/** Fraction of a cruiser's warning at which a side hit becomes a counter. */
export const COUNTER_TELL = 0.58;
const offset = new Vector3();

export function ramReady(state: JoyrideState) {
  const game = state.takedown;
  if (!game || state.nitro < RAM_COST) return false;
  if (game.crash) return !game.crash.kicked && state.elapsed - game.crash.since >= 0.1;
  return (
    state.elapsed - game.ram.fired >= RAM_WAIT &&
    state.car.speed >= RAM_MIN &&
    state.airtime === 0 &&
    state.ramp < 0 &&
    state.load > 0.3
  );
}

/** A held key can't spend a second shot on recovery or when the tank refills. */
export function tapRam(state: JoyrideState, input = 0) {
  const game = state.takedown!;
  const { ram, crash } = game;
  const side = Math.sign(input) || 0;
  const fresh = side && ram.held !== side;
  ram.held = side;
  if (fresh && ramReady(state)) {
    state.nitro -= RAM_COST;
    ram.fired = state.elapsed;
    ram.side = side;
    if (crash) {
      // One last shot from the wreck. It may be upside down. The impulse at
      // the rear spins it sideways, even when it has just come to rest.
      const w = crash.wreck;
      crash.kicked = true;
      ram.kicks++;
      shove(w, Math.max(0, Math.min(4, 32 - w.along)), side * 9);
      w.body.spin.add(roadVector(w.body.s, side * 0.35, 0, -side * 1.6, offset));
      bang(game, state.elapsed, w.body.s, w.x, w.body.p.y, 0.75);
    }
  }
  if (crash || state.airtime || state.ramp >= 0 || state.elapsed - ram.fired >= RAM_TIME)
    ram.side = 0;
}

/** Traction comes back after committing. A missed ram near the rail can end in a crash. */
export function ramSpeed(state: JoyrideState, dt: number) {
  const { ram } = state.takedown!;
  if (!ram.side) return;
  const speed = Math.min(13.5, 8 + state.car.speed * 0.109);
  const across = state.lateral * ram.side;
  state.lateral = ram.side * Math.min(speed, across + 204 * dt * Math.max(0.58, state.grip));
}
