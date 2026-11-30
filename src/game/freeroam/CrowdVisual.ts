import * as THREE from "three";
import { hashString } from "@/lib/freeroam/rng";
import type { Person } from "./types";

/**
 * The instanced crowd: six shared meshes (torso, head, two legs, two arms)
 * and a hair dome, drawn for at most `max` people. Each frame rewrites their
 * matrices; nothing is allocated per person or per frame.
 *
 * Presentation only: it reads what people are doing (their published state
 * word, velocity, health) and draws it, and nothing it does is read back by
 * a simulation. Free Roam and the San Fierro streets both draw with it.
 */

const SKIN = ["#e0b08a", "#c58c66", "#a86f4b", "#8a5a3c", "#f0c9a6"].map((c) => new THREE.Color(c));
const CLOTHES = ["#6b7c8f", "#8a7d63", "#5f7a63", "#a0705a", "#59657a", "#7d6a86", "#8c8c86", "#4f6f78"].map(
  (c) => new THREE.Color(c),
);
const TROUSERS = ["#37404d", "#4b4536", "#2f3a35", "#3d3a44"].map((c) => new THREE.Color(c));
const HAIR = ["#1d1611", "#2f2119", "#4a3020", "#6b4a2b", "#a8834f", "#3a3a3a", "#c9c2b8"].map((c) => new THREE.Color(c));

/** How people in uniform (`kind: "security"`) are dressed. */
export interface UniformPalette {
  vest: string;
  legs: string;
  /** Shirt while hostile. */
  alert: string;
  cap: string;
}

export const SITE_SECURITY: UniformPalette = {
  vest: "#243447",
  legs: "#182231",
  alert: "#7a2129",
  cap: "#141c26",
};

interface Gait {
  phase: number;
}

type Part = "torso" | "head" | "legL" | "legR" | "armL" | "armR" | "hair";

export class CrowdVisual {
  readonly root = new THREE.Group();
  private readonly parts: Record<Part, THREE.InstancedMesh>;
  private readonly dummy = new THREE.Object3D();
  private readonly gait = new Map<string, Gait>();
  private readonly uniform: { vest: THREE.Color; legs: THREE.Color; alert: THREE.Color; cap: THREE.Color };
  private readonly disposables: { dispose(): void }[] = [];
  private time = 0;
  private count = 0;

  constructor(
    readonly max = 96,
    uniform: UniformPalette = SITE_SECURITY,
  ) {
    this.root.name = "crowd";
    this.uniform = {
      vest: new THREE.Color(uniform.vest),
      legs: new THREE.Color(uniform.legs),
      alert: new THREE.Color(uniform.alert),
      cap: new THREE.Color(uniform.cap),
    };
    const skin = new THREE.MeshLambertMaterial();
    const cloth = new THREE.MeshLambertMaterial();
    this.disposables.push(skin, cloth);
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, max);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      this.disposables.push(geometry);
      this.root.add(mesh);
      return mesh;
    };
    this.parts = {
      torso: make(new THREE.CapsuleGeometry(0.17, 0.42, 3, 8), cloth),
      head: make(new THREE.SphereGeometry(0.115, 10, 8), skin),
      legL: make(new THREE.CapsuleGeometry(0.08, 0.58, 3, 6), cloth),
      legR: make(new THREE.CapsuleGeometry(0.08, 0.58, 3, 6), cloth),
      armL: make(new THREE.CapsuleGeometry(0.055, 0.44, 3, 6), cloth),
      armR: make(new THREE.CapsuleGeometry(0.055, 0.44, 3, 6), cloth),
      // Hair for the crowd, a cap for people in uniform: a dome over the crown.
      hair: make(new THREE.SphereGeometry(0.122, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), skin),
    };
    this.dummy.rotation.order = "YXZ";
  }

  /** Forget everyone's walk cycle (a new scenario). */
  clear(): void {
    this.gait.clear();
  }

  /** Start a frame. */
  begin(dt: number): void {
    this.time += dt;
    this.count = 0;
  }

  /** Draw one person this frame. False when the crowd is full. */
  add(p: Person, dt: number): boolean {
    if (this.count >= this.max) return false;
    this.drawPerson(p, this.count++, dt);
    return true;
  }

  /** Finish the frame: everyone added is shown, nobody else. */
  end(): void {
    this.dummy.scale.set(1, 1, 1);
    for (const m of Object.values(this.parts)) {
      m.count = this.count;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  private setPart(mesh: THREE.InstancedMesh, i: number, color: THREE.Color): void {
    this.dummy.updateMatrix();
    mesh.setMatrixAt(i, this.dummy.matrix);
    mesh.setColorAt(i, color);
  }

  private drawPerson(p: Person, i: number, dt: number): void {
    const { torso, head, legL, legR, armL, armR, hair } = this.parts;
    const d = this.dummy;
    const h = hashString(p.id);
    const guard = p.kind === "security";
    let gait = this.gait.get(p.id);
    if (!gait) {
      gait = { phase: (h % 628) / 100 };
      this.gait.set(p.id, gait);
    }
    // What they are doing, as anyone watching would read it (the state word the world publishes).
    const state = p.state;
    const fleeing = state === "running away";
    const alarmed = state === "alarmed";
    const standing = state === "standing" || state === "on watch";
    const speed = Math.hypot(p.vx, p.vz);
    gait.phase += dt * speed * (fleeing ? 2.9 : 2.6);
    const swing = Math.min(fleeing ? 1.05 : 0.75, speed * (fleeing ? 0.27 : 0.24)) * Math.sin(gait.phase);
    const bob = Math.abs(Math.cos(gait.phase)) * (fleeing ? 0.05 : 0.03) * Math.min(1, speed);
    const lean = fleeing ? 0.3 : alarmed ? -0.08 : Math.min(0.25, speed * 0.04);
    // A little life in anyone standing still: weight shifting from foot to foot.
    const sway = standing || alarmed ? Math.sin(this.time * 0.9 + (h % 97)) * 0.035 : 0;
    // Not everyone is the same size.
    const tall = 0.96 + ((h >>> 9) % 9) * 0.01;
    const cs = Math.cos(p.yaw);
    const sn = Math.sin(p.yaw);
    // Local → world (forward +Z, the person's left +X, yaw 0 = +Z).
    const at = (lx: number, ly: number, lz: number) => {
      d.position.set(p.x + lx * cs + lz * sn, p.y + ly * tall + bob, p.z - lx * sn + lz * cs);
    };
    const u = this.uniform;
    const skin = SKIN[h % SKIN.length];
    const shirt = guard ? (p.hostile ? u.alert : u.vest) : CLOTHES[(h >>> 3) % CLOTHES.length];
    const legs = guard ? u.legs : TROUSERS[(h >>> 6) % TROUSERS.length];
    const top = guard ? u.cap : HAIR[(h >>> 12) % HAIR.length];
    d.scale.set(1, tall, 1);

    if (p.down || !p.alive) {
      // On the ground, on their back, head where they were facing.
      d.rotation.set(-Math.PI / 2, p.yaw, 0);
      at(0, 0.2, 0.5);
      this.setPart(torso, i, shirt);
      at(0, 0.2, 1.08);
      d.rotation.set(0, p.yaw, 0);
      this.setPart(head, i, skin);
      d.rotation.set(-Math.PI / 2, p.yaw, 0);
      at(0, 0.2, 1.13);
      this.setPart(hair, i, top);
      at(0.09, 0.14, -0.3);
      this.setPart(legL, i, legs);
      at(-0.09, 0.14, -0.3);
      this.setPart(legR, i, legs);
      at(0.28, 0.14, 0.45);
      this.setPart(armL, i, shirt);
      at(-0.28, 0.14, 0.45);
      this.setPart(armR, i, shirt);
      return;
    }

    d.rotation.set(-lean, p.yaw, sway);
    at(0, 1.28, lean * 0.4);
    this.setPart(torso, i, shirt);
    d.rotation.set(0, p.yaw, sway * 0.5);
    at(sway * 0.4, 1.7, lean * 0.7);
    this.setPart(head, i, skin);
    d.rotation.set(guard ? -0.12 : 0, p.yaw, sway * 0.5);
    at(sway * 0.4, 1.735, lean * 0.7 + (guard ? 0.012 : -0.008));
    this.setPart(hair, i, top);
    for (const [mesh, side, s] of [
      [legL, 1, swing],
      [legR, -1, -swing],
    ] as const) {
      d.rotation.set(-s, p.yaw, 0);
      at(0.09 * side, 0.92 - 0.37 * Math.cos(s), 0.37 * Math.sin(s));
      this.setPart(mesh, i, legs);
    }
    // Arms: how a body holds them says what is going on.
    const style = h % 4;
    for (const [mesh, side, s] of [
      [armL, 1, -swing],
      [armR, -1, swing],
    ] as const) {
      let pitch = s * 0.9;
      let splay = 0.06;
      if (guard && p.hostile && state !== "running to arrest") {
        // The sidearm up in front, both hands on it.
        pitch = 1.35;
        splay = -0.12;
      } else if (alarmed) {
        // Hands up.
        pitch = 2.65;
        splay = 0.32;
      } else if (fleeing && style === 0) {
        // Running with their hands over their head.
        pitch = 2.85 + s * 0.12;
        splay = 0.5;
      } else if (fleeing || state === "running to arrest") {
        // Pumping hard.
        pitch = s * 1.25;
      } else if (guard && standing) {
        // At ease: hands behind the back.
        pitch = -0.42;
        splay = -0.1;
      } else if (standing && style === 1) {
        // Arms folded.
        pitch = 1.25;
        splay = -0.62;
      }
      // Hung from the shoulder: splayed out to the side, then swung forward or up.
      const phi = splay * side;
      d.rotation.set(-pitch, p.yaw, phi);
      at(
        0.23 * side + 0.26 * Math.sin(phi),
        1.5 - 0.26 * Math.cos(phi) * Math.cos(pitch),
        0.26 * Math.cos(phi) * Math.sin(pitch),
      );
      this.setPart(mesh, i, shirt);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    for (const m of Object.values(this.parts)) m.dispose();
    this.root.removeFromParent();
  }
}
