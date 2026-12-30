import { between } from "./between";
import type { How, JoyrideInput, JoyrideState } from "./model";
import { STEP, step } from "./simulation";

/** One short film per collision sequence, even if several cruisers fall. */
export interface Highlight {
  frame: number;
  end: number;
  kind: How | "crash";
  subject: number;
  chain: number;
  speed: number;
  /** Largest secondary impact during this sequence, in joules. */
  joules: number;
}

const KEY = Math.round(3 / STEP);
const LEAD = Math.round(1.4 / STEP);
const TAIL = Math.round(2.7 / STEP);

/** Keep shared references, including crash.wreck and entries in wrecks.
 * structuredClone strips the prototypes from Three's rigid body vectors. */
function snapshot(state: JoyrideState) {
  const copy = structuredClone(state);
  const wrecks = state.takedown!.wrecks;
  for (const [i, w] of copy.takedown!.wrecks.entries()) {
    const from = wrecks[i].body;
    for (const key of ["p", "v", "anchor", "half", "spin"] as const)
      w.body[key] = from[key].clone();
    w.body.turn = from.turn.clone();
  }
  return copy;
}

const rank = (h: Highlight) =>
  Math.min(h.joules / 1e6, 8) +
  Math.min(5, h.chain) * 0.72 +
  (h.kind === "revenge" || h.kind === "counter" ? 2 : 0);

/**
 * Store the exact controls that reached each 120 Hz step. A checkpoint every
 * three seconds bounds the seek cost. All reconstruction happens on *copies*,
 * with no calls to the live input, HUD, haptics, payout or ghost hooks.
 */
export function replayTape(start: JoyrideState) {
  const inputs: JoyrideInput[] = [];
  const keys = [snapshot(start)];
  const clips: Highlight[] = [];
  let events = 0,
    crashes = 0,
    hit = 0,
    speed = start.car.speed;

  function record(state: JoyrideState, input: JoyrideInput) {
    const game = state.takedown!;
    const frame = inputs.push({ ...input });
    if (frame % KEY === 0) keys.push(snapshot(state));
    // Long cascades can earn points a hundred metres behind the driver.
    // A shot starting on the Mustang cannot track such a distant subject.
    const nearby = (id: number) =>
      game.wrecks.some(
        (w) => w.id === id && Math.hypot(w.body.s - state.car.s, w.x - state.car.x) <= 18,
      );
    const won =
      game.log.length > events
        ? game.log
            .slice(events)
            .reverse()
            .find((event) => nearby(event.wreck))
        : undefined;
    const crash = game.crashes > crashes ? game.crash : null;
    events = game.log.length;
    crashes = game.crashes;
    // End before the car is returned to the road or a distant wreck leaves
    // the simulation. Never snap from an expired subject back to the player.
    for (let i = clips.length - 1; i >= 0 && frame - clips[i].frame <= TAIL; i--) {
      const h = clips[i];
      if (frame <= h.end && !game.wrecks.some((w) => w.id === h.subject)) h.end = frame - 1;
    }
    let clip = clips.at(-1);
    if (won || crash) {
      const highlight: Highlight = {
        frame,
        end: frame + TAIL,
        subject: won?.wreck ?? crash!.wreck.id,
        kind: won?.how ?? "crash",
        chain: won?.chain ?? 0,
        speed,
        joules: 0,
      };
      if (clip && frame - clip.frame < 0.85 / STEP) {
        // Preserve a close chain as one shot and favour a credited takedown.
        if (highlight.chain >= clip.chain) {
          highlight.joules = clip.joules;
          clips[clips.length - 1] = clip = highlight;
        }
      } else {
        clip = highlight;
        clips.push(clip);
      }
    }
    for (; hit < game.bangs.length; hit++) {
      const { joules, pair } = game.bangs[hit];
      if (!joules || !pair) continue;
      if (clip && frame - clip.frame <= TAIL && pair.includes(clip.subject))
        clip.joules = Math.max(clip.joules, joules);
      else if (joules > 750000 && (!clip || frame - clip.frame > 1.4 / STEP)) {
        const w = game.wrecks.find(
          (w) => pair.includes(w.id) && Math.hypot(w.body.s - state.car.s, w.x - state.car.x) <= 18,
        );
        if (w) {
          clip = {
            frame,
            end: frame + TAIL,
            subject: w.id,
            kind: "pileup",
            chain: 0,
            joules,
            speed,
          };
          clips.push(clip);
        }
      }
    }
    speed = state.car.speed;
  }

  function best() {
    let selected = 0;
    for (let i = 1; i < clips.length; i++) {
      if (rank(clips[i]) >= rank(clips[selected])) selected = i;
    }
    return selected;
  }

  function open(index: number) {
    const clip = clips[index];
    const from = Math.max(0, clip.frame - LEAD);
    const to = Math.min(inputs.length, clip.end);
    const frames = between();
    let current = -1;
    let state: JoyrideState;
    const duration = (to - from) * STEP;
    /** Absolute seconds from the beginning of this clip. */
    function seek(time: number) {
      const raw = Math.min(to, from + Math.max(0, time) / STEP);
      const tick = Math.abs(raw - Math.round(raw)) < 1e-8 ? Math.round(raw) : raw;
      const end = Math.ceil(tick);
      if (current < 0 || end < current || end - current > KEY) {
        // Start before the final step so sub-frame poses work at a checkpoint too.
        const key = Math.floor(Math.max(0, end - 1) / KEY);
        current = key * KEY;
        state = snapshot(keys[key]);
        frames.clear();
      }
      while (current < end) {
        if (current === end - 1) frames.keep(state);
        step(state, inputs[current++]);
      }
      return tick === end ? state : frames.at(state, tick + 1 - end);
    }
    return { clip, seek, duration, impact: (clip.frame - from) * STEP };
  }
  return { record, best, open, clips };
}

export type ReplayTape = ReturnType<typeof replayTape>;
export type ReplayClip = ReturnType<ReplayTape["open"]>;
