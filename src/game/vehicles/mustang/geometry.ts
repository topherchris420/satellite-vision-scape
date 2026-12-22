import * as THREE from "three";
import type { Vec3 } from "./meshkit";
import { buildCarMesh, DIALS, DOOR, STEERING, WHEEL, type CarMesh, type CarPart } from "./body";

/** Material slots of every Mustang mesh, in group order. */
export const SLOT = { paint: 0, solid: 1, lamp: 2, glass: 3 } as const;
const SLOTS = 4;

/** Procedural surface detail, read by the shader in materials.ts. */
export const DETAIL = { plain: 0, leather: 1, carpet: 2, vinyl: 3, tyre: 4, brushed: 5 } as const;

/** Which lamp circuit a piece of lens belongs to. */
export const CIRCUIT = { head: 0, tail: 1, reverse: 2, marker: 3 } as const;

export interface Finish {
  color: readonly [number, number, number];
  roughness: number;
  metalness: number;
  detail: number;
}

export type Finishes = Record<Exclude<CarPart, "paint" | "glass">, Finish>;

/** Parts of the car that move on their own, each with its own mesh. */
export interface MustangPiece {
  geometry: THREE.BufferGeometry;
  /** Part of each vertex, for colouring. */
  parts: CarPart[];
  /** Point the piece turns about, car space. */
  pivot: Vec3;
}

export interface MustangGeometry {
  body: MustangPiece;
  doors: [MustangPiece, MustangPiece];
  wheels: [MustangPiece, MustangPiece];
  steering: MustangPiece;
  needles: [MustangPiece, MustangPiece];
}

/** Car space (x forward, y up, z right) to the game's body frame (X left, Y up, Z forward). */
export const toBody = (p: ArrayLike<number>, o = 0): Vec3 => [-p[o + 2], p[o + 1], p[o]];

const slotOf = (part: CarPart) =>
  part === "paint" ? SLOT.paint
  : part === "glass" ? SLOT.glass
  : part === "lamp" || part === "amber" || part === "lens" ? SLOT.lamp
  : SLOT.solid; // prettier-ignore

/** Cuts one moving piece out of the car mesh, sorted into one draw per material. */
function piece(mesh: CarMesh, owner: number, pivot: Vec3): MustangPiece {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const parts: CarPart[] = [];
  const groups: number[][] = Array.from({ length: SLOTS }, () => []);
  const known = new Map<string, number>();
  for (let t = 0; t < mesh.part.length; t++) {
    if (mesh.owner[mesh.indices[t * 3]] !== owner) continue;
    const part = mesh.part[t];
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[t * 3 + k];
      const key = `${v}|${part}`;
      let i = known.get(key);
      if (i === undefined) {
        i = parts.length;
        known.set(key, i);
        parts.push(part);
        const p = mesh.positions;
        position.push(-(p[v * 3 + 2] - pivot[2]), p[v * 3 + 1] - pivot[1], p[v * 3] - pivot[0]);
        normal.push(...toBody(mesh.normals, v * 3));
        uv.push(mesh.uvs[v * 2], mesh.uvs[v * 2 + 1]);
      }
      groups[slotOf(part)].push(i);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("wear", new THREE.Float32BufferAttribute(new Float32Array(parts.length), 1));
  const index: number[] = [];
  groups.forEach((g, slot) => {
    if (g.length === 0) return;
    geometry.addGroup(index.length, g.length, slot);
    for (const i of g) index.push(i);
  });
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  // Dents and open doors stay inside a slightly larger sphere.
  if (geometry.boundingSphere) geometry.boundingSphere.radius += 0.4;
  return { geometry, parts, pivot };
}

export function buildMustangGeometry(): MustangGeometry {
  const mesh = buildCarMesh();
  const hinge = (s: number): Vec3 => [DOOR.front - 0.02, 0, s * 0.8];
  return {
    body: piece(mesh, -1, [0, 0, 0]),
    doors: [piece(mesh, 7, hinge(-1)), piece(mesh, 8, hinge(1))],
    // The left and right wheels differ only in which way the spokes face.
    wheels: [
      piece(mesh, 0, [WHEEL.frontX, WHEEL.radius, -WHEEL.track]),
      piece(mesh, 1, [WHEEL.frontX, WHEEL.radius, WHEEL.track]),
    ],
    steering: piece(mesh, 4, STEERING.hub),
    needles: [piece(mesh, 5, [DIALS.x, DIALS.y, DIALS.tach]), piece(mesh, 6, [DIALS.x, DIALS.y, DIALS.speed])],
  };
}

/** Writes the colour and surface attributes of a piece for one car's trim. */
export function finish(target: MustangPiece, finishes: Finishes): { color: THREE.BufferAttribute; surface: THREE.BufferAttribute } {
  const n = target.parts.length;
  const color = new Float32Array(n * 3);
  const surface = new Float32Array(n * 3);
  const z = target.geometry.getAttribute("position");
  target.parts.forEach((part, i) => {
    if (part === "paint" || part === "glass") return;
    const f = finishes[part];
    color.set(f.color, i * 3);
    const circuit =
      part === "lens" ? CIRCUIT.tail
      : part === "amber" ? CIRCUIT.marker
      : z.getZ(i) > 0 ? CIRCUIT.head : CIRCUIT.reverse; // prettier-ignore
    surface.set([f.roughness, f.metalness, slotOf(part) === SLOT.lamp ? circuit : f.detail], i * 3);
  });
  return {
    color: new THREE.BufferAttribute(color, 3),
    surface: new THREE.BufferAttribute(surface, 3),
  };
}
