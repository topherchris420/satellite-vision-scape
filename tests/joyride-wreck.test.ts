import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import {
  CONTAINERS,
  HALF_WIDTH,
  groundHeight,
  locate,
  rightEdge,
} from "../src/game/joyride/course";
import { STOCK } from "../src/game/joyride/garage";
import type { JoyrideState, Rider, WreckKind } from "../src/game/joyride/model";
import { newRun, STEP } from "../src/game/joyride/simulation";
import { SHELL, SKIN } from "../src/game/joyride/structure";
import { CARS, launch, roll, type Throw } from "../src/game/joyride/wreck";

const FLIP: Throw = { along: 45, across: 6, up: 6, pitch: -3, yaw: 3, roll: 7 };
const at = (s: number, x: number): Rider => ({
  s, x, y: 0, speed: 0, yaw: 0, pitch: 0, roll: 0, steer: 0, active: true,
}); // prettier-ignore

/** Throw one car and let it come to rest. */
function throwOne(kind: WreckKind, s: number, x: number, t = FLIP) {
  const state = newRun("arcade", false, STOCK);
  state.car.s = s;
  const w = launch(state, kind, at(s, x), t);
  let time = 0;
  for (; time < 14 && !w.body.rest; time += STEP) {
    state.elapsed += STEP;
    roll(state, STEP);
  }
  return { state, w, time };
}
const settle = (state: JoyrideState, seconds: number) => {
  for (let i = 0; i < seconds / STEP; i++) {
    state.elapsed += STEP;
    roll(state, STEP);
  }
};

describe("wrecks", () => {
  test("sound, sparks and the dent agree on the corner that struck the rail", () => {
    const state = newRun("arcade", false, STOCK);
    state.car.s = 540;
    const w = launch(state, "cruiser", at(540, 4), {
      ...FLIP,
      along: 36,
      across: 15,
      up: 9,
      yaw: 1,
    });
    let rail = false;
    let ground = false;
    for (let i = 0; i < 600; i++) {
      state.elapsed += STEP;
      const before = w.body.p.clone();
      const back = w.body.turn.clone().invert();
      roll(state, STEP);
      const b = state.takedown!.bangs.at(-1);
      if (!b || b.t !== state.elapsed) continue;
      expect(b.owner).toBe(w.id);
      if (b.surface === "rail") {
        const p = new Vector3().copy(b.p);
        expect(Math.abs(locate(p, w.body.s).x)).toBeCloseTo(HALF_WIDTH, 0);
        if (!rail) {
          const local = p.sub(before).applyQuaternion(back);
          // Contacts lie on the deformed skin. Creases live on the rest mesh.
          const half = CARS[w.kind].half;
          const material = local.clone().clamp(half.clone().negate(), half);
          expect(material.distanceTo(local)).toBeLessThan(SKIN);
          expect(new Vector3().copy(w.dents[0]).distanceTo(material)).toBeLessThan(1e-6);
          expect(w.dents[0].force).toBeCloseTo(b.force);
        }
        rail = true;
      } else if (b.surface === "road") {
        expect(Math.abs(b.p.y)).toBeLessThan(0.15);
        ground = true;
      }
    }
    expect(rail && ground).toBe(true);
    expect(w.dents).toHaveLength(2);
    for (const d of w.dents) {
      expect(d.force).toBeLessThanOrEqual(1);
      for (const k of ["x", "y", "z"] as const)
        expect(Math.abs(d[k])).toBeLessThanOrEqual(CARS[w.kind].half[k]);
    }
  });

  test("every kind of car flies, rolls over, and comes to rest on the road", () => {
    for (const kind of ["mustang", "cruiser", "sedan", "van", "truck"] as const) {
      const { state, w, time } = throwOne(kind, 540, 0);
      expect(w.body.rest).toBe(true);
      expect(time).toBeLessThan(12);
      expect(w.body.s).toBeGreaterThan(560);
      // Lying on one of its faces, neither floating nor sunk.
      expect(Math.abs(w.body.p.y - w.reach.y)).toBeLessThan(0.16);
      expect(state.takedown!.bangs.length).toBeGreaterThan(2);
      // The same throw is the same crash.
      expect(throwOne(kind, 540, 0).w.body.p.toArray()).toEqual(w.body.p.toArray());
    }
  });

  test("a hard throw turns a car right over in the air", () => {
    const up = new Vector3();
    let lowest = 1,
      high = 0;
    const state = newRun("arcade", false, STOCK);
    const w = launch(state, "cruiser", at(540, 0), { ...FLIP, pitch: -1, yaw: 1 });
    for (let i = 0; i < 360; i++) {
      state.elapsed += STEP;
      roll(state, STEP);
      lowest = Math.min(lowest, up.set(0, 1, 0).applyQuaternion(w.body.turn).y);
      high = Math.max(high, w.body.p.y);
    }
    // It spins about a tilted axis, so the roof comes down at an angle.
    expect(lowest).toBeLessThan(-0.6);
    expect(high).toBeGreaterThan(2);
  });

  test("the rails hold them, on straights and through every bend", () => {
    for (let s = 60; s < 2380; s += 97)
      for (const side of [-1, 1]) {
        const { w } = throwOne("cruiser", s, side * 5, { ...FLIP, across: side * 14 });
        expect(w.x).toBeGreaterThan(-HALF_WIDTH - 0.6);
        expect(w.x).toBeLessThan(rightEdge(w.body.s) + 0.6);
        expect(w.body.rest).toBe(true);
        // A car can come to rest on the high end of a launch ramp.
        // Require a real support beneath it in that case.
        expect(Math.abs(w.body.p.y - groundHeight(w.body.s, w.x))).toBeLessThan(4);
        if (w.body.p.y > 3) {
          let clearance = Infinity;
          const p = new Vector3();
          for (let i = 0; i < SHELL; i++) {
            p.fromArray(w.frame.net.x, i * 3);
            const at = locate(p, w.body.s);
            clearance = Math.min(clearance, Math.abs(p.y - groundHeight(at.s, at.x)));
          }
          expect(clearance).toBeLessThan(0.15);
        }
      }
  });

  test("they do not slide through a container", () => {
    const box = CONTAINERS[0];
    // A folded nose has less forward reach than the undamaged tail.
    // Test every actual shell node throughout contact, not the largest
    // symmetric extent of a bounding box after the car has stopped.
    const p = new Vector3();
    for (const kind of Object.keys(CARS) as WreckKind[]) {
      const state = newRun("arcade", false, STOCK);
      state.car.s = box.s - 14;
      const w = launch(state, kind, at(state.car.s, box.x), { ...FLIP, across: 0, up: 1 });
      let closest = Infinity;
      for (let tick = 0; tick < 1440 && !w.body.rest; tick++) {
        state.elapsed += STEP;
        roll(state, STEP);
        for (let i = 0; i < SHELL; i++) {
          p.fromArray(w.frame.net.x, i * 3);
          const { s, x } = locate(p, w.body.s);
          const clear = Math.max(
            Math.abs(s - box.s) - box.length,
            Math.abs(x - box.x) - box.width,
            p.y - 2.6,
          );
          closest = Math.min(closest, clear);
        }
      }
      expect(closest).toBeWithin(0.02, SKIN + 0.01);
      expect(w.frame.net.crushed).toBeGreaterThan(1e4);
      expect(w.body.rest).toBe(true);
    }
  });

  test("a blow never adds energy that was not there", () => {
    const state = newRun("arcade", false, STOCK);
    const w = launch(state, "cruiser", at(540, 0), FLIP);
    const energy = () => w.body.v.lengthSq() / 2 + 9.81 * w.body.p.y;
    let before = energy();
    for (let i = 0; i < 600; i++) {
      state.elapsed += STEP;
      roll(state, STEP);
      // Spin can turn back into speed at a bounce. It can never be a kick.
      expect(energy()).toBeLessThan(before + 45);
      before = energy();
    }
  });

  test("they are dropped once you have left them well behind", () => {
    const { state } = throwOne("sedan", 540, 0);
    state.car.s += 400;
    settle(state, 0.1);
    expect(state.takedown!.wrecks).toHaveLength(0);
  });
});
