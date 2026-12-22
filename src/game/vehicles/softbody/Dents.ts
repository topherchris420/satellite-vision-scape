import * as THREE from "three";
import { anchor, type Anchors, type Lattice } from "./lattice";

/** Nodes that carry each point of the skin. */
const PER = 5;

/**
 * Bends one mesh with the lattice. The skin follows the nodes around it, creases
 * where the metal has flowed, and, if the geometry has a `wear` attribute, writes
 * there how badly (the Mustang's paint turns that into primer and torn steel).
 */
export class Dents {
  /** Every corner the GPU draws, as modelled. */
  private readonly rest: Float32Array;
  private readonly restNormal: Float32Array;
  /** The distinct point each corner sits on, so panels stay joined and are worked out once. */
  private readonly point: Uint32Array;
  private readonly corner: Float32Array;
  private readonly smooth0: Float32Array;
  private readonly smooth: Float32Array;
  private readonly shift: Float32Array;
  private readonly harm: Float32Array;
  private readonly bind: Anchors;
  private readonly fold: Float32Array;
  private readonly index: Uint32Array;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly wear: THREE.BufferAttribute | undefined;
  /** Turns a movement of the lattice into one of this mesh. */
  private readonly inverse: number[];
  private bent = false;

  /** `place` takes the mesh, as modelled, to the space the lattice was built in. */
  constructor(geometry: THREE.BufferGeometry, place: THREE.Matrix4, lattice: Lattice, nodes: number) {
    this.position = geometry.getAttribute("position") as THREE.BufferAttribute;
    this.normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
    this.wear = geometry.getAttribute("wear") as THREE.BufferAttribute | undefined;
    for (const a of [this.position, this.normal, this.wear]) a?.setUsage(THREE.DynamicDrawUsage);
    this.rest = Float32Array.from(this.position.array);
    this.restNormal = Float32Array.from(this.normal.array);
    const { point, first } = weld(this.rest);
    this.point = point;
    // A mesh without an index is a plain list of triangles.
    const index = geometry.getIndex()?.array;
    this.index = index ? Uint32Array.from(index, (k) => point[k]) : point;
    const n = first.length;
    const e = place.elements;
    const v = place.clone().invert().elements;
    this.inverse = [v[0], v[4], v[8], v[1], v[5], v[9], v[2], v[6], v[10]];
    const car = new Float32Array(n * 3);
    this.fold = new Float32Array(n);
    this.corner = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = first[i] * 3;
      const [a, b, c] = [this.rest[o], this.rest[o + 1], this.rest[o + 2]];
      const x = e[0] * a + e[4] * b + e[8] * c + e[12];
      const y = e[1] * a + e[5] * b + e[9] * c + e[13];
      const z = e[2] * a + e[6] * b + e[10] * c + e[14];
      car.set([x, y, z], i * 3);
      this.corner.set([a, b, c], i * 3);
      // Folds a panel falls into when it crumples: ridged waves, off any axis.
      const u = Math.abs(Math.sin(x * 21 + Math.sin(z * 9) * 1.4 + y * 6));
      const w = Math.abs(Math.sin(z * 17 + Math.sin(x * 11 + 2) * 1.7 - y * 13));
      this.fold[i] = (0.55 - u) * 0.6 + (0.5 - w) * 0.5 + Math.sin(x * 43 + z * 29 + y * 37) * 0.16;
    }
    this.bind = anchor(car, lattice, Array.from({ length: nodes }, (_, i) => i), PER);
    this.smooth0 = new Float32Array(n * 3);
    this.smooth = new Float32Array(n * 3);
    this.shift = new Float32Array(n * 3);
    this.harm = new Float32Array(n);
    this.faceNormals(this.smooth0);
  }

  private faceNormals(out: Float32Array): void {
    const { index, corner: at, shift } = this;
    out.fill(0);
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3;
      const b = index[i + 1] * 3;
      const c = index[i + 2] * 3;
      const px = at[a] + shift[a];
      const py = at[a + 1] + shift[a + 1];
      const pz = at[a + 2] + shift[a + 2];
      const ux = at[b] + shift[b] - px;
      const uy = at[b + 1] + shift[b + 1] - py;
      const uz = at[b + 2] + shift[b + 2] - pz;
      const vx = at[c] + shift[c] - px;
      const vy = at[c + 1] + shift[c + 1] - py;
      const vz = at[c + 2] + shift[c + 2] - pz;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      out[a] += nx;
      out[a + 1] += ny;
      out[a + 2] += nz;
      out[b] += nx;
      out[b + 1] += ny;
      out[b + 2] += nz;
      out[c] += nx;
      out[c + 1] += ny;
      out[c + 2] += nz;
    }
    for (let i = 0; i < out.length; i += 3) {
      const l = 1 / (Math.sqrt(out[i] ** 2 + out[i + 1] ** 2 + out[i + 2] ** 2) || 1);
      out[i] *= l;
      out[i + 1] *= l;
      out[i + 2] *= l;
    }
  }

  /** `moved` shifts each node, in lattice space; `damage` is each node's plastic flow. */
  apply(moved: Float32Array, damage: ArrayLike<number>): void {
    const { rest, restNormal: rn, bind, fold, smooth, smooth0, shift, harm, point } = this;
    const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = this.inverse;
    let most = 0;
    for (let i = 0; i < fold.length; i++) {
      const o = i * 3;
      let x = 0;
      let y = 0;
      let z = 0;
      let h = 0;
      for (let k = i * PER, e = k + PER; k < e; k++) {
        const w = bind.weight[k];
        const node = bind.node[k];
        x += w * moved[node * 3];
        y += w * moved[node * 3 + 1];
        z += w * moved[node * 3 + 2];
        h += w * damage[node];
      }
      const d = h > 0.02 ? fold[i] * Math.min(1, h * 1.6) * 0.036 : 0;
      shift[o] = m0 * x + m1 * y + m2 * z + smooth0[o] * d;
      shift[o + 1] = m3 * x + m4 * y + m5 * z + smooth0[o + 1] * d;
      shift[o + 2] = m6 * x + m7 * y + m8 * z + smooth0[o + 2] * d;
      harm[i] = h;
      most = Math.max(most, Math.abs(x), Math.abs(y), Math.abs(z), h);
    }
    // A mesh the blow never reached has nothing to send to the GPU.
    if (most < 1e-3 && !this.bent) return;
    this.bent = true;
    this.faceNormals(smooth);
    const p = this.position.array;
    const n = this.normal.array;
    const wear = this.wear?.array;
    for (let i = 0; i < point.length; i++) {
      const o = i * 3;
      const q = point[i] * 3;
      p[o] = rest[o] + shift[q];
      p[o + 1] = rest[o + 1] + shift[q + 1];
      p[o + 2] = rest[o + 2] + shift[q + 2];
      // Keep the crisp modelled normal and add only what the damage changed.
      const x = rn[o] + smooth[q] - smooth0[q];
      const y = rn[o + 1] + smooth[q + 1] - smooth0[q + 1];
      const z = rn[o + 2] + smooth[q + 2] - smooth0[q + 2];
      const l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      n[o] = x * l;
      n[o + 1] = y * l;
      n[o + 2] = z * l;
      if (wear) wear[i] = harm[point[i]];
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
    if (this.wear) this.wear.needsUpdate = true;
  }
}

/** Numbers the distinct positions (to a tenth of a millimetre) in a list of corners. */
function weld(xyz: Float32Array): { point: Uint32Array; first: number[] } {
  const n = xyz.length / 3;
  const size = 1 << Math.ceil(Math.log2(n * 2 + 1));
  const table = new Int32Array(size).fill(-1);
  const point = new Uint32Array(n);
  const first: number[] = [];
  const at = (i: number) => Math.round(xyz[i] * 1e4);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [at(i * 3), at(i * 3 + 1), at(i * 3 + 2)];
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    let s = (h ^ (h >>> 13)) & (size - 1);
    for (; table[s] >= 0; s = (s + 1) & (size - 1)) {
      const o = first[table[s]] * 3;
      if (at(o) === x && at(o + 1) === y && at(o + 2) === z) break;
    }
    if (table[s] < 0) {
      table[s] = first.length;
      first.push(i);
    }
    point[i] = table[s];
  }
  return { point, first };
}
