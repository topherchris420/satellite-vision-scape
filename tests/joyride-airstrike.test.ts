import { describe, expect, test } from "bun:test";
import { prompt, strike } from "../src/components/joyride/instruments";
import { detonate, groundZero, locate, wayOut } from "../src/game/joyride/airstrike";
import { HALF_WIDTH, LENGTH, path, RAMPS, YARD } from "../src/game/joyride/course";
import { addCrater, craterHeight, roadHeight, roadSlope } from "../src/game/joyride/craters";
import type { JoyrideInput, JoyrideState } from "../src/game/joyride/model";
import { defaults, restore } from "../src/game/joyride/settings";
import { newRun, step, STEP } from "../src/game/joyride/simulation";
import { driver, idle, PASSIVE, SKILLED, type Skill } from "./joyride-helpers";

function fly(mode: "arcade" | "expert", skill: Skill, watch?: (r: JoyrideState) => void) {
  const run = newRun(mode, true);
  const drive = driver(skill);
  const tape: JoyrideInput[] = [];
  while (run.status === "running") {
    const input = drive(run);
    tape.push(input);
    step(run, input);
    watch?.(run);
  }
  return { run, tape };
}

/** A lone car on an empty straight, with no patrol and no helicopter to interfere. */
function alone(s = 560, speed = 38) {
  const run = newRun("arcade", true);
  run.heat = 0;
  run.heli!.next = Infinity;
  run.police.forEach((p) => (p.active = false));
  Object.assign(run.car, { s, speed });
  return run;
}

describe("the helicopter", () => {
  test("a point on the ground converts to the road and back, on straights and in bends", () => {
    for (const [s, x] of [
      [40, 0],
      [260, -5],
      [760, 6.4],
      [1790, 3.3],
      [2320, -6],
    ]) {
      const at = locate(path(s, x), s + 9);
      expect(at.s).toBeCloseTo(s, 3);
      expect(at.x).toBeCloseTo(x, 3);
    }
  });

  test("it locks on, fires, and a driver who holds the line is hit", () => {
    let locked = 0,
      launched = 0;
    const { run } = fly("arcade", PASSIVE, (r) => {
      if (r.heli!.tell > 0) locked++;
      launched = Math.max(launched, r.heli!.fired);
    });
    expect(locked).toBeGreaterThan(60);
    expect(launched).toBeGreaterThan(2);
    expect(run.blasts.some((b) => b.direct)).toBe(true);
    expect(run.damage).toBeGreaterThan(0.3);
  });

  test("a driver who reads the marker gets away, in both modes, and the replay is exact", () => {
    for (const mode of ["arcade", "expert"] as const) {
      const { run, tape } = fly(mode, SKILLED);
      expect(run.status).toBe("escaped");
      expect(run.heli!.fired).toBeGreaterThan(3);
      expect(run.evaded).toBeGreaterThan(run.struck);
      expect(run.craters.length).toBeGreaterThan(2);
      const replay = newRun(mode, true);
      for (const input of tape) step(replay, input);
      expect(replay).toEqual(run);
    }
  });

  test("every shot is announced, and the marker stops moving in time to leave it", () => {
    for (const mode of ["arcade", "expert"] as const) {
      const seen = new Map<number, { born: number; committed: number }>();
      let lockStart = -1;
      fly(mode, SKILLED, (r) => {
        if (r.heli!.tell > 0 && lockStart < 0) lockStart = r.elapsed;
        for (const m of r.missiles) {
          const entry = seen.get(m.id);
          if (!entry) {
            // The tone has been sounding for a while before anything leaves the rail.
            expect(r.elapsed - lockStart).toBeGreaterThan(0.6);
            seen.set(m.id, { born: r.elapsed, committed: -1 });
          } else if (m.committed && entry.committed < 0) entry.committed = r.elapsed;
        }
        if (r.heli!.tell === 0 && !r.missiles.length) lockStart = -1;
        for (const b of r.blasts) {
          const entry = seen.get(b.id);
          if (entry && entry.committed > 0 && b.t === r.elapsed)
            expect(b.t - entry.committed).toBeGreaterThan(0.3);
        }
      });
      expect(seen.size).toBeGreaterThan(3);
    }
  });

  test("a missile obeys the ground: it speeds up under thrust and always comes down", () => {
    const { run } = fly("arcade", SKILLED, (r) => {
      for (const m of r.missiles) {
        const speed = Math.hypot(m.v.x, m.v.y, m.v.z);
        expect(speed).toBeLessThan(130);
        expect(m.p.y).toBeGreaterThan(-1);
        expect(r.elapsed - m.born).toBeLessThan(4.1);
      }
    });
    expect(run.blasts.length).toBe(run.heli!.fired - run.missiles.length);
  });

  test("the patrol and the helicopter take turns", () => {
    fly("arcade", { ...SKILLED, read: false }, (r) => {
      if (r.play !== "none" && r.elapsed === r.playStart) {
        expect(r.heli!.tell).toBe(0);
        expect(r.missiles).toHaveLength(0);
      }
    });
  });

  test("no crater ever blocks a ramp, a landing or the works yard", () => {
    for (const skill of [SKILLED, PASSIVE, { ...SKILLED, react: 30 }]) {
      const { run } = fly("expert", skill);
      for (const c of run.craters) {
        for (const r of RAMPS) expect(c.s < r.s - r.length - 40 || c.s > r.blockade + 5).toBe(true);
        expect(c.s < YARD.start || c.s > YARD.end).toBe(true);
        expect(c.s).toBeLessThan(LENGTH);
        expect(Math.abs(c.x)).toBeLessThan(HALF_WIDTH);
      }
    }
  });

  test("the classic course has no helicopter and is unchanged by its existence", () => {
    const run = newRun("arcade");
    expect(run.heli).toBeNull();
    for (let i = 0; i < 1200; i++) step(run, { ...idle, throttle: true });
    expect(run.craters).toEqual([]);
    expect(run.missiles).toEqual([]);
    expect(run.load).toBe(1);
    expect(defaults().helicopter).toBe(true);
    expect(restore('{"helicopter":false}', defaults()).helicopter).toBe(false);
  });
});

describe("a blast", () => {
  test("digs a hole with a raised rim, deeper where two overlap", () => {
    const run = alone();
    addCrater(run, 600, 1, 80);
    const [c] = run.craters;
    expect(craterHeight(c, 600, 1)).toBeLessThan(-0.35);
    expect(roadHeight(run, 600, 1)).toBe(craterHeight(c, 600, 1));
    let rim = 0;
    for (let x = 1; x < 6; x += 0.05) rim = Math.max(rim, roadHeight(run, 600, x));
    expect(rim).toBeGreaterThan(0.05);
    expect(roadHeight(run, 600, 1 - 5)).toBe(0);
    // Down going in, up coming out.
    expect(roadSlope(run, 600 - c.radius * 0.6, 1).ds).toBeLessThan(0);
    expect(roadSlope(run, 600 + c.radius * 0.6, 1).ds).toBeGreaterThan(0);
    const once = roadHeight(run, 600, 1);
    addCrater(run, 601, 1.4, 80);
    expect(roadHeight(run, 600.5, 1.2)).toBeLessThan(once);
    expect(roadHeight(run, 600.5, 1.2)).toBeGreaterThan(-1);
  });

  test("pushes the car away, harder when closer, and a direct hit throws it", () => {
    const shove = (away: number) => {
      const run = alone();
      detonate(run, path(run.car.s, run.car.x + away, 0.05), 75, 1, true);
      return run;
    };
    const near = shove(3.4),
      far = shove(6),
      out = shove(12);
    expect(near.lateral).toBeLessThan(far.lateral);
    expect(far.lateral).toBeLessThan(0);
    expect(out.lateral).toBe(0);
    expect(near.struck).toBe(0);
    expect(near.evaded).toBe(1);
    const direct = shove(0.8);
    expect(direct.struck).toBe(1);
    expect(direct.evaded).toBe(0);
    expect(direct.car.speed).toBeLessThan(25);
    expect(direct.ride.vy).toBeGreaterThan(1);
    expect(direct.damage).toBeGreaterThan(near.damage);
    let height = 0;
    for (let i = 0; i < 60; i++) {
      step(direct, idle);
      height = Math.max(height, direct.car.y);
    }
    expect(height).toBeGreaterThan(0.2);
  });

  test("throws a cruiser standing next to it as well", () => {
    const run = alone();
    run.heat = 2.5;
    Object.assign(run.police[0], { active: true, s: 540, x: 3, speed: 30 });
    detonate(run, path(541, 1, 0.05), 75, 1, true);
    expect(run.police[0].lateral).toBeGreaterThan(2);
    expect(run.police[0].recovery).toBeGreaterThan(1);
  });

  test("three direct hits wreck the car", () => {
    const run = alone();
    for (let i = 0; i < 3 && run.status === "running"; i++) {
      detonate(run, path(run.car.s, run.car.x, 0.4), 75, i, true);
      for (let j = 0; j < 300; j++) step(run, idle);
    }
    expect(run.status).toBe("wrecked");
  });
});

describe("driving over the damage", () => {
  function cross(speed: number, offset: number, hole = true) {
    const run = alone(560, speed);
    if (hole) addCrater(run, 580, offset, 80);
    const seen = { low: 0, high: 0, load: 1, pitch: 0, roll: 0, run };
    while (run.car.s < 610 && run.elapsed < 20) {
      step(run, { ...idle, throttle: true });
      seen.low = Math.min(seen.low, run.car.y);
      seen.high = Math.max(seen.high, run.car.y);
      seen.load = Math.min(seen.load, run.load);
      seen.pitch = Math.max(seen.pitch, Math.abs(run.ride.pitch));
      if (Math.abs(run.ride.roll) > Math.abs(seen.roll)) seen.roll = run.ride.roll;
    }
    return seen;
  }

  test("a hole drops the wheels, unloads the tyres and costs speed; a clear lane costs nothing", () => {
    const smooth = cross(38, 0, false),
      hole = cross(38, 0),
      beside = cross(38, 6.2);
    expect(hole.high).toBeGreaterThan(0.1);
    expect(hole.load).toBeLessThan(0.3);
    expect(hole.pitch).toBeGreaterThan(0.01);
    expect(hole.run.car.speed).toBeLessThan(smooth.run.car.speed - 3);
    expect(hole.run.impacts.some((i) => i.kind === "crater")).toBe(true);
    expect(hole.run.damage).toBeGreaterThan(0.01);
    expect(beside.run.car.speed).toBeCloseTo(smooth.run.car.speed, 1);
    expect(beside.run.impacts).toHaveLength(0);
  });

  test("the side that meets the far edge is the side that gets kicked up", () => {
    // Positive roll is right side down.
    expect(cross(36, 2).roll).toBeLessThan(-0.05);
    expect(cross(36, -2).roll).toBeGreaterThan(0.05);
  });

  test("slowing down softens the blow, and a car that stops in the hole can drive out", () => {
    const worst = (r: JoyrideState) =>
      Math.max(0, ...r.impacts.filter((i) => i.kind === "crater").map((i) => i.force));
    expect(worst(cross(8, 0).run)).toBeLessThan(worst(cross(40, 0).run));
    const stuck = alone(580, 0);
    addCrater(stuck, 580, 0, 80);
    for (let i = 0; i < 6 / STEP; i++) step(stuck, { ...idle, throttle: true });
    expect(stuck.car.s).toBeGreaterThan(600);
  });

  test("the springs come to rest at the ordinary ride height", () => {
    const { run } = cross(30, 0);
    for (let i = 0; i < 240; i++) step(run, { ...idle, throttle: true });
    expect(Math.abs(run.car.y)).toBeLessThan(0.002);
    expect(run.load).toBeCloseTo(1, 2);
  });
});

test("the HUD announces the lock, the way out, and holes in your lane", () => {
  const words = new Set<string>();
  fly("arcade", SKILLED, (r) => {
    const danger = strike(r);
    const [title, , detail = ""] = prompt(r);
    words.add(title.replace(/ {2,}.*/, ""));
    if (title === "INCOMING") {
      expect(danger).not.toBeNull();
      expect(detail).toContain(danger!.open < 0 ? "LEFT" : "RIGHT");
      // The way out never points into the marker.
      const { aim } = groundZero(r)!;
      expect(Math.sign(wayOut(r)!.lane - aim.x)).toBe(danger!.open);
    }
  });
  for (const expected of ["MISSILE LOCK", "INCOMING", "MISSILE DODGED"])
    expect(words).toContain(expected);
});
