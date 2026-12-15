import { expect, test } from "bun:test";
import * as THREE from "three";
import { Run, Car, DT } from "../src/game/proving/Simulation";
import { Course, point, locate, LAP } from "../src/game/proving/Course";
import { Skin, warp } from "../src/game/proving/Skin";

const finite = (a: Car) => {
  const p = a.p;
  expect(
    [
      p.x,
      p.y,
      p.z,
      p.yaw,
      p.pitch,
      p.roll,
      p.vx,
      p.vy,
      p.vz,
      p.yawRate,
      p.contact,
      ...a.body.nodes.flatMap((n) => [n.x, n.y, n.z, n.vx, n.vy, n.vz]),
    ].every(Number.isFinite),
  ).toBe(true);
  expect(p.contact).toBeWithin(0, 1.001);
};
function ticks(r: Run, seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    r.tick();
    if (i % 60 === 0) for (const a of r.cars) finite(a);
  }
}
test("baked road, tyres and painted surface agree on both lanes around the loop", () => {
  const c = new Course();
  expect(LAP).toBeWithin(3700, 4200);
  for (let s = 0; s < LAP; s += 11) {
    for (const side of [-1.85, 1.85]) {
      const p = point(s, side),
        q = locate(p.x, p.z);
      expect(Math.abs(q.lane - side)).toBeLessThan(0.06);
      expect(Math.abs(c.heightAt(p.x, p.z) - p.y)).toBeLessThan(0.05);
    }
  }
});
test("settled, accelerating, braking, cornering and slope loads do not cause failure", () => {
  const r = new Run("coast"),
    a = r.player;
  ticks(r, 30);
  expect(a.p.speed).toBe(0);
  r.input.keyDown("KeyW");
  ticks(r, 4);
  expect(a.p.speed).toBeGreaterThan(20);
  r.input.keyUp("KeyW");
  r.input.keyDown("KeyS");
  ticks(r, 2);
  expect(a.p.speed).toBeLessThan(12);
  r.input.releaseAll();
  const slope = point(520, 1.85);
  a.place(slope.x, slope.z, slope.yaw);
  ticks(r, 12);
  expect(a.p.speed).toBeLessThan(0.1);
  a.place(-77, 40, 0, 8);
  r.input.keyDown("KeyA");
  ticks(r, 3);
  expect(Math.abs(a.p.yaw)).toBeGreaterThan(0.6);
  expect(a.body.broken + a.body.yielded).toBe(0);
  expect(Math.max(...a.body.nodes.map((n) => n.distortion))).toBeLessThan(0.04);
});
test("fixed step agrees across schedules, stalls bounded, bullet time uses fewer ticks", () => {
  const start = () => {
    const r = new Run("trial");
    r.input.keyDown("KeyW");
    return r;
  };
  const a = start(),
    b = start(),
    c = start();
  c.slow = true;
  for (let i = 0; i < 180; i++) {
    a.advance(1 / 60);
    b.advance(i % 2 ? 1 / 120 : 1 / 40);
    c.advance(1 / 60);
  }
  expect(a.player.p.z).toBeCloseTo(b.player.p.z, 7);
  expect(a.progress).toBeGreaterThan(25);
  expect(c.time).toBeLessThan(0.7);
  a.advance(2);
  expect(a.elapsed).toBeLessThanOrEqual(0.1);
  expect(a.accumulator).toBeLessThan(DT);
});
test("60 mph wall strike retains at least 15 cm local crush without crossing the concrete face", () => {
  const r = new Run("wall"),
    a = r.player;
  a.place(-24, 89, 0, 26.8224);
  const mesh = new THREE.BoxGeometry(1.8, 0.66, 4.78),
    untouched = mesh.clone();
  mesh.translate(0, 0.85, 0);
  const update = warp(mesh, a.body),
    base = mesh.getAttribute("position").array.slice();
  let max = -Infinity;
  for (let i = 0; i < 360; i++) {
    r.tick();
    finite(a);
    max = Math.max(max, a.p.z + a.car.spec.collider.centerZ + a.car.spec.collider.halfLength);
  }
  expect(max).toBeLessThanOrEqual(92.201);
  expect(a.body.yielded).toBeGreaterThan(4);
  const crush = () =>
    Math.max(...a.body.nodes.filter((n) => !n.part && n.oz > 2).map((n) => n.oz - n.z));
  const initial = crush();
  expect(initial).toBeGreaterThan(0.15);
  expect(a.body.damage.rear).toBeLessThan(0.1);
  ticks(r, 3);
  expect(crush()).toBeCloseTo(initial, 5);
  update();
  const after = mesh.getAttribute("position").array;
  expect(Math.max(...after.map((v, i) => (i % 3 === 2 ? base[i] - v : 0)))).toBeGreaterThan(0.14);
  expect(untouched.getAttribute("position").getZ(0)).toBeCloseTo(2.39, 4);
  expect(a.car.spec.collider.halfLength).toBeLessThan(2.4);
  expect(a.body.released.has("hood")).toBe(true);
  expect(a.body.mounts.get("hood")!.links.every((b) => b.broken)).toBe(true);
  expect(a.fragments.some((f) => f.part === "hood" && f.sleep)).toBe(true);
});
test("two equally configured cars exchange momentum and both deform", () => {
  const r = new Run("coast"),
    a = r.player,
    b = new Car(r, "peer");
  r.cars.push(b);
  a.place(-1.85, 0, 0, 29);
  b.place(-1.85, 6, Math.PI, 22);
  for (let i = 0; i < 32; i++) {
    a.step();
    b.step();
  }
  expect(a.p.vz).toBeLessThan(4);
  expect(b.p.vz).toBeGreaterThan(4);
  for (const c of [a, b]) {
    finite(c);
    expect(c.body.yielded).toBeGreaterThan(0);
    expect(c.body.damage.front).toBeGreaterThan(0.5);
  }
});
test("a cold tank leak leaves a trail, ignition consumes it, reset matches fresh inputs", () => {
  const r = new Run("wall");
  for (let j = 0; j < 4; j++) {
    const a = r.player;
    a.place(-24, 89, 0, 26.8224);
    ticks(r, 0.32);
    expect(a.leak).toBeGreaterThan(0);
    expect(a.slicks.length).toBeGreaterThan(0);
    expect(a.fire).toBe(0);
    ticks(r, 5);
    expect(a.fuel).toBeLessThan(48);
    expect(a.slicks.some((s) => s.burning)).toBe(true);
    expect(a.disabled).toBe(true);
    expect(a.temp).toBeGreaterThan(115);
    r.slow = true;
    r.advance(0.041);
    r.reset();
    expect(r.course.world.dynamicCount).toBe(1);
    expect(r.accumulator).toBe(0);
    expect(r.slow).toBe(false);
    expect(r.player.fragments.length + r.player.slicks.length).toBe(0);
    expect(r.player.body.beams.every((b) => b.length === b.rest && !b.broken)).toBe(true);
    expect(r.player.body.nodes.every((n) => !n.distortion && !n.vx && !n.vy && !n.vz)).toBe(true);
  }
  const fresh = new Run("wall");
  for (const run of [r, fresh]) {
    run.input.keyDown("KeyW");
    ticks(run, 3);
  }
  expect(r.player.p.z).toEqual(fresh.player.p.z);
  expect(r.player.rpm).toEqual(fresh.player.rpm);
});
test("bent front mount changes grip, pull, wheel support and acceleration", () => {
  const r = new Run("coast"),
    base = new Run("coast");
  r.player.body.strike(0.85, 0.5, 1.5, -1, 0, 0, 12);
  ticks(r, 2);
  for (const run of [base, r]) {
    run.input.keyDown("KeyW");
    ticks(run, 1.2);
  }
  const a = r.player;
  expect(a.p.dynamics!.grip[0]).toBeLessThan(0.7);
  expect(a.p.dynamics!.sag[0]).toBeGreaterThan(0.05);
  expect(Math.abs(a.p.steerAngle)).toBeGreaterThan(0.01);
  expect(a.p.speed).toBeLessThan(base.player.p.speed);
});
test("cooling damage progressively limits power with equivalent throttle", () => {
  const a = new Run("wall"),
    b = new Run("wall");
  a.player.body.damage.cooling = 1;
  ticks(a, 13);
  ticks(b, 13);
  for (const r of [a, b]) {
    r.input.keyDown("KeyW");
    ticks(r, 2);
  }
  expect(a.player.temp).toBeGreaterThan(115);
  expect(a.player.p.speed).toBeLessThan(b.player.p.speed * 0.82);
});
test("breakaway course drops only impacted colliders, then resets", () => {
  const r = new Run("breach");
  r.input.keyDown("KeyW");
  ticks(r, 5.4);
  expect(r.broken.map((p) => p.kind)).toEqual(["pole", "steel"]);
  const removed = r.broken.slice();
  for (const o of removed) expect(o.collider.enabled).toBe(false);
  expect(r.player.fragments.length).toBeGreaterThanOrEqual(2);
  expect(r.player.p.z).toBeGreaterThan(167);
  r.reset();
  for (const o of removed) expect(o.collider.enabled).toBe(true);
});
test("patrol attempts require approach and physical contact, player reset preserves patrol damage", () => {
  const r = new Run("pursuit");
  r.input.keyDown("KeyW");
  ticks(r, 3);
  expect(r.pitContacts).toBe(0);
  let yaw = 0;
  for (let i = 0; i < 720; i++) {
    r.tick();
    yaw = Math.max(yaw, Math.abs(r.player.p.yawRate));
  }
  expect(r.attackTime).toBeGreaterThan(0.1);
  expect(r.pitContacts).toBeGreaterThan(0);
  expect(yaw).toBeGreaterThan(0.2);
  const ai = r.cars[1];
  ai.body.damage.cooling = 0.86;
  r.reset();
  expect(ai.body.damage.cooling).toBe(0.86);
  expect(r.course.world.dynamicCount).toBe(3);
  r.dispose();
  expect(r.course.world.dynamicCount).toBe(0);
});
test("ramp launches and settles with finite wheel travel", () => {
  const r = new Run("jump");
  r.input.keyDown("KeyW");
  let airtime = 0;
  for (let i = 0; i < 1030; i++) {
    r.tick();
    if (r.player.p.contact < 0.05) airtime += DT;
    if (i % 15 === 0) finite(r.player);
  }
  expect(airtime).toBeGreaterThan(0.25);
  expect(r.player.p.contact).toBeGreaterThan(0.4);
});
test("door transition clears driver inputs, requires proximity and leaves parked car stationary", () => {
  const r = new Run("coast");
  r.input.keyDown("KeyW");
  expect(r.interact()).toBe(true);
  expect(r.input.isDown("forward")).toBe(false);
  r.input.keyDown("KeyD");
  ticks(r, 1.5);
  expect(r.player.p.speed).toBe(0);
  expect(r.interact()).toBe(false);
  r.walker.teleport(-3.6, 0, 0);
  expect(r.interact()).toBe(true);
  r.input.keyDown("KeyW");
  ticks(r, 1);
  expect(r.interact()).toBe(false);
});
test("traffic stays on course through the first headland and slows behind a stopped lead", () => {
  const r = new Run("traffic");
  ticks(r, 25);
  for (const car of r.cars.slice(1)) {
    expect(Math.abs(car.road.lane - car.lane)).toBeLessThan(1.1);
    expect(car.body.broken).toBe(0);
    expect(car.p.speed).toBeGreaterThan(12);
  }
  const follower = r.cars[1];
  const q = point(follower.road.s + 45, follower.lane);
  r.player.place(q.x, q.z, q.yaw);
  ticks(r, 6);
  expect(follower.p.speed).toBeLessThan(2);
  expect(follower.body.yielded + r.player.body.yielded).toBe(0);
  expect(Math.hypot(follower.p.x - q.x, follower.p.z - q.z)).toBeGreaterThan(6);
});

test("a rendered crash leaves peer buffers intact and rebuilds pristine normals on recovery", () => {
  const scene = new THREE.Scene(),
    r = new Run("wall", true);
  const a = r.player,
    peer = new Car(r, "SF-09");
  peer.place(-48, 0);
  const skin = new Skin(a, scene);
  const metal = (c: Car) =>
    c.car.frame.children
      .filter((v): v is THREE.Mesh => v instanceof THREE.Mesh)
      .sort(
        (a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count,
      )[0].geometry;
  const source = metal(a),
    other = metal(peer);
  expect(source).not.toBe(other);
  const base = source.attributes.position.array.slice();
  const normals = source.attributes.normal.array.slice();
  const peerBase = other.attributes.position.array.slice();
  a.place(-24, 89, 0, 26.8224);
  ticks(r, 2);
  a.car.frameUpdate(DT, 1);
  skin.update(true, 2);
  expect(source.attributes.position.array).not.toEqual(base);
  expect(other.attributes.position.array).toEqual(peerBase);
  expect(a.car.visual!.panels.hood.visible).toBe(false);
  skin.dispose();
  r.reset();
  expect(metal(r.player).attributes.position.array).toEqual(base);
  expect(metal(r.player).attributes.normal.array).toEqual(normals);
  expect(r.player.car.visual!.panels.hood.visible).toBe(true);
  peer.dispose();
  r.dispose();
  expect(scene.children.length).toBe(0);
});

test("a trial can be driven to the line through the same virtual axes as touch", () => {
  const r = new Run("trial");
  const limit = (x: number) => Math.min(1, Math.max(-1, x));
  for (let i = 0; i < 24000 && !r.finished; i++) {
    const p = r.player.p,
      target = point(r.player.road.s + 15, -1.85);
    const delta = p.yaw - Math.atan2(target.x - p.x, target.z - p.z);
    r.input.virtual.moveX = limit(
      Math.atan2(Math.sin(delta), Math.cos(delta)) * 3.6 + p.yawRate * 0.34,
    );
    r.input.virtual.moveY = limit((21 - p.speed) * 0.45);
    r.tick();
  }
  expect(r.finished).toBeWithin(180, 200);
  expect(r.player.body.broken).toBe(0);
  expect(Math.abs(r.player.p.z)).toBeLessThan(0.25);
  const result = r.finished;
  ticks(r, 1);
  expect(r.time).toBe(result);
});
