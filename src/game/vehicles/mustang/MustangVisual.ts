import * as THREE from "three";
import { clamp, easeInOutCubic } from "../../core/math";
import type { VehicleMaterialLibrary } from "../VehicleMaterials";
import type { VehiclePhysics } from "../VehiclePhysics";
import type { VehicleSpec } from "../VehicleSpec";
import type { VehicleModel } from "../VehicleVisual";
import { DIALS, STEERING, WHEEL } from "./body";
import { ContactShade } from "./ContactShade";
import { isPortable } from "@/lib/portable";
import { Dents } from "../softbody/Dents";
import { buildMustangGeometry, finish, ownGeometry, toBody, type Finishes, type MustangGeometry, type MustangPiece } from "./geometry";
import { finishesFor, glassMaterial, lampMaterial, paintMaterial, partMesh, solidMaterial } from "./materials";
import { loadModel } from "./model";
import { MustangPhysics } from "./MustangPhysics";
import { PLATE_MARKS } from "./plateMarks";
import { BODY_NODES } from "./SoftCar";
import type { MustangVariant } from "./spec";

/** A node has to move this far (m) or crumple this much before the skin is rebuilt. */
const SHIFT_STEP = 0.003;
const DAMAGE_STEP = 0.01;
/** So does anything it has been dragged along, by this much (m) over all its probes. */
const SCUFF_STEP = 0.01;
/** Needle sweep each side of straight up, and what full scale reads. */
const SWEEP = 2.3;
const TACH_FULL = 7000;
const SPEED_FULL = 150 / 2.23694;

/** What every Mustang is cut from, once its file has arrived. */
type Detail = "phone" | "game";
const shared: Partial<Record<Detail, Promise<MustangGeometry>>> = {};
const geometry = (detail: Detail): Promise<MustangGeometry> => {
  if (!shared[detail]) {
    shared[detail] = loadModel(detail).then(buildMustangGeometry);
    shared[detail].catch(() => delete shared[detail]);
  }
  return shared[detail];
};

const xAxis = new THREE.Vector3(1, 0, 0);

/**
 * Everything you see of a Mustang. The soft body says what shape it is in. The model is
 * a file, so there is nothing to see of the first car until it has arrived.
 */
export class MustangVisual implements VehicleModel {
  readonly root = new THREE.Group();
  readonly headlightAnchor = new THREE.Object3D();
  readonly headlightTarget = new THREE.Object3D();
  private readonly doors: THREE.Mesh[] = [];
  private readonly wheels: THREE.Mesh[] = [];
  private steering: THREE.Mesh | null = null;
  private readonly needles: THREE.Mesh[] = [];
  private readonly column = new THREE.Vector3(...toBody([-Math.cos(STEERING.tilt), Math.sin(STEERING.tilt), 0]));
  private readonly dialNormal = new THREE.Vector3(...toBody([-Math.cos(DIALS.tilt), -Math.sin(DIALS.tilt), 0]));
  private readonly dents: Dents[] = [];
  private readonly shift = new Float32Array(BODY_NODES * 3);
  private readonly shown = new Float32Array(BODY_NODES * 3);
  private readonly shownDamage = new Float32Array(BODY_NODES);
  private shownScuff = 0;
  private readonly circuits = { value: new THREE.Vector4() };
  private readonly materials: THREE.Material[];
  private readonly glow: { head: THREE.SpriteMaterial; tail: THREE.SpriteMaterial };
  private readonly headSprites: THREE.Sprite[] = [];
  private readonly tailSprites: THREE.Sprite[] = [];
  private readonly shade = new ContactShade();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private bodies: [THREE.Mesh, MustangPiece][] = [];
  /** Front left, front right, rear left, rear right, each with the piece it was cut from. */
  readonly rolling: [THREE.Mesh, MustangPiece][] = [];
  private headlights = false;
  private braking = false;
  private gone = false;
  /** Settles when the car is on the screen, or could not be fetched. */
  readonly ready: Promise<void>;

  constructor(
    private readonly spec: VehicleSpec,
    readonly variant: MustangVariant,
    lib: VehicleMaterialLibrary,
    private readonly detail: Detail = isPortable() ? "phone" : "game",
    surface: "deformable" | "rigid" = "deformable",
  ) {
    this.root.name = `vehicle-${variant.callsign}`;
    this.root.rotation.order = "YXZ";
    const rigid = surface === "rigid";
    this.materials = [paintMaterial(variant.trim, rigid), solidMaterial(), lampMaterial(this.circuits), glassMaterial(rigid)];
    this.ready = geometry(detail).then(
      (g) => {
        if (!this.gone) this.assemble(g, lib);
      },
      (e: unknown) => console.error("The Mustang could not be loaded.", e),
    );

    this.glow = { head: lib.glow("#fff1d2"), tail: lib.glow("#ff2a14") };
    const sprite = (m: THREE.SpriteMaterial, list: THREE.Sprite[], x: number, y: number, z: number, size: number) => {
      const s = new THREE.Sprite(m);
      s.position.set(x, y, z);
      s.scale.setScalar(size);
      s.visible = false;
      list.push(s);
      this.root.add(s);
    };
    for (const side of [-1, 1]) {
      sprite(this.glow.head, this.headSprites, side * 0.53, 0.645, 2.24, 0.75);
      sprite(this.glow.tail, this.tailSprites, side * 0.62, 0.8, -2.15, 0.6);
    }
    this.headlightAnchor.position.set(0, 0.66, spec.headlightZ + 0.05);
    this.headlightTarget.position.set(0, 0.1, spec.headlightZ + 18);
    this.root.add(this.headlightAnchor, this.headlightTarget);
    this.applyLights();
  }

  /** Hangs the model's moving parts on the car. */
  private assemble(g: MustangGeometry, lib: VehicleMaterialLibrary): void {
    const finishes = finishesFor(this.variant.trim);
    const add = (piece: MustangPiece, geometry: THREE.BufferGeometry, name: string): THREE.Mesh => {
      const mesh = partMesh(geometry, this.materials);
      mesh.name = name;
      mesh.position.set(...toBody(piece.pivot));
      this.root.add(mesh);
      return mesh;
    };
    /** The body and doors are this car's own: they get bent, and their colours are its trim. */
    const own = (piece: MustangPiece, name: string): THREE.Mesh => {
      const mesh = add(piece, ownGeometry(piece, finishes), name);
      this.bodies.push([mesh, piece]);
      return mesh;
    };
    /** Rigid parts are the same object on every Mustang. */
    const common = (piece: MustangPiece, name: string): THREE.Mesh => {
      if (!piece.geometry.getAttribute("color")) {
        const { color, surface } = finish(piece, finishes);
        piece.geometry.setAttribute("color", color);
        piece.geometry.setAttribute("surface", surface);
      }
      return add(piece, lib.sharedGeometry(`mustang-${this.detail}-${name}`, () => piece.geometry), name);
    };
    own(g.body, "body");
    this.doors.push(own(g.doors[0], "door-left"), own(g.doors[1], "door-right"));
    for (let i = 0; i < 4; i++) {
      const wheel = common(g.wheels[i & 1], `wheel-${i & 1}`);
      this.wheels.push(wheel);
      this.rolling.push([wheel, g.wheels[i & 1]]);
    }
    this.steering = common(g.steering, "steering-wheel");
    this.needles.push(common(g.needles[0], "tach"), common(g.needles[1], "speedo"));
    for (const n of this.needles) n.castShadow = false;
    const plate = new THREE.Mesh(
      lib.sharedGeometry("mustang-plate", () => new THREE.PlaneGeometry(0.3, 0.148)),
      lib.etchedPlate("V3D", this.variant.callsign.replace(/\D/g, "").padStart(3, "0"), PLATE_MARKS[this.variant.mark]),
    );
    plate.position.set(0, 0.7985, -2.1388);
    plate.rotation.y = Math.PI;
    this.root.add(plate, this.shade.mesh);
  }

  /**
   * Base pose before Joyride adds local frame and wheel deformations.
   * `travel` is how far each wheel stands above its place in the body, metres.
   * `stance` sets the wheels further out (metres) and leans their tops in (radians).
   */
  poseRigid(
    spin: number, steer: number, speed: number, travel?: readonly number[],
    stance = { out: 0, camber: 0 }, rpm = 0,
  ): boolean {
    if (!this.steering) return false;
    this.steering.quaternion.setFromAxisAngle(this.column, steer * this.spec.steering.wheelRatio);
    this.needles[0].quaternion.setFromAxisAngle(this.dialNormal, SWEEP * (1 - 2 * clamp(rpm / TACH_FULL, 0, 1)));
    this.needles[1].quaternion.setFromAxisAngle(this.dialNormal, SWEEP * (1 - 2 * clamp(speed / SPEED_FULL, 0, 1)));
    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = this.wheels[i];
      const y = WHEEL.radius + (travel?.[i] ?? 0);
      const side = i & 1 ? -1 : 1;
      wheel.position.set(side * (WHEEL.track + stance.out), y, i < 2 ? WHEEL.frontX : WHEEL.rearX);
      // The lean is outside the spin, or the wheel would wobble.
      wheel.rotation.set(spin, i < 2 ? steer : 0, side * stance.camber, "YZX");
    }
    return true;
  }

  update(physics: VehiclePhysics, doorOpen: readonly [number, number]): void {
    const r = physics.render;
    this.root.position.set(r.x, r.y, r.z);
    this.root.rotation.set(-r.pitch, r.yaw, r.roll);
    const reversing = physics.gear === -1 && physics instanceof MustangPhysics && physics.awake ? 2.2 : 0;
    if (this.circuits.value.z !== reversing) this.circuits.value.z = reversing;
    if (!this.steering) return;
    const open = this.spec.doors.openAngle;
    this.doors[0].rotation.y = -open * easeInOutCubic(doorOpen[0]);
    this.doors[1].rotation.y = open * easeInOutCubic(doorOpen[1]);
    this.steering.quaternion.setFromAxisAngle(this.column, physics.steerAngle * this.spec.steering.wheelRatio);
    if (!(physics instanceof MustangPhysics)) return;
    const { car } = physics;
    const turn = (needle: THREE.Mesh, at: number) =>
      needle.quaternion.setFromAxisAngle(this.dialNormal, SWEEP - 2 * SWEEP * clamp(at, 0, 1));
    turn(this.needles[0], physics.awake ? car.rpm / TACH_FULL : 0);
    turn(this.needles[1], Math.abs(physics.forwardSpeed) / SPEED_FULL);

    car.wheels.forEach((w, i) => {
      const p = w.pose;
      const mesh = this.wheels[i];
      mesh.position.set(-p[2], p[1], p[0]);
      // The same rotation seen from the body frame: X = -z, Y = y, Z = x.
      this.m.set(
        p[11], -p[10], -p[9], 0,
        -p[8], p[7], p[6], 0,
        -p[5], p[4], p[3], 0,
        0, 0, 0, 1,
      ); // prettier-ignore
      mesh.quaternion.setFromRotationMatrix(this.m).multiply(this.q.setFromAxisAngle(xAxis, w.spin));
    });
    this.shade.update(this.root, physics.groundHeight);
    // Working out how the skin hangs on the lattice takes a moment: before it is needed, not at the blow.
    if (physics.awake && this.dents.length === 0) this.prepare(physics);
    this.bend(physics);
  }

  private prepare({ car }: MustangPhysics): void {
    for (const [mesh, { pivot, plastic, liner }] of this.bodies) {
      const scuffs = { at: car.probeRest, drag: car.scuff, corners: plastic.length };
      // Body frame about the pivot, back to the car space the lattice was built in.
      const place = new THREE.Matrix4().set(0, 0, 1, pivot[0], 0, 1, 0, pivot[1], -1, 0, 0, pivot[2], 0, 0, 0, 1);
      this.dents.push(new Dents(mesh.geometry, place, car.lattice, BODY_NODES, scuffs, liner));
    }
  }

  /** Re-shapes the skin when the lattice has changed by more than an eye could miss. */
  private bend(physics: MustangPhysics): void {
    const { car } = physics;
    const { shift, shown, shownDamage } = this;
    const damage = car.lattice.damage;
    car.shape(shift);
    let changed = Math.abs(car.scuffed - this.shownScuff) > SCUFF_STEP;
    for (let i = 0; i < shift.length && !changed; i++) changed = Math.abs(shift[i] - shown[i]) > SHIFT_STEP;
    for (let i = 0; i < BODY_NODES && !changed; i++) changed = Math.abs(damage[i] - shownDamage[i]) > DAMAGE_STEP;
    if (!changed) return;
    if (this.dents.length === 0) this.prepare(physics);
    shown.set(shift);
    this.shownScuff = car.scuffed;
    for (let i = 0; i < BODY_NODES; i++) shownDamage[i] = damage[i];
    for (const d of this.dents) d.apply(shift, damage);
  }

  /** Other finishes for this car alone: what is not named keeps the trim it was built with. */
  refinish(trim: Partial<MustangVariant["trim"]>, over: Partial<Finishes>): void {
    const finishes = { ...finishesFor({ ...this.variant.trim, ...trim }), ...over } as Finishes;
    for (const [mesh, piece] of this.bodies) {
      const made = finish(piece, finishes);
      for (const name of ["color", "surface"] as const) {
        const now = mesh.geometry.getAttribute(name) as THREE.BufferAttribute;
        now.array.set(made[name].array);
        now.needsUpdate = true;
      }
    }
  }

  /** The colour of the glow in front of the headlamps. */
  tintHeadlights(color: THREE.ColorRepresentation): void {
    this.glow.head.color.set(color);
  }

  /**
   * What the paint, chrome and glass reflect: a captured picture of the car's
   * surroundings, or null for the scene's sky.
   */
  setEnvironment(env: THREE.Texture | null, intensity = 1): void {
    for (const m of this.materials) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      m.envMap = env;
      m.envMapIntensity = intensity;
    }
  }

  setLights(headlights: boolean, braking: boolean): void {
    if (headlights === this.headlights && braking === this.braking) return;
    this.headlights = headlights;
    this.braking = braking;
    this.applyLights();
  }

  private applyLights(): void {
    const c = this.circuits.value;
    c.x = this.headlights ? 5 : 0;
    c.y = this.braking ? 5.5 : this.headlights ? 1.5 : 0.02;
    c.w = this.headlights ? 1.6 : 0;
    this.glow.head.opacity = 0.9;
    this.glow.tail.opacity = this.braking ? 0.9 : 0.45;
    for (const s of this.headSprites) s.visible = this.headlights;
    for (const s of this.tailSprites) s.visible = this.headlights || this.braking;
  }

  /** The lattice already shows the damage; a dead car only loses its lights. */
  setWrecked(wrecked: boolean): void {
    if (wrecked) this.setLights(false, false);
  }

  dispose(): void {
    this.gone = true;
    for (const [mesh] of this.bodies) mesh.geometry.dispose();
    this.shade.dispose();
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}
