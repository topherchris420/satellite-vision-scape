import * as T from "three";
import { roadFinish } from "../effects/RoadFinish";
import { heading, LENGTH, path, PUDDLES } from "./course";
import type { Comfort } from "./actors";
import type { JoyrideState } from "./model";
import { conditions } from "./presentation";
import { lens, lightning, rainfall } from "./storm";
import { landscape } from "./landscape";
import { primitives, sceneryBatch, sceneryMaterials } from "./sceneryBatch";
import { asphalt, ranges, shoulders, noiseTile, SUN, sunsetSky } from "./sunset";
import { trackside } from "./trackside";
import { trackVisibility } from "./visibility";
import { stormArt } from "./stormArt";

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
  // Capture the opening light once. Modulate its intensity as dusk advances.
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
  const fill = new T.HemisphereLight(0xc4d9ff, 0xdc865d, 1.16);
  world.add(fill, sun, rim);
  const haze = scene.fog;
  const sunset = new T.Color(0xff9685),
    twilight = new T.Color(0x283762);
  let aerial: ReturnType<typeof stormArt> | null = null;
  const rain = rainfall(lite);
  const optics = lens(lite);
  const bolt = lightning();
  const glare = new T.Color(0xb4c8ff);
  scene.add(rain.lines, bolt.mesh);
  const materials = sceneryMaterials();
  const parts = primitives(lite);
  const chunks: { group: T.Group; bounds: T.Box3; clip: ReturnType<typeof trackVisibility>[] }[] =
    [];
  const frustum = new T.Frustum();
  const projection = new T.Matrix4();
  // Extend the course beyond the start and finish so a chase camera never
  // sees the edge of the scenery during the countdown or finish animation.
  for (let from = -CHUNK; from < LENGTH + CHUNK; from += CHUNK) {
    const kit = sceneryBatch(parts);
    landscape(kit, from, from + CHUNK, lite);
    trackside(kit, from, from + CHUNK);
    const group = kit.finish(materials);
    group.name = "Joyride track " + from;
    // The merged geometry has a very loose bounding sphere. Test the
    // complete box, including its mirrored extent and lamp halos.
    const bounds = new T.Box3().setFromObject(group).expandByScalar(6);
    bounds.min.y = -bounds.max.y;
    const clip = [];
    for (const mesh of group.children) {
      if (mesh instanceof T.Mesh && !mesh.material.transparent) {
        clip.push(trackVisibility(mesh.geometry));
      }
    }
    chunks.push({ group, bounds, clip });
    world.add(group);
  }
  parts.dispose();
  world.traverse((o) => {
    if (!(o instanceof T.Mesh && o.material === materials.shade)) o.layers.enable(MIRROR_LAYER);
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
  if (lite) detail.anisotropy = 1;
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
  // The reflection and main pass share the same pose and world transforms.
  scene.matrixWorldAutoUpdate = false;
  let disposed = false;
  function render(
    camera: T.PerspectiveCamera,
    state: JoyrideState,
    { reducedMotion: reduced, flashing }: Comfort,
    submit?: (frustum: T.Frustum, origin: T.Vector3) => void,
  ) {
    if (disposed) return;
    const { car, elapsed } = state;
    const { s } = car;
    const weather = conditions(elapsed, s);
    if (state.aerialFinale && !aerial) aerial = stormArt(scene, lite);
    aerial?.update(state, reduced, flashing);
    // A strike lifts the whole sky at once. With flashing off, only the far
    // bolt shows, and the light on the road never changes.
    const strike = bolt.update(state, flashing);
    const night = weather.night * (1 - 0.4 * strike);
    haze.density = weather.mist;
    haze.color.copy(sunset).lerp(twilight, Math.pow(weather.night, 0.38));
    if (strike > 0) haze.color.lerp(glare, 0.42 * strike);
    sun.intensity = 3.85 - 3.32 * night;
    fill.intensity = 1.06 - 0.5 * night;
    rim.intensity = 0.9 + 0.45 * night + 3.4 * strike;
    scene.environmentIntensity = 1 - 0.64 * night;
    ridges.material.color.setRGB(1 - 0.88 * night, 1 - 0.42 * night, 1 + night);
    sky.material.uniforms.weather.value.set(reduced ? 0 : elapsed, weather.rain, night);
    const asphalt = road.material.uniforms;
    asphalt.storm.value.set(weather.rain, night, haze.density);
    asphalt.haze.value.copy(haze.color);
    // Hold the pool you are leaving until it is behind every camera.
    const water = PUDDLES.find((p) => p.s + p.length > s - 16);
    if (water) asphalt.pool.value.set(water.x, water.s, water.width, water.length);
    dirt.material.uniforms.haze.value.copy(haze.color);
    dirt.material.uniforms.night.value = night;
    const yaw = heading(s) + car.yaw;
    path(s, car.x, car.y, asphalt.chassis.value);
    asphalt.lamps.value.set(Math.sin(yaw), Math.cos(yaw), state.braking || state.drifting ? 1 : 0);
    rain.update(elapsed, weather.rain, car.speed, heading(s), reduced);
    camera.updateWorldMatrix(true, false);
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const distance = Math.min(lite ? 275 : 380, 2.25 / haze.density);
    for (let i = 0; i < chunks.length; i++) {
      const end = i * CHUNK;
      const { group, bounds, clip } = chunks[i];
      group.visible =
        end >= s - distance && end - CHUNK <= s + distance && frustum.intersectsBox(bounds);
      if (group.visible) for (const update of clip) update(frustum);
    }
    const destination = renderer.getRenderTarget();
    if (destination) resolutionXY.set(destination.width, destination.height);
    else renderer.getDrawingBufferSize(resolutionXY);
    road.material.uniforms.screen.value.copy(resolutionXY);
    const height = materials.beacons.uniforms.viewportHeight;
    ridges.position.set(camera.position.x, 0, camera.position.z);
    dirt.position.set(camera.position.x, -0.04, camera.position.z);
    scene.updateMatrixWorld();
    submit?.(frustum, camera.position);
    if (target) {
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
    optics.draw(renderer, scene, camera, resolutionXY, reduced ? 0 : car.speed);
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
    aerial?.dispose();
    rain.dispose();
    bolt.dispose();
    optics.dispose();
    target?.dispose();
    environment?.dispose();
    tile.dispose();
    detail.dispose();
    chunks.length = 0;
    world.clear();
  }
  return { scene, render, dispose };
}
