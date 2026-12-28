import * as T from "three";
import type { GroundLight } from "./light";
import { SUN } from "./sunset";
import { trackVisibility } from "./visibility";

/**
 * One shadow map for the evening sun, wrapped round the stretch of road in
 * front of the car. The sun stands ten degrees up, so a shadow is six times as
 * long as what casts it, and a map that is short and wide covers a long piece
 * of road. Cars and scenery use the map as three.js does. The road searches it
 * for whatever is in the way and softens each shadow by how far it has fallen.
 */
const WIDE = 84;
const TALL = 26;
const NEAR_SIDE = 205;
const DEPTH = 300;
export const SHADOW_ASPECT = TALL / WIDE;
const SIZE = [2048, 1024] as const;

const right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), SUN).normalize();
const upward = new T.Vector3().crossVectors(SUN, right).normalize();

/** Move a point so the map lands on whole texels. Otherwise every edge crawls as you drive. */
export function snapToMap(p: T.Vector3): T.Vector3 {
  const texel = [WIDE / SIZE[0], TALL / SIZE[1]];
  for (const [i, axis] of [right, upward].entries()) {
    const at = p.dot(axis);
    p.addScaledVector(axis, Math.round(at / texel[i]) * texel[i] - at);
  }
  return p;
}

export function sunShadow(renderer: T.WebGLRenderer, sun: T.DirectionalLight, light: GroundLight) {
  const map = renderer.shadowMap;
  map.enabled = true;
  // This type stores depths that can be blurred and read like any picture.
  map.type = T.VSMShadowMap;
  map.autoUpdate = false;
  sun.castShadow = true;
  const { shadow } = sun;
  shadow.mapSize.set(...SIZE);
  shadow.radius = 2.4;
  shadow.blurSamples = 7;
  shadow.bias = -0.0014;
  shadow.normalBias = 0.16;
  const eye = shadow.camera;
  eye.left = -WIDE / 2;
  eye.right = WIDE / 2;
  eye.top = TALL / 2;
  eye.bottom = -TALL / 2;
  eye.near = 1;
  eye.far = DEPTH;
  eye.updateProjectionMatrix();

  const root = new T.Group();
  root.name = "Sun shadow casters";
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const casters: {
    mesh: T.Mesh;
    bounds: T.Box3;
    clip: ReturnType<typeof trackVisibility>;
    count: number;
  }[] = [];
  const focus = new T.Vector3();
  return {
    root,
    /**
     * Scenery is cut down to what the camera sees, but a shadow can fall into
     * view from something out of it. Cast from the whole mesh instead.
     */
    cast(source: T.Mesh) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", source.geometry.getAttribute("position"));
      g.setIndex(source.geometry.index);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      const bounds = g.boundingBox!.clone();
      const mesh = new T.Mesh(g, material);
      const caster = { mesh, bounds, clip: trackVisibility(g), count: 0 };
      mesh.castShadow = true;
      mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      // Present in the shadow pass only.
      mesh.onBeforeShadow = () => g.setDrawRange(0, caster.count);
      mesh.onAfterShadow = () => g.setDrawRange(0, 0);
      casters.push(caster);
      root.add(mesh);
      // The visible mesh receives, and this map type would draw it again for that.
      source.receiveShadow = true;
      let range = 0;
      source.onBeforeShadow = () => {
        range = source.geometry.drawRange.count;
        source.geometry.setDrawRange(0, 0);
      };
      source.onAfterShadow = () => source.geometry.setDrawRange(0, range);
    },
    /** Aim at the road ahead. Call once the scene has moved, before it is drawn. */
    aim(at: T.Vector3, night: number) {
      snapToMap(focus.copy(at));
      sun.position.copy(focus).addScaledVector(SUN, NEAR_SIDE);
      sun.target.position.copy(focus);
      sun.updateMatrixWorld();
      sun.target.updateMatrixWorld();
      shadow.updateMatrices(sun);
      const frustum = shadow.getFrustum();
      for (const c of casters) {
        c.mesh.visible = frustum.intersectsBox(c.bounds);
        if (!c.mesh.visible) continue;
        c.mesh.geometry.setDrawRange(0, c.count);
        c.clip(frustum);
        c.count = c.mesh.geometry.drawRange.count;
        c.mesh.geometry.setDrawRange(0, 0);
      }
      const { uniforms } = light;
      // Missing until the first frame has been drawn.
      const depths = shadow.map?.texture ?? null;
      uniforms.shadowMap.value = depths;
      uniforms.shadowMatrix.value.copy(shadow.matrix);
      uniforms.shadowPower.value = depths ? 0.92 * (1 - 0.86 * night) : 0;
      map.needsUpdate = true;
    },
    dispose() {
      for (const { mesh } of casters) mesh.geometry.dispose();
      casters.length = 0;
      root.removeFromParent();
      material.dispose();
      shadow.dispose();
      light.uniforms.shadowMap.value = null;
      light.uniforms.shadowPower.value = 0;
    },
  };
}
