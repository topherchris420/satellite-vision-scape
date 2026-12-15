import { clamp } from "../core/math";
import { CollisionWorld } from "../world/CollisionWorld";
import { CollisionLayer, createBox, type Collider } from "../world/colliders";
import { GroundQuery, type GroundSample } from "../world/GroundQuery";
import coast from "./coast.json";

export const SECTIONS = coast.map(([x, y, z], i) => {
  const [bx, by, bz] = coast[(i + 1) % coast.length];
  const length = Math.hypot(bx - x, bz - z);
  return {
    x,
    y,
    z,
    length,
    sin: (bx - x) / length,
    cos: (bz - z) / length,
    slope: (by - y) / length,
    yaw: Math.atan2(bx - x, bz - z),
  };
});
export const STEP = 6;
export const LAP = SECTIONS.length * STEP;
export function point(s: number, lane = 0) {
  const index = (((s / STEP) % SECTIONS.length) + SECTIONS.length) % SECTIONS.length;
  const r = SECTIONS[Math.floor(index)];
  const along = (index % 1) * r.length;
  return {
    x: r.x + r.sin * along + r.cos * lane,
    z: r.z + r.cos * along - r.sin * lane,
    y: r.y + along * r.slope,
    yaw: r.yaw,
  };
}

export type ObstacleKind = "steel" | "pole" | "tyres" | "rock" | "concrete";
export class Obstacle {
  readonly collider: Collider;
  constructor(
    readonly kind: ObstacleKind,
    readonly x: number,
    readonly y: number,
    readonly z: number,
    readonly w: number,
    readonly h: number,
    readonly d: number,
    readonly yaw: number,
  ) {
    this.collider = createBox({
      x,
      z,
      hx: w / 2,
      hz: d / 2,
      rot: yaw,
      y0: y - 0.25,
      y1: y + h,
      layer: kind === "pole" ? CollisionLayer.Prop : CollisionLayer.Structure,
      owner: this,
    });
  }
  get threshold() {
    return this.kind === "pole" ? 6 : this.kind === "steel" ? 10 : Infinity;
  }
}

export const exercises = {
  coast: { name: "Free Roam", x: -1.85, z: 0, tip: "Follow the yellow line around the headland." },
  trial: { name: "Time Trial", x: -1.85, z: 0, tip: "Complete one lap. Stay on the road." },
  traffic: {
    name: "Traffic Highway",
    x: -1.85,
    z: 0,
    tip: "Share the coast road with local traffic.",
  },
  pursuit: {
    name: "Police Chase",
    x: -1.85,
    z: 0,
    tip: "Two patrols are closing in. Watch your rear corners.",
  },
  wall: {
    name: "Crash Wall",
    x: -24,
    z: -42,
    tip: "Accelerate straight into the wall. B slows time.",
  },
  offset: {
    name: "Offset Impact",
    x: -36,
    z: -42,
    tip: "Hit the striped edge to test the left rail.",
  },
  jump: { name: "Ramp Run", x: -49, z: -42, tip: "Hold the throttle over the bumps and ramp." },
  pad: { name: "Skidpad", x: -77, z: 23, tip: "Turn and hold the handbrake to break traction." },
  breach: { name: "Breakaway Lane", x: -61, z: 99, tip: "Drive through the lamp and steel rail." },
} as const;
export type Mode = keyof typeof exercises;
export const RAMPS = [
  { x: -49, z: 18, length: 2, h: 0.1 },
  { x: -49, z: 28, length: 2, h: 0.1 },
  { x: -49, z: 61, length: 13, h: 2.4 },
];
export function rampY(d: number, r: (typeof RAMPS)[number]) {
  return r.length === 2 ? r.h * Math.sin((Math.PI * d) / r.length) : r.h * (d / r.length) ** 1.55;
}
export function apron(x: number, z: number) {
  return x <= -4 && x >= -115 && z >= -67 && z <= 217;
}

// Projection onto the same Godot polyline used to build the road ribbons.
// Each 32 m cell indexes a roadside band, with a full search only far off track.
const cells = new Map<number, number[]>();
const key = (i: number, j: number) => i * 1024 + j;
SECTIONS.forEach((r, index) => {
  const i = Math.floor(r.x / 32),
    j = Math.floor(r.z / 32);
  for (let a = i - 1; a <= i + 1; a++)
    for (let b = j - 1; b <= j + 1; b++) {
      const id = key(a, b);
      if (!cells.has(id)) cells.set(id, []);
      cells.get(id)!.push(index);
    }
});
const all = SECTIONS.map((_, i) => i);
export function projection() {
  return { s: 0, lane: 0, height: 0, yaw: 0 };
}
export function locate(x: number, z: number, out = projection()) {
  let best = Infinity;
  const near = cells.get(key(Math.floor(x / 32), Math.floor(z / 32))) ?? all;
  for (let k = 0; k < near.length; k++) {
    const i = near[k],
      r = SECTIONS[i],
      dx = x - r.x,
      dz = z - r.z;
    const t = clamp(dx * r.sin + dz * r.cos, 0, r.length);
    const d = (dx - t * r.sin) ** 2 + (dz - t * r.cos) ** 2;
    if (d >= best) continue;
    best = d;
    out.s = (i + t / r.length) * STEP;
    out.lane = dx * r.cos - dz * r.sin;
    out.height = r.y + t * r.slope;
    out.yaw = r.yaw;
  }
  return out;
}

export class Course extends GroundQuery {
  readonly world = new CollisionWorld();
  readonly props: Obstacle[] = [];
  private readonly road = projection();
  constructor() {
    super();
    const put = (o: Obstacle) => {
      this.props.push(o);
      this.world.addStatic(o.collider);
    };
    SECTIONS.forEach((r, i) => {
      for (const side of [-1, 1]) {
        const p = point(i * STEP + 3, side * 5.55);
        if (side === -1 && p.z > -63 && p.z < 214 && Math.abs(p.x) < 12) continue;
        put(new Obstacle("steel", p.x, p.y, p.z, 0.23, 0.92, 6.08, p.yaw));
        if (i % 8 === 2) {
          const q = point(i * STEP + 3, side * 6.35);
          put(new Obstacle("pole", q.x, q.y, q.z, 0.27, 6.4, 0.27, q.yaw));
        }
        if (side < 0 && i > 62 && i % 28 < 19) {
          const q = point(i * STEP + 3, -10);
          put(new Obstacle("rock", q.x, q.y, q.z, 4, 5 + (i % 5), 6.4, q.yaw));
        }
      }
    });
    put(new Obstacle("concrete", -24, 0, 93, 9, 2.8, 1.6, 0));
    put(new Obstacle("concrete", -33.2, 0, 93, 5, 2.4, 1.6, 0));
    put(new Obstacle("tyres", -49, 0, 180, 12, 1.5, 1.4, 0));
    put(new Obstacle("pole", -61, 0, 138, 0.3, 6.4, 0.3, 0));
    put(new Obstacle("steel", -61, 0, 167, 0.25, 0.92, 6, Math.PI / 2));
    for (const x of [-16, -42, -56])
      for (const z of [-17, 42, 98, 179]) put(new Obstacle("pole", x, 0, z, 0.27, 6.4, 0.27, 0));
    for (const z of [-66, 216]) put(new Obstacle("concrete", -62, 0, z, 106, 1, 0.6, 0));
    put(new Obstacle("concrete", -114, 0, 75, 0.6, 1, 282, 0));
    put(new Obstacle("concrete", -93, 0, 165, 29, 6, 14, 0));
    for (const z of [105, 272])
      for (const x of [-7, 7]) put(new Obstacle("concrete", x, 0, z, 2, 36, 3, 0));
  }
  override heightAt(x: number, z: number) {
    if (apron(x, z)) {
      for (const r of RAMPS)
        if (Math.abs(x - r.x) <= 3.5 && z >= r.z && z < r.z + r.length) return rampY(z - r.z, r);
      return 0;
    }
    const r = locate(x, z, this.road);
    return r.height - Math.max(0, Math.abs(r.lane) - 8) * 0.75;
  }
  override sample(x: number, z: number, out: GroundSample) {
    out.height = this.heightAt(x, z);
    out.kind = apron(x, z) ? "concrete" : Math.abs(this.road.lane) < 4.25 ? "asphalt" : "gravel";
    out.nx = out.nz = 0;
    out.ny = 1;
    return out;
  }
}
