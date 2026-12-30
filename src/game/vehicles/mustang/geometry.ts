import * as THREE from "three";
import { DIALS, DOOR, STEERING, type Vec3 } from "./body";
import type { ModelPart, MustangModel, Owner } from "./model";

/** Material slots of every Mustang mesh, in group order. */
export const SLOT = { paint: 0, solid: 1, lamp: 2, glass: 3 } as const;
const SLOTS = 4;

/** Procedural surface detail, read by the shader in materials.ts. */
export const DETAIL = { plain: 0, leather: 1, carpet: 2, vinyl: 3, tyre: 4, brushed: 5, cloth: 6, liner: 7 } as const;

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
  /** The corners of the black sheets behind the panels: the first, and the one after the last. */
  liner: readonly [number, number];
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

/** Longest edge (m) of a sheet behind the panels. Any longer and it cannot follow them into a dent. */
const LINER_EDGE = 0.3;

type Box = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number];

/** For each corner of a part, the box around the connected shell it belongs to. Car space. */
export function shells({ position, index }: Pick<ModelPart, "position" | "index">): Box[] {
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
  const boxes = new Map<number, Box>();
  for (let i = 0; i < corners; i++) {
    const root = find(i);
    let box = boxes.get(root);
    if (!box) boxes.set(root, (box = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]));
    for (let k = 0; k < 3; k++) {
      box[k * 2] = Math.min(box[k * 2], position[i * 3 + k]);
      box[k * 2 + 1] = Math.max(box[k * 2 + 1], position[i * 3 + k]);
    }
  }
  return Array.from({ length: corners }, (_, i) => boxes.get(find(i))!);
}

/**
 * The panels under the paint that are not steel: bumper covers and what is set into them,
 * sills and the boot spoiler. Every panel is a shell of its own, so where a shell lies on
 * the car says which it is.
 */
export function plasticPanels(paint: Pick<ModelPart, "position" | "index">): Uint8Array {
  return Uint8Array.from(shells(paint), ([x0, x1, y0, y1]) => {
    const cover = y1 < 0.73 && (x0 > 1.5 || x1 < -1.45);
    const sill = y1 < 0.33;
    const spoiler = x1 < -1.8 && y0 > 1;
    return cover || sill || spoiler ? 1 : 0;
  });
}

/**
 * Black sheets hang behind the panels, so that a gap looks into shadow and not through the
 * car. This parts them from what else is that black, like the seams in the cabin.
 */
export function partLiners(part: ModelPart): ModelPart[] {
  const liner = shells(part).map(([x0, x1, y0, y1, z0, z1]) => (x1 > 0.8 || x0 < -1.25) && Math.max(x1 - x0, y1 - y0, z1 - z0) > 0.2);
  const pick = (material: string, wanted: boolean): ModelPart => {
    const kept: number[] = [];
    const to = liner.map((l, i) => (l === wanted ? kept.push(i) - 1 : -1));
    const three = (from: Float32Array) => Float32Array.from({ length: kept.length * 3 }, (_, i) => from[kept[Math.floor(i / 3)] * 3 + (i % 3)]);
    return {
      owner: part.owner,
      material,
      position: three(part.position),
      normal: three(part.normal),
      shade: Uint8Array.from(kept, (i) => part.shade[i]),
      index: Uint32Array.from(part.index).filter((i) => liner[i] === wanted).map((i) => to[i]),
    };
  };
  return [pick(part.material, false), finer(pick("liner", true), LINER_EDGE)];
}

/**
 * The same part with no edge longer than `longest` metres, so that it can bend. The surface
 * does not move, and an edge two triangles share is cut at the same point on both sides.
 */
export function finer(part: ModelPart, longest: number): ModelPart {
  const position = Array.from(part.position);
  const normal = Array.from(part.normal);
  const shade = Array.from(part.shade);
  const cut = new Map<string, number>();
  /** The corner halfway along an edge, or -1 if the edge is short enough. */
  const middle = (a: number, b: number): number => {
    const along = [0, 1, 2].map((k) => position[a * 3 + k] - position[b * 3 + k]);
    if (Math.hypot(...along) <= longest) return -1;
    const key = `${Math.min(a, b)},${Math.max(a, b)}`;
    const known = cut.get(key);
    if (known !== undefined) return known;
    const m = shade.length;
    cut.set(key, m);
    const n = [0, 1, 2].map((k) => normal[a * 3 + k] + normal[b * 3 + k]);
    const l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) {
      position.push((position[a * 3 + k] + position[b * 3 + k]) / 2);
      normal.push(n[k] / l);
    }
    shade.push((shade[a] + shade[b]) / 2);
    return m;
  };
  const index: number[] = [];
  const todo = Array.from(part.index);
  while (todo.length > 0) {
    let [a, b, c] = todo.splice(-3);
    let [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
    const cuts = +(ab >= 0) + +(bc >= 0) + +(ca >= 0);
    // Turned so that the first edge is cut and, of two, the last one is not.
    while (cuts % 3 && (ab < 0 || (cuts === 2 && ca >= 0))) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
    if (cuts === 0) index.push(a, b, c);
    else if (cuts === 1) todo.push(a, ab, c, ab, b, c);
    else if (cuts === 2) todo.push(a, ab, c, ab, bc, c, ab, b, bc);
    else todo.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return {
    ...part,
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    shade: Uint8Array.from(shade),
    index: Uint32Array.from(index),
  };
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
  const runs = sorted.map((p) => ({ material: p.material, count: p.shade.length }));
  const l = runs.findIndex((r) => r.material === "liner");
  const first = runs.slice(0, Math.max(0, l)).reduce((n, r) => n + r.count, 0);
  return { geometry, runs, pivot, plastic, liner: [first, first + (runs[l]?.count ?? 0)] };
}

export function buildMustangGeometry(model: MustangModel): MustangGeometry {
  const of = (owner: Owner) => model.filter((p) => p.owner === owner);
  const hinge = (s: number): Vec3 => [DOOR.front - 0.02, 0, s * 0.8];
  return {
    body: piece(of("body").flatMap((p) => (p.material === "void" ? partLiners(p) : p)), [0, 0, 0]),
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
