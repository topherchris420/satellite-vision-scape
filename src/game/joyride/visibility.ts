import {
  Box3,
  BufferAttribute,
  DynamicDrawUsage,
  Vector3,
  type BufferGeometry,
  type Frustum,
} from "three";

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
