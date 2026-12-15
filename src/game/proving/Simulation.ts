import { PlayerController, createMoveIntent } from "../player/PlayerController";
import { SIMULATION } from "../config";
import { EventBus } from "../core/EventBus";
import type { GameEvents } from "../core/events";
import { clamp, wrapAngle } from "../core/math";
import { InputState } from "../core/Input";
import { Vehicle } from "../vehicles/Vehicle";
import { VehicleController } from "../vehicles/VehicleController";
import { VehicleMaterialLibrary } from "../vehicles/VehicleMaterials";
import { UTILITY_4X4 } from "../vehicles/VehicleSpec";
import type { VehiclePhysics } from "../vehicles/VehiclePhysics";
import { CollisionLayer, type Contact } from "../world/colliders";
import { Course, LAP, locate, point, projection, Obstacle, exercises, type Mode } from "./Course";
import { Structure, wheels, type Joint, type Part } from "./Structure";
import { pursuitModule } from "./pursuit.generated";

export const VERSION = "svs-coast/1";
export const DT = SIMULATION.fixedTimeStep;
const shifts = [0, 8, 15, 23, 32, 41];
const redline = [0, 11, 19, 28, 38, 47, 55];
const driver = new WebAssembly.Instance(
  new WebAssembly.Module(Uint8Array.from(atob(pursuitModule), (c) => c.charCodeAt(0))),
).exports as {
  target: (
    gap: number,
    separation: number,
    lane: number,
    speed: number,
    side: number,
    cooldown: number,
  ) => number;
  speed: () => number;
  attack: () => number;
};

export type Fragment = {
  part: Part | "steel" | "pole";
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  spin: number;
  rate: number;
  mass: number;
  age: number;
  radius: number;
  sleep: boolean;
};
export type Slick = { x: number; y: number; z: number; age: number; burning: boolean };

export class Car {
  readonly body = new Structure();
  readonly car: Vehicle;
  readonly materials: VehicleMaterialLibrary | null;
  readonly controller = new VehicleController();
  readonly road = projection();
  readonly fragments: Fragment[] = [];
  readonly slicks: Slick[] = [];
  manual = false;
  tc = true;
  abs = true;
  absActive = false;
  tcActive = false;
  gear = 1;
  rpm = 800;
  temp = 86;
  fuel = 63;
  leak = 0;
  fire = 0;
  heat = 0;
  scraping = false;
  disabled = false;
  cooldown = 0;
  attacking = false;
  lastImpact = 0;
  material = "steel";
  private drip = 0;
  private readonly normal = { x: 0, z: 0 };
  private ignition = 0;
  private readonly drive = { x: 0, y: 0 };
  constructor(
    readonly run: Run,
    readonly id: string,
    readonly patrol = 0,
    readonly lane = 0,
  ) {
    this.materials = run.rendered ? new VehicleMaterialLibrary() : null;
    const spec = structuredClone(UTILITY_4X4);
    Object.assign(spec.engine, {
      maxForce: 20400,
      power: 382000,
      topSpeed: 53,
      shiftSpeeds: shifts,
    });
    this.car = new Vehicle(
      spec,
      {
        callsign: id,
        paint: patrol ? "#182237" : id === "V3-07" ? "#ec4924" : lane < 0 ? "#f3d68e" : "#7aa3ad",
        rear: "hardtop",
        roof: "bare",
        canvas: "#30343b",
        stripe: patrol ? "#e9edee" : "#f9e8c5",
      },
      {
        ground: run.course,
        collision: run.course.world,
        events: run.events,
        materials: this.materials,
        deformable: true,
      },
    );
    this.car.autonomous = id !== "V3-07";
    this.car.driven = !this.car.autonomous;
    this.p.dynamics = {
      grip: [1, 1, 1, 1],
      sag: [0, 0, 0, 0],
      contact: (k, v, other) => this.contact(k, v, other),
      landing: (speed) => {
        this.body.strike(0, 0.4, this.p.pitch > 0 ? -1.48 : 1.47, 0, 1, 0, speed * 1.35);
      },
    };
  }
  get p() {
    return this.car.physics;
  }
  place(x: number, z: number, yaw = 0, speed = 0) {
    this.car.place(x, z, yaw);
    this.p.forwardSpeed = speed;
    this.p.vx = Math.sin(yaw) * speed;
    this.p.vz = Math.cos(yaw) * speed;
    locate(x, z, this.road);
  }
  private hit(k: Contact, v: number, sign: number) {
    const p = this.p,
      c = Math.cos(p.yaw),
      s = Math.sin(p.yaw);
    const dx = k.px - p.x,
      dz = k.pz - p.z,
      nx = sign * (c * k.nx - s * k.nz),
      nz = sign * (s * k.nx + c * k.nz);
    // Vertical offset of the contact drives angular suspension response.
    const height = clamp((k.collider?.y1 ?? p.y + 0.82) - p.y - 0.15, 0.42, 0.84);
    this.body.strike(
      clamp(dx * c - dz * s, -1, 1),
      height,
      clamp(dx * s + dz * c, -2.44, 2.44),
      nx,
      0,
      nz,
      v,
    );
    p.pitchRate -= nz * v * 0.055;
    p.rollRate -= nx * v * 0.075;
    this.lastImpact = v;
    if (this.patrol) {
      this.cooldown = 3;
      this.attacking = false;
    }
    if (v > 9) this.heat = Math.max(this.heat, 0.8);
  }
  private contact(k: Contact, v: number, other: VehiclePhysics | null) {
    const prop = k.collider?.owner;
    const obstacle = prop instanceof Obstacle ? prop : null;
    this.material = obstacle?.kind ?? "vehicle";
    if (other) {
      const peer = this.run.cars.find((c) => c.p === other)!;
      peer.material = "vehicle";
      if (this.attacking || peer.attacking) this.run.pitContacts++;
      this.hit(k, v * 0.58, 1);
      peer.hit(k, v * 0.58, -1);
      return 1.12;
    }
    if (obstacle && v >= obstacle.threshold) {
      obstacle.collider.enabled = false;
      this.run.broken.push(obstacle);
      const pole = obstacle.kind === "pole";
      this.fragment({
        part: pole ? "pole" : "steel",
        x: obstacle.x,
        y: obstacle.y + 0.65,
        z: obstacle.z,
        vx: -k.nx * v * 0.32,
        vy: 2.5,
        vz: -k.nz * v * 0.32,
        yaw: pole ? Math.atan2(-k.nx, -k.nz) : obstacle.yaw,
        spin: 0,
        rate: pole ? 2.6 : 4,
        mass: pole ? 94 : 136,
        radius: 0.23,
        age: 0,
        sleep: false,
      });
      this.hit(k, Math.min(v, obstacle.threshold) * 0.9, 1);
      return Math.min(0.65, (obstacle.threshold * 0.6) / v);
    }
    const soft = this.material === "tyres";
    this.hit(k, v * (soft ? 0.42 : 1), 1);
    return soft ? 1.36 : 1.105;
  }

  private fragment(f: Fragment) {
    if (this.fragments.length >= 24) this.fragments.shift();
    this.fragments.push(f);
  }
  private release = (n: Joint) => {
    const p = this.p,
      s = Math.sin(p.yaw),
      c = Math.cos(p.yaw),
      dx = n.x * c + n.z * s,
      dz = n.z * c - n.x * s;
    this.fragment({
      part: n.part!,
      x: p.x + dx,
      y: p.y + n.y,
      z: p.z + dz,
      vx: p.vx + dz * p.yawRate + c * n.vx + s * n.vz,
      vy: p.vy + n.vy,
      vz: p.vz - dx * p.yawRate + c * n.vz - s * n.vx,
      yaw: p.yaw,
      spin: 0,
      rate: (Math.sign(n.x || n.z) * 85) / n.mass,
      mass: n.mass,
      radius: wheels.includes(n.part!) ? 0.4 : 0.16,
      age: 0,
      sleep: false,
    });
  };
  private looseParts() {
    for (let i = this.fragments.length - 1; i >= 0; i--) {
      const f = this.fragments[i];
      f.age += DT;
      if (f.age > 15) {
        this.fragments.splice(i, 1);
        continue;
      }
      if (f.sleep) continue;
      f.vy -= 9.81 * DT;
      f.x += f.vx * DT;
      f.z += f.vz * DT;
      f.y += f.vy * DT;
      f.spin += f.rate * DT;
      if (f.part === "pole") f.spin = Math.min(Math.PI / 2, f.spin);
      // Debris has no vehicle mask and cannot kick its former owner.
      // Once clear of the mount, resolve against the track and solid props.
      if (
        f.age > 0.08 &&
        this.run.course.world.resolveCircle(
          f,
          f.radius,
          f.y - f.radius,
          f.y + f.radius,
          CollisionLayer.Structure | CollisionLayer.Prop,
          null,
          this.normal,
          2,
        )
      ) {
        const m = Math.hypot(this.normal.x, this.normal.z) || 1;
        const nx = this.normal.x / m,
          nz = this.normal.z / m;
        const bounce = Math.min(0, f.vx * nx + f.vz * nz) * 1.3;
        f.vx -= nx * bounce;
        f.vz -= nz * bounce;
      }
      const ground = this.run.course.heightAt(f.x, f.z) + f.radius;
      if (f.y <= ground) {
        f.y = ground;
        f.vy = Math.abs(f.vy) * 0.28;
        const drag = 1 - DT * (f.mass > 80 ? 7 : 4);
        f.vx *= drag;
        f.vz *= drag;
        f.rate *= drag;
        if (Math.hypot(f.vx, f.vz, f.vy) < 0.16) f.sleep = true;
      }
    }
  }

  // A damaged tank feeds a finite trail. Heat can ignite a previously cold spill.
  private fluids() {
    const d = this.body.damage;
    this.leak = this.fuel > 0 ? Math.max(d.tank, clamp((d.front - 0.76) * 3.8, 0, 1)) : 0;
    this.heat = Math.max(0, this.heat - DT);
    if (this.leak > 0) {
      this.fuel = Math.max(0, this.fuel - DT * (1.1 + 2.5 * this.leak + (this.fire ? 4 : 0)));
      if ((this.heat > 0 && this.leak > 0.65) || this.scraping || this.temp > 118)
        this.ignition += DT;
      if (this.ignition > 0.45 || this.fire > 0) this.fire += DT;
      this.drip -= DT;
      if (this.drip <= 0) {
        const zOffset = d.tank > 0 ? -1.65 : 1.45;
        const x = this.p.x + Math.sin(this.p.yaw) * zOffset,
          z = this.p.z + Math.cos(this.p.yaw) * zOffset;
        if (this.slicks.length >= 48) this.slicks.shift();
        this.slicks.push({
          x,
          z,
          y: this.run.course.heightAt(x, z) + 0.025,
          age: 0,
          burning: this.fire > 0,
        });
        this.drip = 0.115;
      }
    }
    for (let i = this.slicks.length - 1; i >= 0; i--) {
      const spot = this.slicks[i];
      spot.age += DT;
      if (spot.age > 5) {
        this.slicks.splice(i, 1);
        continue;
      }
      if (!spot.burning && this.fire > 0 && spot.age < 1.5) spot.burning = true;
    }
  }
  steerAI() {
    const p = this.p,
      player = this.run.player;
    this.cooldown = Math.max(0, this.cooldown - DT);
    let lane = this.lane,
      speed = this.lane < 0 ? 17 : 22;
    const r = this.road;
    if (this.patrol) {
      const q = player.road;
      const gap = wrapGap(q.s - r.s);
      lane = clamp(
        driver.target(
          gap,
          r.lane - q.lane,
          q.lane,
          Math.max(0, player.p.forwardSpeed),
          this.patrol,
          this.cooldown,
        ),
        -4,
        4,
      );
      speed = driver.speed();
      this.attacking = !!driver.attack();
      if (this.attacking) this.run.attackTime += DT;
    }
    const ahead = point(r.s + Math.max(12, p.speed * 0.8), lane);
    const bend = Math.abs(wrapAngle(point(r.s + 48).yaw - r.yaw));
    speed = Math.min(speed, Math.sqrt(245 / Math.max(0.08, bend)));
    for (const car of this.run.cars) {
      if (car === this || (this.patrol && car === player)) continue;
      const gap = wrapGap(car.road.s - r.s);
      if (gap > 0 && gap < 95 && Math.abs(car.road.lane - r.lane) < 2.35) {
        // Reserve ten metres plus braking distance for the closing speed.
        const lead = Math.max(0, car.p.forwardSpeed);
        const safe = Math.sqrt(lead * lead + 2 * 6 * Math.max(0, gap - 10));
        speed = Math.min(speed, safe, Math.max(0, lead + (gap - 8) * 0.9));
      }
    }
    // Pursuit uses lateral error feedback instead of snapping to a target pose.
    const heading = this.patrol
      ? r.yaw + Math.atan2(lane - r.lane, this.attacking ? 4 : Math.max(6, p.speed * 0.51))
      : Math.atan2(ahead.x - p.x, ahead.z - p.z);
    this.drive.x = clamp(
      wrapAngle(p.yaw - heading) * (this.attacking ? 7 : 3.1) + p.yawRate * 0.34,
      -1,
      1,
    );
    this.drive.y = clamp((speed - p.forwardSpeed) * 0.49, -1, 1);
    if (
      Math.abs(r.lane) > 5.6 ||
      Math.abs(wrapAngle(r.yaw - p.yaw)) > 1.2 ||
      (speed === 0 && p.forwardSpeed < 1)
    )
      this.controller.applyStop(this.car.controls);
    else this.controller.updateAxes(DT, this.drive, false, p.forwardSpeed, this.car.controls);
  }
  step() {
    const car = this.car,
      p = this.p,
      d = this.body.damage,
      u = car.controls;
    const v = Math.max(0, p.forwardSpeed);
    if (!this.manual) {
      this.gear = 1;
      while (this.gear < 6 && v > shifts[this.gear]) this.gear++;
    }
    const ratio = v / redline[this.gear];
    this.rpm = clamp(800 + ratio * 5900 + u.throttle * 420, 800, 6800);
    this.temp = clamp(
      this.temp +
        DT *
          (d.cooling * (2 + u.throttle * 4) +
            Math.min(12, this.fire * 5) -
            (this.temp - 86) * (1 - d.cooling) * 0.12),
      86,
      150,
    );
    const power = clamp(1 - (this.temp - 102) / 44, 0, 1);
    let grip = 0,
      lost = 0;
    for (let i = 0; i < 4; i++) {
      const flat = d.wheels[i] > 0.6,
        gone = this.body.released.has(wheels[i]);
      if (gone) lost++;
      p.dynamics!.sag[i] = gone ? 0.23 : flat ? 0.105 : 0;
      grip += p.dynamics!.grip[i] = gone ? 0.03 : 1 - d.wheels[i] * 0.68;
    }
    grip /= 4;
    this.scraping =
      (lost > 0 || (this.body.released.has("nose") && d.front > 0.82)) &&
      p.speed > 1.5 &&
      p.contact > 0.25;
    this.disabled =
      lost >= 2 || this.fire > 0.08 || this.fuel <= 0 || power <= 0 || this.body.broken > 23;
    this.fluids();
    car.health = this.fire > 0.08 ? 0 : Math.max(1, 100 - d.cooling * 46 - (this.temp - 86));
    const loose = p.rearSurface === "gravel";
    const limit = grip * (loose ? 0.65 : 0.96);
    this.absActive = this.abs && u.brake > limit && v > 2;
    this.tcActive = this.tc && u.throttle > limit && v < 18 && !u.reverse;
    if (this.absActive) u.brake = limit;
    if (this.tcActive) u.throttle = limit;
    if (!this.tc && u.throttle > limit && v < 18) {
      p.dynamics!.grip[2] *= 0.55;
      p.dynamics!.grip[3] *= 0.55;
      u.throttle *= 0.86;
    }
    if (!this.abs && u.brake > limit) for (let i = 0; i < 4; i++) p.dynamics!.grip[i] *= 0.65;
    const engine = car.spec.engine;
    engine.maxForce =
      20400 * power * grip * (u.reverse ? 1 : clamp(1 + ratio - (this.gear - 1) * 0.15, 0.26, 1));
    engine.power = 382000 * power * grip;
    if (this.disabled || (!u.reverse && ratio > 1)) u.throttle = 0;
    u.steer += 0.19 * (d.wheels[0] - d.wheels[1]);
    u.brake = Math.min(1, u.brake + (1 - grip) * 0.26 + (this.scraping ? 0.15 : 0));
    this.car.fixedStep(DT);
    this.body.step(DT, p.lateralAccel, p.longitudinalAccel, this.release);
    if (this.body.yielded > 0) {
      const n = this.body.nodes;
      const front = clamp(2.39 - (n[24].z + n[25].z) / 2, 0, 0.64),
        rear = clamp((n[0].z + n[1].z) / 2 + 2.39, 0, 0.64);
      car.spec.collider.halfLength = 2.44 - (front + rear) / 2;
      car.spec.collider.centerZ = 0.01 + (rear - front) / 2;
    }
    this.looseParts();
    locate(p.x, p.z, this.road);
  }
  dispose() {
    this.car.dispose();
    this.materials?.dispose();
  }
}
function wrapGap(gap: number) {
  return ((gap + 1.5 * LAP) % LAP) - LAP / 2;
}

export class Run {
  readonly walker: PlayerController;
  private readonly intent = createMoveIntent();
  footHeading = 0;
  readonly events = new EventBus<GameEvents>();
  readonly cars: Car[] = [];
  readonly broken: Obstacle[] = [];
  readonly input = new InputState();
  private readonly axes = { x: 0, y: 0 };
  player!: Car;
  time = 0;
  progress = 0;
  finished = 0;
  pitContacts = 0;
  attackTime = 0;
  slow = false;
  scale = 1;
  accumulator = 0;
  elapsed = 0;
  constructor(
    readonly mode: Mode,
    readonly rendered = false,
    readonly course = new Course(),
  ) {
    this.walker = new PlayerController(course.world, course, this.events);
    this.reset();
    const patrol = mode === "pursuit";
    const count = mode === "traffic" ? 6 : patrol ? 2 : 0;
    for (let i = 0; i < count; i++) {
      const lane = i % 2 ? -1.85 : 1.85;
      const car = new Car(
        this,
        (patrol ? "PD-" : "SF-") + (i + 1),
        patrol ? Math.sign(lane) : 0,
        lane,
      );
      const at = point(patrol ? -18 - i * 16 : 38 + i * 44, lane);
      car.place(at.x, at.z, at.yaw, patrol ? 28 : 14);
      this.cars.push(car);
    }
  }
  reset() {
    this.player?.dispose();
    this.input.releaseAll();
    this.slow = false;
    this.scale = 1;
    this.accumulator =
      this.elapsed =
      this.progress =
      this.time =
      this.finished =
      this.pitContacts =
      this.attackTime =
        0;
    for (const prop of this.broken) prop.collider.enabled = true;
    this.broken.length = 0;
    this.player = this.cars[0] = new Car(this, "V3-07");
    const start = exercises[this.mode];
    // Leave other cars exactly where they are even if one occupied the grid.
    let z: number = start.z;
    while (this.cars.some((c) => c !== this.player && Math.hypot(c.p.x - start.x, c.p.z - z) < 6))
      z -= 7;
    this.player.place(start.x, z, 0, this.mode === "pursuit" ? 18 : 0);
    this.walker.teleport(start.x - 1.72, z, 0);
    this.footHeading = 0;
  }
  interact() {
    const a = this.player,
      p = a.p;
    if (p.speed > 0.85) return false;
    if (a.car.driven) {
      this.footHeading = p.yaw;
      this.walker.teleport(p.x - 1.72 * Math.cos(p.yaw), p.z + 1.72 * Math.sin(p.yaw), p.yaw);
    } else if (Math.hypot(p.x - this.walker.position.x, p.z - this.walker.position.z) > 3.4)
      return false;
    a.car.driven = !a.car.driven;
    a.car.setDoor(1, !a.car.driven);
    this.input.releaseAll();
    return true;
  }
  advance(seconds: number) {
    const delta = Math.min(SIMULATION.maxFrameDelta, seconds);
    this.scale += ((this.slow ? 0.16 : 1) - this.scale) * (1 - Math.exp(-10 * delta));
    this.accumulator += delta * this.scale;
    let steps = 0;
    while (this.accumulator + 1e-10 >= DT && steps < SIMULATION.maxSubSteps) {
      this.tick();
      this.accumulator -= DT;
      steps++;
    }
    this.accumulator = Math.max(0, this.accumulator);
    this.elapsed = steps * DT;
    return this.accumulator / DT;
  }
  get missedCourse() {
    return (
      this.mode === "trial" &&
      !this.finished &&
      (Math.abs(this.player.road.lane) > 5.55 ||
        Math.abs(wrapGap(this.player.road.s - this.progress)) >= 10)
    );
  }
  tick() {
    const a = this.player;
    if (a.car.driven)
      a.controller.update(
        DT,
        this.input,
        this.input.moveAxes(this.axes),
        a.p.forwardSpeed,
        a.car.controls,
      );
    else {
      a.controller.applyParked(a.car.controls);
      const { x, y } = this.input.moveAxes(this.axes);
      const c = Math.cos(this.footHeading),
        s = Math.sin(this.footHeading);
      this.intent.dirX = y * s - x * c;
      this.intent.dirZ = y * c + x * s;
      this.intent.magnitude = Math.hypot(x, y);
      this.walker.fixedStep(DT, this.intent);
    }
    for (const c of this.cars) if (c !== a) c.steerAI();
    for (const c of this.cars) c.step();
    if (this.mode === "trial" && !this.finished && (this.time > 0 || a.p.speed > 0.01)) {
      this.time += DT;
      // Advance through successive ten-metre windows. Backtracking and
      // re-entering the apron cannot award the same section twice.
      const delta = wrapGap(a.road.s - this.progress);
      if (Math.abs(a.road.lane) <= 5.55 && Math.abs(delta) < 10)
        this.progress = Math.max(0, this.progress + delta);
      if (this.progress >= LAP) {
        this.progress = LAP;
        this.finished = this.time;
      }
    } else if (this.mode !== "trial") this.time += DT;
  }
  dispose() {
    for (const o of this.broken) o.collider.enabled = true;
    for (const c of this.cars) c.dispose();
    this.events.clear();
  }
}
