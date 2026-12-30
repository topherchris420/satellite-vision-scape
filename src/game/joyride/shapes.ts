import * as T from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SLOT, type Finish } from "../vehicles/mustang/geometry";

/** A point on the car in metres: to its left, up, and forward. */
export type V = [left: number, up: number, ahead: number];
type Triangle = [V, V, V];
export type Shell = Triangle[];
/** `paint` takes the body's own colour, finish and livery. */
export type Coat = "paint" | Finish;

export const coat = (
  color: Finish["color"],
  roughness: number,
  metalness = 0,
  detail = 0,
): Finish => ({ color, roughness, metalness, detail });

/** Skin over a row of outlines, closed at both ends. */
export function loft(rings: V[][]): Shell {
  const out: Shell = [];
  const n = rings[0].length;
  for (let i = 0; i + 1 < rings.length; i++)
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const [a, b, c, d] = [rings[i][j], rings[i + 1][j], rings[i + 1][k], rings[i][k]];
      out.push([a, b, c], [a, c, d]);
    }
  for (const [ring, turn] of [
    [rings[0], false],
    [rings.at(-1)!, true],
  ] as const) {
    const middle = [0, 1, 2].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / n) as V;
    for (let j = 0; j < n; j++) {
      const [a, b] = [ring[j], ring[(j + 1) % n]];
      out.push(turn ? [middle, b, a] : [middle, a, b]);
    }
  }
  return out;
}

const place = new T.Matrix4(),
  spot = new T.Vector3();
export function moved(shell: Shell, at: V, turn: V = [0, 0, 0]): Shell {
  place.makeRotationFromEuler(new T.Euler(...turn)).setPosition(...at);
  return shell.map(
    (t) =>
      t.map((p) =>
        spot
          .set(...p)
          .applyMatrix4(place)
          .toArray(),
      ) as Triangle,
  );
}

export function block([w, h, d]: V, at: V, turn: V = [0, 0, 0]): Shell {
  const ring = (z: number): V[] => [
    [-w / 2, -h / 2, z],
    [w / 2, -h / 2, z],
    [w / 2, h / 2, z],
    [-w / 2, h / 2, z],
  ];
  return moved(loft([ring(-d / 2), ring(d / 2)]), at, turn);
}

/** A round bar bent through a list of points. */
export function tube(points: V[], radius: number, sides = 8): Shell {
  const p = points.map((q) => new T.Vector3(...q));
  const along = new T.Vector3(),
    across = new T.Vector3(),
    third = new T.Vector3();
  let last: T.Vector3 | null = null;
  return loft(
    p.map((at, i) => {
      along.subVectors(p[Math.min(i + 1, p.length - 1)], p[Math.max(0, i - 1)]).normalize();
      // Carry the frame from joint to joint, so the bar never twists.
      if (!last) last = Math.abs(along.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0);
      across.crossVectors(along, last).normalize();
      third.crossVectors(across, along).normalize();
      last = third.clone();
      return Array.from({ length: sides }, (_, j): V => {
        const a = (j * 2 * Math.PI) / sides;
        return [0, 1, 2].map(
          (k) =>
            at.getComponent(k) +
            radius * (Math.cos(a) * across.getComponent(k) + Math.sin(a) * third.getComponent(k)),
        ) as V;
      });
    }),
  );
}

/** A profile of [radius, left] turned about the axle. */
export function turned(profile: [r: number, x: number][], sides = 36): Shell {
  const out: Shell = [];
  const at = ([r, x]: [number, number], j: number): V => {
    const a = (j * 2 * Math.PI) / sides;
    return [x, r * Math.cos(a), r * Math.sin(a)];
  };
  profile.forEach((p, i) => {
    const q = profile[(i + 1) % profile.length];
    for (let j = 0; j < sides; j++)
      out.push([at(p, j), at(q, j), at(q, j + 1)], [at(p, j), at(q, j + 1), at(p, j + 1)]);
  });
  return out;
}

export const mirrored = (shell: Shell): Shell =>
  shell.map((t) => t.map(([x, y, z]) => [-x, y, z]) as Triangle);

/** Which way round a closed shell is wound shows in the sign of its volume. */
function outward(shell: Shell): Shell {
  let volume = 0;
  for (const [a, b, c] of shell)
    volume +=
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
  return volume < 0 ? shell.map(([a, b, c]) => [a, c, b]) : shell;
}

function stretch(g: T.BufferGeometry, by: number) {
  for (const [name, k] of [
    ["position", by],
    ["rest", by],
    ["normal", Math.sign(by)],
  ] as const) {
    const a = g.getAttribute(name) as T.BufferAttribute;
    for (let i = 0; i < a.count; i++) a.setX(i, a.getX(i) * k);
    if (by > 0) continue;
    // Seen in a mirror, a triangle is wound the other way.
    for (let i = 0; i < a.array.length; i += 9)
      for (let j = 3; j < 6; j++)
        [a.array[i + j], a.array[i + j + 3]] = [a.array[i + j + 3], a.array[i + j]];
  }
}

/** Collects closed shells and turns them into meshes the Mustang's own materials can draw. */
export class Workshop {
  private readonly made: [T.BufferGeometry[], T.BufferGeometry[]] = [[], []];

  add(what: Coat, ...shells: Shell[]) {
    for (const shell of shells) {
      const position = new Float32Array(outward(shell).flat(2));
      const flat = new T.BufferGeometry();
      flat.setAttribute("position", new T.BufferAttribute(position, 3));
      const g = toCreasedNormals(flat, 0.62);
      if (g !== flat) flat.dispose();
      const n = position.length / 3;
      const fill = (values: readonly number[]) => {
        const out = new Float32Array(n * values.length);
        for (let i = 0; i < out.length; i++) out[i] = values[i % values.length];
        return new T.BufferAttribute(out, values.length);
      };
      const f = what === "paint" ? null : what;
      g.setAttribute("rest", g.getAttribute("position").clone());
      g.setAttribute("color", fill(f?.color ?? [0, 0, 0]));
      // Under the paint of an added part is plastic.
      g.setAttribute("surface", fill(f ? [f.roughness, f.metalness, f.detail] : [1, 0, 0]));
      g.setAttribute("shade", new T.BufferAttribute(new Uint8Array(n).fill(255), 1, true));
      g.setAttribute("wear", new T.BufferAttribute(new Float32Array(n), 1));
      g.setAttribute("rub", new T.BufferAttribute(new Uint8Array(n * 4), 4, true));
      this.made[f ? SLOT.solid : SLOT.paint].push(g);
    }
    return this;
  }

  /** The same on both sides of the car. */
  both(what: Coat, ...shells: Shell[]) {
    return this.add(what, ...shells, ...shells.map(mirrored));
  }

  /**
   * One mesh for the painted parts and one for the rest, whichever there are.
   * `wide` stretches them sideways; below zero, it also makes them face the other way.
   */
  finish(materials: readonly T.Material[], wide = 1): T.Mesh[] {
    return this.made.flatMap((list, slot) => {
      if (!list.length) return [];
      const g = mergeGeometries(list)!;
      for (const part of list) part.dispose();
      if (wide !== 1) stretch(g, wide);
      g.computeBoundingSphere();
      g.boundingSphere!.radius += 0.4;
      const mesh = new T.Mesh(g, [materials[slot]]);
      g.addGroup(0, g.getAttribute("position").count, 0);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
  }
}
