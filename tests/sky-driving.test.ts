import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { getSkyState } from "../src/components/site/sky/presets";
import { createSkyImage } from "../src/components/site/sky/skyImage";
import { applySkyState, createSkyMaterial } from "../src/components/site/sky/skyMaterial";
import {
  DustLightEffect,
  nearSuns,
  SHAFT_SAMPLES,
  sunFilterRadius,
} from "../src/components/site/sky/sunlight";

describe("Pine Gap driving light", () => {
  test("the linear panorama has a bright lobe aligned with the sun, red ground and wraparound", () => {
    for (const time of ["day", "dusk", "night"] as const) {
      const state = getSkyState(time);
      const image = createSkyImage(state, true);
      const { width, height, data } = image.image;
      expect(width).toBe(2 * height);
      expect(image.type).toBe(THREE.HalfFloatType);
      expect(image.colorSpace).toBe(THREE.LinearSRGBColorSpace);
      expect(image.wrapS).toBe(THREE.RepeatWrapping);
      expect(data.every((d) => d < 0x7c00)).toBe(true); // finite, nonnegative FP16
      const read = (x: number, y: number, c = 0) =>
        THREE.DataUtils.fromHalfFloat(data[(y * width + x) * 4 + c]);
      expect(read(0, 0)).toBeCloseTo(state.groundRadiance[0], 3);
      expect(read(0, 0)).toBeGreaterThan(read(0, 0, 2));
      const [east, up, south] = state.sourceDir;
      const x = Math.floor((0.5 + Math.atan2(south, east) / (2 * Math.PI)) * width);
      const y = Math.floor((0.5 + Math.asin(up) / Math.PI) * height);
      expect(read(x, y)).toBeGreaterThan(read((x + width / 2) % width, y));
      if (time !== "night") expect(read(x, y)).toBeGreaterThan(1);
      image.dispose();
    }
  });

  test("dome and reflection capture share one image, including the compact fallback", () => {
    const state = getSkyState("dusk");
    const materials = [createSkyMaterial("env", false), createSkyMaterial("view", false, true)];
    for (const hdri of [true, false]) {
      const image = createSkyImage(state, hdri);
      if (!hdri) expect(image.image.data.length).toBe(state.solution.lut.length);
      for (const material of materials) {
        applySkyState(material, state, image);
        expect(material.uniforms.uHdri.value).toBe(hdri);
        expect(material.uniforms.uSkyImage.value).toBe(image);
      }
      image.dispose();
    }
    materials.forEach((m) => m.dispose());
  });

  test("soft shadow filter retains its world footprint and broadens towards dusk", () => {
    const day = getSkyState("day");
    const dusk = getSkyState("dusk");
    const medium = 110 / 2048;
    const high = 120 / 4096;
    expect(sunFilterRadius(day, high) * high).toBeCloseTo(sunFilterRadius(day, medium) * medium, 5);
    expect(sunFilterRadius(day, high)).toBeLessThan(sunFilterRadius(dusk, high));
    expect(sunFilterRadius(dusk, high)).toBeLessThanOrEqual(4);
  });

  test("shafts borrow the current PCF depth map only in daylight near the player", () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const light = new THREE.DirectionalLight();
    const focus = new THREE.Vector3();
    const effect = new DustLightEffect(scene, camera, SHAFT_SAMPLES.medium);
    const dust = () => effect.uniforms.get("uDustDensity")!.value;
    const map = () => effect.uniforms.get("uNearSun")!.value;
    expect(SHAFT_SAMPLES.low).toBe(0);
    expect(effect.uniforms.get("uSteps")!.value).toBeLessThan(SHAFT_SAMPLES.high);
    effect.update();
    expect(dust()).toBe(0);
    const state = getSkyState("dusk");
    nearSuns.set(scene, { light, state, focus });
    const depth = new THREE.DepthTexture(16, 16);
    const target = new THREE.WebGLRenderTarget(16, 16, { depthTexture: depth });
    light.shadow.map = target;
    effect.update();
    expect(map()).not.toBe(depth);
    expect(map().compareFunction).toBe(THREE.LessEqualCompare);
    depth.compareFunction = THREE.LessEqualCompare;
    camera.position.set(3, 2, -4);
    camera.updateMatrixWorld();
    light.shadow.matrix.makeScale(0.1, 0.1, 0.1);
    effect.update();
    expect(map()).toBe(depth);
    expect(dust()).toBeGreaterThan(0);
    expect(effect.uniforms.get("uViewToSun")!.value).toEqual(
      light.shadow.matrix.clone().multiply(camera.matrixWorld),
    );
    nearSuns.set(scene, { light, state: getSkyState("night"), focus });
    effect.update();
    expect(dust()).toBe(0);
    expect(map()).not.toBe(depth);
    expect(map().compareFunction).toBe(THREE.LessEqualCompare);
    nearSuns.set(scene, { light, state, focus });
    camera.position.y = 42;
    camera.updateMatrixWorld();
    effect.update();
    expect(dust()).toBe(0);
    nearSuns.delete(scene);
    effect.dispose();
    target.dispose();
  });
});
