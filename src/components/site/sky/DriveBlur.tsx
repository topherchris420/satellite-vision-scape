import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import {
  Matrix4,
  Uniform,
  Vector3,
  type Camera,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import type { Game } from "@/game/Game";
import { DriveShutter } from "./shutter";

// The car travels with the camera. Exclude its actual body volume, including
// the interior, instead of blurring it like stationary roadside scenery.
// Reject taps across depth edges so a bright sky never bleeds onto the bonnet.
const FRAGMENT = /* glsl */ `
uniform float uShutter;
uniform mat4 uLastClip;
uniform mat4 uCarFromClip;
uniform vec3 uCarSize;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  outputColor = inputColor;
  if (uShutter <= 0.0 || depth >= 1.0) return;
  vec4 clip = vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  vec4 prev = uLastClip * clip;
  if (prev.w <= 0.0) return;
  vec4 local = uCarFromClip * clip;
  vec3 q = abs(local.xyz / max(local.w, 1e-6)) - uCarSize;
  float outside = smoothstep(0.0, 0.35, max(q.x, max(q.y, q.z)));
  vec2 pixels = (prev.xy / prev.w - clip.xy) * 0.5 * resolution * (uShutter * outside);
  float span = length(pixels);
  if (span < 0.65) return;
  vec2 stepUV = pixels * texelSize * min(1.0, 12.0 / span) * 0.25;
  float z = -getViewZ(depth);
  vec3 total = inputColor.rgb;
  float weight = 1.0;
  for (int i = -2; i <= 2; ++i) {
    if (i == 0) continue;
    vec2 where = clamp(uv + float(i) * stepUV, vec2(0.0), vec2(1.0));
    float delta = abs(getViewZ(readDepth(where)) + z);
    float w = 1.0 - smoothstep(0.03 * z, 0.12 * z, delta);
    total += texture2D(inputBuffer, where).rgb * w;
    weight += w;
  }
  outputColor.rgb = total / weight;
}
`;

class DriveBlurEffect extends Effect {
  private readonly shutter = new DriveShutter();
  active = false;

  constructor(
    private camera: Camera,
    private game: Game | null,
  ) {
    super("DriveBlur", FRAGMENT, {
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, Uniform<unknown>>([
        ["uShutter", new Uniform(0)],
        ["uLastClip", new Uniform(new Matrix4())],
        ["uCarFromClip", new Uniform(new Matrix4())],
        ["uCarSize", new Uniform(new Vector3())],
      ]),
    });
  }

  update(_renderer: WebGLRenderer, _input: WebGLRenderTarget, dt: number) {
    const car = this.active && this.game?.interaction.driven;
    const scale = this.shutter.sample(this.camera, car ? car.physics.speed : 0, dt);
    this.uniforms.get("uShutter")!.value = scale;
    if (!car || !scale) return;
    this.uniforms.get("uLastClip")!.value.copy(this.shutter.reproject);
    this.uniforms
      .get("uCarFromClip")!
      .value.copy(car.frame.matrixWorld)
      .invert()
      .multiply(this.shutter.clipToWorld);
    const box = car.spec.collider;
    this.uniforms
      .get("uCarSize")!
      .value.set(
        box.halfWidth + 0.2,
        box.height + 0.2,
        box.halfLength + Math.abs(box.centerZ) + 0.2,
      );
  }
}

export function DriveBlur({ game, active }: { game: Game | null; active: boolean }) {
  const camera = useThree((s) => s.camera);
  const effect = useMemo(() => new DriveBlurEffect(camera, game), [camera, game]);
  useEffect(() => () => effect.dispose(), [effect]);
  useEffect(() => {
    effect.active = active;
  }, [effect, active]);
  return <primitive object={effect} dispose={null} />;
}
