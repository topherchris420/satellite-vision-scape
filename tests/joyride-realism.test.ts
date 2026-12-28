import { describe, expect, test } from "bun:test";
import { DirectionalLight, MeshStandardMaterial, Quaternion, ShaderLib, Vector3 } from "three";
import type { WebGLRenderer } from "three";
import { mulberry32 } from "../src/lib/freeroam/rng";
import { locate } from "../src/game/joyride/airstrike";
import { path } from "../src/game/joyride/course";
import { craterGeometry } from "../src/game/joyride/craterArt";
import { addCrater, craterReach, roadHeight, SKIRT } from "../src/game/joyride/craters";
import { DEBRIS_STEP, tumble, type Lump } from "../src/game/joyride/debris";
import { film } from "../src/game/joyride/film";
import { groundLight, REACH_GLSL } from "../src/game/joyride/light";
import type { Crater } from "../src/game/joyride/model";
import { newRun } from "../src/game/joyride/simulation";
import { decodeSky, encodeSky } from "../src/game/joyride/skylight";
import { snapToMap, sunShadow } from "../src/game/joyride/sunShadow";
import { asphalt, holed, noiseTile, shoulders, SUN } from "../src/game/joyride/sunset";
import { roadFinish } from "../src/game/effects/RoadFinish";

const hole = (s = 400, x = 1.1): Crater => ({ s, x, radius: 2.5, depth: 0.55, t: 0 });

/** The shader's own function, turned into JavaScript word for word. */
function shaderReach() {
  const body = REACH_GLSL.slice(REACH_GLSL.indexOf("{") + 1, REACH_GLSL.lastIndexOf("}"))
    .replace(/\bfloat\b/g, "let")
    .replace(/length\(vec2\((\w+),(\w+)\)\)/, "Math.hypot($1,$2)")
    .replace(/\batan\(/g, "Math.atan2(")
    .replace(/\bsin\(/g, "Math.sin(");
  return new Function("pit", "ds", "dx", body) as (
    pit: { z: number; w: number },
    ds: number,
    dx: number,
  ) => number;
}

describe("what you see is what you drive over", () => {
  test("the shader cuts the hole exactly where the tyres find it", () => {
    const run = newRun("arcade", true);
    run.car.s = 380;
    const c = addCrater(run, 420, -2.3, 90);
    const light = groundLight();
    light.dig(run);
    expect(light.uniforms.pitCount.value).toBe(1);
    const pit = light.uniforms.pits.value[0];
    expect([pit.x, pit.y]).toEqual([c.x, c.s]);
    const reach = shaderReach();
    for (let i = 0; i < 900; i++) {
      const ds = ((i % 30) - 14.5) * 0.32,
        dx = (Math.floor(i / 30) - 14.5) * 0.32;
      expect(reach(pit, ds, dx)).toBeCloseTo(craterReach(c, c.s + ds, c.x + dx), 4);
    }
  });

  test("the bowl is meshed at the height the wheels roll on, and closes on whole road", () => {
    const state = { craters: [hole(), hole(402, -0.6)] };
    const g = craterGeometry(state, state.craters[0]);
    const at = g.getAttribute("position"),
      road = g.getAttribute("uv");
    let low = 0;
    for (let i = 0; i < at.count; i++) {
      const x = road.getX(i),
        s = road.getY(i);
      const edge = craterReach(state.craters[0], s, x) > SKIRT * 0.999;
      // The mesh stores 32-bit floats: a tenth of a millimetre is as close as they come here.
      expect(at.getY(i)).toBeCloseTo(edge ? 0 : roadHeight(state, s, x), 4);
      low = Math.min(low, at.getY(i));
    }
    expect(low).toBeLessThan(-0.4);
    // Every face looks up at the driver, not down at the clay.
    const index = g.getIndex()!;
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(at, index.getX(i));
      b.fromBufferAttribute(at, index.getX(i + 1)).sub(a);
      c.fromBufferAttribute(at, index.getX(i + 2)).sub(a);
      expect(b.cross(c).y).toBeGreaterThan(-1e-6);
    }
  });

  test("only the nearest holes are cut, and none of them is one you can still see behind you", () => {
    const run = newRun("arcade", true);
    for (let s = 100; s < 1900; s += 100) run.craters.push(hole(s));
    run.car.s = 1000;
    const light = groundLight();
    light.dig(run);
    const cut = light.uniforms.pits.value.slice(0, light.uniforms.pitCount.value).map((p) => p.y);
    expect(cut).toEqual([1300, 1200, 1100, 1000]);
  });
});

test("whole road is drawn without looking for holes, and both versions share their uniforms", () => {
  const tile = noiseTile(),
    detail = roadFinish();
  for (const { material } of [asphalt(tile, detail, null), shoulders(tile, detail)]) {
    const cut = holed(material);
    expect(cut.uniforms).toBe(material.uniforms);
    expect(material.defines.HOLES).toBeUndefined();
    expect(cut.defines.HOLES).toBe(1);
    // What is left once the preprocessor has taken the blocks for holes out.
    const open: string[] = [];
    const kept = material.fragmentShader.split("\n").filter((line) => {
      const [, word, name = ""] = line.match(/^\s*#(ifdef|ifndef|else|endif)\s*(\w*)/) ?? [];
      if (word === "endif") open.pop();
      else if (word && word !== "else") open.push(name);
      return !open.includes("HOLES");
    });
    expect(kept.join("\n")).not.toContain("discard");
    expect(cut.fragmentShader).toContain("discard");
  }
});

test("thrown road comes to rest on the ground, and never gains energy or falls through", () => {
  const state = { craters: [{ ...hole(100, 0) }] };
  const rng = mulberry32(8080);
  for (let i = 0; i < 60; i++) {
    const size = 0.05 + 0.2 * rng() ** 2;
    const half = new Vector3(0.85, 0.35 + 0.2 * rng(), 0.8).multiplyScalar(size);
    const p = path(100 + 3 * (rng() - 0.5), 3 * (rng() - 0.5), 0.4, new Vector3());
    const l: Lump = {
      p,
      v: new Vector3((rng() - 0.5) * 18, 4 + 9 * rng(), (rng() - 0.5) * 18),
      turn: new Quaternion().setFromAxisAngle(new Vector3(rng(), 1, rng()).normalize(), 6 * rng()),
      spin: new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(30),
      half,
      s: 100,
      still: 0,
      anchor: p.clone(),
      rest: false,
    };
    const energy = () => l.v.lengthSq() / 2 + 9.81 * l.p.y;
    const thrown = energy() + 0.2 * size * size * l.spin.lengthSq();
    for (let t = 0; t < 14 && !l.rest; t += DEBRIS_STEP) {
      tumble(l, state, DEBRIS_STEP);
      expect(energy()).toBeLessThan(thrown + 0.05);
    }
    expect(l.rest).toBe(true);
    const { s, x } = locate(l.p, l.s);
    const gap = l.p.y - roadHeight(state, s, x);
    expect(gap).toBeGreaterThan(-0.02);
    expect(gap).toBeLessThan(half.length() + 0.1);
  }
});

describe("light", () => {
  test("the sky keeps a sun far brighter than its clouds in eight bits", () => {
    for (const c of [0, 0.02, 0.4, 1, 6, 30]) {
      const stored = Math.round(encodeSky(c) * 255) / 255;
      expect(Math.abs(decodeSky(stored) - c)).toBeLessThan(0.004 + c * 0.13);
    }
    expect(decodeSky(1)).toBeGreaterThan(60);
  });

  test("the shadow map moves in whole texels, so edges do not crawl", () => {
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), SUN).normalize();
    const up = new Vector3().crossVectors(SUN, right).normalize();
    for (let i = 0; i < 50; i++) {
      const at = new Vector3(i * 1.37, 0, -i * 3.91);
      const p = snapToMap(at.clone());
      expect(p.distanceTo(at)).toBeLessThan(0.05);
      for (const [axis, texel] of [
        [right, 84 / 2048],
        [up, 26 / 1024],
      ] as const) {
        const steps = p.dot(axis) / texel;
        expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-4);
      }
    }
  });

  test("shadows wait for the first map, fade at night, and leave nothing behind", () => {
    const light = groundLight();
    const renderer = { shadowMap: {} } as unknown as WebGLRenderer;
    const soft = sunShadow(renderer, new DirectionalLight(), light);
    soft.aim(new Vector3(), 0);
    expect(light.uniforms.shadowPower.value).toBe(0);
    expect(renderer.shadowMap.needsUpdate).toBe(true);
    soft.dispose();
    expect(light.uniforms.shadowMap.value).toBeNull();
  });

  test("a device without float targets gets no film, and falls back to the plain lens", () => {
    const renderer = { extensions: { has: () => false } } as unknown as WebGLRenderer;
    expect(film(renderer, groundLight())).toBeNull();
  });
});

test("light scatters through skin and panels without replacing a material's own shader", async () => {
  const { subsurface } = await import("../src/game/effects/Subsurface");
  const material = new MeshStandardMaterial();
  let ran = false;
  material.onBeforeCompile = () => (ran = true);
  subsurface(material, { tint: [1, 0.4, 0.2], wrap: 0.4, through: 0.7, focus: 4 });
  const shader = {
    uniforms: {},
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader as never, null as never);
  expect(ran).toBe(true);
  // A three.js upgrade that renames the hook would drop the effect without an error.
  expect(shader.fragmentShader.length).toBeGreaterThan(ShaderLib.standard.fragmentShader.length);
});
