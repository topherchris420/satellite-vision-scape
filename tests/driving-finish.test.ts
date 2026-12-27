import { expect, test } from "bun:test";
import * as T from "three";
import { dressPavement, roadFinish } from "../src/game/effects/RoadFinish";
import { groundHeight, RAMPS } from "../src/game/joyride/course";
import { newRun } from "../src/game/joyride/simulation";
import { asphalt, noiseTile, SUN } from "../src/game/joyride/sunset";
import { RaceArt, underCar } from "../src/game/joyride/vehicleLights";

test("road detail repeats deterministically with independent relief, shade and roughness", () => {
  const a = roadFinish(), b = roadFinish();
  const data = a.image.data;
  expect(data).toEqual(b.image.data);
  expect(a.wrapS).toBe(T.RepeatWrapping);
  expect(a.wrapT).toBe(T.RepeatWrapping);
  expect(a.generateMipmaps).toBe(true);
  for (let channel = 0; channel < 4; channel++) {
    let lo = 255, hi = 0;
    for (let i = channel; i < data.length; i += 4) {
      lo = Math.min(lo, data[i]);
      hi = Math.max(hi, data[i]);
    }
    expect(hi - lo).toBeGreaterThan(80);
  }
  const material = dressPavement(new T.MeshStandardMaterial(), a);
  const apron = dressPavement(material.clone(), a, true);
  expect(material.customProgramCacheKey() === apron.customProgramCacheKey()).toBe(false);
  material.dispose();
  apron.dispose();
  a.dispose();
  b.dispose();
});

test("both Joyride paths align road relief with every bend", () => {
  const tile = noiseTile(), detail = roadFinish(), mirror = new T.Texture();
  for (const reflection of [null, mirror]) {
    const road = asphalt(tile, detail, reflection);
    const p = road.geometry.getAttribute("position");
    const lateral = road.geometry.getAttribute("lateral");
    expect(lateral.count).toBe(p.count);
    let error = 0;
    for (let i = 0; i < p.count; i += 2) {
      const delta = new T.Vector2(p.getX(i+1) - p.getX(i), p.getZ(i+1) - p.getZ(i)).normalize();
      error = Math.max(error, delta.distanceTo(new T.Vector2(lateral.getX(i), lateral.getY(i))));
    }
    expect(error).toBeLessThan(0.0001);
    expect(road.material.uniforms.detailMap.value).toBe(detail);
    expect(road.material.defines.PLANAR === 1).toBe(Boolean(reflection));
    road.material.dispose();
    road.geometry.dispose();
  }
  tile.dispose();
  detail.dispose();
  mirror.dispose();
});

test("turning does not turn the long shadow and a ramp cannot float it above the road", () => {
  const art = new RaceArt(), body = new T.Group();
  const projection = underCar(art, body, true, true);
  const r = newRun().car;
  const cast = projection.floor.getObjectByName("sun-shadow")!;
  for (const yaw of [0, 0.7, Math.PI]) {
    body.rotation.y = yaw;
    projection.place(r);
    const point = cast.getWorldPosition(new T.Vector3());
    expect(point.x).toBeCloseTo(-SUN.x * 0.52 / SUN.y);
    expect(point.z).toBeCloseTo(-SUN.z * 0.52 / SUN.y);
    expect(cast.visible).toBe(true);
  }
  r.s = RAMPS[0].s;
  r.x = RAMPS[0].x;
  r.y = groundHeight(r.s, r.x);
  projection.place(r);
  expect(cast.visible).toBe(false);
  art.dispose();
});
