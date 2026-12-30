import { describe, expect, test } from "bun:test";
import { Object3D } from "three";
import { PUDDLES } from "../src/game/joyride/course";
import { driveRival } from "../src/game/joyride/duel";
import { STOCK } from "../src/game/joyride/garage";
import { Emissions } from "../src/game/joyride/gpu/emissions";
import { conditions, strikeClock } from "../src/game/joyride/presentation";
import { BOARDS, boardFor, boardOf, recordKey, ghostKey } from "../src/game/joyride/records";
import { replayTape } from "../src/game/joyride/replay";
import { defaults, restore } from "../src/game/joyride/settings";
import { newDuel, newRun, newRush, STEP, step } from "../src/game/joyride/simulation";
import { brawler, idle } from "./joyride-helpers";

describe("dry season", () => {
  test("dry races have their own 24 boards and never revise the original 28", () => {
    const boards = new Set<string>();
    for (const mode of ["arcade", "expert"] as const)
      for (const air of [false, true])
        for (const tuned of [false, true]) {
          const build = tuned ? { ...STOCK, engine: 1 } : STOCK;
          for (const [event, start] of [
            ["takedown", newRun],
            ["rush", newRush],
            ["duel", newDuel],
          ] as const) {
            const dry = start(mode, air, build, true);
            const wet = start(mode, air, build);
            const board = boardOf(dry);
            expect(boardFor(mode, air, event, tuned, true)).toBe(board);
            expect(BOARDS.slice(0, 28)).toContain(boardOf(wet));
            expect(BOARDS.slice(28)).toContain(board);
            expect(ghostKey(board)).not.toEqual(ghostKey(boardOf(wet)));
            expect(recordKey(board)).not.toEqual(recordKey(boardOf(wet)));
            boards.add(board);
          }
          const classic = newRun(mode, air);
          expect(newRun(mode, air, undefined, true)).toEqual(classic);
          expect(boardFor(mode, air, "pursuit", false, true)).toBe(boardOf(classic));
        }
    expect(boards.size).toBe(24);
    expect(restore('{"dry":true}', defaults()).dry).toBe(true);
    expect(restore('{"dry":"yes"}', defaults()).dry).toBe(false);
  });

  test("no standing water, spray or thunder, even at peak rain or on the last stretch", () => {
    const stream = new Emissions(4096);
    const chassis = new Object3D();
    const storm = strikeClock();
    for (const dry of [false, true, false]) {
      const r = newRun("expert", false, STOCK, dry);
      r.elapsed = 10;
      Object.assign(r.car, { s: PUDDLES[0].s, x: PUDDLES[0].x, speed: 42 });
      step(r, idle);
      expect(r.water).toBe(dry ? 0 : 1);
      if (dry) expect(r.grip).toBeCloseTo(1, 4);
      else expect(r.grip).toBeLessThan(0.4);
      stream.reset();
      stream.collect(r, chassis, false, false, true);
      r.elapsed += 0.04;
      stream.collect(r, chassis, false, false, true);
      expect(stream.count).toBe(dry ? 0 : 2);
      r.car.s = 1844;
      expect(storm(r).index).toBe(dry ? -1 : 1);
      expect(conditions(10, r.car.s, dry).rain).toBe(dry ? 0 : 1);
    }
  });

  test("the gold driver gets the same dry asphalt as the player", () => {
    const move = (dry: boolean) => {
      const r = newDuel("expert", false, STOCK, dry);
      Object.assign(r.police[0], { s: PUDDLES[0].s, x: PUDDLES[0].x, speed: 42 });
      driveRival(r, STEP);
      return r.police[0].speed;
    };
    expect(move(true)).toBeGreaterThan(move(false));
  });

  test("seeking a dry crash clip retains the recorded driving conditions", () => {
    const run = newRush("arcade", true, STOCK, true);
    const drive = brawler({ fight: true, react: 12 });
    const tape = replayTape(run);
    while (run.status === "running") {
      const input = drive(run);
      step(run, input);
      tape.record(run, input);
    }
    expect(tape.clips.length).toBeGreaterThan(0);
    const clip = tape.open(tape.best());
    const end = clip.seek(clip.duration);
    expect(end.takedown?.dry).toBe(true);
    const stopped = JSON.stringify(end);
    expect(clip.seek(0).water).toBe(0);
    expect(JSON.stringify(clip.seek(clip.duration))).toBe(stopped);
  });
});
