import { describe, expect, test } from "bun:test";
import { HOWS, prompt } from "../src/components/joyride/instruments";
import { newHelicopter } from "../src/game/joyride/airstrike";
import { CHALLENGES, earned, FIGHTS, medalsFor } from "../src/game/joyride/challenges";
import { ESCAPE_PAY, payout, STOCK } from "../src/game/joyride/garage";
import type { How, JoyrideState } from "../src/game/joyride/model";
import { crashOut } from "../src/game/joyride/pileup";
import {
  blank,
  BOARDS,
  boardFor,
  boardOf,
  improve,
  parseRecord,
} from "../src/game/joyride/records";
import { newRun } from "../src/game/joyride/simulation";
import { pay } from "../src/game/joyride/takedown";

/** A finished Takedown run with these takedowns in its log. */
function ended(hows: How[], more: Partial<NonNullable<JoyrideState["takedown"]>> = {}) {
  const run = newRun("arcade", false, STOCK);
  run.status = "escaped";
  run.takedown!.log = hows.map((how, i) => ({ t: 5 + i, how, chain: 1, points: 1000, wreck: i }));
  Object.assign(run.takedown!, more);
  return run;
}

describe("Takedown medals", () => {
  test("are its own six, and the classic six have not changed", () => {
    expect(medalsFor(true)).toBe(FIGHTS);
    expect(medalsFor(false)).toBe(CHALLENGES);
    expect(CHALLENGES).toHaveLength(6);
    const ids = [...CHALLENGES, ...FIGHTS].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("each has its own bar, and all of them need an escape", () => {
    const four: How[] = ["rail", "rail", "rail", "rail"];
    expect(earned(ended([], { crashes: 1 }))).toEqual([]);
    expect(earned(ended([], { crashes: 0 }))).toEqual(["upright"]);
    expect(earned(ended(four, { crashes: 1 }))).toEqual([]);
    expect(earned(ended([...four, "rail"], { crashes: 1 }))).toEqual(["five"]);
    expect(earned(ended(["rail", "slam", "traffic"], { crashes: 1 }))).toEqual(["kinds"]);
    expect(earned(ended(["revenge"], { crashes: 1 }))).toEqual(["revenge"]);
    expect(earned(ended([], { crashes: 1, bestChain: 4 }))).toEqual(["chain"]);
    expect(earned(ended([], { crashes: 1, oncoming: 399 }))).toEqual([]);
    expect(earned(ended([], { crashes: 1, oncoming: 400 }))).toEqual(["oncoming"]);
    const all = ended([...four, "revenge", "slam"], { bestChain: 5, oncoming: 900 });
    expect(earned(all)).toHaveLength(6);
    all.status = "busted";
    expect(earned(all)).toEqual([]);
  });

  test("are kept beside the classic ones and survive storage", () => {
    const run = ended(["revenge"], { crashes: 1 });
    run.score = 4000;
    run.elapsed = 70;
    const { record: kept } = improve(parseRecord(`{"medals":["five"]}`), run);
    expect(kept.medals).toEqual(["five", "revenge"]);
    expect(parseRecord(JSON.stringify(kept))).toEqual(kept);
    expect(parseRecord('{"medals":["five","cheat"]}').medals).toEqual(["five"]);
    expect(blank().medals).toEqual([]);
  });
});

describe("boards", () => {
  test("keep the four keys players already have", () => {
    expect(BOARDS.slice(0, 4)).toEqual(["arcade", "expert", "arcade.air", "expert.air"]);
    expect(new Set(BOARDS).size).toBe(52);
  });

  test("a run lands on the board it was entered for", () => {
    const changed = [
      { ...STOCK, engine: 1 },
      { ...STOCK, gearing: -2 },
    ];
    for (const mode of ["arcade", "expert"] as const)
      for (const air of [true, false]) {
        const classic = boardFor(mode, air, "pursuit", false);
        expect(boardOf(newRun(mode, air))).toBe(classic);
        expect(boardOf(newRun(mode, air, STOCK)) as string).toBe("takedown." + classic);
        for (const build of changed) {
          const board = boardOf(newRun(mode, air, build));
          expect(board as string).toBe("takedown.tuned." + classic);
          expect(BOARDS).toContain(board);
        }
      }
  });
});

test("money is paid when a run ends, however it ends, and only in Takedown", () => {
  const run = ended(["rail"], { cash: 450 });
  expect(payout(run)).toBe(450 + ESCAPE_PAY);
  run.status = "wrecked";
  expect(payout(run)).toBe(450);
  run.status = "running";
  expect(payout(run)).toBe(0);
  const classic = newRun();
  classic.status = "escaped";
  expect(payout(classic)).toBe(0);
});

describe("what the HUD says about a fight", () => {
  const live = (how: How, chain: number) => {
    const run = newRun("arcade", false, STOCK);
    run.elapsed = 20;
    run.takedown!.log.push({ t: 19.8, how, chain, points: 1000, wreck: 1 });
    return run;
  };

  test("names the takedown, how it was done and what it paid", () => {
    for (const how of Object.keys(HOWS) as How[]) {
      const [title, , detail] = prompt(live(how, 1));
      expect(title).toBe("TAKEDOWN");
      expect(detail).toBe(HOWS[how] + "   +$" + pay(how, 1));
    }
    expect(prompt(live("rail", 2))[0]).toBe("DOUBLE TAKEDOWN");
    expect(prompt(live("rail", 3))[0]).toBe("TRIPLE TAKEDOWN");
    expect(prompt(live("rail", 7))[0]).toBe("TAKEDOWN   ×7");
  });

  test("the next threat takes priority over a recent reward when the driving HUD returns", () => {
    const run = live("counter", 1);
    run.play = "ram";
    run.playUnit = 0;
    run.police[0].tell = 0.7;
    expect(prompt(run)[0]).toBe("RAM FROM LEFT");
    expect(prompt(run)[2]).toContain("RIGHT");
    run.heli = { ...newHelicopter(), rounds: 1, tell: 0.5 };
    expect(prompt(run)[0]).toBe("MISSILE LOCK");
    run.play = "none";
    run.heli = null;
    expect(prompt(run)[0]).toBe("TAKEDOWN");
    expect(run.takedown!.log).toHaveLength(1);
  });

  test("says what to do in a crash, and offers slow motion only when there is some", () => {
    const run = newRun("arcade", false, STOCK);
    run.elapsed = 20;
    Object.assign(run.car, { s: 520, speed: 40 });
    crashOut(run, { along: 0, across: 6, up: 3, pitch: 0, yaw: 1, roll: 2 });
    const [title, , detail] = prompt(run);
    expect(title).toBe("CRASHED");
    expect(detail).toBe("Steer into a cruiser");
    expect(prompt(run, true)[2]).toContain("Hold nitro");
  });
});
