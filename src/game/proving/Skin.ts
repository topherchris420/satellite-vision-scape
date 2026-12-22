import * as T from "three";
import type { VehicleVisual } from "../vehicles/VehicleVisual";
import type { Car, Fragment } from "./Simulation";
import { wheels, type Part, type Structure } from "./Structure";

// Bind each vertex to the nearest two transverse sections. Interpolating
// around the rail, waist and roof keeps adjacent material seams together.
export function warp(geometry: T.BufferGeometry, body: Structure) {
  const pos = geometry.getAttribute("position");
  const base = pos.array.slice();
  const rows = [0, 4, 8, 14, 20, 24];
  const nodes = body.nodes;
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
  // Read node displacements once per refresh, not eight times per vertex.
  // Float64 preserves the original JS arithmetic and the accumulation order.
  const dx = new Float64Array(nodes.length),
    dy = new Float64Array(nodes.length),
    dz = new Float64Array(nodes.length);
  return () => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      dx[i] = n.x - n.ox;
      dy[i] = n.y - n.oy;
      dz[i] = n.z - n.oz;
    }
    for (let i = 0; i < pos.count; i++) {
      let x = base[i * 3],
        y = base[i * 3 + 1],
        z = base[i * 3 + 2];
      for (let j = i * 8; j < i * 8 + 8; j++) {
        const index = indices[j],
          w = weights[j];
        x += w * dx[index];
        y += w * dy[index];
        z += w * dz[index];
      }
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  };
}
export class Skin {
  private revision = 0;
  private readonly updateMesh: (() => void)[] = [];
  private readonly parts: Record<Part, T.Group>;
  private readonly debris = new Map<Fragment, T.Group>();
  private readonly box = new T.BoxGeometry();
  private readonly metal = new T.MeshStandardMaterial({ color: "#9ba5ac" });
  private readonly shadow = new T.Mesh(
    new T.PlaneGeometry(3.4, 6.8),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.81,
      depthWrite: false,
      color: 0x100a08,
    }),
  );
  private readonly bars: T.Mesh<T.BoxGeometry, T.MeshBasicMaterial>[] = [];
  private readonly lines = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }),
  );
  private readonly points = new T.Points(
    this.lines.geometry,
    new T.PointsMaterial({ color: 0xffffff, size: 0.055, depthTest: false, transparent: true }),
  );
  constructor(
    readonly car: Car,
    private readonly parent: T.Scene,
  ) {
    const v = (car.car.visual as VehicleVisual);
    const [fl, fr, rl, rr] = v.wheels;
    this.parts = {
      ...v.panels,
      left: v.doors[0],
      right: v.doors[1],
      fl: fl.mount,
      fr: fr.mount,
      rl: rl.mount,
      rr: rr.mount,
    };
    const size = car.body.beams.length * 6;
    this.lines.geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(size), 3));
    this.lines.geometry.setAttribute("color", new T.BufferAttribute(new Float32Array(size), 3));
    this.lines.renderOrder = 20;
    this.points.renderOrder = 21;
    this.lines.frustumCulled = this.points.frustumCulled = false;
    this.lines.visible = this.points.visible = false;
    v.root.add(this.lines, this.points);
    this.shadow.rotation.order = "YXZ";
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.material.map = car.materials!.glowTexture;
    this.shadow.scale.set(1.55, 1.5, 1);
    if (car.patrol) {
      for (const side of [-1, 1]) {
        const bar = new T.Mesh(
          this.box,
          new T.MeshBasicMaterial({ color: side > 0 ? 0xff1828 : 0x1955ff }),
        );
        bar.scale.set(0.58, 0.17, 0.36);
        bar.position.set(0.32 * side, 2.11, 0);
        this.bars.push(bar);
        v.root.add(bar);
        const flare = new T.Sprite(
          new T.SpriteMaterial({
            map: car.materials!.glowTexture,
            color: bar.material.color,
            blending: T.AdditiveBlending,
            depthWrite: false,
          }),
        );
        flare.scale.set(4, 12, 4);
        bar.add(flare);
      }
    }
    parent.add(v.root, this.shadow);
  }
  private diagram() {
    const g = this.lines.geometry,
      pos = g.getAttribute("position"),
      color = g.getAttribute("color");
    let i = 0;
    for (const b of this.car.body.beams) {
      const tint = b.broken
        ? [1, 0.03, 0.03]
        : b.yielded
          ? [1, 0.53, 0.01]
          : b.role === "mount"
            ? [0.46, 0.45, 1]
            : [0, 1, 0.77];
      for (const n of [b.a, b.b]) {
        pos.setXYZ(i, n.x, n.y, n.z);
        color.setXYZ(i++, tint[0], tint[1], tint[2]);
      }
    }
    pos.needsUpdate = color.needsUpdate = true;
  }
  update(inspect: boolean, time: number) {
    const car = this.car,
      v = (car.car.visual as VehicleVisual),
      r = car.p.render;
    const g = car.run.course.heightAt(r.x, r.z);
    this.shadow.position.set(r.x, g + 0.049, r.z);
    this.shadow.rotation.y = r.yaw;
    this.shadow.material.opacity = 0.91 / Math.max(1, r.y - g + 1);
    this.shadow.visible = v.root.visible;
    for (let i = 0; i < this.bars.length; i++) {
      const on = Math.floor(time * 6) % 2 === i;
      this.bars[i].children[0].visible = on;
      this.bars[i].material.color.setHex(on ? (i ? 0xff2233 : 0x235fff) : 0x32343e);
    }
    if (inspect) this.diagram();
    this.lines.visible = this.points.visible = inspect;
    if (
      car.body.revision !== this.revision &&
      (this.revision || car.body.yielded || car.body.broken)
    ) {
      if (!this.revision) {
        for (const o of [
          ...v.root.children,
          ...v.panels.nose.children,
          ...v.panels.hood.children,
          ...v.panels.tail.children,
        ])
          if (o instanceof T.Mesh && o.geometry !== this.box)
            this.updateMesh.push(warp(o.geometry, car.body));
      }
      this.revision = car.body.revision;
      for (const refresh of this.updateMesh) refresh();
      for (const part of car.body.released) this.parts[part].visible = false;
      for (const [i, side] of (["left", "right"] as const).entries()) {
        const n = car.body.mounts.get(side)!.node;
        v.doors[i].position.set((i ? -0.955 : 0.955) + n.x - n.ox, n.y - n.oy, 0.93 + n.z - n.oz);
      }
    }
    for (let i = 0; i < 4; i++) {
      const damage = car.body.damage.wheels[i];
      const w = v.wheels[i];
      w.mount.scale.y = damage > 0.6 ? 0.76 : 1;
      w.mount.position.y -= car.p.dynamics!.sag[i];
      w.mount.rotation.z = damage * (0.15 + 0.12 * Math.sin(car.p.wheelSpin[i]));
    }
    for (const [f, obj] of this.debris)
      if (!car.fragments.includes(f)) {
        obj.removeFromParent();
        this.debris.delete(f);
      }
    for (const f of car.fragments) {
      let obj = this.debris.get(f);
      if (!obj) {
        obj = new T.Group();
        if (f.part === "pole" || f.part === "steel") {
          const mesh = new T.Mesh(this.box, this.metal);
          if (f.part === "pole") {
            mesh.scale.set(0.21, 6.4, 0.21);
            mesh.position.y = 3.2;
          } else mesh.scale.set(0.24, 0.42, 6);
          obj.add(mesh);
        } else {
          const loose = this.parts[f.part].clone(),
            n = car.body.mounts.get(f.part)!.node;
          loose.visible = true;
          if (wheels.includes(f.part)) loose.position.setScalar(0);
          else loose.position.sub(new T.Vector3(n.ox, n.oy, n.oz));
          obj.add(loose);
        }
        this.parent.add(obj);
        this.debris.set(f, obj);
      }
      obj.position.set(f.x, f.y, f.z);
      obj.rotation.set(f.spin, f.yaw, 0, "YXZ");
    }
  }
  dispose() {
    this.lines.removeFromParent();
    this.points.removeFromParent();
    this.lines.geometry.dispose();
    this.lines.material.dispose();
    this.points.material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.shadow.removeFromParent();
    for (const bar of this.bars) {
      bar.removeFromParent();
      bar.material.dispose();
      (bar.children[0] as T.Sprite).material.dispose();
    }
    for (const obj of this.debris.values()) obj.removeFromParent();
    this.metal.dispose();
    this.box.dispose();
  }
}
