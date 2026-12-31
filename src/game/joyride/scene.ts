import * as T from "three";
import { roadFinish } from "../effects/RoadFinish";
import { heading, LENGTH, path, PUDDLES } from "./course";
import type { Comfort } from "./actors";
import type { RearView } from "./mirrors";
import { eventArt } from "./eventArt";
import type { JoyrideState } from "./model";
import { film, type Mover, type Shot } from "./film";
import { groundLight } from "./light";
import { conditions } from "./presentation";
import { STILL, type Streak } from "./speed";
import { lens, lightning, rainfall } from "./storm";
import { bush } from "./bush";
import { facility, rubble } from "./landscape";
import { primitives, sceneryBatch, sceneryMaterials } from "./sceneryBatch";
import { asphalt, holed, ranges, shoulders, noiseTile, SUN, sunsetSky } from "./sunset";
import { SHADOW_ASPECT, sunShadow } from "./sunShadow";
import { trackside } from "./trackside";
import { trackVisibility } from "./visibility";

// A separate layer keeps particles, dirt and the reflective surface itself out
// of the small mirror pass. No changes to caller-owned visibility.
export const MIRROR_LAYER = 19;
const CHUNK = 166;

export type Scene = ReturnType<typeof createScene>;

/** How a frame is taken, beyond what the player has turned down. */
export interface Exposure extends Comfort {
  /** Metres to what is in focus. 0 keeps everything sharp. */
  focus?: number;
  /** Borrow the weather of this moment of a run, and hold it. */
  hour?: number;
  packDepth?: boolean;
  rear?: RearView;
  /** How long the shutter stays open, and what speed does to the glass and the rain. */
  streak?: Streak;
}

/** `photo` is the HDRI for the sky, or null to draw one. */
export function createScene(
  renderer: T.WebGLRenderer,
  lite: boolean,
  photo: T.Texture | null = null,
) {
  const scene = new T.Scene();
  const world = new T.Group();
  scene.add(world);
  const tile = noiseTile();
  const sky = sunsetSky(tile, photo, lite);
  const ridges = ranges(tile, lite);
  world.add(sky, ridges);
  // Convolve each sky only once. Clear air gets its own sun and horizon
  // in the chrome. The storm sky must never show in dry bodywork.
  const canProbe =
    renderer.extensions.has("EXT_color_buffer_float") ||
    renderer.extensions.has("EXT_color_buffer_half_float");
  function probe(source: T.Scene) {
    if (!canProbe) return null;
    const skyCube = new T.WebGLCubeRenderTarget(lite ? 32 : 128, { type: T.HalfFloatType });
    const pmrem = new T.PMREMGenerator(renderer);
    try {
      new T.CubeCamera(0.1, 1400, skyCube).update(renderer, source);
      return pmrem.fromCubemap(skyCube.texture);
    } finally {
      pmrem.dispose();
      skyCube.dispose();
    }
  }
  const environment = probe(scene);
  let clearLight: T.WebGLRenderTarget | null = null;
  scene.environment = environment?.texture ?? null;
  scene.environmentIntensity = 1.06;
  scene.fog = new T.FogExp2(0xee9f78, 0.007);
  const sun = new T.DirectionalLight(0xffc487, 4.15);
  sun.position.copy(SUN);
  const rim = new T.DirectionalLight(0x72c5ff, 0.83);
  rim.position.set(-3, 2.4, 4);
  const fill = new T.HemisphereLight(0xc4d9ff, 0xdc865d, 1.16);
  world.add(fill, sun, rim);
  const light = groundLight();
  const soft = lite ? null : sunShadow(renderer, sun, light);
  if (soft) {
    scene.add(sun, sun.target, soft.root);
    // The same light falls on what the road shows back.
    sun.layers.enable(MIRROR_LAYER);
  }
  const haze = scene.fog;
  sky.material.uniforms.haze.value = haze.color;
  const sunset = new T.Color(0xcf9c86),
    twilight = new T.Color(0x1c3a4c),
    clear = new T.Color(0xdfc3a6);
  // Under cloud the far side of everything is lit by cold sky. In the open the
  // same light has crossed miles of pale sand first.
  const cold = new T.Color(0x72c5ff),
    open = new T.Color(0xe6dccd);
  const rain = rainfall(lite);
  const stock = lite ? null : film(renderer, light);
  const optics = stock ? null : lens(lite);
  const bolt = lightning();
  const glare = new T.Color(0xb4c8ff);
  scene.add(rain.lines, bolt.mesh);
  const detail = roadFinish();
  if (lite) detail.anisotropy = 1;
  const materials = sceneryMaterials(lite ? null : detail);
  const parts = primitives(lite);
  const chunks: { group: T.Group; bounds: T.Box3; clip: ReturnType<typeof trackVisibility>[] }[] =
    [];
  const frustum = new T.Frustum();
  const projection = new T.Matrix4();
  // Extend the course beyond the start and finish so a chase camera never
  // sees the edge of the scenery during the countdown or finish animation.
  for (let from = -CHUNK; from < LENGTH + CHUNK; from += CHUNK) {
    const kit = sceneryBatch(parts, !lite);
    rubble(kit, from, from + CHUNK, lite);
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
        if (mesh.material === materials.solid || mesh.material === materials.panel)
          soft?.cast(mesh);
        clip.push(trackVisibility(mesh.geometry));
      }
    }
    chunks.push({ group, bounds, clip });
    world.add(group);
  }
  // The real site stands apart from the course and is seen from most of it.
  const site = sceneryBatch(parts, !lite);
  facility(site, lite);
  const pineGap = site.finish(materials, true);
  pineGap.name = "Pine Gap";
  const landmarks: ReturnType<typeof trackVisibility>[] = [];
  for (const mesh of pineGap.children) {
    if (!(mesh instanceof T.Mesh) || mesh.material.transparent) continue;
    if (mesh.material !== materials.lit) soft?.cast(mesh);
    landmarks.push(trackVisibility(mesh.geometry));
  }
  world.add(pineGap);
  const event = eventArt(lite);
  for (const mesh of event.root.children) {
    soft?.cast(mesh as T.Mesh);
    landmarks.push(trackVisibility((mesh as T.Mesh).geometry));
  }
  world.add(event.root);
  const scrub = bush(lite);
  world.add(scrub.root);
  parts.dispose();
  world.traverse((o) => {
    // The bush stands behind the rail, where the road cannot show it.
    const seen = !(o instanceof T.Mesh && o.material === materials.shade);
    if (seen && o.parent !== scrub.root) o.layers.enable(MIRROR_LAYER);
    if (o !== ridges) {
      o.updateMatrixWorld(true);
      o.matrixAutoUpdate = false;
      o.matrixWorldAutoUpdate = false;
    }
  });
  // Mip levels stand in for the scatter of a rough surface: the drier the
  // road, the blurrier the level it reads.
  const target = lite
    ? null
    : new T.WebGLRenderTarget(512, 288, {
        type: environment ? T.HalfFloatType : T.UnsignedByteType,
        generateMipmaps: true,
        minFilter: T.LinearMipmapLinearFilter,
      });
  const mirror = new T.PerspectiveCamera();
  mirror.layers.set(MIRROR_LAYER);
  mirror.matrixAutoUpdate = false;
  const reflectY = new T.Matrix4().makeScale(1, -1, 1);
  const road = asphalt(tile, detail, target?.texture ?? null, light, !lite, SHADOW_ASPECT);
  const dirt = shoulders(tile, detail, light, !lite, SHADOW_ASPECT);
  // Draw near opaque geometry first to avoid shading all of the hidden sky
  // and gravel on software renderers.
  sky.renderOrder = 102;
  dirt.renderOrder = 101;
  const whole = [road.material, dirt.material];
  const cut = whole.map(holed);
  world.add(road, dirt);
  const resolutionXY = new T.Vector2();
  const ahead = new T.Vector3();
  const shot: Shot = {
    dt: 0,
    speed: 0,
    storm: new T.Vector3(),
    reduced: false,
    streak: STILL,
    focus: 0,
    packDepth: false,
    movers: [],
    lamp: new T.Vector3(),
    lampAxis: new T.Vector3(),
  };
  let filmed = -1;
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
    {
      reducedMotion: reduced,
      flashing,
      focus = 0,
      hour,
      packDepth = false,
      rear,
      streak = STILL,
    }: Exposure,
    submit?: (frustum: T.Frustum, origin: T.Vector3) => void,
    movers: Mover[] = [],
  ) {
    if (disposed) return;
    const { car, elapsed } = state;
    const { s } = car;
    const dry = !!state.takedown?.dry;
    const weather = conditions(hour ?? elapsed, s, dry);
    // A strike lifts the whole sky at once. With flashing off, only the far
    // bolt shows, and the light on the road never changes.
    const strike = bolt.update(state, flashing);
    const night = weather.night * (1 - 0.4 * strike);
    haze.density = weather.mist;
    haze.color.copy(sunset).lerp(twilight, Math.pow(weather.night, 0.38));
    if (dry) haze.color.copy(clear);
    if (strike > 0) haze.color.lerp(glare, 0.42 * strike);
    sun.intensity = dry ? 4.34 : 3.85 - 3.32 * night;
    fill.intensity = 1.06 - 0.5 * night;
    rim.color.copy(dry ? open : cold);
    rim.intensity = dry ? 0.95 : 0.9 + 0.45 * night + 3.4 * strike;
    scene.environmentIntensity = dry ? 0.78 : 1 - 0.64 * night;
    ridges.material.uniforms.haze.value.copy(haze.color);
    ridges.material.uniforms.night.value = night;
    materials.panel.userData.night.value = night;
    sky.material.uniforms.weather.value.set(reduced ? 0 : elapsed, weather.rain, night);
    sky.material.uniforms.gone.value = weather.night;
    if (dry && !clearLight && canProbe) {
      const openSky = new T.Scene();
      const hills = ridges.clone();
      hills.position.set(0, 0, 0);
      openSky.add(sky.clone(), hills);
      clearLight = probe(openSky);
    }
    scene.environment = (dry ? clearLight : environment)?.texture ?? null;
    const asphalt = road.material.uniforms;
    asphalt.storm.value.set(weather.rain, night, haze.density);
    asphalt.haze.value.copy(haze.color);
    // Hold the pool you are leaving until it is behind every camera.
    const water = PUDDLES.find((p) => p.s + p.length > s - 16);
    if (water) asphalt.pool.value.set(water.x, water.s, water.width, water.length);
    dirt.material.uniforms.haze.value.copy(haze.color);
    dirt.material.uniforms.night.value = night;
    dirt.material.uniforms.mist.value = haze.density;
    dirt.material.uniforms.clear.value = +dry;
    scrub.shade(night, haze.density);
    for (const { userData } of [materials.solid, materials.tall])
      if (userData.wet) userData.wet.value = weather.rain;
    light.dig(state);
    const ground = light.uniforms.pitCount.value ? cut : whole;
    [road.material, dirt.material] = ground;
    const yaw = heading(s) + car.yaw;
    // Off its wheels its lamps point anywhere but down the road.
    path(s, car.x, car.y + (state.takedown?.crash ? 9 : 0), asphalt.chassis.value);
    asphalt.dip.value = hour === undefined ? 1 : 0.16;
    asphalt.lamps.value.set(Math.sin(yaw), Math.cos(yaw), state.braking || state.drifting ? 1 : 0);
    rain.update(elapsed, weather.rain, car.speed, heading(s), reduced, streak.rush, dry);
    const destination = renderer.getRenderTarget();
    const height = materials.beacons.uniforms.viewportHeight;
    const distance = Math.min(lite ? 275 : 470, 2.25 / haze.density);
    // Camera-relative instances and the compact scenery indices must be
    // selected separately for the road behind and the road ahead.
    function select(eye: T.PerspectiveCamera, range: number) {
      eye.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(
        projection.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse),
      );
      scrub.update(eye.position, frustum, reduced ? 0 : elapsed);
      for (let i = 0; i < chunks.length; i++) {
        const end = i * CHUNK;
        const { group, bounds, clip } = chunks[i];
        group.visible =
          end >= s - range && end - CHUNK <= s + range && frustum.intersectsBox(bounds);
        if (group.visible) for (const update of clip) update(frustum);
      }
      for (const update of landmarks) update(frustum);
      ridges.position.set(eye.position.x, 0, eye.position.z);
      dirt.position.set(eye.position.x, -0.04, eye.position.z);
      scene.updateMatrixWorld();
      submit?.(frustum, eye.position);
    }
    if (rear) {
      const visible = rear.car.visible;
      const planar = road.material.uniforms.reflectionMap;
      const saved = planar.value;
      try {
        // The rear camera sits above the boot. Never render its own
        // texture or sample the front view's reflection of the asphalt.
        rear.car.visible = false;
        planar.value = null;
        height.value = rear.target.height;
        road.material.uniforms.screen.value.set(rear.target.width, rear.target.height);
        select(rear.camera, Math.min(distance, lite ? 145 : 245));
        renderer.setRenderTarget(rear.target);
        renderer.render(scene, rear.camera);
      } finally {
        renderer.setRenderTarget(destination);
        rear.car.visible = visible;
        planar.value = saved;
      }
    }
    if (destination) resolutionXY.set(destination.width, destination.height);
    else renderer.getDrawingBufferSize(resolutionXY);
    road.material.uniforms.screen.value.copy(resolutionXY);
    select(camera, distance);
    if (target && !dry) {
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
    camera.getWorldDirection(ahead).setY(0).normalize().multiplyScalar(34);
    soft?.aim(ahead.add(asphalt.chassis.value).setY(0), night);
    optics?.draw(
      renderer,
      scene,
      camera,
      resolutionXY,
      reduced ? 0 : car.speed,
      night,
      packDepth,
      streak,
      asphalt.chassis.value,
    );
    if (stock) {
      shot.dt = Math.max(0, elapsed - filmed);
      filmed = elapsed;
      shot.speed = car.speed;
      shot.storm.copy(asphalt.storm.value);
      shot.reduced = reduced;
      shot.streak = streak;
      shot.focus = focus;
      shot.packDepth = packDepth;
      shot.movers = movers;
      shot.lampAxis.set(Math.sin(yaw), -0.045, -Math.cos(yaw)).normalize();
      shot.lamp.copy(asphalt.chassis.value).addScaledVector(shot.lampAxis, 2.2);
      shot.lamp.y = car.y + 0.66;
      stock.draw(scene, camera, resolutionXY, shot);
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    scene.remove(world);
    scene.environment = null;
    for (const g of geometries) g.dispose();
    geometries.clear();
    for (const mat of Object.values(materials)) mat.dispose();
    for (const mesh of [sky, ridges]) mesh.material.dispose();
    for (const material of [...whole, ...cut]) material.dispose();
    scrub.dispose();
    event.dispose();
    rain.dispose();
    bolt.dispose();
    optics?.dispose();
    stock?.dispose();
    soft?.dispose();
    photo?.dispose();
    target?.dispose();
    environment?.dispose();
    clearLight?.dispose();
    tile.dispose();
    detail.dispose();
    chunks.length = 0;
    world.clear();
  }
  return {
    scene,
    render,
    dispose,
    /** Build every shader now, so the first missile does not stop the game to do it. */
    async warm(camera: T.Camera) {
      const spare = new T.Group();
      const g = new T.BufferGeometry();
      for (const material of cut) spare.add(new T.Mesh(g, material));
      scene.add(spare);
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget((stock ?? optics)!.target);
      // Without the extension the first frame waits for them instead, still before the start.
      const ready = renderer.extensions.has("KHR_parallel_shader_compile")
        ? renderer.compileAsync(scene, camera)
        : renderer.compile(scene, camera);
      renderer.setRenderTarget(before);
      spare.removeFromParent();
      await ready;
    },
    /** 0 to 1: the share of its pixels this machine can afford. Extras go before sharpness does. */
    strain(share: number) {
      if (!stock) return;
      if (share < 0.45) stock.airy = false;
      else if (share > 0.8) stock.airy = true;
    },
    /** What the actors need to belong to the same evening: its light, air and road. */
    ground: {
      tile,
      detail,
      light,
      haze: haze.color,
      storm: road.material.uniforms.storm.value as T.Vector3,
      road: road.material,
    },
  };
}
