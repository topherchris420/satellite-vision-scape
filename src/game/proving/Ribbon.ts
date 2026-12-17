import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SECTIONS } from "./Course";

type Row = [number, number, number];

export function ribbonGeometry(verts: Row[], uv: number[]) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(verts.flat(), 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  const idx: number[] = [];
  for (let i = 2; i < verts.length; i += 2) idx.push(i - 2, i - 1, i, i, i - 1, i + 1);
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Public for geometry regression tests; no DOM or renderer required.
export function courseRibbonStrip(start: number, lo: number, hi: number, bank: boolean) {
  const verts: Row[] = [],
    uv: number[] = [];
  for (let i = start; i <= Math.min(SECTIONS.length, start + 32); i++) {
    const prev = SECTIONS[(i + SECTIONS.length - 1) % SECTIONS.length],
      r = SECTIONS[i % SECTIONS.length];
    const sin = (prev.sin + r.sin) / 2,
      cos = (prev.cos + r.cos) / 2;
    for (const x of [lo, hi]) {
      verts.push([
        r.x + cos * x,
        r.y - 0.75 * Math.max(0, Math.abs(x) - 8) - (bank ? 0.018 : 0),
        r.z - sin * x,
      ]);
      uv.push((x - lo) / 8.7, i * 0.65);
    }
  }
  return ribbonGeometry(verts, uv);
}

export function courseRibbonTile(start: number) {
  const road = courseRibbonStrip(start, -4.35, 4.35, false);
  const banks = [
    courseRibbonStrip(start, -8, -4.35, true),
    courseRibbonStrip(start, 4.35, 8, true),
    courseRibbonStrip(start, -25, -8, true),
    courseRibbonStrip(start, 8, 25, true),
  ];
  // No welding, simplification or material groups. Each strip keeps its
  // original normals, UVs, triangles and winding. Fall back on merge failure.
  const merged = mergeGeometries(banks);
  if (!merged) return { road, banks };
  for (const g of banks) g.dispose();
  return { road, banks: [merged] };
}
