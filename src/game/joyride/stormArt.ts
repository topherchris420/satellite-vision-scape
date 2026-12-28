import * as T from "three";
import { heading, path } from "./course";
import type { JoyrideState } from "./model";
import { ROAD_CUE_SECONDS, scarHeight, STORM_SCARS, type StormScar } from "./stormRoad";

/** Art-only helicopter and scripted roadside effects. No trajectory or aircraft simulation. */
export function stormArt(scene: T.Scene, lite: boolean) {
  const root = new T.Group();
  root.name = "Optional fictional aerial finale";
  scene.add(root);
  const geometries = new Set<T.BufferGeometry>();
  const materials = new Set<T.Material>();
  function mesh(parent: T.Group, g: T.BufferGeometry, m: T.Material) {
    geometries.add(g);
    materials.add(m);
    const object = new T.Mesh(g, m);
    parent.add(object);
    return object;
  }
  const paint = new T.MeshStandardMaterial({ color: 0x263040, metalness: 0.38, roughness: 0.61 });
  const band = new T.MeshStandardMaterial({ color: 0xc9ccca, metalness: 0.3, roughness: 0.54 });
  const glazing = new T.MeshStandardMaterial({ color: 0x182d45, metalness: 0.65, roughness: 0.16 });
  const dark = new T.MeshStandardMaterial({ color: 0x252b32, roughness: 0.68 });
  const beacon = new T.MeshBasicMaterial({ color: 0x91cfff });
  const sphere = new T.SphereGeometry(1, lite ? 10 : 16, 8);
  const box = new T.BoxGeometry(1, 1, 1);
  const hull = new T.Group();
  hull.name = "Decorative police helicopter";
  root.add(hull);
  function part(
    parent: T.Group,
    g: T.BufferGeometry,
    material: T.Material,
    xyz: [number, number, number],
    scale: [number, number, number],
  ) {
    const object = mesh(parent, g, material);
    object.position.set(...xyz);
    object.scale.set(...scale);
    return object;
  }
  part(hull, sphere, paint, [0, 0, 0], [0.95, 0.83, 1.96]);
  part(hull, sphere, band, [0, -0.35, 0.35], [0.82, 0.52, 1.5]);
  part(hull, sphere, glazing, [0, 0.28, 0.98], [0.84, 0.62, 1.01]);
  part(hull, sphere, paint, [0, 0.75, -0.15], [0.55, 0.44, 0.86]);
  part(hull, box, paint, [0, 0.17, -2.5], [0.35, 0.36, 2.64]);
  part(hull, box, band, [0, 0.52, -3.8], [0.13, 1, 0.59]);
  part(hull, box, dark, [0, 0.15, -3.18], [1.6, 0.09, 0.52]);
  for (const side of [-1, 1]) {
    part(hull, box, dark, [side * 0.88, -0.9, -0.05], [0.13, 0.14, 2.8]);
    for (const z of [-0.8, 0.92])
      part(hull, box, dark, [side * 0.75, -0.67, z], [0.11, 0.55, 0.15]);
    part(hull, sphere, beacon, [side * 0.94, 0.03, -0.5], [0.1, 0.07, 0.12]);
  }
  const rotor = new T.Group();
  rotor.position.y = 1.17;
  hull.add(rotor);
  part(rotor, box, dark, [0, 0, 0], [6.7, 0.045, 0.2]);
  part(rotor, box, dark, [0, 0, 0], [0.2, 0.045, 6.7]);
  const tail = new T.Group();
  tail.position.set(0.16, 0.6, -3.77);
  hull.add(tail);
  part(tail, box, dark, [0, 0, 0], [0.045, 1.17, 0.11]);
  part(tail, box, dark, [0, 0, 0], [0.045, 0.11, 1.17]);

  // A physical raised rim and a dark recessed centre, integrated into the
  // rendered track. The tyre response samples the same smooth road profile.
  const stone = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const debrisMat = new T.MeshStandardMaterial({ color: 0x453b35, roughness: 1 });
  const vapour = new T.MeshBasicMaterial({
    color: 0x9a8b80,
    transparent: true,
    opacity: 0.29,
    depthWrite: false,
  });
  const glow = new T.MeshBasicMaterial({
    color: 0xff9c42,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  const warning = new T.MeshBasicMaterial({
    color: 0xffbf46,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const ringGeometry = new T.RingGeometry(0.82, 1, 36);
  const streakGeometry = new T.CylinderGeometry(0.035, 0.19, 1, 8);
  const pos = new T.Vector3();
  function patch(scar: StormScar) {
    const group = new T.Group();
    root.add(group);
    const n = 36,
      rings = 8,
      points: number[] = [],
      colors: number[] = [],
      indices: number[] = [];
    for (let j = 0; j <= rings; j++) {
      const r = j / rings;
      for (let k = 0; k <= n; k++) {
        const angle = (k * Math.PI * 2) / n;
        const x = scar.x + Math.cos(angle) * scar.width * r;
        const s = scar.s + Math.sin(angle) * scar.length * r;
        path(s, x, 0.008 + scarHeight(r), pos);
        points.push(pos.x, pos.y, pos.z);
        const grain = 0.64 + 0.36 * (0.5 + 0.5 * Math.sin(14.65 * k + j * 8.7));
        const rim = Math.sin(Math.PI * r) ** 2;
        colors.push(
          (0.036 + 0.12 * rim) * grain,
          (0.031 + 0.075 * rim) * grain,
          (0.034 + 0.05 * rim) * grain,
        );
        if (j && k) {
          const a = j * (n + 1) + k;
          indices.push(a, a - 1, a - n - 2, a, a - n - 2, a - n - 1);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const decal = mesh(group, geo, stone);
    decal.material.side = T.DoubleSide;
    const debris = new T.Group();
    group.add(debris);
    for (let k = 0; k < (lite ? 7 : 14); k++) {
      const a = k * 2.399963;
      const r = 0.65 + 0.17 * Math.sin(k * 7.2);
      const s = scar.s + Math.sin(a) * scar.length * r;
      const x = scar.x + Math.cos(a) * scar.width * r;
      path(s, x, scarHeight(r) + 0.085, pos);
      const chip = part(debris, box, debrisMat, [pos.x, pos.y, pos.z], [0.18, 0.11, 0.31]);
      chip.rotation.set(k * 0.7, k * 1.4, k * 0.2);
    }
    const cue = new T.Group();
    group.add(cue);
    path(scar.s, scar.x, 0.05, cue.position);
    cue.rotation.y = -heading(scar.s);
    const ring = part(cue, ringGeometry, warning, [0, 0, 0], [scar.width, scar.length, 1]);
    ring.rotation.x = -Math.PI / 2;
    // A short graphic streak, merely a timed visual at the fixed scene marker.
    // It is not an object that steers, collides, or models a projectile.
    const streak = part(cue, streakGeometry, glow, [0, 2.5, 0], [1, 5, 1]);
    const smoke = new T.Group();
    group.add(smoke);
    const puffMaterial = vapour.clone();
    const flareMaterial = glow.clone();
    const flare = part(smoke, sphere, flareMaterial, [0, 0, 0], [1.3, 1.3, 1.3]);
    const clouds = Array.from({ length: lite ? 3 : 6 }, () =>
      part(smoke, sphere, puffMaterial, [0, 0, 0], [0.8, 0.8, 0.8]),
    );
    path(scar.s, scar.x, 0.15, smoke.position);
    group.visible = false;
    return { group, decal, debris, cue, streak, smoke, flare, clouds, puffMaterial, flareMaterial };
  }
  const patches = STORM_SCARS.map(patch);
  // Materials used only as clone templates still have a disposal owner.
  materials.add(vapour);
  materials.add(glow);
  function update(state: JoyrideState, reduced: boolean, flashing: boolean) {
    root.visible = state.aerialFinale && state.car.s >= STORM_SCARS[0].reveal;
    if (!root.visible) return;
    const active = STORM_SCARS.findIndex((scar) => state.car.s < scar.s + 36);
    hull.visible = active >= 0;
    if (active >= 0) {
      const cue = STORM_SCARS[active];
      // Scenic flypast pose, deliberately not locked to the player.
      const advance = 13 * Math.sin(state.elapsed * 0.38 + active);
      path(cue.s + advance, 10 + 1.3 * Math.cos(state.elapsed * 0.6), 11.5, hull.position);
      hull.rotation.set(0.04, Math.PI - heading(cue.s), 0.05);
      rotor.rotation.y = reduced ? 0.3 : state.elapsed * 35;
      tail.rotation.x = reduced ? 0.3 : state.elapsed * 49;
    }
    for (let i = 0; i < patches.length; i++) {
      const {
        group,
        decal,
        debris,
        cue,
        streak,
        smoke,
        flare,
        clouds,
        puffMaterial,
        flareMaterial,
      } = patches[i];
      const scar = STORM_SCARS[i];
      const stamp = state.scars[i];
      group.visible = stamp >= 0 && Math.abs(scar.s - state.car.s) < 170;
      const age = state.elapsed - stamp - ROAD_CUE_SECONDS;
      cue.visible = group.visible && age < 0;
      streak.visible = cue.visible && flashing && !reduced;
      streak.scale.y = Math.max(0.1, -age * 7);
      streak.position.y = streak.scale.y * 0.5 + 0.3;
      decal.visible = debris.visible = group.visible && age >= 0;
      smoke.visible = group.visible && age >= 0 && age < 5;
      if (!smoke.visible) continue;
      puffMaterial.opacity = 0.34 * (1 - age / 5);
      flare.visible = flashing && !reduced && age < 0.42;
      flareMaterial.opacity = 0.6 * Math.max(0, 1 - age / 0.42);
      for (const [k, cloud] of clouds.entries()) {
        const a = k * 2.4;
        const move = reduced ? 0.25 : age;
        cloud.position.set(
          Math.cos(a) * (0.3 + move * 0.4),
          0.7 + move * 0.65,
          Math.sin(a) * (0.3 + move * 0.4),
        );
        cloud.scale.setScalar(0.7 + move * 0.65);
      }
    }
  }
  return {
    update,
    dispose() {
      root.removeFromParent();
      for (const g of geometries) g.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
