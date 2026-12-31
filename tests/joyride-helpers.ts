import { curvature, PUDDLES, RAMPS, YARD } from "../src/game/joyride/course";
import { wayOut } from "../src/game/joyride/airstrike";
import { holeAhead } from "../src/game/joyride/craters";
import type { JoyrideInput, JoyrideState } from "../src/game/joyride/model";
import { STOCK, type Build } from "../src/game/joyride/garage";
import type { Mode } from "../src/game/joyride/rules";
import { ramReady } from "../src/game/joyride/ram";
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

export interface Brawler {
  react: number;
  /** Goes after cruisers. Without it, only drives. */
  fight: boolean;
  /** Seeks the wrong side of the road when nothing is coming. */
  bold?: boolean;
}
export const BRAWLER: Brawler = { react: 14, fight: true };

/** Plays Takedown the way a person would: miss the traffic, line up a cruiser, turn in. */
export function brawler(p: Brawler) {
  const queue: JoyrideInput[] = [];
  return (r: JoyrideState): JoyrideInput => {
    const game = r.takedown!;
    const { s, x, speed } = r.car;
    const delay = p.react / 120;
    let goal = p.bold ? 3.4 : 0,
      hard = 0.42,
      boost = r.nitro > 45 || r.boosting;
    const ramp = RAMPS.find((k) => k.s >= s - 4 && k.s < s + 130);
    const block = RAMPS.find((k) => k.blockade >= s && k.blockade < s + 90);
    if (ramp) goal = ramp.x;
    let blocked = false;
    // Anything solid ahead, nearest last so that it has the final word.
    const ahead = [
      ...game.civilians.map((c) => ({ s: c.s, x: c.x, v: c.speed, w: 1.1, l: 3 })),
      ...game.wrecks.map((w) => ({
        s: w.body.s,
        x: w.x,
        v: w.along,
        w: w.reach.x,
        l: w.reach.s,
      })),
    ]
      .filter((o) => {
        const gap = o.s - s;
        return gap > -o.l && gap / Math.max(8, speed - o.v) < 1.5 && gap < 130;
      })
      .sort((a, b) => b.s - a.s);
    for (const o of ahead) {
      if (Math.abs(o.x - goal) > o.w + 1.5) continue;
      const lane = (way: number) => o.x + way * (o.w + 1.75);
      const way = Math.sign(x - o.x) || (o.x > 0 ? -1 : 1);
      goal = Math.abs(lane(way)) < 6.2 ? lane(way) : lane(-way);
      blocked = true;
    }
    if (p.fight && !ramp && !blocked && r.airtime === 0) {
      const unit = r.police
        .filter((u) => u.active && Math.abs(u.s - s) < 3.4 && Math.abs(u.x - x) < 6)
        .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
      if (unit) {
        goal = unit.x + Math.sign(unit.x - x) * 2;
        hard = 1;
      }
    }
    if (block && r.airtime === 0 && Math.abs(block.x * 0.32 - x) < 5) boost = r.nitro > 0;
    const seen = x + r.lateral * (delay + 0.06);
    const bend = curvature(s + speed * (0.12 + delay));
    const steer =
      (goal - seen) * hard - r.lateral * 0.04 + (bend * speed ** 2 * 0.95) / (90 * (r.grip || 1));
    queue.push({
      throttle: true,
      brake: false,
      steer: Math.max(-1, Math.min(1, steer)),
      boost,
      handbrake: false,
    });
    return queue[Math.max(0, queue.length - 1 - p.react)];
  };
}

/** A brawler who also uses the side ram on whoever draws level. */
export function rammer(p: Brawler) {
  const drive = brawler(p);
  return (r: JoyrideState): JoyrideInput => {
    const input = drive(r);
    const { s, x } = r.car;
    const beside = r.police.find((u) => {
      const across = Math.abs(u.x - x);
      return u.active && Math.abs(u.s - s) < 3 && across > 1.9 && across < 4.2;
    });
    if (!beside || r.takedown!.crash || !ramReady(r)) return input;
    return { ...input, ram: Math.sign(beside.x - x) };
  };
}

/** Drives a run to its end. */
export function drive(run: JoyrideState, by: (r: JoyrideState) => JoyrideInput) {
  while (run.status === "running") step(run, by(run));
  return run;
}

export function fight(
  mode: Mode,
  skill: Brawler,
  { build = STOCK, helicopter = false }: { build?: Build; helicopter?: boolean } = {},
  watch?: (r: JoyrideState) => void,
) {
  const run = newRun(mode, helicopter, build);
  const drive = brawler(skill);
  const tape: JoyrideInput[] = [];
  while (run.status === "running") {
    const input = drive(run);
    tape.push(input);
    step(run, input);
    watch?.(run);
  }
  return { run, tape };
}
