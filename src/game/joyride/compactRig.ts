import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { RaceArt } from "./vehicleLights";

/**
 * On software graphics the seated driver and the distant police body can each use
 * one vertex-coloured draw. Keep the wheel pivots and luminous sprites separate.
 * Only the temporary copies are transformed, never the game library's buffers.
 */
export function compactRig(art: RaceArt, root: THREE.Group, mappedColor: number) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const parts: THREE.BufferGeometry[] = [];
  const remove: THREE.Mesh[] = [];
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || Array.isArray(mesh.material)) return;
    const m = mesh.material;
    const color = m.color.clone();
    if (m.transparent) color.setHex(0x1a2b39);
    else if (m.map) color.setHex(mappedColor);
    else if (m.emissive) color.add(m.emissive.clone().multiplyScalar(m.emissiveIntensity));
    const g: THREE.BufferGeometry = mesh.geometry.index
      ? mesh.geometry.toNonIndexed()
      : mesh.geometry.clone();
    for (const key of Object.keys(g.attributes))
      if (key !== "position" && key !== "normal") g.deleteAttribute(key);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
    const rgb = new Float32Array(3 * g.attributes.position.count);
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
    g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
    parts.push(g);
    remove.push(mesh);
  });
  const geometry = art.keep(mergeGeometries(parts));
  for (const g of parts) g.dispose();
  for (const m of remove) m.removeFromParent();
  root.add(
    new THREE.Mesh(geometry, art.keep(new THREE.MeshLambertMaterial({ vertexColors: true }))),
  );
}
