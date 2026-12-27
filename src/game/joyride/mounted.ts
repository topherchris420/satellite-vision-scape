import * as T from "three";
import { MUSTANG_SPEC } from "../vehicles/mustang/spec";
import type { RaceArt } from "./vehicleLights";

export const cockpitEye = new T.Vector3(...MUSTANG_SPEC.eye!);
cockpitEye.y += 0.024;
export const bonnetEye = new T.Vector3(0, 1.26, 0.78);

/**
 * The closed doors and chassis are fixed relative to each mounted camera.
 * Cull only triangles wholly behind its near plane. In local coordinates
 * the forward depth is cos(pitch) * (dz - dy*tan(pitch)). Even at maximum
 * impact shake the downward pitch stays below 0.152 radians. Use an outer
 * bound of 0.16 for the tangent and leave 1 cm of near-plane clearance.
 * This works for every aspect ratio and nitro FOV, including in the air.
 */
export function mountedGeometry(source: T.BufferGeometry, pivot: T.Vector3, eye: T.Vector3) {
  const result = new T.BufferGeometry();
  for (const key of Object.keys(source.attributes))
    result.setAttribute(key, source.attributes[key]);
  const pos = source.getAttribute("position");
  const front = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const dz = pos.getZ(i) + pivot.z - eye.z;
    const dy = pos.getY(i) + pivot.y - eye.y;
    front[i] = Number(dz + Math.max(0, -dy * 0.16) >= 0.07);
  }
  const old = source.index!.array;
  const index = [];
  for (const group of source.groups) {
    const first = index.length;
    for (let i = group.start; i < group.start + group.count; i += 3) {
      const a = old[i],
        b = old[i + 1],
        c = old[i + 2];
      if (front[a] || front[b] || front[c]) index.push(a, b, c);
    }
    if (index.length > first) result.addGroup(first, index.length - first, group.materialIndex);
  }
  result.setIndex(index);
  result.boundingSphere = source.boundingSphere;
  return result;
}

export function mountedBody(root: T.Group, art: RaceArt) {
  const depth = (side: T.Side) =>
    art.keep(new T.MeshBasicMaterial({ side, fog: false, colorWrite: false }));
  const single = depth(T.FrontSide),
    double = depth(T.DoubleSide);
  const pieces: {
    parts: T.Mesh[];
    mask: T.Mesh;
    full: T.BufferGeometry;
    inside: T.BufferGeometry;
    hood: T.BufferGeometry;
  }[] = [];
  for (const mesh of root.children) {
    if (!(mesh instanceof T.Mesh) || !["body", "door-left", "door-right"].includes(mesh.name))
      continue;
    // The car can be disposed while an alternate index is bound.
    const full = art.keep(mesh.geometry);
    const inside = art.keep(mountedGeometry(full, mesh.position, cockpitEye));
    const hood = art.keep(mountedGeometry(full, mesh.position, bonnetEye));
    // Write cabin depth ahead of expensive paint, glass, grain and world
    // shading. Glass lives on a separate child and never writes depth.
    const materials: T.Material[] = mesh.material;
    const mask = new T.Mesh(
      inside,
      materials.map((m) => (!m.visible ? m : m.side === T.DoubleSide ? double : single)),
    );
    mask.renderOrder = -3;
    mask.visible = false;
    mesh.renderOrder = -2;
    const parts = [
      mesh,
      ...mesh.children.filter((child) => child instanceof T.Mesh && child.geometry === full),
      mask,
    ] as T.Mesh[];
    mesh.add(mask);
    pieces.push({ parts, mask, full, inside, hood });
  }
  return (cockpit: boolean, bonnet: boolean) => {
    for (const { parts, mask, full, inside, hood } of pieces) {
      mask.visible = cockpit;
      for (const mesh of parts) mesh.geometry = cockpit ? inside : bonnet ? hood : full;
    }
  };
}
