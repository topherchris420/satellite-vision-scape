import { AgentSession } from "../agent/session";
import { FreeRoamSession } from "../agent/freeroam/session";
import * as THREE from "three";
import { CAMERA, EFFECTS, INTERACTION, SIMULATION } from "./config";
import { EventBus } from "./core/EventBus";
import type { GameEvents } from "./core/events";
import { GameplayState } from "./core/GameState";
import { InputState } from "./core/Input";
import { clamp } from "./core/math";
import { ThirdPersonCamera, createCameraFocus } from "./camera/ThirdPersonCamera";
import { CharacterAnimator } from "./player/CharacterAnimator";
import { CharacterVisual } from "./player/CharacterVisual";
import type { PlayerVisual } from "./player/PlayerVisual";
import { PlayerController, createMoveIntent } from "./player/PlayerController";
import { Locomotion } from "./player/PlayerState";
import { InteractionManager } from "./interaction/InteractionManager";
import { VehicleController } from "./vehicles/VehicleController";
import { VehicleManager } from "./vehicles/VehicleManager";
import { UTILITY_4X4 } from "./vehicles/VehicleSpec";
import type { Vehicle } from "./vehicles/Vehicle";
import { buildSiteWorld, type SiteWorld } from "./world/buildSiteWorld";
import type { CollisionWorld } from "./world/CollisionWorld";
import { SURFACE_PROPERTIES, type GroundQuery } from "./world/GroundQuery";
import type { GateSensorTarget } from "./world/BarrierGate";
import { WorldManager } from "./world/WorldManager";
import { MUSTANG_SPAWNS, PLAYER_SPAWN, VEHICLE_SPAWNS } from "./world/spawns";
import { DustSystem } from "./effects/DustSystem";
import { GameAudio } from "./audio/GameAudio";
import { FreeRoamAudio, type SirenSource } from "./audio/FreeRoamAudio";
import { EmergencyLights } from "./effects/EmergencyLights";
import { GunEffects } from "./effects/GunEffects";
import { Jitter } from "./effects/Jitter";
import { VehicleEffects } from "./effects/VehicleEffects";
import { RESPONSE_UNIT } from "./freeroam/fleet";
import { HudModel } from "./hud/HudModel";
import { FreeRoam } from "./freeroam/FreeRoam";
import { FreeRoamVisuals } from "./freeroam/FreeRoamVisuals";
import { AfterHours } from "./afterhours/AfterHours";
import { AfterHoursVisuals } from "./afterhours/AfterHoursVisuals";
import { browserStorage, type CharacterKind, type KeyValueStorage } from "./afterhours/progress";
import type { ShotRecord } from "./freeroam/types";

export type TimeOfDay = "day" | "dusk" | "night";

/**
 * A system added to the running game from outside it (loaded on demand, so
 * an ordinary visit never downloads it). Each hook runs right after the
 * built-in systems of the same phase; none may change how movement,
 * vehicle physics or collision work.
 */
export interface GameLayer {
  /** Once per simulated frame, after the built-in input handling. */
  update?(dt: number, input: InputState): void;
  /** Each fixed physics step. */
  fixedStep?(dt: number): void;
  /** Once per rendered frame (dt is 0 while the world is frozen). */
  present?(dt: number, camera: THREE.PerspectiveCamera | null): void;
  /** Drive the camera this frame instead of the follow camera; true when it did. */
  cinematic?(dt: number, camera: THREE.PerspectiveCamera): boolean;
}

export interface GameDistrict {
  buildWorld: () => SiteWorld;
  playerSpawn: typeof PLAYER_SPAWN;
  vehicleSpawns: typeof VEHICLE_SPAWNS;
}

export interface GameOptions {
  district?: GameDistrict;
  /** Build meshes, lights, particles and audio. False for headless tests. */
  visuals: boolean;
  /** Dust sprite texture (browser only). */
  dustSprite?: THREE.Texture | null;
  /**
   * Where After Hours keeps progress. Defaults to localStorage in the
   * browser and to none (in-memory only) headless.
   */
  storage?: KeyValueStorage | null;
}

export interface FrameOptions {
  /** Advance gameplay (false while paused or in another camera mode). */
  simulate: boolean;
  /** Camera to drive, or null to leave the camera alone. */
  camera: THREE.PerspectiveCamera | null;
  /** Show the pre-deploy establishing orbit instead of the gameplay camera. */
  establishing: boolean;
}

// Suspended dust reads paler than the red ground it rises from.
const DUST_TINT: Record<TimeOfDay, string> = { day: "#dcc4a6", dusk: "#d8b08c", night: "#7a8092" };
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** How far the player has to be before a wrecked guest car is put right (m). */
const GUEST_RETURN_DISTANCE = 140;

/**
 * The playable world. Owns every gameplay system and advances them in a
 * fixed order each rendered frame:
 *
 *   interaction (state machine, prompts)
 *   → fixed-step physics: player, vehicles, barriers (120 Hz, interpolated)
 *   → presentation: vehicles, character, world, effects, camera, audio, HUD
 *
 * The class is renderer-agnostic: React Three Fiber mounts `root` and calls
 * `frame`, while tests drive it headless with `visuals: false`.
 */
export class Game {
  readonly events = new EventBus<GameEvents>();
  readonly input = new InputState();
  readonly agent: AgentSession;
  readonly root = new THREE.Group();
  readonly collision: CollisionWorld;
  readonly ground: GroundQuery;
  readonly world: WorldManager;
  readonly player: PlayerController;
  readonly animator = new CharacterAnimator();
  readonly vehicles: VehicleManager;
  readonly vehicleController = new VehicleController();
  readonly camera: ThirdPersonCamera;
  readonly interaction: InteractionManager;
  readonly dust: DustSystem | null;
  /** Tyre marks, smoke, sparks, debris and burning wrecks (null headless). */
  readonly vehicleFx: VehicleEffects | null;
  /** Light bars on the site's response units (null headless). */
  private readonly lightBars: EmergencyLights | null;
  /** Muzzle flashes and bullet strikes (null headless). */
  private readonly gunFx: GunEffects | null;
  readonly audio: GameAudio | null;
  private freeRoamAudio: FreeRoamAudio | null = null;
  readonly hud = new HudModel();
  /** The fictional After Hours expansion (inactive until started). */
  readonly afterHours: AfterHours;
  /** The open-world layer: crowd, traffic, security, weapon, challenges (inactive until started). */
  readonly freeRoam: FreeRoam;
  /** Who plays Free Roam, how a run is recorded, replayed and compared (inactive until started). */
  readonly roam: FreeRoamSession;
  /** World point the gameplay is centred on (shadow frustum, telemetry). */
  readonly focusPoint = new THREE.Vector3();
  focusHeading = 0;

  private accumulator = 0;
  /** The car the player asked to be let straight into (see `takeWheel`). */
  private boarding: string | null = null;
  private alpha = 1;
  private time: TimeOfDay = "day";
  private characterVisual: CharacterVisual | null;
  /** A layer's own figure for the player (the hidden case's Christopher), shown in place of the default. */
  private visualOverride: PlayerVisual | null = null;
  private kind: CharacterKind = "soldier";
  private carrying = false;
  private dustOverride: string | null = null;
  private readonly movementLocks = new Set<string>();
  private readonly listenerForward = new THREE.Vector3();
  private readonly listenerUp = new THREE.Vector3();
  private readonly focus = createCameraFocus();
  private readonly axes = { x: 0, y: 0 };
  private readonly intent = createMoveIntent();
  private readonly look = { x: 0, y: 0, zoom: 0, aim: 0 };
  private readonly sensorPool: GateSensorTarget[] = [];
  private readonly dustCarry = [0, 0];
  private readonly wheelWorld = new THREE.Vector3();
  private readonly unsubscribers: (() => void)[] = [];
  private readonly layers: GameLayer[] = [];
  private layerCinematic = false;

  private readonly vehicleSpawns: typeof VEHICLE_SPAWNS;
  /** Cars that only free exploration has (see `syncGuests`). */
  private readonly guests: { vehicle: Vehicle; home: { x: number; z: number; yaw: number } }[] = [];
  private guestsHere = true;

  constructor(options: GameOptions) {
    this.root.name = "game";
    const site = (options.district?.buildWorld ?? buildSiteWorld)();
    const spawnPoint = options.district?.playerSpawn ?? PLAYER_SPAWN;
    this.vehicleSpawns = options.district?.vehicleSpawns ?? VEHICLE_SPAWNS;
    this.collision = site.collision;
    this.ground = site.ground;
    this.world = new WorldManager(
      site.gateSites,
      this.collision,
      this.ground,
      this.events,
      options.visuals,
    );
    this.player = new PlayerController(this.collision, this.ground, this.events);
    this.characterVisual = options.visuals ? new CharacterVisual() : null;
    this.vehicles = new VehicleManager({
      ground: this.ground,
      collision: this.collision,
      events: this.events,
      visuals: options.visuals,
    });
    this.camera = new ThirdPersonCamera(this.collision, this.ground);
    this.interaction = new InteractionManager({
      player: this.player,
      vehicles: this.vehicles,
      world: this.world,
      collision: this.collision,
      ground: this.ground,
      events: this.events,
    });
    this.dust = options.visuals
      ? new DustSystem(EFFECTS.dustPoolSize, options.dustSprite ?? null)
      : null;
    this.vehicleFx = options.visuals ? new VehicleEffects(options.dustSprite ?? null, this.ground) : null;
    this.lightBars = options.visuals ? new EmergencyLights(options.dustSprite ?? null) : null;
    this.gunFx = this.vehicleFx
      ? new GunEffects(
          options.dustSprite ?? null,
          this.vehicleFx.sparks,
          this.dust,
          (x, z) => this.ground.heightAt(x, z),
          new Jitter(0x6a7e),
        )
      : null;
    this.audio = options.visuals ? new GameAudio() : null;

    for (const spawn of this.vehicleSpawns) {
      const vehicle = this.vehicles.spawn(UTILITY_4X4, spawn.variant, spawn.x, spawn.z, spawn.yaw);
      // Parked in gear with the handbrake on, so a shunted vehicle is held.
      this.vehicleController.applyParked(vehicle.controls);
    }
    if (!options.district)
      for (const { variant, ...home } of MUSTANG_SPAWNS) {
        const vehicle = this.vehicles.spawnMustang(variant, home.x, home.z, home.yaw);
        this.vehicleController.applyParked(vehicle.controls);
        this.guests.push({ vehicle, home });
      }
    this.player.teleport(spawnPoint.x, spawnPoint.z, spawnPoint.yaw);
    this.player.interpolate(1);
    this.updateFocus();
    this.camera.snapBehind(this.focus);

    this.root.add(this.world.root, this.vehicles.root);
    if (this.characterVisual) this.root.add(this.characterVisual.root);
    if (this.dust) this.root.add(this.dust.points);
    if (this.vehicleFx) this.root.add(this.vehicleFx.root);
    if (this.gunFx) this.root.add(this.gunFx.root);
    this.wireEvents();
    this.afterHours = new AfterHours(
      this,
      options.storage !== undefined ? options.storage : options.visuals ? browserStorage() : null,
      options.visuals ? () => new AfterHoursVisuals((x, z) => this.ground.heightAt(x, z)) : null,
    );
    this.agent = new AgentSession(this);
    this.freeRoam = new FreeRoam({
      events: this.events,
      interaction: this.interaction,
      player: this.player,
      vehicles: this.vehicles,
      camera: this.camera,
      collision: this.collision,
      ground: this.ground,
      world: this.world,
      root: this.root,
      hud: this.hud,
      afterHours: this.afterHours,
      arbiter: this.agent.controls,
      resetForScenario: (spawn) => this.resetForScenario(spawn),
      createVisuals: options.visuals ? () => new FreeRoamVisuals() : null,
    });
    if (this.audio)
      this.freeRoamAudio = new FreeRoamAudio(
        this.audio,
        this.freeRoam.events,
        () => this.freeRoam.playerPosition(),
        this.unitsOnCall,
      );
    // Gunfire, seen and felt: the flash and the strike, and a kick of the view when the player fires.
    this.unsubscribers.push(
      this.freeRoam.events.on("shot", (e) => {
        this.gunFx?.shot(e);
        if (this.gunFx && e.source !== "security") this.camera.addShake(0.05);
      }),
    );
    this.roam = new FreeRoamSession({
      freeRoam: this.freeRoam,
      events: this.events,
      arbiter: this.agent.controls,
    });
  }

  /**
   * Put the site back as it is at the start of a run: the fleet parked where it
   * was, the gates shut, nothing in progress, and the player at `spawn`. Used
   * by Free Roam scenarios so two runs of one seed begin identically.
   */
  resetForScenario(spawn: { x: number; z: number; yaw: number }): void {
    this.boarding = null;
    this.interaction.reset();
    this.vehicleController.reset();
    this.world.reset();
    this.showGuests(false);
    this.camera.firstPerson = false;
    this.vehicles.vehicles.forEach((v, i) => {
      const home = this.vehicleSpawns[i];
      if (!home) return;
      v.resetState();
      v.place(home.x, home.z, home.yaw);
      this.vehicleController.applyParked(v.controls);
    });
    this.player.teleport(spawn.x, spawn.z, spawn.yaw);
    this.player.interpolate(1);
    this.accumulator = 0;
    this.alpha = 1;
    this.updateFocus();
    this.camera.snapBehind(this.focus);
    this.input.releaseAll();
    this.agent.controls.synthetic.releaseAll();
    this.vehicleFx?.clear();
    this.gunFx?.clear();
  }

  /** Bring the guest cars back to their bays, as new, or take them off the site. */
  private showGuests(here: boolean): void {
    if (here === this.guestsHere) return;
    this.guestsHere = here;
    for (const { vehicle, home } of this.guests) {
      if (here) this.parkGuest(vehicle, home);
      this.vehicles.setPresent(vehicle, here);
    }
  }

  private parkGuest(vehicle: Vehicle, home: { x: number; z: number; yaw: number }): void {
    vehicle.resetState();
    vehicle.place(home.x, home.z, home.yaw);
    this.vehicleController.applyParked(vehicle.controls);
  }

  /**
   * The Mustangs are here for exploring. Free Roam's runs are recorded, replayed and
   * hashed vehicle by vehicle, so they leave before one starts and return after it.
   * One that was bent and left behind is back in its bay, repaired, once the player
   * is well away from both.
   */
  private syncGuests(): void {
    if (this.guests.length === 0) return;
    this.showGuests(!this.freeRoam.active);
    if (!this.guestsHere) return;
    const p = this.focusPoint;
    for (const { vehicle: v, home } of this.guests) {
      if (v.driven || v === this.interaction.vehicle || !v.bent) continue;
      const away = Math.min(
        Math.hypot(v.physics.x - p.x, v.physics.z - p.z),
        Math.hypot(home.x - p.x, home.z - p.z),
      );
      if (away > GUEST_RETURN_DISTANCE) this.parkGuest(v, home);
    }
  }

  /** Put the player on foot at a spot and frame them from behind (a respawn). */
  teleportPlayer(x: number, z: number, yaw: number): void {
    this.boarding = null;
    this.player.teleport(x, z, yaw);
    this.player.interpolate(1);
    this.updateFocus();
    this.camera.snapBehind(this.focus);
  }

  /**
   * The short way into a parked car: stands the player at its driver's door and, as soon as
   * the game offers to let them in, asks for it on their behalf, as pressing E there does.
   */
  takeWheel(id: string): boolean {
    if (this.freeRoam.active || this.afterHours.active || this.controlSource() !== "human") return false;
    if (this.interaction.state !== GameplayState.OnFoot) return false;
    const v = this.vehicles.vehicles.find((q) => q.id === id);
    if (!v) return false;
    const { x, z, yaw } = v.physics;
    // Two steps out from the door and one back, so that they walk up to it.
    const out = (v.driverDoor === 0 ? 1 : -1) * (v.spec.collider.halfWidth + 1.5);
    const along = v.spec.doors.hingeZ - 1.6;
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    this.teleportPlayer(x + out * c + along * s, z - out * s + along * c, yaw - Math.sign(out) * (Math.PI / 2 - 0.3));
    this.boarding = id;
    return true;
  }

  /** The player's character visual (null headless). */
  get character(): CharacterVisual | null {
    return this.characterVisual;
  }

  get characterKind(): CharacterKind {
    return this.kind;
  }

  controlSource(): "human" | "agent" {
    return this.agent?.controls.source === "human" ? "human" : this.agent ? "agent" : "human";
  }

  get timeOfDay(): TimeOfDay {
    return this.time;
  }

  /** Swap the character's look; movement, seating and collision are unchanged. */
  setCharacterKind(kind: CharacterKind): void {
    if (kind === this.kind) return;
    this.kind = kind;
    if (!this.characterVisual) return;
    const visible = this.characterVisual.visible;
    this.characterVisual.dispose();
    this.characterVisual = new CharacterVisual({ variant: kind });
    this.characterVisual.visible = visible && !this.visualOverride;
    this.characterVisual.setCarrying(this.carrying);
    this.root.add(this.characterVisual.root);
  }

  setCarrying(carrying: boolean): void {
    if (carrying === this.carrying) return;
    this.carrying = carrying;
    this.characterVisual?.setCarrying(carrying);
    this.visualOverride?.setCarrying(carrying);
  }

  /**
   * Show another figure for the player (null restores the default). The
   * caller owns the figure and disposes it; movement, seating and collision
   * are unchanged.
   */
  setPlayerVisual(visual: PlayerVisual | null): void {
    if (visual === this.visualOverride) return;
    this.visualOverride?.root.removeFromParent();
    this.visualOverride = visual;
    if (visual) {
      visual.setCarrying(this.carrying);
      visual.visible = this.characterVisual?.visible ?? true;
      this.root.add(visual.root);
    }
    // The frame loop settles visibility (camera occlusion) from here on.
    if (this.characterVisual) this.characterVisual.visible = !visual;
  }

  /** The figure currently standing in for the player (null headless). */
  get playerVisual(): PlayerVisual | null {
    return this.visualOverride ?? this.characterVisual;
  }

  /** Presentation-only dust colour (Altered Signal); null restores the time-of-day tint. */
  setDustTint(color: string | null): void {
    if (color === this.dustOverride) return;
    this.dustOverride = color;
    this.dust?.setTint(color ?? DUST_TINT[this.time]);
  }

  /** Hold the player still on foot while `owner` needs the movement keys. */
  lockMovement(owner: string, locked: boolean): void {
    if (locked) this.movementLocks.add(owner);
    else this.movementLocks.delete(owner);
  }

  get movementLocked(): boolean {
    return this.movementLocks.size > 0;
  }

  private wireEvents(): void {
    const on = <K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void) =>
      this.unsubscribers.push(this.events.on(type, fn));
    on("message", (e) => this.hud.showMessage(e.text, INTERACTION.messageDuration));
    on("stateChange", (e) => {
      if (e.to === GameplayState.EnteringVehicle) {
        const v = this.interaction.vehicle;
        if (v) v.headlights = this.time !== "day";
      }
      if (e.to === GameplayState.OnFoot && e.from === GameplayState.ExitingVehicle) {
        this.vehicleController.reset();
      }
    });
    on("vehicleExit", () => {
      for (const v of this.vehicles.vehicles)
        if (!v.driven) this.vehicleController.applyParked(v.controls);
    });
    on("impact", (e) => {
      if (this.interaction.driven && e.vehicleId === this.interaction.driven.id) {
        this.camera.addShake(e.speed * CAMERA.shake.impactScale);
      }
      this.audio?.impact(e.speed);
      if (this.vehicleFx) {
        const struck = e.vehicleId === null ? null : (this.vehicles.vehicles.find((v) => v.id === e.vehicleId) ?? null);
        this.vehicleFx.impact(e, struck);
      }
      if (e.other)
        for (const v of this.vehicles.vehicles)
          if (v.id === e.vehicleId || v.id === e.otherVehicleId) v.strike(e.x, e.y, e.z, e.speed);
      if (this.dust && e.speed > 2) {
        for (let i = 0; i < 6; i++) {
          this.dust.emit(
            e.x,
            e.y - 0.4,
            e.z,
            (Math.random() - 0.5) * 3,
            0.8 + Math.random(),
            (Math.random() - 0.5) * 3,
            1.2,
            1.6,
            0.35,
          );
        }
      }
    });
    on("footstep", (e) => this.audio?.footstep(e.surface, e.intensity));
    on("land", (e) => {
      this.audio?.land(e.surface, e.speed);
      if (this.dust && SURFACE_PROPERTIES[e.surface].dust > 0.5) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          this.dust.emit(
            e.x,
            e.y + 0.05,
            e.z,
            Math.cos(a) * 1.1,
            0.25,
            Math.sin(a) * 1.1,
            0.55,
            1,
            0.25,
          );
        }
      }
    });
    on("doorOpen", () => this.audio?.door(true));
    on("doorClose", () => this.audio?.door(false));
    on("gateMove", (e) => {
      if (Math.hypot(e.x - this.focusPoint.x, e.z - this.focusPoint.z) < 60)
        this.audio?.gate(e.raising);
    });
    this.animator.onFootstep = (_foot, speed) => {
      const p = this.player.position;
      const surface = this.player.surface;
      this.events.emit("footstep", {
        x: p.x,
        y: p.y,
        z: p.z,
        surface,
        intensity: clamp(speed / 6.5, 0.2, 1),
      });
      // Running footfalls kick up a little dust on loose ground.
      if (this.dust && speed >= EFFECTS.footDustSpeed && SURFACE_PROPERTIES[surface].dust > 0.5) {
        this.dust.emit(
          p.x,
          p.y + 0.08,
          p.z,
          (Math.random() - 0.5) * 0.6,
          0.35,
          (Math.random() - 0.5) * 0.6,
          0.45,
          0.9,
          0.22,
        );
      }
    };
  }

  setTimeOfDay(time: TimeOfDay): void {
    this.time = time;
    this.dust?.setTint(this.dustOverride ?? DUST_TINT[time]);
  }

  /** Add a layer; the returned function removes it again. */
  addLayer(layer: GameLayer): () => void {
    if (!this.layers.includes(layer)) this.layers.push(layer);
    return () => {
      const at = this.layers.indexOf(layer);
      if (at >= 0) this.layers.splice(at, 1);
      this.layerCinematic = false;
    };
  }

  /** Called from the user gesture that starts play (enables audio). */
  unlockAudio(): void {
    this.audio?.unlock();
  }

  setPaused(paused: boolean): void {
    if (paused) {
      this.agent.runtime.toHuman("paused");
      this.roam.runtime.toHuman("paused");
      this.audio?.suspend();
      this.input.releaseAll();
    } else {
      this.audio?.resume();
    }
    this.afterHours.setPaused(paused);
  }

  // --- Frame --------------------------------------------------------------------

  frame(rawDt: number, options: FrameOptions): void {
    // A replay releases recorded frames, each with the length it had the first time.
    const pacer = options.simulate && this.freeRoam.active ? this.freeRoam.control.pacer : null;
    if (pacer) {
      pacer.pace(rawDt, (dt) => this.runFrame(dt, options));
      return;
    }
    this.runFrame(Math.min(rawDt, SIMULATION.maxFrameDelta), options);
  }

  private runFrame(dt: number, options: FrameOptions): void {
    // The two expansions share the avatar and the controls: only one may be running.
    if (this.freeRoam.active && this.afterHours.active) this.roam.stop();
    this.agent.beforeFrame(dt, options.simulate);
    this.roam.beforeFrame(dt, options.simulate);
    if (options.simulate) {
      this.syncGuests();
      this.freeRoam.beginFrame(dt);
      this.handleFrameInput(dt);
      this.accumulator += dt;
      let steps = 0;
      const step = SIMULATION.fixedTimeStep;
      while (this.accumulator >= step && steps < SIMULATION.maxSubSteps) {
        this.fixedStep(step);
        this.accumulator -= step;
        steps++;
      }
      if (steps === SIMULATION.maxSubSteps) this.accumulator = 0;
      this.alpha = this.accumulator / step;
    }
    // The world freezes when not simulating, but the camera keeps animating
    // (intro glides, the establishing orbit) on real frame time.
    this.present(options.simulate ? dt : 0, dt, options);
    this.agent.afterFrame(dt, options.simulate);
    this.roam.afterFrame(dt, options.simulate);
    this.agent.controls.synthetic.endFrame();
    this.input.endFrame();
  }

  private handleFrameInput(dt: number): void {
    const input = this.agent.controls.input;
    if (input.wasPressed("mute") && this.audio) {
      this.hud.update({ muted: this.audio.toggleMute() });
    }
    // Free Roam aims and records through the camera, so it keeps the one behind the player.
    if (this.freeRoam.active) this.camera.firstPerson = false;
    else if (input.wasPressed("firstPerson"))
      this.camera.setFirstPerson(!this.camera.firstPerson, this.focus);
    const dead = this.freeRoam.active && !this.freeRoam.alive;
    const locked = this.movementLocks.size > 0 || dead;
    if (this.boarding) {
      const { state, promptTarget } = this.interaction;
      if (state !== GameplayState.OnFoot || this.freeRoam.active) this.boarding = null;
      else if (promptTarget === this.boarding) input.virtual.interactRequested = true;
    }
    this.interaction.update(dt, input, locked);
    this.afterHours.update(dt, input);
    this.freeRoam.update(dt, input);
    for (const layer of this.layers) layer.update?.(dt, input);

    const driven = this.interaction.driven;
    if (driven && input.wasPressed("headlights")) {
      driven.headlights = !driven.headlights;
      this.events.emit("headlights", { on: driven.headlights });
    }

    input.moveAxes(this.axes);
    if (this.interaction.state === GameplayState.OnFoot && this.movementLocks.size > 0) {
      // Another system has the movement keys (e.g. turning a terminal dial).
      this.intent.magnitude = 0;
      this.intent.sprint = false;
    } else if (this.interaction.state === GameplayState.OnFoot) {
      // Camera-relative intent: forward is where the camera looks.
      const yaw = this.camera.yaw;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      // Camera right in world XZ is (-cos yaw, sin yaw).
      const dx = fx * this.axes.y - fz * this.axes.x;
      const dz = fz * this.axes.y + fx * this.axes.x;
      const length = Math.hypot(dx, dz);
      const moving = length > 1e-4;
      this.intent.dirX = moving ? dx / length : 0;
      this.intent.dirZ = moving ? dz / length : 0;
      this.intent.magnitude = Math.min(1, length);
      const aiming = this.freeRoam.aiming || this.storyAiming;
      this.intent.sprint = input.isDown("sprint") && !aiming;
      // Aiming slows the pace to a walk and turns the body to face the crosshair.
      this.intent.walk = (input.walkMode && !this.intent.sprint) || aiming;
      this.intent.aimYaw = aiming ? this.camera.yaw : null;
      if (input.wasPressed("jump")) this.player.requestJump();
    } else {
      this.intent.magnitude = 0;
    }

    if (driven && dead) {
      this.vehicleController.applyStop(driven.controls);
    } else if (driven) {
      this.vehicleController.update(
        dt,
        input,
        this.axes,
        driven.physics.forwardSpeed,
        driven.controls,
      );
    } else if (
      this.interaction.state === GameplayState.ExitingVehicle &&
      this.interaction.vehicle
    ) {
      const v = this.interaction.vehicle;
      if (v.driven) this.vehicleController.applyStop(v.controls);
      else this.vehicleController.applyParked(v.controls);
    }
  }

  private fixedStep(dt: number): void {
    if (this.interaction.playerActive) {
      this.player.fixedStep(dt, this.interaction.overrideIntent ?? this.intent);
    }
    this.vehicles.fixedStep(dt);
    this.afterHours.fixedStep(dt);
    this.freeRoam.fixedStep(dt);
    for (const layer of this.layers) layer.fixedStep?.(dt);

    const sensors = this.world.sensors;
    sensors.length = 0;
    this.vehicles.vehicles.forEach((v, i) => {
      if (!v.driven && !v.autonomous && !v.physics.awake) return;
      const s = (this.sensorPool[i] ??= { x: 0, z: 0, vx: 0, vz: 0, driven: false });
      s.x = v.physics.x;
      s.z = v.physics.z;
      s.vx = v.physics.vx;
      s.vz = v.physics.vz;
      // Traffic and response units raise the barriers for themselves, as a driver does.
      s.driven = v.driven || v.autonomous;
      sensors.push(s);
    });
    const walker = this.interaction.state === GameplayState.OnFoot ? this.player.position : null;
    this.world.fixedStep(dt, this.focusPoint.x, this.focusPoint.z, walker);
  }

  // --- Presentation ---------------------------------------------------------------

  private present(dt: number, cameraDt: number, options: FrameOptions): void {
    this.player.interpolate(this.alpha);
    const driven = this.interaction.driven;
    this.vehicles.frameUpdate(dt, this.alpha, driven);
    this.interaction.resolveCharacter();
    this.updateCharacter(dt);
    this.world.frameUpdate(dt);
    this.updateFocus();
    this.emitVehicleDust(dt);
    this.dust?.update(dt);
    this.vehicleFx?.update(dt, this.vehicles.vehicles, this.focusPoint);
    this.gunFx?.update(dt);
    this.lightBars?.update(
      dt,
      this.vehicles.vehicles,
      this.isResponseUnit,
      this.isResponding,
      this.time === "night" ? 1 : this.time === "dusk" ? 0.5 : 0,
    );

    if (options.camera) {
      if (options.establishing) {
        this.camera.updateEstablishing(cameraDt, this.focus, options.camera);
      } else if (
        !this.afterHours.updateCinematic(cameraDt, options.camera) &&
        !this.updateLayerCinematic(cameraDt, options.camera)
      ) {
        this.look.x = options.simulate ? this.agent.controls.input.lookX : 0;
        this.look.y = options.simulate ? this.agent.controls.input.lookY : 0;
        this.look.zoom = options.simulate ? this.agent.controls.input.zoom : 0;
        this.look.aim = (this.freeRoam.aiming || this.storyAiming) ? 1 : 0;
        this.camera.update(cameraDt, this.focus, this.look, options.camera);
      }
      const cinematic = this.afterHours.cinematic || this.layerCinematic || !!options.establishing;
      // Inside the character's head only the hands on the wheel are in view.
      const inHead = !cinematic && this.camera.inHead;
      const figure: PlayerVisual | null = this.visualOverride ?? this.characterVisual;
      const headless = figure !== null && "headVisible" in figure;
      const inside = inHead && (this.focus.mode === "foot" || !headless);
      const shown = cinematic || (!this.camera.characterOccluded && !inside);
      if (this.characterVisual) this.characterVisual.visible = shown && !this.visualOverride;
      if (this.visualOverride) this.visualOverride.visible = shown;
      if (figure && headless) figure.headVisible = !inHead;
      this.updateListener(options.camera);
    }
    this.freeRoamAudio?.frame(dt);

    this.updateAudio();
    this.afterHours.present(dt, options.camera);
    this.freeRoam.present(dt, this.alpha);
    for (const layer of this.layers) layer.present?.(dt, options.camera);
    this.updateHud(dt);
  }

  private updateLayerCinematic(dt: number, camera: THREE.PerspectiveCamera): boolean {
    this.layerCinematic = false;
    for (const layer of this.layers) {
      if (layer.cinematic?.(dt, camera)) {
        this.layerCinematic = true;
        return true;
      }
    }
    return false;
  }

  private readonly isResponseUnit = (v: Vehicle): boolean => v.spec === RESPONSE_UNIT;
  private readonly sirenPool: SirenSource[] = [];
  private readonly sirenList: SirenSource[] = [];
  /** Response units out on a call, for their sirens (presentation; reused objects). */
  private readonly unitsOnCall = (): readonly SirenSource[] => {
    const out = this.sirenList;
    out.length = 0;
    if (!this.freeRoam.active) return out;
    for (const v of this.vehicles.vehicles) {
      if (v.spec !== RESPONSE_UNIT || v.health <= 0 || !this.freeRoam.traffic.responding(v)) continue;
      const s = (this.sirenPool[out.length] ??= { id: "", x: 0, y: 0, z: 0 });
      s.id = v.id;
      s.x = v.physics.render.x;
      s.y = v.physics.render.y;
      s.z = v.physics.render.z;
      out.push(s);
    }
    return out;
  };
  private readonly isResponding = (v: Vehicle): boolean =>
    this.freeRoam.active
      ? this.freeRoam.traffic.responding(v)
      : (this.respondingHook?.(v) ?? false);

  /** The Web Audio listener rides with the camera (spatial radio). */
  private updateListener(camera: THREE.PerspectiveCamera): void {
    const audio = this.audio;
    if (!audio?.ready) return;
    const f = camera.getWorldDirection(this.listenerForward);
    const u = this.listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const p = camera.position;
    audio.setListener(p.x, p.y, p.z, f.x, f.y, f.z, u.x, u.y, u.z);
  }

  /** A story layer can equip the shared player rig while its district is active. */
  storySidearmDrawn = false;
  /** …and raise it: the over-the-shoulder camera, a walking pace and the body turned to the crosshair. */
  storyAiming = false;
  /** A layer's melee swing: bump `serial` to play one jab (presentation; timed here on frame time). */
  readonly storyPunch: { serial: number; side: 0 | 1 } = { serial: 0, side: 0 };
  private punchSeen = 0;
  private punchT = 1;
  /**
   * A layer's own response units (the city police): whether a vehicle's light bar is on.
   * Presentation only; consulted when Free Roam is not running.
   */
  respondingHook: ((v: Vehicle) => boolean) | null = null;

  /** Draw a vehicle going up: a burst of sparks and wreckage, a thump and a shake felt with distance. */
  showExplosion(x: number, y: number, z: number, vehicleId: string): void {
    const vehicle = this.vehicles.vehicles.find((v) => v.id === vehicleId) ?? null;
    for (let i = 0; i < 3; i++)
      this.vehicleFx?.impact({ x, y: y + 0.8 + i * 0.4, z, speed: 24, vehicleId, other: "vehicle" }, vehicle);
    const distance = Math.hypot(x - this.focusPoint.x, z - this.focusPoint.z);
    this.camera.addShake(Math.max(0, 0.9 - distance / 45));
    this.audio?.impact(Math.max(6, 34 - distance * 0.4));
  }

  /** Draw a shot a layer fired (muzzle flash and strike), with a kick of the view for the player's own. */
  showShot(shot: ShotRecord): void {
    this.gunFx?.shot(shot);
    if (this.gunFx && shot.source !== "security") this.camera.addShake(0.05);
  }

  private updateCharacter(dt: number): void {
    const scripted = this.interaction.scripted;
    const vehicle = this.interaction.vehicle;
    if (this.storyPunch.serial !== this.punchSeen) {
      this.punchSeen = this.storyPunch.serial;
      this.punchT = 0;
    }
    this.punchT = Math.min(1, this.punchT + dt / 0.34);
    const pose = this.animator.update(dt, {
      speed: scripted ? this.interaction.scriptedSpeed : this.player.speed,
      grounded: scripted || this.player.grounded,
      airTime: scripted ? 0 : this.player.airTime,
      verticalVelocity: this.player.velocity.y,
      turnRate: scripted ? 0 : this.player.turnRate,
      seatWeight: this.interaction.seatWeight,
      steer: vehicle ? vehicle.controls.steer : 0,
      seat: vehicle && {
        pelvis: vehicle.spec.seats.driver,
        cockpit: vehicle.spec.cockpit,
        turn: vehicle.physics.steerAngle * vehicle.spec.steering.wheelRatio,
      },
      carry: this.carrying ? 1 : 0,
      aim: (this.freeRoam.active && this.freeRoam.aiming) || this.storyAiming ? 1 : 0,
      aimPitch: -this.camera.pitch,
      punch: this.punchT < 1 ? this.punchT : 0,
      punchSide: this.storyPunch.side,
      style: this.visualOverride?.style ?? this.kind,
    });
    const c = this.visualOverride ?? this.characterVisual;
    if (!c) return;
    // Free Roam: the sidearm is in the hand while it is out (on foot only).
    c.setSidearm((this.freeRoam.active || this.storySidearmDrawn) && !vehicle);
    if (scripted) {
      c.root.position.copy(this.interaction.scriptedPosition);
      c.root.quaternion.copy(this.interaction.scriptedQuaternion);
    } else {
      c.root.position.copy(this.player.renderPosition);
      c.root.quaternion.setFromAxisAngle(Y_AXIS, this.player.renderYaw);
    }
    c.applyPose(pose);
  }

  private updateFocus(): void {
    const f = this.focus;
    const v = this.interaction.vehicle;
    if (this.interaction.cameraMode === "vehicle" && v) {
      const r = v.physics.render;
      f.x = r.x;
      f.y = r.y;
      f.z = r.z;
      f.heading = r.yaw;
      f.speed = v.physics.speed;
      f.forwardSpeed = v.physics.forwardSpeed;
      f.mode = "vehicle";
      f.sprinting = false;
      f.exclude = v;
      const [sx, sy, sz] = v.spec.seats.driver;
      const [ex, ey, ez] = v.spec.eye ?? [sx, sy + CAMERA.firstPerson.seatedHeight, sz + 0.06];
      v.bodyToWorld(ex, ey, ez, f.eye);
      f.frame.copy(v.frame.quaternion);
    } else {
      const src = this.interaction.scripted
        ? this.interaction.scriptedPosition
        : this.player.renderPosition;
      f.x = src.x;
      f.y = src.y;
      f.z = src.z;
      f.heading = this.player.renderYaw;
      f.speed = this.player.speed;
      f.forwardSpeed = this.player.speed;
      f.mode = "foot";
      f.sprinting = this.player.locomotion === Locomotion.Sprint;
      f.exclude = null;
      const ahead = CAMERA.firstPerson.eyeForward;
      f.eye.set(
        f.x + Math.sin(this.camera.yaw) * ahead,
        f.y + CAMERA.firstPerson.eyeHeight,
        f.z + Math.cos(this.camera.yaw) * ahead,
      );
    }
    this.focusPoint.set(f.x, f.y, f.z);
    this.focusHeading = f.heading;
  }

  /** Dust plumes from tyres on loose ground, scaled by speed and slip. */
  private emitVehicleDust(dt: number): void {
    const dust = this.dust;
    if (!dust || dt === 0) return;
    for (const v of this.vehicles.vehicles) {
      if (!v.visual || (!v.driven && !v.physics.awake)) continue;
      const p = v.physics;
      if (p.contact < 0.5) continue;
      const speed = p.speed;
      for (let w = 2; w < 4; w++) {
        const dustiness = SURFACE_PROPERTIES[p.wheelSurface[w]].dust;
        const rate =
          dustiness * EFFECTS.tyreDustRate * (Math.max(0, speed - 1.5) / 10 + p.slip * 0.25);
        this.dustCarry[w - 2] += rate * dt;
        while (this.dustCarry[w - 2] >= 1) {
          this.dustCarry[w - 2] -= 1;
          const [lx, lz] = p.wheelLocal[w];
          v.bodyToWorld(lx * 1.05, 0.15, lz - 0.35, this.wheelWorld);
          dust.emit(
            this.wheelWorld.x + (Math.random() - 0.5) * 0.4,
            this.wheelWorld.y,
            this.wheelWorld.z + (Math.random() - 0.5) * 0.4,
            -p.vx * 0.25 + (Math.random() - 0.5) * 1.2,
            0.5 + Math.random() * 0.8,
            -p.vz * 0.25 + (Math.random() - 0.5) * 1.2,
            1.2 + Math.min(1.4, speed * 0.06),
            1.4 + Math.random() * 1.2,
            0.24 + Math.min(0.28, dustiness * speed * 0.014),
          );
        }
      }
    }
  }

  /** Engine speed estimate 0..1 from the simulated gearbox. */
  private engineRpm(v: Vehicle): number {
    const simulated = v.physics.rpmFraction;
    if (simulated !== null) return clamp(simulated, 0, 1);
    const shifts = v.spec.engine.shiftSpeeds;
    const speed = Math.abs(v.physics.forwardSpeed);
    const gear = Math.max(1, Math.abs(v.physics.gear));
    const lo = shifts[gear - 1] ?? 0;
    const hi = shifts[gear] ?? v.spec.engine.topSpeed;
    const within = clamp((speed - lo) / Math.max(1, hi - lo), 0, 1);
    return clamp(0.18 + within * 0.7 + v.controls.throttle * 0.12, 0, 1);
  }

  private updateAudio(): void {
    const audio = this.audio;
    if (!audio?.ready) return;
    const v = this.interaction.vehicle;
    audio.update({
      engineOn: v?.driven ?? false,
      rpm: v ? this.engineRpm(v) : 0,
      throttle: v?.driven ? v.controls.throttle : 0,
      slip: v?.driven ? v.physics.slip : 0,
      speed: this.focus.speed,
      surface: v ? v.physics.rearSurface : this.player.surface,
    });
  }

  private updateHud(dt: number): void {
    const hud = this.hud;
    const driven = this.interaction.driven;
    hud.update({
      state: this.interaction.state,
      prompt: this.interaction.prompt,
      vehicleLabel: this.interaction.vehicle?.label ?? null,
      headlights: driven?.headlights ?? false,
    });
    hud.tick(dt);
    if (driven) {
      const gear = this.vehicleController.gear;
      hud.writeReadouts(dt, {
        speedKmh: Math.abs(driven.physics.forwardSpeed) * 3.6,
        gear: gear === "D" ? `D${driven.physics.gear}` : gear,
        speedFraction: Math.abs(driven.physics.forwardSpeed) / driven.spec.engine.topSpeed,
      });
    }
  }

  dispose(): void {
    this.layers.length = 0;
    this.freeRoamAudio?.dispose();
    this.agent.dispose();
    this.roam.dispose();
    this.freeRoam.dispose();
    this.afterHours.dispose();
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
    this.events.clear();
    this.vehicles.dispose();
    this.world.dispose();
    this.characterVisual?.dispose();
    this.dust?.dispose();
    this.vehicleFx?.dispose();
    this.lightBars?.dispose();
    this.gunFx?.dispose();
    this.audio?.dispose();
    this.root.removeFromParent();
  }
}
