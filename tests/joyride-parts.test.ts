import { describe, expect, test } from "bun:test";
import { Quaternion, Vector3 } from "three";
import { HALF_WIDTH, path, heading } from "../src/game/joyride/course";
import { DEBRIS_STEP, tumble, type Lump } from "../src/game/joyride/debris";
import { crushable, wheelHubs } from "../src/game/joyride/fleetArt";
import { RESPONSE_UNIT, variantFor } from "../src/game/freeroam/fleet";
import { VehicleMaterialLibrary } from "../src/game/vehicles/VehicleMaterials";
import { VehicleVisual } from "../src/game/vehicles/VehicleVisual";
import { FLEET } from "../src/game/joyride/fleetShapes";
import { LandingSounds } from "../src/game/joyride/sound/landings";
import type { Soundstage } from "../src/game/joyride/sound/mixer";
import { CARS, crease, launch, roll } from "../src/game/joyride/wreck";
import { newRun, STEP } from "../src/game/joyride/simulation";
import { STOCK } from "../src/game/joyride/garage";
import { RUBBER, type Landing } from "../src/game/joyride/wreckArt";

function wheel(y: number, x = 0): Lump {
  const s = 55;
  const p = path(s, x, y);
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI - heading(s));
  return {
    p,
    turn,
    v: new Vector3(),
    spin: new Vector3(),
    half: new Vector3(0.11, 0.32, 0.32),
    tyre: true,
    anchor: p.clone(),
    s,
    rest: false,
    still: 0,
  };
}

describe("detached parts", () => {
  test("the patrol shell keeps the four attachment points of the live cruiser", () => {
    const library = new VehicleMaterialLibrary();
    const car = new VehicleVisual(RESPONSE_UNIT, variantFor("response", 1), library, true);
    const parts = car.wheels.map(({ spin, mount }) => ({
      root: spin,
      radius: RESPONSE_UNIT.tyreRadius,
      z: mount.position.z,
    }));
    for (const coarse of [0, 0.09]) {
      const g = crushable(car.root, parts, 0x8d8a80, coarse);
      const hubs = wheelHubs(g, CARS.cruiser.lift);
      expect(hubs).toHaveLength(4);
      for (const [i, hub] of hubs.entries()) {
        const wheel = car.wheels[i].mount.position;
        expect(Math.abs(hub.centre.x - wheel.x)).toBeLessThan(0.05 + coarse / 2);
        expect(hub.centre.z).toBeCloseTo(wheel.z, 4);
        expect(hub.radius).toBeCloseTo(RESPONSE_UNIT.tyreRadius, 4);
      }
      g.dispose();
    }
    car.dispose();
    library.dispose();
  });

  test("a loaded upright tears free only at the struck truck corner", () => {
    const g = FLEET.truck(true);
    const hubs = wheelHubs(g, CARS.truck.lift);
    for (const [i, { centre }] of hubs.entries()) {
      const run = newRun("arcade", false, STOCK);
      run.elapsed = 5;
      run.car.s = 500;
      const w = launch(run, "truck", run.car, {
        along: 0,
        across: 0,
        up: 0,
        pitch: 0,
        yaw: 0,
        roll: 0,
      });
      const side = Math.sign(centre.x);
      crease(w, { ...centre, x: side * CARS.truck.half.x }, 1, 300000);
      expect(w.frame.lost).toBe(0);
      for (let k = 0; k < 60; k++) {
        run.elapsed += STEP;
        roll(run, STEP);
      }
      expect(w.frame.lost).toBe(1 << i);
      expect(w.frame.wheels[i].detached).toBe(true);
      expect(run.takedown!.loose).toHaveLength(1);
      const part = run.takedown!.loose[0];
      expect(part.wheel).toBe(w.frame.wheels[i]);
      expect(part.body.v.length()).toBeLessThan(120);
      expect(w.frame.mass + part.wheel.unsprung).toBe(CARS.truck.mass);
    }
    g.dispose();
  });

  test("every hidden wheel can leave the corresponding hub in either geometry budget", () => {
    for (const lite of [false, true])
      for (const kind of ["coupe", "truck", "van", "sedan"] as const) {
        const g = FLEET[kind](lite);
        const { lift, half } = CARS[kind];
        const hubs = wheelHubs(g, lift);
        expect(hubs.length).toBe(kind === "truck" ? 6 : 4);
        for (const [i, hub] of hubs.entries()) {
          expect(hub.radius).toBeGreaterThan(0.3);
          expect(hub.centre.y + lift).toBeCloseTo(hub.radius, 5);
          expect(Math.abs(hub.centre.z)).toBeLessThan(half.z);
          expect(Math.abs(hub.centre.x)).toBeGreaterThan(0.67);
          expect(hub.centre.x).toBeCloseTo(-hubs[i ^ 1].centre.x, 4);
          expect(hub.centre.z).toBeCloseTo(hubs[i ^ 1].centre.z, 5);
        }
        g.dispose();
      }
  });

  test("rolling contact stays at tyre radius regardless of the spin angle", () => {
    const tyre = wheel(0.32);
    tyre.v.set(0, 0, 18).applyQuaternion(tyre.turn);
    tyre.spin.set(18 / 0.32, 0, 0).applyQuaternion(tyre.turn);
    let rise = 0;
    for (let i = 0; i < 90; i++) {
      tumble(tyre, { craters: [] }, DEBRIS_STEP, RUBBER);
      rise = Math.max(rise, Math.abs(tyre.p.y - 0.32));
    }
    expect(tyre.s).toBeGreaterThan(70);
    expect(rise).toBeLessThan(0.005);
    expect(tyre.spin.length() * 0.32).toBeCloseTo(tyre.v.length(), 1);
  });

  test("a sidewall against the rail rebounds about its centre, not around one spoke", () => {
    const tyre = wheel(0.88, -HALF_WIDTH + 0.2);
    tyre.v.set(17, 0, 0).applyQuaternion(tyre.turn);
    const incoming = tyre.v.clone().normalize();
    const contact = { at: new Vector3(), local: new Vector3(), push: 0, rail: false };
    for (let i = 0; i < 2; i++) tumble(tyre, { craters: [] }, DEBRIS_STEP, RUBBER, contact);
    expect(contact.rail).toBe(true);
    expect(contact.push).toBeGreaterThan(22);
    expect(tyre.v.dot(incoming)).toBeCloseTo(-17 * RUBBER.bounce, 1);
    expect(Math.abs(tyre.v.y)).toBeLessThan(0.24);
    expect(tyre.spin.length()).toBeLessThan(0.1);
    expect(Math.abs(contact.local.x)).toBeCloseTo(tyre.half.x, 3);
    expect(Math.abs(contact.local.z)).toBeLessThan(0.015);
  });

  test("a wheel dropped onto its side comes to rest at the sidewall", () => {
    const tyre = wheel(1.6);
    tyre.turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2));
    for (let i = 0; i < 450; i++) tumble(tyre, { craters: [] }, DEBRIS_STEP, RUBBER);
    expect(tyre.rest).toBe(true);
    expect(Math.abs(tyre.p.y - tyre.half.x)).toBeLessThan(0.02);
  });

  test("glass chooses its closest strong landing, keeps the wheel separate and leaves room for new crashes", () => {
    const sounds = new LandingSounds();
    const heard: Vector3[] = [];
    const clock = { currentTime: 1 };
    const bus = {
      ctx: clock,
      count: 22,
      once(p: Vector3) {
        heard.push(p.clone());
      },
    };
    const play = (hits: Landing[]) =>
      sounds.play(bus as unknown as Soundstage, {} as AudioBuffer, hits, new Vector3(), 1);
    const hits: Landing[] = [
      { piece: "shard", p: new Vector3(29, 0, 3), push: 10 },
      { piece: "wheel", p: new Vector3(-5, 0, 2), push: 7 },
      { piece: "shard", p: new Vector3(3, 0, 2), push: 6 },
      { piece: "panel", p: new Vector3(-75, 0, 1), push: 30 },
    ];
    play(hits);
    expect(heard).toEqual([hits[1].p, hits[2].p]);
    play(hits);
    expect(heard.length).toBe(2);
    clock.currentTime += 0.2;
    bus.count = 52;
    play(hits);
    expect(heard.length).toBe(2);
    bus.count = 51;
    play(hits);
    expect(heard.length).toBe(3);
    sounds.reset();
    play([hits[2]]);
    expect(heard.at(-1)).toEqual(hits[2].p);
  });
});
