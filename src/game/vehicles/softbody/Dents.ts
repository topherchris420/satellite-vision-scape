import * as THREE from "three";
import { foldAt } from "./folds";
import { anchor, type Anchors, type Lattice } from "./lattice";

/** Nodes that carry each point of the skin. */
const PER = 5;
/** Probes whose scuffs reach each point, how far they reach, and the drag (m) that leaves about two thirds of a full mark. */
const NEAR = 3;
const REACH = 0.27;
const DRAG = 0.05;

/** How much further than the metal around it a sheet behind the panels moves, to stay behind them. */
const GIVE = 1.45;

/** Where a car can be rubbed, how far each place has been dragged along x, y and z, and how many of the mesh's corners, from the first, show it. */
export interface Scuffs {
  at: ArrayLike<number>;
  drag: Float32Array;
  corners: number;
}

/**
 * Bends one mesh with the lattice. The skin follows the nodes around it, creases
 * where the metal has flowed, and, if the geometry has a `wear` attribute, writes
 * there how badly. A `rub` attribute gets how much each point has been scraped along
 * each axis of the mesh. The Mustang's paint is drawn from the two.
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
  private readonly rub: THREE.BufferAttribute | undefined;
  /** For each point the probes nearest to it, and how much of each it feels. */
  private readonly probe: Uint16Array | null = null;
  private readonly feel: Float32Array | null = null;
  private readonly rubbed: Uint8Array | null = null;
  /** Turns a movement of the lattice into one of this mesh. */
  private readonly inverse: number[];
  private bent = false;
  /** For each point, whether it lies on a sheet behind the panels. */
  private readonly behind: Uint8Array | null = null;

  /**
   * `place` takes the mesh, as modelled, to the space the lattice was built in. `liner` is
   * the first corner of the sheets behind the panels, and the one after their last.
   */
  constructor(
    geometry: THREE.BufferGeometry,
    place: THREE.Matrix4,
    lattice: Lattice,
    nodes: number,
    private readonly scuffs: Scuffs | null = null,
    liner: readonly [number, number] = [0, 0],
  ) {
    this.position = geometry.getAttribute("position") as THREE.BufferAttribute;
    this.normal = geometry.getAttribute("normal") as THREE.BufferAttribute;
    this.wear = geometry.getAttribute("wear") as THREE.BufferAttribute | undefined;
    this.rub = geometry.getAttribute("rub") as THREE.BufferAttribute | undefined;
    for (const a of [this.position, this.normal, this.wear, this.rub]) a?.setUsage(THREE.DynamicDrawUsage);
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
      this.fold[i] = foldAt(x, y, z);
    }
    this.bind = anchor(car, lattice, Array.from({ length: nodes }, (_, i) => i), PER);
    this.smooth0 = new Float32Array(n * 3);
    this.smooth = new Float32Array(n * 3);
    this.shift = new Float32Array(n * 3);
    this.harm = new Float32Array(n);
    this.faceNormals(this.smooth0);
    if (liner[1] > liner[0]) {
      this.behind = new Uint8Array(n);
      for (let i = liner[0]; i < liner[1]; i++) this.behind[point[i]] = 1;
    }
    if (!scuffs || !this.rub) return;
    // Points are numbered in the order their corners come, so these are the first ones too.
    let marked = 0;
    for (let i = 0; i < scuffs.corners; i++) marked = Math.max(marked, point[i] + 1);
    this.probe = new Uint16Array(marked * NEAR);
    this.feel = new Float32Array(marked * NEAR);
    this.rubbed = new Uint8Array(marked * 3);
    const far = new Float64Array(NEAR);
    const at = Float32Array.from(scuffs.at);
    for (let i = 0; i < marked; i++) {
      far.fill(REACH);
      const x = car[i * 3];
      const y = car[i * 3 + 1];
      const z = car[i * 3 + 2];
      for (let p = 0; p < at.length; p += 3) {
        // Most probes are too far away along the car's length alone.
        const dx = at[p] - x;
        if (dx >= REACH || dx <= -REACH) continue;
        const dy = at[p + 1] - y;
        const dz = at[p + 2] - z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= far[NEAR - 1]) continue;
        let k = NEAR - 1;
        for (; k > 0 && far[k - 1] > d; k--) {
          far[k] = far[k - 1];
          this.probe[i * NEAR + k] = this.probe[i * NEAR + k - 1];
        }
        far[k] = d;
        this.probe[i * NEAR + k] = p;
      }
      let sum = 0.3;
      for (let k = 0; k < NEAR; k++) sum += this.feel[i * NEAR + k] = (1 - far[k] / REACH) ** 2;
      for (let k = 0; k < NEAR; k++) this.feel[i * NEAR + k] /= sum;
    }
  }

  /** Marks each point with what has been dragged across it, 0 to 255 along each axis. Returns the most. */
  private scrape(): number {
    const { probe, feel, rubbed, scuffs, inverse: v } = this;
    if (!probe || !feel || !rubbed || !scuffs) return 0;
    const { drag } = scuffs;
    let most = 0;
    for (let i = 0; i < rubbed.length; i += 3) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let k = i, e = i + NEAR; k < e; k++) {
        const p = probe[k];
        x += feel[k] * drag[p];
        y += feel[k] * drag[p + 1];
        z += feel[k] * drag[p + 2];
      }
      const all = Math.sqrt(x * x + y * y + z * z);
      const mark = all > 1e-5 ? (255 * (1 - Math.exp(-all / DRAG))) / all : 0;
      // Lengths have no sign, and the mesh's axes are the car's in another order.
      rubbed[i] = mark * (Math.abs(v[0]) * x + Math.abs(v[1]) * y + Math.abs(v[2]) * z);
      rubbed[i + 1] = mark * (Math.abs(v[3]) * x + Math.abs(v[4]) * y + Math.abs(v[5]) * z);
      rubbed[i + 2] = mark * (Math.abs(v[6]) * x + Math.abs(v[7]) * y + Math.abs(v[8]) * z);
      most = Math.max(most, rubbed[i], rubbed[i + 1], rubbed[i + 2]);
    }
    return most;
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
    const { rest, restNormal: rn, bind, fold, smooth, smooth0, shift, harm, point, behind } = this;
    const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = this.inverse;
    let most = this.scrape();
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
      let d = h > 0.02 ? fold[i] * Math.min(1, h * 1.6) * 0.036 : 0;
      if (behind && behind[i]) {
        // Folds would push it out through the panel.
        d = 0;
        x *= GIVE;
        y *= GIVE;
        z *= GIVE;
      }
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
    const { rubbed, scuffs } = this;
    const rub = rubbed && this.rub?.array;
    if (rub && scuffs)
      for (let i = 0; i < scuffs.corners; i++) {
        const q = point[i] * 3;
        rub[i * 4] = rubbed[q];
        rub[i * 4 + 1] = rubbed[q + 1];
        rub[i * 4 + 2] = rubbed[q + 2];
      }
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
    if (rub && this.rub) this.rub.needsUpdate = true;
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
