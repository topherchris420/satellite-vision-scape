import * as THREE from "three";
import { DIALS, DOOR, STEERING, type Vec3 } from "./body";
import type { ModelPart, MustangModel, Owner } from "./model";

/** Material slots of every Mustang mesh, in group order. */
export const SLOT = { paint: 0, solid: 1, lamp: 2, glass: 3 } as const;
const SLOTS = 4;

/** Procedural surface detail, read by the shader in materials.ts. */
export const DETAIL = { plain: 0, leather: 1, carpet: 2, vinyl: 3, tyre: 4, brushed: 5, cloth: 6 } as const;

/** Which lamp circuit a piece of lens belongs to. The high stop lamp lights only with the brakes. */
export const CIRCUIT = { head: 0, tail: 1, reverse: 2, marker: 3, stop: 4 } as const;

export interface Finish {
  /** Linear. For glass, the colour of what little it does not let through. */
  color: readonly [number, number, number];
  roughness: number;
  metalness: number;
  /** Grain, or for glass how much of what is behind it is covered. */
  detail: number;
}

/** A finish for every material of the model but the paint. */
export type Finishes = Record<string, Finish>;

/** Parts of the car that move on their own, each with its own mesh. */
export interface MustangPiece {
  geometry: THREE.BufferGeometry;
  /** Which material each run of vertices is, in order. */
  runs: { material: string; count: number }[];
  /** Point the piece turns about, car space. */
  pivot: Vec3;
  /** For each corner of the paint, which comes first, whether what is under it is plastic. */
  plastic: Uint8Array;
}

export interface MustangGeometry {
  body: MustangPiece;
  doors: [MustangPiece, MustangPiece];
  /** Left and right. */
  wheels: [MustangPiece, MustangPiece];
  steering: MustangPiece;
  needles: [MustangPiece, MustangPiece];
}

/** Car space (x forward, y up, z right) to the game's body frame (X left, Y up, Z forward). */
export const toBody = (p: ArrayLike<number>, o = 0): Vec3 => [-p[o + 2], p[o + 1], p[o]];

const LAMPS = new Set(["reflector", "reflector_red", "amber", "amber_bulb", "bulb"]);
const CLEAR = new Set(["glass", "lens", "lens_rim", "lens_red", "lens_smoke", "flute"]);
const slotOf = (material: string) =>
  material === "paint" ? SLOT.paint
  : CLEAR.has(material) ? SLOT.glass
  : LAMPS.has(material) ? SLOT.lamp
  : SLOT.solid; // prettier-ignore

/**
 * The panels under the paint that are not steel: bumper covers and what is set into them,
 * sills and the boot spoiler. Every panel is a shell of its own, so where a shell lies on
 * the car says which it is. Car space.
 */
export function plasticPanels({ position, index }: Pick<ModelPart, "position" | "index">): Uint8Array {
  const corners = position.length / 3;
  const parent = Uint32Array.from({ length: corners }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // Corners in the same place belong together even where the shading is split.
  const at = new Map<string, number>();
  for (let i = 0; i < corners; i++) {
    const key = [0, 1, 2].map((k) => Math.round(position[i * 3 + k] * 1e4)).join();
    const twin = at.get(key);
    if (twin === undefined) at.set(key, i);
    else parent[find(i)] = find(twin);
  }
  for (let i = 0; i < index.length; i += 3) {
    parent[find(index[i])] = find(index[i + 1]);
    parent[find(index[i + 1])] = find(index[i + 2]);
  }
  const box = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < corners; i++) {
    const [x, y] = [position[i * 3], position[i * 3 + 1]];
    const b = box.get(find(i));
    if (!b) box.set(find(i), [x, x, y, y]);
    else [b[0], b[1], b[2], b[3]] = [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], y), Math.max(b[3], y)];
  }
  return Uint8Array.from({ length: corners }, (_, i) => {
    const [x0, x1, y0, y1] = box.get(find(i))!;
    const cover = y1 < 0.73 && (x0 > 1.5 || x1 < -1.45);
    const sill = y1 < 0.33;
    const spoiler = x1 < -1.8 && y0 > 1;
    return cover || sill || spoiler ? 1 : 0;
  });
}

/** Joins the parts of one moving piece, sorted into one draw per slot. `flip` turns a wheel to face the other side. */
function piece(parts: ModelPart[], pivot: Vec3, flip = false): MustangPiece {
  const sorted = [...parts].sort((a, b) => slotOf(a.material) - slotOf(b.material));
  const corners = sorted.reduce((n, p) => n + p.shade.length, 0);
  const position = new Float32Array(corners * 3);
  const normal = new Float32Array(corners * 3);
  const shade = new Uint8Array(corners);
  const index = new Uint32Array(sorted.reduce((n, p) => n + p.index.length, 0));
  const geometry = new THREE.BufferGeometry();
  const s = flip ? -1 : 1;
  let v = 0;
  let k = 0;
  for (let slot = 0; slot < SLOTS; slot++) {
    const start = k;
    for (const p of sorted) {
      if (slotOf(p.material) !== slot) continue;
      for (let i = 0; i < p.shade.length; i++) {
        const [a, b] = [i * 3, (v + i) * 3];
        position[b] = -s * (p.position[a + 2] - pivot[2]);
        position[b + 1] = p.position[a + 1] - pivot[1];
        position[b + 2] = s * (p.position[a] - pivot[0]);
        normal[b] = -s * p.normal[a + 2];
        normal[b + 1] = p.normal[a + 1];
        normal[b + 2] = s * p.normal[a];
      }
      shade.set(p.shade, v);
      for (let i = 0; i < p.index.length; i++) index[k + i] = v + p.index[i];
      v += p.shade.length;
      k += p.index.length;
    }
    if (k > start) geometry.addGroup(start, k - start, slot);
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  // Where each corner sits on the undamaged car. Paint, grain and folds are drawn from this,
  // so they stay put while the metal moves and carry on from panel to panel.
  const from = toBody(pivot);
  geometry.setAttribute("rest", new THREE.BufferAttribute(position.map((p, i) => p + from[i % 3]), 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("shade", new THREE.BufferAttribute(shade, 1, true));
  geometry.setAttribute("wear", new THREE.BufferAttribute(new Float32Array(corners), 1));
  geometry.setAttribute("rub", new THREE.BufferAttribute(new Uint8Array(corners * 4), 4, true));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  // Dents and open doors stay inside a slightly larger sphere.
  if (geometry.boundingSphere) geometry.boundingSphere.radius += 0.4;
  const painted = sorted.filter((p) => slotOf(p.material) === SLOT.paint).map(plasticPanels);
  const plastic = new Uint8Array(painted.reduce((n, p) => n + p.length, 0));
  painted.reduce((n, p) => (plastic.set(p, n), n + p.length), 0);
  return { geometry, runs: sorted.map((p) => ({ material: p.material, count: p.shade.length })), pivot, plastic };
}

export function buildMustangGeometry(model: MustangModel): MustangGeometry {
  const of = (owner: Owner) => model.filter((p) => p.owner === owner);
  const hinge = (s: number): Vec3 => [DOOR.front - 0.02, 0, s * 0.8];
  return {
    body: piece(of("body"), [0, 0, 0]),
    doors: [piece(of("door_left"), hinge(-1)), piece(of("door_right"), hinge(1))],
    wheels: [piece(of("wheel"), [0, 0, 0], true), piece(of("wheel"), [0, 0, 0])],
    steering: piece(of("steering"), STEERING.hub),
    needles: [
      piece(of("tach"), [DIALS.x, DIALS.y, DIALS.tach]),
      piece(of("speedo"), [DIALS.x, DIALS.y, DIALS.speed]),
    ],
  };
}

/** A copy of a piece for one car to bend and paint. What never changes is shared between cars. */
export function ownGeometry(target: MustangPiece, finishes: Finishes): THREE.BufferGeometry {
  const geometry = target.geometry.clone();
  geometry.setAttribute("rest", target.geometry.getAttribute("rest"));
  const { color, surface } = finish(target, finishes);
  geometry.setAttribute("color", color);
  geometry.setAttribute("surface", surface);
  return geometry;
}

/** Writes the colour and surface attributes of a piece for one car's trim. Paint keeps its colour in the material. */
export function finish(target: MustangPiece, finishes: Finishes): { color: THREE.BufferAttribute; surface: THREE.BufferAttribute } {
  const at = target.geometry.getAttribute("position");
  const color = new Float32Array(at.count * 3);
  const surface = new Float32Array(at.count * 3);
  target.plastic.forEach((plastic, i) => (surface[i * 3] = plastic));
  let v = 0;
  for (const { material, count } of target.runs) {
    const f = finishes[material];
    if (material !== "paint" && !f) throw new Error(`The Mustang has no finish for "${material}".`);
    const lamp = slotOf(material) === SLOT.lamp;
    for (const end = v + count; v < end; v++) {
      if (!f) continue;
      const circuit =
        material === "reflector_red" ? (at.getY(v) > 0.95 ? CIRCUIT.stop : CIRCUIT.tail)
        : material.startsWith("amber") ? CIRCUIT.marker
        : at.getZ(v) > 0 ? CIRCUIT.head : CIRCUIT.reverse; // prettier-ignore
      color.set(f.color, v * 3);
      surface.set([f.roughness, f.metalness, lamp ? circuit : f.detail], v * 3);
    }
  }
  return {
    color: new THREE.BufferAttribute(color, 3),
    surface: new THREE.BufferAttribute(surface, 3),
  };
}
