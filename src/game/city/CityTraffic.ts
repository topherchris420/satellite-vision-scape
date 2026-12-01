import { RandomStream } from "@/lib/freeroam/rng";
import { AiDriver, type DriverWorld } from "../freeroam/Traffic";
import { FLEET_SPECS, type FleetKind } from "../freeroam/fleet";
import type { Vehicle } from "../vehicles/Vehicle";
import type { VehicleVariant } from "../vehicles/VehicleSpec";
import type { VehicleManager } from "../vehicles/VehicleManager";
import { LoopRoads, TRAFFIC_LOOPS } from "./streets";

/**
 * San Fierro's ambient traffic: ordinary vehicles driven by the Free Roam
 * driver around two keep-right loops. They stop for people and cars in the
 * way, pull round anything that stays stopped in their lane, speed off when
 * shots are fired near them, and stop being traffic the moment the player
 * takes one. Placement and behaviour are deterministic: the same frames give
 * the same street.
 */

type Livery = { kind: FleetKind; variant: Omit<VehicleVariant, "callsign"> };

/** City paintwork on the shared chassis: hatch-backs, wagons, work utes and the odd cab. */
const LIVERIES: Livery[] = [
  { kind: "scout", variant: { paint: "#b8352c", canvas: "#4a3a33", rear: "open", roof: "open" } },
  { kind: "utility", variant: { paint: "#e8e2d2", canvas: "#5a5a55", rear: "hardtop", roof: "bare" } },
  { kind: "utility", variant: { paint: "#2f5d8a", canvas: "#2b3440", rear: "hardtop", roof: "bare" } },
  { kind: "hauler", variant: { paint: "#d9cba2", canvas: "#6c5f43", rear: "tray", roof: "bare" } },
  { kind: "scout", variant: { paint: "#e2b33c", canvas: "#3a3326", rear: "hardtop", roof: "bare", stripe: "#1d1d1d" } },
  { kind: "utility", variant: { paint: "#3c6b4f", canvas: "#4e4f3a", rear: "canopy" } },
  { kind: "utility", variant: { paint: "#1f2326", canvas: "#2b2b2b", rear: "hardtop", roof: "bare" } },
  { kind: "scout", variant: { paint: "#8fb6c4", canvas: "#4a5a60", rear: "open", roof: "open" } },
  { kind: "hauler", variant: { paint: "#a5512f", canvas: "#5b4a3a", rear: "canopy", roof: "bare" } },
  { kind: "utility", variant: { paint: "#c9c3b7", canvas: "#6c6a4d", rear: "canopy", roof: "rack" } },
];

export interface CityCar {
  readonly vehicle: Vehicle;
  readonly driver: AiDriver;
  readonly roads: LoopRoads;
  /** The pedestrian behind the wheel, pulled out if the car is taken. */
  readonly driverId: string;
  /** Where on its loop it starts (metres). */
  readonly home: number;
  readonly cruise: number;
  /** Taken by the player or wrecked: no longer traffic. */
  released: boolean;
  /** Seconds stopped behind something in its lane. */
  blocked: number;
  /** Seconds left pulling round an obstruction. */
  passing: number;
  /** The stopped vehicle it is pulling round, if it is a vehicle. */
  around: Vehicle | null;
  /** Seconds left driving away from danger. */
  panic: number;
  /** Stopped for someone standing in the lane. */
  waiting: boolean;
}

/** Seconds held up before pulling round. */
const PASS_AFTER = 3.2;

/** Metres it stays back from a car standing in its lane: room to pull round it. */
const STANDOFF_STILL = 4;
/** A car standing in the lane this close ahead, and still this long, is pulled round while rolling. */
const PASS_STILL_WITHIN = 26;
const PASS_STILL_AFTER = 1.5;

/** The nearest vehicle ahead in a car's lane: its bumper gap, and whether it stands still. */
interface Lead {
  vehicle: Vehicle;
  gap: number;
  still: boolean;
}

/** Traffic farther than this from the player is parked where it is, and drives on when they come back. */
export const TRAFFIC_ACTIVE_RADIUS = 300;

export class CityTraffic {
  readonly cars: CityCar[] = [];
  /** Metres from the player within which traffic drives (Infinity keeps the whole city moving). */
  activeRadius = TRAFFIC_ACTIVE_RADIUS;
  /** Seconds each vehicle has stood still, at the AI rate. */
  private readonly stillTime = new WeakMap<Vehicle, number>();

  constructor(
    private readonly vehicles: VehicleManager,
    seed = 0x5f10,
  ) {
    const rng = new RandomStream(seed);
    let n = 0;
    for (const [loopIndex, { loop, cars }] of TRAFFIC_LOOPS.entries()) {
      for (let i = 0; i < cars; i++) {
        const roads = new LoopRoads(loop);
        const livery = LIVERIES[(n * 3 + loopIndex) % LIVERIES.length];
        const callsign = `SF-${101 + n}`;
        const vehicle = vehicles.spawn(FLEET_SPECS[livery.kind], { ...livery.variant, callsign }, 0, 0, 0);
        const cruise = 8.5 + rng.float() * 3;
        const driver = new AiDriver(vehicle, roads, cruise);
        const home = (roads.lap / cars) * (i + 0.25 + rng.float() * 0.5);
        this.cars.push({
          vehicle,
          driver,
          roads,
          driverId: `motorist-${n}`,
          home,
          cruise,
          released: false,
          blocked: 0,
          passing: 0,
          around: null,
          panic: 0,
          waiting: false,
        });
        n++;
      }
    }
    this.reset();
  }

  /** Everyone back where they started, repaired and driving. */
  reset(): void {
    const pt = { x: 0, z: 0, tx: 0, tz: 1 };
    for (const car of this.cars) {
      const { vehicle, driver, roads } = car;
      vehicle.resetState();
      roads.shift = 0;
      const s = roads.lap + car.home;
      roads.pointAt(0, s, pt);
      vehicle.place(pt.x, pt.z, Math.atan2(pt.tx, pt.tz));
      driver.startRoute(0, s, 1);
      driver.cruise = car.cruise;
      vehicle.autonomous = true;
      vehicle.physics.wake();
      car.released = false;
      car.blocked = car.passing = car.panic = 0;
      car.around = null;
    }
  }

  entryOf(vehicle: Vehicle): CityCar | undefined {
    return this.cars.find((c) => c.vehicle === vehicle);
  }

  /** Is this vehicle traffic still being driven by its owner? */
  driving(vehicle: Vehicle): boolean {
    const car = this.entryOf(vehicle);
    return !!car && !car.released;
  }

  /** The player has taken this car: it stops driving itself. */
  release(vehicle: Vehicle): CityCar | undefined {
    const car = this.entryOf(vehicle);
    if (!car || car.released) return undefined;
    car.released = true;
    car.driver.hold();
    vehicle.autonomous = false;
    return car;
  }

  /** Move traffic out of the way of something about to appear at (x, z): along its loop, out of reach. */
  clearArea(x: number, z: number, radius: number): void {
    const pt = { x: 0, z: 0, tx: 0, tz: 1 };
    for (const car of this.cars) {
      if (car.released) continue;
      const p = car.vehicle.physics;
      if (Math.hypot(p.x - x, p.z - z) > radius) continue;
      const s = car.roads.wrap(car.driver.s + 40);
      car.roads.pointAt(0, s, pt);
      car.vehicle.place(pt.x, pt.z, Math.atan2(pt.tx, pt.tz));
      car.driver.startRoute(0, s, 1);
      car.vehicle.autonomous = true;
      car.vehicle.physics.wake();
    }
  }

  /** Shots or a crash nearby: drivers within `radius` put their foot down for a while. */
  scare(x: number, z: number, radius: number): void {
    for (const car of this.cars) {
      if (car.released) continue;
      const p = car.vehicle.physics;
      if (Math.hypot(p.x - x, p.z - z) < radius) car.panic = 8;
    }
  }

  /** Advance at the AI rate. `stepIndex` counts fixed steps; (px, pz) is the player. */
  step(dt: number, stepIndex: number, tickEvery: number, world: DriverWorld, px = 0, pz = 0): void {
    if (stepIndex % tickEvery !== 0) return;
    const tickDt = dt * tickEvery;
    for (const v of world.vehicles)
      this.stillTime.set(v, v.physics.speed < 0.4 ? (this.stillTime.get(v) ?? 0) + tickDt : 0);
    for (const car of this.cars) {
      const { vehicle, driver, roads } = car;
      if (car.released) continue;
      const far = Math.hypot(vehicle.physics.x - px, vehicle.physics.z - pz) > this.activeRadius;
      if (far) {
        if (vehicle.autonomous) {
          vehicle.autonomous = false;
          driver.controller.applyParked(vehicle.controls);
        }
        continue;
      }
      if (!vehicle.autonomous) {
        vehicle.autonomous = true;
        vehicle.physics.wake();
      }
      if (vehicle.wrecked) {
        car.released = true;
        driver.hold();
        vehicle.autonomous = false;
        continue;
      }
      // Stay on the middle lap, always driving forwards.
      driver.s = roads.wrap(driver.s);
      const careful = this.caution(car, world);
      const speed = Math.abs(vehicle.physics.forwardSpeed);
      if (car.waiting) car.blocked = 0;
      else if (speed < 0.6 && driver.obstacleAhead < 9) car.blocked += tickDt;
      else car.blocked = Math.max(0, car.blocked - tickDt * 2);
      const lead = this.leadAhead(car, world, car.passing > 0 ? car.around : null);
      // Moving traffic is left to the cruise controller as before. A car standing in the lane is
      // waited behind a car length back, and once it has stood there a while, pulled round.
      const stood = lead?.still ? (this.stillTime.get(lead.vehicle) ?? 0) : 0;
      const settled = lead && stood >= PASS_STILL_AFTER && lead.gap < PASS_STILL_WITHIN ? lead : null;
      if (car.passing > 0) {
        car.passing -= tickDt;
        // Keep out in the passing line until the car being passed is behind.
        if (car.around && this.alongside(car, car.around)) car.passing = Math.max(car.passing, tickDt);
        if (car.passing <= 0) {
          roads.shift = 0;
          car.around = null;
        }
      } else if (car.blocked > PASS_AFTER || (settled && !car.waiting)) {
        // Pull round on the left, as a driver going round a double-parked van.
        roads.shift = 3.3;
        car.passing = 5;
        car.blocked = 0;
        car.around = lead?.vehicle ?? null;
      }
      if (car.panic > 0) car.panic -= tickDt;
      driver.cruise = car.panic > 0 && !car.waiting ? 15 : Math.min(car.cruise, careful);
      // Coming up on a car standing in the lane, and going round it: slowly enough to swerve.
      if (settled) driver.cruise = Math.min(driver.cruise, 3 + settled.gap * 0.18);
      if (car.passing > 0 && car.around && this.alongside(car, car.around)) driver.cruise = Math.min(driver.cruise, 5);
      // Going round a stopped car, the controller must not stop for it: it is steering past it.
      driver.update(tickDt, car.passing > 0 && car.around ? this.without(world, car.around) : world);
      driver.dir = 1;
      const c = vehicle.controls;
      if (car.waiting && speed > careful + 0.6) {
        // Someone is standing in the road: brake properly, not with the cruise controller's comfort.
        c.throttle = 0;
        c.reverse = false;
        c.brake = Math.min(1, Math.max(0.3, (speed - careful) * 0.4));
      }
      const passingLead = car.passing > 0 && lead && lead.vehicle === car.around ? lead : null;
      const waitFor = passingLead ?? (lead?.still ? lead : null);
      const need = waitFor ? this.stopShort(car, waitFor, !!passingLead) : 0;
      if (need > 0) {
        c.throttle = 0;
        c.reverse = false;
        c.brake = Math.max(c.brake, need);
      }
    }
  }

  /** The street as a driver going round `skip` sees it. */
  private without(world: DriverWorld, skip: Vehicle): DriverWorld {
    return { ...world, vehicles: world.vehicles.filter((v) => v !== skip) };
  }

  /** Is `other` still ahead of, or beside, this car (not yet passed)? */
  private alongside(car: CityCar, other: Vehicle): boolean {
    const ph = car.vehicle.physics,
      op = other.physics;
    const along = (op.x - ph.x) * Math.sin(ph.yaw) + (op.z - ph.z) * Math.cos(ph.yaw);
    return along > -(car.vehicle.spec.collider.halfLength + other.spec.collider.halfLength + 1.5) && along < 30;
  }

  /**
   * The nearest vehicle ahead in a car's lane. While pulling round `passing`, that car counts
   * only while the two would actually touch.
   */
  private leadAhead(car: CityCar, world: DriverWorld, passing: Vehicle | null): Lead | null {
    const v = car.vehicle;
    const ph = v.physics;
    const speed = Math.max(0, ph.forwardSpeed);
    const fx = Math.sin(ph.yaw),
      fz = Math.cos(ph.yaw);
    const half = v.spec.collider.halfLength;
    const reach = Math.max(PASS_STILL_WITHIN, 6 + speed * 2.2) + half * 2;
    let best: Lead | null = null;
    for (const other of world.vehicles) {
      if (other === v) continue;
      const op = other.physics;
      const rx = op.x - ph.x,
        rz = op.z - ph.z;
      const along = rx * fx + rz * fz;
      if (along <= 0 || along > reach) continue;
      const slack = other === passing ? 0.3 : 0.5;
      if (Math.abs(rx * fz - rz * fx) > v.spec.collider.halfWidth + other.spec.collider.halfWidth + slack) continue;
      const gap = along - half - other.spec.collider.halfLength;
      if (best && gap >= best.gap) continue;
      best = { vehicle: other, gap, still: op.speed < 0.4 };
    }
    return best;
  }

  /**
   * The cruise controller plans to stop at the bumper of whatever is ahead, brakes late and
   * gently, and then creeps up to touching, where it cannot steer out. This is the braking (0…1)
   * that keeps a car a car length back from one standing in its lane, so it can pull round it,
   * and that stops it short of touching while it does; 0 when the controller's braking will do.
   */
  private stopShort(car: CityCar, lead: Lead, passing: boolean): number {
    const v = car.vehicle;
    const speed = v.physics.forwardSpeed;
    if (speed < 0.05) return 0;
    // Pulling round, only touching counts; otherwise it waits a car length back.
    const room = lead.gap - (passing ? 0.6 : STANDOFF_STILL);
    if (room < 0.3) return 1;
    const decel = (speed * speed) / (2 * room);
    // Below 1.2 m/s² the controller's comfortable braking is enough.
    return decel > 1.2 ? Math.min(1, (decel * v.spec.mass) / v.spec.brakeForce + 0.1) : 0;
  }

  /**
   * Ease off for anyone about to step into the lane ahead (wider than the
   * driver's own stopping corridor), and stop a little short of anyone
   * standing in it: a person in the road is waited for, never driven round.
   */
  private caution(car: CityCar, world: DriverWorld): number {
    const v = car.vehicle;
    const ph = v.physics;
    const fx = Math.sin(ph.yaw),
      fz = Math.cos(ph.yaw);
    const half = v.spec.collider.halfLength;
    const lane = v.spec.collider.halfWidth + 0.75;
    let limit = Infinity;
    car.waiting = false;
    const consider = (x: number, z: number) => {
      const rx = x - ph.x,
        rz = z - ph.z;
      const along = rx * fx + rz * fz;
      if (along < 0.5 || along > 30) return;
      const lateral = Math.abs(rx * fz - rz * fx);
      if (lateral < lane) {
        limit = Math.min(limit, Math.max(0, along - half - 1.3) * 0.75);
        car.waiting = true;
      } else if (lateral < 5.5 && along > 2) limit = Math.min(limit, 2 + along * 0.32);
    };
    for (const p of world.people) if (p.active && p.alive) consider(p.x, p.z);
    if (world.walker) consider(world.walker.x, world.walker.z);
    return limit;
  }

  dispose(): void {
    for (const car of this.cars) this.vehicles.despawn(car.vehicle);
    this.cars.length = 0;
  }
}
