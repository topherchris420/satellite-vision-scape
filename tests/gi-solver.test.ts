import { describe, expect, test } from "bun:test";
import { getSkyState } from "@/components/site/sky/presets";
import { giLight } from "@/lib/gi/light";
import {
  GI_COEFFICIENTS as C,
  GI_LAYERS,
  GI_SPACING,
  heightLayer,
  layerHeight,
} from "@/lib/gi/grid";
import { packVolume, toHalf } from "@/lib/gi/pack";
import { GI_BOX, GI_SPHERE, type GiLight, type GiScene } from "@/lib/gi/scene";
import { buildGiScene, PLAIN } from "@/lib/gi/site-scene";
import { irradiance } from "@/lib/gi/read";
import { solveGi } from "@/lib/gi/solve";
import { GiTracer } from "@/lib/gi/trace";

/** A flat plain, 60 m square, with whatever stands on it. */
function plainScene(kinds: number[] = [], primitives: number[] = [], ground = PLAIN): GiScene {
  const n = 13;
  return {
    grid: { minX: -30, minZ: -30, nx: n, nz: n },
    kinds: Uint8Array.from(kinds),
    primitives: Float32Array.from(primitives),
    ground: new Float32Array(n * n),
    groundColor: Float32Array.from({ length: n * n * 3 }, (_, i) => ground[i % 3]),
    relevance: new Float32Array(n * n).fill(1),
    lamps: new Float32Array(),
  };
}

const day = (): GiLight => giLight(getSkyState("day"), PLAIN);
const white = [0.7, 0.7, 0.7];
/** Diffuse light on a face at a probe, as a multiple of what the open plain gives it. */
function ratio(
  scene: GiScene,
  light: GiLight,
  i: number,
  j: number,
  layer: number,
  n: [number, number, number],
  rays = 256,
) {
  const v = solveGi(scene, light, { rays });
  const p = (layer * scene.grid.nx * scene.grid.nz + j * scene.grid.nx + i) * C;
  return [0, 4, 8].map(
    (c) => irradiance(v.coefficients, p + c, ...n) / irradiance(v.open, c, ...n),
  );
}

describe("light probe lattice", () => {
  test("a height maps to the layer standing at it", () => {
    for (let y = 1; y < GI_LAYERS; y++) expect(heightLayer(layerHeight(y))).toBeCloseTo(y, 5);
  });
  test("half floats round-trip through the packed texture", () => {
    expect(toHalf(0)).toBe(0);
    expect(toHalf(1)).toBe(0x3c00);
    expect(toHalf(-2)).toBe(0xc000);
    expect(toHalf(65504)).toBe(0x7bff);
    expect(toHalf(1e9)).toBe(0x7bff);
    expect(toHalf(2 ** -24)).toBe(1);
  });
});

describe("reading a probe", () => {
  const over = (probe: number[]) => {
    let least = Infinity;
    let most = 0;
    let total = 0;
    const steps = 2000;
    for (let i = 0; i < steps; i++) {
      const y = 1 - (2 * i + 1) / steps;
      const e = irradiance(probe, 0, Math.sqrt(1 - y * y), y, 0) / Math.PI;
      least = Math.min(least, e);
      most = Math.max(most, e);
      total += e / steps;
    }
    return { least, most, total };
  };
  test("nearly even light reads as two bands of harmonics do", () => {
    for (const cos of [-1, -0.5, 0, 0.5, 1])
      expect(
        irradiance([1, 0, 0.05, 0], 0, Math.sqrt(1 - cos * cos), cos, 0) / Math.PI,
      ).toBeCloseTo(1 + 0.1 * cos, 2);
  });
  test("light from one side never turns a face negative or clamped, and keeps its total", () => {
    for (const lean of [0.2, 0.55, 0.7, 0.9, 0.98]) {
      const { least, total } = over([1, 0, lean, 0]);
      // The linear reading reaches 1 - 2 × lean, below zero from a lean of one half.
      expect(least).toBeGreaterThan(0.5 * (1 - lean) * 0.99);
      expect(total).toBeCloseTo(1, 2);
    }
    // One distant source gives a face turned to it four times the mean.
    expect(over([1, 0, 0.98, 0]).most).toBeCloseTo(4, 0);
  });
});

describe("ray casting", () => {
  test("hits a turned box, a ball and the ground where they are", () => {
    const a = Math.PI / 4;
    const scene = plainScene(
      [GI_BOX, GI_SPHERE],
      [
        10,
        0,
        0,
        2,
        4,
        2,
        Math.cos(a),
        Math.sin(a),
        ...white,
        ...white, //
        -10,
        0,
        0,
        3,
        3,
        0,
        1,
        0,
        ...white,
        ...white,
      ],
    );
    const tracer = new GiTracer(scene, GI_SPACING);
    // The box shows its corner to the origin: 10 - 2√2 away.
    expect(tracer.cast(0, 1, 0.001, 1, 0, 0)).toBe(true);
    expect(tracer.t).toBeCloseTo(10 - 2 * Math.SQRT2, 1);
    expect(tracer.cast(0, 3, 0, -1, 0, 0)).toBe(true);
    expect(tracer.t).toBeCloseTo(7, 4);
    expect(tracer.nx).toBeCloseTo(1, 4);
    expect(tracer.cast(0, 2, 0, 0, -1, 0)).toBe(true);
    expect(tracer.t).toBeCloseTo(2, 4);
    expect(tracer.primitive).toBe(-1);
    expect(tracer.cast(0, 2, 0, 0, 1, 0)).toBe(false);
  });
});

describe("global illumination", () => {
  test("an open plain is left exactly as the sky lights it", () => {
    for (const n of [
      [0, 1, 0],
      [1, 0, 0],
      [0, -1, 0],
    ] as [number, number, number][])
      for (const r of ratio(plainScene(), day(), 6, 6, 1, n))
        expect(Math.abs(r - 1)).toBeLessThan(0.02);
  });

  test("a white wall in the sun lights the shaded ground beside it; its far side loses sky", () => {
    const light = day();
    // A long wall across the plain, just south of the middle.
    const wall = plainScene([GI_BOX], [0, 0, 5, 40, 9, 1, 1, 0, ...white, ...white]);
    const sunSide = Math.sign(light.sun[2]);
    const lit = ratio(wall, light, 6, sunSide > 0 ? 9 : 5, 0, [0, 0, sunSide > 0 ? -1 : 1]);
    const shaded = ratio(wall, light, 6, sunSide > 0 ? 6 : 8, 0, [0, 1, 0]);
    // Facing the sunlit wall is brighter than facing open country…
    expect(Math.min(...lit)).toBeGreaterThan(1.05);
    // …and the ground in its shadow keeps only part of the blue sky (the wall returns some red).
    expect(shaded[2]).toBeLessThan(0.9);
  });

  test("bounced light takes the colour of what it left", () => {
    const light = day();
    const red = ratio(plainScene(), light, 6, 6, 1, [0, -1, 0]);
    const green = ratio(plainScene([], [], [0.05, 0.4, 0.05]), light, 6, 6, 1, [0, -1, 0]);
    expect(green[1]).toBeGreaterThan(red[1] * 2);
    expect(green[0]).toBeLessThan(red[0] * 0.3);
  });

  test("a further bounce only ever adds light", () => {
    const light = day();
    const alley = plainScene(
      [GI_BOX, GI_BOX],
      [-6, 0, 0, 2, 7, 25, 1, 0, ...white, ...white, 6, 0, 0, 2, 7, 25, 1, 0, ...white, ...white],
    );
    const once = solveGi(alley, light, { rays: 128, passes: 2 });
    const twice = solveGi(alley, light, { rays: 128, passes: 3 });
    const p = (6 * 13 + 6) * C;
    expect(once.coefficients[p]).toBeGreaterThan(0);
    expect(twice.coefficients[p]).toBeGreaterThan(once.coefficients[p] * 0.97);
  });

  test("the whole site solves, finite and never negative, and the same every time", () => {
    const scene = buildGiScene();
    const light = giLight(getSkyState("dusk"), PLAIN);
    const a = packVolume(scene, solveGi(scene, light, { rays: 8, passes: 1 }));
    const b = packVolume(scene, solveGi(scene, light, { rays: 8, passes: 1 }));
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
    const plane = scene.grid.nx * scene.grid.nz;
    let bad = 0;
    for (let i = 0; i < plane * GI_LAYERS * 3; i++)
      if (a[i * 4] & 0x8000 || (a[i * 4] & 0x7c00) === 0x7c00) bad++;
    expect(bad).toBe(0);
  });
});
