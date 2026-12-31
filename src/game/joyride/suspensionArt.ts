import * as T from "three";
import type { JoyrideState } from "./model";
import { CARS, CELL, type Frame } from "./structure";
import type { RaceArt } from "./vehicleLights";

class Spring extends T.Curve<T.Vector3> {
  constructor() {
    super();
  }
  getPoint(t: number, v = new T.Vector3()) {
    const a = 10 * Math.PI * t;
    return v.set(Math.cos(a) * 0.078, t - 0.5, Math.sin(a) * 0.078);
  }
}

/** The running gear seen through a torn-out arch or under an overturned
 * car is the actual joint geometry. No wheels, arms or springs are spawned
 * here. The same links are lengthening and failing in the simulation. */
export function suspensionArt(art: RaceArt, root: T.Group, lite: boolean) {
  const material = art.keep(new T.MeshStandardMaterial({ metalness: 0.59, roughness: 0.49 }));
  function batch(g: T.BufferGeometry, count: number, name: string) {
    const m = art.keep(new T.InstancedMesh(art.keep(g), material, count));
    m.name = name;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.castShadow = !lite;
    m.receiveShadow = !lite;
    m.setColorAt(0, new T.Color());
    root.add(m);
    return m;
  }
  const rods = batch(
    new T.CylinderGeometry(1, 1, 1, lite ? 5 : 9),
    lite ? 410 : 940,
    "Control arms, axles and dampers",
  );
  const springs = batch(
    new T.TubeGeometry(new Spring(), lite ? 32 : 70, 0.011, lite ? 3 : 6),
    lite ? 32 : 72,
    "Coils",
  );
  const casting = new T.Color(0x46494c),
    steel = new T.Color(0x73797b),
    shaft = new T.Color(0xbfc6c8);
  const frameColor = new T.Color(0x35383b),
    paint = new T.Color(0xbf642b);
  const a = new T.Vector3(),
    b = new T.Vector3(),
    v = new T.Vector3(),
    dir = new T.Vector3(),
    size = new T.Vector3();
  const y = new T.Vector3(0, 1, 0),
    turn = new T.Quaternion(),
    m = new T.Matrix4();
  function rod(
    mesh: T.InstancedMesh,
    start: T.Vector3,
    end: T.Vector3,
    r: number,
    colour: T.Color,
  ) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    const length = dir.subVectors(end, start).length();
    if (length < 0.001) return;
    turn.setFromUnitVectors(y, dir.divideScalar(length));
    m.compose(v.lerpVectors(start, end, 0.5), turn, size.set(r, length, r));
    mesh.setMatrixAt(mesh.count, m);
    mesh.setColorAt(mesh.count++, colour);
  }
  const at = (f: Frame, i: number, out: T.Vector3, p: T.Vector3, q: T.Quaternion) =>
    out
      .fromArray(f.net.rest, i * 3)
      .add(v.fromArray(f.offset, i * 3))
      .applyQuaternion(q)
      .add(p);
  const tunnel = new T.Vector3();
  // The structural stations span the entire shell. Put the two visible
  // floor rails inside the wheel houses, following the moving tunnel
  // and sill on each side of a crossmember.
  function railAt(
    f: Frame,
    row: number,
    side: number,
    point: T.Vector3,
    p: T.Vector3,
    q: T.Quaternion,
  ) {
    const i = row * CELL + side;
    at(f, i, point, p, q);
    if (side === 2) return;
    const { track, width } = CARS[f.kind];
    const span = Math.abs(f.net.rest[i * 3]);
    const inset = Math.max(0, 1 - (track - width * 0.5 - 0.095) / span);
    point.lerp(at(f, row * CELL + 2, tunnel, p, q), inset);
  }
  return (state: JoyrideState) => {
    rods.count = springs.count = 0;
    for (const { frame: f, body } of state.takedown?.wrecks ?? []) {
      if (Math.abs(state.car.s - body.s) > (lite ? 36 : 76)) continue;
      const { p, turn: q } = body;
      // Longitudinal floor rails and the transmission tunnel.
      for (let i = 0; i < 6; i++)
        for (const j of [0, 1, 2]) {
          railAt(f, i, j, a, p, q);
          railAt(f, i + 1, j, b, p, q);
          rod(rods, a, b, j === 2 ? 0.086 : 0.043, j === 2 ? steel : frameColor);
        }
      for (const w of f.wheels) {
        at(f, w.pivots[0], a, p, q);
        at(f, w.pivots[1], b, p, q);
        rod(rods, a, b, 0.037, casting);
        if (w.detached) continue;
        for (const index of w.links) {
          if (f.net.broken[index]) continue;
          const link = f.net.beams[index];
          // The radius constraint uses the outboard bearing as a
          // lever against toe. Its physical arm bolts to the lower
          // joint inside the rim, never across the rotating spokes.
          const joint = link.a === w.outer ? w.ball : link.a;
          rod(
            rods,
            at(f, joint, a, p, q),
            at(f, link.b, b, p, q),
            index === w.links[3] ? 0.012 : 0.022,
            steel,
          );
        }
        rod(rods, at(f, w.ball, a, p, q), at(f, w.upper, b, p, q), 0.041, casting);
        // The two bearing points span the tread. The stub axle ends
        // at the hub, behind the alloy centre cap.
        at(f, w.inner, a, p, q);
        at(f, w.outer, b, p, q).lerp(a, 0.51);
        rod(rods, a, b, 0.039, shaft);
        at(f, w.tower, b, p, q);
        rod(rods, a, b, 0.024, shaft);
        a.lerp(b, 0.25);
        rod(rods, a, b, 0.048, paint);
        rod(springs, a, b, 1, steel);
      }
    }
    for (const mesh of [rods, springs]) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
    }
  };
}
