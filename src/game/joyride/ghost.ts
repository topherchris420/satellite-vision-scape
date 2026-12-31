import { Quaternion, Vector3 } from "three";
import { LENGTH } from "./course";
import type { JoyrideState, Rider } from "./model";
import type { Mode } from "./rules";

/**
 * Your fastest escape, as you drove it. Ten poses a second in centimetres and
 * milliradians: about 10 kB for a run. It is only ever drawn and timed against.
 * The simulation never sees it.
 */
const RATE = 10;
const FIELDS = 5; // s, x, y, yaw, pitch
/** Bump when the course or the handling changes enough that an old line is not a fair rival. */
export const GHOST_VERSION = 1;
const SCALE = [100, 100, 100, 1000, 1000];
const UNIT = 10000;

export type GhostPose = Rider & { tumble?: { p: Vector3; turn: Quaternion } };

export interface Ghost {
  version: number;
  mode: Mode;
  time: number;
  data: number[];
  /** Only while off its wheels. Sample index, centre in cm and unit quaternion × 10000. */
  tumbles?: number[][];
}

export function ghostRecorder(mode: Mode) {
  const data: number[] = [];
  const tumbles: number[][] = [];
  return {
    /** Call once per simulation step. Samples on the race clock, not the display's. */
    record(state: JoyrideState) {
      if (state.elapsed + 1e-9 < data.length / FIELDS / RATE) return;
      const { x, y, yaw, pitch } = state.car;
      const body = state.takedown?.crash?.wreck.body;
      if (body) {
        const { p, turn } = body;
        tumbles.push([
          data.length / FIELDS,
          ...[p.x, p.y, p.z].map((v) => Math.round(v * 100)),
          ...[turn.x, turn.y, turn.z, turn.w].map((v) => Math.round(v * UNIT)),
        ]);
      }
      // A crash can roll back a little. The line to race only goes forward.
      const s = Math.max(state.car.s, (data.at(-FIELDS) ?? 0) / SCALE[0]);
      [s, x, y, yaw, pitch].forEach((v, i) => data.push(Math.round(v * SCALE[i])));
    },
    finish(state: JoyrideState): Ghost {
      const ghost: Ghost = {
        version: GHOST_VERSION,
        mode,
        time: state.elapsed,
        data: data.slice(),
      };
      if (tumbles.length) ghost.tumbles = tumbles.slice();
      return ghost;
    },
  };
}

/** Storage is the player's to edit. Take only what this course could have recorded. */
export function parseGhost(raw: string | null, mode: Mode): Ghost | null {
  if (!raw) return null;
  try {
    const g = JSON.parse(raw) as Ghost;
    const frames = g.data.length / FIELDS;
    if (g.version !== GHOST_VERSION || g.mode !== mode || !Number.isInteger(frames)) return null;
    if (
      typeof g.time !== "number" ||
      !(g.time > 10 && g.time < 120) ||
      Math.abs(frames - g.time * RATE) > 3
    )
      return null;
    if (!g.data.every((v) => Number.isInteger(v))) return null;
    for (let i = 0; i < g.data.length; i += FIELDS) {
      if (g.data[i] < (g.data[i - FIELDS] ?? 0) || g.data[i] > LENGTH * SCALE[0]) return null;
    }
    if (g.tumbles !== undefined) {
      if (!Array.isArray(g.tumbles) || g.tumbles.length > frames) return null;
      let last = -1;
      for (const row of g.tumbles) {
        if (!Array.isArray(row) || row.length !== 8 || !row.every(Number.isInteger)) return null;
        if (row[0] <= last || row[0] >= frames) return null;
        if (row.slice(1, 4).some((v) => Math.abs(v) > (LENGTH + 150) * 100)) return null;
        if (Math.abs(Math.hypot(...row.slice(4)) - UNIT) > 1.01) return null;
        last = row[0];
      }
    }
    return g;
  } catch {
    return null;
  }
}

export function ghostPlayer(ghost: Ghost) {
  const { data, time } = ghost;
  const last = data.length / FIELDS - 1;
  const at = (frame: number, field: number) => data[frame * FIELDS + field] / SCALE[field];
  const rolls = new Map(
    ghost.tumbles?.map((row) => [
      row[0],
      {
        p: new Vector3().fromArray(row, 1).multiplyScalar(0.01),
        turn: new Quaternion().fromArray(row, 4).normalize(),
      },
    ]),
  );
  const tumble = { p: new Vector3(), turn: new Quaternion() };
  const pose: GhostPose = {
    s: 0,
    x: 0,
    y: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    speed: 0,
    steer: 0,
    active: true,
  };
  let cursor = 0;
  return {
    time,
    /** Where it was at this moment of its own run. */
    pose(t: number): GhostPose {
      const f = Math.max(0, Math.min(last, t * RATE));
      const i = Math.min(last - 1, Math.floor(f));
      const k = f - i;
      const mix = (field: number) => at(i, field) + (at(i + 1, field) - at(i, field)) * k;
      pose.s = mix(0);
      pose.x = mix(1);
      pose.y = Math.max(0, mix(2));
      pose.yaw = mix(3);
      pose.pitch = mix(4);
      pose.speed = (at(i + 1, 0) - at(i, 0)) * RATE;
      pose.active = t < time;
      // Progress for the split is monotonic. The chassis can roll backwards.
      const a = rolls.get(i),
        b = rolls.get(i + 1);
      if (a && b) {
        tumble.p.lerpVectors(a.p, b.p, k);
        tumble.turn.slerpQuaternions(a.turn, b.turn, k);
        pose.tumble = tumble;
      } else pose.tumble = k < 0.5 ? a : b;
      if (t > last / RATE && time > last / RATE) {
        const u = Math.min(1, (t - last / RATE) / (time - last / RATE));
        pose.s += u * (LENGTH - pose.s);
      }
      return pose;
    },
    /** Seconds behind (positive) or ahead (negative) at this point of the course. */
    gap(s: number, t: number): number {
      if (s >= LENGTH) return t - time;
      const tail = at(last, 0);
      if (s > tail && time > last / RATE)
        return t - (last / RATE + ((s - tail) / (LENGTH - tail)) * (time - last / RATE));
      if (at(cursor, 0) > s) cursor = 0;
      while (cursor < last && at(cursor + 1, 0) < s) cursor++;
      const from = at(cursor, 0),
        to = at(Math.min(last, cursor + 1), 0);
      const k = to > from ? Math.min(1, (s - from) / (to - from)) : 0;
      return t - Math.min(time, (cursor + k) / RATE);
    },
  };
}
export type GhostPlayer = ReturnType<typeof ghostPlayer>;
