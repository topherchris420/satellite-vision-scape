import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import {
  DepthTexture,
  LessEqualCompare,
  Matrix4,
  Uniform,
  Vector3,
  type Camera,
  type DirectionalLight,
  type Scene,
} from "three";
import type { SkyState } from "./presets";
import type { QualityTier } from "../SiteScene";

/** The post pass borrows the light's shadow target after rendering, never owns it. */
export const nearSuns = new WeakMap<
  Scene,
  { light: DirectionalLight; state: SkyState; focus: Vector3 | null }
>();

export const SHAFT_SAMPLES: Record<QualityTier, number> = {
  low: 0,
  medium: 6,
  high: 10,
  ultra: 14,
};

/** Keep the near PCF footprint in metres across tiers. Low sun gives softer edges. */
export function sunFilterRadius(state: SkyState, metresPerTexel: number) {
  const footprint = 0.06 + 0.055 * (1 - state.sourceDir[1]);
  return Math.max(1.25, Math.min(4, footprint / metresPerTexel));
}

// Integrate sunlight through a layer of dust close to the player. Depth stops
// the ray at the bonnet, walls or terrain. The orthographic sun projection is
// affine, so one transform gives equally spaced shadow coordinates. A stable
// sub-step offset breaks up bands without flickering when the car stops.
const FRAGMENT = /* glsl */ `
uniform highp sampler2DShadow uNearSun;
uniform mat4 uInvProjection;
uniform mat4 uViewToSun;
uniform vec3 uToLight;
uniform vec3 uIrradiance;
uniform float uDustDensity;
uniform int uSteps;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  outputColor = inputColor;
  if (uDustDensity <= 0.0 || uSteps <= 0) return;
  vec4 view = uInvProjection * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  float reach = min(58.0, length(view.xyz) / max(view.w, 1e-6));
  vec3 ray = normalize(view.xyz);
  float mu = dot(ray, uToLight);
  if (mu <= 0.0) return;

  vec3 span = mat3(uViewToSun) * (ray * reach);
  vec3 start = uViewToSun[3].xyz;
  float jitter = fract(52.982919 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float visible = 0.0;
  for (int i = 0; i < uSteps; ++i) {
    vec3 p = start + span * ((float(i) + jitter) / float(uSteps));
    vec3 edge = abs(p - 0.5);
    float inside = 1.0 - smoothstep(0.40, 0.50, max(max(edge.x, edge.y), edge.z));
    visible += texture(uNearSun, p) * inside;
  }
  // Henyey-Greenstein phase and single scattering in a short homogeneous segment.
  const float g = 0.64;
  float phase = (1.0 - g*g) / (12.56637 * pow(max(1.0 + g*g - 2.0*g*mu, 0.01), 1.5));
  float scattered = (1.0 - exp(-uDustDensity * reach)) * smoothstep(0.0, 0.35, mu);
  outputColor.rgb += uIrradiance * (phase * scattered * visible / float(uSteps));
}
`;

export class DustLightEffect extends Effect {
  // Even behind a uniform early return, WebGL validates sampler2DShadow.
  // A null sampler can bind an ordinary colour texture and invalidate the whole
  // grade. Effect.dispose releases this owned 1x1 texture, never the borrowed map.
  private readonly emptyShadow = new DepthTexture(1, 1);

  constructor(
    private scene: Scene,
    private view: Camera,
    samples: number,
  ) {
    super("DustShafts", FRAGMENT, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, Uniform<unknown>>([
        ["uNearSun", new Uniform(null)],
        ["uInvProjection", new Uniform(view.projectionMatrixInverse)],
        ["uViewToSun", new Uniform(new Matrix4())],
        ["uToLight", new Uniform(new Vector3())],
        ["uIrradiance", new Uniform(new Vector3())],
        ["uDustDensity", new Uniform(0)],
        ["uSteps", new Uniform(samples)],
      ]),
    });
    this.emptyShadow.compareFunction = LessEqualCompare;
    this.emptyShadow.needsUpdate = true;
    this.uniforms.get("uNearSun")!.value = this.emptyShadow;
  }

  update() {
    const u = this.uniforms;
    const binding = nearSuns.get(this.scene);
    const depth = binding?.light.shadow.map?.depthTexture;
    u.get("uDustDensity")!.value = 0;
    u.get("uNearSun")!.value = this.emptyShadow;
    if (!binding?.focus || !depth?.compareFunction || binding.state.preset.night) return;
    const { state, light, focus } = binding;
    const height = Math.abs(this.view.matrixWorld.elements[13] - focus.y);
    if (height >= 40) return;
    u.get("uNearSun")!.value = depth;
    u.get("uViewToSun")!.value.multiplyMatrices(light.shadow.matrix, this.view.matrixWorld);
    u.get("uToLight")!
      .value.set(...state.sourceDir)
      .transformDirection(this.view.matrixWorldInverse);
    u.get("uIrradiance")!
      .value.set(...state.keyColor)
      .multiplyScalar(state.keyIntensity);
    u.get("uDustDensity")!.value = state.preset.fog.density * 6 * (1 - height / 40);
  }
}
