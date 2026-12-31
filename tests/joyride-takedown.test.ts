import { describe, expect, test } from "bun:test";
import { LENGTH, RAMPS, REACH, YARD } from "../src/game/joyride/course";
import { STOCK, type Build } from "../src/game/joyride/garage";
import type { Civilian, JoyrideInput, JoyrideState } from "../src/game/joyride/model";
import { clearSpot, crashOut, SHIELD } from "../src/game/joyride/pileup";
import { RULES } from "../src/game/joyride/rules";
import { newRun, step, STEP } from "../src/game/joyride/simulation";
import { chain, CHAIN_WINDOW, fell } from "../src/game/joyride/takedown";
import { launch } from "../src/game/joyride/wreck";
import { BRAWLER, fight, finish, idle, SKILLED } from "./joyride-helpers";

const gas: JoyrideInput = { ...idle, throttle: true };
const STILL = { along: 0, across: 0, up: 0, pitch: 0, yaw: 0, roll: 0 };

/** An open piece of straight road, no traffic, and only the cruisers a test puts there. */
function scene({ s = 520, x = 0, speed = 45, build = STOCK as Build, stars = 2 } = {}) {
  const state = newRun("arcade", false, build);
  const game = state.takedown!;
  Object.assign(state.car, { s, x, speed });
  state.elapsed = 10;
  state.heat = stars + 0.35;
  state.stars = stars;
  game.met = game.road.length;
  for (const [i, u] of state.police.entries()) {
    u.active = false;
    game.units[i].back = Infinity;
  }
  return { state, game };
}
function put(state: JoyrideState, i: number, more: Partial<JoyrideState["police"][number]>) {
  Object.assign(state.police[i], { s: state.car.s, x: 3, speed: state.car.speed, active: true });
  Object.assign(state.police[i], { lateral: 0, tell: 0, lunge: 0, recovery: 0 }, more);
}
function car(state: JoyrideState, more: Partial<Civilian>) {
  state.takedown!.civilians.push({
    id: 900 + state.takedown!.civilians.length, kind: "sedan", tint: 0, lane: more.x ?? 0,
    cruise: Math.abs(more.speed ?? 0), lateral: 0, passed: false, s: 0, x: 0, y: 0, speed: 0,
    yaw: (more.speed ?? 0) < 0 ? Math.PI : 0, pitch: 0, roll: 0, steer: 0, active: true, ...more,
  }); // prettier-ignore
}
const run = (state: JoyrideState, seconds: number, input = gas, until?: () => boolean) => {
  for (let i = 0; i < seconds / STEP && state.status === "running" && !until?.(); i++)
    step(state, input);
};
const hows = (state: JoyrideState) => state.takedown!.log.map((e) => e.how);

describe("takedowns", () => {
  test("a hard turn into a cruiser puts it in the rail, and fills the tank", () => {
    const { state, game } = scene({ x: 1 });
    put(state, 0, { x: 3.6 });
    state.nitro = 5;
    run(state, 2, { ...gas, steer: 1 }, () => game.log.length > 0);
    expect(hows(state)).toEqual(["rail"]);
    expect(state.nitro).toBeGreaterThan(99);
    expect(game.cash).toBe(150);
    expect(state.police[0].active).toBe(false);
    expect(game.wrecks.map((w) => w.kind)).toEqual(["cruiser"]);
    expect(game.crash).toBeNull();
  });

  test("nitrous into the back of one ends it. A nudge does not", () => {
    const hard = scene({ speed: 62 });
    put(hard.state, 0, { s: 525, x: 0.3, speed: 38 });
    run(hard.state, 1.2, { ...gas, boost: true }, () => hard.game.log.length > 0);
    expect(hows(hard.state)).toEqual(["shunt"]);
    const soft = scene({ speed: 45 });
    put(soft.state, 0, { s: 525, x: 0.3, speed: 43 });
    run(soft.state, 0.6);
    expect(soft.game.log).toHaveLength(0);
    expect(soft.state.police[0].active).toBe(true);
  });

  test("landing on one is a takedown, and you bounce on over it", () => {
    const { state, game } = scene();
    Object.assign(state.car, { y: 3 });
    state.airtime = 1;
    state.vertical = -4;
    put(state, 0, { x: 0.4, s: 521.5 });
    run(state, 1.2, idle, () => game.log.length > 0);
    expect(hows(state)).toEqual(["stomp"]);
    expect(state.vertical).toBeGreaterThan(3);
  });

  test("a loose cruiser takes the next one with it", () => {
    const { state, game } = scene({ x: -4 });
    put(state, 0, { x: -1.8 });
    put(state, 1, { x: 1.4 });
    Object.assign(game.units[0], { hurt: 0.8 });
    run(state, 1.5, { ...gas, steer: 1 }, () => game.log.length > 1);
    expect(game.log.length).toBeGreaterThanOrEqual(2);
    expect(state.takedown!.chain).toBeGreaterThanOrEqual(2);
  });

  test("one sent into traffic, a wreck or a roadblock is yours. One that drove there is not", () => {
    for (const mine of [true, false]) {
      const { state, game } = scene({ x: -5, speed: 40 });
      put(state, 0, { x: 3, s: 545, speed: 45, recovery: 0.9 });
      if (mine) game.units[0].shoved = state.elapsed;
      const w = launch(state, "sedan", { ...state.car, s: 575, x: 3 }, { ...STILL, along: 12 });
      w.credit = 0;
      run(state, 1.4, gas, () => !state.police[0].active);
      expect(state.police[0].active).toBe(false);
      expect(hows(state)).toEqual(mine ? ["pileup"] : []);
    }
    const block = scene({ s: 430, x: -6, speed: 40 });
    put(block.state, 0, { s: 440, x: 0, speed: 45, recovery: 0.9 });
    block.game.units[0].shoved = block.state.elapsed;
    run(block.state, 1.2, gas, () => block.game.log.length > 0);
    expect(hows(block.state)).toEqual(["roadblock"]);
    expect(block.state.roadblocks[0].active).toBe(false);
  });

  test("the missile meant for you counts for the cruiser it finds", () => {
    const { state, game } = scene({ x: -5 });
    put(state, 0, { s: 524, x: 4 });
    const blast = { t: state.elapsed, s: 525, x: 4, direct: false, y: 0 };
    state.blasts.push(blast as unknown as JoyrideState["blasts"][number]);
    step(state, gas);
    expect(hows(state)).toEqual(["missile"]);
    // One blast is one takedown, however long it burns.
    run(state, 0.5);
    expect(game.log).toHaveLength(1);
  });

  test("a chain pays more for each link, then lapses", () => {
    const { state, game } = scene();
    const points = [0, 1, 2].map((i) => {
      put(state, i, {});
      const before = state.score;
      fell(state, i, "slam", STILL);
      return state.score - before;
    });
    expect(points).toEqual([1000, 2000, 3000]);
    expect(chain(state)).toBe(3);
    state.elapsed += CHAIN_WINDOW;
    expect(chain(state)).toBe(0);
    put(state, 3, {});
    fell(state, 3, "slam", STILL);
    expect([game.log.at(-1)!.chain, game.bestChain]).toEqual([1, 3]);
  });

  test("two blows on the same cruiser in one step count once", () => {
    const { state, game } = scene();
    put(state, 0, {});
    expect(fell(state, 0, "slam", STILL)).not.toBeNull();
    expect(fell(state, 0, "rail", STILL)).toBeNull();
    expect([game.log.length, game.wrecks.length, game.cash]).toEqual([1, 1, 150]);
  });

  test("a better ram bar throws them further, and heavy cruisers take more", () => {
    const shove = (build: Build, heavy: boolean) => {
      const { state, game } = scene({ x: -2.6, build });
      put(state, 0, { x: -0.6 });
      game.units[0].heavy = heavy;
      run(state, 1, { ...gas, steer: 0.45 }, () => state.police[0].recovery > 0);
      return state.police[0].lateral;
    };
    const stock = shove(STOCK, false);
    expect(stock).toBeGreaterThan(5);
    expect(shove({ ...STOCK, ram: 3 }, false)).toBeGreaterThan(stock * 1.05);
    expect(shove(STOCK, true)).toBeLessThan(stock * 0.95);
  });
});

describe("the patrol fights back", () => {
  test("one alongside signals, then swings, and the swing can be dodged", () => {
    const { state } = scene();
    put(state, 0, { x: 3 });
    run(state, 2.5, gas, () => state.play === "ram" && state.police[0].tell > 0.6);
    expect(state.play).toBe("ram");
    expect(state.playUnit).toBe(0);
    run(state, 1.5, gas, () => state.impacts.some((i) => i.kind === "cruiser"));
    expect(state.impacts.some((i) => i.kind === "cruiser")).toBe(true);
  });

  test("more of them come at once as the stars rise", () => {
    const most = [1, 3, 5].map((stars) => {
      const state = newRun("arcade", false, STOCK);
      state.takedown!.met = state.takedown!.road.length;
      let count = 0;
      state.car.s = 500;
      for (let i = 0; i < 1400; i++) {
        state.heat = stars + 0.5;
        state.car.s = Math.min(state.car.s, 900);
        step(state, gas);
        count = Math.max(count, state.police.filter((u) => u.active).length);
      }
      return count;
    });
    expect(most[0]).toBeLessThan(most[2]);
    expect(most[2]).toBe(4);
  });

  test("standing still among them is still an arrest", () => {
    const { state } = scene({ speed: 0 });
    put(state, 0, { s: 516, x: 2.4, speed: 0 });
    run(state, 5, { ...idle, brake: true });
    expect(state.status).toBe("busted");
  });
});

describe("your own crash", () => {
  test("head-on with traffic crumples the nose, then puts you back rolling and shielded", () => {
    const { state, game } = scene({ speed: 50 });
    car(state, { s: 560, x: 0.2, speed: -18 });
    run(state, 2, gas, () => game.crash !== null);
    expect(game.crash).not.toBeNull();
    const { damage } = state;
    expect(game.crash!.wreck.initialHit).toBeDefined();
    expect(damage).toBeCloseTo(0.1);
    let high = 0;
    run(state, 5, gas, () => {
      high = Math.max(high, state.car.y);
      return game.crash === null;
    });
    expect(high).toBeLessThan(0.8);
    expect(state.car.speed).toBeGreaterThan(20);
    expect(state.elapsed).toBeLessThan(game.shield);
    expect(game.wrecks.some((w) => w.kind === "mustang")).toBe(false);
    // Damage was counted once, not at every bounce, and half of it is beaten out again.
    expect(state.damage).toBeCloseTo(damage / 2, 9);
    car(state, { s: state.car.s + 15, x: state.car.x, speed: -18 });
    run(state, 0.6);
    expect(game.crash).toBeNull();
    expect(game.crashes).toBe(1);
  });

  test("steering leans the wreck, and hitting a cruiser with it is revenge", () => {
    const land = (steer: number) => {
      const { state, game } = scene({ speed: 50 });
      crashOut(state, "traffic", {}, 0, 1);
      run(state, 1.2, { ...gas, steer }, () => game.crash === null);
      return state.car.x;
    };
    expect(land(1)).toBeGreaterThan(land(-1) + 3);

    const { state, game } = scene({ speed: 50 });
    put(state, 0, { s: 523, x: 3.4, speed: 40 });
    crashOut(state, "traffic", {}, 0, 1);
    run(state, 2.5, { ...gas, steer: 1 }, () => game.log.length > 0);
    expect(hows(state)[0]).toBe("revenge");
    expect(game.cash).toBe(300);
  });

  test("a cruiser driving into an unsteered wreck only earns a pile-up", () => {
    const { state, game } = scene({ speed: 50 });
    put(state, 0, { s: 525, x: 0, speed: 6 });
    crashOut(state, "traffic", {}, 0, 1);
    run(state, 1, gas, () => game.log.length > 0);
    expect(hows(state)[0]).toBe("pileup");
    expect(game.cash).toBe(75);
  });

  test("a roadblock stops you unless you are on nitrous", () => {
    for (const boost of [false, true]) {
      const { state, game } = scene({ s: 430, x: 5.1, speed: 45 });
      state.car.x = 4.4;
      run(state, 1.2, { ...gas, boost }, () => game.crash !== null || state.car.s > 475);
      expect(game.crash !== null).toBe(!boost);
      expect(game.breaches).toBe(boost ? 1 : 0);
      expect(state.roadblocks[0].active || state.roadblocks[1].active).toBe(false);
    }
  });

  test("wherever it ends, you come back on clear road", () => {
    const places = [
      ...RAMPS.flatMap((r) => [r.s - r.length - 5, r.s - 4, r.s + 10, r.blockade]),
      640, 1335, 1900, 2420, YARD.nose + 5, YARD.split + 20, YARD.rejoin - 5, LENGTH - 4,
    ]; // prettier-ignore
    for (const s of places)
      for (const x of [-5, 0, 5]) {
        const { state, game } = scene({ s, x, speed: 40 });
        crashOut(state, "traffic", {}, 1, 1);
        run(state, 6, gas, () => game.crash === null);
        if (state.status === "escaped") continue;
        expect(game.crash).toBeNull();
        const { car: c } = state;
        expect(Math.abs(c.x)).toBeLessThanOrEqual(6.5);
        expect(c.y).toBe(0);
        for (const r of RAMPS)
          expect(c.s > r.s - r.length - 14 && c.s < r.blockade + REACH + 5).toBe(false);
      }
    // And out of the yard, where the trucks are.
    const { state } = scene({ s: YARD.split + 20, x: 13 });
    expect(clearSpot(state, state.car.s).x).toBeLessThan(YARD.divider - YARD.half);
  });

  test("tumbling over the line still counts, once", () => {
    const { state, game } = scene({ s: LENGTH - 40, speed: 60 });
    crashOut(state, "traffic", {}, 0, 1);
    run(state, 4);
    expect(state.status).toBe("escaped");
    const after = { score: state.score, elapsed: state.elapsed, s: state.car.s };
    step(state, gas);
    expect({ score: state.score, elapsed: state.elapsed, s: state.car.s }).toEqual(after);
    expect(game.log).toHaveLength(0);
  });

  test("running out of time in mid-air ends the run there", () => {
    const { state } = scene();
    state.elapsed = state.limit - 0.5;
    crashOut(state, "traffic", {}, 0, 1);
    run(state, 3);
    expect(state.status).toBe("timeout");
    expect(state.elapsed).toBeLessThan(state.limit + 0.02);
  });

  test("the last of the bodywork ends the run, after the crash and not before", () => {
    const { state, game } = scene();
    state.damage = 0.95;
    crashOut(state, "traffic", {}, 0, 1);
    expect(state.damage).toBe(1);
    run(state, 0.8);
    expect(state.status).toBe("running");
    run(state, 5);
    expect(state.status).toBe("wrecked");
    expect(game.crashes).toBe(1);
  });

  test("a shield is a moment, not a habit", () => {
    const { state, game } = scene();
    crashOut(state, "traffic", {}, 0, 1);
    run(state, 5, gas, () => game.crash === null);
    crashOut(state, "traffic", {}, 0, 1);
    expect(game.crash).toBeNull();
    run(state, SHIELD + 0.1);
    crashOut(state, "traffic", {}, 0, 1);
    expect(game.crash).not.toBeNull();
  });
});

describe("a whole run", () => {
  for (const helicopter of [false, true]) {
    const air = helicopter ? "with Air One" : "without Air One";
    test(`the same inputs are the same run ${air}, to the last bolt`, () => {
      const { run: a, tape } = fight("expert", BRAWLER, { helicopter });
      const b = newRun("expert", helicopter, STOCK);
      for (const input of tape) step(b, input);
      expect(b).toEqual(a);
    });

    for (const react of [10, 25])
      test(`reaction time ${react} ${air} leads to a fight on the road`, () => {
        const { run: r } = fight("arcade", { react, fight: true }, { helicopter }, (state) => {
          const { car: c, police } = state;
          expect(Math.abs(c.x)).toBeLessThan(17.5);
          expect(state.nitro).toBeWithin(0, 100.001);
          expect(state.damage).toBeWithin(0, 1.001);
          for (const u of police) if (u.active) expect(Math.abs(u.x)).toBeLessThanOrEqual(6.51);
        });
        expect(r.takedown!.log.length).toBeGreaterThanOrEqual(4);
        expect(r.takedown!.crashes).toBeLessThan(8);
        expect(r.elapsed).toBeLessThanOrEqual(RULES.arcade.takedown + 0.01);
      });
  }

  test("parts help", () => {
    const max = { ...STOCK, engine: 3, nitro: 3, armour: 3, ram: 3 };
    const [stock, best] = [STOCK, max].map((build) => fight("arcade", BRAWLER, { build }).run);
    expect(best.status).toBe("escaped");
    expect(best.damage).toBeLessThan(stock.damage);
    expect(best.elapsed).toBeLessThan(stock.elapsed);
  });

  test("the classic chase knows nothing about any of it", () => {
    const { run: r } = finish("arcade", SKILLED);
    expect(r.takedown).toBeNull();
    expect(r.limit).toBe(72);
  });
});
