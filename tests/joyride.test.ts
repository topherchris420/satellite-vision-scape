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
import { VIEWS, nextView, weatherAt, displayBudget } from "../src/game/joyride/presentation";
import { LIMIT, STEP, newRun, step } from "../src/game/joyride/simulation";

const idle: JoyrideInput = {
  throttle: false,
  brake: false,
  steer: 0,
  boost: false,
  handbrake: false,
};

function frames(run: JoyrideState, count: number, controls: Partial<JoyrideInput> = {}) {
  const input = { ...idle, ...controls };
  // Replay the original 60 Hz input tapes at the same wall-clock durations.
  for (let i = 0; i < Math.round(count / (60 * STEP)); i++) step(run, input);
}

function expectFrozen(run: JoyrideState) {
  const final = structuredClone(run);
  frames(run, 60, { throttle: true, steer: 1, boost: true });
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
    expect(run.driftPoints).toBeGreaterThan(0);
    expect(run.score).toBeCloseTo(7500 + 500 * smashes.size + bonus + run.driftPoints, 8);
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
    frames(run, 120, { boost: true });
    expect(run.boosting).toBe(true);
    expect(run.car.speed).toBeGreaterThan(40);
    expect(run.stars).toBeGreaterThan(2);
    expect(active()).toBeGreaterThan(2);
    frames(run, 90, { boost: true });
    expect(run.nitro).toBe(0);
    expect(run.boosting).toBe(false);
    frames(run, 30);
    expect(run.nitro).toBeGreaterThan(0);
    step(run, { ...idle, boost: true });
    expect(run.boosting).toBe(false);
  });

  test("a powered slide earns a combo and refills nitro, a straight handbrake does neither", () => {
    const slide = (steer: number) => {
      const run = newRun();
      Object.assign(run.car, { s: 80, speed: 47 });
      run.nitro = 10;
      frames(run, 36, { throttle: true, steer, handbrake: true, boost: true });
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
    frames(drift, 24);
    expect(drift.combo).toBe(0);
  });

  test("a short jump lands without a bonus and hits the roadblock", () => {
    const run = newRun();
    const ramp = RAMPS[0];
    Object.assign(run.car, { s: ramp.s - ramp.length - 0.1, speed: 15 });
    frames(run, 300);
    expect(run.lastLanding).toBeGreaterThan(0);
    expect(run.lastCrash).toBeGreaterThan(run.lastLanding);
    expect(run.roadblocks.some((u) => !u.active)).toBe(true);
    expect(run.jumps).toBe(0);
    expect(run.score).toBe(0);
  });

  test("a stopped car gets busted near police, but times out when alone", () => {
    const pinned = newRun();
    frames(pinned, 300, { brake: true });
    expect(pinned.status).toBe("busted");
    expect(pinned.capture).toBe(1);
    expectFrozen(pinned);
    const alone = newRun();
    alone.heat = 0;
    frames(alone, LIMIT * 60, { brake: true });
    expect(alone.status).toBe("timeout");
    expect(alone.elapsed).toBeCloseTo(LIMIT);
    expect(alone.police.some((u) => u.active)).toBe(false);
    expectFrozen(alone);
  });
});

describe("Joyride storm drive", () => {
  test("speed and steering load break rear grip without a handbrake, countersteering catches it", () => {
    expect(STEP).toBe(1 / 120);
    for (const steer of [-1, 1]) {
      const run = newRun();
      run.heat = 0;
      run.car.speed = 41;
      frames(run, 9, { steer, throttle: true });
      expect(run.drifting).toBe(false);
      expect(run.driftPoints).toBe(0);
      frames(run, 17, { steer, throttle: true });
      expect(run.drifting).toBe(true);
      expect(steer * run.driftAngle).toBeGreaterThan(0.16);
      expect(run.score).toBeGreaterThan(0);
      expect(run.driftPoints).toBe(run.score);
      const amount = run.driftPoints;
      frames(run, 10, { steer: -steer });
      expect(run.lastCrash).toBe(-1);
      expect(run.drifting).toBe(false);
      expect(run.driftAngle).toBeCloseTo(0);
      expect(run.driftPoints).toBe(amount);
      const slow = newRun();
      frames(slow, 28, { steer, throttle: true });
      expect(slow.driftPoints).toBe(0);
      expect(slow.driftAngle).toBe(0);
    }
  });
  test("braking wins over boost and throttle, with progressive nose dive and no reverse", () => {
    const run = newRun();
    run.heat = 0;
    frames(run, 90, { throttle: true });
    const peak = run.car.speed;
    expect(run.car.pitch).toBeGreaterThan(0);
    const brake = { throttle: true, brake: true, boost: true };
    frames(run, 12, brake);
    expect(run.boosting).toBe(false);
    expect(run.car.speed).toBeLessThan(peak);
    expect(run.car.pitch).toBeLessThan(0);
    frames(run, 100, brake);
    expect(run.car.speed).toBe(0);
    expect(run.car.pitch).toBe(0);
  });
  test("steering in flight cannot earn a slide or supply traction", () => {
    const run = newRun();
    Object.assign(run.car, { y: 4, speed: 39 });
    run.airtime = STEP;
    frames(run, 30, { steer: 1, throttle: true, boost: true, handbrake: true });
    expect(run.driftPoints).toBe(0);
    expect(run.car.speed).toBe(39);
    expect(run.lateral).toBe(0);
    expect(run.boosting).toBe(false);
  });
  test("the four views wrap, and showers ease while daylight falls", () => {
    let i = 0;
    for (const camera of ["Chase", "Hood", "Cockpit", "Wide"]) {
      expect(VIEWS[i]).toBe(camera);
      i = nextView(i);
    }
    expect(i).toBe(0);
    expect(weatherAt(10).rain).toBeCloseTo(1);
    expect(weatherAt(0).rain).toBeCloseTo(weatherAt(20).rain);
    expect(weatherAt(10).mist).toBeGreaterThan(weatherAt(20).mist);
    expect(weatherAt(60).night).toBeGreaterThan(weatherAt(0).night);
    for (let t = 0; t <= LIMIT; t++) {
      const w = weatherAt(t);
      expect(w.rain).toBeGreaterThan(0);
      expect(w.night).toBeLessThanOrEqual(1);
      expect(weatherAt(t)).toEqual(w);
    }
  });
  test("FPS uses real time, scales pixels down and recovers within budget", () => {
    const budget = displayBudget(1000000);
    for (let i = 0; i < 24; i++) budget.sample(1 / 24);
    expect(budget.fps).toBeCloseTo(24);
    const lower = budget.pixels;
    expect(lower).toBeLessThan(1000000);
    budget.reset();
    expect(budget.fps).toBe(0);
    for (let i = 0; i < 210; i++) budget.sample(1 / 60);
    expect(budget.pixels).toBeGreaterThan(lower);
    expect(budget.pixels).toBeLessThanOrEqual(1000000);
    for (let i = 0; i < 40; i++) budget.sample(0.5);
    expect(budget.fps).toBeCloseTo(2);
    expect(budget.pixels).toBe(185000);
  });
});
