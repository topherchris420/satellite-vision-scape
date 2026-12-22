import * as THREE from "three";
import { anchor, type Anchors, type Lattice } from "../softbody/lattice";
import type { MustangPiece } from "./geometry";

/** Nodes that carry each point of the skin. */
const PER = 5;

/**
 * Bends one mesh with the lattice. The skin follows the nodes around it, creases
 * where the metal has flowed, and remembers how badly (the `wear` attribute, which
 * the paint shader turns into primer and torn steel).
 */
export class Dents {
  private readonly rest: Float32Array;
  private readonly restNormal: Float32Array;
  private readonly smooth0: Float32Array;
  private readonly smooth: Float32Array;
  private readonly bind: Anchors;
  private readonly fold: Float32Array;
  private readonly index: ArrayLike<number>;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly wear: THREE.BufferAttribute;

  constructor(geometry: THREE.BufferGeometry, piece: MustangPiece, lattice: Lattice, nodes: number) {
    this.position = geometry.getAttribute("position") as THREE.BufferAttribute;
    this.normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
    this.wear = geometry.getAttribute("wear") as THREE.BufferAttribute;
    for (const a of [this.position, this.normal, this.wear]) a.setUsage(THREE.DynamicDrawUsage);
    this.rest = Float32Array.from(this.position.array);
    this.restNormal = Float32Array.from(this.normal.array);
    this.index = geometry.getIndex()!.array;
    const n = this.rest.length / 3;
    const [px, py, pz] = piece.pivot;
    const car = new Float32Array(n * 3);
    this.fold = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      // Body frame back to car space, where the lattice was built.
      const x = this.rest[o + 2] + px;
      const y = this.rest[o + 1] + py;
      const z = -this.rest[o] + pz;
      car.set([x, y, z], o);
      // Folds a panel falls into when it crumples: ridged waves, off any axis.
      const a = Math.abs(Math.sin(x * 21 + Math.sin(z * 9) * 1.4 + y * 6));
      const b = Math.abs(Math.sin(z * 17 + Math.sin(x * 11 + 2) * 1.7 - y * 13));
      this.fold[i] = (0.55 - a) * 0.6 + (0.5 - b) * 0.5 + Math.sin(x * 43 + z * 29 + y * 37) * 0.16;
    }
    this.bind = anchor(car, lattice, Array.from({ length: nodes }, (_, i) => i), PER);
    this.smooth0 = new Float32Array(n * 3);
    this.smooth = new Float32Array(n * 3);
    this.faceNormals(this.smooth0);
  }

  private faceNormals(out: Float32Array): void {
    const p = this.position.array;
    const { index } = this;
    out.fill(0);
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3;
      const b = index[i + 1] * 3;
      const c = index[i + 2] * 3;
      const ux = p[b] - p[a];
      const uy = p[b + 1] - p[a + 1];
      const uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a];
      const vy = p[c + 1] - p[a + 1];
      const vz = p[c + 2] - p[a + 2];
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
      const l = 1 / (Math.hypot(out[i], out[i + 1], out[i + 2]) || 1);
      out[i] *= l;
      out[i + 1] *= l;
      out[i + 2] *= l;
    }
  }

  /** `shift` moves each node, in the body frame; `damage` is each node's plastic flow. */
  apply(shift: Float32Array, damage: ArrayLike<number>): void {
    const { rest, restNormal: rn, bind, fold, smooth, smooth0 } = this;
    const p = this.position.array;
    const n = this.normal.array;
    const wear = this.wear.array;
    const count = rest.length / 3;
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      let x = 0;
      let y = 0;
      let z = 0;
      let harm = 0;
      for (let k = i * PER, e = k + PER; k < e; k++) {
        const w = bind.weight[k];
        const node = bind.node[k];
        x += w * shift[node * 3];
        y += w * shift[node * 3 + 1];
        z += w * shift[node * 3 + 2];
        harm += w * damage[node];
      }
      const d = harm > 0.02 ? fold[i] * Math.min(1, harm * 1.6) * 0.036 : 0;
      p[o] = rest[o] + x + rn[o] * d;
      p[o + 1] = rest[o + 1] + y + rn[o + 1] * d;
      p[o + 2] = rest[o + 2] + z + rn[o + 2] * d;
      wear[i] = harm;
    }
    // Keep the crisp modelled normal and add only what the damage changed.
    this.faceNormals(smooth);
    for (let o = 0; o < smooth.length; o += 3) {
      const x = rn[o] + smooth[o] - smooth0[o];
      const y = rn[o + 1] + smooth[o + 1] - smooth0[o + 1];
      const z = rn[o + 2] + smooth[o + 2] - smooth0[o + 2];
      const l = 1 / (Math.hypot(x, y, z) || 1);
      n[o] = x * l;
      n[o + 1] = y * l;
      n[o + 2] = z * l;
    }
    this.position.needsUpdate = this.normal.needsUpdate = this.wear.needsUpdate = true;
  }
}
