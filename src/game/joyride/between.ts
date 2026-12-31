import { Quaternion, Vector3 } from "three";
import { SECTORS, type Frame, type Wheel } from "./structure";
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

// Keep the rotating tread in material coordinates. Interpolating in
// screen space would drag a dent across the wheel during slow motion.
const channels = ["rubber", "shear", "radial", "lateral"] as const;
function shape(f: Frame) {
  const strip = new Float32Array(f.wheels.length * channels.length * SECTORS);
  const wheels = f.wheels.map((w, i) => {
    if (!w.detached)
      for (const [j, name] of channels.entries())
        strip.set(w[name], (i * channels.length + j) * SECTORS);
    return { angle: w.angle, camber: w.camber, toe: w.toe };
  });
  return { offset: f.offset.slice(), wheels, strip };
}

export function between() {
  const riders = new Map<object, Pose>();
  const flyers = new Map<object, Vector3>();
  const turns = new Map<object, Quaternion>();
  const shapes = new Map<Frame, ReturnType<typeof shape>>();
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
    for (const w of game?.wrecks ?? []) if (!w.body.rest) shapes.set(w.frame, shape(w.frame));
    if (game?.rig) shapes.set(game.rig, shape(game.rig));
    for (const { body } of [...(game?.wrecks ?? []), ...(game?.loose ?? [])]) {
      if (body.rest) continue;
      flyers.set(body, body.p.clone());
      turns.set(body, body.turn.clone());
    }
  }

  function clear() {
    riders.clear();
    flyers.clear();
    turns.clear();
    shapes.clear();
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
    const smooth = (frame: Frame): Frame => {
      const prev = shapes.get(frame);
      if (!prev) return frame;
      const offset = frame.offset.slice();
      for (let j = 0; j < offset.length; j++) offset[j] = mix(prev.offset[j], offset[j]);
      return {
        ...frame,
        offset,
        wheels: frame.wheels.map((w, i) => {
          if (w.detached) return w;
          const before = prev.wheels[i];
          const d = w.angle - before.angle;
          const wheel: Wheel = {
            ...w,
            angle: before.angle + k * Math.atan2(Math.sin(d), Math.cos(d)),
            camber: mix(before.camber, w.camber),
            toe: mix(before.toe, w.toe),
          };
          const profile = new Float64Array(channels.length * SECTORS);
          for (const [j, name] of channels.entries()) {
            const src = (i * channels.length + j) * SECTORS;
            const target = profile.subarray(j * SECTORS, (j + 1) * SECTORS);
            for (let k = 0; k < SECTORS; k++) target[k] = mix(prev.strip[src + k], w[name][k]);
            wheel[name] = target;
          }
          return wheel;
        }),
      };
    };
    const wrecks = game?.wrecks.map((w): Wreck => {
      const turn = turns.get(w.body);
      if (!turn) return w;
      return {
        ...w,
        frame: smooth(w.frame),
        body: { ...flyer(w.body), turn: turn.clone().slerp(w.body.turn, k) },
      };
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
        rig: game.rig && smooth(game.rig),
        loose: game.loose.map((l) => {
          const turn = turns.get(l.body);
          if (!turn) return l;
          return { ...l, body: { ...flyer(l.body), turn: turn.clone().slerp(l.body.turn, k) } };
        }),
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
