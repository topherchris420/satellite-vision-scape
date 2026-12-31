import { describe, expect, test } from "bun:test";
import { mulberry32 } from "@/lib/freeroam/rng";
import { RAMPS } from "../src/game/joyride/course";
import { dailyGrid, dayOf, improveDaily, parseDaily, type Daily } from "../src/game/joyride/daily";
import { filmGrid, FILM_GHOST, FILM_GRID } from "../src/game/joyride/filmRace";
import { STOCK } from "../src/game/joyride/garage";
import { applyGrid } from "../src/game/joyride/grid";
import { borrowed, counts } from "../src/game/joyride/records";
import { defaults } from "../src/game/joyride/settings";
import { newDuel, newRun, newRush } from "../src/game/joyride/simulation";
import { layOut, TRAFFIC } from "../src/game/joyride/traffic";
import { drive, rammer } from "./joyride-helpers";

const days = (count: number, from = "2027-01-01") =>
  Array.from({ length: count }, (_, i) => dayOf(new Date(Date.parse(from) + i * 86400000)));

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

  test("only a car built to something you do not have is borrowed", () => {
    const own = { ...STOCK, engine: 1 };
    expect(borrowed(newRun("arcade", true, { ...STOCK, engine: 2 }), own)).toBe(true);
    expect(borrowed(newRun("arcade", true, { ...own }), own)).toBe(false);
    expect(borrowed(newRun("arcade", true, STOCK, false, 41), own)).toBe(false);
    expect(borrowed(newRun("arcade", true), own)).toBe(false);
  });
});

describe("the daily run", () => {
  test("changes at midnight UTC, wherever you are", () => {
    expect(dayOf(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12-31");
    expect(dayOf(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01-01");
    expect(dayOf(new Date("2027-01-01T09:00:00+10:00"))).toBe("2026-12-31");
  });

  test("is the same for everyone and different every day", () => {
    const grids = days(60).map(dailyGrid);
    expect(days(60).map(dailyGrid)).toEqual(grids);
    expect(new Set(grids.map((g) => g.seed)).size).toBe(60);
    for (const g of grids) {
      expect(g).toMatchObject({ kind: "daily", mode: "arcade", build: STOCK, ghost: null });
      expect(g.seed).not.toBe(TRAFFIC);
    }
    expect(new Set(grids.map((g) => g.event))).toEqual(new Set(["takedown", "rush", "duel"]));
    expect(new Set(grids.map((g) => g.dry)).size).toBe(2);
    expect(new Set(grids.map((g) => g.helicopter)).size).toBe(2);
  });

  // Run the same fortnight, with a separate result and time budget per grid.
  for (const day of days(14)) {
    test(`can escape the ${dailyGrid(day).event} on ${day}`, () => {
      const start = { takedown: newRun, rush: newRush, duel: newDuel, pursuit: newRun };
      const g = dailyGrid(day);
      const won = [8, 12, 16, 20, 10, 14, 6, 18, 24].some((react) => {
        const run = start[g.event](g.mode, g.helicopter, g.build!, g.dry, g.seed);
        return drive(run, rammer({ react, fight: true })).status === "escaped";
      });
      expect(won).toBe(true);
    }, 60000);
  }
});

describe("the daily record", () => {
  const today = "2027-01-02";
  const escape = (elapsed: number, score: number) =>
    Object.assign(newRush("arcade", true, STOCK, false, 5), {
      status: "escaped",
      elapsed,
      score,
    });
  const kept: Daily = { day: today, time: 25, score: 9000, ghost: FILM_GHOST };

  test("keeps the best time, the best score and the ghost of the best time", () => {
    const first = improveDaily(parseDaily(null, today), today, escape(25, 9000.7), FILM_GHOST);
    expect(first).toEqual(kept);
    const slower = { ...FILM_GHOST, time: 30 };
    expect(improveDaily(kept, today, escape(30, 12000), slower)).toEqual({ ...kept, score: 12000 });
    const faster = { ...FILM_GHOST, time: 20 };
    expect(improveDaily(kept, today, escape(20, 100), faster)).toEqual({
      ...kept,
      time: 20,
      ghost: faster,
    });
    const lost = Object.assign(escape(12, 99999), { status: "wrecked" });
    expect(improveDaily(kept, today, lost, faster)).toEqual(kept);
  });

  test("a run that ends after midnight counts for the day it started", () => {
    const tomorrow = "2027-01-03";
    expect(parseDaily(JSON.stringify(kept), tomorrow)).toEqual({
      day: tomorrow,
      time: 0,
      score: 0,
      ghost: null,
    });
    // Started today, stored under today, even if yesterday's page is still open.
    expect(improveDaily(kept, tomorrow, escape(40, 10), FILM_GHOST)).toMatchObject({
      day: tomorrow,
      time: 40,
      score: 10,
    });
    // A late finish never replaces a newer day.
    const newer = { ...kept, day: tomorrow };
    expect(improveDaily(newer, today, escape(20, 10), FILM_GHOST)).toBe(newer);
  });

  test("damaged or edited storage is the same as none", () => {
    const none = { day: today, time: 0, score: 0, ghost: null };
    for (const raw of [null, "", "{", "null", "[]", '"x"', "7", '{"day":5}'])
      expect(parseDaily(raw, today)).toEqual(none);
    const odd = { day: today, time: "fast", score: -4, ghost: { data: 3 } };
    expect(parseDaily(JSON.stringify(odd), today)).toEqual(none);
    expect(parseDaily(JSON.stringify(kept), today)).toEqual(kept);
  });
});
