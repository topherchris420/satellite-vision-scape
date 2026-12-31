import { describe, expect, test } from "bun:test";
import { buildBvh, hitTriangle, traceBvh } from "@/lib/photon/bvh";
import { readModel } from "@/game/vehicles/mustang/model";
import { LIGHTING, orbitBasis, DEFAULT_CAMERA, exposureFromEv100 } from "@/lib/photon/presets";
import {
  materialsFor,
  packCar,
  packMaterials,
  PAINTS,
  PARTS,
  KIND,
  standing,
} from "@/lib/photon/scene";
import * as shaders from "@/lib/photon/shaders";
import {
  bakeSky,
  skyRadiance,
  sunDirection,
  sunRadiance,
  sunTransmittance,
  SUN_SOLID_ANGLE,
  type Rgb,
} from "@/lib/photon/sky";

const deg = Math.PI / 180;
const model = await readModel(await Bun.file("public/assets/vehicles/mustang.glb").arrayBuffer());

/** A seeded stream, so every run tests the same rays. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe("Photon hierarchy", () => {
  // The outside alone is enough car to aim at, and can still be searched one triangle at a time.
  const outside = ["paint", "vinyl", "glass", "tyre"];
  const { points, material } = standing(model.filter((p) => outside.includes(p.material)));
  const mesh = {
    positions: points,
    indices: Uint32Array.from({ length: points.length / 3 }, (_, i) => i),
  };
  const bvh = buildBvh(mesh.positions, mesh.indices);

  test("finds the same nearest triangle as testing every one", () => {
    const r = random(7);
    const n = mesh.indices.length / 3;
    let hits = 0;
    for (let i = 0; i < 120; i++) {
      const o = [(r() - 0.5) * 8, r() * 3, (r() - 0.5) * 6];
      const t = [(r() - 0.5) * 3, r() * 1.2, (r() - 0.5) * 1.5];
      const d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]];
      const l = Math.hypot(d[0], d[1], d[2]);
      for (let k = 0; k < 3; k++) d[k] /= l;
      let best = Infinity;
      for (let k = 0; k < n; k++)
        best = Math.min(best, hitTriangle(mesh.positions, mesh.indices, k, o, d));
      const got = traceBvh(bvh, mesh.positions, mesh.indices, o, d).t;
      if (best < Infinity) hits++;
      expect(got).toBeCloseTo(best, 6);
    }
    // Most of the rays are aimed at the car and do meet it.
    expect(hits).toBeGreaterThan(80);
  });

  test("puts every triangle in exactly one leaf, and every left child straight after its parent", () => {
    const seen = new Uint8Array(mesh.indices.length / 3);
    // Following the shader's child indices must visit every slot once, in depth-first order.
    const pending = [0];
    for (let i = 0; i < bvh.nodeCount; i++) {
      expect(pending.pop()).toBe(i);
      const count = bvh.nodes[i * 8 + 7];
      const a = bvh.nodes[i * 8 + 3];
      if (count > 0) for (let k = a; k < a + count; k++) seen[bvh.order[k]]++;
      else {
        expect(a).toBeGreaterThan(i + 1);
        pending.push(a, i + 1);
      }
    }
    expect(pending).toHaveLength(0);
    expect(seen.every((x) => x === 1)).toBe(true);
  });

  test("packs the car for the GPU with a material for every triangle", () => {
    const car = packCar(model);
    expect(new Set(Array.from(material, (m) => PARTS[m]))).toEqual(new Set(outside));
    // The shader's stack holds 40 levels.
    expect(car.depth).toBeLessThan(40);
    expect(car.nodes.length).toBe(car.nodeCount * 8);
    expect(car.geo.length).toBe(car.triangles * 12);
    expect(car.shade.length).toBe(car.triangles * 12);
    for (let k = 0; k < car.triangles; k++) {
      const m = car.geo[k * 12 + 3];
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThan(PARTS.length);
    }
  });
});

describe("Photon sky", () => {
  test("sunlight on the ground at noon is about a desert's 90,000 lux", () => {
    const L = sunRadiance(64 * deg);
    const lux = L[1] * SUN_SOLID_ANGLE * Math.sin(64 * deg);
    expect(lux).toBeGreaterThan(75_000);
    expect(lux).toBeLessThan(110_000);
  });

  test("the low sun is reddened: blue is lost to the air first", () => {
    const high = sunTransmittance(60 * deg);
    const low = sunTransmittance(4 * deg);
    expect(low[2] / low[0]).toBeLessThan(high[2] / high[0]);
    expect(low[0]).toBeLessThan(high[0]);
  });

  test("the noon sky is blue overhead and brightest near the sun", () => {
    const sun = sunDirection(60 * deg, 0);
    const zenith = skyRadiance([0, 1, 0], sun);
    expect(zenith[2]).toBeGreaterThan(zenith[1]);
    expect(zenith[1]).toBeGreaterThan(zenith[0]);
    const nearSun = skyRadiance(sunDirection(56 * deg, 0), sun);
    const away = skyRadiance(sunDirection(56 * deg, Math.PI), sun);
    expect(nearSun[1]).toBeGreaterThan(away[1]);
  });

  test("a baked sky lights a horizontal plane with 10,000 to 30,000 lux at noon", () => {
    const map = bakeSky(64 * deg, 0, {}, 64, 32);
    let e = 0;
    // Irradiance on an upward face: radiance times cosine over the upper hemisphere.
    for (let j = 0; j < map.height / 2; j++) {
      const theta = ((j + 0.5) / map.height) * Math.PI;
      const dOmega = ((2 * Math.PI) / map.width) * (Math.PI / map.height) * Math.sin(theta);
      for (let i = 0; i < map.width; i++)
        e += map.texels[(j * map.width + i) * 4 + 1] * Math.cos(theta) * dOmega;
    }
    expect(e).toBeGreaterThan(10_000);
    expect(e).toBeLessThan(30_000);
  });
});

describe("Photon scene", () => {
  test("solid white has no flake, and every finish is physically possible", () => {
    expect(PAINTS.white.flake).toBe(0);
    for (const p of Object.values(PAINTS)) {
      const list = materialsFor(p);
      expect(list[0].kind).toBe(KIND.paint);
      for (const m of list) {
        for (const c of m.base) {
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
        expect(m.roughness).toBeGreaterThanOrEqual(0);
        expect(m.roughness).toBeLessThanOrEqual(1);
      }
      expect(packMaterials(list).length).toBe(list.length * 12);
    }
  });

  test("the studio's lights face the car", () => {
    const studio = LIGHTING.find((l) => l.id === "studio")!;
    for (const r of studio.rects) {
      const n: Rgb = [
        r.u[1] * r.v[2] - r.u[2] * r.v[1],
        r.u[2] * r.v[0] - r.u[0] * r.v[2],
        r.u[0] * r.v[1] - r.u[1] * r.v[0],
      ];
      const centre = [0, 1, 2].map((k) => r.corner[k] + (r.u[k] + r.v[k]) / 2);
      const toCar = [0 - centre[0], 0.6 - centre[1], 0 - centre[2]];
      expect(n[0] * toCar[0] + n[1] * toCar[1] + n[2] * toCar[2]).toBeGreaterThan(0);
    }
  });

  test("a mid-grey card in full sun is exposed near the middle of the range", () => {
    const noon = LIGHTING.find((l) => l.id === "noon")!;
    const L = sunRadiance(noon.sun!.elevation * deg);
    const lux = L[1] * SUN_SOLID_ANGLE * Math.sin(noon.sun!.elevation * deg);
    const grey = (0.18 * lux) / Math.PI;
    const v = grey * exposureFromEv100(noon.ev100);
    expect(v).toBeGreaterThan(0.08);
    expect(v).toBeLessThan(0.4);
  });

  test("the orbit camera looks at its target with an upright frame", () => {
    const b = orbitBasis(DEFAULT_CAMERA);
    const dot = (a: Rgb, c: Rgb) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    expect(Math.abs(dot(b.forward, b.right))).toBeLessThan(1e-9);
    expect(Math.abs(dot(b.forward, b.up))).toBeLessThan(1e-9);
    expect(b.up[1]).toBeGreaterThan(0);
    expect(b.right[1]).toBeCloseTo(0, 9);
  });

  test("no guard against bad values asks whether x != x, which a compiler may take as false", () => {
    for (const [name, code] of Object.entries(shaders)) {
      const fragile = [
        ...code.replace(/\/\/.*/g, "").matchAll(/\b([\w.]+) (?:!=|==) \1(?![\w.])/g),
      ].map((m) => m[0]);
      expect({ name, fragile }).toEqual({ name, fragile: [] });
    }
  });
});
