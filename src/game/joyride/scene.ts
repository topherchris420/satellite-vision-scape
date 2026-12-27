import * as T from "three";
import { roadFinish } from "../effects/RoadFinish";
import { LENGTH } from "./course";
import { landscape } from "./landscape";
import { primitives, sceneryBatch, sceneryMaterials } from "./sceneryBatch";
import { asphalt, ranges, shoulders, noiseTile, SUN, sunsetSky } from "./sunset";
import { trackside } from "./trackside";

// A separate layer keeps actors, particles, dirt and the reflective surface
// itself out of the small mirror pass. No changes to caller-owned visibility.
const MIRROR_LAYER = 19;
const CHUNK = 166;

export function createScene(renderer: T.WebGLRenderer, lite: boolean) {
  const scene = new T.Scene();
  const world = new T.Group();
  scene.add(world);
  const tile = noiseTile();
  const sky = sunsetSky(tile);
  const ridges = ranges();
  world.add(sky, ridges);
  // The static sky is sampled once, before adding any cars or road furniture.
  let environment: T.WebGLRenderTarget | null = null;
  if (
    renderer.extensions.has("EXT_color_buffer_float") ||
    renderer.extensions.has("EXT_color_buffer_half_float")
  ) {
    const skyCube = new T.WebGLCubeRenderTarget(lite ? 32 : 128, { type: T.HalfFloatType });
    const pmrem = new T.PMREMGenerator(renderer);
    try {
      new T.CubeCamera(0.1, 1400, skyCube).update(renderer, scene);
      // Own the convolved target explicitly, including on repeated trips.
      environment = pmrem.fromCubemap(skyCube.texture);
      scene.environment = environment.texture;
    } finally {
      pmrem.dispose();
      skyCube.dispose();
    }
  }
  scene.environmentIntensity = 1.06;
  scene.fog = new T.FogExp2(0xee9f78, 0.007);
  const sun = new T.DirectionalLight(0xffc487, 4.15);
  sun.position.copy(SUN);
  const rim = new T.DirectionalLight(0x72c5ff, 0.83);
  rim.position.set(-3, 2.4, 4);
  world.add(new T.HemisphereLight(0xc4d9ff, 0xdc865d, 1.16), sun, rim);
  const materials = sceneryMaterials();
  const parts = primitives(lite);
  const chunks: T.Group[] = [];
  // Extend the course beyond the start and finish so a chase camera never
  // sees the edge of the scenery during the countdown or finish animation.
  for (let from = -CHUNK; from < LENGTH + CHUNK; from += CHUNK) {
    const kit = sceneryBatch(parts);
    landscape(kit, from, from + CHUNK, lite);
    trackside(kit, from, from + CHUNK);
    const group = kit.finish(materials);
    group.name = "Joyride track " + from;
    chunks.push(group);
    world.add(group);
  }
  parts.dispose();
  world.traverse((o) => {
    o.layers.enable(MIRROR_LAYER);
    if (o !== ridges) {
      o.updateMatrixWorld(true);
      o.matrixAutoUpdate = false;
      o.matrixWorldAutoUpdate = false;
    }
  });
  const target = lite ? null : new T.WebGLRenderTarget(320, 180);
  const mirror = new T.PerspectiveCamera();
  mirror.layers.set(MIRROR_LAYER);
  mirror.matrixAutoUpdate = false;
  const reflectY = new T.Matrix4().makeScale(1, -1, 1);
  const detail = roadFinish();
  const road = asphalt(tile, detail, target?.texture ?? null);
  const dirt = shoulders(tile, detail);
  // Draw near opaque geometry first to avoid shading all of the hidden sky
  // and gravel on software renderers.
  sky.renderOrder = 102;
  dirt.renderOrder = 101;
  world.add(road, dirt);
  const resolutionXY = new T.Vector2();
  const geometries = new Set<T.BufferGeometry>();
  world.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Points) geometries.add(o.geometry);
  });
  let disposed = false;
  function render(camera: T.PerspectiveCamera, s: number) {
    if (disposed) return;
    const distance = lite ? 275 : 380;
    for (let i = 0; i < chunks.length; i++) {
      const end = i * CHUNK;
      chunks[i].visible = end >= s - distance && end - CHUNK <= s + distance;
    }
    const destination = renderer.getRenderTarget();
    if (destination) resolutionXY.set(destination.width, destination.height);
    else renderer.getDrawingBufferSize(resolutionXY);
    road.material.uniforms.screen.value.copy(resolutionXY);
    const height = materials.beacons.uniforms.viewportHeight;
    ridges.position.set(camera.position.x, 0, camera.position.z);
    dirt.position.set(camera.position.x, -0.04, camera.position.z);
    if (target) {
      camera.updateWorldMatrix(true, false);
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      mirror.matrix.copy(reflectY).multiply(camera.matrixWorld).multiply(reflectY);
      mirror.matrixWorldNeedsUpdate = true;
      height.value = target.height;
      renderer.setRenderTarget(target);
      try {
        renderer.render(scene, mirror);
      } finally {
        renderer.setRenderTarget(destination);
      }
    }
    height.value = resolutionXY.y;
    renderer.render(scene, camera);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    scene.remove(world);
    scene.environment = null;
    for (const g of geometries) g.dispose();
    geometries.clear();
    for (const mat of Object.values(materials)) mat.dispose();
    for (const mesh of [sky, ridges, road, dirt]) mesh.material.dispose();
    target?.dispose();
    environment?.dispose();
    tile.dispose();
    detail.dispose();
    chunks.length = 0;
    world.clear();
  }
  return { scene, render, dispose };
}
