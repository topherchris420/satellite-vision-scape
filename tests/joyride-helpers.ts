import { curvature, PUDDLES, RAMPS, YARD } from "../src/game/joyride/course";
import { wayOut } from "../src/game/joyride/airstrike";
import { holeAhead } from "../src/game/joyride/craters";
import type { JoyrideInput, JoyrideState } from "../src/game/joyride/model";
import type { Mode } from "../src/game/joyride/rules";
import { newRun, step } from "../src/game/joyride/simulation";

export const idle: JoyrideInput = {
  throttle: false,
  brake: false,
  steer: 0,
  boost: false,
  handbrake: false,
};

export interface Skill {
  /** Reaction time in 120 Hz ticks. 12 is a tenth of a second. */
  react: number;
  boost: boolean;
  /** Line up with ramps, miss the puddles and answer the patrol's signals. */
  read: boolean;
  yard?: boolean;
}
export const SKILLED: Skill = { react: 12, boost: true, read: true };
/** Holds the throttle and follows the bends. Never aims, never answers. */
export const PASSIVE: Skill = { react: 4, boost: false, read: false };

/** A driver that sees only the state and touches only the controls. */
export function driver(p: Skill) {
  const queue: JoyrideInput[] = [];
  return (r: JoyrideState): JoyrideInput => {
    const { s, x, speed } = r.car;
    const delay = p.react / 120;
    const ramp = RAMPS.find((k) => k.s >= s - 85 && k.s < s + 145);
    let goal = 0,
      brake = false;
    if (p.read) {
      if (ramp) goal = ramp.x;
      const water = PUDDLES.find((w) => w.s + w.length > s && w.s - w.length < s + 50);
      if (water && !ramp) goal = -Math.sign(water.x) * 1.5;
      const unit = r.police[r.playUnit];
      if (unit && r.play === "ram" && unit.tell > 0.3) {
        const away = Math.sign(x - unit.x) || 1;
        if (away * x < 2.4) goal = x + away * 3.6;
        else brake = unit.tell > 0.6;
      }
      if (unit && unit.tell > 0.2 && r.play !== "ram") goal = r.boxOpen * 4.8;
      const hole = holeAhead(r);
      if (hole) {
        const side = Math.sign(x - hole.x) || -Math.sign(hole.x) || 1;
        const lane = (way: number) => hole.x + way * (hole.radius * 1.3 + 1.2);
        goal = lane(Math.abs(lane(side)) < 6.3 ? side : -side);
      }
      const out = wayOut(r);
      if (out) goal = out.lane;
    }
    if (p.yard && s > YARD.start - 25 && s < YARD.end)
      goal = s < 1452 ? 13.9 : s < 1489 ? 12.6 : s < 1500 ? 11 : 5;
    const seen = x + r.lateral * (delay + 0.1);
    const bend = curvature(s + speed * (0.15 + delay));
    const steer =
      (goal - seen) * 0.42 - r.lateral * 0.05 + (bend * speed ** 2 * 1.74) / (90 * r.grip);
    queue.push({
      throttle: true,
      brake,
      steer: p.read
        ? Math.max(-1, Math.min(1, steer))
        : Math.abs(steer) > 0.25
          ? Math.sign(steer)
          : 0,
      // Save the tank for the gap that needs it.
      boost:
        p.boost && !curvature(s + 20) && (s < 1600 || s > 1960) && (r.boosting || r.nitro > 50),
      handbrake: false,
    });
    return queue[Math.max(0, queue.length - 1 - p.react)];
  };
}

export function finish(mode: Mode, skill: Skill, watch?: (r: JoyrideState) => void) {
  const run = newRun(mode);
  const drive = driver(skill);
  const tape: JoyrideInput[] = [];
  while (run.status === "running") {
    const input = drive(run);
    tape.push(input);
    step(run, input);
    watch?.(run);
  }
  return { run, tape };
}
