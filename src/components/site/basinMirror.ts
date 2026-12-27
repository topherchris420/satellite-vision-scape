import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { capLight } from "@/lib/cap-light";
import { getNoiseTexture } from "@/lib/terrain/noise-texture";
import type { SurfaceTrace, traceRect } from "@/lib/reference-layout";
import { windUniforms } from "@/lib/wind";

export type LandscapePatch = {
  trace: SurfaceTrace;
  geometry: THREE.BufferGeometry;
  rect: ReturnType<typeof traceRect>;
  grade: { elevation: number };
};

export const BANK_HEIGHT = 0.07;
export const WATER_HEIGHT = 0.025;
const REACH = 65;

// A thin, transparent specular layer over the existing PBR water. The body
// colour, direct light, shadows and distant environment stay on the base.
const waterShader = {
  name: "Basin reflection",
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uNoise: { value: null },
    uFade: { value: 0 },
    uDrift: { value: new THREE.Vector2() },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vMirror;
    varying vec3 vWorld;
    void main() {
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vMirror = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D uNoise;
    uniform float uFade;
    uniform vec2 uDrift;
    varying vec4 vMirror;
    varying vec3 vWorld;
    void main() {
      if (uFade <= 0.0 || vMirror.w <= 0.0) discard;
      vec2 uv = vMirror.xy / vMirror.w;
      vec2 edge = min(uv, 1.0 - uv);
      float coverage = smoothstep(0.0, 0.04, min(edge.x, edge.y));
      vec2 p = vWorld.xz;
      vec2 waves = texture2D(uNoise, p * vec2(0.13, 0.41) - uDrift).rg - 0.5;
      waves += 0.5 * (texture2D(uNoise, p.yx * vec2(0.33, 0.84) - uDrift.yx * 1.7).ba - 0.5);
      vec3 n = normalize(vec3(waves.x * 0.08, 1.0, waves.y * 0.08));
      vec3 toEye = normalize(cameraPosition - vWorld);
      float fresnel = 0.02 + 0.98 * pow(1.0 - clamp(dot(toEye, n), 0.0, 1.0), 5.0);
      vec3 light = texture2D(tDiffuse, uv + waves * vec2(0.012, 0.023)).rgb;
      ${capLight("light")}
      gl_FragColor = vec4(light, fresnel * coverage * uFade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

/**
 * One mirrored camera shared by the pool and the ponds. The Reflector clips
 * anything below the surface and reuses the main view's shadow maps.
 */
export function createBasinMirror(patches: LandscapePatch[]) {
  const basins = patches
    .filter((p) => p.trace.kind === "water")
    .map(({ geometry, rect, grade }) => {
      const at = new THREE.Vector3(
        rect.pos[0],
        grade.elevation + BANK_HEIGHT + WATER_HEIGHT,
        rect.pos[1],
      );
      const placement = new THREE.Matrix4().makeRotationY(rect.rotY).setPosition(at);
      const bounds = new THREE.Box3()
        .setFromBufferAttribute(geometry.getAttribute("position") as THREE.BufferAttribute)
        .applyMatrix4(placement);
      // Reflector takes its local +Z as the reflecting normal.
      return { at, bounds, yaw: rect.rotY, shape: geometry.clone().rotateX(Math.PI / 2) };
    });
  if (!basins.length) return null;
  const mesh = new Reflector(basins[0].shape, {
    textureWidth: 384,
    textureHeight: 256,
    multisample: 0,
    clipBias: 0.001,
    shader: waterShader,
  });
  mesh.name = "basin-reflection";
  mesh.visible = false;
  const material = mesh.material as THREE.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -1;
  const u = material.uniforms;
  u.uNoise.value = getNoiseTexture();

  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  let viewer: THREE.Camera | null = null;
  let basin: (typeof basins)[number] | null = null;
  let fade = 0;
  let frame = 0;
  let lastDraw = -2;
  const reflect = mesh.onBeforeRender;
  mesh.onBeforeRender = function (gl, scene, camera, geometry, mat, group) {
    // Never reflect a cube-probe face or a depth/normal pass back into itself.
    u.uFade.value = camera === viewer && !scene.overrideMaterial ? fade : 0;
    if (!u.uFade.value || frame - lastDraw < 2) return;
    // The sky reconstructs its rays from the inverse projection, which has
    // to follow changes to the driver's FOV even after the camera was cloned.
    mesh.getReflectionCamera(camera).projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    reflect.call(mesh, gl, scene, camera, geometry, mat, group);
    lastDraw = frame;
  };
  return {
    mesh,
    update(camera: THREE.Camera, elapsed: number) {
      frame++;
      viewer = camera;
      camera.updateWorldMatrix(true, false);
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection);
      let nearest = REACH;
      let next: typeof basin = null;
      for (const b of basins) {
        const distance = b.bounds.distanceToPoint(camera.position);
        if (
          distance >= nearest ||
          camera.position.y <= b.at.y + 0.03 ||
          !frustum.intersectsBox(b.bounds)
        )
          continue;
        nearest = distance;
        next = b;
      }
      if (next !== basin) {
        basin = next;
        mesh.visible = !!next;
        if (!next) return;
        mesh.geometry = next.shape;
        mesh.position.copy(next.at);
        mesh.rotation.set(-Math.PI / 2, next.yaw, 0, "YXZ");
        lastDraw = -2;
      }
      fade = 1 - THREE.MathUtils.smoothstep(nearest, REACH * 0.65, REACH);
      u.uDrift.value.copy(windUniforms.uWindDir.value).multiplyScalar(elapsed * 0.045);
    },
    dispose() {
      mesh.dispose();
      for (const b of basins) b.shape.dispose();
    },
  };
}
