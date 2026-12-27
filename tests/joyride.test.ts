import { describe, expect, test } from "bun:test";
import {
  CURVES,
  LENGTH,
  RAMPS,
  curvature,
  groundHeight,
  heading,
  path,
} from "../src/game/joyride/course";
import type { JoyrideInput, JoyrideState } from "../src/game/joyride/model";
import { LIMIT, STEP, newRun, step } from "../src/game/joyride/simulation";

const idle: JoyrideInput = {
  throttle: false,
  brake: false,
  steer: 0,
  boost: false,
  handbrake: false,
};

function ticks(run: JoyrideState, count: number, controls: Partial<JoyrideInput> = {}) {
  const input = { ...idle, ...controls };
  for (let i = 0; i < count; i++) step(run, input);
}

function expectFrozen(run: JoyrideState) {
  const final = structuredClone(run);
  ticks(run, 60, { throttle: true, steer: 1, boost: true });
  expect(run).toEqual(final);
}

describe("Joyride", () => {
  test("the road keeps its tangent across bends and each ramp climbs to its lip", () => {
    for (const bend of CURVES) {
      for (const s of [bend.start, bend.end]) {
        const tangent = path(s + 0.001)
          .sub(path(s - 0.001))
          .divideScalar(0.002);
        expect(tangent.x).toBeCloseTo(Math.sin(heading(s)), 4);
        expect(tangent.z).toBeCloseTo(-Math.cos(heading(s)), 4);
        expect(path(s, 3).sub(path(s)).dot(tangent)).toBeCloseTo(0, 4);
      }
    }
    for (const { s, x, height, length, width } of RAMPS) {
      expect(groundHeight(s - length / 2, x)).toBeCloseTo(height / 2);
      expect(groundHeight(s, x)).toBeCloseTo(height);
      expect(groundHeight(s, x + width / 2 + 0.01)).toBe(0);
    }
  });

  test("a normal run can clear all three roadblocks, escape and replay exactly", () => {
    const run = newRun();
    const tape: JoyrideInput[] = [];
    // Aim at the next ramp, counter lateral motion and look ahead into bends.
    // Only player controls change the simulation, including during flight.
    while (run.status === "running" && tape.length < LIMIT / STEP) {
      const { s, x, speed } = run.car;
      const turn = curvature(s + 8);
      const goal = RAMPS.find((r) => r.s >= s - 85 && r.s < s + 145)?.x ?? 0;
      const steer = (goal - x) * 0.32 - run.lateral * 0.063 + (turn * speed ** 2) / 80;
      const boost = !turn && (run.boosting || run.nitro > 50);
      const input = {
        ...idle,
        throttle: true,
        steer: Math.abs(steer) > 0.2 ? Math.sign(steer) : 0,
        boost,
      };
      tape.push(input);
      const previousScore = run.score;
      step(run, input);
      if (run.lastClear === run.elapsed) {
        expect(run.lastLanding).toBe(run.elapsed);
        expect(run.car.y).toBe(0);
        expect(run.score - previousScore).toBe(2500);
      }
    }
    expect(run.status).toBe("escaped");
    expect(run.elapsed).toBeLessThan(LIMIT);
    expect(run.car.s).toBe(LENGTH);
    expect(run.jumps).toBe(3);
    expect(run.roadblocks.every((car) => car.active)).toBe(true);
    expect(run.stars).toBe(0);
    const smashes = new Set(run.panels.map((p) => p.hitAt).filter((t) => t >= 0));
    expect(smashes.size).toBe(3);
    const bonus = Math.round((LIMIT - run.elapsed) * 100);
    expect(run.score).toBe(7500 + 500 * smashes.size + bonus);
    const replay = newRun();
    for (const input of tape) step(replay, input);
    expect(replay).toEqual(run);
    expectFrozen(run);
  });

  test("a four-car patrol merging into one lane leaves room for each cruiser", () => {
    const run = newRun();
    run.heat = 5;
    for (const unit of run.police) Object.assign(unit, { active: true, s: -15, x: 0 });
    step(run, idle);
    const positions = run.police
      .filter((p) => p.active)
      .map((p) => p.s)
      .sort((a, b) => a - b);
    expect(positions).toHaveLength(4);
    for (let i = 1; i < positions.length; i++)
      expect(positions[i] - positions[i - 1]).toBeGreaterThan(4.9);
  });

  test("boost drains the tank, attracts reinforcements and recharges on release", () => {
    const run = newRun();
    const active = () => run.police.filter((unit) => unit.active).length;
    expect(active()).toBe(2);
    ticks(run, 120, { boost: true });
    expect(run.boosting).toBe(true);
    expect(run.car.speed).toBeGreaterThan(40);
    expect(run.stars).toBeGreaterThan(2);
    expect(active()).toBeGreaterThan(2);
    ticks(run, 90, { boost: true });
    expect(run.nitro).toBe(0);
    expect(run.boosting).toBe(false);
    ticks(run, 30);
    expect(run.nitro).toBeGreaterThan(0);
    step(run, { ...idle, boost: true });
    expect(run.boosting).toBe(false);
  });

  test("a powered slide earns a combo and refills nitro, a straight handbrake does neither", () => {
    const slide = (steer: number) => {
      const run = newRun();
      Object.assign(run.car, { s: 80, speed: 47 });
      run.nitro = 10;
      ticks(run, 36, { throttle: true, steer, handbrake: true, boost: true });
      return run;
    };
    const straight = slide(0);
    expect(straight.drifting).toBe(false);
    expect(straight.score).toBe(0);
    const drift = slide(0.62);
    expect(drift.drifting).toBe(true);
    expect(drift.boosting).toBe(false);
    expect(drift.nitro).toBeGreaterThan(straight.nitro);
    expect(drift.combo).toBe(2);
    expect(drift.score).toBeGreaterThan(drift.longestDrift * 9);
    ticks(drift, 24);
    expect(drift.combo).toBe(0);
  });

  test("a short jump lands without a bonus and hits the roadblock", () => {
    const run = newRun();
    const ramp = RAMPS[0];
    Object.assign(run.car, { s: ramp.s - ramp.length - 0.1, speed: 15 });
    ticks(run, 300);
    expect(run.lastLanding).toBeGreaterThan(0);
    expect(run.lastCrash).toBeGreaterThan(run.lastLanding);
    expect(run.roadblocks.some((u) => !u.active)).toBe(true);
    expect(run.jumps).toBe(0);
    expect(run.score).toBe(0);
  });

  test("a stopped car gets busted near police, but times out when alone", () => {
    const pinned = newRun();
    ticks(pinned, 300, { brake: true });
    expect(pinned.status).toBe("busted");
    expect(pinned.capture).toBe(1);
    expectFrozen(pinned);
    const alone = newRun();
    alone.heat = 0;
    ticks(alone, LIMIT / STEP, { brake: true });
    expect(alone.status).toBe("timeout");
    expect(alone.elapsed).toBeCloseTo(LIMIT);
    expect(alone.police.some((u) => u.active)).toBe(false);
    expectFrozen(alone);
  });
});
