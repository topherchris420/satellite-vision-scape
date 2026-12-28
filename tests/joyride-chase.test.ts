import { describe, expect, test } from "bun:test";
import {
  clearanceSpeed,
  CONTAINERS,
  corridor,
  LENGTH,
  PUDDLES,
  RAMPS,
  SWEEP,
  waterAt,
  YARD,
} from "../src/game/joyride/course";
import type { JoyrideInput, JoyrideState } from "../src/game/joyride/model";
import { conditions, flash, strikeAt } from "../src/game/joyride/presentation";
import { RULES, type Mode } from "../src/game/joyride/rules";
import { newRun, STEP, step } from "../src/game/joyride/simulation";
import { driver, finish, idle, PASSIVE, SKILLED } from "./joyride-helpers";

const MODES = ["arcade", "expert"] as const;
const seconds = (run: JoyrideState, t: number, controls: Partial<JoyrideInput> = {}) => {
  for (let i = 0; i < Math.round(t / STEP); i++) step(run, { ...idle, ...controls });
};
/** The car alone on the road, already moving. */
function solo(mode: Mode, s: number, x: number, speed: number) {
  const run = newRun(mode);
  run.heat = 0;
  Object.assign(run.car, { s, x, speed });
  return run;
}

describe("Joyride difficulty", () => {
  test("holding the throttle no longer clears the course, reading the road still does", () => {
    for (const mode of MODES) {
      const skilled = finish(mode, SKILLED).run;
      expect(skilled.status).toBe("escaped");
      expect(skilled.jumps).toBe(3);
      expect(skilled.elapsed).toBeGreaterThan(50);
      expect(skilled.elapsed).toBeLessThan(64);
      const passive = finish(mode, PASSIVE).run;
      expect(passive.jumps).toBeLessThan(3);
      expect(passive.elapsed).toBeGreaterThan(skilled.elapsed + 6);
      expect(passive.damage).toBeGreaterThan(skilled.damage * 2);
    }
  });

  test("each gap asks for more speed, and the last is beyond the engine alone", () => {
    const needs = RAMPS.map(clearanceSpeed);
    expect(needs[1]).toBeGreaterThan(needs[0]);
    expect(needs[2]).toBeGreaterThan(needs[1]);
    const flatOut = solo("arcade", 1000, 0, 42);
    for (let i = 0; i < 1200; i++) {
      Object.assign(flatOut.car, { s: 1200, x: 0 });
      step(flatOut, { ...idle, throttle: true });
    }
    expect(needs[1]).toBeLessThan(flatOut.car.speed);
    expect(needs[2]).toBeGreaterThan(flatOut.car.speed);
    // The predicted speed is the one the simulation asks for.
    for (const [i, r] of RAMPS.entries()) {
      for (const [margin, clears] of [
        [0.5, true],
        [-0.8, false],
      ] as const) {
        const run = solo("arcade", r.s - 0.01, r.x, needs[i] + margin);
        run.ramp = i;
        while (run.car.s < r.blockade + 3.1 && run.lastCrash < 0) step(run, idle);
        expect(run.cleared).toBe(clears);
      }
    }
  });

  test("both modes replay exactly from their inputs", () => {
    for (const mode of MODES) {
      const { run, tape } = finish(mode, { ...SKILLED, yard: true });
      const again = newRun(mode);
      for (const input of tape) step(again, input);
      expect(again).toEqual(run);
    }
  });
});

describe("Joyride handling", () => {
  test("water and rain take grip, more of it in Expert", () => {
    const pool = PUDDLES[0];
    expect(waterAt(pool.s, pool.x)).toBeCloseTo(1);
    expect(waterAt(pool.s, -pool.x)).toBe(0);
    const grips = MODES.map((mode) => {
      const wet = solo(mode, pool.s, pool.x, 40);
      const dry = solo(mode, pool.s, -pool.x, 40);
      step(wet, idle);
      step(dry, idle);
      expect(wet.water).toBeGreaterThan(0.9);
      expect(wet.grip).toBeLessThan(dry.grip - 0.15);
      return wet.grip;
    });
    expect(grips[1]).toBeLessThan(grips[0]);
    // Only one uniform carries the nearest pool to the road shader.
    for (let i = 1; i < PUDDLES.length; i++)
      expect(PUDDLES[i].s - PUDDLES[i - 1].s).toBeGreaterThan(180);
  });

  test("Expert locks its wheels under a stamped pedal, and steers again when it is eased", () => {
    const stop = (mode: Mode, brake: number) => {
      const run = solo(mode, 520, 0, 42);
      seconds(run, 0.7, { brake });
      const speed = run.car.speed;
      seconds(run, 0.35, { brake, steer: 1 });
      return { lock: run.lock, speed, moved: run.car.x };
    };
    const abs = stop("arcade", 1);
    const stamped = stop("expert", 1);
    const eased = stop("expert", 0.75);
    expect(abs.lock).toBe(0);
    expect(stamped.lock).toBeGreaterThan(0.9);
    expect(eased.lock).toBe(0);
    expect(stamped.moved).toBeLessThan(eased.moved * 0.6);
    expect(stamped.speed).toBeGreaterThan(eased.speed);
    expect(abs.speed).toBeLessThan(stamped.speed);
  });

  test("triggers give partial pedals and weight moves forward under brakes, back under power", () => {
    const half = solo("arcade", 520, 0, 20),
      full = solo("arcade", 520, 0, 20);
    seconds(half, 1, { throttle: 0.5 });
    seconds(full, 1, { throttle: 1 });
    expect(half.car.speed).toBeLessThan(full.car.speed - 2);
    expect(full.transfer).toBeLessThan(0);
    seconds(full, 0.3, { brake: 1 });
    expect(full.transfer).toBeGreaterThan(0.5);
  });

  test("a rail costs what the angle deserves, and the run goes on", () => {
    const strike = (lateral: number) => {
      const run = solo("arcade", 560, 6.4, 40);
      run.lateral = lateral;
      while (run.lastCrash < 0 && !run.scraping && run.elapsed < 1) step(run, idle);
      return run;
    };
    const graze = strike(1.5),
      hard = strike(11);
    expect(graze.lastCrash).toBe(-1);
    expect(graze.scraping).toBe(true);
    expect(hard.lastCrash).toBeGreaterThan(0);
    expect(hard.impacts[0]).toMatchObject({ kind: "wall", x: 1 });
    expect(hard.car.speed).toBeGreaterThan(20);
    expect(hard.damage).toBeGreaterThan(graze.damage);
    seconds(hard, 2.4, { throttle: true });
    expect(hard.car.speed).toBeGreaterThan(30);
    // Holding the car against the rail slows it without ever pinning it.
    seconds(graze, 4, { throttle: true, steer: 1 });
    expect(graze.car.speed).toBeGreaterThan(8);
  });
});

describe("Joyride routes and stunts", () => {
  test("the yard's walls never step, and never cut the main road", () => {
    // Lean on every wall in turn. It may push, never by more than a slope's worth.
    for (const [from, lean] of [
      [YARD.start - 1, 1],
      [YARD.start - 1, -1],
      [YARD.split, 1],
      [YARD.split, -1],
    ] as const) {
      let x = from === YARD.split ? 13 : 0;
      for (let s = from; s < YARD.end + 2; s += 0.25) {
        const [l, r] = corridor(s, x);
        expect(r).toBeGreaterThan(l + 4);
        const next = Math.max(l, Math.min(r, x));
        expect(Math.abs(next - x)).toBeLessThan(0.13);
        x = Math.max(l, Math.min(r, next + lean * 0.12));
      }
      const [l, r] = corridor(YARD.end + 3, x);
      expect([l, r]).toEqual([-6.5, 6.5]);
    }
  });

  test("a clean yard cut is quicker than the road and refills the tank, a clipped container is not", () => {
    const lap = (yard: boolean) => {
      const run = solo("arcade", 1345, 2, 42);
      run.elapsed = 20;
      run.nitro = 0;
      const drive = driver({ ...SKILLED, boost: false, yard });
      while (run.car.s < 1600) step(run, drive(run));
      return run;
    };
    const road = lap(false),
      cut = lap(true);
    expect(road.yard).toBe("none");
    expect(cut.yard).toBe("cut");
    expect(cut.impacts.map((i) => i.kind)).not.toContain("container");
    expect(cut.elapsed).toBeLessThan(road.elapsed);
    expect(cut.nitro).toBeGreaterThan(road.nitro + 25);
    const through = (x: number) => {
      const run = solo("arcade", 1436, x, 40);
      run.elapsed = 20;
      while (run.car.s < 1495) step(run, { ...idle, throttle: true, steer: 0.36 });
      return run;
    };
    const clean = through(13.4),
      clipped = through(11);
    expect(clean.impacts).toHaveLength(0);
    expect(clipped.impacts.map((i) => i.kind)).toContain("container");
    expect(clipped.elapsed - clean.elapsed).toBeGreaterThan(road.elapsed - cut.elapsed);
  });

  test("a container is slid off, never driven through or jumped sideways", () => {
    for (let x = 10.2; x < 16.6; x += 0.4) {
      const run = solo("arcade", 1436, x, 40);
      run.elapsed = 20;
      while (run.car.s < 1498 && run.elapsed < 32) {
        const before = run.car.x;
        step(run, { ...idle, throttle: true });
        expect(Math.abs(run.car.x - before)).toBeLessThan(0.2);
        for (const c of CONTAINERS) {
          const inside =
            Math.abs(c.s - run.car.s) < c.length + 1 && Math.abs(c.x - run.car.x) < c.width + 0.5;
          expect(inside).toBe(false);
        }
      }
      expect(run.car.s).toBeGreaterThan(1497);
    }
  });

  test("the shoulder past a roadblock is a second way through, for less", () => {
    const r = RAMPS[0];
    const run = solo("arcade", r.s, 6.4, 38);
    while (run.car.s < r.blockade + 6) step(run, { ...idle, throttle: true });
    expect(run.threads).toBe(1);
    expect(run.jumps).toBe(0);
    expect(run.score).toBe(750);
    expect(run.lastCrash).toBe(-1);
  });

  test("the perimeter slide pays once", () => {
    const run = solo("arcade", SWEEP.start + 5, -4, 34);
    for (let i = 0; i < 700 && run.car.s < SWEEP.end; i++) {
      step(run, { ...idle, throttle: true, steer: 0.55, handbrake: true });
      run.car.x = 0;
      run.car.speed = 34;
    }
    expect(run.sweep).toBeGreaterThanOrEqual(SWEEP.target);
    expect(run.lastSweep).toBeGreaterThan(0);
    expect(run.score - run.driftPoints).toBeCloseTo(1500);
  });
});

describe("Joyride pursuit", () => {
  /** A straight with nothing on it, and one cruiser with its mind made up. */
  function threatened(mode: Mode) {
    const run = newRun(mode);
    Object.assign(run.car, { s: 520, speed: 38 });
    run.elapsed = run.nextPlay;
    for (const [i, p] of run.police.entries()) Object.assign(p, { s: 505 - i * 12, speed: 40 });
    return run;
  }
  const untilTell = (run: JoyrideState, tell: number) => {
    while ((run.police[run.playUnit]?.tell ?? 0) < tell && run.elapsed < 20)
      step(run, { ...idle, throttle: true });
  };

  test("a ram is signalled for its full warning, then hurts, shoves and lets you recover", () => {
    for (const mode of MODES) {
      const run = threatened(mode);
      untilTell(run, 0.01);
      expect(run.play).toBe("ram");
      const unit = run.police[run.playUnit];
      const seen = run.elapsed,
        speed = run.car.speed;
      while (!run.impacts.length && run.elapsed < seen + 3) step(run, { ...idle, throttle: true });
      expect(run.impacts[0]).toMatchObject({ kind: "cruiser", force: 0.6 });
      expect(run.elapsed - seen).toBeGreaterThan(RULES[mode].warning);
      expect(run.car.speed).toBeLessThan(speed * 0.88);
      expect(unit.recovery).toBeGreaterThan(1);
      // Nothing else hits you while you gather it up.
      const hits = run.impacts.filter((i) => i.force > 0.3).length;
      seconds(run, 1.4, { throttle: true });
      expect(run.impacts.filter((i) => i.force > 0.3)).toHaveLength(hits);
      expect(run.status).toBe("running");
      expect(run.car.speed).toBeGreaterThan(speed * 0.8);
    }
  });

  test("braking late or steering away makes the ram miss, and pays", () => {
    for (const mode of MODES) {
      for (const answer of ["brake", "steer"] as const) {
        const run = threatened(mode);
        untilTell(run, 0.55);
        const unit = run.police[run.playUnit];
        const away = Math.sign(run.car.x - unit.x);
        while (run.play === "ram")
          step(
            run,
            answer === "brake"
              ? { ...idle, brake: 0.8 }
              : { ...idle, throttle: true, steer: Math.abs(run.car.x) < 4 ? away : 0 },
          );
        expect(run.dodges).toBe(1);
        expect(run.impacts.some((i) => i.force > 0.3)).toBe(false);
      }
    }
  });

  test("a left-behind patrol sends an interceptor ahead that never shuts the side it signals", () => {
    for (const x of [-5, -2, 0, 2, 5]) {
      const run = threatened("arcade");
      run.car.x = x;
      for (const p of run.police) p.s -= 60;
      step(run, idle);
      expect(run.play).toBe("cut");
      const unit = run.police[run.playUnit];
      expect(unit.s - run.car.s).toBeGreaterThan(80);
      untilTell(run, 0.4);
      expect(unit.s - run.car.s).toBeGreaterThan(8);
      const open = run.boxOpen;
      while (run.play === "cut")
        step(run, {
          ...idle,
          throttle: true,
          steer: Math.max(-1, Math.min(1, (open * 4.8 - run.car.x - run.lateral * 0.12) * 0.6)),
        });
      expect(run.dodges).toBe(1);
      expect(run.lastTag).toBe(-1);
    }
  });

  test("a box slows you on its line, and opens on the marked side or under nitrous", () => {
    const boxed = () => {
      const run = threatened("arcade");
      run.stars = 4;
      run.heat = 4.2;
      run.plays = 1;
      for (const p of run.police) p.active = true;
      untilTell(run, 1);
      expect(run.play).toBe("box");
      return run;
    };
    const held = boxed();
    const speed = held.car.speed;
    seconds(held, 1.2, { throttle: true });
    expect(held.car.speed).toBeLessThan(speed - 6);
    const round = boxed();
    while (round.play === "box")
      step(round, {
        ...idle,
        throttle: true,
        steer: Math.max(-1, Math.min(1, (round.boxOpen * 5 - round.car.x) * 0.5)),
      });
    expect(round.breaks).toBe(1);
    const through = boxed();
    through.nitro = 100;
    while (through.play === "box") step(through, { ...idle, boost: true });
    expect(through.breaks).toBe(1);
    expect(through.impacts.at(-1)).toMatchObject({ kind: "cruiser", z: 1 });
  });

  test("the run-up to every ramp is left alone, and cruisers never overlap the Mustang", () => {
    for (const mode of MODES) {
      for (const skill of [SKILLED, PASSIVE]) {
        finish(mode, skill, (r) => {
          if (r.play !== "none")
            for (const k of RAMPS) {
              const run = k.s - k.length - r.car.s;
              expect(run > 0 && run < 118).toBe(false);
            }
          if (r.car.y > 2.2 || r.status !== "running") return;
          for (const p of r.police) {
            if (!p.active) continue;
            expect(
              Math.abs(p.s - r.car.s) < 4.2 && Math.abs(p.x - r.car.x) < 1.85 && p.x !== r.car.x,
            ).toBe(false);
          }
        });
      }
    }
  });
});

describe("Joyride storm", () => {
  test("the last act is always the wettest, and lightning never strobes", () => {
    for (let t = 30; t < 72; t += 3)
      expect(conditions(t, 2000).rain).toBeGreaterThanOrEqual(conditions(t, 1000).rain);
    expect(conditions(40, 2000).rain).toBeGreaterThan(0.75);
    expect(strikeAt(1600)).toBe(-1);
    // At top speed, count the bright starts in any one second of the finale.
    const starts: number[] = [];
    let last = -1;
    for (let s = 1660; s < LENGTH; s += 61 / 120) {
      const i = strikeAt(s);
      if (i !== last) starts.push((s - 1660) / 61);
      last = i;
    }
    expect(starts.length).toBeGreaterThan(4);
    for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThan(1.2);
    expect(flash(0)).toBe(1);
    expect(flash(0.6)).toBe(0);
    expect(flash(-1)).toBe(0);
  });
});
