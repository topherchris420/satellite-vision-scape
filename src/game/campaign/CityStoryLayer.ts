import { confirmTravelCheckpoint } from "./travelCheckpoint";
import type { InputState } from "../core/Input";
import type { Game, GameLayer } from "../Game";
import { CityLife } from "../city/CityLife";
import type { KeyValueStorage } from "../afterhours/progress";
import { AiDriver, type DriverWorld } from "../freeroam/Traffic";
import { RoadNetwork } from "../freeroam/Roads";
import { TRANSPORT_HAULER } from "../freeroam/fleet";
import type { InteractableProvider } from "../interaction/InteractionManager";
import { BAKERY, CITY_DISTRICT, DELIVERY_ROUTE, LAB, SHELTER } from "../world/buildCityWorld";
import { CURB } from "../city/streets";
import type { Vehicle } from "../vehicles/Vehicle";
import {
  BAKERY_KEY,
  bakeryStep,
  fileAnswer,
  freshTail,
  parseBakery,
  sampleDelivery,
  type BakerySave,
} from "./bakery";
import type { Verdict } from "./sanFierro";

export type CityPhase =
  | "meet"
  | "briefing"
  | "board"
  | "tail"
  | "interview"
  | "receipt"
  | "return"
  | "report"
  | "filed"
  /** The case is filed and the report closed: the city is the player's. */
  | "free"
  | "failed";
const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

const CHECKPOINT_PHASE = {
  briefing: "meet",
  departure: "board",
  return: "return",
  report: "report",
  filed: "filed",
} as const satisfies Record<BakerySave["checkpoint"], CityPhase>;

/** What R.A.I.N. pays for a filed Daily Bread report. */
export const CASE_FEE = 250;
/** Phases in which the street is live and the player has their hands free. */
const PLAYING: readonly CityPhase[] = ["meet", "board", "tail", "interview", "return", "free"];

export class CityStoryLayer implements GameLayer {
  readonly wagon: Vehicle;
  readonly van: Vehicle;
  readonly driver: AiDriver;
  readonly tail = freshTail();
  /** The street under the story: health, wanted level, weapons, wallet, traffic and police. */
  readonly life: CityLife;
  phase: CityPhase = "meet";
  record: BakerySave;
  arrived = false;
  failure = "";
  storageOK: boolean;
  elapsed = 0;
  get attention() {
    return this.life.attention;
  }
  get sidearm() {
    return this.life.sidearm;
  }
  get health() {
    return this.life.health;
  }
  set health(value: number) {
    this.life.health = value;
  }
  get lastShot() {
    return this.life.lastShot;
  }
  get cash() {
    return this.life.cash;
  }
  // Six city HUD stars span the full continuous attention meter.
  get wanted() {
    return this.life.stars;
  }
  get clock() {
    const minutes = (6 * 60 + 42 + Math.floor(this.elapsed / 3)) % 1440;
    return [Math.floor(minutes / 60), minutes % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
  }
  get canEquip() {
    return this.life.canEquip && PLAYING.includes(this.phase);
  }
  toggleEquipment() {
    this.life.weaponsLocked = !PLAYING.includes(this.phase);
    this.life.cycleWeapon();
  }
  update(_dt: number, _input: InputState) {
    this.life.weaponsLocked = !PLAYING.includes(this.phase);
  }
  private disposed = false;
  private driverTime = 0;
  private readonly world: DriverWorld;
  private readonly removeLayer: () => void;
  private readonly removeImpact: () => void;
  private readonly removeRespawn: () => void;
  private readonly previousFilter: Game["interaction"]["enterFilter"];
  private readonly ownsLife: boolean;
  private readonly onVanShot = (v: Vehicle) => {
    if (v === this.van && this.phase === "tail") {
      this.van.damage(12);
      this.fail("Gunfire hit the delivery van. Nico called off the run.");
    }
  };

  constructor(
    readonly game: Game,
    private readonly storage: KeyValueStorage | null,
    private readonly locks?: Pick<LockManager, "request">,
    /** The street to play on (traffic, police, wallet). Without one, a quiet street of its own. */
    life?: CityLife,
  ) {
    this.ownsLife = !life;
    this.life = life ?? new CityLife(game, { ambient: false });
    this.storageOK = !!storage;
    let raw: string | null = null;
    try {
      raw = storage?.getItem(BAKERY_KEY) ?? null;
    } catch {
      this.storageOK = false;
    }
    this.record = parseBakery(raw);
    this.wagon = game.vehicles.vehicles[0];
    this.van = game.vehicles.spawn(
      TRANSPORT_HAULER,
      {
        callsign: "DAWN-1",
        paint: "#e4ad50",
        rear: "canopy",
        canvas: "#a4512e",
        roof: "bare",
      },
      BAKERY.x,
      BAKERY.z,
      0,
    );
    const roads = new RoadNetwork(DELIVERY_ROUTE, []);
    this.driver = new AiDriver(this.van, roads, 6.5);
    this.world = {
      collision: game.collision,
      roads,
      vehicles: game.vehicles.vehicles,
      people: this.life.people,
      walker: null,
    };
    this.life.owned.add(this.wagon);
    this.life.locked.add(this.van);
    // No street job while Nico's van is on the move or waiting at Harbor Table.
    this.life.storyBusy = () => ["board", "tail", "interview", "receipt"].includes(this.phase);
    this.life.vehicleShot.push(this.onVanShot);
    this.previousFilter = game.interaction.enterFilter;
    // On a quiet street the wagon is the only way to travel; a live street lends every car.
    if (!this.life.ambient) game.interaction.enterFilter = (v) => v === this.wagon;
    game.interaction.providers.push(this.offer);
    this.removeLayer = game.addLayer(this);
    this.removeRespawn = this.life.events.on("playerRespawned", () => {
      if (this.phase === "tail" || this.phase === "interview")
        this.fail("Christopher was out of action and the delivery went on without him.");
    });
    this.removeImpact = game.events.on("impact", (event) => {
      if (this.phase !== "tail" || !event.other) return;
      if (event.vehicleId !== this.van.id && event.otherVehicleId !== this.van.id) return;
      // Ignore parking taps. A closing speed of 7 m/s costs 10 of the van's 100 health.
      this.van.damage(Math.max(0, event.speed - 2) * 2);
    });
    this.restore();
  }

  /** Storage events and writes both consult the current value, including first answers. */
  syncSavedProgress(): boolean {
    if (!this.storage || this.disposed) return false;
    let saved: BakerySave;
    try {
      saved = parseBakery(this.storage.getItem(BAKERY_KEY));
      this.storageOK = true;
    } catch {
      this.storageOK = false;
      return false;
    }
    const step = bakeryStep(saved),
      localStep = bakeryStep(this.record);
    if (
      step < localStep ||
      (step === localStep && JSON.stringify(saved) === JSON.stringify(this.record))
    )
      return false;
    this.record = saved;
    this.restore();
    return true;
  }

  async confirmTravel(requireWrite = true) {
    const confirm = () =>
      confirmTravelCheckpoint(
        this.storage,
        BAKERY_KEY,
        this.record,
        parseBakery,
        bakeryStep,
        (record) => JSON.stringify({ version: 1, ...record }),
        requireWrite,
      );
    try {
      this.storageOK =
        this.locks && this.storage ? await this.locks.request(BAKERY_KEY, confirm) : confirm();
    } catch {
      this.storageOK = false;
    }
    return this.storageOK;
  }

  private save(record: BakerySave) {
    const before = this.record;
    const commit = () => {
      if (this.disposed || this.record !== before) return;
      try {
        if (this.syncSavedProgress()) return;
        if (this.storageOK)
          this.storage?.setItem(BAKERY_KEY, JSON.stringify({ version: 1, ...record }));
      } catch {
        // The mission can still advance in memory if storage becomes unavailable.
        this.storageOK = false;
      }
      this.record = record;
      this.phase = CHECKPOINT_PHASE[record.checkpoint];
      if (record.checkpoint === "filed") this.life.payOnce("daily-bread", CASE_FEE, "CASE FILED", "Daily Bread");
    };
    if (this.storage && this.locks) {
      // Serialize the read and write across same-origin tabs.
      void this.locks.request(BAKERY_KEY, commit).catch(commit);
    } else commit();
  }

  private restore() {
    const checkpoint = this.record.checkpoint;
    this.phase = CHECKPOINT_PHASE[checkpoint];
    const atShelter = checkpoint === "return";
    this.game.resetForScenario(
      atShelter ? { x: SHELTER.x, z: SHELTER.z, yaw: Math.PI } : CITY_DISTRICT.playerSpawn,
    );
    if (atShelter) this.wagon.place(-CURB, 212, 0);
    this.van.resetState();
    const [x, z] = DELIVERY_ROUTE[DELIVERY_ROUTE.length - 1];
    this.van.place(atShelter ? x : BAKERY.x, atShelter ? z : BAKERY.z, 0);
    this.life.revive();
    this.driver.reset();
    this.driver.hold();
    this.arrived = atShelter;
    this.driverTime = 0;
    Object.assign(this.tail, freshTail());
    this.failure = "";
  }

  private readonly offer: InteractableProvider = (x, _y, z) => {
    if (this.phase === "free") {
      const gap = distance({ x, z }, LAB);
      return gap > 4
        ? null
        : { id: "city-lab", label: "Read the filed report", distance: gap, priority: true, act: () => this.review() };
    }
    const atLab = this.phase === "meet" || this.phase === "return";
    if (!atLab && this.phase !== "interview") return null;
    const gap = distance({ x, z }, atLab ? LAB : SHELTER);
    if (gap > 5) return null;
    const label =
      this.phase === "meet" ? "Speak to Ines" : atLab ? "File findings" : "Speak to the driver";
    return {
      id: atLab ? "city-lab" : "city-driver",
      label,
      distance: gap,
      priority: true,
      act: () => {
        this.game.input.releaseAll();
        if (this.phase === "meet") this.phase = "briefing";
        else if (this.phase === "interview") this.phase = "receipt";
        else if (this.phase === "return") {
          this.save({ checkpoint: "report", cargo: null });
        }
      },
    };
  };

  acceptBriefing() {
    if (this.phase !== "briefing") return;
    this.save({ checkpoint: "departure" });
  }

  collectReceipt() {
    if (this.phase !== "receipt") return;
    this.save({ checkpoint: "return" });
  }

  answer(id: number, value: Verdict) {
    if (this.phase !== "report") return;
    const next = fileAnswer(this.record, id, value);
    if (next === this.record) return;
    this.save(next);
  }

  retry() {
    if (this.phase === "failed") this.restore();
  }

  /** Close the filed report and play on in the city. */
  roam() {
    if (this.phase === "filed") this.phase = "free";
  }

  /** Open the filed report again (from the lab, after roaming). */
  review() {
    if (this.phase === "free" && this.record.checkpoint === "filed") {
      this.game.input.releaseAll();
      this.phase = "filed";
    }
  }

  private fail(reason: string) {
    if (this.phase === "failed") return;
    this.failure = reason;
    this.phase = "failed";
    this.driver.hold();
    this.game.input.releaseAll();
  }

  get gap() {
    return distance(
      this.game.interaction.driven?.physics ?? this.game.player.position,
      this.van.physics,
    );
  }

  fixedStep(dt: number) {
    this.elapsed += dt;
    const working = ["board", "tail", "interview", "return"].includes(this.phase);
    if (working && this.wagon.wrecked) {
      this.fail("The research wagon cannot finish the run. Restart at your last checkpoint.");
      return;
    }
    const inWagon = this.game.interaction.driven === this.wagon;
    if (this.phase === "board" && inWagon) {
      this.phase = "tail";
      const [x, z] = DELIVERY_ROUTE[DELIVERY_ROUTE.length - 1];
      this.driver.pursue(x, z, 1);
      this.driver.waypoints = DELIVERY_ROUTE.slice(1).map(([px, pz]) => ({ x: px, z: pz }));
      this.van.autonomous = true;
    }
    if (this.phase !== "tail") return;
    const van = this.van.physics;
    if (!this.arrived) {
      this.driverTime += dt;
      if (this.driverTime >= 1 / 30) {
        this.world.walker = inWagon ? null : this.game.player.position;
        this.driver.update(this.driverTime, this.world);
        this.driverTime = 0;
      }
      if (Math.hypot(van.x - this.driver.targetX, van.z - this.driver.targetZ) < 5) {
        this.driver.hold();
        if (van.speed < 0.4) {
          this.arrived = true;
          this.van.autonomous = false;
        }
      }
    }
    const result = sampleDelivery(
      this.tail,
      dt,
      this.gap,
      inWagon,
      this.arrived,
      this.wagon.physics.speed < 0.5,
    );
    if (result.lost || this.van.health < 90) {
      this.fail(
        result.lost
          ? "The delivery van left your observation range."
          : "The delivery was interrupted by a collision.",
      );
    } else if (this.life.stars >= 2 && this.gap < 70) {
      this.fail("Nico saw the police chasing you and called off the run.");
    } else if (result.complete) this.phase = "interview";
  }

  dispose() {
    this.disposed = true;
    this.game.storySidearmDrawn = this.game.storyAiming = false;
    this.removeLayer();
    this.removeImpact();
    this.removeRespawn();
    const shot = this.life.vehicleShot.indexOf(this.onVanShot);
    if (shot >= 0) this.life.vehicleShot.splice(shot, 1);
    this.life.owned.delete(this.wagon);
    this.life.locked.delete(this.van);
    this.life.storyBusy = () => false;
    if (this.ownsLife) this.life.dispose();
    const list = this.game.interaction.providers;
    const index = list.indexOf(this.offer);
    if (index >= 0) list.splice(index, 1);
    this.game.interaction.enterFilter = this.previousFilter;
    this.game.vehicles.despawn(this.van);
  }
}
