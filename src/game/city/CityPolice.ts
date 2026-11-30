import { RandomStream, hashString } from "@/lib/freeroam/rng";
import type { Perception } from "../freeroam/Perception";
import { AiDriver, type DriverWorld } from "../freeroam/Traffic";
import { RESPONSE_UNIT } from "../freeroam/fleet";
import { RoadNetwork } from "../freeroam/Roads";
import { Walker, type WalkerDeps } from "../freeroam/Walker";
import type { DamageSource, HitZone } from "../freeroam/types";
import type { Vehicle } from "../vehicles/Vehicle";
import type { VehicleManager } from "../vehicles/VehicleManager";
import { POLICE_ENTRIES, SIDEWALK, streetRoute, type Pt } from "./streets";

/**
 * The San Fierro police.
 *
 * Officers on the beat walk the avenue. When the wanted level rises,
 * cruisers come in from a street out of the player's sight, sirens on, and
 * chase along the street grid. Their crews get out when they are close: at
 * one or two stars officers run in to make an arrest; from three stars they
 * hold back and shoot. Lose them — out of sight long enough for the stars to
 * drain — and they go back to their rounds. Everything they do follows from
 * what they can see and the seeded random stream, never the clock.
 */

export type OfficerState = "riding" | "beat" | "chase" | "search" | "return";

const STATE_WORDS: Record<OfficerState, string> = {
  riding: "in a cruiser",
  beat: "walking the beat",
  chase: "running to arrest",
  search: "searching",
  return: "returning to the cruiser",
};

const OFFICER_HEALTH = 70;
const SPEED = { beat: 1.4, jog: 3.6, run: 5.3 } as const;
/** Nobody is seen farther than this, in the city's light. */
const SIGHT = 95;
/** How many cruisers are on the job, by stars. */
const CRUISERS_FOR = [0, 1, 2, 3, 4, 4, 4];

/** What the police may ask of the world. */
export interface PoliceWorld {
  stars: number;
  now: number;
  perception: Perception;
  player: { x: number; y: number; z: number; speed: number; vehicle: Vehicle | null; alive: boolean };
  /** Last place anyone in uniform saw the player, if known. */
  lastKnown: { x: number; z: number; valid: boolean };
  drivers: DriverWorld;
  /** An officer or cruiser can see the player now. */
  onSeen: () => void;
  /** An officer fired at the player. */
  onShot: (officer: Officer, hit: boolean, distance: number) => void;
}

export class Officer extends Walker {
  officerState: OfficerState;
  cruiser: Cruiser | null;
  /** Foot beat: back and forth between two points. */
  readonly beat: [Pt, Pt] | null;
  private beatLeg = 1;
  targetX = 0;
  targetZ = 0;
  sees = false;
  cooldown = 0;
  lostFor = 0;
  timer = 0;
  private waypoints: Pt[] = [];
  private waypointIndex = 0;
  private replanIn = 0;
  private downFor = 0;
  private readonly rng: RandomStream;

  constructor(id: string, deps: WalkerDeps, seed: number, beat: [Pt, Pt] | null) {
    super(id, "security", "Police officer", OFFICER_HEALTH, deps);
    this.beat = beat;
    this.cruiser = null;
    this.officerState = beat ? "beat" : "riding";
    this.rng = new RandomStream(seed);
  }

  get state(): string {
    if (!this.alive) return "incapacitated";
    if (this.down) return "knocked down";
    if (this.officerState === "chase" && this.hostile && this.sees) return "in pursuit";
    return STATE_WORDS[this.officerState];
  }

  restart(): void {
    this.alive = true;
    this.down = false;
    this.health = this.maxHealth;
    this.hostile = false;
    this.sees = false;
    this.cooldown = this.lostFor = this.timer = this.downFor = 0;
    this.waypoints = [];
    this.officerState = this.beat ? "beat" : "riding";
    if (this.beat) {
      this.place(this.beat[0].x, this.beat[0].z, 0);
      this.activate();
    } else this.deactivate();
  }

  damage(amount: number, source: DamageSource, _zone: HitZone): void {
    if (!this.alive) return;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) {
      this.down = true;
      this.hostile = false;
      this.vx = this.vz = 0;
      this.incapacitate();
      return;
    }
    if (source.kind !== "world") {
      this.targetX = source.x;
      this.targetZ = source.z;
    }
  }

  /** Bowled over (a punch, a bumper): on the ground for a moment. */
  knockDown(seconds: number, vx: number, vz: number): void {
    if (!this.alive) return;
    this.down = true;
    this.downFor = seconds;
    this.vx = vx;
    this.vz = vz;
  }

  /** Out of a cruiser's door at (x, z). */
  dismount(x: number, z: number, yaw: number): void {
    if (this.officerState !== "riding") return;
    this.place(x, z, yaw);
    this.officerState = "chase";
    this.hostile = true;
    this.activate();
  }

  board(): void {
    this.officerState = "riding";
    this.hostile = false;
    this.deactivate();
  }

  private canSee(w: PoliceWorld): boolean {
    const p = w.player;
    if (!p.alive) return false;
    const dx = p.x - this.x;
    const dz = p.z - this.z;
    const d = Math.hypot(dx, dz);
    if (d > SIGHT) return false;
    if (d > 10 && (Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz) / d < 0.35) return false;
    return w.perception.lineOfSight(this.x, this.y + 1.6, this.z, p.x, p.y + 1.2, p.z, p.vehicle);
  }

  /** One AI tick (30 Hz). */
  tick(dt: number, w: PoliceWorld): void {
    if (!this.alive || this.officerState === "riding") return;
    if (this.down) {
      this.downFor -= dt;
      this.vx *= 0.85;
      this.vz *= 0.85;
      this.integrate(dt);
      if (this.downFor <= 0) {
        this.down = false;
        if (w.stars > 0) this.officerState = "chase";
      }
      return;
    }
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.sees = this.canSee(w);
    const p = w.player;
    if (this.sees) {
      this.lostFor = 0;
      w.onSeen();
    } else this.lostFor += dt;
    if (w.stars > 0 && this.sees && (this.officerState === "beat" || this.officerState === "search")) {
      this.officerState = "chase";
    }
    if (w.stars === 0 && this.officerState !== "beat") {
      this.hostile = false;
      this.officerState = this.cruiser ? "return" : "beat";
    }
    this.hostile = w.stars > 0 && this.officerState === "chase";

    switch (this.officerState) {
      case "beat": {
        if (!this.beat) return;
        const goal = this.beat[this.beatLeg];
        if (this.goTo(dt, goal.x, goal.z, SPEED.beat)) {
          this.beatLeg = 1 - this.beatLeg;
          this.timer = 2 + this.rng.float() * 4;
        }
        return;
      }
      case "chase": {
        const dx = p.x - this.x;
        const dz = p.z - this.z;
        const d = Math.hypot(dx, dz);
        if (this.sees) {
          this.targetX = p.x;
          this.targetZ = p.z;
        } else if (w.lastKnown.valid && this.lostFor < 1) {
          this.targetX = w.lastKnown.x;
          this.targetZ = w.lastKnown.z;
        }
        const shooting = w.stars >= 3 && this.sees;
        if (shooting) {
          // Hold a firing distance, close in on someone who walks into arm's reach.
          if (d > 14) this.goTo(dt, p.x, p.z, SPEED.run);
          else if (d < 2.5 && !p.vehicle) this.goTo(dt, p.x, p.z, SPEED.jog);
          else this.walk(0, 0, 0, 14, dt);
          this.face(dx, dz, dt);
          if (d < 55 && this.cooldown <= 0) this.fire(w, d);
        } else if (this.sees && p.vehicle && d > 30 && this.cruiser && !this.cruiser.vehicle.wrecked) {
          // They drove off: back to the car.
          this.officerState = "return";
        } else {
          const arrived = this.goTo(dt, this.targetX, this.targetZ, this.sees ? SPEED.run : SPEED.jog);
          if (arrived && !this.sees) {
            this.officerState = "search";
            this.timer = 6;
          }
        }
        return;
      }
      case "search": {
        this.timer -= dt;
        this.walk(0, 0, 0, 12, dt);
        this.yaw += dt * 1.4;
        if (this.timer <= 0) this.officerState = this.cruiser ? "return" : "beat";
        return;
      }
      case "return": {
        const car = this.cruiser;
        if (!car || car.vehicle.wrecked) {
          this.officerState = this.beat ? "beat" : "search";
          this.timer = 4;
          return;
        }
        const ph = car.vehicle.physics;
        if (this.goTo(dt, ph.x + Math.cos(ph.yaw) * 1.8, ph.z - Math.sin(ph.yaw) * 1.8, SPEED.run)) this.board();
        return;
      }
    }
  }

  private face(dx: number, dz: number, dt: number): void {
    let d = Math.atan2(dx, dz) - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += Math.max(-8 * dt, Math.min(8 * dt, d));
  }

  private goTo(dt: number, tx: number, tz: number, speed: number): boolean {
    const d = Math.hypot(tx - this.x, tz - this.z);
    if (d < 1.1) {
      this.walk(0, 0, 0, 14, dt);
      return true;
    }
    this.replanIn -= dt;
    if (this.replanIn <= 0) {
      this.replanIn = 1.5;
      this.waypoints = streetRoute({ x: this.x, z: this.z }, { x: tx, z: tz });
      this.waypointIndex = 0;
    }
    let gx = tx;
    let gz = tz;
    while (this.waypointIndex < this.waypoints.length - 1) {
      const wp = this.waypoints[this.waypointIndex];
      if (Math.hypot(wp.x - this.x, wp.z - this.z) > 1.6) break;
      this.waypointIndex++;
    }
    const wp = this.waypoints[this.waypointIndex];
    if (wp && this.waypointIndex < this.waypoints.length - 1) {
      gx = wp.x;
      gz = wp.z;
    }
    const dl = Math.hypot(gx - this.x, gz - this.z) || 1;
    this.walk((gx - this.x) / dl, (gz - this.z) / dl, speed, 14, dt, 12);
    return false;
  }

  private fire(w: PoliceWorld, distance: number): void {
    const p = w.player;
    this.cooldown = w.stars >= 5 ? 0.75 : w.stars >= 4 ? 0.95 : 1.2;
    let chance = 0.55 - 0.007 * distance - 0.04 * p.speed + 0.035 * w.stars;
    if (p.vehicle) chance *= 0.6;
    chance = Math.max(0.06, Math.min(0.7, chance));
    w.onShot(this, this.rng.float() < chance, distance);
  }
}

export interface Cruiser {
  readonly vehicle: Vehicle;
  readonly driver: AiDriver;
  readonly crew: Officer[];
  /** On a call (lights and siren on). */
  active: boolean;
  /** Pulling away after the stars are gone. */
  leaving: boolean;
  replanIn: number;
}

const POOL = 4;
/** Where idle cruisers wait, off the map and out of sight. */
const GARAGE = (i: number) => ({ x: 240 + i * 12, z: -200 });

export class CityPolice {
  readonly cruisers: Cruiser[] = [];
  readonly officers: Officer[] = [];
  /** Everyone in uniform who is out on foot right now. */
  readonly live: Officer[] = [];
  private dispatchIn = 0;
  private callsigns = 0;
  private readonly roads = new RoadNetwork([[0, 0], [0, 1]], []);

  constructor(
    private readonly vehicles: VehicleManager,
    private readonly deps: WalkerDeps,
    private readonly seed = 0x9019,
  ) {
    const beats: [Pt, Pt][] = [
      [
        { x: -SIDEWALK + 0.5, z: 20 },
        { x: -SIDEWALK + 0.5, z: 140 },
      ],
      [
        { x: SIDEWALK - 0.5, z: 210 },
        { x: SIDEWALK - 0.5, z: 90 },
      ],
    ];
    beats.forEach((b, i) => this.officers.push(this.recruit(`beat-${i}`, b)));
    for (let i = 0; i < POOL; i++) this.cruisers.push(this.buildCruiser());
    this.reset();
  }

  private recruit(id: string, beat: [Pt, Pt] | null): Officer {
    return new Officer(id, this.deps, (this.seed ^ hashString(id)) >>> 0, beat);
  }

  private buildCruiser(): Cruiser {
    const n = this.callsigns++;
    const g = GARAGE(n);
    const vehicle = this.vehicles.spawn(
      RESPONSE_UNIT,
      { callsign: `SFPD-${n + 1}`, paint: "#15181d", canvas: "#1b2733", rear: "hardtop", roof: "bare", stripe: "#f1efe8" },
      g.x,
      g.z,
      0,
    );
    const driver = new AiDriver(vehicle, this.roads, 16);
    const crew = [0, 1].map((k) => {
      const o = this.recruit(`unit-${n}-${k}`, null);
      this.officers.push(o);
      return o;
    });
    const car: Cruiser = { vehicle, driver, crew, active: false, leaving: false, replanIn: 0 };
    for (const o of crew) o.cruiser = car;
    return car;
  }

  /** Is this one of the pursuit cruisers on a call (lights and siren on)? */
  responding(v: Vehicle): boolean {
    const car = this.cruisers.find((c) => c.vehicle === v);
    return !!car && car.active && !car.leaving;
  }

  isCruiser(v: Vehicle): boolean {
    return this.cruisers.some((c) => c.vehicle === v);
  }

  /** The player took a cruiser: it is theirs now; a new one joins the pool. */
  release(v: Vehicle): boolean {
    const i = this.cruisers.findIndex((c) => c.vehicle === v);
    if (i < 0) return false;
    const car = this.cruisers[i];
    car.driver.hold();
    v.autonomous = false;
    for (const o of car.crew) {
      o.cruiser = null;
      if (o.officerState === "riding") {
        // Thrown out as the player climbs in.
        o.dismount(v.physics.x + Math.cos(v.physics.yaw) * 1.9, v.physics.z - Math.sin(v.physics.yaw) * 1.9, 0);
      }
    }
    this.cruisers.splice(i, 1);
    this.cruisers.push(this.buildCruiser());
    return true;
  }

  reset(): void {
    this.cruisers.forEach((c, i) => this.garage(c, i));
    for (const o of this.officers) o.restart();
    this.dispatchIn = 0;
    this.refreshLive();
  }

  private garage(c: Cruiser, i: number): void {
    const g = GARAGE(i);
    c.vehicle.resetState();
    c.vehicle.place(g.x, g.z, 0);
    c.driver.reset();
    c.driver.hold();
    c.active = false;
    c.leaving = false;
    if (c.vehicle.visual) c.vehicle.visual.root.visible = false;
    for (const o of c.crew) {
      o.restart();
      o.cruiser = c;
    }
  }

  private refreshLive(): void {
    this.live.length = 0;
    for (const o of this.officers) if (o.active || (!o.alive && o.officerState !== "riding")) this.live.push(o);
  }

  /** Bring in another cruiser from a road the player cannot see, 60–150 m away. */
  private dispatch(w: PoliceWorld): void {
    const car = this.cruisers.find((c) => !c.active);
    if (!car) return;
    const p = w.player;
    let best: (typeof POLICE_ENTRIES)[number] | null = null;
    let bestD = Infinity;
    for (const e of POLICE_ENTRIES) {
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < 60 || d > 150) continue;
      if (this.vehicles.vehicles.some((v) => Math.hypot(v.physics.x - e.x, v.physics.z - e.z) < 6)) continue;
      if (w.perception.lineOfSight(p.x, p.y + 1.6, p.z, e.x, 1.2, e.z, p.vehicle)) continue;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (!best) return;
    car.vehicle.resetState();
    car.vehicle.place(best.x, best.z, best.yaw);
    if (car.vehicle.visual) car.vehicle.visual.root.visible = true;
    car.driver.reset();
    car.active = true;
    car.leaving = false;
    car.replanIn = 0;
    car.vehicle.autonomous = true;
    car.vehicle.physics.wake();
    for (const o of car.crew) {
      o.restart();
      o.cruiser = car;
    }
  }

  step(dt: number, stepIndex: number, tickEvery: number, w: PoliceWorld): void {
    if (stepIndex % tickEvery !== 0) return;
    const tickDt = dt * tickEvery;
    const p = w.player;
    // Enough cars on the job for the stars.
    const want = CRUISERS_FOR[Math.min(6, w.stars)];
    const working = this.cruisers.filter((c) => c.active && !c.leaving).length;
    this.dispatchIn -= tickDt;
    if (p.alive && working < want && this.dispatchIn <= 0) {
      this.dispatch(w);
      this.dispatchIn = 5;
    }
    this.cruisers.forEach((car, i) => this.drive(car, i, tickDt, w));
    this.refreshLive();
    for (const o of this.live) o.tick(tickDt, w);
  }

  private drive(car: Cruiser, index: number, dt: number, w: PoliceWorld): void {
    if (!car.active) return;
    const v = car.vehicle;
    const ph = v.physics;
    const p = w.player;
    const d = Math.hypot(ph.x - p.x, ph.z - p.z);
    if (w.stars === 0 && !car.leaving) car.leaving = true;
    const riding = car.crew.filter((o) => o.alive && o.officerState === "riding");
    const aboard = riding.length === car.crew.filter((o) => o.alive).length;
    if (car.leaving) {
      // Gone once everyone is aboard and nobody is looking, or it is far away.
      const unseen = !w.perception.lineOfSight(p.x, p.y + 1.6, p.z, ph.x, ph.y + 1.2, ph.z, p.vehicle);
      if ((aboard && (d > 70 || (unseen && d > 35))) || (v.wrecked && unseen && d > 40)) {
        for (const o of car.crew) if (!o.alive || o.officerState !== "riding") o.deactivate();
        this.garage(car, index);
        return;
      }
      if (aboard && !v.wrecked) {
        car.replanIn -= dt;
        if (car.replanIn <= 0) {
          car.replanIn = 2;
          const away = { x: ph.x > 0 ? 38 : -38, z: p.z > 120 ? -20 : 245 };
          car.driver.cruise = 11;
          car.driver.pursue(away.x, away.z, 3);
          car.driver.waypoints = streetRoute({ x: ph.x, z: ph.z }, away);
          car.driver.waypointIndex = 0;
        }
        car.driver.update(dt, w.drivers);
      } else car.driver.hold();
      return;
    }
    if (v.wrecked) {
      for (const o of riding) this.dismountOne(car, o);
      car.driver.hold();
      return;
    }
    // Seen from the car: the crew keeps the player in view through the windscreen and windows.
    if (p.alive && d < 80 && w.perception.lineOfSight(ph.x, ph.y + 1.4, ph.z, p.x, p.y + 1.2, p.z, v) && riding.length) {
      w.onSeen();
    }
    const close = p.vehicle ? d < 16 && p.speed < 4 : d < 18;
    if (riding.length && close && ph.speed < 3.5) {
      for (const o of riding) this.dismountOne(car, o);
    }
    if (!aboard) {
      car.driver.hold();
      return;
    }
    const target = w.lastKnown.valid ? w.lastKnown : p;
    car.replanIn -= dt;
    if (car.replanIn <= 0) {
      car.replanIn = 1;
      // Ram a car at two stars and up; pull up short of someone on foot.
      const gap = p.vehicle ? (w.stars >= 2 ? 0.5 : 4) : 6;
      car.driver.cruise = 12 + 2.2 * Math.min(5, w.stars);
      car.driver.pursue(target.x, target.z, gap);
      car.driver.waypoints = streetRoute({ x: ph.x, z: ph.z }, { x: target.x, z: target.z });
      car.driver.waypointIndex = 0;
    }
    car.driver.update(dt, w.drivers);
  }

  private dismountOne(car: Cruiser, o: Officer): void {
    const ph = car.vehicle.physics;
    const side = car.crew.indexOf(o) % 2 === 0 ? 1 : -1;
    o.dismount(ph.x + Math.cos(ph.yaw) * 1.9 * side, ph.z - Math.sin(ph.yaw) * 1.9 * side, ph.yaw);
  }

  dispose(): void {
    for (const o of this.officers) o.dispose();
    for (const c of this.cruisers) this.vehicles.despawn(c.vehicle);
    this.officers.length = 0;
    this.cruisers.length = 0;
    this.live.length = 0;
  }
}
