import * as fixed from "./deterministic";
import { mulberry32 } from "@/lib/freeroam/rng";
import { tune, type Build } from "./garage";
import type { Civilian, How, JoyrideState, Takedown, Unit, Wreck } from "./model";
import { RULES } from "./rules";
import { layOut, TRAFFIC } from "./traffic";
import { launch, type Throw } from "./wreck";

/** Seconds a chain waits for the next one. */
export const CHAIN_WINDOW = 8;
/** After a blow from you, a cruiser that comes to grief this soon is yours. */
export const YOURS = 3.2;
/** Heavier cruisers join at this many stars. */
export const HEAVY_AT = 4;
export const POINTS = 1000;
export const PAY = 150;
/** Reward deliberate hits. Secondary pile-ups pay less, and the close of
 * the course is finite even if a player turns around to farm the patrol. */
export const RUSH_BANK = 20;
export const rushPrize = (how: How) =>
  how === "pileup" ? 1 : how === "counter" || how === "revenge" ? 4 : 3;

/** What a takedown pays. What you did yourself is worth more than what followed from it. */
export const worth = (how: How) =>
  how === "revenge" ? 2 : how === "counter" ? 1.5 : how === "pileup" ? 0.5 : 1;
export const pay = (how: How, links: number) => (PAY + 50 * Math.min(links - 1, 5)) * worth(how);

export const freshUnit = (heavy = false): Unit => ({
  hurt: 0,
  shoved: -9,
  heavy,
  back: 0,
  rest: 0,
});

export function newTakedown(build: Build, dry = false, seed = TRAFFIC): Takedown {
  return {
    dry,
    seed,
    rush: false,
    duel: null,
    railTime: 0,
    abrasion: 0,
    build: { ...build },
    tune: tune(build),
    units: Array.from({ length: 4 }, () => freshUnit()),
    road: layOut(mulberry32(seed)),
    met: 0,
    civilians: [],
    rig: null,
    wrecks: [],
    loose: [],
    patches: [],
    made: 0,
    bangs: [],
    collisions: 0,
    biggestHit: 0,
    ram: { held: 0, side: 0, fired: -9, hit: -9, kicks: 0 },
    log: [],
    chain: 0,
    bestChain: 0,
    cash: 0,
    crash: null,
    releaseNitro: false,
    crashes: 0,
    lastRecovery: -9,
    shield: 0,
    nearMisses: 0,
    lastNear: -1,
    oncoming: 0,
    oncomingNow: 0,
    checks: 0,
    lastCheck: -1,
    breaches: 0,
    lastBreach: -1,
    seen: 0,
  };
}

/** The chain as it stands now. It lapses if you take too long. */
export function chain(state: JoyrideState): number {
  const { log, chain } = state.takedown!;
  const last = log.at(-1);
  return last && state.elapsed - last.t < CHAIN_WINDOW ? chain : 0;
}

export const isYours = (state: JoyrideState, i: number) =>
  state.elapsed - state.takedown!.units[i].shoved < YOURS;

/**
 * A cruiser is finished. It becomes a wreck, and its slot waits for the next
 * one. With `how` it counts for you. Without, it was its own fault. Until
 * `credit` whatever the wreck takes with it counts too. A pile-up passes on
 * what was left of the first blow, so it ends.
 */
export function fell(
  state: JoyrideState,
  i: number,
  how: How | null,
  t: Throw,
  credit = state.elapsed + 3.2,
): Wreck | null {
  const unit = state.police[i];
  const game = state.takedown!;
  if (!unit.active) return null;
  unit.active = false;
  unit.tell = unit.lunge = 0;
  const w = launch(state, unit.rival ? "coupe" : "cruiser", unit, t, { credit: how ? credit : 0 });
  // The hard ones burn. Which are hard is decided by the blow, so a replay burns the same cars.
  w.burning = how !== null && fixed.hypot(t.along - unit.speed, t.across, t.up) > 7;
  Object.assign(game.units[i], freshUnit(), { back: state.elapsed + 2.4 });
  if (unit.rival && game.duel) {
    game.duel.wreck = w.id;
    game.duel.boosting = false;
  }
  if (state.playUnit === i) {
    state.play = "none";
    state.playUnit = -1;
  }
  if (!how) return w;
  const links = chain(state) + 1;
  const points = POINTS * Math.min(links, 6) * worth(how);
  game.chain = links;
  game.bestChain = Math.max(game.bestChain, links);
  game.cash += pay(how, links);
  // A cascade pays once on the clock. Each individual wreck still scores.
  const repeat = how === "pileup" && game.log.at(-1)?.how === "pileup";
  const bonus =
    game.rush && !repeat
      ? Math.min(rushPrize(how), Math.max(0, RULES[state.mode].rush + RUSH_BANK - state.limit))
      : 0;
  game.log.push({
    t: state.elapsed,
    how,
    chain: links,
    points,
    wreck: w.id,
    bonus,
    ...(unit.rival && { rival: true }),
  });
  state.limit += bonus;
  state.score += points;
  state.nitro = 100;
  state.heat += 0.4;
  return w;
}

/** A car from the traffic is hit. It keeps whatever it was doing, off its wheels. */
export function scatter(
  state: JoyrideState,
  c: Civilian,
  t: Throw,
  yours: boolean,
  credit = state.elapsed + 3.5,
): Wreck {
  const game = state.takedown!;
  game.civilians = game.civilians.filter((o) => o !== c);
  return launch(state, c.kind, c, t, {
    tint: c.tint,
    credit: yours ? credit : 0,
  });
}

/** The roadblock's cruisers, thrown by whatever came through. */
export function burst(
  state: JoyrideState,
  index: number,
  along: number,
  yours: boolean,
  credit = state.elapsed + 4,
) {
  let count = 0;
  for (const side of [0, 1]) {
    const unit = state.roadblocks[index * 2 + side];
    if (!unit.active) continue;
    unit.active = false;
    count++;
    const way = Math.sign(unit.yaw) || 1;
    launch(
      state,
      "cruiser",
      unit,
      {
        along: along * 0.62,
        across: way * (4 + along * 0.06),
        up: 1 + along * 0.02,
        pitch: -1.6,
        yaw: way * 3.4,
        roll: way * 4.2,
      },
      { credit: yours ? credit : 0 },
    ).burning = side === 0;
  }
  return count;
}
