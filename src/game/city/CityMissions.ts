import { GameplayState } from "../core/GameState";
import { FLEET_SPECS, TRANSPORT_HAULER, type FleetKind } from "../freeroam/fleet";
import { RoadNetwork } from "../freeroam/Roads";
import { AiDriver } from "../freeroam/Traffic";
import type { InteractableProvider } from "../interaction/InteractionManager";
import type { Vehicle } from "../vehicles/Vehicle";
import type { VehicleVariant } from "../vehicles/VehicleSpec";
import { AVENUE } from "../world/buildCityWorld";
import type { CityLife } from "./CityLife";
import { AVENUE_LANES, CURB, LANE, type Pt } from "./streets";

/**
 * San Fierro's street jobs: contacts who wait at a marked spot, offer a job
 * when Christopher walks up, and pay when it is done. Each contact's jobs
 * unlock one after another.
 *
 * A job is a list of stages: get in a vehicle, drive somewhere (often against
 * the clock), wait to be loaded, collect things, run checkpoints, tail a car,
 * chase one down, race one, lose the police or frame a photograph. The rules
 * are the street's own (traffic, police, damage), and like the rest of the
 * street nothing here reads the clock or `Math.random`.
 *
 * Fiction: the contacts and their troubles belong to this city's story of
 * R.A.I.N. and CERTAIN, not to any real place or person.
 */

/** A car someone else drives in a job: a cab to tail, a van to stop, a rival to beat. */
export interface AiSpec {
  callsign: string;
  kind: FleetKind | "hauler";
  variant: Omit<VehicleVariant, "callsign">;
  /** The route, starting where it waits. */
  route: Pt[];
  cruise: number;
}

export type Stage =
  | { kind: "enter"; text: string }
  | { kind: "goto"; text: string; at: Pt | "target"; radius: number; drive?: "job" | "any"; stop?: boolean; time?: number }
  | { kind: "hold"; text: string; seconds: number }
  | { kind: "collect"; text: string; items: Pt[]; time: number }
  | { kind: "checkpoints"; text: string; points: Pt[]; time: number; radius: number }
  | { kind: "tail"; text: string; target: AiSpec; min: number; max: number }
  | { kind: "chase"; text: string; target: AiSpec; disableAt: number }
  | { kind: "race"; text: string; target: AiSpec; finish: Pt; radius: number }
  | { kind: "escape"; text: string; stars: number }
  /** Raise the wanted level and carry straight on (somebody called it in). */
  | { kind: "alert"; text: string; stars: number }
  | { kind: "photo"; text: string; at: Pt; range: number };

export type Strand = "mora" | "rex" | "rain" | "nico";

export interface MissionDef {
  id: string;
  title: string;
  strand: Strand;
  giver: { name: string; x: number; z: number };
  /** The job before this one in the contact's line. */
  requires?: string;
  pay: number;
  intro: string;
  outro: string;
  /** The job's vehicle: spawned for it, or one of the street's own (the bakery van, a precinct car). */
  vehicle?:
    | { spawn: { kind: FleetKind | "hauler"; variant: Omit<VehicleVariant, "callsign">; callsign: string; x: number; z: number; yaw: number } }
    | { use: "rounds-van" | "lot-cruiser" | "current" };
  /** Below this health the job's vehicle fails it (crates smashed, a witness unsafe). */
  minHealth?: { value: number; reason: string };
  stages: Stage[];
}

export const CONTACTS: Record<Strand, { name: string; letter: string; x: number; z: number; color: string }> = {
  mora: { name: "E. Mora", letter: "M", x: -12.2, z: 231, color: "#f08a4b" },
  rex: { name: "Rex", letter: "R", x: 63.4, z: 57, color: "#b07cff" },
  rain: { name: "Ines Calder", letter: "I", x: -12.3, z: 7.8, color: "#40d9ca" },
  nico: { name: "Nico Vale", letter: "N", x: 12.6, z: 33, color: "#ffcf5a" },
};

const giver = (s: Strand) => ({ name: CONTACTS[s].name, x: CONTACTS[s].x, z: CONTACTS[s].z });
const BAY = AVENUE_LANES.bayview;
const MKT = AVENUE_LANES.market;
/** Kerbs: northbound kerbs (east side, −X) and southbound kerbs of each avenue. */
const KERB = {
  harborNorth: -CURB,
  harborSouth: CURB,
  bayviewNorth: AVENUE.bayview - 7.7,
  bayviewSouth: AVENUE.bayview + 7.7,
  marketNorth: AVENUE.market - 7.7,
  marketSouth: AVENUE.market + 7.7,
};
const LAB_KERB = { x: KERB.harborNorth, z: 4 };

export const MISSIONS: MissionDef[] = [
  {
    id: "cold-chain",
    title: "Cold Chain",
    strand: "mora",
    giver: giver("mora"),
    pay: 400,
    intro:
      "The walk-in freezer died overnight. Cold Store 9 is holding our stock, but it won't keep in a warm truck for long. Take the reefer truck down to Market Avenue and bring it back before it thaws. And go easy: the crates are glass jars.",
    outro: "Still frozen, every jar in one piece. That's a week of meals saved.",
    vehicle: {
      spawn: {
        kind: "hauler",
        variant: { paint: "#e9eef0", canvas: "#2f6fa0", rear: "hardtop", roof: "bare", stripe: "#2f6fa0" },
        callsign: "MORA-1",
        x: KERB.harborNorth,
        z: 204,
        yaw: 0,
      },
    },
    minHealth: { value: 70, reason: "The crates are smashed." },
    stages: [
      { kind: "enter", text: "Get in Mora's reefer truck." },
      {
        kind: "goto",
        text: "Drive to Cold Store 9 on Market Avenue.",
        at: { x: KERB.marketSouth, z: -73 },
        radius: 5,
        drive: "job",
        stop: true,
        time: 85,
      },
      { kind: "hold", text: "Hold still while they load the crates.", seconds: 5 },
      {
        kind: "goto",
        text: "Get the stock back to Harbor Table before it thaws.",
        at: { x: KERB.harborNorth, z: 216 },
        radius: 5,
        drive: "job",
        stop: true,
        time: 85,
      },
    ],
  },
  {
    id: "lunch-rush",
    title: "Lunch Rush",
    strand: "mora",
    giver: giver("mora"),
    requires: "cold-chain",
    pay: 500,
    intro:
      "Five lunch orders for the downtown offices, all due at noon. Any car will do. Hit every stop in order, and don't let the soup go cold.",
    outro: "Every tray hot. Lunch is on me, any day you like.",
    stages: [
      {
        kind: "checkpoints",
        text: "Deliver the lunches downtown, in order.",
        points: [
          { x: KERB.harborNorth, z: 268 },
          { x: KERB.harborSouth, z: 268 },
          { x: KERB.harborNorth, z: 345 },
          { x: KERB.harborSouth, z: 377 },
          { x: KERB.marketSouth, z: 304 },
        ],
        time: 95,
        radius: 5,
      },
    ],
  },
  {
    id: "antenna-run",
    title: "Antenna Run",
    strand: "rex",
    giver: giver("rex"),
    pay: 350,
    intro:
      "CERTAIN's contractors pulled my transmitter apart and dumped the pieces round the docks. Four parts. Get them before the scrap crews do, and I'm back on the air tonight.",
    outro: "That's the whole rig. Tune in at nine.",
    stages: [
      {
        kind: "collect",
        text: "Find the four transmitter parts around the docks.",
        items: [
          { x: 91.25, z: 36.5 },
          { x: 106, z: -60 },
          { x: 106, z: 230 },
          { x: 53.5, z: 186.5 },
        ],
        time: 150,
      },
    ],
  },
  {
    id: "static",
    title: "Static",
    strand: "rex",
    giver: giver("rex"),
    requires: "antenna-run",
    pay: 600,
    intro:
      "There's a black van parked up the avenue with a jammer in the back, and it's drowning my signal. Take my car. When it runs, stop it: ram it, shoot the tyres, whatever it takes. Then pull the jammer out.",
    outro: "Dead air for them, clear air for us.",
    vehicle: {
      spawn: {
        kind: "scout",
        variant: { paint: "#6b3fa0", canvas: "#2a1f33", rear: "open", roof: "open" },
        callsign: "REX-1",
        x: KERB.bayviewNorth,
        z: 48,
        yaw: 0,
      },
    },
    stages: [
      { kind: "enter", text: "Get in Rex's car." },
      {
        kind: "chase",
        text: "Stop the jamming van before it gets away.",
        target: {
          callsign: "NOISE-1",
          kind: "hauler",
          variant: { paint: "#17181a", canvas: "#0d0d0f", rear: "hardtop", roof: "bare" },
          route: [
            { x: BAY.north, z: 92 },
            { x: BAY.north, z: 314 },
            { x: 66, z: 320 },
            { x: 58, z: 322 },
            { x: -58, z: 322 },
            { x: -66, z: 320 },
            { x: MKT.south, z: 314 },
            { x: MKT.south, z: -78 },
            { x: KERB.marketSouth, z: -86 },
          ],
          cruise: 13.5,
        },
        disableAt: 30,
      },
      { kind: "goto", text: "Pull the jammer out of the van.", at: "target", radius: 3 },
    ],
  },
  {
    id: "false-positive",
    title: "False Positive",
    strand: "rain",
    giver: giver("rain"),
    pay: 450,
    intro:
      "CERTAIN has flagged a cab as a courier for stolen goods. Follow it, not too close and not too far, and when it stops, get a photograph of whatever changes hands. Evidence, not a hunch.",
    outro: "A box of fan belts and a signed delivery note. CERTAIN saw a pattern in a timetable.",
    stages: [
      {
        kind: "tail",
        text: "Follow the cab. Keep 12–55 m back.",
        target: {
          callsign: "CAB-7",
          kind: "scout",
          variant: { paint: "#e8c22c", canvas: "#2b2b2b", rear: "hardtop", roof: "bare", stripe: "#1d1d1d" },
          route: [
            { x: LANE.south, z: 72 },
            { x: LANE.south, z: -12 },
            { x: 0, z: -21 },
            { x: -12, z: -24 },
            { x: -60, z: -24 },
            { x: -66, z: -28 },
            { x: MKT.south, z: -36 },
            { x: MKT.south, z: -100 },
            { x: KERB.marketSouth, z: -108 },
          ],
          cruise: 9,
        },
        min: 12,
        max: 55,
      },
      { kind: "photo", text: "On foot, frame the handover on the sidewalk.", at: { x: -61.8, z: -109 }, range: 14 },
    ],
  },
  {
    id: "clean-getaway",
    title: "Clean Getaway",
    strand: "rain",
    giver: giver("rain"),
    requires: "false-positive",
    pay: 700,
    intro:
      "Pier 9 Precinct is holding the audit log that shows CERTAIN's error rate. A friend inside has left it in a cruiser in the lot. Take the car, lose whoever follows, and bring the log here.",
    outro: "Thirteen percent false matches, in their own log. That's the story.",
    vehicle: { use: "lot-cruiser" },
    stages: [
      { kind: "enter", text: "Take the cruiser from the precinct lot." },
      { kind: "escape", text: "Lose the police.", stars: 3 },
      { kind: "goto", text: "Bring the cruiser to the lab.", at: LAB_KERB, radius: 6, drive: "job", stop: true },
    ],
  },
  {
    id: "the-witness",
    title: "The Witness",
    strand: "rain",
    giver: giver("rain"),
    requires: "clean-getaway",
    pay: 800,
    intro:
      "Marisol saw CERTAIN's contractors swap a camera feed. She's waiting at the Market Motel, and they know it. Pick her up and get her to the lab. Don't let them stop the car.",
    outro: "Marisol: Thank you. They'll hear the rest from me, on the record.",
    vehicle: { use: "current" },
    minHealth: { value: 25, reason: "The car is wrecked. Marisol isn't safe in it." },
    stages: [
      {
        kind: "goto",
        text: "Drive to the Market Motel.",
        at: { x: KERB.marketSouth, z: 111.5 },
        radius: 5,
        drive: "any",
        stop: true,
      },
      { kind: "hold", text: "Wait while Marisol gets in.", seconds: 3 },
      { kind: "alert", text: "They called it in: the police are coming. Get her to the lab.", stars: 2 },
      { kind: "goto", text: "Get Marisol to the lab.", at: LAB_KERB, radius: 6, drive: "job", stop: true, time: 150 },
    ],
  },
  {
    id: "flour-run",
    title: "Flour Run",
    strand: "nico",
    giver: giver("nico"),
    pay: 400,
    intro:
      "The flour mill on Bayview sells out by seven, and Mill Street Bakery's van is already rolling. Take our second van and beat them there, or there's no bread tomorrow.",
    outro: "First in line. Tomorrow's loaves are safe.",
    vehicle: { use: "rounds-van" },
    stages: [
      { kind: "enter", text: "Get in Dawn Bread's van." },
      {
        kind: "race",
        text: "Beat the rival van to the flour mill on Bayview Avenue.",
        target: {
          callsign: "MILL-2",
          kind: "hauler",
          variant: { paint: "#7a8f4a", canvas: "#4b5a2c", rear: "canopy", roof: "bare" },
          route: [
            { x: LANE.south, z: 36 },
            { x: LANE.south, z: -12 },
            { x: 9, z: -21 },
            { x: 15, z: -23 },
            { x: 60, z: -23 },
            { x: 66, z: -18 },
            { x: BAY.north, z: -8 },
            { x: BAY.north, z: 104 },
            { x: KERB.bayviewNorth, z: 111.5 },
          ],
          cruise: 10,
        },
        finish: { x: KERB.bayviewNorth, z: 111.5 },
        radius: 6,
      },
    ],
  },
];

/** A job on the go. */
export interface ActiveMission {
  def: MissionDef;
  stage: number;
  /** Seconds left on this stage's clock, or null when it has none. */
  timeLeft: number | null;
  /** Stage progress: seconds held, seconds framed. */
  progress: number;
  collected: boolean[];
  checkpoint: number;
  vehicle: Vehicle | null;
  /** The job spawned `vehicle` (and takes it away again unless Christopher drives off in it). */
  spawned: boolean;
  target: { vehicle: Vehicle; driver: AiDriver; arrived: boolean; disabled: boolean; waiting: boolean } | null;
  /** Tail: seconds too far, seconds too close. */
  lostFor: number;
  closeFor: number;
}

const MISSION_PAID = (id: string) => `mission:${id}`;

export class CityMissions {
  active: ActiveMission | null = null;
  /** An offer waiting for an answer (the game pauses while it is up). */
  dialog: { title: string; who: string; text: string; accept: () => void; decline: () => void } | null = null;
  private driverTime = 0;
  private readonly offDown: () => void;

  constructor(private readonly life: CityLife) {
    life.game.interaction.providers.push(this.offer);
    this.offDown = life.events.on("playerDown", () => {
      if (this.active) this.fail("Christopher was out of action.");
    });
  }

  done(id: string): boolean {
    return this.life.wallet.paid.includes(MISSION_PAID(id));
  }

  /** The job each contact has waiting now (null when their line is finished or the street is busy). */
  available(): MissionDef[] {
    const out: MissionDef[] = [];
    for (const strand of Object.keys(CONTACTS) as Strand[]) {
      const next = MISSIONS.find((m) => m.strand === strand && !this.done(m.id) && (!m.requires || this.done(m.requires)));
      if (next) out.push(next);
    }
    return out;
  }

  get completed(): number {
    return MISSIONS.filter((m) => this.done(m.id)).length;
  }

  /** Can a job start now? Not during Morning Rounds, another job, a timed story objective, or while down. */
  get free(): boolean {
    return !this.active && !this.life.rounds && this.life.alive && !this.life.storyBusy();
  }

  get stage(): Stage | null {
    return this.active ? this.active.def.stages[this.active.stage] : null;
  }

  /** Where the job wants Christopher now, for the radar, the map and the beacon. */
  get destination(): Pt | null {
    const a = this.active,
      s = this.stage;
    if (!a || !s) return null;
    switch (s.kind) {
      case "enter":
      case "hold":
        return a.vehicle ? a.vehicle.physics : null;
      case "goto":
        return s.at === "target" ? (a.target?.vehicle.physics ?? null) : s.at;
      case "collect": {
        const p = this.life.playerPosition();
        let best: Pt | null = null;
        s.items.forEach((it, i) => {
          if (!a.collected[i] && (!best || Math.hypot(it.x - p.x, it.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z))) best = it;
        });
        return best;
      }
      case "checkpoints":
        return s.points[a.checkpoint] ?? null;
      case "tail":
      case "chase":
        return a.target?.vehicle.physics ?? null;
      case "race":
        return s.finish;
      case "photo":
        return s.at;
      case "escape":
      case "alert":
        return null;
    }
  }

  /** Whether a stage wants a beacon on the ground at its destination. */
  get beacon(): Pt | null {
    const s = this.stage;
    if (!s) return null;
    if (s.kind === "goto" && s.at !== "target") return s.at;
    if (s.kind === "checkpoints") return this.destination;
    if (s.kind === "race") return s.finish;
    return null;
  }

  private readonly offer: InteractableProvider = (x, _y, z) => {
    if (!this.free || this.dialog) return null;
    for (const m of this.available()) {
      const d = Math.hypot(x - m.giver.x, z - m.giver.z);
      if (d > 2.4) continue;
      return {
        id: `mission:${m.id}`,
        label: `${m.giver.name}: ${m.title}`,
        distance: d,
        priority: true,
        act: () => this.offerJob(m),
      };
    }
    return null;
  };

  private offerJob(m: MissionDef): void {
    this.life.game.input.releaseAll();
    this.dialog = {
      title: m.title,
      who: m.giver.name,
      text: m.intro,
      accept: () => {
        this.dialog = null;
        this.start(m);
      },
      decline: () => {
        this.dialog = null;
      },
    };
  }

  /** Begin a job (from its contact's offer, or directly in tests). */
  start(m: MissionDef): boolean {
    if (!this.free) return false;
    const life = this.life;
    let vehicle: Vehicle | null = null;
    let spawned = false;
    if (m.vehicle && "spawn" in m.vehicle) {
      const sp = m.vehicle.spawn;
      life.traffic?.clearArea(sp.x, sp.z, 10);
      const spec = sp.kind === "hauler" ? TRANSPORT_HAULER : FLEET_SPECS[sp.kind];
      vehicle = life.game.vehicles.spawn(spec, { ...sp.variant, callsign: sp.callsign }, sp.x, sp.z, sp.yaw);
      life.game.vehicleController.applyParked(vehicle.controls);
      life.owned.add(vehicle);
      spawned = true;
    } else if (m.vehicle?.use === "rounds-van") vehicle = life.roundsVan;
    else if (m.vehicle?.use === "lot-cruiser") vehicle = life.parked.find((v) => v.id === "SFPD-L1") ?? null;
    if (vehicle) vehicle.health = Math.max(vehicle.health, 100);
    this.active = {
      def: m,
      stage: -1,
      timeLeft: null,
      progress: 0,
      collected: [],
      checkpoint: 0,
      vehicle,
      spawned,
      target: null,
      lostFor: 0,
      closeFor: 0,
    };
    life.announce(m.title.toUpperCase(), m.giver.name, 2.6, "info");
    this.next();
    return true;
  }

  private next(): void {
    const a = this.active!;
    this.clearTarget();
    a.stage++;
    a.progress = 0;
    a.lostFor = a.closeFor = 0;
    const s = this.stage;
    if (!s) return this.pass();
    a.timeLeft = "time" in s && s.time ? s.time : null;
    if (s.kind === "collect") a.collected = s.items.map(() => false);
    if (s.kind === "checkpoints") a.checkpoint = 0;
    if (s.kind === "tail" || s.kind === "chase" || s.kind === "race") this.spawnTarget(s.target, s.kind === "tail");
    if (s.kind === "escape" || s.kind === "alert") this.life.alert(s.stars);
    this.life.tell(s.text, 4);
    if (s.kind === "alert") this.next();
  }

  private spawnTarget(t: AiSpec, waitForPlayer: boolean): void {
    const a = this.active!;
    const life = this.life;
    const [start, second] = t.route;
    life.traffic?.clearArea(start.x, start.z, 14);
    const spec = t.kind === "hauler" ? TRANSPORT_HAULER : FLEET_SPECS[t.kind];
    const yaw = Math.atan2(second.x - start.x, second.z - start.z);
    const vehicle = life.game.vehicles.spawn(spec, { ...t.variant, callsign: t.callsign }, start.x, start.z, yaw);
    life.locked.add(vehicle);
    const roads = new RoadNetwork(t.route.map((p) => [p.x, p.z] as [number, number]), []);
    const driver = new AiDriver(vehicle, roads, t.cruise);
    const end = t.route[t.route.length - 1];
    driver.pursue(end.x, end.z, 1);
    driver.waypoints = t.route.slice(1).map((p) => ({ ...p }));
    if (!waitForPlayer) {
      vehicle.autonomous = true;
      vehicle.physics.wake();
    } else life.game.vehicleController.applyParked(vehicle.controls);
    a.target = { vehicle, driver, arrived: false, disabled: false, waiting: waitForPlayer };
  }

  private clearTarget(keep = false): void {
    const a = this.active;
    if (!a?.target) return;
    const s = a.def.stages[a.stage + 1];
    // A chased van stays put for "pull the jammer out", a tailed cab for the photograph.
    if (keep || (s && ((s.kind === "goto" && s.at === "target") || s.kind === "photo"))) return;
    this.life.locked.delete(a.target.vehicle);
    this.life.game.vehicles.despawn(a.target.vehicle);
    a.target = null;
  }

  private get driving(): Vehicle | null {
    return this.life.game.interaction.state === GameplayState.Driving ? this.life.game.interaction.driven : null;
  }

  fixedStep(dt: number): void {
    const a = this.active;
    if (!a) return;
    const s = this.stage!;
    const life = this.life;
    const pos = life.playerPosition();
    const car = this.driving;
    if (a.timeLeft !== null) {
      a.timeLeft -= dt;
      if (a.timeLeft <= 0) return this.fail(s.kind === "checkpoints" ? "Out of time: the food went cold." : "Out of time.");
    }
    if (a.vehicle && a.def.minHealth && a.vehicle.health < a.def.minHealth.value) return this.fail(a.def.minHealth.reason);
    if (a.vehicle?.wrecked) return this.fail("The vehicle is wrecked.");
    this.driveTarget(dt);
    switch (s.kind) {
      case "enter":
        if (a.vehicle && car === a.vehicle) this.next();
        else if (!a.vehicle && car) {
          a.vehicle = car;
          this.next();
        }
        return;
      case "goto": {
        const at = s.at === "target" ? a.target?.vehicle.physics : s.at;
        if (!at) return;
        const vehicleOk = !s.drive || (s.drive === "any" ? !!car : car === a.vehicle);
        const slow = !s.stop || (car ? car.physics.speed < 2.5 : true);
        if (Math.hypot(pos.x - at.x, pos.z - at.z) < s.radius && vehicleOk && slow) {
          if (s.drive === "any" && car && a.def.vehicle && "use" in a.def.vehicle && a.def.vehicle.use === "current") a.vehicle = car;
          this.next();
        }
        return;
      }
      case "hold": {
        const ok = a.vehicle ? car === a.vehicle && a.vehicle.physics.speed < 1 : true;
        a.progress = ok ? a.progress + dt : Math.max(0, a.progress - dt);
        if (a.progress >= s.seconds) this.next();
        return;
      }
      case "collect": {
        const reach = car ? 3.2 : 1.6;
        s.items.forEach((it, i) => {
          if (!a.collected[i] && Math.hypot(pos.x - it.x, pos.z - it.z) < reach) {
            a.collected[i] = true;
            life.events.emit("collected", { t: life.elapsed, id: `${a.def.id}:${i}`, total: a.collected.filter(Boolean).length });
          }
        });
        if (a.collected.every(Boolean)) this.next();
        return;
      }
      case "checkpoints": {
        const p = s.points[a.checkpoint];
        if (Math.hypot(pos.x - p.x, pos.z - p.z) < s.radius) {
          a.checkpoint++;
          life.events.emit("stage", { t: life.elapsed, challenge: a.def.id, index: a.checkpoint, id: "checkpoint", total: s.points.length });
          if (a.checkpoint >= s.points.length) this.next();
        }
        return;
      }
      case "tail": {
        const t = a.target!;
        const gap = Math.hypot(pos.x - t.vehicle.physics.x, pos.z - t.vehicle.physics.z);
        if (t.waiting) {
          // The cab pulls away once Christopher is close behind, at the wheel.
          if (car && gap < s.max) {
            t.waiting = false;
            t.vehicle.autonomous = true;
            t.vehicle.physics.wake();
          }
          return;
        }
        a.lostFor = gap > s.max ? a.lostFor + dt : 0;
        a.closeFor = gap < s.min && !t.arrived ? a.closeFor + dt : 0;
        if (a.lostFor > 8) return this.fail("You lost the cab.");
        if (a.closeFor > 4) return this.fail("The driver spotted you.");
        if (t.arrived && gap < s.max + 10) this.next();
        return;
      }
      case "chase": {
        const t = a.target!;
        if (t.vehicle.health <= s.disableAt) {
          t.disabled = true;
          t.driver.hold();
          t.vehicle.autonomous = false;
          this.next();
        } else if (t.arrived) this.fail("The van got away.");
        return;
      }
      case "race": {
        const t = a.target!;
        const mine = car && (!a.vehicle || car === a.vehicle);
        if (mine && Math.hypot(pos.x - s.finish.x, pos.z - s.finish.z) < s.radius) this.next();
        else if (t.arrived) this.fail("The rival van got there first.");
        return;
      }
      case "escape":
        if (life.stars === 0) this.next();
        return;
      case "photo": {
        const g = life.game;
        const onFoot = g.interaction.state === GameplayState.OnFoot;
        const dx = s.at.x - g.player.position.x,
          dz = s.at.z - g.player.position.z;
        const d = Math.hypot(dx, dz);
        const facing = d > 0.5 ? (Math.sin(g.camera.yaw) * dx + Math.cos(g.camera.yaw) * dz) / d : 0;
        const framed = onFoot && d < s.range && facing > 0.95;
        a.progress = framed ? a.progress + dt : 0;
        if (a.progress >= 2) this.next();
        return;
      }
    }
  }

  /** The other car in a job drives its route at the AI rate, and parks at the end. */
  private driveTarget(dt: number): void {
    const t = this.active?.target;
    if (!t || t.arrived || t.disabled || t.waiting) return;
    this.driverTime += dt;
    if (this.driverTime < 1 / 30) return;
    const world = this.life.driverWorld;
    world.walker = this.driving ? null : this.life.game.player.position;
    t.driver.update(this.driverTime, world);
    this.driverTime = 0;
    const p = t.vehicle.physics;
    if (Math.hypot(p.x - t.driver.targetX, p.z - t.driver.targetZ) < 5) {
      t.driver.hold();
      if (p.speed < 0.6) {
        t.arrived = true;
        t.vehicle.autonomous = false;
      }
    }
  }

  /** The progress word for the HUD: a count, a gap, a meter. */
  get detail(): string {
    const a = this.active,
      s = this.stage;
    if (!a || !s) return "";
    const pos = this.life.playerPosition();
    switch (s.kind) {
      case "collect":
        return `${a.collected.filter(Boolean).length} of ${s.items.length} found`;
      case "checkpoints":
        return `Stop ${Math.min(a.checkpoint + 1, s.points.length)} of ${s.points.length}`;
      case "tail": {
        const t = a.target!;
        const gap = Math.round(Math.hypot(pos.x - t.vehicle.physics.x, pos.z - t.vehicle.physics.z));
        return t.waiting ? `Get a car and pull up within ${s.max} m · ${gap} m away` : `${gap} m to the cab`;
      }
      case "chase":
        return `Van ${Math.max(0, Math.round(((a.target!.vehicle.health - s.disableAt) / (100 - s.disableAt)) * 100))}% intact`;
      case "race": {
        const t = a.target!.vehicle.physics;
        const them = Math.round(Math.hypot(t.x - s.finish.x, t.z - s.finish.z));
        const you = Math.round(Math.hypot(pos.x - s.finish.x, pos.z - s.finish.z));
        return `You ${you} m · rival ${them} m from the mill`;
      }
      case "hold":
        return `${Math.min(100, Math.round((a.progress / s.seconds) * 100))}%`;
      case "photo":
        return a.progress > 0 ? "Hold steady…" : `${Math.round(Math.hypot(pos.x - s.at.x, pos.z - s.at.z))} m away`;
      case "escape":
        return `${this.life.stars} ★`;
      default:
        return "";
    }
  }

  private pass(): void {
    const a = this.active!;
    const life = this.life;
    this.finish();
    if (life.payOnce(MISSION_PAID(a.def.id), a.def.pay, "MISSION COMPLETE", a.def.title)) {
      life.tell(`${a.def.giver.name}: ${a.def.outro}`, 6);
      life.events.emit("stage", { t: life.elapsed, challenge: a.def.id, index: 99, id: "complete", total: 0 });
    }
  }

  private fail(reason: string): void {
    const a = this.active;
    if (!a) return;
    this.finish();
    this.life.announce("MISSION FAILED", reason, 4, "bad");
  }

  /** Tidy up after a job: its cars go unless Christopher is driving one. */
  private finish(): void {
    const a = this.active;
    if (!a) return;
    this.active = null;
    if (a.target) {
      this.life.locked.delete(a.target.vehicle);
      this.life.game.vehicles.despawn(a.target.vehicle);
    }
    if (a.spawned && a.vehicle && a.vehicle !== this.life.game.interaction.vehicle) {
      this.life.owned.delete(a.vehicle);
      this.life.game.vehicles.despawn(a.vehicle);
    }
  }

  /** Abandon a job without paying (a mission retry, the street going away). */
  cancel(): void {
    this.dialog = null;
    this.finish();
  }

  dispose(): void {
    this.cancel();
    this.offDown();
    const list = this.life.game.interaction.providers;
    const at = list.indexOf(this.offer);
    if (at >= 0) list.splice(at, 1);
  }
}
