import { Quaternion, Vector3 } from "three";
import type { JoyrideState, Rider, Wreck } from "./model";

/**
 * The race between two of its steps. Slow motion shows more pictures than the
 * simulation takes steps, so what moves is drawn part of the way from where it
 * was to where it is. The run itself is never written to.
 */
type Pose = Pick<Rider, "s" | "x" | "y" | "yaw" | "pitch" | "roll" | "steer" | "speed">;
type Flyer = { p: { x: number; y: number; z: number } };
const FIELDS = ["s", "x", "y", "yaw", "pitch", "roll", "steer", "speed"] as const;
/** Further than anything goes in one step: it was put there. */
const JUMP = 3;

export function between() {
  const riders = new Map<object, Pose>();
  const flyers = new Map<object, Vector3>();
  const turns = new Map<object, Quaternion>();
  let since = -1;

  function keep(state: JoyrideState) {
    clear();
    since = state.elapsed;
    const game = state.takedown;
    for (const r of [state.car, ...state.police, ...(game?.civilians ?? [])]) {
      const { s, x, y, yaw, pitch, roll, steer, speed } = r;
      riders.set(r, { s, x, y, yaw, pitch, roll, steer, speed });
    }
    if (state.heli) flyers.set(state.heli, new Vector3(state.heli.x, state.heli.y, state.heli.s));
    for (const m of state.missiles) flyers.set(m, new Vector3().copy(m.p));
    for (const { body } of game?.wrecks ?? []) {
      if (body.rest) continue;
      flyers.set(body, body.p.clone());
      turns.set(body, body.turn.clone());
    }
  }

  function clear() {
    riders.clear();
    flyers.clear();
    turns.clear();
    since = -1;
  }

  /** `k` is how far the clock is from the last step to the next, 0 to 1. */
  function at(state: JoyrideState, k: number): JoyrideState {
    if (since < 0) return state;
    const mix = (a: number, b: number) => a + (b - a) * k;
    const rider = <R extends Rider>(now: R): R => {
      const was = riders.get(now);
      if (!was || Math.abs(was.s - now.s) > JUMP || Math.abs(was.yaw - now.yaw) > 1) return now;
      const shown = { ...now };
      for (const f of FIELDS) shown[f] = mix(was[f], now[f]);
      return shown;
    };
    const flyer = <F extends Flyer>(now: F): F => {
      const was = flyers.get(now);
      return was ? { ...now, p: was.clone().lerp(now.p as Vector3, k) } : now;
    };
    const { takedown: game, heli } = state;
    const wrecks = game?.wrecks.map((w): Wreck => {
      const turn = turns.get(w.body);
      if (!turn) return w;
      return { ...w, body: { ...flyer(w.body), turn: turn.clone().slerp(w.body.turn, k) } };
    });
    const air = heli && flyers.get(heli);
    return {
      ...state,
      elapsed: mix(since, state.elapsed),
      car: rider(state.car),
      police: state.police.map(rider),
      missiles: state.missiles.map(flyer),
      heli:
        heli && air
          ? { ...heli, x: mix(air.x, heli.x), y: mix(air.y, heli.y), s: mix(air.z, heli.s) }
          : heli,
      takedown: game && {
        ...game,
        civilians: game.civilians.map(rider),
        wrecks: wrecks!,
        crash: game.crash && {
          ...game.crash,
          wreck: wrecks!.find((w) => w.id === game.crash!.wreck.id) ?? game.crash.wreck,
        },
      },
    };
  }
  return { keep, at, clear };
}
