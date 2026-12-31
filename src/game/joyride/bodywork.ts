import * as T from "three";
import { Dents } from "../vehicles/softbody/Dents";
import { CARS, newFrame, SHELL } from "./structure";
import type { Impact, JoyrideState } from "./model";

/** No panel moves further than this from where it left the factory (metres). */
const MOST = 0.15;
/** In Takedown they fold further, until you are put back on the road. */
const FOLD = 0.32;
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
  most = MOST,
): boolean {
  const position = geometry.getAttribute("position") as T.BufferAttribute;
  const normal = geometry.getAttribute("normal") as T.BufferAttribute;
  const { at, push } = dentAt(impact);
  const cx = at.x - offset.x,
    cy = at.y - offset.y,
    cz = at.z - offset.z;
  const radius = 0.42 + 0.42 * impact.force,
    r2 = radius * radius,
    depth = (0.05 + 0.1 * impact.force) * (most / MOST);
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
    const keep = size > most ? most / size : 1;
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

/** The boot spoiler and its feet are shells of the model's own body. This box holds them and nothing else. */
const onSpoiler = (y: number, z: number) => y > 1.036 && z < -1.8 && z > -2.1;

interface Panel {
  mesh: T.Mesh;
  geometry: T.BufferGeometry;
  /** As it left the factory, then as it stood before the first knock. */
  built: Float32Array;
  position: Float32Array;
  normal: Float32Array;
  skin?: Dents;
}

/** `kit` holds whatever is bolted on. Those parts dent with the panels they sit on. */
export function bodywork(root: T.Group, kit?: T.Group) {
  const panel = (mesh: T.Mesh): Panel => {
    const g: T.BufferGeometry = mesh.geometry;
    const built = new Float32Array(g.getAttribute("position").array);
    const normal = new Float32Array(g.getAttribute("normal").array);
    return { mesh, geometry: g, built, position: built.slice(), normal };
  };
  const meshes = (o: T.Object3D) => o.children.filter((c): c is T.Mesh => c instanceof T.Mesh);
  const shell = meshes(root)
    .filter((mesh) => ["body", "door-left", "door-right"].includes(mesh.name))
    .map(panel);
  const rest = newFrame("mustang").net;
  let panels = shell;
  let lastShape: Float32Array | undefined;
  let lastFrame = -1;
  function bind() {
    for (const p of panels) {
      const { mesh, geometry } = p;
      mesh.updateMatrix();
      const local = new T.Matrix4().makeTranslation(0, -CARS.mustang.lift, 0).multiply(mesh.matrix);
      p.skin = new Dents(geometry, local, rest, SHELL);
    }
  }
  let seen = 0,
    bent = false,
    last = -1,
    mended = -1;
  function straighten() {
    for (const { geometry, position, normal } of panels) {
      const p = geometry.getAttribute("position") as T.BufferAttribute;
      const n = geometry.getAttribute("normal") as T.BufferAttribute;
      p.array.set(position);
      n.array.set(normal);
      p.needsUpdate = n.needsUpdate = true;
      const wear = geometry.getAttribute("wear");
      if (wear) {
        wear.array.fill(0);
        wear.needsUpdate = true;
      }
    }
    bent = false;
    lastShape = undefined;
  }
  return {
    /** Call when parts change. `bare` takes the spoiler it was built with off the boot. */
    refit(bare: boolean) {
      for (const { mesh, built, position } of shell) {
        position.set(built);
        if (!bare || mesh.name !== "body") continue;
        for (let i = 0; i < built.length; i += 3)
          if (onSpoiler(built[i + 1], built[i + 2])) position.set([0, 0.95, -1.95], i);
      }
      panels = [...shell, ...(kit ? meshes(kit).map(panel) : [])];
      straighten();
      bind();
    },
    update(state: JoyrideState) {
      if (state.elapsed < last && bent) straighten(); // A fresh car for a fresh run.
      if (state.elapsed < last) seen = 0;
      const back = state.takedown?.lastRecovery ?? -1;
      if (back !== mended && back >= 0 && bent) straighten();
      mended = back;
      last = state.elapsed;
      const f = state.takedown?.crash?.wreck.frame ?? state.takedown?.rig;
      if (f) {
        if (lastShape !== f.offset || lastFrame !== f.time) {
          if (!panels[0]?.skin) bind();
          for (const p of panels) p.skin!.apply(f.offset, f.net.damage);
          lastShape = f.offset;
          lastFrame = f.time;
          bent = true;
        }
        seen = state.impacts.length;
        return;
      }
      if (lastShape) straighten();
      for (; seen < state.impacts.length; seen++) {
        const impact = state.impacts[seen];
        if (
          impact.t < back ||
          impact.kind === "landing" ||
          impact.kind === "crater" ||
          impact.force < WORTH_A_DENT
        )
          continue;
        for (const { mesh, geometry, position } of panels)
          bent =
            press(geometry, mesh.position, position, impact, state.takedown ? FOLD : MOST) || bent;
      }
    },
  };
}
