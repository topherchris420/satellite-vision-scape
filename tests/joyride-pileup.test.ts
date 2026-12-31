import { describe, expect, test } from "bun:test";
import { combat } from "../src/game/joyride/combat";
import { STOCK } from "../src/game/joyride/garage";
import type { CivilianKind } from "../src/game/joyride/model";
import { newRun, STEP } from "../src/game/joyride/simulation";
import { CARS, launch } from "../src/game/joyride/wreck";

function approach(kind: CivilianKind, speed: number, traffic: number, height = 0) {
  const run = newRun("arcade", false, STOCK);
  const game = run.takedown!;
  run.car.s = 527;
  run.car.x = -6;
  run.elapsed = 5;
  run.heat = run.stars = 0;
  for (const unit of run.police) unit.active = false;
  game.met = game.road.length;
  const s = 560;
  const wreck = launch(
    run,
    "cruiser",
    { ...run.car, s, x: 0, y: height },
    { along: speed, across: 0, up: 0, roll: 0, yaw: 0, pitch: 0 },
    { credit: 5.7 },
  );
  wreck.body.rest = !speed;
  const car = {
    ...game.road[0],
    s: s + CARS.cruiser.half.z + CARS[kind].half.z + 0.2,
    x: 0,
    lane: 0,
    kind,
    speed: traffic,
    cruise: Math.abs(traffic),
    yaw: traffic < 0 ? Math.PI : 0,
  };
  game.civilians.push(car);
  for (let i = 0; i < 20; i++) {
    run.elapsed += STEP;
    combat(run, run.car.s, run.heat, STEP);
  }
  return { run, game, car, wreck };
}

describe("a tumbling vehicle meets moving traffic", () => {
  test("at the same height a roof clears the saloon and strikes the truck", () => {
    const low = approach("sedan", 69, -18, 1.7);
    expect(low.game.civilians).toHaveLength(1);
    expect(low.game.collisions).toBe(0);
    const high = approach("truck", 69, -18, 1.7);
    expect(high.game.civilians).toHaveLength(0);
    expect(high.game.wrecks[1].kind).toBe("truck");
    expect(high.game.collisions).toBe(1);
    expect(high.game.bangs.filter((b) => b.pair)).toHaveLength(1);
    expect(high.game.biggestHit).toBeGreaterThan(1e6);
    expect(high.game.wrecks[1].credit).toBe(5.7);
    expect(high.wreck.along).toBeLessThan(0);
  });

  test("a slower tap leaves the truck upright without a new burst every step", () => {
    const { game, wreck, car } = approach("truck", 22, 16);
    expect(game.civilians[0]).toBe(car);
    expect(wreck.along).toBeLessThan(20);
    expect(car.speed).toBeGreaterThan(14);
    expect(game.bangs.length).toBeLessThan(2);
  });

  test("a stopped wreck can be hit, and transfers only its remaining credit", () => {
    const { game, wreck } = approach("van", 0, -20);
    expect(wreck.body.rest).toBe(false);
    expect(wreck.along).toBeLessThan(-5);
    expect(game.wrecks[1].credit).toBe(wreck.credit);
    expect(game.log).toHaveLength(0);
  });

  test("bumper height changes pitch and greater payload reduces speed transfer", () => {
    const light = approach("sedan", 50, 0).game.wrecks[1];
    const heavy = approach("truck", 50, 0).game.wrecks[1];
    expect(heavy.along).toBeLessThan(light.along * 0.5);
    // The cruiser presses the lower sedan down, but can get under the truck.
    expect(Math.abs(light.body.v.y)).toBeLessThan(0.1);
    expect(heavy.body.v.y).toBeWithin(0, 1);
  });
});
