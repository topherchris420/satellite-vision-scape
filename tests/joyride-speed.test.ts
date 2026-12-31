import { describe, expect, test } from "bun:test";
import { CONTAINERS, curvature, GATES, LENGTH, STREET } from "../src/game/joyride/course";
import type { JoyrideState } from "../src/game/joyride/model";
import { newRun, newRush } from "../src/game/joyride/simulation";
import {
  clearance,
  framing,
  LEAN,
  rushAt,
  speedRig,
  STILL,
  streak,
  TOP,
  whip,
  type Haste,
} from "../src/game/joyride/speed";
import { finish, SKILLED } from "./joyride-helpers";

const still: Haste = { rush: 0, surge: 0, bank: 0, side: 0, up: 0, roll: 0 };
const kmh = (v: number) => v / 3.6;

/** A car held at one speed and place while the rig watches it for a while. */
function cruise(rig: ReturnType<typeof speedRig>, r: JoyrideState, seconds: number, calm = false) {
  let most = 0;
  for (let i = 0; i < seconds * 60; i++) {
    r.elapsed += 1 / 60;
    rig.update(r, 1 / 60, calm);
    most = Math.max(most, rig.pose.surge);
  }
  return most;
}
function at(speed: number, s = 200) {
  const r = newRun();
  r.car.speed = speed;
  r.car.s = s;
  r.car.x = 0;
  return r;
}
const straight = Array.from({ length: 80 }, (_, i) => 100 + i * 10).find((s) => !curvature(s))!;
const bend = (way: number) =>
  Array.from({ length: LENGTH / 5 }, (_, i) => i * 5).find((s) => Math.sign(curvature(s)) === way)!;

describe("the view at speed", () => {
  test("130 and 238 km/h no longer look alike: lower, further back, wider", () => {
    const slow = framing({ ...still, rush: rushAt(kmh(130)) }, false, false);
    const fast = framing({ ...still, rush: rushAt(kmh(238)) }, false, false);
    expect(fast.fov - slow.fov).toBeGreaterThan(8);
    expect(fast.back).toBeGreaterThan(slow.back);
    expect(fast.up).toBeLessThan(slow.up - 0.35);
    // Ground speed over camera height is the rate the tarmac streams past below it.
    const flow = kmh(238) / fast.up / (kmh(130) / slow.up);
    expect(flow).toBeGreaterThan((238 / 130) * 1.2);
  });

  test("every step faster opens the lens and the shutter, in both chase views", () => {
    for (const wide of [false, true]) {
      let before = framing(still, wide, false),
        exposed = streak(still);
      for (let v = 5; v <= TOP; v += 5) {
        const pose = { ...still, rush: rushAt(v) };
        const next = framing(pose, wide, false);
        const open = streak(pose);
        expect(next.fov).toBeGreaterThan(before.fov);
        expect(next.up).toBeLessThan(before.up);
        expect(open.shutter).toBeGreaterThan(exposed.shutter);
        [before, exposed] = [next, open];
      }
    }
  });

  test("an upgraded car goes further, up to a limit", () => {
    expect(rushAt(kmh(255))).toBeGreaterThan(rushAt(TOP));
    expect(rushAt(200)).toBe(rushAt(120));
  });

  test("nitrous kicks past its mark, settles there and lets go without a rebound", () => {
    const rig = speedRig();
    const r = at(50, straight);
    cruise(rig, r, 1);
    expect(rig.pose.surge).toBe(0);
    r.boosting = true;
    expect(cruise(rig, r, 2)).toBeGreaterThan(1.1);
    expect(rig.pose.surge).toBeCloseTo(1, 1);
    r.boosting = false;
    let least = 1;
    for (let i = 0; i < 180; i++) {
      cruise(rig, r, 1 / 60);
      least = Math.min(least, rig.pose.surge);
    }
    expect(least).toBeGreaterThan(-0.05);
    expect(rig.pose.surge).toBeCloseTo(0, 2);
  });

  test("the kick is the same at 30 and at 144 frames a second", () => {
    const peak = (fps: number) => {
      const rig = speedRig();
      const r = at(50, straight);
      r.boosting = true;
      let most = 0;
      for (let i = 0; i < fps; i++) {
        r.elapsed += 1 / fps;
        most = Math.max(most, rig.update(r, 1 / fps, false).surge);
      }
      return most;
    };
    expect(Math.abs(peak(30) - peak(144))).toBeLessThan(0.05);
  });

  test("the horizon leans one way in a left and the other in a right, within its limit", () => {
    const lean = (s: number, v: number) => {
      const rig = speedRig();
      cruise(rig, at(v, s), 3);
      return rig.pose.bank;
    };
    const [left, right] = [lean(bend(-1), 60), lean(bend(1), 60)];
    expect(Math.sign(left)).toBe(-Math.sign(right));
    expect(Math.abs(right)).toBeGreaterThan(Math.abs(lean(bend(1), 30)) * 1.5);
    for (const s of [left, right, lean(bend(1), 90)]) expect(Math.abs(s)).toBeLessThanOrEqual(LEAN);
    expect(lean(straight, 60)).toBeCloseTo(0, 6);
  });

  test("the bodywork trembles on the road and goes quiet in the air", () => {
    const rig = speedRig();
    const r = at(TOP, straight);
    const tremble = () => {
      let most = 0;
      for (let i = 0; i < 60; i++) {
        cruise(rig, r, 1 / 60);
        most = Math.max(most, Math.abs(rig.pose.up) + Math.abs(rig.pose.side));
      }
      return most;
    };
    cruise(rig, r, 1);
    const planted = tremble();
    expect(planted).toBeGreaterThan(0.004);
    expect(planted).toBeLessThan(0.02);
    r.airtime = 0.5;
    cruise(rig, r, 0.5);
    expect(tremble()).toBeLessThan(planted * 0.02);
  });

  test("reduced motion keeps the fixed frame and the plain exposure", () => {
    const rig = speedRig();
    const r = at(TOP, bend(1));
    r.boosting = true;
    cruise(rig, r, 1, true);
    expect(rig.pose).toEqual(still);
    const fixed = { back: 7.6, up: 2.72, ahead: 6, aim: 0.52, fov: 54 };
    expect(framing(rig.pose, false, true)).toEqual(fixed);
    expect(framing({ ...still, rush: 1, surge: 1 }, false, true)).toEqual(fixed);
    expect(streak(rig.pose)).toEqual(STILL);
  });

  test("a restart does not inherit the last run's rush", () => {
    const rig = speedRig();
    const r = at(TOP, straight);
    r.boosting = true;
    cruise(rig, r, 1);
    rig.update(at(0), 1 / 60, false);
    expect(rig.pose.rush).toBe(0);
    expect(rig.pose.surge).toBe(0);
  });
});

describe("a low camera", () => {
  const UP = 1.8;
  const alone = (r: JoyrideState) => {
    for (const p of r.police) p.active = false;
    for (const b of r.roadblocks) b.active = false;
    if (r.takedown) for (const c of r.takedown.civilians) c.active = false;
    return r;
  };
  const unit = (r: JoyrideState, s: number, x: number) => {
    Object.assign(r.police[0], { active: true, s, x });
    return r;
  };

  test("rises over a cruiser on the bumper, not over one in the next lane", () => {
    const r = alone(at(50, 400));
    expect(clearance(r, 7.5, UP, 1)).toBe(0);
    expect(UP + clearance(unit(r, 394, 0), 7.5, UP, 1)).toBeGreaterThan(3.2);
    expect(clearance(unit(r, 394, 4.2), 7.5, UP, 1)).toBe(0);
    // Ahead of the car it hides nothing, until the view looks back over it.
    expect(clearance(unit(r, 406, 0), 7.5, UP, 1)).toBe(0);
    expect(clearance(unit(r, 406, 0), 7.5, UP, -1)).toBeGreaterThan(1);
  });

  test("rises over a container, and stays down once a jump has cleared it", () => {
    const r = alone(at(50, CONTAINERS[0].s + 7));
    r.car.x = CONTAINERS[0].x;
    expect(clearance(r, 7.5, UP, 1)).toBeGreaterThan(1);
    r.car.y = 3;
    expect(clearance(r, 7.5, UP, 1)).toBe(0);
  });

  test("goes no higher for a sedan than a sedan needs", () => {
    const lift = (kind: "sedan" | "van" | "truck") => {
      const r = alone(newRush());
      const [car] = r.takedown!.civilians;
      Object.assign(car, { active: true, kind });
      Object.assign(r.car, { s: car.s + 6, x: car.x, y: 0 });
      return clearance(r, 7.5, UP, 1);
    };
    expect(lift("sedan")).toBeGreaterThan(0);
    expect(lift("sedan")).toBeLessThan(0.5);
    expect(lift("van")).toBeGreaterThan(1);
    expect(lift("truck")).toBeGreaterThanOrEqual(lift("van"));
  });
});

describe("the air beside the car", () => {
  test("beats at every lamp and flutters through a gate", () => {
    const { lamp, rib } = STREET;
    const lit = lamp.gap * 4;
    expect(whip(lit)).toBeCloseTo(1, 6);
    expect(whip(lit + lamp.gap / 2)).toBeLessThan(0.01);
    const [start] = GATES[0];
    expect(whip(start + rib.gap * 3)).toBeCloseTo(1, 6);
    expect(whip(start + rib.gap * 3.5)).toBeLessThan(0.01);
    expect(whip(-1)).toBe(0);
  });
});

test("the picture of speed never reaches the run", () => {
  const plain = finish("expert", SKILLED).run;
  const rig = speedRig();
  const watched = finish("expert", SKILLED, (r) => {
    const pose = rig.update(r, 1 / 120, false);
    framing(pose, false, false);
    streak(pose);
    clearance(r, 7.5, 1.8, 1);
    whip(r.car.s);
  }).run;
  expect(watched).toEqual(plain);
});
