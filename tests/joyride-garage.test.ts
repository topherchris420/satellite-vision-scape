import { describe, expect, test } from "bun:test";
import {
  buy,
  MOST,
  newGarage,
  parseGarage,
  PARTS,
  price,
  PRICES,
  STOCK,
  tune,
  tuned,
  type Garage,
} from "../src/game/joyride/garage";

const rich = (cash: number): Garage => ({ ...newGarage(), cash });

describe("the garage", () => {
  test("a part is paid for once, only when you can afford it, up to three times", () => {
    let g = rich(PRICES[0] - 1);
    expect(buy(g, { kind: "part", part: "ram" })).toBe(g);
    g = buy(rich(PRICES[0] + 7), { kind: "part", part: "ram" });
    expect([g.cash, g.build.ram, g.build.engine]).toEqual([7, 1, 0]);
    g = rich(99999);
    for (let i = 0; i < 6; i++) g = buy(g, { kind: "part", part: "engine" });
    expect(g.build.engine).toBe(MOST);
    expect(g.cash).toBe(99999 - PRICES[0] - PRICES[1] - PRICES[2]);
    expect(price(g, { kind: "part", part: "engine" })).toBeNull();
  });

  test("a colour is bought once, then changing back to it is free", () => {
    let g = buy(rich(600), { kind: "paint", id: "red" });
    expect([g.paint, g.cash]).toEqual(["red", 100]);
    g = buy(g, { kind: "paint", id: "white" });
    g = buy(g, { kind: "paint", id: "red" });
    expect([g.paint, g.cash]).toEqual(["red", 100]);
    expect(buy(g, { kind: "neon", id: "pink" })).toBe(g);
    expect(buy(g, { kind: "neon", id: "off" }).neon).toBe("off");
  });

  test("every level makes its own numbers better, and none worse", () => {
    const good = { throttle: 1, nitro: 1, top: 1, burn: -1, bend: 1, armour: -1, ram: 1 };
    for (const part of PARTS)
      for (let level = 1; level <= MOST; level++) {
        const before = tune({ ...STOCK, [part]: level - 1 }),
          after = tune({ ...STOCK, [part]: level });
        const change = (Object.keys(good) as (keyof typeof good)[]).map(
          (key) => (after[key] - before[key]) * good[key],
        );
        expect(Math.min(...change)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...change)).toBeGreaterThan(0);
      }
  });

  test("parts move you to the other board. Paint and neon do not", () => {
    expect(tuned(STOCK)).toBe(false);
    expect(tuned(buy(rich(9999), { kind: "paint", id: "red" }).build)).toBe(false);
    expect(tuned(buy(rich(9999), { kind: "part", part: "armour" }).build)).toBe(true);
  });

  test("it survives storage, and storage that was edited or damaged", () => {
    let g = buy(rich(5000), { kind: "part", part: "nitro" });
    g = buy(g, { kind: "neon", id: "violet" });
    expect(parseGarage(JSON.stringify(g))).toEqual(g);
    for (const raw of [null, "", "{", "7", "[]", '{"build":null,"owned":"paint:red"}'])
      expect(parseGarage(raw)).toEqual(newGarage());
    const cheat = parseGarage(
      '{"cash":-5,"build":{"engine":99,"ram":1.5,"nitro":"3"},"paint":"red","neon":"gold","owned":["paint:gold","neon:pink"]}',
    );
    expect(cheat).toEqual({
      cash: 0,
      build: { engine: 3, nitro: 0, armour: 0, ram: 0 },
      paint: "white",
      neon: "cyan",
      owned: ["neon:pink"],
    });
    for (const n of Object.values(tune(cheat.build))) expect(Number.isFinite(n)).toBe(true);
  });
});
