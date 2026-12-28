import * as THREE from "three";
import { MeshBatcher } from "../core/MeshBatcher";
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

/**
 * Full-quality cruisers keep their physical materials. Join only rigid,
 * opaque, non-moving parts with identical materials. A custom shader can
 * read local coordinates (e.g. dust), so leave its offset meshes alone.
 * Do this once, before cloning the six cars.
 */
export function batchPatrol(art: RaceArt, root: THREE.Group) {
  const batches = new Map<THREE.Material, THREE.Mesh[]>();
  const identity = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || mesh.children.length) return;
    const mat = mesh.material;
    if (Array.isArray(mat) || mat.transparent || !mat.visible) return;
    if (
      mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile &&
      !mesh.matrixWorld.equals(identity)
    )
      return;
    let list = batches.get(mat);
    if (!list) batches.set(mat, (list = []));
    list.push(mesh);
  });
  for (const [material, meshes] of batches) {
    if (meshes.length < 2) continue;
    const batch = new MeshBatcher();
    for (const mesh of meshes) {
      batch.addMatrix(mesh.geometry, material, mesh.matrixWorld);
      mesh.removeFromParent();
    }
    for (const g of batch.build(root, { castShadow: false, receiveShadow: false })) art.keep(g);
  }
}

/**
 * A chase can put four cruisers and a two-car blockade in one frame.
 * Instance identical opaque meshes across the pool. Keep blended windows,
 * headlights, shadows and individually flashing light bars separate.
 */
export function patrolInstances(art: RaceArt, cars: THREE.Group[]) {
  const groups = new Map<string, { car: THREE.Group; part: THREE.Mesh }[]>();
  for (const car of cars) {
    car.traverseVisible((part) => {
      if (
        !(part instanceof THREE.Mesh) ||
        Array.isArray(part.material) ||
        part.material.transparent ||
        !part.material.visible
      )
        return;
      const key = part.geometry.id + ":" + part.material.id;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = []));
      group.push({ car, part });
      // Keep the original transform hierarchy, including steering pivots.
      part.visible = false;
    });
  }
  const batches = Array.from(groups.values(), (parts) => {
    const { geometry, material } = parts[0].part;
    const mesh = art.keep(new THREE.InstancedMesh(geometry, material, parts.length));
    mesh.frustumCulled = false; // Each instance is tested below.
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.visible = false;
    mesh.castShadow = mesh.receiveShadow = true;
    art.root.add(mesh);
    return { parts, mesh };
  });
  const local = new THREE.Matrix4();
  return (frustum: THREE.Frustum, origin: THREE.Vector3) => {
    for (const { parts, mesh } of batches) {
      // Camera-relative translations preserve detail near the far end of the course.
      mesh.matrixWorld.makeTranslation(origin.x, origin.y, origin.z);
      let count = 0;
      for (const { car, part } of parts) {
        if (!car.visible || !frustum.intersectsObject(part)) continue;
        local.copy(part.matrixWorld);
        local.elements[12] -= origin.x;
        local.elements[13] -= origin.y;
        local.elements[14] -= origin.z;
        mesh.setMatrixAt(count++, local);
      }
      mesh.visible = count > 0;
      mesh.count = count;
      if (count) mesh.instanceMatrix.needsUpdate = true;
    }
  };
}
