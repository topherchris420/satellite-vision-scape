import * as T from "three";

// One seamless, linear tile. RG encode the surface slope, B the aggregate
// and fissure occlusion, A the roughness. Filtering naturally flattens the
// relief in the distance. No simulation RNG or external texture requests.
const N = 256;
function index(x: number, y: number) {
  return (x & (N - 1)) + N * (y & (N - 1));
}

export function roadFinish() {
  const random = new Float32Array(N * N);
  let seed = 7241;
  for (let i = 0; i < random.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    random[i] = seed / 4294967296;
  }
  function noise(x: number, y: number, step: number) {
    const a = x - (x % step), b = y - (y % step);
    const u = (x - a) / step, v = (y - b) / step;
    const l = T.MathUtils.lerp;
    return l(
      l(random[index(a, b)], random[index(a + step, b)], u),
      l(random[index(a, b + step)], random[index(a + step, b + step)], u),
      v,
    );
  }
  const height = new Float32Array(N * N);
  const data = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = index(x, y);
      const grit = random[i] - 0.5;
      const patch = noise(x, y, 64);
      const stone = noise(x, y, 4) - 0.5;
      const vein = noise(x, y, 32) + 0.23 * noise(x, y, 8) + 0.08 * stone;
      const crack = Math.max(0, 1 - Math.abs(vein - 0.59) * 34) *
        T.MathUtils.smoothstep(patch, 0.24, 0.64);
      height[i] = grit * 0.12 + stone * 0.18 - crack * 0.65;
      data[4 * i + 2] = 149 + 74 * grit + 54 * stone - 122 * crack;
      data[4 * i + 3] = 112 + 102 * patch + 30 * stone + 64 * crack;
    }
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = 4 * index(x, y);
      data[i] = 128 + 160 * (height[index(x - 1, y)] - height[index(x + 1, y)]);
      data[i + 1] = 128 + 160 * (height[index(x, y - 1)] - height[index(x, y + 1)]);
    }
  }
  const map = new T.DataTexture(new Uint8Array(data.buffer), N, N);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

// World projection survives merged city blocks and individually culled
// course tiles. Only the coast ribbon has a continuous lane coordinate.
export function dressPavement(
  material: T.MeshStandardMaterial, map: T.Texture, ribbon = false,
) {
  material.customProgramCacheKey = () => ribbon ? "coast-asphalt" : "street-asphalt";
  material.onBeforeCompile = (s) => {
    s.uniforms.roadDetail = { value: map };
    const varying = "varying vec3 driveCoord;\n";
    s.vertexShader = varying + s.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      driveCoord = vec3((modelMatrix * vec4(transformed, 1.)).xz, uv.x);`,
    );
    s.fragmentShader = varying + "uniform sampler2D roadDetail;\n" + s.fragmentShader
      .replace("#include <map_fragment>", `#include <map_fragment>
        vec4 rFine = texture2D(roadDetail, driveCoord.xy / 5.);
        vec4 rWide = texture2D(roadDetail, driveCoord.yx / 19.);
        float polish = ${ribbon ? "1. - smoothstep(.10,.38,abs(abs(abs(driveCoord.z-.5)*8.7-2.17)-.79))" : "0."};
        diffuseColor.rgb *= (.44 + rFine.b) * (.65 + .55*rWide.b) * (1. - .21*polish);
      `)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = clamp(.31 + .61*rFine.a - .18*polish, .32, .95);
      `)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec2 slopes = (rFine.rg - .5) * .68 + (rWide.gr - .5) * .28;
        normal = normalize(normal + mat3(viewMatrix) * vec3(slopes.x,0.,slopes.y));
      `);
  };
  return material;
}
