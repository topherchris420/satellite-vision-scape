/**
 * Bounding volume hierarchy for the path tracer, built on the CPU with the surface
 * area heuristic and flattened for the GPU. Plain arrays only, so it runs in a worker
 * and in tests.
 *
 * Node layout, two vec4 per node:
 *   [minX, minY, minZ, a] [maxX, maxY, maxZ, b]
 * An inner node has b = 0 and a = index of its right child (the left child is the
 * next node). A leaf has b = triangle count and a = index of its first triangle.
 */

export interface Bvh {
  /** Two vec4 per node, see above. */
  nodes: Float32Array;
  /** Triangle order the leaves index into: order[k] is the original triangle. */
  order: Uint32Array;
  nodeCount: number;
  depth: number;
}

const BINS = 16;
const LEAF_MAX = 4;
/** Cost of visiting a node, relative to testing one triangle. */
const TRAVERSE_COST = 1.2;

/** `positions` is a flat xyz array; `indices` three per triangle. */
export function buildBvh(positions: ArrayLike<number>, indices: ArrayLike<number>): Bvh {
  const n = indices.length / 3;
  const lo = new Float32Array(n * 3);
  const hi = new Float32Array(n * 3);
  const centre = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) {
      let a = Infinity;
      let b = -Infinity;
      for (let v = 0; v < 3; v++) {
        const x = positions[indices[t * 3 + v] * 3 + k];
        if (x < a) a = x;
        if (x > b) b = x;
      }
      lo[t * 3 + k] = a;
      hi[t * 3 + k] = b;
      centre[t * 3 + k] = (a + b) * 0.5;
    }
  }
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;

  const out: number[] = [];
  // Growing .length for every child scales poorly in JavaScriptCore.
  // Append a dense pair of vec4s and fill it when the node comes off the stack.
  const reserveNode = () => {
    const node = out.length / 8;
    out.push(0, 0, 0, 0, 0, 0, 0, 0);
    return node;
  };
  let depth = 0;
  const binLo = new Float32Array(BINS * 3);
  const binHi = new Float32Array(BINS * 3);
  const binCount = new Uint32Array(BINS);
  const rightArea = new Float32Array(BINS);
  const rightCount = new Uint32Array(BINS);

  const area = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    return dx < 0 ? 0 : 2 * (dx * dy + dy * dz + dz * dx);
  };

  // Iterative build with an explicit stack: [first, count, nodeIndex, level].
  const stack: number[] = [0, n, reserveNode(), 0];
  while (stack.length) {
    const level = stack.pop()!;
    const node = stack.pop()!;
    const count = stack.pop()!;
    const first = stack.pop()!;
    if (level > depth) depth = level;
    let bx0 = Infinity, by0 = Infinity, bz0 = Infinity, bx1 = -Infinity, by1 = -Infinity, bz1 = -Infinity; // prettier-ignore
    let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity; // prettier-ignore
    for (let i = first; i < first + count; i++) {
      const t = order[i] * 3;
      if (lo[t] < bx0) bx0 = lo[t];
      if (lo[t + 1] < by0) by0 = lo[t + 1];
      if (lo[t + 2] < bz0) bz0 = lo[t + 2];
      if (hi[t] > bx1) bx1 = hi[t];
      if (hi[t + 1] > by1) by1 = hi[t + 1];
      if (hi[t + 2] > bz1) bz1 = hi[t + 2];
      const c0 = centre[t], c1 = centre[t + 1], c2 = centre[t + 2]; // prettier-ignore
      if (c0 < cx0) cx0 = c0;
      if (c1 < cy0) cy0 = c1;
      if (c2 < cz0) cz0 = c2;
      if (c0 > cx1) cx1 = c0;
      if (c1 > cy1) cy1 = c1;
      if (c2 > cz1) cz1 = c2;
    }
    const o = node * 8;
    out[o] = bx0;
    out[o + 1] = by0;
    out[o + 2] = bz0;
    out[o + 4] = bx1;
    out[o + 5] = by1;
    out[o + 6] = bz1;

    const makeLeaf = () => {
      out[o + 3] = first;
      out[o + 7] = count;
    };
    if (count <= LEAF_MAX) {
      makeLeaf();
      continue;
    }

    // Find the cheapest binned split over the three axes.
    const parentArea = area(bx0, by0, bz0, bx1, by1, bz1);
    let bestCost = count; // cost of a leaf, in triangle tests
    let bestAxis = -1;
    let bestSplit = 0;
    const cmin = [cx0, cy0, cz0];
    const cmax = [cx1, cy1, cz1];
    for (let axis = 0; axis < 3; axis++) {
      const extent = cmax[axis] - cmin[axis];
      if (extent < 1e-9) continue;
      const scale = BINS / extent;
      binLo.fill(Infinity);
      binHi.fill(-Infinity);
      binCount.fill(0);
      for (let i = first; i < first + count; i++) {
        const t = order[i] * 3;
        const b = Math.min(BINS - 1, Math.floor((centre[t + axis] - cmin[axis]) * scale));
        binCount[b]++;
        for (let k = 0; k < 3; k++) {
          if (lo[t + k] < binLo[b * 3 + k]) binLo[b * 3 + k] = lo[t + k];
          if (hi[t + k] > binHi[b * 3 + k]) binHi[b * 3 + k] = hi[t + k];
        }
      }
      // Sweep from the right, then from the left.
      let rx0 = Infinity, ry0 = Infinity, rz0 = Infinity, rx1 = -Infinity, ry1 = -Infinity, rz1 = -Infinity; // prettier-ignore
      let rc = 0;
      for (let b = BINS - 1; b > 0; b--) {
        rc += binCount[b];
        if (binCount[b]) {
          rx0 = Math.min(rx0, binLo[b * 3]);
          ry0 = Math.min(ry0, binLo[b * 3 + 1]);
          rz0 = Math.min(rz0, binLo[b * 3 + 2]);
          rx1 = Math.max(rx1, binHi[b * 3]);
          ry1 = Math.max(ry1, binHi[b * 3 + 1]);
          rz1 = Math.max(rz1, binHi[b * 3 + 2]);
        }
        rightCount[b] = rc;
        rightArea[b] = rc ? area(rx0, ry0, rz0, rx1, ry1, rz1) : 0;
      }
      let lx0 = Infinity, ly0 = Infinity, lz0 = Infinity, lx1 = -Infinity, ly1 = -Infinity, lz1 = -Infinity; // prettier-ignore
      let lc = 0;
      for (let b = 0; b < BINS - 1; b++) {
        lc += binCount[b];
        if (binCount[b]) {
          lx0 = Math.min(lx0, binLo[b * 3]);
          ly0 = Math.min(ly0, binLo[b * 3 + 1]);
          lz0 = Math.min(lz0, binLo[b * 3 + 2]);
          lx1 = Math.max(lx1, binHi[b * 3]);
          ly1 = Math.max(ly1, binHi[b * 3 + 1]);
          lz1 = Math.max(lz1, binHi[b * 3 + 2]);
        }
        const rcount = rightCount[b + 1];
        if (lc === 0 || rcount === 0) continue;
        const cost =
          TRAVERSE_COST +
          (lc * area(lx0, ly0, lz0, lx1, ly1, lz1) + rcount * rightArea[b + 1]) /
            Math.max(parentArea, 1e-12);
        if (cost < bestCost) {
          bestCost = cost;
          bestAxis = axis;
          bestSplit = b;
        }
      }
    }
    if (bestAxis < 0) {
      if (count <= LEAF_MAX * 4) {
        makeLeaf();
        continue;
      }
      // Everything sits on one spot: halve the list.
      bestAxis = -2;
    }

    // Partition in place.
    let mid: number;
    if (bestAxis === -2) mid = first + (count >> 1);
    else {
      const scale = BINS / (cmax[bestAxis] - cmin[bestAxis]);
      let i = first;
      let j = first + count - 1;
      while (i <= j) {
        const b = Math.min(
          BINS - 1,
          Math.floor((centre[order[i] * 3 + bestAxis] - cmin[bestAxis]) * scale),
        );
        if (b <= bestSplit) i++;
        else {
          const tmp = order[i];
          order[i] = order[j];
          order[j] = tmp;
          j--;
        }
      }
      mid = i;
      if (mid === first || mid === first + count) mid = first + (count >> 1);
    }
    const left = reserveNode();
    const right = reserveNode();
    // Left child is always node + 1 in the final layout, so it is renumbered below.
    out[o + 3] = right;
    out[o + 7] = 0;
    // Pushed right first so the left subtree is built (and numbered) first.
    stack.push(mid, first + count - mid, right, level + 1);
    stack.push(first, mid - first, left, level + 1);
  }

  // Reorder depth first so that every inner node's left child follows it directly.
  const count = out.length / 8;
  const nodes = new Float32Array(count * 8);
  const map = new Int32Array(count).fill(-1);
  let next = 0;
  const walk: number[] = [0];
  while (walk.length) {
    const i = walk.pop()!;
    const at = next++;
    map[i] = at;
    for (let k = 0; k < 8; k++) nodes[at * 8 + k] = out[i * 8 + k];
    if (out[i * 8 + 7] === 0) {
      const right = out[i * 8 + 3];
      const leftChild = right - 1;
      walk.push(right, leftChild);
    }
  }
  for (let at = 0; at < count; at++) {
    if (nodes[at * 8 + 7] === 0) nodes[at * 8 + 3] = map[nodes[at * 8 + 3]];
  }
  return { nodes, order, nodeCount: count, depth };
}

/** Ray–box slab test; returns the entry distance or Infinity. */
export function hitBox(
  nodes: Float32Array,
  i: number,
  o: ArrayLike<number>,
  inv: ArrayLike<number>,
  tMax: number,
): number {
  let t0 = 0;
  let t1 = tMax;
  for (let k = 0; k < 3; k++) {
    let a = (nodes[i * 8 + k] - o[k]) * inv[k];
    let b = (nodes[i * 8 + 4 + k] - o[k]) * inv[k];
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/** Möller–Trumbore; returns the distance along the ray or Infinity. */
export function hitTriangle(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  t: number,
  o: ArrayLike<number>,
  d: ArrayLike<number>,
): number {
  const a = indices[t * 3] * 3;
  const b = indices[t * 3 + 1] * 3;
  const c = indices[t * 3 + 2] * 3;
  const e1 = [
    positions[b] - positions[a],
    positions[b + 1] - positions[a + 1],
    positions[b + 2] - positions[a + 2],
  ];
  const e2 = [
    positions[c] - positions[a],
    positions[c + 1] - positions[a + 1],
    positions[c + 2] - positions[a + 2],
  ];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-12) return Infinity;
  const inv = 1 / det;
  const s = [o[0] - positions[a], o[1] - positions[a + 1], o[2] - positions[a + 2]];
  const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv;
  if (u < 0 || u > 1) return Infinity;
  const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
  if (v < 0 || u + v > 1) return Infinity;
  const dist = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
  return dist > 1e-7 ? dist : Infinity;
}

/** Closest hit through the hierarchy, the same walk the GPU does. */
export function traceBvh(
  bvh: Bvh,
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  o: ArrayLike<number>,
  d: ArrayLike<number>,
): { t: number; triangle: number } {
  const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
  let best = Infinity;
  let triangle = -1;
  const stack = [0];
  while (stack.length) {
    const i = stack.pop()!;
    if (hitBox(bvh.nodes, i, o, inv, best) === Infinity) continue;
    const count = bvh.nodes[i * 8 + 7];
    if (count > 0) {
      const first = bvh.nodes[i * 8 + 3];
      for (let k = first; k < first + count; k++) {
        const t = hitTriangle(positions, indices, bvh.order[k], o, d);
        if (t < best) {
          best = t;
          triangle = bvh.order[k];
        }
      }
    } else stack.push(bvh.nodes[i * 8 + 3], i + 1);
  }
  return { t: best, triangle };
}
