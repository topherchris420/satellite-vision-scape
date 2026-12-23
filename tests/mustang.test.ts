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
import { Dents } from "../src/game/vehicles/softbody/Dents";
import { foldAt, FOLDS_GLSL } from "../src/game/vehicles/softbody/folds";
import { SoftSkin } from "../src/game/vehicles/softbody/SoftSkin";
import type { MustangPhysics } from "../src/game/vehicles/mustang/MustangPhysics";
import { BODY_NODES } from "../src/game/vehicles/mustang/SoftCar";
import { bodyProfile, shellField } from "../src/game/vehicles/mustang/body";
import { ContactShade, skyHidden } from "../src/game/vehicles/mustang/ContactShade";
import { buildMustangGeometry, finish, ownGeometry, partLiners } from "../src/game/vehicles/mustang/geometry";
import { finishesFor } from "../src/game/vehicles/mustang/materials";
import { readModel } from "../src/game/vehicles/mustang/model";
import { PLATE_MARKS } from "../src/game/vehicles/mustang/plateMarks";
import { MUSTANG_SPEC, MUSTANGS } from "../src/game/vehicles/mustang/spec";
import { frGame, step } from "./freeroam-helpers";

const DT = 1 / 120;
const model = await readModel(await Bun.file("public/assets/vehicles/mustang.glb").arrayBuffer());
const phone = await readModel(await Bun.file("public/assets/vehicles/mustang-phone.glb").arrayBuffer());
/** Takes a mesh, X to the car's left and Z forward, to the space the soft body is built in. */
const PLACE = new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1);
const PLAIN = { x: -300, z: -650 };

/** A wall along the car's left side that closes in on it as it drives. */
const BESIDE = { x: 2.2, z: 40, hx: 25, rot: Math.PI / 2 - 0.12 };

/** A Mustang on level ground, with a wall a known way ahead of it if asked for. */
function setup(wall?: number, where: Partial<typeof BESIDE> = {}) {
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
      createBox({ x: 0, z: wall, hx: 8, hz: 0.5, rot: 0, y0: -1, y1: 4, layer: CollisionLayer.Structure, ...where }),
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

/** How far forward some of a mesh's corners reach, on a 2 cm grid seen from straight ahead of the car. */
function seenFromAhead(geometry: THREE.BufferGeometry, first: number, end: number): Float32Array {
  const [wide, high] = [100, 80];
  const depth = new Float32Array(wide * high).fill(-Infinity);
  const at = geometry.getAttribute("position");
  const index = geometry.getIndex()!.array;
  const corner = (i: number) => [at.getX(i) / 0.02 + wide / 2, at.getY(i) / 0.02, at.getZ(i)];
  for (let i = 0; i < index.length; i += 3) {
    if (index[i] < first || index[i] >= end) continue;
    const [a, b, c] = [corner(index[i]), corner(index[i + 1]), corner(index[i + 2])];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9) continue;
    const span = (k: number, most: number) => [
      Math.max(0, Math.ceil(Math.min(a[k], b[k], c[k]))),
      Math.min(most - 1, Math.floor(Math.max(a[k], b[k], c[k]))),
    ];
    const [x0, x1] = span(0, wide);
    const [y0, y1] = span(1, high);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area;
        const w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area;
        if (u < 0 || w < 0 || u + w > 1) continue;
        const z = a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]);
        if (z > depth[y * wide + x]) depth[y * wide + x] = z;
      }
  }
  return depth;
}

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

describe("the Mustang's paint", () => {
  /** How far the probes on one side of the car were dragged along each of its axes. */
  const dragged = ({ probeRest: at, scuff }: MustangPhysics["car"], side: number) => {
    const sum = [0, 0, 0];
    for (let i = 0; i < scuff.length; i += 3)
      if (at[i + 2] * side > 0.5) for (let k = 0; k < 3; k++) sum[k] += scuff[i + k];
    return sum;
  };

  test("is only marked by what it touches", () => {
    const { v, car } = setup();
    drive(v, 4, flatOut);
    expect(car.scuffed).toBe(0);
    expect(car.scuff.every((d) => d === 0)).toBe(true);
  });

  test("is scraped on the side that met the wall, along the way the car slid", () => {
    const { v, car } = setup(40, BESIDE);
    drive(v, 6, flatOut);
    const [along, up, across] = dragged(car, -1);
    expect(along).toBeGreaterThan(0.5);
    expect(along).toBeGreaterThan(4 * Math.max(up, across));
    expect(Math.max(...dragged(car, 1))).toBe(0);
    // Back from the workshop.
    v.physics.place(0, -30, 0);
    expect(car.scuffed).toBe(0);
    expect(car.scuff.every((d) => d === 0)).toBe(true);
  });

  test("keeps its marks to itself: nothing in the simulation reads them", () => {
    const end = (spoil: boolean) => {
      const { v, car } = setup(40, BESIDE);
      drive(v, 5, (c) => {
        flatOut(c);
        if (spoil) car.scuff.fill(NaN);
      });
      return [...car.lattice.x, ...car.lattice.damage, v.physics.yaw];
    };
    expect(end(true)).toEqual(end(false));
  });

  test("shows a scrape where it happened and nowhere else", () => {
    const { v, car } = setup(40, BESIDE);
    drive(v, 6, flatOut);
    const { body } = buildMustangGeometry(model);
    const geometry = body.geometry.clone();
    const dents = new Dents(geometry, PLACE, car.lattice, BODY_NODES, {
      at: car.probeRest,
      drag: car.scuff,
      corners: body.plastic.length,
    });
    const rub = geometry.getAttribute("rub");
    dents.apply(new Float32Array(BODY_NODES * 3), new Float32Array(BODY_NODES));
    const rest = geometry.getAttribute("rest");
    const most = { left: [0, 0, 0], right: [0, 0, 0] };
    for (let i = 0; i < rub.count; i++) {
      // The mesh is held with X to the car's left and Z forward.
      const side = rest.getX(i) > 0.5 ? most.left : rest.getX(i) < -0.5 ? most.right : null;
      if (side) [rub.getX(i), rub.getY(i), rub.getZ(i)].forEach((r, k) => (side[k] = Math.max(side[k], r)));
    }
    expect(most.left[2]).toBeGreaterThan(0.8);
    expect(most.left[2]).toBeGreaterThan(2 * Math.max(most.left[0], most.left[1]));
    expect(most.right).toEqual([0, 0, 0]);
  });

  test("stays where it was sprayed while the metal under it moves", () => {
    const { car } = setup();
    const { body, doors } = buildMustangGeometry(model);
    const geometry = ownGeometry(body, finishesFor(MUSTANGS.white.trim));
    const at = geometry.getAttribute("position").array;
    const rest = geometry.getAttribute("rest").array;
    const before = rest.slice();
    expect(at).toEqual(before);
    const moved = new Float32Array(BODY_NODES * 3).fill(0.1);
    new Dents(geometry, PLACE, car.lattice, BODY_NODES).apply(moved, new Float32Array(BODY_NODES));
    expect(Math.abs(at[0] - before[0])).toBeGreaterThan(0.05);
    expect(rest).toEqual(before);
    // The next car off the line is whole. A door is held by its hinge and still lines up with the body.
    expect(body.geometry.getAttribute("position").array).toEqual(before);
    for (const door of doors) {
      const [hung, sprayed] = [door.geometry.getAttribute("position"), door.geometry.getAttribute("rest")];
      expect(sprayed.getZ(0) - hung.getZ(0)).toBeCloseTo(door.pivot[0], 5);
      expect(sprayed.getX(0) - hung.getX(0)).toBeCloseTo(-door.pivot[2], 5);
    }
  });

  test("has steel under it, except on the bumpers, the sills and the spoiler", () => {
    for (const { body, doors } of [model, phone].map(buildMustangGeometry)) {
      const at = body.geometry.getAttribute("rest");
      /** The share of the painted corners in a box, car space, that lie on plastic. */
      const plastic = (x: number[], y: number[]) => {
        const found = Array.from(body.plastic).filter(
          (_, i) => at.getZ(i) > x[0] && at.getZ(i) < x[1] && at.getY(i) > y[0] && at.getY(i) < y[1],
        );
        expect(found.length).toBeGreaterThan(3);
        return found.reduce((n, p) => n + p, 0) / found.length;
      };
      expect(plastic([2.2, 3], [0, 0.6])).toBe(1); // front bumper cover
      expect(plastic([-3, -2.15], [0, 0.6])).toBe(1); // rear bumper cover
      expect(plastic([-2.2, -1.9], [1.07, 2])).toBe(1); // spoiler
      expect(plastic([0.9, 1.8], [0.82, 2])).toBe(0); // bonnet
      expect(plastic([-1.4, -0.8], [0.45, 0.7])).toBe(0); // quarter panels
      expect(doors.length).toBe(2);
      for (const door of doors) expect(door.plastic.every((p) => p === 0)).toBe(true);
    }
  });

  test("breaks along the crests the panels are really folded into", () => {
    // The shader's own lines, run as script: the paint and the skin must agree on every fold.
    const lines = FOLDS_GLSL.match(/^ {2}float (?:x|y|z|a|b|h) = .*;$/gm)!;
    expect(lines.length).toBe(6);
    const code = lines.join("\n").replaceAll("float ", "const ").replace(/\b(sin|abs)\b/g, "Math.$1");
    const height = new Function("p", `${code}\nreturn h;`) as (p: { x: number; y: number; z: number }) => number;
    for (const [x, y, z] of [[2.1, 0.5, 0.3], [1.4, 0.9, -0.6], [-1.9, 0.7, 0.8], [0.2, 0.4, -0.9]])
      expect(height({ x: -z, y, z: x })).toBeCloseTo(foldAt(x, y, z), 9);
  });
});

describe("what is behind the Mustang's panels", () => {
  test("stays behind them when a corner of the nose is crushed", () => {
    const { v, car, hits } = setup(30, { x: 8.4 });
    drive(v, 8, (c) => Object.assign(c, { throttle: hits.length ? 0 : 1, handbrake: false, reverse: false }));
    expect(hits.length).toBeGreaterThan(0);
    const moved = new Float32Array(BODY_NODES * 3);
    car.shape(moved);
    for (const m of [model, phone]) {
      const { body } = buildMustangGeometry(m);
      const geometry = ownGeometry(body, finishesFor(MUSTANGS.white.trim));
      /** How much of the car's painted front has one of these sheets as the first thing you see. */
      const black = () => {
        const paint = seenFromAhead(geometry, 0, body.plastic.length);
        const liner = seenFromAhead(geometry, ...body.liner);
        const [before, after] = [seenFromAhead(geometry, 0, body.liner[0]), seenFromAhead(geometry, body.liner[1], Infinity)];
        const painted = paint.filter((z) => z > -Infinity).length;
        expect(painted).toBeGreaterThan(3000);
        const first = liner.filter((z, i) => paint[i] > -Infinity && z > Math.max(before[i], after[i]) + 0.004).length;
        return first / painted;
      };
      const whole = black();
      new Dents(geometry, PLACE, car.lattice, BODY_NODES, null, body.liner).apply(moved, car.lattice.damage);
      // Whole, that is the grille and the intakes. The same crash showed about five times as much
      // when these sheets were as coarse as they are modelled and bent like the panels.
      expect(whole).toBeLessThan(0.05);
      expect(black()).toBeLessThan(whole + 0.01);
    }
  });

  test("is cut finer so that it can bend, and is otherwise the sheet that was modelled", () => {
    for (const m of [model, phone]) {
      const part = m.find((p) => p.owner === "body" && p.material === "void")!;
      const [other, liner] = partLiners(part);
      const measure = (p: typeof part) => {
        const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
        let [area, longest] = [0, 0];
        for (let i = 0; i < p.index.length; i += 3) {
          [a, b, c].forEach((q, k) => q.fromArray(p.position, p.index[i + k] * 3));
          longest = Math.max(longest, a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
          area += b.sub(a).cross(c.sub(a)).length() / 2;
        }
        return { area, longest };
      };
      expect(measure(part).longest).toBeGreaterThan(1);
      expect(measure(liner).longest).toBeLessThan(0.301);
      expect(measure(other).area + measure(liner).area).toBeCloseTo(measure(part).area, 4);
    }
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

test("the phone's copy is the same car, with well under half the triangles", () => {
  const parts = (m: typeof model) => [...new Set(m.map((p) => `${p.owner} ${p.material}`))].sort();
  expect(parts(phone)).toEqual(parts(model));
  const triangles = (m: typeof model) => m.reduce((n, p) => n + (p.index.length / 3) * (p.owner === "wheel" ? 4 : 1), 0);
  expect(triangles(phone)).toBeLessThan(triangles(model) * 0.4);
  // As long, as tall and as wide, to a few millimetres.
  const reach = (m: typeof model) =>
    [0, 1, 2].flatMap((k) => {
      let [lo, hi] = [Infinity, -Infinity];
      for (const p of m)
        if (p.owner === "body")
          for (let i = k; i < p.position.length; i += 3) [lo, hi] = [Math.min(lo, p.position[i]), Math.max(hi, p.position[i])];
      return [lo, hi];
    });
  const full = reach(model);
  reach(phone).forEach((x, i) => expect(Math.abs(x - full[i])).toBeLessThan(0.006));
});

test("the dark under the car is darkest at the tyres and lies on the ground", () => {
  expect(skyHidden(0.757, 1.31)).toBeGreaterThan(0.95);
  expect(skyHidden(0, 0)).toBeGreaterThan(0.9);
  expect(skyHidden(1.5, 0)).toBeLessThan(0.2);
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  const slope = (x: number, z: number) => 0.05 * x - 0.03 * z;
  root.position.set(12, slope(12, -40), -40);
  root.rotation.set(0.03, 0.8, 0.02);
  const shade = new ContactShade();
  root.add(shade.mesh);
  shade.update(root, slope);
  root.updateMatrixWorld(true);
  const p = shade.mesh.geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const v = shade.mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(p, i));
    expect(v.y - slope(v.x, v.z)).toBeCloseTo(0.012, 4);
  }
  // In the air, or on its roof, it shades nothing.
  root.position.y += 1;
  shade.update(root, slope);
  expect(shade.mesh.visible).toBe(false);
  root.position.y -= 1;
  root.rotation.z = Math.PI;
  shade.update(root, slope);
  expect(shade.mesh.visible).toBe(false);
});

describe("the short way into a Mustang", () => {
  const roam = () => {
    const game = new Game({ visuals: false });
    game.setPaused(false);
    return game;
  };
  const camera = new THREE.PerspectiveCamera();
  const run = (game: Game, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) game.frame(1 / 60, { simulate: true, camera, establishing: false });
  };

  test("puts the player behind the wheel of the car they chose, without a key", () => {
    for (const id of ["SN-1", "SN-2"]) {
      const game = roam();
      expect(game.takeWheel(id)).toBe(true);
      // They are at the door, on their feet: the game still has to let them in.
      expect(game.interaction.state).toBe(GameplayState.OnFoot);
      run(game, 6);
      expect(game.interaction.state).toBe(GameplayState.Driving);
      expect(game.interaction.driven?.id).toBe(id);
    }
  });

  test("a tap on the view button puts a touch player behind the driver's eyes, and back", () => {
    const game = roam();
    game.takeWheel("SN-1");
    run(game, 6);
    for (const inside of [true, false]) {
      game.input.virtual.viewRequested = true;
      run(game, 1);
      expect(game.camera.firstPerson).toBe(inside);
    }
  });

  test("asks once: getting out again leaves them on foot", () => {
    const game = roam();
    game.takeWheel("SN-1");
    run(game, 6);
    game.input.virtual.interactRequested = true;
    run(game, 6);
    expect(game.interaction.state).toBe(GameplayState.OnFoot);
    run(game, 3);
    expect(game.interaction.state).toBe(GameplayState.OnFoot);
  });

  test("is refused for a car that is not there, and in a scenario", () => {
    const game = roam();
    expect(game.takeWheel("SN-9")).toBe(false);
    game.roam.startRace();
    expect(game.takeWheel("SN-1")).toBe(false);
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

test("a helmeted driver fits under the soft top", () => {
  const { driver } = MUSTANG_SPEC.seats;
  const pose = new CharacterAnimator().update(1 / 60, {
    speed: 0, grounded: true, airTime: 0, verticalVelocity: 0, turnRate: 0, seatWeight: 1, steer: 0,
    seat: { pelvis: driver, cockpit: MUSTANG_SPEC.cockpit, turn: 0 },
  }); // prettier-ignore
  // Crown of the helmet, up the joints as CharacterVisual hangs them.
  const crown = new THREE.Vector3(0, 0.224, -0.008)
    .applyEuler(new THREE.Euler(pose.headPitch, 0, 0))
    .add(new THREE.Vector3(0, 0.61, 0))
    .applyEuler(new THREE.Euler(pose.spinePitch, 0, 0))
    .add(new THREE.Vector3(driver[0], driver[1] + 0.08, driver[2]));
  // The lowest of the car's roof within a hand's breadth of it. The model is x forward, z right.
  let roof = Infinity;
  for (const part of model)
    for (let i = 0; i < part.position.length; i += 3) {
      const [x, y, z] = [part.position[i], part.position[i + 1], part.position[i + 2]];
      if (y > 1.2 && Math.hypot(x - crown.z, -z - crown.x) < 0.15) roof = Math.min(roof, y);
    }
  expect(roof).toBeLessThan(1.4);
  expect(crown.y).toBeLessThan(roof - 0.005);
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
