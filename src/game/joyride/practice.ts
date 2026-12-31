import { transmission } from "./drivetrain";
import { STOCK } from "./garage";
import type { JoyrideInput } from "./model";
import { COUNTER_TELL, ramReady } from "./ram";
import { newRun, step, STEP } from "./simulation";

const drills = ["left", "right", "drift", "nitro"] as const;
type Drill = (typeof drills)[number];
type Phase = "drive" | "now" | "release" | "retry" | "passed" | "complete";
export interface PracticeCue {
  drill: Drill;
  number: number;
  phase: Phase;
}

const flank = (drill: Drill) => (drill === "left" ? -1 : drill === "right" ? 1 : 0);
const START = 5; // Past the opening dispatch call, including on retries.

/** A fresh rolling start on the first straight. Only the requested attacker can join. */
function attempt(drill: Drill) {
  const state = newRun("arcade", false, STOCK, true);
  const game = state.takedown!;
  state.elapsed = START;
  Object.assign(state.car, { s: 20, speed: 32 });
  state.transmission = transmission(state.car.speed);
  game.met = game.road.length;
  for (const [i, car] of state.police.entries()) {
    car.active = false;
    game.units[i].back = Infinity;
  }
  const side = flank(drill);
  if (side) {
    Object.assign(state.police[0], {
      active: true,
      s: state.car.s,
      x: side * 3.15,
      speed: state.car.speed,
    });
    game.units[0].rest = state.elapsed + 1;
  }
  return state;
}

/** One disposable lesson at a time. Only real simulation outcomes can earn a pass.
 * The feedback interval lets the player see the hit before the next rolling start. */
export function practiceSession() {
  let cue: PracticeCue = { drill: drills[0], number: 1, phase: "drive" };
  let state = attempt(cue.drill);
  let feedback = 0;
  let progress = 0;

  function show(phase: Phase) {
    cue = { ...cue, phase };
  }

  function advance(input: JoyrideInput) {
    const { phase, drill, number } = cue;
    if (phase === "complete") return;
    const held = input.ram || input.handbrake || input.boost || input.brake;
    if (phase === "release") {
      if (!held) show("drive");
      return;
    }
    const game = state.takedown!;
    if (phase === "passed" || phase === "retry") {
      if (!game.crash) step(state, input);
      if (++feedback < 0.9 / STEP) return;
      const next = phase === "passed" ? number + 1 : number;
      if (next > drills.length) return show("complete");
      cue = { drill: drills[next - 1], number: next, phase: held ? "release" : "drive" };
      state = attempt(cue.drill);
      progress = feedback = 0;
      return;
    }

    // Hold the real warning window open until the player attempts a ram. Once
    // fired, let even a one-tick tap travel all the way to contact or a miss.
    if (phase === "now" && game.ram.fired < 0 && !input.ram) return;
    const before = state.driftMeters;
    const fuel = state.nitro;
    step(state, input);
    if (state.status !== "running" || game.crash) return show("retry");

    const side = flank(drill);
    if (side) {
      // At speed the wreck can strike us back in this very tick. Match the
      // counter to its directional contact, even if another slam followed it.
      if (
        game.ram.hit === state.elapsed &&
        game.log.some((event) => event.t === state.elapsed && event.how === "counter") &&
        state.impacts.some((hit) => hit.t === state.elapsed && hit.kind === "slam" && hit.x === side)
      )
        return show("passed");
      if (!state.police[0].active || (game.ram.fired >= 0 && !game.ram.side))
        return show("retry");
      if (phase === "drive" && state.police[0].tell >= COUNTER_TELL && ramReady(state))
        show("now");
    } else if (drill === "drift") {
      // A hard turn alone can score a drift. Teach holding the handbrake through it.
      const sliding = input.handbrake && input.steer !== 0 && state.drifting;
      progress = sliding ? progress + Math.max(0, state.driftMeters - before) : 0;
      if (progress >= 6) return show("passed");
    } else {
      const burning = input.boost && state.boosting && state.nitro < fuel;
      progress = burning ? progress + 1 : 0;
      if (progress >= 0.5 / STEP) return show("passed");
    }
    // Keep the bend, rails and a stalled car from stranding a learner.
    if (state.car.s >= 185 || state.elapsed - START >= 6 || state.scraping) show("retry");
  }

  return {
    advance,
    get state() {
      return state;
    },
    get cue() {
      return cue;
    },
  };
}
