import { describe, expect, test } from "bun:test";
import * as T from "three";
import { struts } from "../src/game/joyride/chassis";
import { GATES, STREET } from "../src/game/joyride/course";
import { addCrater, roadHeight } from "../src/game/joyride/craters";
import { gloss, nextGate } from "../src/game/joyride/gloss";
import { primitives, sceneryBatch } from "../src/game/joyride/sceneryBatch";
import { newRun, step } from "../src/game/joyride/simulation";
import { asphalt, noiseTile } from "../src/game/joyride/sunset";
import { trackside } from "../src/game/joyride/trackside";
import { nitro, RaceArt, underCar } from "../src/game/joyride/vehicleLights";
import { roadFinish } from "../src/game/effects/RoadFinish";
import { WHEEL } from "../src/game/vehicles/mustang/body";
import { skyHidden, underBody } from "../src/game/vehicles/mustang/ContactShade";
import { MUSTANGS } from "../src/game/vehicles/mustang/spec";
import { paintMaterial } from "../src/game/vehicles/mustang/materials";
import { driver, PASSIVE } from "./joyride-helpers";

const CORNERS = [WHEEL.frontX, WHEEL.rearX].flatMap((z) => [
  [WHEEL.track, z],
  [-WHEEL.track, z],
]);

/** Height of the bottom of each tyre above the level road, for a body drawn at `pose`. */
function tyres(pose: T.Object3D, travel: readonly number[]) {
  return CORNERS.map(
    ([x, z], i) =>
      new T.Vector3(x, travel[i], z).applyQuaternion(pose.quaternion).add(pose.position).y,
  );
}

describe("the car stands on the road", () => {
  test("a body that rolls, dives and lifts leaves its wheels where they were", () => {
    const state = newRun();
    const body = new T.Object3D();
    const wheels = struts();
    for (const [pitch, roll, heave] of [
      [0, 0, 0],
      [0.03, -0.02, 0.02],
      [-0.025, 0.03, -0.02],
    ]) {
      body.position.y = heave;
      body.rotation.set(pitch, 0, roll, "YXZ");
      let travel: readonly number[] = [];
      for (let i = 0; i < 60; i++) travel = wheels(state, body, 1 / 60);
      for (const y of tyres(body, travel)) expect(Math.abs(y)).toBeLessThan(0.003);
    }
  });

  test("wheels go down into a hole, and never further than the springs let them", () => {
    const state = newRun("arcade", true);
    Object.assign(state.car, { s: 105, speed: 16 });
    addCrater(state, 140, 2.4, 95);
    const body = new T.Object3D();
    const wheels = struts();
    const drive = driver(PASSIVE);
    let deepest = 0,
      lopsided = 0;
    while (state.car.s < 150 && state.elapsed < 10) {
      step(state, drive(state));
      if (state.heli) state.heli.next = 1e9;
      body.position.y = state.car.y;
      const travel = wheels(state, body, 1 / 120);
      // The hole is to the right of the car's middle, and the right wheels find it.
      lopsided = Math.max(lopsided, travel[0] - travel[1], travel[2] - travel[3]);
      for (const t of travel) {
        expect(t).toBeGreaterThanOrEqual(-0.09);
        expect(t).toBeLessThanOrEqual(0.1);
        deepest = Math.min(deepest, t);
      }
    }
    expect(roadHeight(state, 140, 2.4)).toBeLessThan(-0.1);
    expect(deepest).toBeLessThan(-0.03);
    expect(lopsided).toBeGreaterThan(0.01);
  });

  test("in the air there is nothing to stand on, so the wheels hang", () => {
    const state = newRun();
    state.airtime = 0.3;
    const body = new T.Object3D();
    body.position.y = 3;
    const wheels = struts();
    const first = [...wheels(state, body, 1 / 60)];
    let travel: readonly number[] = first;
    for (let i = 0; i < 60; i++) travel = wheels(state, body, 1 / 60);
    for (let i = 0; i < 4; i++) {
      expect(travel[i]).toBeCloseTo(-0.09, 3);
      // They drop. They do not jump.
      expect(first[i]).toBeGreaterThan(-0.09);
    }
  });

  test("the road is darkest under the tyres, and lit again a step from the car", () => {
    for (const [x, z] of CORNERS) {
      expect(skyHidden(x, z)).toBeGreaterThan(0.95);
      expect(skyHidden(x, z)).toBeGreaterThan(underBody(0, 0));
    }
    expect(skyHidden(1.5, 0)).toBeLessThan(0.25);
    const art = new RaceArt();
    const { image } = art.footprint as T.DataTexture;
    const { data, width, height } = image as { data: Uint8Array; width: number; height: number };
    // Three metres by six, the front of the car at the top.
    const dark = (x: number, z: number) =>
      data[
        (Math.floor((0.5 - z / 6) * height) * width + Math.floor((x / 3 + 0.5) * width)) * 4 + 3
      ];
    for (const [x, z] of CORNERS) expect(dark(x, z)).toBeGreaterThan(240);
    expect(dark(1.45, 0)).toBeLessThan(70);
    art.dispose();
  });

  test("the shade lies over the glow under the car, and fades as the car leaves the road", () => {
    const art = new RaceArt();
    const body = new T.Group();
    const { floor, neon, place } = underCar(art, body, true, false);
    const shade = floor.getObjectByName("contact-shade") as T.Mesh<
      T.BufferGeometry,
      T.MeshBasicMaterial
    >;
    const { car } = newRun();
    place(car);
    const onRoad = shade.material.opacity;
    expect(shade.renderOrder).toBeGreaterThan(neon.renderOrder);
    expect(onRoad).toBeGreaterThan(0.9);
    place({ ...car, y: 2 });
    expect(shade.material.opacity).toBeLessThan(onRoad / 2);
    art.dispose();
  });
});

test("the biggest drop of dirt still fits its cell, so none has a straight edge", () => {
  const paint = paintMaterial(MUSTANGS.white.trim, true);
  const shader = {
    uniforms: {},
    vertexShader: T.ShaderLib.physical.vertexShader,
    fragmentShader: T.ShaderLib.physical.fragmentShader,
  };
  paint.onBeforeCompile(shader as never, null as never);
  const read = (find: RegExp) => Number(shader.fragmentShader.match(find)![1]);
  const biggest = read(/float r = mix\( [\d.]+, ([\d.]+),/);
  const margin = read(/\( 1\. - ([\d.]+) \* r \);/);
  const wobble = read(/\( 1\. \+ ([\d.]+) \* sin/);
  const soft = read(/max\( px \* [\d.]+, r \* ([\d.]+) \)/);
  for (let r = 0; r <= biggest; r += biggest / 20) {
    const furthest = (1 - margin * r) / 2 + (r * (1 + soft)) / (1 - wobble);
    expect(1 - margin * r).toBeGreaterThanOrEqual(0);
    expect(furthest).toBeLessThanOrEqual(0.5);
  }
  paint.dispose();
});

describe("the street in the paint", () => {
  test("lamps, neon and tunnels stand where the paint and the road look for them", () => {
    const { lamp, fin, rib } = STREET;
    const [start] = GATES[0];
    const parts = primitives(true);
    const placed: { s: number; x: number; y: number }[] = [];
    const kit = sceneryBatch(parts);
    let s = 0;
    const listen = {
      ...kit,
      site(at: number, ...rest: unknown[]) {
        s = at;
        return (kit.site as (...a: unknown[]) => unknown)(at, ...rest);
      },
      box(x: number, y: number, ...rest: unknown[]) {
        // Only what glows is reflected.
        if (rest[5] === true) placed.push({ s, x, y });
        return (kit.box as (...a: unknown[]) => unknown)(x, y, ...rest);
      },
    } as typeof kit;
    trackside(listen, start - 40, start + 40);
    const found = (at: (p: { s: number; x: number; y: number }) => boolean) =>
      placed.filter(at).length;
    const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
    for (const side of [-1, 1]) {
      expect(found((p) => near(p.x, side * lamp.x) && near(p.y, lamp.y))).toBeGreaterThan(1);
      expect(found((p) => near(p.x, side * rib.x) && near(p.y, rib.y))).toBeGreaterThan(5);
    }
    for (const p of placed) {
      if (near(p.y, lamp.y)) expect(p.s % lamp.gap).toBe(0);
      if (near(p.y, rib.y) && near(Math.abs(p.x), rib.x)) expect((p.s - start) % rib.gap).toBe(0);
      if (near(p.y, fin.y) && near(Math.abs(p.x), fin.x + 0.12))
        expect((p.s - fin.first) % fin.gap).toBe(0);
    }
    const tile = noiseTile(),
      detail = roadFinish();
    const road = asphalt(tile, detail, null);
    for (const v of [lamp.x, lamp.y, lamp.gap, fin.x, fin.y, fin.gap, fin.first])
      expect(road.material.fragmentShader).toContain(v.toFixed(3));
    road.geometry.dispose();
    road.material.dispose();
    tile.dispose();
    detail.dispose();
  });

  test("the tunnel in the paint is the one you are in, then the next", () => {
    const [first, second] = GATES;
    expect(nextGate(0)).toBe(first);
    expect(nextGate((first[0] + first[1]) / 2)).toBe(first);
    expect(nextGate(first[1] + 40)).toBe(second);
    expect(nextGate(1e5)).toBe(GATES.at(-1)!);
  });

  test("the car's own shader is kept, and only its own materials are taught", () => {
    const paint = paintMaterial(MUSTANGS.white.trim, true);
    const other = new T.MeshStandardMaterial();
    const plain = paint.customProgramCacheKey();
    const car = new T.Group();
    car.add(new T.Mesh(new T.BoxGeometry(), [paint]), new T.Mesh(new T.BoxGeometry(), other));
    const untouched = other.onBeforeCompile;
    const place = gloss(car, { haze: new T.Color(), storm: new T.Vector3() });
    expect(other.onBeforeCompile).toBe(untouched);
    expect(paint.customProgramCacheKey()).not.toBe(plain);
    const shader = {
      uniforms: {} as Record<string, T.IUniform>,
      vertexShader: T.ShaderLib.physical.vertexShader,
      fragmentShader: T.ShaderLib.physical.fragmentShader,
    };
    paint.onBeforeCompile(shader as never, null as never);
    // A three.js upgrade that renames either hook would drop this without an error.
    expect(shader.fragmentShader).toContain("vec3 jrMirror(");
    expect(shader.fragmentShader).toContain("clearcoatRadiance=mix(");
    expect(shader.fragmentShader).toContain("muFan");
    const { car: rider } = newRun();
    place({ ...rider, s: GATES[0][0] + 5, x: 1.5 });
    expect(shader.uniforms.streetAt.value.toArray()).toEqual([1.5, GATES[0][0] + 5, 0]);
    expect(shader.uniforms.streetGate.value.toArray()).toEqual([...GATES[0]]);
    const { z, w } = shader.uniforms.street.value;
    expect(Math.hypot(z, w)).toBeCloseTo(1, 6);
  });
});

test("the nitro flames hold still for anyone who asked for less motion", () => {
  const art = new RaceArt();
  const body = new T.Group();
  const burn = nitro(art, body, new T.Group(), true);
  const flame = () => {
    const tips: T.Mesh[] = [];
    body.traverse((o) => {
      if (o instanceof T.Mesh && o.visible && o.material instanceof T.ShaderMaterial) tips.push(o);
    });
    return tips.map((t) => [t.scale.z, (t.material as T.ShaderMaterial).uniforms.clock.value]);
  };
  burn.update(true, 1.23, true);
  const still = flame();
  expect(still).toHaveLength(2);
  burn.update(true, 4.56, true);
  expect(flame()).toEqual(still);
  burn.update(true, 4.56, false);
  expect(flame()).not.toEqual(still);
  art.dispose();
});
