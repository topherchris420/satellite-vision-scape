import { describe, expect, test } from "bun:test";
import { PerspectiveCamera, Vector3 } from "three";
import { DriveShutter } from "../src/components/site/sky/shutter";

function rig() {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 9000);
  const shutter = new DriveShutter();
  const sample = (speed = 20, dt = 1 / 60) => {
    camera.updateMatrixWorld();
    return shutter.sample(camera, speed, dt);
  };
  return { camera, shutter, sample };
}

describe("driving camera shutter", () => {
  test("recovers the prior pixel and current world position for a fixed roadside point", () => {
    const { camera, shutter, sample } = rig();
    expect(sample()).toBe(0);
    const point = new Vector3(-3, 1, -15);
    const before = point.clone().project(camera);
    camera.position.set(0.4, 0.1, -1.2);
    camera.rotation.y = 0.035;
    expect(sample()).toBeGreaterThan(0);
    const after = point.clone().project(camera);
    expect(after.distanceTo(before)).toBeGreaterThan(0.001);
    expect(after.clone().applyMatrix4(shutter.reproject).distanceTo(before)).toBeLessThan(1e-10);
    expect(after.applyMatrix4(shutter.clipToWorld).distanceTo(point)).toBeLessThan(1e-10);
  });

  test("stopping, pausing and stalled frames invalidate the next comparison", () => {
    const { sample } = rig();
    sample();
    for (const [speed, dt] of [
      [0, 0.016],
      [5, 0.016],
      [22, 0],
      [22, 0.3],
      [NaN, 0.01],
    ]) {
      expect(sample(speed, dt)).toBe(0);
      expect(sample()).toBe(0);
      expect(sample()).toBeGreaterThan(0);
    }
  });

  test("does not streak across a camera cut, teleport or sudden lens change", () => {
    const { camera, sample } = rig();
    sample();
    camera.rotation.y = 1.4;
    expect(sample()).toBe(0);
    camera.position.x += 10;
    expect(sample()).toBe(0);
    camera.fov = 35;
    camera.updateProjectionMatrix();
    expect(sample()).toBe(0);
    expect(sample()).toBeGreaterThan(0);
  });

  test("uses the same exposure at 30 and 60 Hz and never exceeds one frame", () => {
    const { sample } = rig();
    sample();
    expect(sample(30, 1 / 60)).toBeCloseTo(2 * sample(30, 1 / 30));
    expect(sample(30, 1 / 240)).toBe(1);
    expect(sample(8)).toBeLessThan(sample(24));
  });
});
