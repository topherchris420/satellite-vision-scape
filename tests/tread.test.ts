import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { EventBus } from "../src/game/core/EventBus";
import type { GameEvents } from "../src/game/core/events";
import { DustSystem } from "../src/game/effects/DustSystem";
import { SkidMarks } from "../src/game/effects/SkidMarks";
import { RUBBER_END, TREAD_METRES } from "../src/game/effects/TreadMaps";
import { VehicleEffects } from "../src/game/effects/VehicleEffects";
import { VehicleManager } from "../src/game/vehicles/VehicleManager";
import type { MustangPhysics } from "../src/game/vehicles/mustang/MustangPhysics";
import { MUSTANGS } from "../src/game/vehicles/mustang/spec";
import { CollisionWorld } from "../src/game/world/CollisionWorld";
import { GroundQuery } from "../src/game/world/GroundQuery";

function setup(relief = true) {
  const ground = new GroundQuery(
    () => 0,
    (_x, _z, out) => Object.assign(out, { x: 0, y: 1, z: 0 }),
  );
  const fleet = new VehicleManager({
    ground,
    collision: new CollisionWorld(),
    events: new EventBus<GameEvents>(),
    visuals: false,
  });
  const car = fleet.spawnMustang(MUSTANGS.white, 0, 0, 0);
  car.driven = true;
  const dust = new DustSystem(64, null);
  const fx = new VehicleEffects(null, ground, dust);
  fx.skids.setRelief(relief);
  const update = () => {
    fx.update(1 / 60, fleet.vehicles, car.physics);
    dust.update(1 / 60);
  };
  return { car, dust, fx, update };
}

describe("tyre impressions", () => {
  test("a straight Mustang drive presses dirt, kicks up dust and leaves physics alone", () => {
    const drive = (relief: boolean) => {
      const { car, dust, fx, update } = setup(relief);
      Object.assign(car.controls, { throttle: 1, handbrake: false, brake: 0 });
      for (let i = 0; i < 120; i++) {
        car.fixedStep(1 / 120);
        car.fixedStep(1 / 120);
        car.frameUpdate(1 / 60, 1);
        update();
      }
      const sizes = dust.points.geometry.getAttribute("aSize").array;
      expect(Math.max(...sizes)).toBeGreaterThan(0);
      const count = fx.skids.count;
      const { x, z, speed } = car.physics;
      expect(speed).toBeGreaterThan(4);
      expect(fx.smoke.count).toBe(0);
      dust.clear();
      expect(Math.max(...sizes)).toBe(0);
      fx.dispose();
      dust.dispose();
      return { count, state: { x, z, speed } };
    };
    const low = drive(false);
    const lit = drive(true);
    expect(low.count).toBe(0);
    expect(lit.count).toBeGreaterThan(12);
    expect(lit.state).toEqual(low.state);
  });

  test("each loaded contact carries its tread phase through irregular steps", () => {
    const { car, dust, fx, update } = setup();
    const p = car.physics as MustangPhysics;
    p.vz = p.forwardSpeed = 12;
    for (const [i, wheel] of p.car.wheels.entries()) wheel.load = i === 2 ? 3500 : 0;
    const tyre = p.car.wheels[2];
    update();
    tyre.hz += 0.45;
    update();
    tyre.hz += 0.71;
    update();
    const uv = fx.skids.mesh.geometry.getAttribute("uv");
    expect(fx.skids.count).toBe(2);
    expect(uv.getX(0)).toBe(RUBBER_END);
    expect(uv.getX(1)).toBe(1);
    expect(uv.getY(2)).toBeCloseTo(0.45 / TREAD_METRES, 5);
    expect(uv.getY(4)).toBe(uv.getY(2));
    expect(uv.getY(6)).toBeCloseTo(1.16 / TREAD_METRES, 5);
    tyre.load = 0;
    tyre.hz++;
    update();
    tyre.load = 3500;
    tyre.hz++;
    update();
    p.wheelSurface[2] = "water";
    tyre.hz++;
    update();
    p.wheelSurface[2] = "asphalt";
    tyre.hz++;
    update();
    expect(fx.skids.count).toBe(2);
    fx.dispose();
    dust.dispose();
  });

  test("Low is lazy, toggles reuse a bounded ring, disposal releases both maps", () => {
    const marks = new SkidMarks(2);
    expect(marks.mesh.geometry.hasAttribute("uv")).toBe(false);
    marks.setRelief(true);
    const material = marks.mesh.material as THREE.MeshStandardMaterial;
    expect(material.aoMap).toBe(material.roughnessMap);
    expect(material.normalMap).toBeInstanceOf(THREE.DataTexture);
    expect(material.normalMap!.generateMipmaps).toBe(true);
    const packed = (material.aoMap as THREE.DataTexture).image.data;
    for (const channel of [0, 1, 2, 3]) {
      const bytes = packed.filter((_, i) => i % 4 === channel);
      expect(Math.max(...bytes) - Math.min(...bytes)).toBeGreaterThan(40);
    }
    let disposed = 0;
    material.normalMap!.addEventListener("dispose", () => disposed++);
    material.roughnessMap!.addEventListener("dispose", () => disposed++);
    marks.setRelief(false);
    expect(marks.mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    marks.setRelief(true);
    expect(marks.mesh.material).toBe(material);
    for (let z = 0; z < 3; z++) {
      marks.add(-1, 0, z, 1, 0, z, -1, 0, z + 1, 1, 0, z + 1, 0.1, 0.1, 0.1, 1, 1, z, true, z, 1);
    }
    marks.update(3);
    expect(marks.count).toBe(2);
    expect(marks.mesh.geometry.drawRange.count).toBe(12);
    expect(marks.mesh.geometry.getAttribute("uv").getY(0)).toBeCloseTo(2 / TREAD_METRES, 5);
    marks.dispose();
    expect(disposed).toBe(2);
  });
});
