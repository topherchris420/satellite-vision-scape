import { SIMULATION } from "../../config";
import { clamp, wrapAngle } from "../../core/math";
import type { EventBus } from "../../core/EventBus";
import type { GameEvents } from "../../core/events";
import type { CollisionWorld } from "../../world/CollisionWorld";
import { CollisionLayer, CollisionMask, type Collider, type OrientedBox } from "../../world/colliders";
import { createGroundSample, type GroundQuery } from "../../world/GroundQuery";
import { VehiclePhysics, type VehicleControls } from "../VehiclePhysics";
import type { VehicleSpec } from "../VehicleSpec";
import { REDLINE, SoftCar, type Obstacle, type RigidBody, type SoftCarInput } from "./SoftCar";

/** What the hull can hit: everything a rigid vehicle can, and other soft bodies. */
const HULL_MASK = CollisionMask.Vehicle | CollisionLayer.SoftVehicle;
/** Contacts slower than this are leaning, not hitting. */
const IMPACT_SPEED = 1.6;
const IMPACT_GAP = 0.12;
/** Standing still for this long with nothing asked of it, the car is held. */
const HOLD_DELAY = 0.5;
const RESTLESS = 0.0016;
/** A moving body this close wakes a parked car, metres. */
const WAKE_RANGE = 1.2;
/** Steps allowed for a freshly placed car to sink onto its springs. */
const SETTLE_STEPS = 150;

/**
 * The Mustang behind the interface every other vehicle has. The soft body decides
 * where the car is; this class reads its pose, speed and grip back out of it for the
 * camera, the audio and the HUD, and tells it what stands nearby.
 */
export class MustangPhysics extends VehiclePhysics {
  readonly car: SoftCar;
  private readonly input: SoftCarInput = {
    throttle: 0, brake: 0, steer: 0, steerRate: 2, handbrake: true, reverse: false,
  }; // prettier-ignore
  private readonly near: Obstacle[] = [];
  private readonly shapes: Collider[] = [];
  private readonly groundAt = createGroundSample();
  private stillFor = 0;
  private held = false;
  private quiet = 0;

  constructor(
    spec: VehicleSpec,
    private readonly terrain: GroundQuery,
    private readonly world: CollisionWorld,
    private readonly bus: EventBus<GameEvents>,
    private readonly self: unknown,
    private readonly callsign: string,
  ) {
    super(spec, terrain, world, bus, self, callsign);
    this.car = new SoftCar(terrain);
  }

  /** The ground under a point, as the tyres feel it. */
  readonly groundHeight = (x: number, z: number): number => {
    this.terrain.sample(x, z, this.groundAt);
    return this.groundAt.height;
  };

  /** Engine speed over the redline, for the engine note. */
  override get rpmFraction(): number {
    return clamp(this.car.rpm / REDLINE, 0, 1);
  }

  /** Back on its wheels, straightened out, and settled on its springs. */
  override place(x: number, z: number, yaw: number): void {
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    const height = (along: number, across: number) => {
      // across is to the car's right, which is (-cos, sin) in the game's XZ.
      this.terrain.sample(x + s * along - c * across, z + c * along + s * across, this.groundAt);
      return this.groundAt.height;
    };
    const [a, b, t] = [this.spec.frontAxle, this.spec.rearAxle, this.spec.track / 2];
    const [fl, fr, rl, rr] = [height(a, -t), height(a, t), height(b, -t), height(b, t)];
    const front = (fl + fr) / 2;
    const rear = (rl + rr) / 2;
    const pitch = Math.atan2(front - rear, a - b);
    const bank = Math.atan2((fr + rr) / 2 - (fl + rl) / 2, 2 * t);
    // Columns: forward, up, right.
    const f = [s * Math.cos(pitch), Math.sin(pitch), c * Math.cos(pitch)];
    let r = [-c * Math.cos(bank), Math.sin(bank), s * Math.cos(bank)];
    const d = r[0] * f[0] + r[1] * f[1] + r[2] * f[2];
    r = r.map((v, i) => v - f[i] * d);
    const l = Math.hypot(r[0], r[1], r[2]);
    r = r.map((v) => v / l);
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const y = rear + ((front - rear) * -b) / (a - b);
    this.car.place(x, y + 0.004, z, [f[0], u[0], r[0], f[1], u[1], r[1], f[2], u[2], r[2]]);
    Object.assign(this.input, { throttle: 0, brake: 1, steer: 0, handbrake: true, reverse: false });
    this.gatherNear(0);
    for (let i = 0; i < SETTLE_STEPS; i++) {
      this.car.step(SIMULATION.fixedTimeStep, this.input, this.near);
      if (i > 60 && this.car.restlessness < RESTLESS * 0.2) break;
    }
    this.car.freeze();
    this.read(0);
    this.steerAngle = 0;
    this.storePrevious();
    this.interpolate(1);
    this.held = true;
    this.awake = false;
    this.stillFor = 0;
  }

  override wake(): void {
    super.wake();
    this.held = false;
    this.stillFor = 0;
  }

  override footprint(out: OrientedBox): OrientedBox {
    super.footprint(out);
    if (!this.car) return out;
    // Follow the car as it is: shorter after a wall, and anywhere it may roll to.
    const { x } = this.car.lattice;
    const [c, s] = [out.cos, out.sin];
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; // prettier-ignore
    for (let i = 0; i < x.length; i += 3) {
      const [dx, dz] = [x[i] - this.x, x[i + 2] - this.z];
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (lx < x0) x0 = lx;
      if (lx > x1) x1 = lx;
      if (lz < z0) z0 = lz;
      if (lz > z1) z1 = lz;
    }
    const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    out.x = this.x + mx * c + mz * s;
    out.z = this.z - mx * s + mz * c;
    // The skin stands a little proud of the outermost nodes.
    out.hx = Math.max(0.6, (x1 - x0) / 2 + 0.07);
    out.hz = Math.max(1, (z1 - z0) / 2 + 0.09);
    return out;
  }

  /** Something is moving close by: a parked car has to feel it arrive. */
  disturbed(): boolean {
    if (this.car.struck) return true;
    const { lo, hi } = this.car;
    const n = this.world.near(
      lo[0] - WAKE_RANGE, lo[2] - WAKE_RANGE, hi[0] + WAKE_RANGE, hi[2] + WAKE_RANGE,
      CollisionLayer.Vehicle | CollisionLayer.SoftVehicle, this.self, this.shapes,
    ); // prettier-ignore
    for (let i = 0; i < n; i++) {
      const other = physicsOf(this.shapes[i].owner);
      if (other && other.awake && other.speed > 0.3) return true;
    }
    return false;
  }

  private gatherNear(dt: number): void {
    const { lo, hi, velocity: u } = this.car;
    const reach = 0.35 + Math.hypot(u[0], u[2]) * dt;
    const n = this.world.near(lo[0] - reach, lo[2] - reach, hi[0] + reach, hi[2] + reach, HULL_MASK, this.self, this.shapes); // prettier-ignore
    this.near.length = 0;
    for (let i = 0; i < n; i++) {
      const shape = this.shapes[i];
      if (shape.y0 > hi[1] + 0.4 || shape.y1 < lo[1] - 0.4) continue;
      const other = physicsOf(shape.owner);
      this.near.push({
        shape,
        rigid: other && !(other instanceof MustangPhysics) ? (other as RigidBody) : null,
        soft: other instanceof MustangPhysics ? other.car : null,
      });
    }
  }

  override step(dt: number, controls: VehicleControls, driven: boolean): void {
    this.storePrevious();
    const input = this.input;
    const { steering } = this.spec;
    const car = this.car;
    car.struck = false;
    const v = Math.abs(this.forwardSpeed);
    const lock = steering.maxAngle / (1 + v / steering.falloffSpeed);
    // Caster: once the tail steps out, the front wheels want to roll the way the car is
    // really going. That is what lets a driver catch a slide, so the keyboard gets it too.
    const drift = v > 4 ? Math.atan2(this.lateralSpeed + this.yawRate * this.spec.rearAxle, v) : 0;
    const beyond = Math.sign(drift) * Math.max(0, Math.abs(drift) - 0.07);
    const caster = clamp(-1.5 * beyond, -0.5, 0.5) * clamp((v - 4) / 5, 0, 1);
    const grip = 1 - clamp(Math.abs(beyond) / 0.3, 0, 0.8);
    const wanted = clamp(controls.steer, -1, 1) * lock * grip + caster;
    input.steer = clamp(wanted, -steering.maxAngle, steering.maxAngle);
    input.steerRate = Math.abs(input.steer) < Math.abs(car.steer) ? steering.returnRate : steering.rate;
    input.throttle = clamp(controls.throttle, 0, 1);
    input.brake = clamp(controls.brake, 0, 1);
    input.handbrake = controls.handbrake;
    input.reverse = controls.reverse;

    if (this.held) {
      if (input.throttle > 0.02 || this.disturbed()) this.held = false;
      else {
        // Standing still: only the front wheels follow the steering wheel.
        car.turnWheels(input, dt);
        car.freeze();
        car.rpm += (750 - car.rpm) * Math.min(1, dt * 6);
        this.settle();
        if (!driven) this.awake = false;
        return;
      }
    }
    this.gatherNear(dt);
    car.step(dt, input, this.near, SIMULATION.worldBoundary);
    this.read(dt);

    this.quiet = Math.max(0, this.quiet - dt);
    if (car.impact > IMPACT_SPEED && this.quiet === 0) {
      this.quiet = IMPACT_GAP;
      const body = car.impactBody;
      const owner = body ? (body.shape.owner as { id?: string } | null) : null;
      const vehicle = !!body && (!!body.rigid || !!body.soft);
      this.bus.emit("impact", {
        x: car.impactAt[0],
        y: car.impactAt[1],
        z: car.impactAt[2],
        speed: car.impact,
        vehicleId: this.callsign,
        ...(body ? { other: vehicle ? "vehicle" : "world" } : {}),
        ...(vehicle && owner?.id ? { otherVehicleId: owner.id } : {}),
      } as GameEvents["impact"]);
    }

    const idle = input.throttle < 0.02 && car.restlessness < RESTLESS;
    this.stillFor = idle ? this.stillFor + dt : 0;
    if (this.stillFor > HOLD_DELAY) {
      this.held = true;
      car.freeze();
      this.settle();
    }
  }

  private settle(): void {
    this.vx = this.vz = this.vy = 0;
    this.yawRate = this.pitchRate = this.rollRate = 0;
    this.forwardSpeed = this.lateralSpeed = 0;
    this.longitudinalAccel = this.lateralAccel = 0;
    this.slip = 0;
    this.steerAngle = -this.car.steer;
  }

  /** The rigid frame the rest of the game sees, from the lattice's best fit. */
  private read(dt: number): void {
    const { car } = this;
    const { rot: r, centre: c, restCentre: o } = car.lattice;
    this.x = c[0] - (r[0] * o[0] + r[1] * o[1] + r[2] * o[2]);
    this.y = c[1] - (r[3] * o[0] + r[4] * o[1] + r[5] * o[2]);
    this.z = c[2] - (r[6] * o[0] + r[7] * o[1] + r[8] * o[2]);
    const [yaw, pitch, roll] = [this.yaw, this.pitch, this.roll];
    this.yaw = Math.atan2(r[0], r[6]);
    this.pitch = Math.asin(clamp(r[3], -1, 1));
    this.roll = Math.atan2(-r[5], r[4]);
    const u = car.velocity;
    this.vx = u[0];
    this.vy = u[1];
    this.vz = u[2];
    const s = Math.sin(this.yaw);
    const k = Math.cos(this.yaw);
    const along = this.vx * s + this.vz * k;
    if (dt > 0) {
      this.yawRate = wrapAngle(this.yaw - yaw) / dt;
      this.pitchRate = (this.pitch - pitch) / dt;
      this.rollRate = wrapAngle(this.roll - roll) / dt;
      this.longitudinalAccel = clamp((along - this.forwardSpeed) / dt, -14, 14);
      this.lateralAccel = clamp(this.yawRate * along, -14, 14);
    }
    this.forwardSpeed = along;
    this.lateralSpeed = this.vx * k - this.vz * s;
    this.steerAngle = -car.steer;
    this.gear = this.input.reverse && along < 0.3 ? -1 : car.gear + 1;
    let touching = 0;
    let slip = 0;
    car.wheels.forEach((w, i) => {
      if (w.load > 200) touching++;
      this.wheelSpin[i] = w.spin;
      this.wheelOffset[i] = w.pose[1] - this.spec.tyreRadius;
      this.wheelSurface[i] = w.ground.kind;
      slip = Math.max(slip, w.load > 200 ? clamp(w.slip - 0.85, 0, 4) * 2.2 : 0);
    });
    this.contact = touching / 4;
    this.slip = slip;
    this.rearSurface = this.wheelSurface[2];
  }
}

function physicsOf(owner: unknown): VehiclePhysics | null {
  if (typeof owner !== "object" || owner === null || !("physics" in owner)) return null;
  const p = (owner as { physics: unknown }).physics;
  return p instanceof VehiclePhysics ? p : null;
}
