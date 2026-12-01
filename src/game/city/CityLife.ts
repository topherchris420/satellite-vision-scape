import { RandomStream, hashString } from "@/lib/freeroam/rng";
import type { KeyValueStorage } from "../afterhours/progress";
import { CAMERA, INTERACTION } from "../config";
import { EventBus } from "../core/EventBus";
import type { GameEvents } from "../core/events";
import { GameplayState } from "../core/GameState";
import type { InputState } from "../core/Input";
import type { Game, GameLayer } from "../Game";
import { Attention, type CrimeKind } from "../freeroam/Attention";
import { Pedestrians, TICK_EVERY, type Pedestrian, type PedSpec } from "../freeroam/Pedestrians";
import { Perception } from "../freeroam/Perception";
import { RoadNetwork } from "../freeroam/Roads";
import type { DriverWorld } from "../freeroam/Traffic";
import { createAimSample, Sidearm, SIDEARM, type AimInput } from "../freeroam/Weapons";
import { FLEET_SPECS, TRANSPORT_HAULER } from "../freeroam/fleet";
import type { DamageSource, FreeRoamEvents, Person, ShotRecord } from "../freeroam/types";
import type { InteractableProvider } from "../interaction/InteractionManager";
import type { Vehicle } from "../vehicles/Vehicle";
import { CollisionMask } from "../world/colliders";
import { RAMP_LIPS } from "../world/buildCityWorld";
import { CityPolice, type Officer, type PoliceWorld } from "./CityPolice";
import { CityTraffic } from "./CityTraffic";
import { CityMissions } from "./CityMissions";
import {
  ALL_RECEIPTS_REWARD,
  CURB,
  DROPS,
  PARKED,
  PICKUP_RESPAWN,
  PICKUPS,
  PLACES,
  PRECINCT_LOT,
  RECEIPT_REWARD,
  RECEIPTS,
  RESPRAY,
  SHOP,
  SIDEWALK,
  crowdPaths,
  type Pt,
} from "./streets";

/**
 * San Fierro street life: the open-world layer under the city's missions.
 *
 * It owns what a player of a street-crime sandbox expects from the city
 * itself — traffic to steal, a crowd that reacts, police who answer the
 * wanted level, health and armour, fists and a sidearm, pickups, a respray
 * garage, a delivery job, hidden receipts and a wallet that persists — and
 * missions sit on top of it.
 *
 * Like Free Roam it is deterministic: nothing in it reads the clock or
 * `Math.random`, so the same inputs in the same frames make the same street.
 * Presentation (audio, crowd meshes, banners) listens to `events` and to the
 * state here, and never writes back.
 *
 * With `ambient: false` it keeps only the player's own status (health,
 * wanted meter, sidearm, wallet) and an empty street, which is what the
 * headless mission tests exercise.
 */

export const LIFE_KEY = "99sure.city.life.v1";
export const START_CASH = 350;

export type Wallet = {
  version: 1;
  cash: number;
  receipts: string[];
  /** Highest Morning Rounds level completed. */
  roundsBest: number;
  /** One-time rewards already paid. */
  paid: string[];
};

export function freshWallet(): Wallet {
  return { version: 1, cash: START_CASH, receipts: [], roundsBest: 0, paid: [] };
}

export function parseWallet(raw: string | null): Wallet {
  try {
    const v = JSON.parse(raw ?? "null");
    if (v?.version !== 1 || typeof v.cash !== "number" || !Number.isFinite(v.cash)) return freshWallet();
    const ids = new Set(RECEIPTS.map((r) => r.id));
    return {
      version: 1,
      cash: Math.max(0, Math.min(99_999_999, Math.floor(v.cash))),
      receipts: Array.isArray(v.receipts) ? [...new Set<string>(v.receipts.filter((r: unknown) => ids.has(r as string)))] : [],
      roundsBest: Math.max(0, Math.min(ROUNDS_LEVELS, Math.floor(Number(v.roundsBest) || 0))),
      paid: Array.isArray(v.paid) ? v.paid.filter((p: unknown) => typeof p === "string").slice(0, 32) : [],
    };
  } catch {
    return freshWallet();
  }
}

/** Everything the street announces: Free Roam's events, and a vehicle going up in flames. */
export type CityLifeEvents = FreeRoamEvents & {
  explosion: { t: number; x: number; y: number; z: number; vehicleId: string };
};

export type Weapon = "fists" | "sidearm";
export type DownKind = "wasted" | "busted";

/** Morning Rounds: Dawn Bread's delivery job, five levels against the clock. */
export const ROUNDS_LEVELS = 5;
export interface Rounds {
  level: number;
  /** Drops in this level, and how many are done. */
  drops: number;
  done: number;
  /** Index into DROPS of the current drop. */
  target: number;
  timeLeft: number;
  earned: number;
  /** Seconds out of the van. */
  outside: number;
}

export interface CityLifeOptions {
  storage?: KeyValueStorage | null;
  /** Traffic, crowd, police, parked cars, pickups and side jobs. */
  ambient?: boolean;
}

const PLAYER_RADIUS = 0.36;
const PUNCH = { reach: 1.75, cooldown: 0.42, damage: 14 } as const;
const AUTO_TARGET = { range: 30, cone: 0.72 } as const;
const DOWN_SECONDS = 3.6;
/** A wreck burns this long before the fuel goes up. */
const FUSE = 4.5;
const BLAST = { radius: 7, people: 90, vehicles: 45 } as const;
/**
 * Ramming a job's quarry: every solid shove counts, from a 1.5 m/s closing
 * speed, so a car glued to a van's bumper can wear it down. One knock per
 * collision (contacts within the cooldown are the same knock).
 */
export const RAM = { threshold: 1.5, damage: 4, cooldown: 0.25 } as const;
const FEE = 100;

export class CityLife implements GameLayer {
  readonly events = new EventBus<CityLifeEvents>();
  readonly attention = new Attention();
  readonly perception: Perception;
  readonly ambient: boolean;
  readonly peds: Pedestrians | null = null;
  readonly traffic: CityTraffic | null = null;
  readonly police: CityPolice | null = null;
  /** Kerbside and precinct cars anyone may take. */
  readonly parked: Vehicle[] = [];
  /** Dawn Bread's second van, for Morning Rounds. */
  readonly roundsVan: Vehicle | null = null;
  /** Street jobs from the city's contacts (live streets only). */
  readonly missions: CityMissions | null = null;
  /** A story objective is running that a street job must not interrupt (set by the mission layer). */
  storyBusy: () => boolean = () => false;
  readonly sidearm = new Sidearm(new RandomStream(642));
  /** Everyone on foot who can be seen, shot or struck. */
  readonly people: Person[] = [];
  /** Vehicles the player may drive without it being theft (the field wagon, cars already taken). */
  readonly owned = new Set<Vehicle>();
  /** Vehicles nobody may take (a mission's subject). */
  readonly locked = new Set<Vehicle>();
  /** Locked vehicles that still take ramming damage (a job's quarry). */
  readonly rammable = new Set<Vehicle>();
  /** When the player last rammed each quarry. */
  private readonly rammedAt = new Map<Vehicle, number>();

  /** A job's quarry: nobody may take it, but ramming wears it down. */
  addQuarry(v: Vehicle): void {
    this.rammable.add(v);
  }

  forgetQuarry(v: Vehicle): void {
    this.rammable.delete(v);
    this.rammedAt.delete(v);
  }
  /** Told when a bullet strikes a vehicle. */
  readonly vehicleShot: ((v: Vehicle) => void)[] = [];
  wallet: Wallet;
  storageOK: boolean;
  health = 100;
  armour = 0;
  weapon: Weapon = "fists";
  /** A mission dialog is up: no weapons. */
  weaponsLocked = false;
  elapsed = 0;
  lastShot = -Infinity;
  lastPunch = -Infinity;
  /** Last time the player was hurt (HUD flash). */
  lastHurt = -Infinity;
  /** Being arrested: 0…1. */
  arrest = 0;
  down: { kind: DownKind; until: number; by: string } | null = null;
  banner: { title: string; detail: string; until: number; tone: "good" | "bad" | "info" } | null = null;
  note: { text: string; until: number } | null = null;
  rounds: Rounds | null = null;
  roundsRuns = 0;
  /** When each pickup was last taken. */
  readonly takenAt = new Map<string, number>();
  private readonly aim = createAimSample();
  private readonly aimIn: AimInput = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, aiming: false, speed: 0, grounded: true };
  private readonly drivers: DriverWorld;
  private readonly world: PoliceWorld;
  private stepIndex = 0;
  /** A witnessed crime was phoned in: the police know where to look until then. */
  private heatUntil = -Infinity;
  /** When anyone in uniform last had eyes on the player. */
  lastPoliceSight = -Infinity;
  private resprayLatch = false;
  /** A jump in progress off one of the ramps. */
  private stunt: { vehicle: Vehicle; ramp: number; x: number; z: number; air: number; peak: number; landing: number } | null = null;
  /** Stunt jumps landed this session. */
  stunts = 0;
  /** The last jump landed: how far, how long, off which ramp (an index into RAMPS) and in what. */
  lastStunt: { distance: number; air: number; ramp: number; vehicle: Vehicle } | null = null;
  /** When each wreck caught fire; -1 once it has blown. */
  private readonly burning = new Map<Vehicle, number>();
  private lastStruck = -Infinity;
  private wantedBefore = 0;
  private readonly unsubscribe: (() => void)[] = [];
  private readonly removeLayer: () => void;
  private readonly previousFilter: Game["interaction"]["enterFilter"];
  private disposed = false;

  constructor(
    readonly game: Game,
    private readonly options: CityLifeOptions = {},
  ) {
    this.ambient = options.ambient ?? false;
    this.perception = new Perception(game.collision, game.ground);
    const storage = options.storage ?? null;
    this.storageOK = !!storage;
    let raw: string | null = null;
    try {
      raw = storage?.getItem(LIFE_KEY) ?? null;
    } catch {
      this.storageOK = false;
    }
    this.wallet = parseWallet(raw);
    const deps = { collision: game.collision, ground: game.ground };
    if (this.ambient) {
      this.traffic = new CityTraffic(game.vehicles);
      this.police = new CityPolice(game.vehicles, deps);
      for (const [x, z, yaw] of PARKED) this.parked.push(this.spawnParked(x, z, yaw, this.parked.length));
      for (const [i, [x, z, yaw]] of PRECINCT_LOT.entries()) {
        const v = game.vehicles.spawn(
          FLEET_SPECS.response,
          { callsign: `SFPD-L${i + 1}`, paint: "#15181d", canvas: "#1b2733", rear: "hardtop", roof: "bare", stripe: "#f1efe8" },
          x,
          z,
          yaw,
        );
        game.vehicleController.applyParked(v.controls);
        this.parked.push(v);
      }
      this.roundsVan = game.vehicles.spawn(
        TRANSPORT_HAULER,
        { callsign: "DAWN-2", paint: "#e4ad50", rear: "canopy", canvas: "#a4512e", roof: "bare" },
        CURB,
        17,
        0,
      );
      game.vehicleController.applyParked(this.roundsVan.controls);
      this.owned.add(this.roundsVan);
      const peds = new Pedestrians(deps);
      const specs: PedSpec[] = crowdPaths().map((p) => ({ ...p, style: hashString(p.id) }));
      const drivers: PedSpec[] = this.traffic.cars.map((c, i) => {
        const x = c.vehicle.physics.x < 0 ? -SIDEWALK : SIDEWALK;
        const z = 20 + ((i * 37) % 200);
        return { id: c.driverId, path: [[x, z], [x, z + 30]], style: hashString(c.driverId), role: "walker" };
      });
      peds.build(specs, 0x5ff1, drivers);
      peds.refreshActivation(game.player.position.x, game.player.position.z);
      (this as { peds: Pedestrians | null }).peds = peds;
      this.previousFilter = game.interaction.enterFilter;
      game.interaction.enterFilter = this.mayEnter;
      game.interaction.providers.push(this.counter);
    } else this.previousFilter = game.interaction.enterFilter;
    this.drivers = {
      collision: game.collision,
      roads: new RoadNetwork([[0, 0], [0, 1]], []),
      vehicles: game.vehicles.vehicles,
      people: this.people,
      walker: null,
    };
    this.world = {
      stars: 0,
      now: 0,
      perception: this.perception,
      player: { x: 0, y: 0, z: 0, speed: 0, vehicle: null, alive: true },
      lastKnown: this.attention.lastKnown,
      drivers: this.drivers,
      onSeen: () => {
        const p = this.playerPosition();
        this.lastPoliceSight = this.elapsed;
        this.attention.seen(p.x, p.z, this.elapsed);
      },
      onShot: (o, hit, d) => this.officerShot(o, hit, d),
    };
    this.attention.onChange = (c) => {
      this.events.emit("attention", { t: this.elapsed, ...c });
      if (c.level > c.previous) {
        const p = this.playerPosition();
        this.peds?.panic(p.x, p.z, 30);
      }
    };
    const on = <K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void) =>
      this.unsubscribe.push(game.events.on(type, fn));
    on("impact", (e) => this.onImpact(e));
    on("stateChange", (e) => {
      if (e.from === GameplayState.OnFoot && e.to === GameplayState.EnteringVehicle) this.onBeginEnter();
    });
    on("land", (e) => {
      if (e.speed > 9) this.damagePlayer((e.speed - 9) * 4, "fall");
    });
    this.removeLayer = game.addLayer(this);
    this.refreshPeople();
    if (this.ambient) (this as { missions: CityMissions | null }).missions = new CityMissions(this);
  }

  private spawnParked(x: number, z: number, yaw: number, i: number): Vehicle {
    const looks = [
      { kind: "utility", paint: "#7a8b99", rear: "hardtop", roof: "bare" },
      { kind: "scout", paint: "#c4492f", rear: "open", roof: "open" },
      { kind: "utility", paint: "#efe9dc", rear: "canopy", roof: "rack" },
      { kind: "hauler", paint: "#5e6f52", rear: "tray", roof: "bare" },
      { kind: "scout", paint: "#2a4f7c", rear: "hardtop", roof: "bare" },
    ] as const;
    const l = looks[i % looks.length];
    const v = this.game.vehicles.spawn(
      FLEET_SPECS[l.kind],
      { callsign: `SF-P${i + 1}`, paint: l.paint, canvas: "#3d3f3a", rear: l.rear, roof: l.roof },
      x,
      z,
      yaw,
    );
    this.game.vehicleController.applyParked(v.controls);
    return v;
  }

  // --- Status ------------------------------------------------------------------------

  get cash(): number {
    return this.wallet.cash;
  }

  /** Wanted stars: six span the whole meter. */
  get stars(): number {
    return Math.min(6, Math.ceil(this.attention.meter));
  }

  /** The police have lost sight of the player (the stars flash). */
  get searching(): boolean {
    return this.stars > 0 && this.elapsed - this.lastPoliceSight > 1.2 && this.elapsed > this.heatUntil;
  }

  get alive(): boolean {
    return this.down === null;
  }

  get canEquip(): boolean {
    return this.alive && !this.weaponsLocked && this.game.interaction.state === GameplayState.OnFoot;
  }

  get vehicle(): Vehicle | null {
    return this.game.interaction.driven;
  }

  playerPosition(): { x: number; y: number; z: number } {
    const v = this.game.interaction.vehicle;
    if (v && this.game.interaction.state !== GameplayState.OnFoot) return v.physics;
    return this.game.player.position;
  }

  /** The drop the player is driving to on Morning Rounds. */
  get dropPoint(): (typeof DROPS)[number] | null {
    return this.rounds ? DROPS[this.rounds.target] : null;
  }

  /** Where the street wants the player: the Morning Rounds drop or the current job's destination. */
  get objective(): Pt | null {
    return this.dropPoint ?? this.missions?.destination ?? null;
  }

  /** Pickups lying in the street now. */
  available(id: string): boolean {
    const t = this.takenAt.get(id);
    return t === undefined || this.elapsed - t >= PICKUP_RESPAWN;
  }

  /** Response units on a call (their sirens sound where they are): presentation reads this. */
  readonly unitsOnCall = (): { id: string; x: number; y: number; z: number }[] => {
    const out: { id: string; x: number; y: number; z: number }[] = [];
    for (const c of this.police?.cruisers ?? [])
      if (this.police!.responding(c.vehicle) && !c.vehicle.wrecked) {
        const r = c.vehicle.physics.render;
        out.push({ id: c.vehicle.id, x: r.x, y: r.y, z: r.z });
      }
    return out;
  };

  announce(title: string, detail = "", seconds = 3.2, tone: "good" | "bad" | "info" = "good"): void {
    this.banner = { title, detail, until: this.elapsed + seconds, tone };
  }

  tell(text: string, seconds = 3.5): void {
    this.note = { text, until: this.elapsed + seconds };
  }

  earn(amount: number): void {
    if (amount <= 0) return;
    this.wallet.cash = Math.min(99_999_999, this.wallet.cash + Math.floor(amount));
    this.save();
  }

  /** Pay a one-time reward (a filed case). Returns whether it was paid now. */
  payOnce(id: string, amount: number, title: string, detail = ""): boolean {
    if (this.wallet.paid.includes(id)) return false;
    this.wallet.paid.push(id);
    this.earn(amount);
    this.announce(title, `+$${amount}${detail ? " · " + detail : ""}`, 4.5);
    return true;
  }

  private save(): void {
    const storage = this.options.storage;
    if (!storage || !this.storageOK) return;
    try {
      storage.setItem(LIFE_KEY, JSON.stringify(this.wallet));
    } catch {
      this.storageOK = false;
    }
  }

  // --- Weapons -------------------------------------------------------------------------

  cycleWeapon(): void {
    if (!this.canEquip) return;
    this.weapon = this.weapon === "fists" ? "sidearm" : "fists";
    this.syncWeapon(false);
  }

  private syncWeapon(aimHeld: boolean): void {
    const armed = this.weapon === "sidearm" && this.canEquip;
    this.game.storySidearmDrawn = armed;
    this.game.storyAiming = armed && aimHeld;
  }

  update(_dt: number, input: InputState): void {
    if (this.disposed) return;
    if (input.wasPressed("weaponNext")) this.cycleWeapon();
    this.syncWeapon(input.isDown("aim") || input.virtual.aim);
    if (!this.alive) return;
    if (input.wasPressed("job")) this.toggleRounds();
    const attack = input.wasPressed("fire") || input.virtual.fire;
    if (!attack || !this.canEquip) return;
    if (this.weapon === "sidearm") this.fire();
    else if (input.wasPressed("fire") || this.elapsed - this.lastPunch > PUNCH.cooldown) this.punch();
  }

  /** The nearest person in front worth turning a gun or fist on: officers first. */
  private autoTarget(range: number, cone: number): Person | null {
    const p = this.game.player.position;
    const yaw = this.game.storyAiming ? this.game.camera.yaw : this.game.player.yaw;
    const fx = Math.sin(yaw),
      fz = Math.cos(yaw);
    let best: Person | null = null;
    let bestScore = Infinity;
    for (const q of this.people) {
      if (!q.active || !q.alive || q.down) continue;
      const dx = q.x - p.x,
        dz = q.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.2) continue;
      const facing = (fx * dx + fz * dz) / d;
      if (facing < cone) continue;
      if (!this.perception.lineOfSight(p.x, p.y + 1.5, p.z, q.x, q.y + 1.3, q.z)) continue;
      const score = d * (2 - facing) * (q.hostile ? 0.5 : 1);
      if (score < bestScore) {
        bestScore = score;
        best = q;
      }
    }
    return best;
  }

  private fire(): void {
    const { player, camera, collision, ground } = this.game;
    const input = this.aimIn;
    input.x = player.position.x;
    input.y = player.position.y;
    input.z = player.position.z;
    input.yaw = camera.yaw;
    input.pitch = camera.pitch;
    input.aiming = this.game.storyAiming;
    input.speed = player.speed;
    input.grounded = player.grounded;
    if (!input.aiming) {
      // Hip fire turns to the nearest person in front of Christopher, as a lock-on would.
      const t = this.autoTarget(AUTO_TARGET.range, AUTO_TARGET.cone);
      const rx = -Math.cos(player.yaw),
        rz = Math.sin(player.yaw);
      const cx = input.x + rx * CAMERA.aim.shoulder;
      const cz = input.z + rz * CAMERA.aim.shoulder;
      const cy = input.y + CAMERA.onFoot.pivotHeight;
      if (t) {
        input.yaw = Math.atan2(t.x - cx, t.z - cz);
        input.pitch = Math.atan2(cy - (t.y + 1.25), Math.hypot(t.x - cx, t.z - cz));
        player.yaw = Math.atan2(t.x - input.x, t.z - input.z);
      } else {
        input.yaw = player.yaw;
        input.pitch = 0.04;
      }
    }
    const result = this.sidearm.fire({ collision, ground, people: this.people }, input, this.elapsed, "human", this.aim);
    if (!result.fired) {
      if (result.reason === "empty") {
        this.events.emit("dryFire", { t: this.elapsed });
        if (this.sidearm.reserve <= 0) this.tell("Out of ammunition. Ammo boxes are hidden in the alleys.");
      }
      return;
    }
    this.lastShot = this.elapsed;
    const p = player.position;
    this.events.emit("shot", result.shot);
    const hit = result.hit;
    if (hit.kind === "person" && hit.person) {
      const q = hit.person;
      const wasAlive = q.alive;
      q.damage(result.damage, { kind: "player", source: "human", x: p.x, z: p.z }, hit.zone ?? "body");
      const killed = wasAlive && !q.alive;
      this.events.emit("personHit", {
        t: this.elapsed,
        id: q.id,
        kind: q.kind,
        damage: result.damage,
        zone: hit.zone ?? "body",
        by: { kind: "player", source: "human", x: p.x, z: p.z },
        killed,
      });
      const cop = q.kind === "security";
      this.crime(cop ? (killed ? "security_killed" : "security_shot") : killed ? "pedestrian_killed" : "pedestrian_shot", true);
    } else if (hit.kind === "vehicle" && hit.vehicle) {
      hit.vehicle.damage(6);
      for (const fn of this.vehicleShot) fn(hit.vehicle);
    }
    this.peds?.hear(p.x, p.z, SIDEARM.noiseRadius);
    this.traffic?.scare(p.x, p.z, 45);
    this.crime("gunshot", this.witnessedAt(p.x, p.y + 1.4, p.z));
  }

  private punch(): void {
    this.lastPunch = this.elapsed;
    // The swing is seen whether or not it lands (presentation reads the serial).
    const swing = this.game.storyPunch;
    swing.serial++;
    swing.side = swing.side === 1 ? 0 : 1;
    const p = this.game.player.position;
    const q = this.autoTarget(PUNCH.reach + 0.6, 0.35);
    if (!q || Math.hypot(q.x - p.x, q.z - p.z) > PUNCH.reach) return;
    this.game.player.yaw = Math.atan2(q.x - p.x, q.z - p.z);
    const dx = q.x - p.x,
      dz = q.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const source: DamageSource = { kind: "player", source: "human", x: p.x, z: p.z };
    const wasAlive = q.alive;
    q.damage(PUNCH.damage, source, "body");
    if (q.alive) {
      const push = 2.6;
      if (q.kind === "security") (q as Officer).knockDown(1.1, (dx / d) * push, (dz / d) * push);
      else (q as Pedestrian).knockDown(1.5, (dx / d) * push, (dz / d) * push, source);
    }
    const killed = wasAlive && !q.alive;
    this.events.emit("personHit", { t: this.elapsed, id: q.id, kind: q.kind, damage: PUNCH.damage, zone: "body", by: source, killed });
    this.peds?.panic(q.x, q.z, 12);
    this.crime(q.kind === "security" ? "security_shot" : "assault", true);
  }

  // --- Crimes, witnesses, damage -------------------------------------------------------

  /** The traffic world for a job's own drivers: every vehicle, every person, the player on foot. */
  get driverWorld(): DriverWorld {
    return this.drivers;
  }

  /**
   * Somebody called it in: at least `stars`, the police told where the
   * player is, and the report fresh for a while.
   */
  alert(stars: number): void {
    const p = this.playerPosition();
    const want = Math.max(0, stars - 0.6);
    if (this.attention.meter < want) this.attention.add(want - this.attention.meter, "reported", this.elapsed);
    this.attention.seen(p.x, p.z, this.elapsed);
    this.heatUntil = Math.max(this.heatUntil, this.elapsed + 12);
  }

  /** A crime at the player's position (missions report theirs here too). */
  report(kind: CrimeKind, witnessed: boolean): void {
    this.crime(kind, witnessed);
  }

  private crime(kind: CrimeKind, witnessed: boolean): void {
    const p = this.playerPosition();
    this.attention.report(kind, witnessed, p.x, p.z, this.elapsed);
    if (witnessed) this.heatUntil = Math.max(this.heatUntil, this.elapsed + 10);
  }

  /** Could anyone in the street see this spot? */
  witnessedAt(x: number, y: number, z: number): boolean {
    if (this.peds && this.peds.witnesses(x, y, z, 40, this.perception) > 0) return true;
    for (const o of this.police?.live ?? []) {
      if (!o.alive || o.down || Math.hypot(o.x - x, o.z - z) > 70) continue;
      if (this.perception.lineOfSight(o.x, o.y + 1.6, o.z, x, y, z)) return true;
    }
    return false;
  }

  damagePlayer(amount: number, by: string): void {
    if (!this.alive || amount <= 0) return;
    const soaked = Math.min(this.armour, amount);
    this.armour -= soaked;
    this.health = Math.max(0, this.health - (amount - soaked));
    this.lastHurt = this.elapsed;
    this.events.emit("playerDamaged", { t: this.elapsed, amount, by, health: this.health });
    if (this.health <= 0) this.goDown("wasted", by);
  }

  private officerShot(o: Officer, hit: boolean, distance: number): void {
    const p = this.playerPosition();
    const v = this.vehicle;
    const ox = o.x,
      oy = o.y + 1.4,
      oz = o.z;
    let tx = p.x - ox,
      ty = p.y + (v ? 1.1 : 1.2) - oy,
      tz = p.z - oz;
    if (!hit) {
      // A miss goes past, a body's width or two off.
      const side = (hashString(`${o.id}:${Math.round(this.elapsed * 30)}`) % 2 ? 1 : -1) * 1.4;
      tx += (tz / (distance || 1)) * side;
      tz -= (tx / (distance || 1)) * side;
      ty += 0.5;
    }
    const len = Math.hypot(tx, ty, tz) || 1;
    const shot: ShotRecord = {
      t: this.elapsed,
      shooter: o.id,
      source: "security",
      ox,
      oy,
      oz,
      dx: tx / len,
      dy: ty / len,
      dz: tz / len,
      hit: hit ? (v ? "vehicle" : "person") : "world",
      distance: hit ? len : Math.min(80, len + 12),
      targetId: hit ? "player" : null,
      zone: hit && !v ? "body" : null,
      aimErrorDeg: null,
      hadTarget: true,
      hitCivilian: false,
    };
    this.events.emit("shot", shot);
    this.peds?.hear(ox, oz, 60);
    if (!hit) return;
    if (v) {
      v.damage(4);
      this.damagePlayer(2, "police");
    } else this.damagePlayer(9, "police");
  }

  private goDown(kind: DownKind, by: string): void {
    if (this.down) return;
    this.down = { kind, until: this.elapsed + DOWN_SECONDS, by };
    this.arrest = 0;
    this.game.storySidearmDrawn = this.game.storyAiming = false;
    this.game.lockMovement("city-down", true);
    const v = this.game.interaction.vehicle;
    if (v && this.game.interaction.state !== GameplayState.OnFoot) {
      // Pulled out (or thrown clear) beside the vehicle.
      const c = Math.cos(v.physics.yaw),
        s = Math.sin(v.physics.yaw);
      let x = v.physics.x + c * 2.3,
        z = v.physics.z - s * 2.3;
      if (this.game.collision.overlapCircle(x, z, 0.4, 0.2, 1.7, CollisionMask.Character, v)) {
        x = v.physics.x - c * 2.3;
        z = v.physics.z + s * 2.3;
      }
      this.game.interaction.reset();
      v.driven = false;
      this.game.vehicleController.applyParked(v.controls);
      this.game.teleportPlayer(x, z, v.physics.yaw);
    }
    if (this.rounds) this.endRounds("The round is off.", false);
    this.events.emit("playerDown", { t: this.elapsed, by });
    this.announce(kind === "wasted" ? "KNOCKED OUT" : "ARRESTED", "", DOWN_SECONDS, "bad");
  }

  private respawn(): void {
    const down = this.down!;
    const at = down.kind === "wasted" ? PLACES.clinic : PLACES.precinct;
    const fee = Math.min(this.wallet.cash, FEE);
    this.wallet.cash -= fee;
    this.save();
    this.health = 100;
    if (down.kind === "wasted") this.armour = 0;
    // Weapons stay with the clinic or the evidence locker; the magazine is gone.
    this.sidearm.ammo = 0;
    this.sidearm.reserve = 0;
    this.weapon = "fists";
    this.attention.reset();
    this.heatUntil = -Infinity;
    this.police?.reset();
    this.arrest = 0;
    this.down = null;
    this.game.lockMovement("city-down", false);
    this.game.teleportPlayer(at.x, at.z, at.yaw);
    this.announce(
      down.kind === "wasted" ? "PATCHED UP" : "RELEASED",
      `${at.label} · −$${fee}`,
      4,
      "info",
    );
    this.events.emit("playerRespawned", { t: this.elapsed });
  }

  /** A mission put the player back at a checkpoint: a clean slate on the street. */
  revive(): void {
    this.down = null;
    this.game.lockMovement("city-down", false);
    this.health = 100;
    this.arrest = 0;
    this.attention.reset();
    this.heatUntil = -Infinity;
    this.sidearm.reset(new RandomStream(642));
    this.weapon = "fists";
    this.game.storySidearmDrawn = this.game.storyAiming = false;
    this.lastShot = -Infinity;
    this.police?.reset();
    if (this.rounds) this.rounds = null;
    this.missions?.cancel();
  }

  // --- Vehicles ------------------------------------------------------------------------

  private readonly mayEnter = (v: Vehicle): boolean => {
    if (this.locked.has(v) || !this.alive) return false;
    // Standing at your own car's door, E means your car, not the stranger's pulling up beside it.
    if (!this.owned.has(v) && this.ownedInReach()) return false;
    if (v.wrecked && v.physics.speed > 1) return false;
    if (this.police?.responding(v) && v.autonomous) return v.physics.speed < 2;
    // Traffic can be taken once it has stopped (step out in front of it).
    return v.physics.speed < 1.2;
  };

  private ownedReachAt = -1;
  private ownedReach = false;
  /** Is Christopher at the door of one of his own cars (standing still)? Then E means that car. */
  ownedInReach(): boolean {
    if (this.ownedReachAt === this.elapsed) return this.ownedReach;
    this.ownedReachAt = this.elapsed;
    const p = this.game.player.position;
    const near = this.game.vehicles.nearest(p.x, p.z, INTERACTION.enterRange, (v) => this.owned.has(v) && !this.locked.has(v));
    this.ownedReach = !!near && near.physics.speed < 1.2;
    return this.ownedReach;
  }

  private onBeginEnter(): void {
    const v = this.game.interaction.vehicle;
    if (!v || this.owned.has(v)) return;
    this.owned.add(v);
    const p = this.game.player.position;
    const traffic = this.traffic?.release(v);
    if (traffic) {
      const ph = v.physics;
      const c = Math.cos(ph.yaw),
        s = Math.sin(ph.yaw);
      const lx = v.spec.collider.halfWidth + 1.2;
      this.peds?.eject(traffic.driverId, ph.x + lx * c + 0.4 * s, ph.z - lx * s + 0.4 * c, ph.yaw, p.x, p.z);
      this.refreshPeople();
      this.crime("vehicle_stolen", true);
      this.events.emit("vehicleStolen", { t: this.elapsed, vehicleId: v.id, witnessed: true });
      return;
    }
    if (this.police?.release(v)) {
      this.refreshPeople();
      this.crime("security_shot", true);
      this.events.emit("vehicleStolen", { t: this.elapsed, vehicleId: v.id, witnessed: true });
      return;
    }
    if (this.parked.includes(v) || v.spec === FLEET_SPECS.response) {
      const seen = this.witnessedAt(v.physics.x, 1.2, v.physics.z);
      this.crime("vehicle_stolen", seen);
      this.events.emit("vehicleStolen", { t: this.elapsed, vehicleId: v.id, witnessed: seen });
    }
  }

  private onImpact(e: GameEvents["impact"]): void {
    if (!e.other || e.vehicleId === null) return;
    const mine = this.game.interaction.vehicle;
    const playerCar = mine && mine.driven ? mine : null;
    const involved = playerCar && (e.vehicleId === playerCar.id || e.otherVehicleId === playerCar.id);
    if (involved && playerCar && e.other === "vehicle") {
      const otherId = e.vehicleId === playerCar.id ? e.otherVehicleId : e.vehicleId;
      const quarry = this.game.vehicles.vehicles.find((v) => v.id === otherId && this.rammable.has(v));
      if (quarry && e.speed > RAM.threshold && this.elapsed - (this.rammedAt.get(quarry) ?? -Infinity) >= RAM.cooldown) {
        this.rammedAt.set(quarry, this.elapsed);
        quarry.damage((e.speed - RAM.threshold) * RAM.damage);
      }
    }
    if (involved && playerCar && e.speed > 5) {
      playerCar.damage((e.speed - 5) * 2);
      this.damagePlayer(e.speed - 5, "collision");
      if (e.other === "vehicle") {
        const otherId = e.vehicleId === playerCar.id ? e.otherVehicleId : e.vehicleId;
        const other = this.game.vehicles.vehicles.find((v) => v.id === otherId);
        if (other && !this.rammable.has(other) && !this.locked.has(other) && !this.owned.has(other)) other.damage((e.speed - 4) * 2);
        const cop = other && this.police?.isCruiser(other);
        this.crime(cop ? "security_shot" : "vehicle_crash", cop || this.witnessedAt(e.x, e.y + 1, e.z));
        this.traffic?.scare(e.x, e.z, 25);
      }
      return;
    }
    // Traffic shunting traffic.
    if (this.ambient && e.speed > 4) {
      const v = this.game.vehicles.vehicles.find((x) => x.id === e.vehicleId);
      if (v && !this.locked.has(v) && !this.owned.has(v)) v.damage((e.speed - 4) * 1.6);
    }
  }

  /** Bodies and bumpers: people struck by vehicles, and the player run down on foot. */
  private strikes(dt: number): void {
    const onFoot = this.game.interaction.state === GameplayState.OnFoot;
    const p = this.game.player.position;
    const mine = this.game.interaction.driven;
    for (const v of this.game.vehicles.vehicles) {
      const ph = v.physics;
      if (ph.speed < 3) continue;
      const c = Math.cos(ph.yaw),
        s = Math.sin(ph.yaw);
      const col = v.spec.collider;
      const inside = (x: number, z: number, r: number) => {
        const dx = x - ph.x,
          dz = z - ph.z;
        if (dx * dx + dz * dz > 30) return false;
        const lx = dx * c - dz * s;
        const lz = dx * s + dz * c;
        return Math.abs(lx) < col.halfWidth + r && Math.abs(lz - col.centerZ) < col.halfLength + r;
      };
      if (onFoot && this.alive && v !== mine && inside(p.x, p.z, PLAYER_RADIUS) && this.elapsed - this.lastStruck > 1.2) {
        this.lastStruck = this.elapsed;
        this.damagePlayer((ph.speed - 2) * 3.2, "vehicle");
      }
      for (const o of this.police?.live ?? []) {
        if (!o.active || !o.alive || o.down || !inside(o.x, o.z, o.radius)) continue;
        const wasAlive = o.alive;
        o.damage(ph.speed * 3.5, { kind: "vehicle", id: v.id, driver: v === mine ? "player" : "ai", source: "human", x: ph.x, z: ph.z }, "body");
        if (o.alive) o.knockDown(2.2, ph.vx * 0.6, ph.vz * 0.6);
        if (v === mine) this.crime(wasAlive && !o.alive ? "security_killed" : "security_shot", true);
      }
    }
    void dt;
  }

  private onPedestrianHit = (ped: Pedestrian, vehicle: Vehicle, speed: number): void => {
    const ph = vehicle.physics;
    const playerDriven = vehicle === this.game.interaction.driven;
    const source: DamageSource = { kind: "vehicle", id: vehicle.id, driver: playerDriven ? "player" : "ai", source: "human", x: ph.x, z: ph.z };
    const wasAlive = ped.alive;
    if (speed > 3) ped.damage(speed * 4, source, "body");
    if (ped.alive) ped.knockDown(2.4, ph.vx * 0.7, ph.vz * 0.7, source);
    this.events.emit("personHit", { t: this.elapsed, id: ped.id, kind: ped.kind, damage: speed * 4, zone: "body", by: source, killed: wasAlive && !ped.alive });
    if (playerDriven) {
      this.crime(wasAlive && !ped.alive ? "pedestrian_killed" : "pedestrian_run_over", this.witnessedAt(ped.x, ped.y + 1, ped.z));
      this.peds?.panic(ped.x, ped.z, 25);
    }
  };

  // --- Per step ------------------------------------------------------------------------

  private refreshPeople(): void {
    this.people.length = 0;
    for (const p of this.peds?.live ?? []) this.people.push(p);
    for (const o of this.police?.live ?? []) this.people.push(o);
  }

  fixedStep(dt: number): void {
    if (this.disposed) return;
    this.elapsed += dt;
    this.stepIndex++;
    const game = this.game;
    this.sidearm.update(this.elapsed, dt);
    const onFoot = game.interaction.state === GameplayState.OnFoot;
    const pos = this.playerPosition();
    // A vehicle left running by a reset or a respawn is parked, not driven by nobody.
    for (const v of game.vehicles.vehicles) {
      if (v.driven && v !== game.interaction.vehicle) {
        v.driven = false;
        game.vehicleController.applyParked(v.controls);
      }
    }
    const stars = this.stars;
    this.world.stars = this.alive ? stars : 0;
    this.world.now = this.elapsed;
    const wp = this.world.player;
    wp.x = pos.x;
    wp.y = pos.y;
    wp.z = pos.z;
    wp.speed = onFoot ? game.player.speed : (game.interaction.vehicle?.physics.speed ?? 0);
    wp.vehicle = onFoot ? null : game.interaction.vehicle;
    wp.alive = this.alive;
    this.drivers.walker = onFoot ? game.player.position : null;

    if (this.ambient) {
      this.peds!.step(dt, this.stepIndex, {
        px: pos.x,
        pz: pos.z,
        vehicles: game.vehicles.vehicles,
        playerAimingYaw: game.storyAiming ? game.camera.yaw : null,
        onVehicleHit: this.onPedestrianHit,
      });
      if (this.stepIndex % TICK_EVERY === 0) this.clearRoadway();
      this.traffic!.step(dt, this.stepIndex, TICK_EVERY, this.drivers, pos.x, pos.z);
      this.police!.step(dt, this.stepIndex, TICK_EVERY, this.world);
      if (this.stepIndex % TICK_EVERY === 0) {
        this.refreshPeople();
        this.strikes(dt * TICK_EVERY);
        this.arrests(dt * TICK_EVERY);
        this.pickups();
        this.respray();
        this.fires();
      }
    }
    // The meter holds while the police can see the player (onSeen) or a report is fresh.
    const held = this.elapsed - this.lastPoliceSight < 0.05 || this.elapsed < this.heatUntil;
    this.attention.tick(dt, held && this.stars > 0, this.elapsed);
    const now = this.stars;
    if (this.wantedBefore === 0 && now > 0) this.events.emit("pursuit", { t: this.elapsed, phase: "started" });
    else if (this.wantedBefore > 0 && now === 0) this.events.emit("pursuit", { t: this.elapsed, phase: "escaped" });
    this.wantedBefore = now;
    this.jumps(dt);
    if (this.alive) this.missions?.fixedStep(dt);
    if (this.down && this.elapsed >= this.down.until) this.respawn();
    if (this.rounds) this.stepRounds(dt);
    if (this.banner && this.elapsed > this.banner.until) this.banner = null;
    if (this.note && this.elapsed > this.note.until) this.note = null;
  }

  /** Someone frightened in the middle of the avenue runs for the nearer sidewalk, not down the lane. */
  private clearRoadway(): void {
    for (const p of this.peds!.live) {
      if (!p.alive || (p.pedState !== "flee" && p.pedState !== "alert")) continue;
      if (Math.abs(p.x) > SIDEWALK - 1.6 || p.z < -10 || p.z > 234) continue;
      const side = p.x < 0 ? -1 : 1;
      p.threatX = p.x - side * 12;
      p.threatZ = p.z;
    }
  }

  private arrests(dt: number): void {
    if (!this.alive || this.stars === 0) {
      this.arrest = 0;
      return;
    }
    const p = this.playerPosition();
    const v = this.game.interaction.state === GameplayState.OnFoot ? null : this.game.interaction.vehicle;
    let grabbed = false;
    for (const o of this.police!.live) {
      if (!o.active || !o.alive || o.down || o.officerState !== "chase") continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (!v ? d < 1.45 : v.physics.speed < 1 && d < 2.6) grabbed = true;
    }
    this.arrest = grabbed ? this.arrest + dt / (v ? 1.6 : 0.9) : Math.max(0, this.arrest - dt * 0.8);
    if (this.arrest >= 1) this.goDown("busted", "police");
  }

  private pickups(): void {
    const p = this.playerPosition();
    const inCar = this.game.interaction.state !== GameplayState.OnFoot;
    const reach = inCar ? 2.8 : 1.4;
    for (const k of PICKUPS) {
      if (!this.available(k.id) || Math.hypot(k.x - p.x, k.z - p.z) > reach || !this.alive) continue;
      if (k.kind === "health") {
        if (this.health >= 100) continue;
        this.health = Math.min(100, this.health + k.value);
        this.tell("Health restored.");
      } else if (k.kind === "armour") {
        if (this.armour >= 100) continue;
        this.armour = Math.min(100, this.armour + k.value);
        this.tell("Body armour on.");
      } else if (k.kind === "ammo") {
        if (this.sidearm.reserve >= SIDEARM.reserve) continue;
        this.sidearm.reserve = Math.min(SIDEARM.reserve, this.sidearm.reserve + k.value);
        if (this.sidearm.ammo === 0) {
          const take = Math.min(SIDEARM.magazine, this.sidearm.reserve);
          this.sidearm.ammo = take;
          this.sidearm.reserve -= take;
        }
        this.tell(`Ammunition +${k.value}. Press G to switch to the sidearm.`);
      } else {
        this.earn(k.value);
        this.tell(`Found $${k.value}.`);
      }
      this.takenAt.set(k.id, this.elapsed);
      this.events.emit("collected", { t: this.elapsed, id: k.id, total: 0 });
    }
    for (const r of RECEIPTS) {
      if (this.wallet.receipts.includes(r.id) || Math.hypot(r.x - p.x, r.z - p.z) > reach + 0.3) continue;
      this.wallet.receipts.push(r.id);
      const n = this.wallet.receipts.length;
      this.earn(RECEIPT_REWARD);
      this.events.emit("collected", { t: this.elapsed, id: r.id, total: n });
      if (n === RECEIPTS.length) {
        this.earn(ALL_RECEIPTS_REWARD);
        this.armour = 100;
        this.announce("EVERY RECEIPT", `${n} of ${RECEIPTS.length} · +$${RECEIPT_REWARD + ALL_RECEIPTS_REWARD} and armour`, 5);
      } else this.announce(`RECEIPT ${n} OF ${RECEIPTS.length}`, `+$${RECEIPT_REWARD}`, 2.6, "info");
    }
  }

  private respray(): void {
    const v = this.game.interaction.driven;
    if (!v) {
      this.resprayLatch = false;
      return;
    }
    const d = Math.hypot(v.physics.x - RESPRAY.x, v.physics.z - RESPRAY.z);
    if (d > RESPRAY.radius + 3) this.resprayLatch = false;
    if (this.resprayLatch || d > RESPRAY.radius || v.physics.speed > 1.4) return;
    this.resprayLatch = true;
    if (this.stars > 0 && this.elapsed - this.lastPoliceSight < 1.5) {
      this.tell("The police can see you. Lose them, then come back.");
      return;
    }
    if (this.wallet.cash < RESPRAY.price) {
      this.tell(`A respray costs $${RESPRAY.price}.`);
      return;
    }
    this.wallet.cash -= RESPRAY.price;
    this.save();
    v.health = 100;
    const hadStars = this.stars > 0;
    this.attention.reset();
    this.heatUntil = -Infinity;
    this.events.emit("locationUsed", { t: this.elapsed, id: "respray", kind: "respray" });
    this.announce("FRESH COAT", hadStars ? `Nobody is looking for this car · −$${RESPRAY.price}` : `Repaired · −$${RESPRAY.price}`, 3.5);
  }

  // --- Stunt jumps ---------------------------------------------------------------------

  /** Off a ramp lip and into the air: on landing, pay for the distance, the height and the time aloft. */
  private jumps(dt: number): void {
    const v = this.game.interaction.driven;
    const s = this.stunt;
    if (!v || (s && s.vehicle !== v)) {
      this.stunt = null;
      return;
    }
    const ph = v.physics;
    if (!s) {
      if (ph.contact > 0.02 || ph.speed < 8) return;
      const lip = RAMP_LIPS.find((l) => Math.hypot(l.x - ph.x, l.z - ph.z) < 6);
      if (lip) this.stunt = { vehicle: v, ramp: RAMP_LIPS.indexOf(lip), x: lip.x, z: lip.z, air: 0, peak: ph.y, landing: 0 };
      return;
    }
    if (ph.contact < 0.4) {
      s.air += dt;
      s.peak = Math.max(s.peak, ph.y);
      s.landing = 0;
      return;
    }
    // Settled on its wheels for a moment: the jump is over.
    s.landing += dt;
    if (s.landing < 0.15) return;
    this.stunt = null;
    if (s.air < 0.45 || v.wrecked) return;
    const distance = Math.hypot(ph.x - s.x, ph.z - s.z);
    const pay = Math.round((distance * 4 + s.air * 40 + s.peak * 12) / 5) * 5;
    this.stunts++;
    this.lastStunt = { distance, air: s.air, ramp: s.ramp, vehicle: v };
    this.earn(pay);
    this.events.emit("stage", { t: this.elapsed, challenge: "stunt", index: this.stunts, id: "stunt", total: 0 });
    this.announce("STUNT BONUS", `${Math.round(distance)} m · ${s.air.toFixed(1)} s in the air · +$${pay}`, 3.4);
  }

  // --- The outfitters' counter ---------------------------------------------------------

  /** What the counter would sell this player now, or null when they want for nothing. */
  get shopOffer(): { label: string; price: number; buy: () => void } | null {
    if (this.sidearm.reserve < SIDEARM.reserve)
      return {
        label: `Buy ${SHOP.ammo.rounds} rounds · $${SHOP.ammo.price}`,
        price: SHOP.ammo.price,
        buy: () => {
          this.sidearm.reserve = Math.min(SIDEARM.reserve, this.sidearm.reserve + SHOP.ammo.rounds);
          if (this.sidearm.ammo === 0) {
            const take = Math.min(SIDEARM.magazine, this.sidearm.reserve);
            this.sidearm.ammo = take;
            this.sidearm.reserve -= take;
          }
        },
      };
    if (this.armour < 100)
      return { label: `Buy body armour · $${SHOP.armour.price}`, price: SHOP.armour.price, buy: () => (this.armour = 100) };
    return null;
  }

  private readonly counter: InteractableProvider = (x, _y, z) => {
    const d = Math.hypot(x - PLACES.shop.x, z - PLACES.shop.z);
    if (d > 2.6 || !this.alive) return null;
    const offer = this.shopOffer;
    return {
      id: "city-shop",
      label: offer?.label ?? "Fully stocked",
      distance: d,
      priority: true,
      act: () => {
        const now = this.shopOffer;
        if (!now) return this.tell("You have all the ammunition and armour you can carry.");
        if (this.wallet.cash < now.price) return this.tell(`You need $${now.price}.`);
        this.wallet.cash -= now.price;
        this.save();
        now.buy();
        this.events.emit("locationUsed", { t: this.elapsed, id: "shop", kind: "shop" });
        this.tell(now.label.replace("Buy", "Bought").replace(/ · .*/, "") + ".");
      },
    };
  };

  // --- Fire --------------------------------------------------------------------------

  /** Wrecks burn, and a few seconds later the fuel goes up and takes the street with it. */
  private fires(): void {
    for (const v of this.game.vehicles.vehicles) {
      const lit = this.burning.get(v);
      if (v.health > 0) {
        if (lit !== undefined) this.burning.delete(v);
        continue;
      }
      if (v.physics.x > 100) continue;
      if (lit === undefined) {
        this.burning.set(v, this.elapsed);
        if (v === this.game.interaction.driven) this.tell("The engine is on fire. Get out!", 4);
      } else if (lit >= 0 && this.elapsed - lit >= FUSE) {
        this.burning.set(v, -1);
        this.explode(v);
      }
    }
  }

  private explode(v: Vehicle): void {
    const { x, y, z } = v.physics;
    this.events.emit("explosion", { t: this.elapsed, x, y, z, vehicleId: v.id });
    const inside = this.game.interaction.vehicle === v && this.game.interaction.state !== GameplayState.OnFoot;
    const p = this.playerPosition();
    const d = Math.hypot(p.x - x, p.z - z);
    if (inside) this.damagePlayer(200, "explosion");
    else if (d < BLAST.radius) this.damagePlayer(25 + (BLAST.radius - d) * 12, "explosion");
    const source: DamageSource = { kind: "world" };
    for (const q of this.people) {
      if (!q.active || !q.alive) continue;
      const r = Math.hypot(q.x - x, q.z - z);
      if (r > BLAST.radius) continue;
      q.damage(BLAST.people * (1 - r / (BLAST.radius + 1)), source, "body");
    }
    for (const other of this.game.vehicles.vehicles) {
      if (other === v || other.physics.x > 100) continue;
      const r = Math.hypot(other.physics.x - x, other.physics.z - z);
      if (r < BLAST.radius) other.damage(BLAST.vehicles * (1 - r / (BLAST.radius + 1)));
    }
    this.peds?.hear(x, z, 90);
    this.peds?.panic(x, z, 30);
    this.traffic?.scare(x, z, 70);
  }

  // --- Morning Rounds ------------------------------------------------------------------

  /** Start or quit Morning Rounds (in Dawn Bread's van). */
  toggleRounds(): void {
    if (this.rounds) {
      this.endRounds("You called it a morning.", false);
      return;
    }
    if (this.missions?.active) {
      this.tell("Finish the job you're on first.");
      return;
    }
    const v = this.game.interaction.driven;
    if (!this.roundsVan || v !== this.roundsVan) {
      if (this.ambient && this.game.interaction.driven) this.tell("Morning Rounds runs from Dawn Bread's van, parked outside the bakery.");
      return;
    }
    this.roundsRuns++;
    this.rounds = { level: 1, drops: 3, done: 0, target: -1, timeLeft: 0, earned: 0, outside: 0 };
    this.nextDrop();
    this.announce("MORNING ROUNDS", "Level 1 · deliver 3 orders before the bread goes cold", 3.5, "info");
  }

  get canStartRounds(): boolean {
    return !this.rounds && !!this.roundsVan && this.game.interaction.driven === this.roundsVan && !this.missions?.active;
  }

  /** The next order: somewhere 45–260 m away, with time to get there that tightens level by level. */
  private nextDrop(): void {
    const r = this.rounds!;
    const from: Pt = r.target >= 0 ? DROPS[r.target] : this.roundsVan!.physics;
    const rng = new RandomStream((hashString(`rounds:${this.roundsRuns}:${r.level}:${r.done}`) ^ 0x9e37) >>> 0);
    const away = (i: number) => Math.hypot(DROPS[i].x - from.x, DROPS[i].z - from.z);
    const all = DROPS.map((_, i) => i).filter((i) => i !== r.target && away(i) > 45);
    const near = all.filter((i) => away(i) < 260);
    const choices = near.length ? near : all;
    r.target = choices[rng.int(0, choices.length - 1)];
    r.timeLeft += 12 + away(r.target) / (7 + r.level * 0.6);
  }

  private stepRounds(dt: number): void {
    const r = this.rounds!;
    const van = this.roundsVan!;
    r.timeLeft -= dt;
    if (van.wrecked) return this.endRounds("The van is wrecked.", false);
    if (this.game.interaction.driven !== van) {
      r.outside += dt;
      if (r.outside > 12) return this.endRounds("You left the van.", false);
    } else r.outside = 0;
    if (r.timeLeft <= 0) return this.endRounds("Out of time: the bread went cold.", false);
    const drop = DROPS[r.target];
    if (this.game.interaction.driven === van && Math.hypot(van.physics.x - drop.x, van.physics.z - drop.z) < 4.5 && van.physics.speed < 3) {
      const pay = 15 + 10 * r.level + Math.floor(r.timeLeft / 8);
      r.earned += pay;
      r.done++;
      this.earn(pay);
      this.events.emit("stage", { t: this.elapsed, challenge: "rounds", index: r.done, id: drop.name, total: r.drops });
      if (r.done < r.drops) {
        this.tell(`Delivered to ${drop.name}. +$${pay}`);
        this.nextDrop();
        return;
      }
      const bonus = 100 * r.level;
      this.earn(bonus);
      r.earned += bonus;
      this.wallet.roundsBest = Math.max(this.wallet.roundsBest, r.level);
      this.save();
      if (r.level >= ROUNDS_LEVELS) {
        const prize = this.wallet.paid.includes("rounds-complete") ? 0 : 1000;
        if (prize) {
          this.wallet.paid.push("rounds-complete");
          this.earn(prize);
        }
        this.announce("ROUNDS COMPLETE", `Every level delivered · +$${r.earned + prize}`, 5);
        this.rounds = null;
        return;
      }
      r.level++;
      r.drops = r.level + 2;
      r.done = 0;
      this.nextDrop();
      this.announce(`LEVEL ${r.level - 1} DELIVERED`, `+$${bonus} bonus · level ${r.level}: ${r.drops} orders`, 3.2);
    }
  }

  private endRounds(reason: string, _ok: boolean): void {
    const r = this.rounds;
    this.rounds = null;
    if (!r) return;
    this.announce("ROUNDS OVER", `${reason} Earned $${r.earned}.`, 4, "bad");
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.missions?.dispose();
    this.removeLayer();
    for (const off of this.unsubscribe) off();
    const at = this.game.interaction.providers.indexOf(this.counter);
    if (at >= 0) this.game.interaction.providers.splice(at, 1);
    this.game.lockMovement("city-down", false);
    this.game.storySidearmDrawn = this.game.storyAiming = false;
    if (this.ambient) this.game.interaction.enterFilter = this.previousFilter;
    this.traffic?.dispose();
    this.police?.dispose();
    this.peds?.dispose();
    for (const v of this.parked) this.game.vehicles.despawn(v);
    if (this.roundsVan) this.game.vehicles.despawn(this.roundsVan);
    this.events.clear();
  }
}
