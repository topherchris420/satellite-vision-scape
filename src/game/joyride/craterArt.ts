import * as T from "three";
import { mulberry32 } from "@/lib/freeroam/rng";
import { heading, path } from "./course";
import { ragged, roadHeight, roadSlope, SKIRT } from "./craters";
import { DEBRIS_STEP, tumble, type Lump } from "./debris";
import type { Blast, Crater, JoyrideState } from "./model";
import { weathered } from "./sceneryBatch";

/**
 * What a missile leaves behind: the bowl it dug, slabs of road stood on edge
 * round the rim, and the lumps it threw. The bowl is meshed from the same
 * height function the tyres roll on, and the lumps come to rest on it.
 */
const RINGS = 16;
const SPOKES = 56;
/** Half extents of the two lump shapes, for a lump of size one. */
const HALF = [new T.Vector3(0.82, 0.52, 0.8), new T.Vector3(0.86, 0.33, 0.84)];

export function craterGeometry(state: Pick<JoyrideState, "craters">, c: Crater): T.BufferGeometry {
  const count = (RINGS + 1) * (SPOKES + 1);
  const position = new Float32Array(count * 3),
    normal = new Float32Array(count * 3),
    uv = new Float32Array(count * 2),
    lateral = new Float32Array(count * 2);
  const index: number[] = [];
  const p = new T.Vector3(),
    n = new T.Vector3();
  let v = 0;
  for (let j = 0; j <= RINGS; j++) {
    // Crowd the rings towards the broken edge, where the shape changes fastest.
    const t = j / RINGS;
    const u = SKIRT * (t + 0.055 * Math.sin(2 * Math.PI * t));
    for (let k = 0; k <= SPOKES; k++, v++) {
      const angle = ((k % SPOKES) * 2 * Math.PI) / SPOKES;
      const r = u * c.radius * ragged(c, angle);
      const s = c.s + Math.sin(angle) * r,
        x = c.x + Math.cos(angle) * r;
      const edge = j === RINGS;
      path(s, x, edge ? 0 : roadHeight(state, s, x), p).toArray(position, v * 3);
      const a = heading(s),
        slope = edge ? { ds: 0, dx: 0 } : roadSlope(state, s, x);
      n.set(
        -slope.dx * Math.cos(a) - slope.ds * Math.sin(a),
        1,
        -slope.dx * Math.sin(a) + slope.ds * Math.cos(a),
      )
        .normalize()
        .toArray(normal, v * 3);
      uv[v * 2] = x;
      uv[v * 2 + 1] = s;
      lateral[v * 2] = Math.cos(a);
      lateral[v * 2 + 1] = Math.sin(a);
      if (!j || !k) continue;
      const i = v - SPOKES - 1;
      index.push(i - 1, v - 1, i, i, v - 1, v);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(position, 3));
  g.setAttribute("normal", new T.BufferAttribute(normal, 3));
  g.setAttribute("uv", new T.BufferAttribute(uv, 2));
  g.setAttribute("lateral", new T.BufferAttribute(lateral, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** A broken lump with its corners knocked about, flat shaded. */
function lump(seed: number, flat: number, lite: boolean): T.BufferGeometry {
  const rng = mulberry32(seed);
  const g = new T.IcosahedronGeometry(1, lite ? 0 : 1);
  const least = lite ? 0.72 : 0.8,
    range = lite ? 0.5 : 0.34;
  const at = g.attributes.position;
  const moved = new Map<string, number[]>();
  for (let i = 0; i < at.count; i++) {
    const key = [at.getX(i), at.getY(i), at.getZ(i)].map((v) => v.toFixed(3)).join();
    let to = moved.get(key);
    if (!to) {
      const k = least + range * rng();
      to = [at.getX(i) * k, at.getY(i) * k * flat, at.getZ(i) * (least + range * rng())];
      moved.set(key, to);
    }
    at.setXYZ(i, to[0], to[1], to[2]);
  }
  g.computeVertexNormals();
  return g;
}

const axis = new T.Vector3(),
  twist = new T.Quaternion(),
  push = new T.Vector3();

/** `relief` gives the lumps the grain of broken asphalt. Without it they are plain. */
export function craterArt(
  parent: T.Group,
  material: T.Material,
  lite: boolean,
  relief: T.Texture | null = null,
) {
  const root = new T.Group();
  root.name = "Road damage";
  parent.add(root);
  const look = { roughness: 0.96, metalness: 0, flatShading: true, vertexColors: false };
  const stone = relief ? weathered(relief, look) : new T.MeshStandardMaterial(look);
  const capacity = lite ? 60 : 220;
  const shapes = [lump(311, 0.62, lite), lump(907, 0.4, lite)];
  const heaps = shapes.map((g) => {
    const mesh = new T.InstancedMesh(g, stone, capacity);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = !lite;
    // Lumps are tinted one by one. Say so before the shader is built.
    mesh.setColorAt(0, new T.Color());
    mesh.count = 0;
    root.add(mesh);
    return mesh;
  });
  // Nothing to draw, but its shader is built with the rest of the scene.
  const first = new T.Mesh(new T.BufferGeometry(), material);
  first.visible = false;
  root.add(first);
  const lumps: Lump[][] = [[], []];
  const holes: { crater: Crater; mesh: T.Mesh }[] = [];
  let source: Crater[] | null = null,
    seen = 0,
    owed = 0;
  const tints = [0x2c2a2d, 0x3b3734, 0x5c2c18, 0x4b4440].map((c) => new T.Color(c));
  const m = new T.Matrix4(),
    scale = new T.Vector3();

  const lying = (p: T.Vector3, size: number, kind: number, s: number): Lump => ({
    p,
    v: new T.Vector3(),
    turn: new T.Quaternion(),
    spin: new T.Vector3(),
    half: HALF[kind].clone().multiplyScalar(size),
    s,
    still: 0,
    anchor: p.clone(),
    rest: false,
  });

  function add(kind: number, l: Lump, tint: T.Color) {
    const heap = lumps[kind];
    const colors = heaps[kind];
    // The oldest lump in the pile gives up its place.
    if (heap.length === capacity) {
      heap.shift();
      colors.instanceColor!.array.copyWithin(0, 3);
    }
    heap.push(l);
    colors.setColorAt(heap.length - 1, tint);
    colors.instanceColor!.needsUpdate = true;
  }

  function dig(state: JoyrideState, c: Crater) {
    const mesh = new T.Mesh(craterGeometry(state, c), material);
    mesh.name = "crater";
    mesh.matrixAutoUpdate = false;
    // The near wall keeps the low sun off the floor.
    mesh.castShadow = !lite;
    root.add(mesh);
    holes.push({ crater: c, mesh });
    // A second blast deepens the first hole. Mesh the old one again.
    for (const h of holes) {
      if (h.crater === c) continue;
      if (Math.abs(h.crater.s - c.s) > (h.crater.radius + c.radius) * SKIRT * 1.2) continue;
      h.mesh.geometry.dispose();
      h.mesh.geometry = craterGeometry(state, h.crater);
    }
    // Slabs of the wearing course, heaved up round the lip and left there.
    const rng = mulberry32(Math.round(c.s * 100) ^ 0x51ab);
    const slabs = lite ? 9 : 24;
    for (let i = 0; i < slabs; i++) {
      const angle = ((i + 0.7 * rng()) * 2 * Math.PI) / slabs;
      const u = 0.94 + 0.34 * rng();
      const r = u * c.radius * ragged(c, angle);
      const s = c.s + Math.sin(angle) * r,
        x = c.x + Math.cos(angle) * r;
      const size = 0.13 + 0.24 * rng() * rng();
      const p = path(s, x, roadHeight(state, s, x) + size * 0.12, new T.Vector3());
      const a = heading(s);
      // Tipped outwards, about a line along the edge.
      axis.set(
        -Math.sin(angle) * Math.cos(a) + Math.cos(angle) * Math.sin(a),
        0,
        -Math.sin(angle) * Math.sin(a) - Math.cos(angle) * Math.cos(a),
      );
      const turn = new T.Quaternion()
        .setFromAxisAngle(axis.normalize(), (0.18 + 0.75 * rng()) * (rng() < 0.85 ? 1 : -1))
        .multiply(twist.setFromAxisAngle(push.set(0, 1, 0), rng() * 6.3));
      add(1, { ...lying(p, size, 1, s), turn, rest: true }, tints[rng() < 0.7 ? 0 : 1]);
    }
  }

  function throwOut(state: JoyrideState, b: Blast, reduced: boolean) {
    const rng = mulberry32((b.id + 1) * 7919);
    const c = state.craters[b.crater];
    const n = Math.round((lite ? 14 : 60) * (reduced ? 0.4 : 1) * (c ? 1 : 0.3));
    const reach = c?.radius ?? 1.4;
    const a = heading(b.s);
    for (let i = 0; i < n; i++) {
      const angle = rng() * 2 * Math.PI;
      const r = reach * (0.2 + 0.7 * rng());
      // Small pieces go furthest.
      const size = 0.035 + 0.15 * rng() ** 2.4;
      const out = (2.5 + 9 * rng()) * (0.16 / (0.1 + size)) ** 0.35;
      const up = 4.5 + 9 * rng();
      const x = Math.cos(angle),
        z = Math.sin(angle);
      const kind = i % 3 ? 0 : 1;
      const l: Lump = {
        ...lying(path(b.s + z * r, b.x + x * r, 0.15 + b.y, new T.Vector3()), size, kind, b.s),
        v: new T.Vector3(
          (x * Math.cos(a) + z * Math.sin(a)) * out,
          up,
          (x * Math.sin(a) - z * Math.cos(a)) * out,
        ),
        turn: new T.Quaternion().setFromEuler(new T.Euler(rng() * 6, rng() * 6, rng() * 6)),
        spin: new T.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(30),
      };
      add(kind, l, tints[Math.floor(rng() * tints.length)]);
    }
  }

  function clear() {
    for (const h of holes) {
      h.mesh.removeFromParent();
      h.mesh.geometry.dispose();
    }
    holes.length = seen = 0;
    lumps[0].length = lumps[1].length = 0;
  }

  return {
    root,
    update(state: JoyrideState, dt: number, reduced: boolean) {
      if (state.craters !== source) {
        clear();
        source = state.craters;
      }
      while (holes.length < state.craters.length) dig(state, state.craters[holes.length]);
      for (; seen < state.blasts.length; seen++) throwOut(state, state.blasts[seen], reduced);
      for (const h of holes) h.mesh.visible = Math.abs(h.crater.s - state.car.s) < 340;
      owed = Math.min(owed + dt, 0.1);
      const steps = Math.floor(owed / DEBRIS_STEP);
      owed -= steps * DEBRIS_STEP;
      for (const [kind, heap] of lumps.entries()) {
        const mesh = heaps[kind];
        for (const [i, l] of heap.entries()) {
          for (let n = 0; n < steps && !l.rest; n++) tumble(l, state, DEBRIS_STEP);
          mesh.setMatrixAt(i, m.compose(l.p, l.turn, scale.setScalar(l.half.x / HALF[kind].x)));
        }
        mesh.count = heap.length;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      clear();
      root.removeFromParent();
      for (const h of heaps) h.dispose();
      for (const g of [...shapes, first.geometry]) g.dispose();
      stone.dispose();
    },
  };
}
