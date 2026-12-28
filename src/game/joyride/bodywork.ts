import * as T from "three";
import type { Impact, JoyrideState } from "./model";

/** No panel moves further than this from where it left the factory (metres). */
const MOST = 0.15;
/** Lighter knocks mark the score, not the car. */
export const WORTH_A_DENT = 0.3;

/** The driver's right is -X on the model, which faces +Z. */
export function dentAt(i: Impact): { at: T.Vector3; push: T.Vector3 } {
  const front = Math.sign(i.z || 1);
  if (Math.abs(i.x) > 0.6 && Math.abs(i.z) < 0.9)
    return {
      at: new T.Vector3(-Math.sign(i.x) * 0.92, 0.62, i.z * 1.75),
      push: new T.Vector3(Math.sign(i.x), 0, -front * 0.25).normalize(),
    };
  return {
    at: new T.Vector3(-i.x * 0.72, 0.58, front * 2.24),
    push: new T.Vector3(0, 0.12, -front).normalize(),
  };
}

/**
 * Press a shallow dent into the body's own vertices when a blow lands. That is
 * a few hundred moved points and one buffer upload per crash. The paint shader
 * and the frame cost stay exactly as they were.
 */
export function press(
  geometry: T.BufferGeometry,
  offset: T.Vector3,
  original: Float32Array,
  impact: Impact,
): boolean {
  const position = geometry.getAttribute("position") as T.BufferAttribute;
  const normal = geometry.getAttribute("normal") as T.BufferAttribute;
  const { at, push } = dentAt(impact);
  const cx = at.x - offset.x,
    cy = at.y - offset.y,
    cz = at.z - offset.z;
  const radius = 0.42 + 0.42 * impact.force,
    r2 = radius * radius,
    depth = 0.05 + 0.1 * impact.force;
  const p = position.array,
    n = normal.array;
  let moved = false;
  for (let i = 0; i < p.length; i += 3) {
    const dx = original[i] - cx,
      dy = original[i + 1] - cy,
      dz = original[i + 2] - cz;
    const q = (dx * dx + dy * dy + dz * dz) / r2;
    if (q >= 1) continue;
    moved = true;
    // Folded metal is uneven. The ripple is fixed to the panel, so doors and wings agree.
    const ripple =
      0.78 +
      0.22 *
        Math.sin(23 * (original[i] + offset.x) + 17 * (original[i + 1] + offset.y)) *
        Math.cos(19 * (original[i + 2] + offset.z));
    const f = (1 - q) * (1 - q) * depth * ripple;
    let x = p[i] + push.x * f - original[i],
      y = p[i + 1] + push.y * f - original[i + 1],
      z = p[i + 2] + push.z * f - original[i + 2];
    const size = Math.hypot(x, y, z);
    const keep = size > MOST ? MOST / size : 1;
    x *= keep;
    y *= keep;
    z *= keep;
    p[i] = original[i] + x;
    p[i + 1] = original[i + 1] + y;
    p[i + 2] = original[i + 2] + z;
    // Lean the normal by the slope of the dent, so the light breaks across it.
    const facing = n[i] * push.x + n[i + 1] * push.y + n[i + 2] * push.z;
    const slope = (facing * 4 * depth * (1 - q)) / r2;
    let nx = n[i] + slope * dx,
      ny = n[i + 1] + slope * dy,
      nz = n[i + 2] + slope * dz;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    n[i] = nx;
    n[i + 1] = ny;
    n[i + 2] = nz;
  }
  if (moved) position.needsUpdate = normal.needsUpdate = true;
  return moved;
}

export function bodywork(root: T.Group) {
  const panels: {
    mesh: T.Mesh;
    geometry: T.BufferGeometry;
    position: Float32Array;
    normal: Float32Array;
  }[] = [];
  for (const mesh of root.children)
    if (mesh instanceof T.Mesh && ["body", "door-left", "door-right"].includes(mesh.name)) {
      const g: T.BufferGeometry = mesh.geometry;
      panels.push({
        mesh,
        geometry: g,
        position: new Float32Array(g.getAttribute("position").array),
        normal: new Float32Array(g.getAttribute("normal").array),
      });
    }
  let seen = 0,
    bent = false,
    last = -1;
  return (state: JoyrideState) => {
    if (state.elapsed < last && bent) {
      // A fresh car for a fresh run.
      for (const { geometry, position, normal } of panels) {
        const p = geometry.getAttribute("position") as T.BufferAttribute;
        const n = geometry.getAttribute("normal") as T.BufferAttribute;
        p.array.set(position);
        n.array.set(normal);
        p.needsUpdate = n.needsUpdate = true;
      }
      bent = false;
    }
    if (state.elapsed < last) seen = 0;
    last = state.elapsed;
    for (; seen < state.impacts.length; seen++) {
      const impact = state.impacts[seen];
      if (impact.kind === "landing" || impact.kind === "rough-road" || impact.force < WORTH_A_DENT)
        continue;
      for (const { mesh, geometry, position } of panels)
        bent = press(geometry, mesh.position, position, impact) || bent;
    }
  };
}
