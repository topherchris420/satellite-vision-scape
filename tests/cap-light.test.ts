import { expect, test } from "bun:test";
import * as THREE from "three";
import { installAtmosphereShaders } from "../src/components/site/sky/shaderChunks";
import { getSkyState } from "../src/components/site/sky/presets";
import { glassMaterial } from "../src/game/vehicles/mustang/materials";
import { capLight, MOST_LIGHT } from "../src/lib/cap-light";

/** The largest number a half-float picture holds. One more and the pixel is infinite. */
const HALF_MAX = 65504;

test("every built-in material limits its light before it writes the pixel", () => {
  installAtmosphereShaders();
  const chunk = THREE.ShaderChunk.opaque_fragment;
  const cap = chunk.indexOf(capLight("outgoingLight"));
  expect(cap).toBeGreaterThanOrEqual(0);
  expect(chunk.indexOf("gl_FragColor =")).toBeGreaterThan(cap);
});

test("the Mustang's glass, which writes its own pixel, limits it too", () => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  glassMaterial().onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as never);
  const own = shader.fragmentShader.lastIndexOf("gl_FragColor = vec4( max( outgoingLight");
  expect(own).toBeGreaterThan(0);
  expect(shader.fragmentShader.indexOf(capLight("gl_FragColor.rgb"))).toBeGreaterThan(own);
});

test("the limit is above the sun's own disc and far below what the picture can hold", () => {
  for (const time of ["day", "dusk", "night"] as const) {
    const { keyColor, keyIntensity } = getSkyState(time);
    // As skyMaterial.ts draws the disc.
    expect(keyColor.reduce((sum, c) => sum + c * keyIntensity * 26, 0)).toBeLessThan(MOST_LIGHT);
  }
  // Room for a hundred transparent layers of it, one on top of another.
  expect(MOST_LIGHT * 100).toBeLessThan(HALF_MAX);
});
