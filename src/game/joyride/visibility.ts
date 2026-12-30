import {
  Box3,
  BufferAttribute,
  DynamicDrawUsage,
  Frustum,
  Vector3,
  type BufferGeometry,
} from "three";

const MOVE = 3;
const TURN = 0.05;

/** Reuse the selection until the eye moves three metres or a side of the
 * view turns about three degrees. This includes lens and aspect changes. */
export function plantView() {
  const previous = new Frustum();
  const origin = new Vector3(Infinity, 0, 0);
  return (eye: Vector3, view: Frustum) => {
    if (
      origin.distanceToSquared(eye) < MOVE * MOVE &&
      view.planes.every(
        (p, i) => p.normal.distanceToSquared(previous.planes[i].normal) < TURN * TURN,
      )
    )
      return false;
    previous.copy(view);
    origin.copy(eye);
    return true;
  };
}

/** Select a band around the camera, including when looking back, orbiting
 * a wreck or seeing across a bend. The input is sorted on world Z. */
export function plantBand(
  plants: readonly { x: number; z: number }[],
  near: number,
  far: number,
  height: number,
  sun?: Vector3,
) {
  // A strip of width 2R bounds the largest possible population of the disc.
  let most = 0;
  for (let i = 0, j = 0; i < plants.length; i++) {
    while (plants[i].z - plants[j].z > 2 * far) j++;
    most = Math.max(most, i - j + 1);
  }
  const indices = new Uint32Array(most);
  const margin = new Float64Array(4);
  const padding = height + MOVE + TURN * (far + 30);
  function select(eye: Vector3, { planes }: Frustum) {
    for (let i = 0; i < 4; i++) {
      const n = planes[i].normal;
      // An offscreen tree may still cast a long sunset shadow into view.
      const extra = sun ? Math.max(0, n.y - n.dot(sun) / sun.y) * height : 0;
      margin[i] = planes[i].constant + padding + extra;
    }
    let lo = 0,
      hi = plants.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (plants[mid].z < eye.z - far) lo = mid + 1;
      else hi = mid;
    }
    let count = 0;
    next: for (let i = lo; i < plants.length; i++) {
      const { x, z } = plants[i];
      const dx = x - eye.x,
        dz = z - eye.z;
      if (dz >= far) break;
      const d2 = dx * dx + dz * dz;
      if (d2 < near * near || d2 >= far * far) continue;
      for (let j = 0; j < 4; j++) {
        const n = planes[j].normal;
        if (n.x * x + n.z * z + margin[j] < 0) continue next;
      }
      indices[count++] = i;
    }
    return count;
  }
  return { indices, select };
}

/**
 * Scenery is merged by material in 166 m chunks. Keep one draw for each
 * material, but reject smaller runs of neighbouring triangles before GPU
 * submission. A group is dropped only if its entire box misses the view.
 * The mirror looks across y=0, so include both signs of height.
 */
export function trackVisibility(g: BufferGeometry) {
  const position = g.getAttribute("position");
  const original = g.index?.array ?? Uint32Array.from({ length: position.count }, (_, i) => i);
  const Index = position.count < 65535 ? Uint16Array : Uint32Array;
  const index = new BufferAttribute(new Index(original.length), 1).setUsage(DynamicDrawUsage);
  g.setIndex(index);
  const blocks: { bounds: Box3; corners: typeof original; visible: boolean }[] = [];
  const vertex = new Vector3();
  const stride = 96 * 3;
  for (let i = 0; i < original.length; i += stride) {
    const corners = original.subarray(i, i + stride);
    const bounds = new Box3();
    for (const k of corners) bounds.expandByPoint(vertex.fromBufferAttribute(position, k));
    bounds.max.y = Math.max(Math.abs(bounds.max.y), Math.abs(bounds.min.y));
    bounds.min.y = -bounds.max.y;
    bounds.expandByScalar(0.02);
    blocks.push({ bounds, corners, visible: false });
  }
  g.setDrawRange(0, 0);

  return (frustum: Frustum) => {
    let changed = false;
    for (const block of blocks) {
      const visible = frustum.intersectsBox(block.bounds);
      if (visible !== block.visible) {
        changed = true;
        block.visible = visible;
      }
    }
    if (!changed) return;
    // Preserve primitive order, including triangles at equal depth. The
    // same index buffer serves both passes and is unchanged on most frames.
    let count = 0;
    for (const block of blocks) {
      if (!block.visible) continue;
      index.array.set(block.corners, count);
      count += block.corners.length;
    }
    g.setDrawRange(0, count);
    if (count) {
      index.clearUpdateRanges();
      index.addUpdateRange(0, count);
      index.needsUpdate = true;
    }
  };
}
