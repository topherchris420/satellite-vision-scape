import { describe, expect, test } from "bun:test";
import { Quaternion, Vector3 } from "three";
import { collide } from "../src/game/joyride/collision";
import type { Lump } from "../src/game/joyride/debris";
import { STOCK } from "../src/game/joyride/garage";
import { newRun, STEP } from "../src/game/joyride/simulation";
import { launch, pile, roll } from "../src/game/joyride/wreck";
import { mulberry32 } from "../src/lib/freeroam/rng";

function box(x: number, y: number, z: number, speed = 0): Lump {
  return {
    p: new Vector3(x, y, z),
    v: new Vector3(0, 0, speed),
    turn: new Quaternion(),
    half: new Vector3(1, 0.8, 2.3),
    spin: new Vector3(),
    still: 0,
    s: 0,
    anchor: new Vector3(),
    rest: false,
  };
}
const kinetic = (car: Lump, mass: number) => {
  const { x, y, z } = car.spin.clone().applyQuaternion(car.turn.clone().invert());
  const h = car.half;
  return (
    (mass / 2) *
    (car.v.lengthSq() +
      (x * x * (h.y ** 2 + h.z ** 2) +
        y * y * (h.x ** 2 + h.z ** 2) +
        z * z * (h.x ** 2 + h.y ** 2)) /
        3)
  );
};
const momentum = (a: Lump, b: Lump) => a.v.clone().multiplyScalar(1650).addScaledVector(b.v, 8200);

describe("three-dimensional wreck collisions", () => {
  test("overlapping road projections do not count across air or the gap between two tilted faces", () => {
    expect(collide(box(0, 3, 0), 1650, box(0, 0, 0), 8200)).toBeNull();
    const a = box(0, 0, 0),
      b = box(2.1, 0, -2.1);
    a.turn.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 4);
    b.turn.copy(a.turn);
    expect(collide(a, 1650, b, 8200)).toBeNull();
  });

  test("a roof landing pushes down, a glancing blow spins and a centred shunt hardly twists", () => {
    const top = box(0, 1.59, 0),
      low = box(0, 0, 0);
    top.v.y = -14;
    collide(top, 1650, low, 8200);
    expect(low.v.y).toBeLessThan(-1);
    expect(top.v.y).toBeGreaterThan(low.v.y);
    const car = box(0, 0, 0, 35),
      truck = box(0, 0, 4.5);
    truck.rest = true;
    collide(car, 1650, truck, 8200);
    expect(truck.rest).toBe(false);
    expect(car.spin.length()).toBeLessThan(0.1);
    expect(truck.v.z).toBeLessThan(10);
    expect(truck.v.z).toBeGreaterThan(6);
    const corner = box(0, 0, 0, 35);
    collide(corner, 1650, box(1.7, 0, 4.5), 8200);
    expect(Math.abs(corner.spin.y)).toBeGreaterThan(3);
  });

  test("arbitrary axes conserve linear momentum and the reported loss includes spin and friction", () => {
    const rand = mulberry32(275);
    const rnd = () => rand() * 2 - 1;
    const axis = () => new Vector3(rnd(), rnd(), rnd()).normalize();
    let hits = 0;
    for (let i = 0; i < 1000; i++) {
      const a = box(0, 0, 0),
        b = box(0, 0, 0);
      b.p.copy(axis()).multiplyScalar(1.55 + rand() * 2);
      for (const body of [a, b]) {
        body.turn.setFromAxisAngle(axis(), Math.PI * rnd());
        body.v.copy(axis()).multiplyScalar(rand() * 45);
        body.spin.copy(axis()).multiplyScalar(rand() * 8);
      }
      const initial = momentum(a, b);
      const energy = () => kinetic(a, 1650) + kinetic(b, 8200);
      const before = energy();
      const hit = collide(a, 1650, b, 8200);
      if (!hit) continue;
      if (hit.impulse) hits++;
      expect(momentum(a, b).distanceTo(initial)).toBeLessThan(1e-7);
      expect(energy()).toBeLessThanOrEqual(before + 1e-6);
      expect(hit.energy).toBeCloseTo(before - energy(), 5);
      expect(Number.isFinite(hit.at.length())).toBe(true);
    }
    expect(hits).toBeGreaterThan(200);
  });

  test("a convoy passes on the original finite credit and comes to rest without farming hits", () => {
    const r = newRun("arcade", false, STOCK),
      game = r.takedown!;
    r.car.s = 500;
    const cars = Array.from({ length: 6 }, (_, i) =>
      launch(
        r,
        "cruiser",
        { ...r.car, s: 510 + i * 6.1 },
        { along: i ? 0 : 65, up: 0, across: 0, yaw: 0, pitch: 0, roll: 0 },
        { credit: i ? 0 : 3.2 },
      ),
    );
    for (let i = 0; i < 1800; i++) {
      r.elapsed += STEP;
      roll(r, STEP);
      pile(r);
    }
    expect(game.biggestHit).toBeGreaterThan(400000);
    expect(cars[3].credit).toBe(3.2);
    expect(game.collisions).toBeGreaterThanOrEqual(3);
    expect(game.collisions).toBeLessThan(14);
    expect(game.bangs.filter((b) => b.pair)).toHaveLength(game.collisions);
    expect(cars.every((w) => w.body.rest)).toBe(true);
  });
});
