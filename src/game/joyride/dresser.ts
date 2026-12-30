import * as T from "three";
import type { MustangVisual } from "../vehicles/mustang/MustangVisual";
import { SLOT, type Finishes } from "../vehicles/mustang/geometry";
import { bodykit } from "./bodykit";
import { entry, type Look } from "./catalog";
import type { Build } from "./garage";
import { paintwork } from "./paint";
import { plateMaterial } from "./plate";
import type { RaceArt } from "./vehicleLights";
import { wheel } from "./wheels";

/** What each step of the stance dials does: metres down, radians in, metres out. */
const DROP = 0.0062;
const CAMBER = 0.0145;
const POKE = 0.0052;

export interface Stand {
  drop: number;
  out: number;
  camber: number;
}

/** Everything but the paint that a look recolours, by the model's own names. */
function trimmings(look: Look): Partial<Finishes> {
  const glass = entry("tint", look.tint);
  const over: Partial<Finishes> = {
    glass: { color: glass.rgb, roughness: 0.02, metalness: 0, detail: glass.cover },
  };
  const hue = new T.Color(entry("head", look.head).hex);
  if (look.head !== "warm")
    over.bulb = { color: [hue.r, hue.g, hue.b], roughness: 0.1, metalness: 0, detail: 0 };
  if (look.tail === "smoke")
    over.lens_red = { color: [0.03, 0.002, 0.002], roughness: 0.02, metalness: 0, detail: 0.78 };
  if (look.tail === "clear") {
    over.lens_red = { color: [0.3, 0.3, 0.3], roughness: 0.02, metalness: 0, detail: 0.14 };
    over.tail_red = { color: [0.7, 0.7, 0.71], roughness: 0.2, metalness: 1, detail: 0 };
  }
  return over;
}

/** Puts a look and a build on the car. Nothing here changes how it drives. */
export function dresser(car: MustangVisual, art: RaceArt, lite: boolean) {
  const body = car.root.getObjectByName("body") as T.Mesh;
  const materials = body.material as T.Material[];
  const coat = paintwork(materials[SLOT.paint] as T.MeshPhysicalMaterial, lite);
  const plate = art.keep(plateMaterial());
  for (const o of car.root.children)
    if (o instanceof T.Mesh && o.geometry instanceof T.PlaneGeometry && !Array.isArray(o.material))
      if (o.material.map && o.name !== "contact-shade") o.material = plate.material;
  const kit = new T.Group();
  kit.name = "kit";
  car.root.add(kit);
  const stand: Stand = { drop: 0, out: 0, camber: 0 };
  let bolted = "",
    shod = "";
  const own: T.BufferGeometry[] = [];
  art.keep({
    dispose() {
      for (const o of kit.children) (o as T.Mesh).geometry.dispose();
      for (const g of own) g.dispose();
    },
  });

  return {
    kit,
    stand,
    rain: coat.rain,
    /** True when parts were bolted on or taken off, and so whatever watches the panels must look again. */
    dress(look: Look, build: Build): boolean {
      coat.dress(look);
      plate.write(look.plate);
      const cabin = entry("cabin", look.cabin).rgb;
      car.refinish(
        { roof: entry("roof", look.roof).rgb, ...(cabin ? { leather: cabin } : {}) },
        trimmings(look),
      );
      car.tintHeadlights(entry("head", look.head).hex);
      stand.drop = DROP * look.stance.drop;
      stand.out = POKE * look.stance.poke;
      stand.camber = CAMBER * look.stance.camber;
      const { size, poke } = look.stance;
      const shoes = [look.wheel, look.rim, size, poke].join();
      if (shoes !== shod) {
        shod = shoes;
        for (const g of own.splice(0)) g.dispose();
        const stock = look.wheel === "stock" && !size && !poke;
        const sides = stock
          ? null
          : [0, 1].map((i) => wheel(look, car.rolling[i][1], i === 0, materials, lite));
        if (sides) own.push(...sides);
        car.rolling.forEach(([mesh, piece], i) => {
          mesh.geometry = sides ? sides[i & 1] : piece.geometry;
        });
      }
      const parts = [
        look.lip, look.skirt, look.arch, look.hood, look.spoiler, look.exhaust, build.ram, look.arch === "stock" ? 0 : poke,
      ].join(); // prettier-ignore
      if (parts === bolted) return false;
      bolted = parts;
      for (const o of [...kit.children]) (o as T.Mesh).geometry.dispose();
      kit.clear();
      for (const mesh of bodykit(look, build).finish(materials)) {
        mesh.name = "kit";
        mesh.layers.mask = body.layers.mask;
        kit.add(mesh);
      }
      return true;
    },
  };
}
