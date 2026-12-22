import * as THREE from "three";
import { INTERACTION } from "../config";
import { moveToward } from "../core/math";
import type { EventBus } from "../core/EventBus";
import type { GameEvents } from "../core/events";
import type { CollisionWorld } from "../world/CollisionWorld";
import {
  CollisionLayer,
  createBox,
  setBoxPose,
  type Collider,
  type OrientedBox,
} from "../world/colliders";
import type { GroundQuery } from "../world/GroundQuery";
import { createControls, VehiclePhysics } from "./VehiclePhysics";
import type { VehicleMaterialLibrary } from "./VehicleMaterials";
import type { VehicleSpec, VehicleVariant } from "./VehicleSpec";
import { VehicleVisual, type VehicleModel } from "./VehicleVisual";

/** Door index: 0 = left (+X), 1 = right (−X). */
export type DoorSide = 0 | 1;
/** Driver's side of the right-hand-drive fleet; `Vehicle.driverDoor` is the one to ask. */
export const DRIVER_DOOR: DoorSide = 1;
export const PASSENGER_DOOR: DoorSide = 0;

export interface VehicleDeps {
  ground: GroundQuery;
  collision: CollisionWorld;
  events: EventBus<GameEvents>;
  /** Null for headless simulation (tests); visuals are then skipped. */
  materials: VehicleMaterialLibrary | null;
  deformable?: boolean;
}

/**
 * A drivable vehicle: physics, visual, gameplay collider, doors and lamps.
 * The collider is registered as a dynamic shape so characters and other
 * vehicles collide with it; its owner is this object, which lets the physics
 * exchange impulses with other vehicles it hits.
 */
export class Vehicle {
  readonly physics: VehiclePhysics;
  readonly visual: VehicleModel | null;
  readonly collider: Collider;
  readonly controls = createControls();
  /** Transform used for seat and door anchors (the visual root when present). */
  readonly frame: THREE.Object3D;
  driven = false;
  /**
   * Driven by an AI driver (traffic, security) rather than the player. Such a
   * vehicle is stepped by the same physics as any other and never sleeps.
   */
  autonomous = false;
  /** Structural health, 0…100. A wrecked vehicle keeps its shape but has no engine. */
  health = 100;
  headlights = false;
  readonly doorOpen: [number, number] = [0, 0];
  private readonly doorTarget: [number, number] = [0, 0];
  private readonly footprintBox: OrientedBox = { x: 0, z: 0, hx: 0, hz: 0, cos: 1, sin: 0 };

  constructor(
    readonly spec: VehicleSpec,
    readonly variant: VehicleVariant,
    private readonly deps: VehicleDeps,
  ) {
    this.physics = this.createPhysics(deps);
    this.visual = this.createVisual(deps);
    this.frame = this.visual ? this.visual.root : new THREE.Object3D();
    this.frame.rotation.order = "YXZ";
    this.collider = createBox({
      x: 0,
      z: 0,
      hx: spec.collider.halfWidth,
      hz: spec.collider.halfLength,
      rot: 0,
      y0: 0,
      y1: spec.collider.height,
      layer: this.layer,
      owner: this,
    });
    deps.collision.addDynamic(this.collider);
  }

  /** Collision layer of the body. */
  protected get layer(): number {
    return CollisionLayer.Vehicle;
  }

  /** True when the footprint can change size while the game runs. */
  protected get shapeshifting(): boolean {
    return this.deps.deformable ?? false;
  }

  /** Called from the constructor, before a subclass has fields of its own. */
  protected createPhysics(deps: VehicleDeps): VehiclePhysics {
    return new VehiclePhysics(
      this.spec,
      deps.ground,
      deps.collision,
      deps.events,
      this,
      this.variant.callsign,
    );
  }

  protected createVisual(deps: VehicleDeps): VehicleModel | null {
    return deps.materials
      ? new VehicleVisual(this.spec, this.variant, deps.materials, deps.deformable)
      : null;
  }

  /** The side the driver gets in on. */
  get driverDoor(): DoorSide {
    return this.spec.driverSide ?? DRIVER_DOOR;
  }

  get id(): string {
    return this.variant.callsign;
  }

  get label(): string {
    return `${this.spec.model} · ${this.variant.callsign}`;
  }

  place(x: number, z: number, yaw: number): void {
    this.physics.place(x, z, yaw);
    this.syncCollider();
    this.syncFrame();
  }

  setDoor(side: DoorSide, open: boolean): void {
    const target = open ? 1 : 0;
    if (this.doorTarget[side] === target) return;
    this.doorTarget[side] = target;
    this.deps.events.emit(open ? "doorOpen" : "doorClose", { vehicleId: this.id });
  }

  doorSettled(side: DoorSide): boolean {
    return this.doorOpen[side] === this.doorTarget[side];
  }

  fixedStep(dt: number): void {
    if (!this.driven && !this.autonomous && !this.physics.awake) return;
    if (this.health <= 0) this.controls.throttle = 0;
    this.physics.step(dt, this.controls, this.driven || this.autonomous);
    this.syncCollider();
  }

  /** The engine is gone; the vehicle can only roll and brake. */
  get wrecked(): boolean {
    return this.health <= 0;
  }

  /** Apply structural damage. Returns the health actually removed. */
  damage(amount: number): number {
    if (amount <= 0 || this.health <= 0) return 0;
    const removed = Math.min(this.health, amount);
    this.health -= removed;
    return removed;
  }

  /** Back to a parked, undamaged, closed-up vehicle (a scenario reset). */
  resetState(): void {
    this.driven = false;
    this.autonomous = false;
    this.health = 100;
    this.headlights = false;
    this.doorOpen[0] = this.doorOpen[1] = 0;
    this.doorTarget[0] = this.doorTarget[1] = 0;
    this.visual?.repair?.();
  }

  /** Something was struck at a world point: show it in the bodywork. */
  strike(x: number, y: number, z: number, speed: number): void {
    if (!this.visual?.strike) return;
    const at = this.worldToBody(x, z, { x: 0, z: 0 });
    this.visual.strike(at.x, y - this.physics.y, at.z, speed);
  }

  private syncCollider(): void {
    const box = this.physics.footprint(this.footprintBox);
    if (this.shapeshifting) {
      this.collider.hx = box.hx;
      this.collider.hz = box.hz;
    }
    setBoxPose(this.collider, box.x, box.z, this.physics.yaw);
    this.collider.y0 = this.physics.y + this.spec.collider.clearance;
    this.collider.y1 = this.physics.y + this.spec.collider.height;
  }

  private syncFrame(): void {
    if (this.visual) {
      this.visual.update(this.physics, this.doorOpen);
    } else {
      const r = this.physics.render;
      this.frame.position.set(r.x, r.y, r.z);
      this.frame.rotation.set(-r.pitch, r.yaw, r.roll);
    }
    this.frame.updateMatrixWorld();
  }

  /** Per-frame presentation: interpolation, door swing, lamps. */
  frameUpdate(dt: number, alpha: number): void {
    this.physics.interpolate(alpha);
    const rate = dt / INTERACTION.doorOpenTime;
    for (const side of [0, 1] as const) {
      this.doorOpen[side] = moveToward(this.doorOpen[side], this.doorTarget[side], rate);
    }
    const wrecked = this.health <= 0;
    const braking = !wrecked && this.driven && (this.controls.brake > 0.05 || this.controls.handbrake);
    this.visual?.animate?.(dt);
    this.visual?.setWrecked(wrecked);
    this.visual?.setLights(!wrecked && this.driven && this.headlights, braking);
    this.syncFrame();
  }

  /** Transform a body-frame point to world space using the rendered pose. */
  bodyToWorld(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    return this.frame.localToWorld(out.set(x, y, z));
  }

  /** Body-frame XZ of a world point, from the current physics state. */
  worldToBody(x: number, z: number, out: { x: number; z: number }): { x: number; z: number } {
    const dx = x - this.physics.x;
    const dz = z - this.physics.z;
    const c = Math.cos(this.physics.yaw);
    const s = Math.sin(this.physics.yaw);
    out.x = dx * c - dz * s;
    out.z = dx * s + dz * c;
    return out;
  }

  /** Whether it stands in the world at all; an absent vehicle is neither drawn nor hit. */
  setPresent(present: boolean): void {
    if (present) this.deps.collision.addDynamic(this.collider);
    else this.deps.collision.removeDynamic(this.collider);
    if (this.visual) this.visual.root.visible = present;
  }

  /**
   * Not one of the site's own vehicles: the After Hours story and the agents, whose
   * runs are recorded against that fleet, do not count it among their choices.
   */
  get guest(): boolean {
    return false;
  }

  /** True once it has been knocked out of its factory shape. */
  get bent(): boolean {
    return false;
  }

  dispose(): void {
    this.deps.collision.removeDynamic(this.collider);
    this.visual?.dispose();
  }
}
