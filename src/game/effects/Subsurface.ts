import type { Material, WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";

export interface Scatter {
  /** What the inside of the material does to white light: warm for skin. */
  tint: readonly [number, number, number];
  /** How far light bleeds round past the edge of the lit side, 0 to 1. */
  wrap: number;
  /** How much comes straight through when the sun is behind it. */
  through: number;
  /** How tightly that glow gathers round the sun. */
  focus: number;
}

/**
 * Light that enters a surface and leaves somewhere else, for thin or soft
 * things: skin, foliage, the membrane of a radome. Two terms are added to a
 * lit material. The terminator wraps and takes on the inner colour, and a
 * surface seen against the sun glows. Only the first directional light counts.
 * Its shadow is left out: the far side of a lamp shade is always in shadow.
 */
export function subsurface<M extends Material>(material: M, scatter: Scatter): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey.bind(material);
  const n = (v: number) => v.toFixed(4);
  const { tint, wrap, through, focus } = scatter;
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, gl: WebGLRenderer) => {
    before.call(material, shader, gl);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      {
        vec3 toSun=directionalLights[0].direction;
        float facing=dot(normal,toSun);
        float bled=max(0.,(facing+${n(wrap)})*${n(1 / (1 + wrap) ** 2)}-max(0.,facing));
        float glow=pow(max(0.,dot(normalize(vViewPosition),-normalize(toSun+normal*.28))),${n(focus)});
        reflectedLight.directDiffuse+=directionalLights[0].color*diffuseColor.rgb*vec3(${tint.map(n).join()})
          *(bled+glow*${n(through)})*RECIPROCAL_PI;
      }
      #endif`,
    );
  };
  material.customProgramCacheKey = () => key() + "|sss" + JSON.stringify(scatter);
  return material;
}
