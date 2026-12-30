import { describe, expect, test } from "bun:test";
import { KINDS, mixed, newLook, plateText, SHOP } from "../src/game/joyride/catalog";
import {
  buy,
  DIAL_KEYS,
  MOST,
  newGarage,
  parseGarage,
  PARTS,
  price,
  PRICES,
  REACH,
  STOCK,
  tune,
  tuned,
  type Garage,
} from "../src/game/joyride/garage";
import { newRun, step } from "../src/game/joyride/simulation";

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

  test("a look is bought once, then changing back to it is free", () => {
    let g = buy(rich(600), { kind: "paint", id: "red" });
    expect([g.look.paint, g.cash]).toEqual(["red", 100]);
    g = buy(g, { kind: "paint", id: "white" });
    g = buy(g, { kind: "paint", id: "red" });
    expect([g.look.paint, g.cash]).toEqual(["red", 100]);
    expect(buy(g, { kind: "wheel", id: "mesh" })).toBe(g);
    expect(buy(g, { kind: "neon", id: "off" }).look.neon).toBe("off");
  });

  test("the same colour is a separate purchase for the body, the stripes and the rims", () => {
    const g = buy(rich(5000), { kind: "paint", id: "red" });
    expect(price(g, { kind: "accent", id: "red" })).toBeGreaterThan(0);
    expect(price(g, { kind: "rim", id: "red" })).toBeGreaterThan(0);
  });

  test("everything in the shop can be told apart, and the car comes with one of each", () => {
    const look = newLook();
    for (const kind of KINDS) {
      const ids = SHOP[kind].map((e) => e.id as string);
      expect(new Set(ids).size).toBe(ids.length);
      expect(new Set(SHOP[kind].map((e) => e.name)).size).toBe(ids.length);
      const worn = SHOP[kind].find((e) => e.id === look[kind])!;
      expect([kind, worn.price]).toEqual([kind, 0]);
    }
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

  test("an adjustment always costs something for what it gives", () => {
    const good = { throttle: 1, nitro: 1, top: 1, burn: -1, charge: 1, grip: 1 };
    for (const dial of DIAL_KEYS)
      for (const way of [-REACH, REACH]) {
        const from = tune(STOCK),
          to = tune({ ...STOCK, [dial]: way });
        const change = (Object.keys(good) as (keyof typeof good)[]).map(
          (key) => (to[key] - from[key]) * good[key],
        );
        expect([dial, way, Math.max(...change) > 0]).toEqual([dial, way, true]);
        expect([dial, way, Math.min(...change) < 0]).toEqual([dial, way, true]);
      }
  });

  test("the adjustments reach the road", () => {
    const flat = (gearing: number, seconds: number) => {
      const run = newRun("arcade", false, { ...STOCK, gearing });
      const pedals = { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false };
      for (let i = 0; i < seconds * 120; i++) step(run, pedals);
      return run.car.speed;
    };
    expect(flat(-REACH, 1.5)).toBeGreaterThan(flat(REACH, 1.5) + 0.5);
  });

  test("parts and adjustments move you to the other board. Looks do not", () => {
    expect(tuned(STOCK)).toBe(false);
    expect(tuned(buy(rich(9999), { kind: "spoiler", id: "wing" }).build)).toBe(false);
    expect(tuned(buy(rich(9999), { kind: "part", part: "armour" }).build)).toBe(true);
    expect(tuned({ ...STOCK, balance: -1 })).toBe(true);
  });

  test("a mixed colour is always one the paint can show", () => {
    for (let hue = 0; hue < 360; hue += 30)
      for (const s of [0, 50, 100])
        for (const l of [0, 50, 100])
          for (const c of mixed([hue, s, l])) {
            expect(c).toBeGreaterThanOrEqual(0);
            expect(c).toBeLessThanOrEqual(1);
          }
    expect(plateText("  <b>jöy-ride 99")).toBe("BJYRIDE");
  });

  test("it survives storage, and storage that was edited or damaged", () => {
    let g = buy(rich(9000), { kind: "part", part: "nitro" });
    g = buy(g, { kind: "neon", id: "violet" });
    g = buy(g, { kind: "wheel", id: "turbine" });
    g = {
      ...g,
      build: { ...g.build, gearing: -2 },
      look: {
        ...g.look,
        stance: { drop: 7, camber: 3, poke: 0, size: 4 },
        mix: [12, 90, 40],
        plate: "NITRO 9",
      },
    };
    const back = parseGarage(JSON.stringify(g));
    expect({ ...back, owned: back.owned.sort() }).toEqual({ ...g, owned: [...g.owned].sort() });
    for (const raw of [null, "", "{", "7", "[]", '{"build":null,"owned":"paint:red","look":3}'])
      expect(parseGarage(raw)).toEqual(newGarage());
    const cheat = parseGarage(
      '{"cash":-5,"build":{"engine":99,"ram":1.5,"nitro":"3","armour":-2,"gearing":40},' +
        '"look":{"paint":"red","neon":"gold","wheel":"mesh","stance":{"drop":900,"camber":-4,"size":"x"},"mix":[999,1e9,-3],"plate":"<script>"},' +
        '"owned":["paint:gold","neon:pink","wheel:mesh","paint:white"]}',
    );
    const fresh = newGarage();
    expect(cheat).toEqual({
      cash: 0,
      build: { ...STOCK, engine: 3, gearing: 3 },
      look: {
        ...fresh.look,
        wheel: "mesh",
        stance: { drop: 10, camber: 0, poke: 0, size: 0 },
        mix: [359, 100, 0],
        plate: "SCRIPT",
      },
      owned: ["wheel:mesh", "neon:pink"],
    });
    for (const n of Object.values(tune(cheat.build))) expect(Number.isFinite(n)).toBe(true);
  });
});
