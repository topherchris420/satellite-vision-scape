import { describe, expect, test } from "bun:test";
import { prompt } from "../src/components/joyride/instruments";
import { LENGTH, YARD } from "../src/game/joyride/course";
import { STOCK } from "../src/game/joyride/garage";
import { ghostPlayer, ghostRecorder, parseGhost } from "../src/game/joyride/ghost";
import type { How, JoyrideInput } from "../src/game/joyride/model";
import {
  blank,
  boardFor,
  boardOf,
  BOARDS,
  ghostKey,
  improve,
  readBest,
  recordKey,
} from "../src/game/joyride/records";
import { RULES } from "../src/game/joyride/rules";
import { newRun, newRush, step } from "../src/game/joyride/simulation";
import { fell, RUSH_BANK } from "../src/game/joyride/takedown";
import { brawler, BRAWLER, idle } from "./joyride-helpers";

describe("Dome Rush", () => {
  test("earlier Takedown medals survive the new handling, Pursuit keeps its times and ghosts", () => {
    const old = { time: 51.6, score: 12000, medals: ["revenge"] };
    const current = { ...old, time: 48.3 };
    const saved = new Map([
      ["pine-gap.joyride.record.v2.takedown.tuned.arcade.air", JSON.stringify(old)],
      ["pine-gap.joyride.record.v2.arcade", JSON.stringify({ ...old, medals: ["clear"] })],
    ]);
    const read = (key: string) => saved.get(key) ?? null;
    const on = boardFor("arcade", true, "takedown", true);
    expect(readBest(on, read)).toEqual({ ...blank(), medals: ["revenge"] });
    expect(readBest("rush.tuned.arcade.air", read)).toEqual(blank());
    expect(readBest("arcade", read)).toEqual({ ...old, medals: ["clear"] });
    expect(ghostKey("arcade")).toBe("pine-gap.joyride.ghost.v1.arcade");
    expect(ghostKey(on)).not.toBe("pine-gap.joyride.ghost.v1." + on);
    saved.set(recordKey(on), JSON.stringify(current));
    expect(readBest(on, read)).toEqual(current);
    expect(new Set(BOARDS.map(ghostKey)).size).toBe(BOARDS.length);
    expect(new Set(BOARDS.map(recordKey)).size).toBe(BOARDS.length);
  });

  test("the roll-in starts on clear road with a live pack and a fresh clock", () => {
    const r = newRush("arcade", true);
    const game = r.takedown!;
    expect(r.car.s).toBe(YARD.start);
    expect(LENGTH - r.car.s).toBe(1130);
    expect(r.car.speed * 3.6).toBe(144);
    expect(r.heli!.s - r.car.s).toBe(96);
    expect(r.limit).toBe(RULES.arcade.rush);
    expect(r.elapsed).toBe(0);
    expect(prompt(r)[0]).toBe("DOME RUSH");
    expect(game.civilians.length).toBeGreaterThan(0);
    expect(game.civilians.every((c) => c.s >= r.car.s + 55 && Number.isFinite(c.pitch))).toBe(true);
    const units = r.police.filter((c) => c.active);
    expect(units.length).toBe(3);
    for (const c of units) {
      expect(Math.abs(c.s - r.car.s)).toBeLessThan(10);
      expect(Math.abs(c.x) > 2 || Math.abs(c.s - r.car.s) > 5).toBe(true);
      expect(c.tell).toBe(0);
    }
  });

  test("only credited hits extend the clock, up to the bank limit", () => {
    const r = newRush("expert");
    const game = r.takedown!;
    const hit = (how: How | null) => {
      r.police[0].active = true;
      fell(r, 0, how, { along: 39, across: 8, up: 6, roll: 4, pitch: 2, yaw: 0 });
    };
    hit(null);
    expect(game.log.length).toBe(0);
    expect(r.limit).toBe(RULES.expert.rush);
    hit("counter");
    expect(prompt(r)[2]).toContain("+4 s");
    hit("pileup");
    hit("pileup");
    expect(game.log.at(-1)!.bonus).toBe(0);
    hit("slam");
    expect(r.limit).toBe(RULES.expert.rush + 8);
    for (let k = 0; k < 8; k++) hit("revenge");
    expect(r.limit).toBe(RULES.expert.rush + RUSH_BANK);
    expect(game.log.at(-1)!.bonus).toBe(0);
    expect(prompt(r)[2]).not.toContain("+0 s");
    expect(game.log.reduce((sum, e) => sum + e.bonus!, 0)).toBe(RUSH_BANK);
    const full = newRun("expert", true, STOCK);
    fell(full, 0, "counter", { along: 39, across: 8, up: 6, roll: 4, pitch: 2, yaw: 0 });
    expect(full.limit).toBe(RULES.expert.takedown);
  });

  test("each air, tune and driving choice has its own board, apart from the original twelve", () => {
    const boards = new Set<string>();
    for (const mode of ["arcade", "expert"] as const)
      for (const air of [true, false])
        for (const tuned of [true, false]) {
          const run = newRush(mode, air, { ...STOCK, engine: +tuned });
          const key = boardOf(run);
          expect(key).toBe(boardFor(mode, air, "rush", tuned));
          expect(BOARDS.slice(12)).toContain(key);
          expect(BOARDS.slice(0, 12)).not.toContain(key);
          boards.add(key);
        }
    expect(boards.size).toBe(8);
  });

  test("a played sprint records its own starting line and repeats with the same inputs", () => {
    const drive = brawler(BRAWLER);
    const run = newRush();
    const tape: JoyrideInput[] = [];
    const recording = ghostRecorder(run.mode);
    recording.record(run);
    while (run.status === "running") {
      const move = { ...drive(run) };
      if (!tape.length) move.ram = -1;
      tape.push(move);
      step(run, move);
      recording.record(run);
    }
    expect(run.status).toBe("escaped");
    expect(run.takedown!.log.length).toBeGreaterThan(1);
    expect(improve(blank(), run).record.time).toBe(run.elapsed);
    const saved = parseGhost(JSON.stringify(recording.finish(run)), run.mode);
    const ghost = ghostPlayer(saved!);
    expect(ghost.pose(0).s).toBe(YARD.start);
    expect(ghost.gap(YARD.start, 0)).toBe(0);
    const replay = newRush();
    for (const move of tape) step(replay, move);
    expect(replay.status).toBe(run.status);
    expect(replay.score).toBe(run.score);
    expect(replay.takedown!.log).toEqual(run.takedown!.log);
  });

  test("sliding into a flanker only earns a rail hit when steering or ramming into it", () => {
    const gas = { ...idle, throttle: true };
    const slide = (steer: number, ram = 0) => {
      const run = newRush();
      // Already moving left, a centimetre from the cruiser. Release the controls after contact.
      run.car.x = run.police[0].x + 1.95;
      run.lateral = -6;
      step(run, { ...gas, steer, ram });
      expect(run.impacts).toHaveLength(1);
      for (let i = 0; i < 60; i++) step(run, gas);
      return run.takedown!.log.map(({ how, bonus }) => [how, bonus]);
    };
    expect(slide(0)).toEqual([]);
    expect(slide(1)).toEqual([]);
    expect(slide(-1)).toEqual([["rail", 3]]);
    expect(slide(0, -1)).toEqual([["rail", 3]]);
  });

  for (const dry of [false, true])
    test(`holding gas with or without nitrous cannot ride pile-up bonuses to the finish in ${dry ? "dry" : "rain"}`, () => {
      for (const helicopter of [false, true])
        for (const boost of [false, true]) {
          const run = newRush("arcade", helicopter, STOCK, dry);
          while (run.status === "running")
            step(run, { throttle: true, boost, handbrake: false, brake: false, steer: 0 });
          expect(run.status).not.toBe("escaped");
        }
    }, 30000);
});
