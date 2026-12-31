import { engage, transmission } from "../src/game/joyride/drivetrain";
import { expect, test } from "bun:test";
import { RAMPS } from "../src/game/joyride/course";
import { director } from "../src/game/joyride/director";
import { flight } from "../src/game/joyride/flight";
import { crashOut } from "../src/game/joyride/pileup";
import { tapRam } from "../src/game/joyride/ram";
import { newRush, step, STEP } from "../src/game/joyride/simulation";
import { CARS, crease } from "../src/game/joyride/wreck";
import { flexPanels } from "../src/game/joyride/panels";

test("a fast Dome Rush jump clears the barrier and falls under Earth gravity", () => {
  const r = newRush("arcade", true);
  const ramp = RAMPS[2];
  Object.assign(r.car, { speed: 66, s: ramp.s, x: ramp.x });
  r.ramp = 2;
  const distance = STEP * r.car.speed;
  let peak = 0;
  for (let i = 0; i < 300; i++) {
    if (flight(r.car, r, r.car.s - distance, STEP, true)) break;
    if (Math.abs(r.car.s - ramp.blockade) < distance) expect(r.car.y).toBeGreaterThan(2);
    peak = Math.max(peak, r.car.y);
    r.car.s += distance;
  }
  expect(peak).toBeCloseTo(ramp.height + 6.5 ** 2 / (2 * 9.81), 2);
  expect(r.airtime).toBeWithin(1.8, 1.86);
  expect(r.car.y).toBeLessThanOrEqual(0);
});

test("hitting a falling car and kicking sideways cannot restart flight", () => {
  const r = newRush("arcade", true);
  r.elapsed = 5;
  r.airtime = 0.8;
  r.car.y = 3;
  r.vertical = -4;
  r.nitro = 100;
  crashOut(r, "missile", { up: 4 }, 1, 1);
  const crash = r.takedown!.crash!;
  r.elapsed += 0.2;
  tapRam(r, 1);
  expect(crash.kicked).toBe(true);
  expect(crash.wreck.body.v.y).toBe(-4);
  const shots = director();
  for (let i = 0; i < 24; i++)
    shots.pace(r, 1 / 60, { cuts: true, hold: false, reducedMotion: false });
  expect(shots.pace(r, 1 / 60, { cuts: true, hold: false, reducedMotion: false })).toBeGreaterThan(
    0.99,
  );
});

test("nose compression springs back to a permanent set and shortens the collision shape", () => {
  const r = newRush("arcade", true);
  r.elapsed = 5;
  crashOut(r, "traffic", {}, 0, 1);
  const w = r.takedown!.crash!.wreck;
  const stock = CARS.mustang.half.clone();
  let peak = 0;
  for (let i = 0; i < 120; i++) {
    flexPanels(w, stock, STEP);
    peak = Math.max(w.dents[0].depth!, peak);
  }
  const dent = w.dents[0];
  expect(dent.depth!).toBeGreaterThan(0.08);
  expect(peak).toBeGreaterThan(dent.depth! + 0.04);
  expect(w.body.half.z).toBeCloseTo(stock.z - dent.depth! / 2, 5);
  expect(w.body.half.x).toBe(stock.x);
  crease(w, dent, 0.9);
  for (let i = 0; i < 120; i++) flexPanels(w, stock, STEP);
  expect(dent.depth!).toBeGreaterThan(peak);
  expect(CARS.mustang.half).toEqual(stock);
});

test("the rolling start has the correct ratio, then unloads and restores drive", () => {
  const run = newRush("arcade", false);
  const box = run.transmission;
  expect(box.gear).toBe(5);
  expect(box.changes).toBe(0);
  const input = { throttle: true, brake: false, steer: 0, boost: true, handbrake: false };
  run.takedown!.met = run.takedown!.road.length;
  run.takedown!.civilians = [];
  for (const u of run.police) u.active = false;
  for (const u of run.takedown!.units) u.back = Infinity;
  for (let i = 0; i < 240 && !box.changes; i++) step(run, input);
  expect(box.gear).toBe(6);
  const before = box.rpm;
  const pull = run.acceleration;
  expect(box.clutch).toBe(0);
  for (let i = 0; i < 10; i++) step(run, input);
  expect(box.rpm).toBeLessThan(before - 0.06);
  expect(run.acceleration).toBeLessThan(pull - 2);
  const cut = run.acceleration;
  for (let i = 0; i < 24; i++) step(run, input);
  expect(box.clutch).toBe(1);
  expect(run.acceleration).toBeGreaterThan(cut + 2);
  expect(box.changes).toBe(1);
});

test("a downshift blips the throttle, and unloaded wheels cannot command a new gear", () => {
  const box = transmission(45);
  for (let i = 0; i < 40; i++) engage(box, STEP, 30, 0, true, 0);
  expect(box.gear).toBe(5);
  expect(engage(box, STEP, 30, 0, false, 0)).toBe(-1);
  for (let i = 0; i < 8; i++) engage(box, STEP, 30, 0, false, 0);
  expect(box.load).toBeGreaterThan(0.4);
  expect(box.direction).toBe(-1);
  expect(box.changes).toBe(1);
});

test("recovery straightens panels but cannot restore metal lost on a rail", () => {
  const run = newRush("arcade", false);
  const game = run.takedown!;
  game.abrasion = run.damage = 0.3;
  run.elapsed = 5;
  crashOut(run, "traffic", { along: 0 }, 1, 1);
  const damaged = run.damage;
  const idle = { throttle: false, brake: false, steer: 0, boost: false, handbrake: false };
  for (let i = 0; i < 360 && game.crash; i++) step(run, idle);
  expect(game.crash).toBeNull();
  expect(run.damage).toBeCloseTo(0.3 + (damaged - 0.3) / 2);
});
