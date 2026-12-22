import { Vehicle, type VehicleDeps } from "../Vehicle";
import type { VehiclePhysics } from "../VehiclePhysics";
import type { VehicleModel } from "../VehicleVisual";
import { CollisionLayer } from "../../world/colliders";
import { MustangPhysics } from "./MustangPhysics";
import { MustangVisual } from "./MustangVisual";
import { MUSTANG_SPEC, type MustangVariant } from "./spec";

/** A Mustang: an ordinary vehicle to the rest of the game, a soft body underneath. */
export class Mustang extends Vehicle {
  constructor(variant: MustangVariant, deps: VehicleDeps) {
    super(MUSTANG_SPEC, variant, deps);
  }

  protected override get layer(): number {
    return CollisionLayer.SoftVehicle;
  }

  /** Its outline changes when it is hit. */
  protected override get shapeshifting(): boolean {
    return true;
  }

  protected override createPhysics(deps: VehicleDeps): VehiclePhysics {
    return new MustangPhysics(this.spec, deps.ground, deps.collision, deps.events, this, this.variant.callsign);
  }

  protected override createVisual(deps: VehicleDeps): VehicleModel | null {
    return deps.materials ? new MustangVisual(this.spec, this.variant as MustangVariant, deps.materials) : null;
  }

  override fixedStep(dt: number): void {
    // Rigid vehicles leave the contact to the soft body, so a parked one has to look up.
    const physics = this.physics as MustangPhysics;
    if (!physics.awake && physics.disturbed()) physics.wake();
    super.fixedStep(dt);
    // The engine is as well as the metal around it. It smokes, but it does not burn.
    this.health = Math.min(this.health, Math.max(8, 100 * physics.car.engineHealth));
  }

  override get guest(): boolean {
    return true;
  }

  override get bent(): boolean {
    return (this.physics as MustangPhysics).car.lattice.damage.some((d) => d > 0.03);
  }
}
