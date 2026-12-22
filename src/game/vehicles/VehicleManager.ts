import * as THREE from "three";
import type { EventBus } from "../core/EventBus";
import type { GameEvents } from "../core/events";
import type { CollisionWorld } from "../world/CollisionWorld";
import type { GroundQuery } from "../world/GroundQuery";
import { Vehicle, type VehicleDeps } from "./Vehicle";
import { Mustang } from "./mustang/Mustang";
import type { MustangVariant } from "./mustang/spec";
import { VehicleMaterialLibrary } from "./VehicleMaterials";
import type { VehicleSpec, VehicleVariant } from "./VehicleSpec";

const HEADLIGHT = {
  color: "#fff0d4",
  intensity: 320,
  distance: 95,
  angle: 0.52,
  penumbra: 0.5,
  decay: 2,
} as const;

/**
 * Owns every vehicle in the world. Parked vehicles sleep (no physics) until
 * driven or struck. A single shared headlight spot follows whichever vehicle
 * is driven: the scene's light count never changes, so toggling headlights
 * never forces the renderer to recompile material shaders.
 */
export class VehicleManager {
  readonly vehicles: Vehicle[] = [];
  readonly root = new THREE.Group();
  readonly headlight: THREE.SpotLight | null = null;
  private readonly materials: VehicleMaterialLibrary | null;
  private readonly scratch = new THREE.Vector3();

  constructor(
    private readonly deps: {
      ground: GroundQuery;
      collision: CollisionWorld;
      events: EventBus<GameEvents>;
      visuals: boolean;
    },
  ) {
    this.root.name = "vehicles";
    this.materials = deps.visuals ? new VehicleMaterialLibrary() : null;
    if (deps.visuals) {
      const spot = new THREE.SpotLight(
        HEADLIGHT.color,
        0,
        HEADLIGHT.distance,
        HEADLIGHT.angle,
        HEADLIGHT.penumbra,
        HEADLIGHT.decay,
      );
      spot.castShadow = false;
      spot.name = "vehicle-headlight";
      this.root.add(spot, spot.target);
      this.headlight = spot;
    }
  }

  spawn(spec: VehicleSpec, variant: VehicleVariant, x: number, z: number, yaw: number): Vehicle {
    return this.add(new Vehicle(spec, variant, this.vehicleDeps()), x, z, yaw);
  }

  /** The soft-bodied car: the same interface, its own physics and looks. */
  spawnMustang(variant: MustangVariant, x: number, z: number, yaw: number): Vehicle {
    return this.add(new Mustang(variant, this.vehicleDeps()), x, z, yaw);
  }

  private vehicleDeps(): VehicleDeps {
    return {
      ground: this.deps.ground,
      collision: this.deps.collision,
      events: this.deps.events,
      materials: this.materials,
    };
  }

  private add(vehicle: Vehicle, x: number, z: number, yaw: number): Vehicle {
    vehicle.place(x, z, yaw);
    if (vehicle.visual) this.root.add(vehicle.visual.root);
    this.vehicles.push(vehicle);
    return vehicle;
  }

  /** Take a vehicle off the site without throwing it away, or bring it back. */
  setPresent(vehicle: Vehicle, present: boolean): void {
    const i = this.vehicles.indexOf(vehicle);
    if (i >= 0 === present) return;
    if (present) this.vehicles.push(vehicle);
    else this.vehicles.splice(i, 1);
    vehicle.setPresent(present);
  }

  fixedStep(dt: number): void {
    for (const v of this.vehicles) v.fixedStep(dt);
  }

  frameUpdate(dt: number, alpha: number, driven: Vehicle | null): void {
    for (const v of this.vehicles) v.frameUpdate(dt, alpha);
    const spot = this.headlight;
    if (!spot) return;
    if (driven?.visual && driven.headlights) {
      spot.intensity = HEADLIGHT.intensity;
      driven.visual.headlightAnchor.getWorldPosition(spot.position);
      driven.visual.headlightTarget.getWorldPosition(this.scratch);
      spot.target.position.copy(this.scratch);
      spot.target.updateMatrixWorld();
    } else {
      spot.intensity = 0;
    }
  }

  /** Remove and dispose a vehicle (Free Roam's temporary fleet). */
  despawn(vehicle: Vehicle): void {
    const i = this.vehicles.indexOf(vehicle);
    if (i < 0) return;
    this.vehicles.splice(i, 1);
    vehicle.dispose();
  }

  /**
   * Vehicle whose body is closest to (x, z), within `range` of its outline.
   * `accept` can exclude vehicles that may not be entered right now.
   */
  nearest(x: number, z: number, range: number, accept?: (v: Vehicle) => boolean): Vehicle | null {
    let best: Vehicle | null = null;
    let bestDistance = range;
    for (const v of this.vehicles) {
      if (accept && !accept(v)) continue;
      const c = v.collider;
      const dx = x - c.x;
      const dz = z - c.z;
      const lx = Math.abs(dx * c.cos - dz * c.sin) - c.hx;
      const lz = Math.abs(dx * c.sin + dz * c.cos) - c.hz;
      const d = Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
      if (d < bestDistance) {
        bestDistance = d;
        best = v;
      }
    }
    return best;
  }

  dispose(): void {
    for (const v of this.vehicles) v.dispose();
    this.vehicles.length = 0;
    this.materials?.dispose();
    this.headlight?.dispose();
    this.root.removeFromParent();
  }
}
