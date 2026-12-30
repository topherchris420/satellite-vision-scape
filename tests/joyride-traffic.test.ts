import { describe, expect, test } from "bun:test";
import { mulberry32 } from "@/lib/freeroam/rng";
import { LENGTH, RAMPS } from "../src/game/joyride/course";
import { STOCK } from "../src/game/joyride/garage";
import type { Civilian, JoyrideState } from "../src/game/joyride/model";
import { newRun, STEP } from "../src/game/joyride/simulation";
import { closed, layOut, nerve, SIZE, traffic } from "../src/game/joyride/traffic";
import { launch } from "../src/game/joyride/wreck";

const civilian = (more: Partial<Civilian>): Civilian => ({
  id: 999, kind: "sedan", tint: 0, lane: 0, cruise: 0, lateral: 0, passed: false,
  s: 0, x: 0, y: 0, speed: 0, yaw: 0, pitch: 0, roll: 0, steer: 0, active: true, ...more,
}); // prettier-ignore

/** Drive by at a fixed speed and lane, with nothing but the traffic there. */
function cruise(speed: number, x: number, watch: (r: JoyrideState) => void) {
  const state = newRun("arcade", false, STOCK);
  Object.assign(state.car, { speed, x });
  while (state.car.s < LENGTH - 5) {
    const before = state.car.s;
    state.elapsed += STEP;
    state.car.s += speed * STEP;
    traffic(state, STEP);
    nerve(state, before, STEP);
    watch(state);
  }
  return state;
}

describe("traffic", () => {
  test("the same cars wait in the same places for everyone", () => {
    const road = layOut(mulberry32(0x7a4e));
    expect(layOut(mulberry32(0x7a4e))).toEqual(road);
    expect(newRun("expert", true, STOCK).takedown!.road).toEqual(road);
    expect(road.length).toBeGreaterThan(24);
    expect(road.some((c) => c.speed < 0)).toBe(true);
    expect(new Set(road.map((c) => c.kind)).size).toBe(3);
  });

  test("they keep left, off the ramps, and out of each other", () => {
    let seen = 0;
    cruise(50, 0, (r) => {
      const cars = r.takedown!.civilians;
      for (const c of cars) {
        seen++;
        expect(c.speed * c.x).toBeLessThanOrEqual(0);
        for (const k of RAMPS) {
          const onRamp = c.s > k.s - k.length - 12 && c.s < k.blockade + 3;
          expect(onRamp).toBe(false);
        }
      }
      for (const a of cars)
        for (const b of cars)
          if (a.id < b.id && Math.abs(a.x - b.x) < 1.7)
            expect(Math.abs(a.s - b.s)).toBeGreaterThan(
              SIZE[a.kind].long + SIZE[b.kind].long - 0.5,
            );
    });
    expect(seen).toBeGreaterThan(1000);
  });

  test("a hand's width at speed pays once. A lane away pays nothing", () => {
    for (const [x, times] of [
      [-2.05, 1],
      [-4.6, 0],
      [-1.1, 0],
    ] as const) {
      const state = newRun("arcade", false, STOCK);
      const game = state.takedown!;
      game.met = game.road.length;
      game.civilians = [civilian({ s: 560 })];
      Object.assign(state.car, { s: 540, x, speed: 40 });
      state.nitro = 20;
      for (let i = 0; i < 120; i++) {
        const before = state.car.s;
        state.elapsed += STEP;
        state.car.s += 40 * STEP;
        nerve(state, before, STEP);
      }
      expect(game.nearMisses).toBe(times);
      expect(state.nitro).toBe(times ? 30 : 20);
    }
  });

  test("the wrong side of the road fills the tank, and only at speed", () => {
    for (const [speed, x, pays] of [
      [45, 3, true],
      [45, -3, false],
      [20, 3, false],
      [45, 12, false], // inside the yard, clear of the oncoming lanes
    ] as const) {
      const state = newRun("arcade", false, STOCK);
      Object.assign(state.car, { s: 540, x, speed });
      state.nitro = 0;
      nerve(state, 539.6, STEP);
      expect(state.takedown!.oncoming > 0).toBe(pays);
      expect(state.nitro > 0).toBe(pays);
    }
  });

  test("they stop short of a wreck in their lane", () => {
    const state = newRun("arcade", false, STOCK);
    const game = state.takedown!;
    game.met = game.road.length;
    const c = civilian({ s: 560, x: 2, lane: 2, cruise: 18, speed: 18 });
    game.civilians = [c];
    state.car.s = 520;
    const { body } = launch(
      state,
      "cruiser",
      { ...c, s: 620, speed: 0 },
      { along: 0, across: 0, up: 0, pitch: 0, yaw: 0, roll: 0 },
    );
    for (let i = 0; i < 900; i++) traffic(state, STEP);
    expect(c.speed).toBe(0);
    expect(c.s).toBeGreaterThan(590);
    expect(body.s - c.s).toBeGreaterThan(4.6);
  });

  test("nobody starts where the road is closed", () => {
    for (let seed = 0; seed < 20; seed++)
      for (const c of layOut(mulberry32(seed))) expect(closed(c.s)).toBe(false);
  });
});
