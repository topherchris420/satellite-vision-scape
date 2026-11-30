import * as THREE from "three";
import { hashString } from "@/lib/freeroam/rng";
import { CrowdVisual, type UniformPalette } from "../freeroam/CrowdVisual";
import type { CityLife } from "./CityLife";
import { PICKUPS, PLACES, RECEIPTS, RESPRAY, CROSS_ALLEYS, type PickupKind } from "./streets";
import { CONTACTS, type Strand } from "./CityMissions";
import type { Person } from "../freeroam/types";

/**
 * What San Fierro's street life looks like: the crowd and the police on
 * foot, pickups and hidden receipts, the respray bay, the Morning Rounds
 * drop beacon and the sign over Dawn Bread's van.
 *
 * Presentation only. It reads `CityLife` every frame and changes nothing in
 * it, so the street plays the same with or without it.
 */

const POLICE: UniformPalette = { vest: "#2a4a78", legs: "#151a22", alert: "#2a4a78", cap: "#10141b" };
const DRAW_RADIUS = 140;
/** Vehicles farther than this are not drawn: the dusk haze has all but swallowed them. */
const VEHICLE_RADIUS = 190;
/** Beyond this a vehicle is drawn as a painted silhouette (two instanced boxes), not its full model. */
const VEHICLE_DETAIL = 70;
const MAX_FAR = 48;
const PICKUP_COLOR: Record<PickupKind, string> = {
  health: "#3ddc84",
  armour: "#4aa3ff",
  cash: "#9be15d",
  ammo: "#e0b04a",
};

function label(text: string, sub: string, color: string): { sprite: THREE.Sprite; dispose: () => void } {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(14, 16, 18, 0.82)";
  ctx.beginPath();
  ctx.roundRect(8, 8, 496, 112, 18);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = "900 46px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(text, 256, 62);
  ctx.fillStyle = "#f4eee0";
  ctx.font = "600 28px sans-serif";
  ctx.fillText(sub, 256, 102);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map, depthWrite: false, fog: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(4.6, 1.15, 1);
  return {
    sprite,
    dispose: () => {
      map.dispose();
      material.dispose();
    },
  };
}

export class CityLifeVisuals {
  readonly root = new THREE.Group();
  private readonly crowd = new CrowdVisual(72, POLICE);
  private readonly pickups: { id: string; group: THREE.Group; phase: number }[] = [];
  private readonly receipts: { id: string; group: THREE.Group; phase: number }[] = [];
  private readonly beacon = new THREE.Group();
  private readonly beaconColumn: THREE.Mesh;
  private readonly beaconRing: THREE.Mesh;
  private readonly roundsSign: THREE.Sprite;
  /** Street-job contacts: a ring and their initial, while they have work, and the person waiting there. */
  private readonly contacts: { strand: Strand; group: THREE.Group; person: Person | null }[] = [];
  /** A job's parts to collect, its photo spot, and an arrow over the car it is about. */
  private readonly parts: THREE.Mesh[] = [];
  private readonly photoRing: THREE.Mesh;
  private readonly targetArrow: THREE.Mesh;
  private readonly arrowMaterial: THREE.MeshBasicMaterial;
  /** Sensor masts to ram flat, a ring to hold, and red arrows over the cars sent after an escort. */
  private readonly masts: THREE.Group[] = [];
  private readonly guardRing: THREE.Mesh;
  private readonly raiderArrows: THREE.Mesh[] = [];
  private readonly farBody: THREE.InstancedMesh;
  private readonly farCab: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly paint = new Map<string, THREE.Color>();
  private readonly disposers: (() => void)[] = [];
  private time = 0;

  constructor(private readonly life: CityLife) {
    this.root.name = "city-life";
    this.root.add(this.crowd.root);
    const track = <T extends { dispose(): void }>(x: T) => {
      this.disposers.push(() => x.dispose());
      return x;
    };
    const glow = (color: string) =>
      track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false, fog: false }));
    const ringGeometry = track(new THREE.RingGeometry(0.55, 0.72, 32).rotateX(-Math.PI / 2));
    // Pickups: a shape for each kind, floating and turning.
    const shapes: Record<PickupKind, () => THREE.Object3D> = {
      health: () => {
        const g = new THREE.Group();
        const m = glow(PICKUP_COLOR.health);
        g.add(new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.2, 0.2)), m));
        g.add(new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 0.62, 0.2)), m));
        return g;
      },
      armour: () => {
        const g = new THREE.Group();
        const body = new THREE.Mesh(track(new THREE.CylinderGeometry(0.34, 0.26, 0.58, 6)), glow(PICKUP_COLOR.armour));
        body.scale.z = 0.45;
        g.add(body);
        return g;
      },
      cash: () => {
        const g = new THREE.Group();
        const m = glow(PICKUP_COLOR.cash);
        for (let i = 0; i < 3; i++) {
          const bill = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.07, 0.3)), m);
          bill.position.y = i * 0.09 - 0.09;
          bill.rotation.y = i * 0.25;
          g.add(bill);
        }
        return g;
      },
      ammo: () => {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(track(new THREE.BoxGeometry(0.5, 0.32, 0.32)), glow(PICKUP_COLOR.ammo)));
        return g;
      },
    };
    for (const k of PICKUPS) {
      const group = new THREE.Group();
      group.position.set(k.x, 0, k.z);
      const item = shapes[k.kind]();
      item.position.y = 0.9;
      group.add(item);
      const ring = new THREE.Mesh(ringGeometry, glow(PICKUP_COLOR[k.kind]));
      ring.position.y = 0.05;
      group.add(ring);
      this.root.add(group);
      this.pickups.push({ id: k.id, group, phase: (hashString(k.id) % 628) / 100 });
    }
    // Receipts: a slip of paper, turning over a faint gold ring.
    const slip = track(new THREE.BoxGeometry(0.34, 0.02, 0.5));
    const paper = track(new THREE.MeshBasicMaterial({ color: "#fff7e2", toneMapped: false, fog: false }));
    const gold = glow("#ffcf5a");
    for (const r of RECEIPTS) {
      const group = new THREE.Group();
      group.position.set(r.x, 0, r.z);
      const s = new THREE.Mesh(slip, paper);
      s.position.y = 0.75;
      s.rotation.x = 0.9;
      group.add(s);
      const ring = new THREE.Mesh(ringGeometry, gold);
      ring.position.y = 0.04;
      ring.scale.setScalar(0.7);
      group.add(ring);
      this.root.add(group);
      this.receipts.push({ id: r.id, group, phase: (hashString(r.id) % 628) / 100 });
    }
    // The respray bay: a gantry across the cross alley, a sign to the avenue, a marked floor.
    const bay = new THREE.Group();
    const steel = track(new THREE.MeshStandardMaterial({ color: "#3d4248", roughness: 0.6 }));
    const z0 = CROSS_ALLEYS[5] - 3.35,
      z1 = CROSS_ALLEYS[5] + 3.35;
    for (const x of [15.2, 26.8])
      for (const z of [z0, z1]) {
        const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 4.4, 0.3)), steel);
        post.position.set(x, 2.2, z);
        bay.add(post);
      }
    for (const x of [15.2, 26.8]) {
      const beam = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 0.5, z1 - z0 + 0.3)), steel);
      beam.position.set(x, 4.35, (z0 + z1) / 2);
      bay.add(beam);
    }
    const roof = new THREE.Mesh(
      track(new THREE.BoxGeometry(11.9, 0.25, z1 - z0 + 0.6)),
      track(new THREE.MeshStandardMaterial({ color: "#c2452d", roughness: 0.8 })),
    );
    roof.position.set(21, 4.7, (z0 + z1) / 2);
    bay.add(roof);
    const floor = new THREE.Mesh(
      track(new THREE.RingGeometry(RESPRAY.radius - 0.35, RESPRAY.radius, 40).rotateX(-Math.PI / 2)),
      glow("#ff5fa2"),
    );
    floor.position.set(RESPRAY.x, 0.05, RESPRAY.z);
    bay.add(floor);
    const sign = label("QUICK COAT", "RESPRAY · $100", "#ff7aa8");
    this.disposers.push(sign.dispose);
    sign.sprite.position.set(14.6, 5.6, RESPRAY.z);
    bay.add(sign.sprite);
    this.root.add(bay);
    // The outfitters' door: a ring on the sidewalk, where the counter is.
    const door = new THREE.Mesh(
      track(new THREE.RingGeometry(1.1, 1.35, 36).rotateX(-Math.PI / 2)),
      glow("#e9e3d0"),
    );
    door.position.set(PLACES.shop.x, 0.06, PLACES.shop.z);
    this.root.add(door);
    // Morning Rounds: the drop beacon and the sign over Dawn Bread's van.
    const column = track(new THREE.CylinderGeometry(1, 1, 1, 32, 1, true));
    const ring = track(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2));
    const beam = track(
      new THREE.MeshBasicMaterial({
        color: "#ffd25e",
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    this.beaconColumn = new THREE.Mesh(column, beam);
    this.beaconRing = new THREE.Mesh(ring, glow("#ffe08a"));
    this.beacon.add(this.beaconColumn, this.beaconRing);
    this.beacon.visible = false;
    this.root.add(this.beacon);
    const rounds = label("MORNING ROUNDS", "Get in · press R", "#ffcf5a");
    this.disposers.push(rounds.dispose);
    this.roundsSign = rounds.sprite;
    this.roundsSign.visible = false;
    this.root.add(this.roundsSign);
    // Contacts: a coloured ring on the sidewalk and a floating disc with their initial.
    for (const strand of Object.keys(CONTACTS) as Strand[]) {
      const c = CONTACTS[strand];
      const group = new THREE.Group();
      group.position.set(c.x, 0, c.z);
      const ring = new THREE.Mesh(track(new THREE.RingGeometry(1.25, 1.6, 40).rotateX(-Math.PI / 2)), glow(c.color));
      ring.position.y = 0.07;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(64, 64, 58, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = "#141414";
      ctx.stroke();
      ctx.fillStyle = "#141414";
      ctx.font = "900 76px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.letter, 64, 70);
      const map = track(new THREE.CanvasTexture(canvas));
      map.colorSpace = THREE.SRGBColorSpace;
      const disc = new THREE.Sprite(track(new THREE.SpriteMaterial({ map, depthWrite: false, fog: false })));
      disc.scale.set(1.1, 1.1, 1);
      disc.position.y = 2.9;
      group.add(ring, disc);
      group.visible = false;
      this.root.add(group);
      // Ines waits at the lab already; the R.A.I.N. spot is her dispatch board.
      const person: Person | null =
        strand === "rain"
          ? null
          : {
              id: `contact-${strand}`,
              kind: "pedestrian",
              label: c.name,
              x: c.x,
              y: 0,
              z: c.z,
              vx: 0,
              vz: 0,
              // Facing the nearest avenue.
              yaw: (Math.sign([-72.5, 0, 72.5].reduce((best, ax) => (Math.abs(ax - c.x) < Math.abs(best - c.x) ? ax : best)) - c.x) * Math.PI) / 2,
              health: 100,
              maxHealth: 100,
              active: true,
              alive: true,
              down: false,
              hostile: false,
              radius: 0.33,
              height: 1.78,
              state: "standing",
              damage: () => undefined,
            };
      this.contacts.push({ strand, group, person });
    }
    const partGeometry = track(new THREE.OctahedronGeometry(0.42));
    const partMaterial = glow("#c79bff");
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(partGeometry, partMaterial);
      m.visible = false;
      this.root.add(m);
      this.parts.push(m);
    }
    this.photoRing = new THREE.Mesh(track(new THREE.RingGeometry(0.9, 1.15, 32).rotateX(-Math.PI / 2)), glow("#7fe0ff"));
    this.photoRing.visible = false;
    this.root.add(this.photoRing);
    this.arrowMaterial = glow("#ff5a4a");
    this.targetArrow = new THREE.Mesh(track(new THREE.ConeGeometry(0.55, 1.1, 4).rotateX(Math.PI)), this.arrowMaterial);
    this.targetArrow.visible = false;
    this.root.add(this.targetArrow);
    const poleGeometry = track(new THREE.CylinderGeometry(0.2, 0.26, 5.6, 10).translate(0, 2.8, 0));
    const headGeometry = track(new THREE.BoxGeometry(1.1, 0.7, 1.1).translate(0, 5.9, 0));
    const lampGeometry = track(new THREE.SphereGeometry(0.3, 12, 10).translate(0, 6.5, 0));
    const baseGeometry = track(new THREE.RingGeometry(1.3, 1.7, 36).rotateX(-Math.PI / 2).translate(0, 0.07, 0));
    const poleMaterial = track(new THREE.MeshLambertMaterial({ color: "#8d9399" }));
    const headMaterial = track(new THREE.MeshLambertMaterial({ color: "#2b2f33" }));
    const lampMaterial = glow("#ff3b30");
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      g.add(
        new THREE.Mesh(poleGeometry, poleMaterial),
        new THREE.Mesh(headGeometry, headMaterial),
        new THREE.Mesh(lampGeometry, lampMaterial),
        new THREE.Mesh(baseGeometry, lampMaterial),
      );
      g.visible = false;
      this.root.add(g);
      this.masts.push(g);
    }
    this.guardRing = new THREE.Mesh(track(new THREE.RingGeometry(0.965, 1, 72).rotateX(-Math.PI / 2)), glow("#ffb347"));
    this.guardRing.visible = false;
    this.root.add(this.guardRing);
    const raiderMaterial = glow("#ff5a4a");
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(this.targetArrow.geometry, raiderMaterial);
      m.visible = false;
      this.root.add(m);
      this.raiderArrows.push(m);
    }
    // Far vehicles: a body and a cab per vehicle, in its paint, drawn in two calls for all of them.
    const farMaterial = track(new THREE.MeshLambertMaterial());
    this.farBody = new THREE.InstancedMesh(track(new THREE.BoxGeometry(1.95, 1.05, 4.7)), farMaterial, MAX_FAR);
    this.farCab = new THREE.InstancedMesh(track(new THREE.BoxGeometry(1.8, 0.75, 2.3)), farMaterial, MAX_FAR);
    for (const m of [this.farBody, this.farCab]) {
      m.count = 0;
      m.frustumCulled = false;
      this.root.add(m);
      this.disposers.push(() => m.dispose());
    }
  }

  private colorOf(id: string, paint: string): THREE.Color {
    let c = this.paint.get(id);
    if (!c) {
      c = new THREE.Color(paint);
      this.paint.set(id, c);
    }
    return c;
  }

  update(dt: number): void {
    this.time += dt;
    const life = this.life;
    const p = life.playerPosition();
    const garage = life.police?.cruisers ?? [];
    let far = 0;
    const d = this.dummy;
    for (const v of life.game.vehicles.vehicles) {
      const root = v.visual?.root;
      if (!root) continue;
      const parkedAway = garage.some((c) => c.vehicle === v && !c.active);
      const range = Math.hypot(v.physics.x - p.x, v.physics.z - p.z);
      const near = !parkedAway && (range < VEHICLE_DETAIL || v === life.game.interaction.vehicle);
      if (root.visible !== near) root.visible = near;
      if (near || parkedAway || range > VEHICLE_RADIUS || far >= MAX_FAR) continue;
      const r = v.physics.render;
      const color = this.colorOf(v.id, v.variant.paint);
      d.rotation.set(-r.pitch, r.yaw, r.roll, "YXZ");
      d.position.set(r.x, r.y + 0.95, r.z);
      d.updateMatrix();
      this.farBody.setMatrixAt(far, d.matrix);
      this.farBody.setColorAt(far, color);
      d.position.set(r.x - Math.sin(r.yaw) * 0.4, r.y + 1.85, r.z - Math.cos(r.yaw) * 0.4);
      d.updateMatrix();
      this.farCab.setMatrixAt(far, d.matrix);
      this.farCab.setColorAt(far, color);
      far++;
    }
    for (const m of [this.farBody, this.farCab]) {
      m.count = far;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.crowd.begin(dt);
    const offering = new Set(life.missions?.free ? life.missions.available().map((m) => m.strand) : []);
    for (const c of this.contacts)
      if (c.person && offering.has(c.strand) && Math.hypot(c.person.x - p.x, c.person.z - p.z) < DRAW_RADIUS)
        this.crowd.add(c.person, dt);
    for (const q of life.people) {
      if (!q.active && q.alive) continue;
      if (Math.abs(q.x - p.x) > DRAW_RADIUS || Math.abs(q.z - p.z) > DRAW_RADIUS) continue;
      if (!this.crowd.add(q, dt)) break;
    }
    this.crowd.end();
    for (const k of this.pickups) {
      k.group.visible = life.available(k.id);
      if (!k.group.visible) continue;
      const item = k.group.children[0];
      item.rotation.y = this.time * 1.8 + k.phase;
      item.position.y = 0.9 + Math.sin(this.time * 2.4 + k.phase) * 0.12;
    }
    for (const r of this.receipts) {
      r.group.visible = !life.wallet.receipts.includes(r.id);
      if (!r.group.visible) continue;
      const s = r.group.children[0];
      s.rotation.y = this.time * 1.3 + r.phase;
      s.position.y = 0.75 + Math.sin(this.time * 2 + r.phase) * 0.1;
    }
    const jobs = life.missions;
    const drop = life.dropPoint ?? jobs?.beacon ?? null;
    this.beacon.visible = !!drop;
    if (drop) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);
      this.beacon.position.set(drop.x, 0, drop.z);
      this.beaconColumn.scale.set(3.4, 60, 3.4);
      this.beaconColumn.position.y = 30;
      (this.beaconColumn.material as THREE.MeshBasicMaterial).opacity = 0.12 + pulse * 0.1;
      this.beaconRing.scale.set(4.5, 1, 4.5);
      this.beaconRing.position.y = 0.08;
    }
    const van = life.roundsVan;
    const near = van && !life.rounds && Math.hypot(van.physics.x - p.x, van.physics.z - p.z) < 18;
    this.roundsSign.visible = !!near && life.game.interaction.driven !== van && !jobs?.active;
    // Street jobs: who has work, what to collect, where to point the camera, which car matters.
    for (const c of this.contacts) {
      c.group.visible = offering.has(c.strand);
      const disc = c.group.children[1];
      // The initial floats overhead until Christopher is close enough to talk.
      disc.visible = Math.hypot(c.group.position.x - p.x, c.group.position.z - p.z) > 4;
      if (c.group.visible) disc.position.y = 2.9 + Math.sin(this.time * 2.2) * 0.12;
    }
    const stage = jobs?.stage;
    const active = jobs?.active;
    let shown = 0,
      standing = 0;
    if (stage?.kind === "collect" && active)
      stage.items.forEach((it, i) => {
        if (active.collected[i]) return;
        if (stage.look === "mast") {
          if (standing >= this.masts.length) return;
          const g = this.masts[standing++];
          g.visible = true;
          g.position.set(it.x, 0, it.z);
          g.children[2].scale.setScalar(Math.floor(this.time * 2 + i) % 2 === 0 ? 1.25 : 0.8);
          return;
        }
        if (shown >= this.parts.length) return;
        const m = this.parts[shown++];
        m.visible = true;
        m.position.set(it.x, 1 + Math.sin(this.time * 2.5 + i) * 0.15, it.z);
        m.rotation.y = this.time * 1.7 + i;
      });
    for (let i = shown; i < this.parts.length; i++) this.parts[i].visible = false;
    for (let i = standing; i < this.masts.length; i++) this.masts[i].visible = false;
    this.guardRing.visible = stage?.kind === "guard";
    if (stage?.kind === "guard") {
      this.guardRing.position.set(stage.at.x, 0.08, stage.at.z);
      this.guardRing.scale.setScalar(stage.radius);
    }
    const raiders = jobs?.raiders ?? [];
    this.raiderArrows.forEach((m, i) => {
      const r = raiders[i];
      m.visible = !!r;
      if (!r) return;
      const rp = r.vehicle.physics.render;
      m.position.set(rp.x, rp.y + 3.4 + Math.sin(this.time * 3 + i) * 0.15, rp.z);
      m.rotation.y = this.time * 1.5;
    });
    this.photoRing.visible = stage?.kind === "photo";
    if (stage?.kind === "photo") this.photoRing.position.set(stage.at.x, 0.06, stage.at.z);
    const target = active?.target;
    const pointAt =
      target &&
      (stage?.kind === "chase" || stage?.kind === "tail" || stage?.kind === "race" || stage?.kind === "goto" || stage?.kind === "wreck" || stage?.kind === "escort");
    this.targetArrow.visible = !!pointAt;
    if (target && pointAt) {
      const r = target.vehicle.physics.render;
      this.targetArrow.position.set(r.x, r.y + 3.6 + Math.sin(this.time * 3) * 0.15, r.z);
      this.targetArrow.rotation.y = this.time * 1.5;
      const kind = stage?.kind;
      this.arrowMaterial.color.set(
        kind === "chase" || kind === "wreck" ? "#ff5a4a" : kind === "race" ? "#9be15d" : kind === "escort" ? "#62c7ff" : "#ffd25e",
      );
    }
    if (van && this.roundsSign.visible) {
      const r = van.physics.render;
      this.roundsSign.position.set(r.x, r.y + 4 + Math.sin(this.time * 2) * 0.1, r.z);
    }
  }

  dispose(): void {
    this.crowd.dispose();
    for (const d of this.disposers) d();
    this.root.removeFromParent();
  }
}
