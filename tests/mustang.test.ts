import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { Game } from "../src/game/Game";
import { GameplayState } from "../src/game/core/GameState";
import { EventBus } from "../src/game/core/EventBus";
import type { GameEvents } from "../src/game/core/events";
import { CharacterAnimator } from "../src/game/player/CharacterAnimator";
import { HOLLOW } from "../src/game/player/hand";
import { CollisionWorld } from "../src/game/world/CollisionWorld";
import { CollisionLayer, createBox } from "../src/game/world/colliders";
import { GroundQuery } from "../src/game/world/GroundQuery";
import { VehicleManager } from "../src/game/vehicles/VehicleManager";
import { UTILITY_4X4, VEHICLE_VARIANTS } from "../src/game/vehicles/VehicleSpec";
import type { Vehicle } from "../src/game/vehicles/Vehicle";
import { VehicleMaterialLibrary } from "../src/game/vehicles/VehicleMaterials";
import { VehicleVisual } from "../src/game/vehicles/VehicleVisual";
import { SoftSkin } from "../src/game/vehicles/softbody/SoftSkin";
import type { MustangPhysics } from "../src/game/vehicles/mustang/MustangPhysics";
import { bodyProfile, shellField } from "../src/game/vehicles/mustang/body";
import { buildMustangGeometry, finish } from "../src/game/vehicles/mustang/geometry";
import { finishesFor } from "../src/game/vehicles/mustang/materials";
import { readModel } from "../src/game/vehicles/mustang/model";
import { PLATE_MARKS } from "../src/game/vehicles/mustang/plateMarks";
import { MUSTANG_SPEC, MUSTANGS } from "../src/game/vehicles/mustang/spec";
import { frGame, step } from "./freeroam-helpers";

const DT = 1 / 120;
const model = await readModel(await Bun.file("public/assets/vehicles/mustang.glb").arrayBuffer());
const PLAIN = { x: -300, z: -650 };

/** A Mustang on level ground, with a wall a known way ahead of it if asked for. */
function setup(wall?: number) {
  const collision = new CollisionWorld();
  const flat = new GroundQuery(
    () => 0,
    (_x, _z, out) => Object.assign(out, { x: 0, y: 1, z: 0 }),
  );
  const events = new EventBus<GameEvents>();
  const hits: number[] = [];
  events.on("impact", (e) => hits.push(e.speed));
  const manager = new VehicleManager({ ground: flat, collision, events, visuals: false });
  const v = manager.spawnMustang(MUSTANGS.white, 0, 0, 0);
  if (wall !== undefined)
    collision.addStatic(
      createBox({ x: 0, z: wall, hx: 8, hz: 0.5, rot: 0, y0: -1, y1: 4, layer: CollisionLayer.Structure }),
    );
  return { v, car: (v.physics as MustangPhysics).car, hits };
}

function drive(v: Vehicle, seconds: number, set: (c: Vehicle["controls"]) => void) {
  v.driven = true;
  for (let t = 0; t < seconds; t += DT) {
    set(v.controls);
    v.fixedStep(DT);
  }
}

const flatOut = (c: Vehicle["controls"]) => {
  c.throttle = 1;
  c.brake = 0;
  c.handbrake = false;
  c.reverse = false;
};

const worst = (v: Vehicle) => Math.max(...(v.physics as MustangPhysics).car.lattice.damage);

describe("the Mustang's soft body", () => {
  test("stands still, straight and undamaged when parked", () => {
    const { v } = setup();
    const { x, z, yaw } = v.physics;
    for (let t = 0; t < 4; t += DT) v.fixedStep(DT);
    expect(Math.hypot(v.physics.x - x, v.physics.z - z)).toBeLessThan(0.01);
    expect(Math.abs(v.physics.yaw - yaw)).toBeLessThan(0.002);
    expect(worst(v)).toBe(0);
  });

  test("pulls like a five litre and stops like one, without bending", () => {
    const { v } = setup();
    drive(v, 7.5, flatOut);
    // Loose ground: sealed road takes it past 60 mph in the same time.
    expect(v.physics.forwardSpeed).toBeGreaterThan(22);
    expect(v.physics.forwardSpeed).toBeLessThan(33);
    const from = v.physics.z;
    drive(v, 6, (c) => {
      c.throttle = 0;
      c.brake = 1;
    });
    expect(v.physics.speed).toBeLessThan(0.3);
    expect(v.physics.z - from).toBeGreaterThan(25);
    expect(v.physics.z - from).toBeLessThan(75);
    expect(worst(v)).toBeLessThan(0.03);
  });

  test("a wall shortens the nose, the more the faster, and leaves the cabin", () => {
    const shape = (gap: number) => {
      const { v, car, hits } = setup(gap);
      drive(v, 9, (c) => {
        flatOut(c);
        if (hits.length > 0) c.throttle = 0;
      });
      const { x, rest } = car.lattice;
      for (const q of x) expect(Number.isFinite(q)).toBe(true);
      // Nose to tail, measured along the car as it now stands.
      const n = car.lattice.count;
      const r = car.lattice.rot;
      let [min, max, min0, max0] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < n; i++) {
        const along = r[0] * x[i * 3] + r[3] * x[i * 3 + 1] + r[6] * x[i * 3 + 2];
        [min, max] = [Math.min(min, along), Math.max(max, along)];
        [min0, max0] = [Math.min(min0, rest[i * 3]), Math.max(max0, rest[i * 3])];
      }
      return { crush: max0 - min0 - (max - min), speed: Math.max(...hits), v };
    };
    const slow = shape(9);
    const fast = shape(45);
    expect(fast.speed).toBeGreaterThan(slow.speed + 4);
    expect(slow.crush).toBeGreaterThan(0.02);
    expect(fast.crush).toBeGreaterThan(slow.crush + 0.1);
    expect(fast.crush).toBeLessThan(1.2);
    expect(fast.v.bent).toBe(true);
    expect(fast.v.health).toBeLessThan(100);
    // Put back, it is a straight car again.
    fast.v.physics.place(0, 0, 0);
    expect(worst(fast.v)).toBe(0);
  });

  test("the same drive always ends in the same dent", () => {
    const once = () => {
      const { v, car } = setup(30);
      drive(v, 6, (c) => {
        flatOut(c);
        c.steer = 0.1;
      });
      return Array.from(car.lattice.x);
    };
    expect(once()).toEqual(once());
  });
});

describe("the Mustang in the game", () => {
  test("is entered from the left, seen from the driver's eyes, and left on that side", () => {
    const game = new Game({ visuals: false });
    const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 9000);
    const run = (n: number) => {
      for (let i = 0; i < n; i++) game.frame(1 / 60, { simulate: true, camera, establishing: false });
    };
    const press = (code: string) => {
      game.input.keyDown(code);
      run(1);
      game.input.keyUp(code);
    };
    const v = game.vehicles.vehicles.find((q) => q.id === MUSTANGS.white.callsign)!;
    expect(v.guest).toBe(true);
    const left = v.bodyToWorld(1.7, 0, -0.2, new THREE.Vector3());
    game.teleportPlayer(left.x, left.z, v.physics.yaw - Math.PI / 2);
    run(10);
    press("KeyE");
    for (let i = 0; i < 400 && game.interaction.state !== GameplayState.Driving; i++) run(1);
    expect(game.interaction.driven).toBe(v);
    press("KeyB");
    run(60);
    expect(game.camera.inHead).toBe(true);
    const eye = v.bodyToWorld(...(MUSTANG_SPEC.eye as [number, number, number]), new THREE.Vector3());
    expect(camera.position.distanceTo(eye)).toBeLessThan(0.25);
    press("KeyE");
    for (let i = 0; i < 400 && game.interaction.state !== GameplayState.OnFoot; i++) run(1);
    const p = game.player.position;
    const out = v.worldToBody(p.x, p.z, { x: 0, z: 0 });
    expect(out.x).toBeGreaterThan(0.8);
  });

  test("is not on the site while Free Roam runs, so a recorded run is still the same run", () => {
    expect(new Game({ visuals: false, storage: null }).vehicles.vehicles.filter((v) => v.guest).length).toBe(2);
    const g = frGame({ seed: 7 });
    step(g, 30);
    expect(g.vehicles.vehicles.filter((v) => v.guest)).toEqual([]);
    // And there is no first-person view to change what a player of it sees.
    g.input.keyDown("KeyB");
    step(g, 30);
    g.input.keyUp("KeyB");
    expect(g.camera.inHead).toBe(false);
  });

  test("its bodywork is a finite mesh of a 1994 Mustang's size", () => {
    const body = buildMustangGeometry(model).body.geometry;
    body.computeBoundingBox();
    const size = body.boundingBox!.getSize(new THREE.Vector3());
    // 4,610 mm long and 1,826 mm wide without its mirrors, which are on the doors.
    expect(size.z).toBeGreaterThan(4.55);
    expect(size.z).toBeLessThan(4.7);
    expect(size.x).toBeGreaterThan(1.79);
    expect(size.x).toBeLessThan(1.86);
    for (const q of body.getAttribute("position").array) if (!Number.isFinite(q)) throw new Error("not a number");
    for (const q of body.getAttribute("normal").array) if (!Number.isFinite(q)) throw new Error("not a number");
  });

  test("what it hits things with is the shape you see", () => {
    const paint = model.filter((p) => p.owner === "body" && p.material === "paint");
    let [n, sum, worst] = [0, 0, 0];
    for (const { position: p } of paint)
      for (let i = 0; i < p.length; i += 3) {
        const [x, y, z] = [p[i], p[i + 1], p[i + 2]];
        // The outer skin below the glass: not the roof frame, the spoiler or what is folded inside.
        const { top, half } = bodyProfile(x);
        if (y < 0.4 || y > top - 0.03 || Math.abs(z) < half - 0.12) continue;
        const d = Math.abs(shellField(x, y, z));
        n++;
        sum += d;
        worst = Math.max(worst, d);
      }
    expect(n).toBeGreaterThan(1000);
    expect(sum / n).toBeLessThan(0.03);
    expect(worst).toBeLessThan(0.14);
  });

  test("every surface of the model has a finish", () => {
    const { body, doors, wheels, steering, needles } = buildMustangGeometry(model);
    for (const trim of Object.values(MUSTANGS).map((m) => m.trim))
      for (const piece of [body, ...doors, ...wheels, steering, ...needles]) {
        const corners = piece.geometry.getAttribute("position").count;
        expect(piece.runs.reduce((n, r) => n + r.count, 0)).toBe(corners);
        expect(finish(piece, finishesFor(trim)).color.count).toBe(corners);
      }
  });
});

describe("the Mustangs' number plates", () => {
  test("each car carries a mark of its own, and it fits the sheet it is drawn on", () => {
    expect(MUSTANGS.white.mark).toBe("gengwu");
    expect(MUSTANGS.black.mark).toBe("monad");
    for (const mark of Object.values(PLATE_MARKS)) {
      const strokes = mark.match(/M[^Z]*Z/g) ?? [];
      expect(strokes.join("")).toBe(mark);
      expect(strokes.length).toBeGreaterThan(4);
      const at = [...mark.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((q) => [Number(q[1]), Number(q[2])]);
      for (const [x, y] of at) expect(x >= 0 && x <= 100 && y >= 0 && y <= 200).toBe(true);
    }
  });

  test("the model's own plate, which the studio shows, is cut rather than printed", async () => {
    const studio = await readModel(await Bun.file("public/assets/vehicles/mustang-studio.glb").arrayBuffer());
    const cut = studio.find((p) => p.material === "etch");
    expect(cut?.position.length).toBeGreaterThan(300);
  });
});

describe("the 4x4s' soft bodywork", () => {
  const lib = new VehicleMaterialLibrary();
  const make = () => new VehicleVisual(UTILITY_4X4, VEHICLE_VARIANTS.desertCanopy, lib);
  const settle = (v: VehicleVisual) => {
    for (let i = 0; i < 90; i++) v.animate(1 / 60);
  };
  /** Every corner of the vehicle, in its own frame. */
  const corners = (v: VehicleVisual) => {
    v.root.updateMatrixWorld(true);
    const out: number[] = [];
    const p = new THREE.Vector3();
    v.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const a = o.geometry.getAttribute("position");
      for (let i = 0; i < a.count; i += 7) {
        p.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld);
        out.push(p.x, p.y, p.z);
      }
    });
    return out;
  };

  test("a nudge does nothing, a crash folds the end that was hit", () => {
    expect(SoftSkin.crush(1)).toBe(0);
    expect(SoftSkin.crush(6)).toBeGreaterThan(0.05);
    const v = make();
    const before = corners(v);
    v.strike(0, 0.9, UTILITY_4X4.collider.halfLength, 1);
    settle(v);
    expect(corners(v)).toEqual(before);
    v.strike(0, 0.9, UTILITY_4X4.collider.halfLength, 12);
    settle(v);
    const after = corners(v);
    let front = 0;
    let back = 0;
    for (let i = 0; i < before.length; i += 3) {
      const moved = Math.hypot(after[i] - before[i], after[i + 1] - before[i + 1], after[i + 2] - before[i + 2]);
      expect(Number.isFinite(moved)).toBe(true);
      if (before[i + 2] > 1.9) front = Math.max(front, moved);
      if (before[i + 2] < -1.2) back = Math.max(back, moved);
    }
    expect(front).toBeGreaterThan(0.2);
    expect(front).toBeLessThan(0.9);
    expect(back).toBeLessThan(0.05);
    // Another of the same model still wears the shared, straight bodywork.
    expect(corners(make())).toEqual(before);
    v.repair();
    expect(corners(v)).toEqual(before);
    v.dispose();
  });

  test("showing dents never changes how the vehicle drives", () => {
    const run = (visuals: boolean) => {
      const collision = new CollisionWorld();
      const events = new EventBus<GameEvents>();
      const manager = new VehicleManager({ ground: new GroundQuery(), collision, events, visuals });
      const v = manager.spawn(UTILITY_4X4, VEHICLE_VARIANTS.desertCanopy, PLAIN.x, PLAIN.z, 0);
      collision.addStatic(
        createBox({ x: PLAIN.x, z: PLAIN.z + 25, hx: 9, hz: 0.5, rot: 0, y0: -50, y1: 200, layer: CollisionLayer.Structure }),
      );
      let dents = 0;
      events.on("impact", (e) => {
        if (!e.other) return;
        dents++;
        v.strike(e.x, e.y, e.z, e.speed);
      });
      v.driven = true;
      const path: number[] = [];
      for (let i = 0; i < 720; i++) {
        flatOut(v.controls);
        v.fixedStep(DT);
        if (i % 2 === 0) v.frameUpdate(1 / 60, 1);
        path.push(v.physics.x, v.physics.z, v.physics.yaw);
      }
      expect(dents).toBeGreaterThan(0);
      return path;
    };
    expect(run(true)).toEqual(run(false));
  });
});

test("a seated driver's hands reach the steering wheel", () => {
  const upper = 0.285;
  for (const spec of [UTILITY_4X4, MUSTANG_SPEC])
    for (const turn of [-2, -0.4, 0, 0.4, 2]) {
      const pose = new CharacterAnimator().update(1 / 60, {
        speed: 0, grounded: true, airTime: 0, verticalVelocity: 0, turnRate: 0, seatWeight: 1, steer: 0,
        seat: { pelvis: spec.seats.driver, cockpit: spec.cockpit, turn },
      }); // prettier-ignore
      for (const side of [1, -1]) {
        const [arm, out, elbow] =
          side === 1 ? [pose.lArm, pose.lArmOut, pose.lElbow] : [pose.rArm, pose.rArmOut, pose.rElbow];
        // Forward through the joints, as CharacterVisual hangs them.
        const hand = new THREE.Vector3(-HOLLOW.x * side, -HOLLOW.y, 0)
          .applyEuler(new THREE.Euler(-elbow, 0, 0))
          .add(new THREE.Vector3(0, -upper, 0))
          .applyEuler(new THREE.Euler(-arm, 0, out))
          .add(new THREE.Vector3(0.215 * side, 0.44, 0))
          .applyEuler(new THREE.Euler(pose.spinePitch, pose.spineYaw, 0))
          .add(new THREE.Vector3(0, spec.seats.driver[1] + 0.08, spec.seats.driver[2]));
        const { wheel } = spec.cockpit;
        // In the plane of the wheel: how far the closed hand's hollow is from the rim's centre line.
        const at = hand.sub(new THREE.Vector3(0, wheel.y, wheel.z)).applyEuler(new THREE.Euler(-wheel.tilt, 0, 0));
        expect(Math.hypot(Math.hypot(at.x, at.y) - wheel.radius, at.z)).toBeLessThan(0.02);
      }
    }
});
