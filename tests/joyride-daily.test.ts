import { describe, expect, test } from "bun:test";
import { mulberry32 } from "@/lib/freeroam/rng";
import { RAMPS } from "../src/game/joyride/course";
import { filmGrid, FILM_GRID } from "../src/game/joyride/filmRace";
import { STOCK } from "../src/game/joyride/garage";
import { applyGrid } from "../src/game/joyride/grid";
import { counts } from "../src/game/joyride/records";
import { defaults } from "../src/game/joyride/settings";
import { newDuel, newRun, newRush } from "../src/game/joyride/simulation";
import { layOut, TRAFFIC } from "../src/game/joyride/traffic";

describe("the traffic seed", () => {
  test("defaults to the road every saved time was set on", () => {
    const road = layOut(mulberry32(0x7a4e));
    expect(TRAFFIC).toBe(0x7a4e);
    for (const start of [newRun, newRush, newDuel]) {
      const run = start("arcade", false, STOCK);
      expect(run.takedown!.seed).toBe(TRAFFIC);
      expect(run.takedown!.road).toEqual(road);
      expect(start("arcade", false, STOCK, false, TRAFFIC)).toEqual(run);
      const other = start("arcade", false, STOCK, false, 41);
      expect(other.takedown!.seed).toBe(41);
      expect(other.takedown!.road).not.toEqual(road);
    }
    // The classic chase has no traffic, so a seed means nothing to it.
    expect(newRun("arcade", false, undefined, false, 41)).toEqual(newRun());
  });

  test("keeps every other road clear of the ramps, landings and roadblocks", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const road = layOut(mulberry32(seed * 7919));
      expect(road.length).toBeGreaterThan(20);
      for (const c of road)
        for (const r of RAMPS)
          expect(c.s > r.s - r.length - 40 && c.s < r.blockade + 20).toBe(false);
    }
  });
});

describe("grids", () => {
  test("override the competition rules and nothing else", () => {
    const mine = { ...defaults(true), event: "duel" as const, sound: false, dry: true };
    const before = { ...mine };
    expect(applyGrid(mine, FILM_GRID)).toEqual(filmGrid(mine));
    expect(applyGrid(mine, { ...FILM_GRID, event: "takedown", mode: "expert", dry: true })).toEqual(
      { ...mine, event: "takedown", mode: "expert", dry: true, helicopter: true, stock: true },
    );
    expect(mine).toEqual(before);
  });

  test("a run counts for your records only if you could have set it up yourself", () => {
    const own = { ...STOCK, engine: 1 };
    const borrowed = { ...STOCK, engine: 3, ram: 3 };
    expect(counts(newRun("arcade", true), own)).toBe(true);
    expect(counts(newRun("arcade", true, STOCK), own)).toBe(true);
    expect(counts(newRun("arcade", true, { ...own }), own)).toBe(true);
    expect(counts(newRun("arcade", true, borrowed), own)).toBe(false);
    expect(counts(newRun("arcade", true, STOCK, false, 41), own)).toBe(false);
  });
});
