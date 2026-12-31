import { transmission } from "../src/game/joyride/drivetrain";
import { describe, expect, test } from "bun:test";
import { prompt } from "../src/components/joyride/instruments";
import { GRIND_GRACE, grindWear } from "../src/game/joyride/contacts";
import { corridor } from "../src/game/joyride/course";
import { STOCK } from "../src/game/joyride/garage";
import { crashOut } from "../src/game/joyride/pileup";
import { ramReady, RAM_COST } from "../src/game/joyride/ram";
import { newRun, step, STEP } from "../src/game/joyride/simulation";
import { combine, padReader } from "../src/game/joyride/gamepad";
import { BRAWLER, fight, idle } from "./joyride-helpers";

const gas = { ...idle, throttle: true };

function openRoad() {
  const r = newRun("arcade", false, STOCK);
  r.car.speed = 42;
  r.transmission = transmission(r.car.speed);
  r.car.s = 520;
  const game = r.takedown!;
  game.met = game.road.length;
  for (const unit of game.units) unit.back = Infinity;
  for (const u of r.police) u.active = false;
  return { r, game };
}

describe("Takedown rails", () => {
  test("a glance costs little, sustained pressure scrubs speed, steering away releases the car", () => {
    for (const side of [-1, 1]) {
      const { r, game } = openRoad();
      r.car.s = 370;
      r.car.x = side * 6.5;
      const push = { ...gas, steer: side };
      for (let i = 0; i < 12; i++) step(r, push);
      expect(r.scraping).toBe(true);
      expect(r.car.speed).toBeGreaterThan(41);
      for (let i = 0; i < 68; i++) step(r, push);
      expect(r.car.speed).toBeLessThan(32);
      expect(r.car.speed).toBeGreaterThan(24);
      expect(game.crashes).toBe(0);
      for (let i = 0; i < 42; i++) step(r, { ...gas, steer: -side });
      expect(game.railTime).toBe(0);
      expect(side * r.car.x).toBeLessThan(6.4);
      expect(r.scraping).toBe(false);
    }
  });

  test("a car pinned flush between shoves gets only one rail grace period", () => {
    for (const side of [-1, 1]) {
      const { r, game } = openRoad();
      r.car.x = side * 6.5;
      step(r, gas);
      expect(r.scraping).toBe(false);
      expect(r.damage).toBe(0);

      // A cruiser pushes every other tick. In between, the rail has stopped
      // lateral motion but the car has never moved away from it.
      const ticks = Math.ceil(GRIND_GRACE / STEP) + 12;
      for (let i = 0; i < ticks; i++) {
        if (i % 2 === 0) r.lateral = side * 0.6;
        const before = game.abrasion;
        step(r, gas);
        expect(r.car.x).toBe(side * 6.5);
        expect(r.scraping).toBe(true);
        expect(game.abrasion).toBeGreaterThan(before);
      }
      expect(game.railTime).toBeCloseTo((ticks - 1) * STEP, 8);
      expect(game.railTime).toBeGreaterThan(GRIND_GRACE);
      expect(prompt(r)[2]).toBe("Rail damage");
      const worn = game.abrasion;
      step(r, { ...gas, steer: -side });
      expect(r.scraping).toBe(false);
      expect(game.railTime).toBe(0);
      expect(game.abrasion).toBe(worn);
    }
  });

  for (const helicopter of [false, true]) {
    test(`holding the accelerator alone cannot win stock Arcade ${helicopter ? "with" : "without"} air support`, () => {
      const r = newRun("arcade", helicopter, STOCK);
      while (r.status === "running") step(r, gas);
      expect(r.status).not.toBe("escaped");
      expect(fight("arcade", BRAWLER, { helicopter }).run.status).toBe("escaped");
    }, 30000);
  }

  for (const mode of ["arcade", "expert"] as const)
    for (const dry of [false, true])
      test(`unsteered rail riding cannot win stock ${mode} in ${dry ? "dry" : "rain"}, even under continuous nitrous`, () => {
        for (const boost of [false, true]) {
          const race = newRun(mode, false, STOCK, dry);
          const input = { ...gas, boost };
          while (race.status === "running") step(race, input);
          expect(race.status).not.toBe("escaped");
        }
      }, 30000);

  test("grinding a rail dissipates energy and armour reduces the wear after a grace period", () => {
    expect(grindWear(28, 28)).toBe(0);
    expect(grindWear(41, 40)).toBeGreaterThan(grindWear(21, 20));
    const rub = (armour: number, shield: number) => {
      const { r, game } = openRoad();
      game.tune.armour = armour;
      game.shield = shield;
      Object.assign(r.car, { s: 370, x: 6.5 });
      const push = { ...gas, steer: 1 };
      for (let i = 0; i < 36; i++) step(r, push);
      expect(game.railTime).toBeLessThan(GRIND_GRACE);
      expect(prompt(r)[2] === "Rail damage").toBe(shield === 0);
      const before = r.damage;
      for (let i = 0; i < 44; i++) step(r, push);
      return { before, after: r.damage };
    };
    const stock = rub(1, 0),
      protectedCar = rub(1, 4),
      plated = rub(0.56, 0);
    expect(stock.before).toEqual(protectedCar.before);
    expect(stock.after).toBeGreaterThan(protectedCar.after + 0.1);
    expect(plated.after).toBeLessThan(stock.after * 0.62);
  });

  test("the divider's two faces warn in opposite directions", () => {
    const { r, game } = openRoad();
    r.elapsed = 8;
    r.car.s = 1450;
    r.scraping = true;
    game.railTime = 0.25;
    r.car.x = corridor(r.car.s, 0)[1];
    expect(prompt(r)[0]).toBe("STEER LEFT");
    r.car.x = corridor(r.car.s, 14)[0];
    expect(prompt(r)[0]).toBe("STEER RIGHT");
    r.scraping = false;
    expect(prompt(r)[2]).not.toBe("Rail damage");
  });
});

describe("side ram", () => {
  test("the opening move can be read and countered for 1.5×; the same input in pursuit is inert", () => {
    const r = newRun("arcade", true, STOCK);
    const classic = newRun(),
      untouched = newRun();
    for (let i = 0; i < 230; i++) {
      const side = r.police[0].tell >= 0.58 ? -1 : 0;
      const input = { ...gas, ram: side };
      step(r, input);
      step(classic, input);
      step(untouched, gas);
    }
    expect(classic).toEqual(untouched);
    const game = r.takedown!;
    expect(game.log[0]).toMatchObject({ how: "counter", points: 1500, chain: 1 });
    expect(game.cash).toBe(225);
    expect(r.nitro).toBe(100);
    expect(game.crashes).toBe(0);
  });
  test("a miss spends one charge, moves across a lane, never homes in and requires a new press", () => {
    const { r, game } = openRoad();
    const held = { ...gas, ram: 1 };
    step(r, held);
    expect(r.nitro).toBeCloseTo(100 - RAM_COST + 1.85 / 120);
    expect(r.car.x).toBeLessThan(0.1);
    const fired = game.ram.fired;
    for (let i = 0; i < 160; i++) step(r, held);
    expect(game.ram.fired).toBe(fired);
    expect(game.log).toHaveLength(0);
    expect(r.car.x).toBeGreaterThan(3);
    expect(r.car.x).toBeLessThan(5);
    expect(ramReady(r)).toBe(true);
    step(r, gas);
    step(r, { ...gas, ram: -1 });
    expect(game.ram.fired).toBe(r.elapsed);
  });
  test("a quarter panel hit sends the nose around, symmetrically on both sides", () => {
    for (const side of [-1, 1]) {
      const { r, game } = openRoad();
      Object.assign(r.police[0], { s: 523, x: side * 3, speed: 42, active: true });
      for (let i = 0; i < 32 && game.log.length === 0; i++) step(r, { ...gas, ram: side });
      expect(game.log[0].how).toBe("spin");
      expect(game.wrecks[0].body.spin.y * side).toBeGreaterThan(5);
      expect(game.wrecks[0].across * side).toBeGreaterThan(3);
    }
  });
  test("there's no midair thrust on a jump, or free ram from a standing start or empty tank", () => {
    for (const changes of [{ airtime: 0.2 }, { nitro: 5 }, { ramp: 1 }, { load: 0 }]) {
      const { r } = openRoad();
      Object.assign(r, changes);
      expect(ramReady(r)).toBe(false);
    }
    expect(ramReady(newRun("arcade", false, STOCK))).toBe(false);
  });
  test("the last shot in a wreck can be steered once, with no carry-over from the previous press", () => {
    const { r, game } = openRoad();
    step(r, { ...gas, ram: 1 });
    crashOut(r, "traffic", { across: 0 }, 1, 1);
    for (let i = 0; i < 20; i++) step(r, { ...gas, ram: 1 });
    expect(game.ram.kicks).toBe(0);
    const before = game.crash!.wreck.across;
    step(r, { ...gas, ram: -1 });
    expect(game.crash!.wreck.across).toBeLessThan(before - 8);
    expect(ramReady(r)).toBe(false);
    for (let i = 0; i < 20; i++) step(r, { ...gas, ram: i % 2 ? -1 : 1 });
    expect(game.ram.kicks).toBe(1);
  });

  test("holding slow motion on recovery keeps the tank until a new press", () => {
    const { r, game } = openRoad();
    crashOut(r, "traffic", { across: 0 }, 1, 1);
    const slow = { ...gas, boost: true };
    while (game.crash && r.status === "running") step(r, slow);
    expect(r.status).toBe("running");
    expect(game.releaseNitro).toBe(true);
    const fuel = r.nitro;
    for (let i = 0; i < 18; i++) step(r, slow);
    expect(prompt(r)[0]).toBe("RELEASE NITRO");
    expect(r.nitro).toBe(fuel);
    expect(r.boosting).toBe(false);
    step(r, gas);
    expect(game.releaseNitro).toBe(false);
    step(r, slow);
    expect(r.boosting).toBe(true);
    expect(r.nitro).toBeLessThan(fuel);
  });
  test("a stunned cruiser can be sent through a van", () => {
    const { r, game } = openRoad();
    r.car.x = -4;
    const u = r.police[0];
    Object.assign(u, { s: 530, x: 0, speed: 42, active: true, recovery: 0.8, lateral: 9 });
    game.units[0].shoved = r.elapsed;
    game.civilians.push({
      ...u,
      id: 101,
      kind: "van",
      lane: 2.2,
      x: 2.2,
      s: 532,
      tint: 2,
      cruise: 17,
      speed: 17,
      lateral: 0,
      passed: false,
    });
    for (let i = 0; i < 12; i++) step(r, gas);
    expect(game.log.map((e) => e.how)).toEqual(["traffic"]);
    expect(game.wrecks.map((w) => w.kind)).toEqual(["cruiser", "van"]);
    expect(game.civilians.length).toBe(0);
  });
  test("the right stick has its own dead zone and leaves steering intact", () => {
    const pad = padReader();
    for (const v of [-1, 0, 0.23, 1]) {
      const frame = pad.read({
        connected: true,
        mapping: "standard",
        axes: [1, 0, v, 0],
        buttons: [],
      });
      expect(combine(gas, frame.input)).toMatchObject({
        steer: 1,
        ram: Math.abs(v) < 0.63 ? 0 : v,
      });
    }
  });
});
