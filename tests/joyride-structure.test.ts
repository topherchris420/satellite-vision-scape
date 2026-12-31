import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { rollBelt, freeBelt } from "../src/game/joyride/tyreBelt";
import { transmit } from "../src/game/joyride/contactPatch";
import { hit } from "../src/game/joyride/contacts";
import { settleDriver } from "../src/game/joyride/drivenFrame";
import { STOCK } from "../src/game/joyride/garage";
import { measurements } from "../src/game/joyride/inspectMetrics";
import type { Wreck, WreckKind } from "../src/game/joyride/model";
import { crashOut } from "../src/game/joyride/pileup";
import { suspend } from "../src/game/joyride/ride";
import { newRun, STEP } from "../src/game/joyride/simulation";
import { compress, DOORS, newFrame, ROOF, SHELL, stress } from "../src/game/joyride/structure";
import { CARS, launch, pile, roll } from "../src/game/joyride/wreck";

function fixture() {
  const r = newRun("arcade", false, STOCK, true);
  r.car.s = 540;
  r.elapsed = 3;
  const g = r.takedown!;
  function car(
    kind: WreckKind,
    along = 0,
    s = 540,
    x = 0,
    y = 0,
    up = 0,
    roll = 0,
    across = 0,
    yaw = 0,
  ) {
    return launch(
      r,
      kind,
      { ...r.car, s, x, y, roll, yaw, speed: along },
      { along, across, up, roll: 0, yaw: 0, pitch: 0 },
    );
  }
  function advance(ticks: number, inspect?: () => void) {
    for (let i = 0; i < ticks; i++) {
      r.elapsed += STEP;
      roll(r, STEP);
      if (g.wrecks.length > 1) pile(r);
      inspect?.();
    }
  }
  return { r, g, car, advance };
}

/** Independent sums over particles. The fitted body is not the oracle. */
function totals(...vehicles: Wreck[]) {
  let energy = 0,
    mass = 0;
  const p = new Vector3(),
    v = new Vector3(),
    linear = new Vector3(),
    angular = new Vector3();
  const torque = new Vector3();
  for (const {
    frame: { net },
  } of vehicles)
    for (let i = 0; i < net.count; i++) {
      const m = net.mass[i];
      p.fromArray(net.x, i * 3);
      v.fromArray(net.v, i * 3);
      linear.addScaledVector(v, m);
      angular.addScaledVector(torque.crossVectors(p, v), m);
      energy += 0.5 * m * v.lengthSq();
      mass += m;
    }
  return { energy, mass, linear, angular };
}

describe("structural crash dynamics", () => {
  test("all bodies carry their specified mass and have independent, deformable uprights", () => {
    for (const kind of Object.keys(CARS) as WreckKind[]) {
      const f = newFrame(kind),
        sibling = newFrame(kind);
      const { net } = f;
      expect(net.mass.reduce((a, b) => a + b)).toBeCloseTo(CARS[kind].mass, 8);
      expect(net.length0.every((l) => l > 0.01)).toBe(true);
      expect(net.count).toBe(SHELL + 10 * f.wheels.length);
      expect(f.wheels.length).toBe(2 * CARS[kind].axles.length);
      for (const w of f.wheels) {
        expect(w.upright.reduce((n, i) => n + net.mass[i], 0)).toBeCloseTo(w.unsprung, 8);
        expect(w.arch.length).toBeGreaterThan(0);
        expect(new Set(w.links).size).toBe(w.links.length);
      }
      net.broken[0] = 1;
      f.wheels[0].radial[2] = 0.012;
      expect(sibling.net.broken[0]).toBe(0);
      expect(sibling.wheels[0].radial[2]).toBe(0);
    }
  });

  test("local panel pressure has a finite work budget and adds no bulk linear or angular impulse", () => {
    const { car } = fixture();
    const w = car("mustang", 21, 540, -1, 0.2);
    const before = totals(w);
    stress(w.frame, w.body, { x: 0.54, y: -0.13, z: 2.22 }, 86000);
    compress(w.frame, STEP / 6);
    const after = totals(w);
    expect(after.linear.distanceTo(before.linear)).toBeLessThan(1e-7);
    expect(after.angular.distanceTo(before.angular)).toBeLessThan(1e-5);
    expect(after.energy - before.energy).toBeWithin(1000, 86000);
  });

  test("the first crush pulse conserves both momenta and accounts for its exact energy loss", () => {
    const { r, car, g } = fixture();
    const a = car("mustang", 39);
    const b = car("sedan", 0, 544.43, 0.66);
    pile(r);
    expect(g.patches).toHaveLength(1);
    const coupling = g.patches[0];
    const before = totals(a, b);
    expect(transmit(coupling, a.frame, b.frame, STEP / 6)).toBe(true);
    const after = totals(a, b);
    expect(after.linear.distanceTo(before.linear)).toBeLessThan(1e-6);
    expect(after.angular.distanceTo(before.angular)).toBeLessThan(1e-4);
    expect(coupling.work).toBeGreaterThan(0);
    expect(before.energy - after.energy).toBeCloseTo(coupling.work, 4);
    expect(coupling.impulse).toBeLessThan((39 * CARS.mustang.mass) / 2);
  });

  test("a high-speed head-on compresses both cars across multiple ticks without a vertical launch", () => {
    const { car, advance, g } = fixture();
    const a = car("mustang", 34),
      b = car("sedan", -18, 544.64, 0, 0, 0, 0, 0, Math.PI);
    const start = 0.5 * (1650 * 34 ** 2 + 1350 * 18 ** 2);
    let rise = 0,
      nearest = 10,
      peak = 0,
      initial = 0;
    advance(70, () => {
      if (!initial && g.patches.length) initial = a.along;
      nearest = Math.min(nearest, b.body.s - a.body.s);
      rise = Math.max(rise, ...[a, b].map((w) => w.body.p.y - w.reach.y));
      peak = Math.max(peak, totals(a, b).energy);
    });
    expect(initial).toBeGreaterThan(29);
    expect(nearest).toBeWithin(2, 4);
    expect(peak).toBeLessThanOrEqual(start);
    expect(rise).toBeLessThan(0.4);
    expect(g.patches).toHaveLength(0);
    expect(g.collisions).toBe(1);
    for (const w of [a, b]) expect(w.frame.net.crushed).toBeGreaterThan(40000);
  });

  test("a narrow quarter-panel overlap catches the bumper crossed between two ticks", () => {
    const { car, advance, g } = fixture();
    car("mustang", 46);
    car("sedan", 0, 544.56, 1.71);
    advance(5);
    expect(g.collisions).toBe(1);
    expect(g.wrecks[1].frame.net.crushed).toBeGreaterThan(1000);
  });

  test("a drop compresses the tyre and the strut separately, a severe one bends both permanently", () => {
    function drop(speed: number) {
      const { car, advance } = fixture();
      const w = car("mustang", 0, 540, 0, 0, -speed);
      let stroke = 0,
        squash = 0,
        steer = 0;
      const tyre = w.frame.wheels[0];
      advance(135, () => {
        stroke = Math.max(stroke, tyre.stroke);
        squash = Math.max(squash, tyre.compression);
        steer = Math.max(steer, Math.abs(tyre.toe));
      });
      return { stroke, squash, steer, tyre };
    }
    const bump = drop(2),
      hard = drop(15);
    expect(bump.stroke).toBeWithin(0.07, 0.13);
    expect(bump.squash).toBeWithin(0.025, 0.07);
    expect(bump.steer).toBeLessThan(0.045);
    expect(Math.abs(bump.tyre.stroke)).toBeLessThan(0.03);
    expect(bump.tyre.strutSet).toBe(0);
    expect(bump.tyre.pressure).toBe(1);
    expect(hard.tyre.pressure).toBe(0);
    expect(hard.tyre.strutSet).toBeGreaterThan(0.007);
    expect(Math.max(...hard.tyre.radial)).toBeGreaterThan(0.015);
    expect(hard.tyre.work).toBeGreaterThan(0);
  });

  test("crush is local and progressive, without engine or cabin pass-through", () => {
    const strike = (speed: number, yaw = Math.PI / 2) => {
      const { car, advance } = fixture();
      const w = car("mustang", 0, 540, 0, 0, 0, 0, speed, yaw);
      advance(Math.ceil(120 * (8 / speed + 1)));
      return w.frame;
    };
    const parking = strike(3),
      frontal = strike(15.6),
      offset = strike(15.6, 1.18),
      side = strike(15.6, 0);
    expect(parking.net.crushed).toBeLessThan(100);
    expect(measurements(parking).mm).toBeLessThan(10);
    expect(frontal.net.crushed).toBeWithin(55000, 0.5 * 1650 * 15.6 ** 2);
    const north = (i: number) => frontal.offset[i * 3 + 2];
    expect(-north(30)).toBeWithin(0.35, 0.8);
    expect(Math.abs(north(31) - north(30))).toBeLessThan(0.04);
    expect(Math.abs(north(15))).toBeLessThan(0.02);
    expect(Math.abs(offset.offset[31 * 3 + 2])).toBeGreaterThan(
      2 * Math.abs(offset.offset[30 * 3 + 2]),
    );
    expect(offset.wheels[1].work).toBeGreaterThan(offset.wheels[0].work);
    expect(side.offset[(DOORS + 6) * 3]).toBeGreaterThan(0.075);
    expect(Math.abs(side.offset[16 * 3])).toBeLessThan(0.05);
    const hard = strike(45);
    expect(hard.wheels.slice(2).every((w) => !w.detached)).toBe(true);
    expect(hard.wheels[0].failed).toBeGreaterThan(0);
    for (let i = 0; i < ROOF - 5; i++) {
      const j = i * 3 + 2;
      expect(hard.net.rest[j] + hard.offset[j]).toBeLessThan(
        hard.net.rest[j + 15] + hard.offset[j + 15],
      );
    }
  });

  test("a roof-first impact folds the pillars while the floor retains its shape", () => {
    const { car, advance } = fixture();
    const w = car("mustang", 0, 540, 0, 2 * CARS.mustang.lift + 0.2, -15.6, Math.PI);
    advance(120);
    const { offset } = w.frame;
    expect(-offset[ROOF * 3 + 1]).toBeWithin(0.1, 0.7);
    expect(Math.abs(offset[15 * 3 + 1])).toBeLessThan(0.06);
  });

  test("an unloaded contact patch recovers while the rim keeps its buckle", () => {
    const w = newFrame("mustang").wheels[0];
    const { radius } = CARS.mustang;
    const load = () => {
      w.normalLoad = 4000;
      for (let i = 0; i < 36; i++) rollBelt(w, radius, STEP, -1300);
    };
    load();
    const fresh = w.compression;
    expect(fresh).toBeWithin(0.012, 0.023);
    expect(Math.min(...w.shear)).toBeLessThan(-0.003);
    expect(Math.abs(w.rubber[0])).toBeLessThan(0.0001);
    w.pressure = 0;
    w.radial[8] = 0.032;
    load();
    expect(w.compression).toBeGreaterThan(fresh * 3);
    expect(w.rubber[7]).toBeGreaterThan(0);
    w.normalLoad = 0;
    for (let i = 0; i < 120; i++) freeBelt(w, STEP / 6);
    expect(Math.max(...w.rubber.map(Math.abs))).toBeLessThan(0.0001);
    expect(Math.max(...w.shear.map(Math.abs))).toBeLessThan(0.0001);
    expect(w.radial[8]).toBe(0.032);
    expect(w.pressure).toBe(0);
  });

  test("a pile-up settles under its own weight, then responds to the next incoming vehicle", () => {
    const r = newRun("arcade", false, STOCK),
      g = r.takedown!;
    r.car.s = 500;
    const rolling = (s: number, along: number) =>
      launch(r, "cruiser", { ...r.car, s }, { along, up: 0, across: 0, yaw: 0, pitch: 0, roll: 0 });
    const cars = Array.from({ length: 6 }, (_, i) => rolling(510 + 6.1 * i, i ? 0 : 65));
    const tick = () => {
      r.elapsed += STEP;
      roll(r, STEP);
      pile(r);
    };
    for (let i = 0; i < 12 / STEP; i++) tick();
    expect(g.collisions).toBeGreaterThanOrEqual(5);
    expect(cars.every((w) => w.body.rest)).toBe(true);
    const before = cars[0].body.p.clone(),
      count = g.collisions;
    for (let i = 0; i < 60; i++) tick();
    expect(cars[0].body.p).toEqual(before);
    rolling(cars[0].body.s - 7, 28);
    for (let i = 0; i < 35; i++) tick();
    expect(g.collisions).toBeGreaterThan(count);
    expect(cars[0].body.rest).toBe(false);
    expect(cars[0].body.p.distanceTo(before)).toBeGreaterThan(0.1);
  });

  test("a damaged corner steers, drags and lowers the driven car and transfers intact to the crash", () => {
    const { r, g } = fixture();
    hit(r, "crater", 1, 1, 0.72);
    const f = g.rig!;
    let highest = 0,
      lowest = 0;
    for (let i = 0; i < 120; i++) {
      suspend(r, STEP, () => {});
      settleDriver(r, STEP);
      if (i === 60) highest = lowest = r.ride.hub[1];
      if (i > 60) {
        lowest = Math.min(lowest, r.ride.hub[1]);
        highest = Math.max(highest, r.ride.hub[1]);
      }
    }
    const right = f.wheels[1];
    expect(right.pressure).toBe(0);
    expect(f.wheels[0].pressure).toBe(1);
    expect(f.grip).toBeLessThan(1);
    expect(f.resistance).toBeGreaterThan(0.1);
    expect(Math.abs(f.pull)).toBeGreaterThan(0.1);
    // The damaged corner now rides over a rotating dent instead of
    // dropping by a fixed fraction of its diameter at every angle.
    expect(lowest).toBeLessThan(-0.06);
    expect(highest - lowest).toBeGreaterThan(0.004);
    expect(r.ride.hub[1]).toBeLessThan(r.ride.hub[0] - 0.025);
    expect(measurements(f).wheels[1].mm).toBeGreaterThan(10);
    const shape = f.offset.slice(),
      alloy = right.radial.slice();
    crashOut(r, "traffic", "contact", 1, 1);
    expect(g.rig).toBeNull();
    const after = g.crash!.wreck.frame;
    expect(after).toBe(f);
    expect(after.offset).toEqual(shape);
    expect(after.wheels[1].radial).toEqual(alloy);
    expect(after.mass).toBe(CARS.mustang.mass);
  });
});
