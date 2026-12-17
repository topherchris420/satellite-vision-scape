import { expect, test } from "bun:test";
import * as T from "three";
import { SECTIONS } from "../src/game/proving/Course";
import { courseRibbonStrip, courseRibbonTile } from "../src/game/proving/Ribbon";
import { Structure } from "../src/game/proving/Structure";
import { warp } from "../src/game/proving/Skin";

// Verify every tile, including the short closing tile, against the original
// five-strip representation. Compare triangle streams, not only counts.
test("bank batching preserves all indexed geometry attributes and winding", () => {
  const ranges = [
    [-8, -4.35],
    [4.35, 8],
    [-25, -8],
    [8, 25],
  ] as const;
  for (let start = 0; start < SECTIONS.length; start += 32) {
    const tile = courseRibbonTile(start);
    const road = courseRibbonStrip(start, -4.35, 4.35, false);
    const strips = ranges.map(([lo, hi]) => courseRibbonStrip(start, lo, hi, true));
    expect(tile.banks.length).toBe(1);
    for (const name of ["position", "normal", "uv"]) {
      expect(Array.from(tile.road.getAttribute(name).array)).toEqual(
        Array.from(road.getAttribute(name).array),
      );
      expect(Array.from(tile.banks[0].getAttribute(name).array)).toEqual(
        strips.flatMap((g) => Array.from(g.getAttribute(name).array)),
      );
    }
    const expected: number[] = [];
    let offset = 0;
    for (const g of strips) {
      for (const index of g.index!.array) expected.push(index + offset);
      offset += g.getAttribute("position").count;
    }
    expect(Array.from(tile.banks[0].index!.array)).toEqual(expected);
    expect(Array.from(tile.road.index!.array)).toEqual(Array.from(road.index!.array));
    for (const g of [road, ...strips, tile.road, ...tile.banks]) g.dispose();
  }
});

// PR #68's arithmetic, with the same Float32 weights and addition order.
function legacyWarp(g: T.BufferGeometry, body: Structure) {
  const pos = g.getAttribute("position"),
    base = pos.array.slice();
  const rows = [0, 4, 8, 14, 20, 24],
    nodes = body.nodes;
  const indices = new Uint8Array(pos.count * 8),
    weights = new Float32Array(pos.count * 8);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    let j = 0;
    while (j < 4 && nodes[rows[j + 1]].oz < z) j++;
    const z0 = nodes[rows[j]].oz,
      z1 = nodes[rows[j + 1]].oz;
    const tz = T.MathUtils.clamp((z - z0) / (z1 - z0), 0, 1),
      tx = T.MathUtils.clamp(0.5 - x / 1.8, 0, 1);
    for (let k = 0; k < 2; k++) {
      const high = (j + k === 2 || j + k === 3) && y > 1.13;
      const row = rows[j + k] + (high ? 2 : 0);
      const ty = T.MathUtils.clamp((y - nodes[row].oy) / (nodes[row + 2].oy - nodes[row].oy), 0, 1);
      for (let l = 0; l < 4; l++) {
        const at = 8 * i + k * 4 + l;
        indices[at] = row + l;
        weights[at] = (k ? tz : 1 - tz) * (l & 1 ? tx : 1 - tx) * (l & 2 ? ty : 1 - ty);
      }
    }
  }
  return () => {
    for (let i = 0; i < pos.count; i++) {
      let x = base[i * 3],
        y = base[i * 3 + 1],
        z = base[i * 3 + 2];
      for (let j = i * 8; j < i * 8 + 8; j++) {
        const n = nodes[indices[j]],
          w = weights[j];
        x += w * (n.x - n.ox);
        y += w * (n.y - n.oy);
        z += w * (n.z - n.oz);
      }
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
  };
}

const bytes = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
test("cached node displacement keeps positions, normals and bounds bit-identical", () => {
  const body = new Structure();
  const a = new T.BoxGeometry(1.8, 2.1, 4.78, 12, 12, 24).translate(0, 1.05, 0);
  const b = a.clone(),
    peer = a.clone();
  const original = legacyWarp(a, body),
    candidate = warp(b, body);
  const pristine = bytes(peer.getAttribute("position").array).slice();
  for (let k = 0; k < 30; k++) {
    for (const [i, n] of body.nodes.entries()) {
      n.x = n.ox + (k ? Math.sin(i * 3 + k) * 0.45 : 0);
      n.y = n.oy + (k ? Math.cos(i * 0.7 - k) * 0.2 : 0);
      n.z = n.oz + (k ? Math.sin(i * 0.9 + k) * 0.65 : 0);
    }
    original();
    candidate();
    for (const name of ["position", "normal"])
      expect(bytes(b.getAttribute(name).array)).toEqual(bytes(a.getAttribute(name).array));
    expect(b.boundingSphere).toEqual(a.boundingSphere);
    expect(bytes(peer.getAttribute("position").array)).toEqual(pristine);
  }
  for (const g of [a, b, peer]) g.dispose();
});
