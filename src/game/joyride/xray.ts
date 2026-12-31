import * as T from "three";
import type { Wreck } from "./model";
import { CARS, hubShift, CELL, type Bar, SHELL, SECTORS } from "./structure";
import type { RaceArt } from "./vehicleLights";

/** A replay-only pass in the camera's world coordinates. The player
 * can orbit the subject, freeze it and export exactly this view. */
export function xray(art: RaceArt) {
  const line = art.keep(new T.CylinderGeometry(1, 1, 1, 6));
  const dot = art.keep(new T.SphereGeometry(1, 7, 5));
  function batch(g: T.BufferGeometry, n: number, opacity: number, order: number) {
    const mat = art.keep(
      new T.MeshBasicMaterial({
        transparent: true,
        opacity,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    );
    const m = art.keep(new T.InstancedMesh(g, mat, n));
    m.name = "Frame inspection";
    m.count = 0;
    m.visible = false;
    m.renderOrder = order;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.setColorAt(0, new T.Color());
    art.root.add(m);
    return m;
  }
  const under = batch(line, 640, 0.48, 810);
  const members = batch(line, 640, 0.9, 811);
  const points = batch(dot, 160, 1, 812);
  const dark = new T.Color(0x010720),
    cool = new T.Color(0x45f4ff),
    joint = new T.Color(0xe3ffff);
  const hot = new T.Color(0xff943b),
    broken = new T.Color(0xff3366),
    metal = new T.Color(0xc6ff36);
  const m = new T.Matrix4(),
    v = new T.Vector3(),
    start = new T.Vector3(),
    end = new T.Vector3();
  const dir = new T.Vector3(),
    size = new T.Vector3(),
    q = new T.Quaternion(),
    y = new T.Vector3(0, 1, 0);
  const spin = new T.Quaternion(),
    hub = new T.Vector3();
  const positions = Array.from({ length: 128 }, () => new T.Vector3());
  function mark(at: T.Vector3, colour: T.Color, r = 0.037) {
    if (points.count >= points.instanceMatrix.count) return;
    points.setMatrixAt(points.count, m.makeScale(r, r, r).setPosition(at));
    points.setColorAt(points.count++, colour);
  }
  function segment(a: T.Vector3, b: T.Vector3, colour: T.Color, r = 0.013) {
    if (members.count >= members.instanceMatrix.count) return;
    const length = dir.subVectors(b, a).length();
    if (length < 0.001) return;
    q.setFromUnitVectors(y, dir.multiplyScalar(1 / length));
    v.lerpVectors(a, b, 0.5);
    under.setMatrixAt(under.count, m.compose(v, q, size.set(r + 0.012, length, r + 0.012)));
    under.setColorAt(under.count++, dark);
    members.setMatrixAt(members.count, m.compose(v, q, size.set(r, length, r)));
    members.setColorAt(members.count++, colour);
  }
  const hidden = new Set<number>();
  return (w?: Wreck) => {
    for (const m of [under, members, points]) {
      m.visible = !!w;
      m.count = 0;
    }
    if (!w) return;
    hidden.clear();
    const f = w.frame,
      { net: n } = f;
    const { turn, p } = w.body;
    for (let i = 0; i < n.count; i++)
      positions[i]
        .fromArray(n.rest, 3 * i)
        .add(v.fromArray(f.offset, 3 * i))
        .applyQuaternion(turn)
        .add(p);
    for (const wheel of f.wheels) {
      if (wheel.detached) {
        for (const i of wheel.upright) hidden.add(i);
        for (const i of wheel.pivots) mark(positions[i], broken, 0.065);
        continue;
      }
      segment(
        positions[wheel.tower],
        positions[wheel.inner],
        wheel.strutSet > 0.012 ? hot : metal,
        0.029,
      );
      hubShift(f, wheel, hub).add(
        v.fromArray(n.rest, wheel.inner * 3).lerp(dir.fromArray(n.rest, wheel.outer * 3), 0.5),
      );
      hub.applyQuaternion(turn).add(p);
      spin.setFromEuler(new T.Euler(wheel.angle, wheel.toe, wheel.camber, "YZX")).premultiply(turn);
      const r = CARS[f.kind].radius;
      for (let k = 0; k <= SECTORS; k++) {
        const i = k % SECTORS,
          t = (i * 2 * Math.PI) / SECTORS;
        const radius = r - 0.68 * wheel.radial[i] - wheel.rubber[i];
        end
          .set(wheel.lateral[i] + wheel.shear[i], Math.cos(t) * radius, Math.sin(t) * radius)
          .applyQuaternion(spin)
          .add(hub);
        if (k)
          segment(
            start,
            end,
            wheel.radial[i] > 0.008 || Math.abs(wheel.lateral[i]) > 0.008 ? broken : metal,
            0.016,
          );
        start.copy(end);
      }
    }
    for (let i = 0; i < n.beams.length; i++) {
      const { a, b, part } = n.beams[i] as Bar;
      if (hidden.has(a) || hidden.has(b)) continue;
      // Hide internal shear bracing unless it has yielded. Leave the
      // silhouette, roof pillars, suspension and every failure legible.
      const strain = Math.abs(n.length[i] / n.length0[i] - 1);
      if (
        part === "cross" &&
        Math.floor(a / CELL) !== Math.floor(b / CELL) &&
        !n.broken[i] &&
        strain < 0.06
      )
        continue;
      // Show the wheel bearings and working links. The internal
      // triangulation of a sound casting would hide its joints.
      if ((part === "mount" || part === "axle") && !n.broken[i] && strain < 0.024) continue;
      const suspension = a >= SHELL || b >= SHELL;
      const colour = n.broken[i] ? broken : strain > 0.024 ? hot : suspension ? metal : cool;
      if (n.broken[i]) {
        segment(positions[a], start.lerpVectors(positions[a], positions[b], 0.28), broken, 0.018);
        segment(end.lerpVectors(positions[a], positions[b], 0.72), positions[b], broken, 0.018);
      } else
        segment(
          positions[a],
          positions[b],
          colour,
          part === "rail" || part === "cell" ? 0.019 : 0.011,
        );
    }
    for (let i = 0; i < n.count; i++)
      if (!hidden.has(i))
        mark(positions[i], n.damage[i] > 0.15 ? hot : joint, i >= SHELL ? 0.022 : 0.036);
    for (const m of [under, members, points])
      m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true;
  };
}
