import { describe, expect, test } from "bun:test";
import { Quaternion, Vector3 } from "three";
import { cockpitEye } from "../src/game/joyride/mounted";
import { Acoustics, Motion, Ray, SOUND_SPEED } from "../src/game/joyride/sound/acoustics";
import { Cabin } from "../src/game/joyride/sound/cabin";
import { STRIDE } from "../src/game/joyride/sound/hrtf";
import { readModel } from "../src/game/vehicles/mustang/model";

const zero = new Vector3();
const car = { position: zero, quaternion: new Quaternion() };
const eye = cockpitEye.clone();
const ahead = new Quaternion(0, 1, 0, 0);
const state = { car: { s: 0 }, water: 0, takedown: null };

function direct(direction: Vector3, view = "Cockpit", own = false, turn = 0) {
  const scene = new Acoustics();
  const camera = {
    position: eye,
    quaternion: ahead
      .clone()
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn)),
  };
  scene.begin(state, camera, 0.02, view, 1, 1, car);
  const source = new Motion();
  source.move(eye.clone().addScaledVector(direction.clone().normalize(), 12), 0);
  const ray = new Ray();
  scene.paths(source, { radius: 12, level: Math.SQRT2, own }, ray, new Ray(), new Ray());
  return ray;
}

const sample = (ray: Ray) => {
  const fields = new Float32Array(STRIDE);
  ray.write(fields, 0, 1, 0, 48000, 1);
  return fields;
};

describe("listening in the Mustang", () => {
  test("the open windows pass the side of a drive-by, glass, canvas and metal have different losses", () => {
    for (const sign of [1, -1]) {
      const door = direct(new Vector3(sign, 0, 0));
      const outside = direct(new Vector3(sign, 0, 0), "Chase");
      expect(door.monoGain).toBeCloseTo(outside.monoGain, 6);
      expect(door.monoCutoff).toBeCloseTo(outside.monoCutoff, 6);
      expect(door.delay).toBeCloseTo(12 / SOUND_SPEED, 8);
    }
    const front = direct(new Vector3(0, 0, 1));
    const rear = direct(new Vector3(0, 0, -1));
    const roof = direct(new Vector3(0, 1, 0));
    const footwell = direct(new Vector3(0, -1, 0));
    for (const glass of [front, rear]) {
      expect(glass.monoGain).toBeGreaterThan(roof.monoGain);
      expect(glass.monoCutoff).toBeGreaterThan(roof.monoCutoff);
      expect(glass.monoCutoff).toBeLessThan(4400);
    }
    expect(roof.monoCutoff).toBeGreaterThan(footwell.monoCutoff);
    const own = direct(new Vector3(0, -1, 0), "Cockpit", true);
    expect(own.monoGain).toBeGreaterThan(2 * footwell.monoGain);
    expect(own.monoCutoff).toBeGreaterThan(2 * footwell.monoCutoff);
  });

  test("a pillar, a passing body and head rotation affect the correct ears", () => {
    const d = new Vector3(0.8, 0, 1);
    const ray = direct(d);
    const before = sample(ray);
    expect(before[5]).toBeLessThan(before[4]);
    expect(before[16]).toBeGreaterThan(before[3]);
    ray.screen(1, 0);
    const after = sample(ray);
    expect(after[4]).toBeCloseTo(before[4] * 0.42, 5);
    expect(after[5]).toBeCloseTo(before[5], 6);
    expect(after[3]).toBeGreaterThan(before[3]);
    expect(after[16]).toBeCloseTo(before[16], 5);
    expect(direct(d, "Cockpit", false, Math.PI).shadedEar).toBe(-1);
  });

  test("a travelling cabin follows the car at emission, including a yawed or banked chassis", () => {
    const cabin = new Cabin();
    const position = new Vector3(231, 3, -1186);
    const quaternion = new Quaternion().setFromAxisAngle(new Vector3(1, 7, 1).normalize(), 2.2);
    const mounted = eye.clone().applyQuaternion(quaternion).add(position);
    const speed = new Vector3(0, 0, 65).applyQuaternion(quaternion);
    expect(cabin.begin({ position, quaternion }, mounted, speed, mounted, mounted)).toBe(true);
    const test = (velocity: number) => {
      const ray = new Ray();
      ray.gain = 1;
      ray.cutoff = 20500;
      const emitted = new Vector3(7, 0, 0)
        .applyQuaternion(quaternion)
        .add(mounted)
        .addScaledVector(speed, -velocity);
      cabin.transmit(ray, emitted, velocity, false);
      return ray;
    };
    expect(test(0.025).monoCutoff).toBeCloseTo(test(0).monoCutoff, 5);
    expect(cabin.begin(car, mounted, speed, mounted, mounted)).toBe(false);
  });

  test("the fitted windscreen, rear pane and quarter windows line up with the shipped mesh", async () => {
    const model = await readModel(
      await Bun.file("public/assets/vehicles/mustang.glb").arrayBuffer(),
    );
    const cabin = new Cabin();
    cabin.begin(car, eye, zero, eye, eye);
    const total = [0, 0, 0],
      matches = [0, 0, 0];
    for (const { material, position, index } of model) {
      if (material !== "glass") continue;
      const vertex = (i: number) => {
        const at = index[i] * 3;
        return new Vector3(-position[at + 2], position[at + 1], position[at]);
      };
      for (let i = 0; i < index.length; i += 3) {
        const a = vertex(i),
          b = vertex(i + 1),
          c = vertex(i + 2);
        const mid = a.clone().add(b).add(c).divideScalar(3);
        if (mid.z > 0 && mid.y < 0.97 && mid.z < 0.55) continue; // instrument cover
        const pane = mid.z > 0 ? 0 : mid.z < -1 ? 1 : 2;
        const area = b.sub(a).cross(c.sub(a)).length() / 2;
        const ray = new Ray();
        ray.gain = 1;
        ray.cutoff = 20500;
        cabin.transmit(ray, mid.sub(eye).multiplyScalar(10).add(eye), 0, false);
        total[pane] += area;
        if (ray.monoCutoff > 2550 && ray.monoCutoff < 4400) matches[pane] += area;
      }
    }
    for (let i = 0; i < 3; i++) {
      expect(total[i]).toBeGreaterThan(0.05);
      expect(matches[i] / total[i]).toBeGreaterThan(0.92);
    }
  });
});
