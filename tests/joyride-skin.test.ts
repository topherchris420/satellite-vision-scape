import { expect, test } from "bun:test";
import { BufferGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, Vector3 } from "three";
import { newRush } from "../src/game/joyride/simulation";
import { RaceArt } from "../src/game/joyride/vehicleLights";
import { suspensionArt } from "../src/game/joyride/suspensionArt";
import { CARS, launch } from "../src/game/joyride/wreck";
import { frameTexture } from "../src/game/joyride/fleetSkin";
import { newFrame, SECTORS, SHELL } from "../src/game/joyride/structure";
import { wheelSkin } from "../src/game/joyride/wheelSkin";

test("a folded rim, crushed tread and bent sidewall affect only the struck wheel", () => {
  const source = new BufferGeometry();
  // Include a vertex whose angle rounds to exactly one turn at float32 precision.
  source.setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        0.07, 0.32, -1e-10, 0.08, 0.21, 0, 0.08, 0, 0.32, -0.08, -0.32, 0, -0.07, 0.32, 0, 0.02,
        0.05, 0,
      ],
      3,
    ),
  );
  source.computeVertexNormals();
  const original = source.getAttribute("position").array.slice();
  const { g, apply } = wheelSkin(source, 0.32);
  const [a, b] = newFrame("mustang").wheels;
  a.radial[0] = 0.03;
  a.lateral[0] = 0.015;
  a.rubber[0] = 0.036;
  a.shear[0] = 0.009;
  a.work = 1000;
  apply(a);
  const p = g.getAttribute("position");
  expect(p.array.every(Number.isFinite)).toBe(true);
  expect(p.getY(0)).toBeCloseTo(0.32 - 0.03 * 0.68 - 0.036, 6);
  expect(p.getY(1)).toBeCloseTo(0.18, 6);
  expect(p.getX(0)).toBeGreaterThan(0.09);
  expect(p.getZ(2)).toBeCloseTo(0.32, 6);
  expect(p.getY(5)).toBeCloseTo(0.05, 6);
  expect(source.getAttribute("position").array).toEqual(original);
  apply(b);
  expect(p.array).toEqual(original);
  expect(g.getAttribute("normal").array).toEqual(source.getAttribute("normal").array);
  source.dispose();
  g.dispose();
});

test("independent fleet instances receive chassis, last axle and rotating belt data", () => {
  const f = newFrame("truck"),
    wheel = f.wheels[5];
  const { map, write } = frameTexture(3);
  f.offset[89] = -0.45;
  f.net.damage[29] = 0.31;
  f.offset[wheel.outer * 3] = -0.02;
  f.offset[wheel.inner * 3] = -0.04;
  wheel.angle = 1.22;
  wheel.camber = 0.33;
  wheel.pressure = 0;
  wheel.shear[15] = -0.016;
  wheel.radial[15] = 0.01;
  write(1, f);
  write(2, newFrame("truck"));
  const stride = map.image.width * 4;
  const data = map.image.data as Float32Array;
  expect(data.slice(0, stride).every((v) => v === 0)).toBe(true);
  expect(data[stride + 29 * 4 + 2]).toBeCloseTo(-0.45);
  expect(data[stride + 29 * 4 + 3]).toBeCloseTo(0.31);
  const start = stride + 4 * (SHELL + 5 * (2 + SECTORS));
  expect(data[start]).toBeCloseTo(-0.03);
  expect(data[start + 3]).toBeCloseTo(1.22);
  expect(data[start + 5]).toBeCloseTo(0.33);
  expect(data[start + 6]).toBe(0);
  expect(data[2 * stride - 4]).toBeCloseTo(0.01);
  expect(data[2 * stride - 1]).toBeCloseTo(-0.016);
  expect(data[3 * stride - 1]).toBe(0);
  map.dispose();
});

test("the axle, radius arm and floor rails stay behind the painted wheel faces", () => {
  const art = new RaceArt();
  const draw = suspensionArt(art, art.root, false);
  const state = newRush("arcade", false);
  const w = launch(state, "mustang", state.car, {
    along: 0,
    across: 0,
    up: 0,
    pitch: 0,
    roll: 0,
    yaw: 0,
  });
  draw(state);
  const rods = art.root.getObjectByName("Control arms, axles and dampers") as InstancedMesh;
  const inverse = w.body.turn.clone().invert();
  const model = new Matrix4();
  const point = new Vector3();
  const { track, radius, axles, lift } = CARS.mustang;
  let tested = 0;
  for (let i = 0; i < rods.count; i++) {
    rods.getMatrixAt(i, model);
    for (const y of [-0.5, 0, 0.5]) {
      point.set(0, y, 0).applyMatrix4(model).sub(w.body.p).applyQuaternion(inverse);
      for (const z of axles) {
        if (Math.hypot(point.y + lift - radius, point.z - z) > radius * 0.65) continue;
        tested++;
        expect(Math.abs(point.x)).toBeLessThan(track + 0.025);
      }
    }
  }
  expect(tested).toBeGreaterThan(20);
  art.dispose();
});
