import { beforeAll, describe, expect, test } from "bun:test";
import {
  closest,
  newBook,
  onOffer,
  parseBook,
  progress,
  settle,
  swap,
  tally,
  type Book,
  type ContractId,
} from "../src/game/joyride/contracts";
import { STOCK } from "../src/game/joyride/garage";
import type { How, JoyrideState } from "../src/game/joyride/model";
import { newDuel, newRun, newRush } from "../src/game/joyride/simulation";
import { drive, rammer } from "./joyride-helpers";

const falls = (run: JoyrideState, ...hows: (How | [How, number])[]) => {
  hows.forEach((h, i) => {
    const [how, t] = Array.isArray(h) ? h : [h, i];
    run.takedown!.log.push({ t, how, chain: 1, points: 0, wreck: 0, bonus: 0 });
  });
  return run;
};
const ended = (run: JoyrideState, status: JoyrideState["status"], more = {}) =>
  Object.assign(run, { status, ...more });
const lost = () => ended(newRun("arcade", true, STOCK), "wrecked");
const won = () => ended(newRun("arcade", true, STOCK), "escaped", { elapsed: 60 });

/** A book with this contract on offer, at this level. */
const holding = (id: ContractId, level = 0): Book => {
  const book = newBook();
  book.level[id] = level;
  book.queue = [id, ...book.queue.filter((other) => other !== id)];
  return book;
};
const have = (id: ContractId, run: JoyrideState, level = 0) =>
  progress(onOffer(holding(id, level))[0], run);

describe("contracts", () => {
  test("three are on offer, and the first three need no special event", () => {
    expect(onOffer(newBook()).map((o) => [o.id, o.need, o.pay])).toEqual([
      ["rail", 2, 200],
      ["near", 4, 200],
      ["jumps", 1, 200],
    ]);
  });

  test("a pile-up counts for nothing", () => {
    const book = newBook();
    const before = lost();
    const after = falls(lost(), ...new Array<How>(40).fill("pileup"));
    for (const id of book.queue)
      for (const level of [0, 1, 2])
        expect([id, have(id, after, level)]).toEqual([id, have(id, before, level)]);
    // Nor does it carry a chain or make a kind, though it does not break a chain either.
    const mixed = falls(
      lost(),
      ["rail", 1],
      ["pileup", 5],
      ["slam", 8],
      ["pileup", 15],
      ["spin", 17],
    );
    expect(have("chain", mixed).have).toBe(2);
    expect(have("kinds", mixed).have).toBe(3);
  });

  test("moves count in a run you lose, and an escape has to be one", () => {
    const run = falls(lost(), "rail", "rail", "counter", "revenge");
    Object.assign(run.takedown!, { nearMisses: 9, oncoming: 455.8 });
    Object.assign(run, { jumps: 2, longestDrift: 31.7 });
    expect(have("rail", run)).toEqual({ have: 2, share: 1 });
    expect(have("near", run)).toEqual({ have: 9, share: 1 });
    expect(have("near", run, 2)).toEqual({ have: 9, share: 0.75 });
    expect(have("oncoming", run)).toEqual({ have: 455, share: 1 });
    expect(have("drift", run, 1)).toEqual({ have: 31, share: 31 / 40 });
    expect(have("jumps", run).share).toBe(1);
    for (const id of ["clean", "rush", "duel", "fast", "pursuit"] as const)
      expect([id, have(id, run)]).toEqual([id, { have: null, share: 0 }]);
  });

  test("escapes are judged in the event they name", () => {
    const run = won();
    expect(have("fast", run)).toEqual({ have: 60, share: 1 });
    expect(have("fast", run, 1).share).toBeCloseTo(0.9, 6);
    expect(have("clean", run, 2)).toEqual({ have: 0, share: 1 });
    run.takedown!.crashes = 3;
    expect(have("clean", run).share).toBeCloseTo(2 / 3, 6);
    expect(have("rush", run).have).toBeNull();
    expect(have("duel", run).have).toBeNull();

    const rush = ended(newRush("arcade", true), "escaped", { elapsed: 10 });
    expect(have("rush", rush).have).toBeCloseTo(8, 6);
    expect(have("fast", rush).have).toBeNull();

    const duel = ended(newDuel("arcade", false), "escaped");
    duel.police[0].s = 2400;
    duel.car.s = 2475;
    expect(have("duel", duel, 1)).toEqual({ have: 75, share: 1 });

    const chase = ended(newRun(), "escaped", { dodges: 3, breaks: 1 });
    expect(have("pursuit", chase, 1)).toEqual({ have: 4, share: 1 });
    expect(have("clean", chase).have).toBeNull();
  });

  test("one is paid once, then waits at the back with a harder target", () => {
    const run = falls(lost(), "rail", "rail", "rail", "rail", "spin");
    const first = settle(newBook(), run);
    expect(first.done.map((o) => o.id)).toEqual(["rail"]);
    expect(first.paid).toBe(200);
    expect(first.book.runs).toBe(1);
    expect(first.book.level.rail).toBe(1);
    expect(first.book.queue.at(-1)).toBe("rail");
    // Spin was only revealed by this run, so the spin in it does not count.
    expect(onOffer(first.book).map((o) => o.id)).toEqual(["near", "jumps", "spin"]);
    expect(settle(first.book, run).done.map((o) => o.id)).toEqual(["spin"]);
  });

  test("the third level is the last", () => {
    const run = falls(lost(), ...new Array<How>(6).fill("rail"));
    const last = settle(holding("rail", 2), run);
    expect(last.paid).toBe(800);
    expect(last.book.level.rail).toBe(3);
    expect(last.book.queue).not.toContain("rail");
    expect(parseBook(JSON.stringify(last.book))).toEqual(last.book);
    const all = newBook();
    all.queue = [];
    for (const id of Object.keys(all.level) as ContractId[]) all.level[id] = 3;
    expect(onOffer(all)).toEqual([]);
    expect(settle(all, run)).toMatchObject({ done: [], paid: 0 });
  });

  test("an unfinished run settles nothing", () => {
    const run = falls(newRun("arcade", true, STOCK), "rail", "rail");
    const book = newBook();
    expect(settle(book, run)).toEqual({ book, done: [], paid: 0 });
  });

  test("one that does not suit you can be swapped", () => {
    const book = swap(newBook(), "near");
    expect(onOffer(book).map((o) => o.id)).toEqual(["rail", "spin", "jumps"]);
    expect(book.queue.at(-1)).toBe("near");
    expect(new Set(book.queue).size).toBe(newBook().queue.length);
    // Only what is on offer, and only when there is something to put in its place.
    expect(swap(newBook(), "missile")).toEqual(newBook());
    const few: Book = { ...newBook(), queue: ["rail", "near"] };
    expect(swap(few, "rail")).toBe(few);
  });

  test("damaged or edited storage falls back to something sensible", () => {
    for (const raw of [null, "", "{", "null", "[]", "7", '"x"', '{"queue":{}}'])
      expect(parseBook(raw)).toEqual(newBook());
    const odd = parseBook(
      JSON.stringify({
        runs: -4,
        queue: ["missile", "gold", "missile", 7, "rail"],
        level: { rail: 9, near: 1.5, spin: 2, gold: 1 },
      }),
    );
    expect(odd.runs).toBe(0);
    expect(odd.level).toMatchObject({ rail: 3, near: 0, spin: 2 });
    expect(Object.keys(odd.level)).toHaveLength(16);
    expect(odd.queue[0]).toBe("missile");
    expect(odd.queue).not.toContain("rail");
    expect(new Set(odd.queue).size).toBe(15);
    expect(odd.queue).toHaveLength(15);
  });

  test("the next goal is the one you came closest to", () => {
    const run = falls(lost(), "rail");
    run.takedown!.nearMisses = 3;
    const offers = onOffer(newBook());
    expect(closest(offers, run)!.id).toBe("near");
    run.takedown!.nearMisses = 4;
    expect(closest(offers, run)!.id).toBe("rail");
    expect(closest([], run)).toBeNull();
    // With nothing begun, the first is as good as any.
    expect(closest(offers, lost())!.id).toBe("rail");
  });

  test("progress reads as numbers", () => {
    const says = (id: ContractId, run: JoyrideState, level = 0) =>
      tally(onOffer(holding(id, level))[0], run);
    const run = won();
    Object.assign(run.takedown!, { oncoming: 1040.6, crashes: 1 });
    expect(says("rail", falls(run, "rail"))).toBe("1 of 2");
    expect(says("oncoming", run, 2)).toBe("1,040 of 1,200 m");
    expect(says("fast", run)).toBe("60.0 s");
    expect(says("clean", run)).toBe("1 crash");
    expect(says("rush", run)).toBe("");
    const rush = ended(newRush("arcade", true), "escaped", { elapsed: 10 });
    expect(says("rush", rush, 1)).toBe("8.0 of 9 s");
  });

  describe("ten runs with the stock car", () => {
    // Same driver and traffic give an identical finish. Simulate each
    // distinct race separately, then settle in the original order.
    const reactions = [20, 18, 16, 20, 18, 16, 14, 12, 14, 12];
    const finishes = new Map<number, JoyrideState>();
    for (const react of new Set(reactions)) {
      beforeAll(() => {
        finishes.set(react, drive(newRun("arcade", true, STOCK), rammer({ react, fight: true })));
      });
    }

    test("a player of middling skill finishes some contracts within ten runs", () => {
      let book = newBook(),
        paid = 0;
      for (const react of reactions) {
        const result = settle(book, finishes.get(react)!);
        book = result.book;
        paid += result.paid;
      }
      expect(paid).toBeGreaterThanOrEqual(600);
      // And is nowhere near done with them.
      expect(Object.values(book.level).filter((l) => l === 3).length).toBeLessThan(4);
    });
  });
});
