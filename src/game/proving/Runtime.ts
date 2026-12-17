import * as T from "three";
import { loadBudget } from "@/lib/render-budget";
import { CharacterVisual } from "../player/CharacterVisual";
import { CharacterAnimator } from "../player/CharacterAnimator";
import { GameAudio } from "../audio/GameAudio";
import { VehicleEffects } from "../effects/VehicleEffects";
import { clamp, dampAngle } from "../core/math";
import { KEY_BINDINGS } from "../core/Input";
import { CollisionMask } from "../world/colliders";
import { type Mode } from "./Course";
import { Run } from "./Simulation";
import { Scenery } from "./Scenery";
import { Skin } from "./Skin";

export const cameras = ["Chase", "Hood", "Cockpit", "Inspect"];
const driveKeys = new Set([
  ...KEY_BINDINGS.forward,
  ...KEY_BINDINGS.back,
  ...KEY_BINDINGS.left,
  ...KEY_BINDINGS.right,
  ...KEY_BINDINGS.handbrake,
]);
const commands: Record<string, string> = {
  KeyB: "slow",
  KeyC: "camera",
  KeyR: "reset",
  KeyT: "tc",
  KeyM: "mute",
  KeyI: "inspect",
  KeyV: "manual",
  KeyE: "door",
  KeyF: "door",
  PageUp: "up",
  PageDown: "down",
  Escape: "pause",
  KeyH: "pause",
  KeyU: "units",
};
export class Runtime {
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(56, 1, 0.25, 680);
  readonly renderer: T.WebGLRenderer;
  readonly world: Scenery;
  readonly audio = new GameAudio();
  private readonly avatar = new CharacterVisual({ variant: "technician", palette: "visitor" });
  private readonly animator = new CharacterAnimator();
  private siren?: OscillatorNode;
  private sirenGain?: GainNode;
  private induction?: OscillatorNode;
  private inductionGain?: GainNode;
  run = new Run("coast", true);
  private skins: Skin[] = [];
  private fx!: VehicleEffects;
  private readonly stains = new T.InstancedMesh(
    new T.CircleGeometry(1, 14),
    new T.MeshStandardMaterial({
      color: "#231e21",
      roughness: 0.14,
      metalness: 0.4,
      transparent: true,
      opacity: 0.85,
    }),
    48 * 7,
  );
  private readonly mat = new T.Object3D();
  private readonly focus = new T.Vector3();
  private readonly eye = new T.Vector3();
  private readonly direction = new T.Vector3();
  private clock = 0;
  private soundTime = 0;
  private last = 0;
  private nextHUD = 0;
  private snap = true;
  private heading = 0;
  private orbit = 2.32;
  private lift = 0.35;
  private distance = 7;
  private drag: { x: number; y: number } | null = null;
  private readonly listeners = new AbortController();
  private readonly observer: ResizeObserver;
  private frame = 0;
  private noteTime = 0;
  notice = "";
  menu = true;
  paused = false;
  diagram = false;
  cam = 0;
  mph = true;
  private readonly budget = loadBudget();
  quality = window.innerWidth < 820 || this.budget.tier === "low" ? "Low" : "High";
  volume = 55;
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly refresh: () => void,
  ) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: this.quality === "High",
      powerPreference: "high-performance",
    });
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.scene.fog = new T.FogExp2(0xf4d5b1, 0.0035);
    this.world = new Scenery(this.run.course);
    this.scene.add(this.world.root, this.stains, this.avatar.root);
    this.stains.frustumCulled = false;
    this.mat.rotation.x = -Math.PI / 2;
    this.bind();
    this.resize();
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas);
    const opts = { signal: this.listeners.signal };
    window.addEventListener("keydown", this.down, opts);
    window.addEventListener("keyup", this.up, opts);
    window.addEventListener("blur", this.blur, opts);
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.blur();
      },
      opts,
    );
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (this.cam !== 3) return;
        canvas.setPointerCapture(e.pointerId);
        this.drag = { x: e.clientX, y: e.clientY };
      },
      opts,
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (!this.drag) return;
        this.orbit += (e.clientX - this.drag.x) * 0.01;
        this.lift = clamp(this.lift + (e.clientY - this.drag.y) * 0.01, 0.04, 1.4);
        this.drag = { x: e.clientX, y: e.clientY };
      },
      opts,
    );
    canvas.addEventListener("lostpointercapture", () => (this.drag = null), opts);
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.cam === 3) this.distance = clamp(this.distance + e.deltaY * 0.005, 3.6, 14);
      },
      opts,
    );
    this.frame = requestAnimationFrame(this.draw);
  }
  private bind() {
    const run = this.run;
    this.skins = run.cars.map((car) => new Skin(car, this.scene));
    this.fx = new VehicleEffects(run.player.materials!.glowTexture, run.course);
    this.scene.add(this.fx.root);
    run.events.on("impact", (event) => {
      const car = run.cars.find((c) => c.id === event.vehicleId);
      if (!car) return;
      this.fx.impact(event, car.car);
      if (event.speed > 2 && Math.hypot(event.x - run.player.p.x, event.z - run.player.p.z) < 35)
        this.audio.vehicleStrike(event.speed, car.material);
    });
  }
  private unbind() {
    for (const skin of this.skins) skin.dispose();
    this.fx.dispose();
    this.run.events.clear();
    this.siren?.stop();
    this.siren?.disconnect();
    this.sirenGain?.disconnect();
    this.siren = this.sirenGain = undefined;
    this.induction?.stop();
    this.induction?.disconnect();
    this.inductionGain?.disconnect();
    this.induction = this.inductionGain = undefined;
  }
  start(mode: Mode) {
    this.audio.unlock();
    this.audio.resume();
    this.audio.setVolume(this.volume / 100);
    this.unbind();
    this.run.dispose();
    this.run = new Run(mode, true, this.run.course);
    this.bind();
    this.menu = false;
    this.paused = false;
    this.restore();
    this.refresh();
  }
  private restore() {
    this.snap = true;
    this.cam = 0;
    this.diagram = false;
    this.orbit = 2.32;
    this.lift = 0.35;
    this.distance = 7;
    this.drag = null;
    this.last = 0;
    this.clock = 0;
    this.soundTime = 0;
    this.notice = "";
    this.nextHUD = 0;
  }
  private down = (e: KeyboardEvent) => {
    if (this.menu || e.altKey || e.metaKey || e.ctrlKey) return;
    if (driveKeys.has(e.code)) {
      if (!this.paused) {
        if (
          e.code === "Space" &&
          e.target instanceof HTMLButtonElement &&
          e.target.matches(":focus-visible")
        )
          return;
        if (!e.repeat) this.run.input.keyDown(e.code);
        e.preventDefault();
      }
    } else if (commands[e.code] && !e.repeat) {
      e.preventDefault();
      this.command(commands[e.code]);
    }
  };
  private up = (e: KeyboardEvent) => this.run.input.keyUp(e.code);
  private blur = () => {
    this.run.input.releaseAll();
    this.drag = null;
    if (!this.menu && !this.paused) this.command("pause");
  };
  command(cmd: string) {
    const a = this.run.player;
    if (cmd === "pause") {
      this.paused = !this.paused;
      this.run.input.releaseAll();
      this.last = 0;
      if (this.paused) this.audio.suspend();
      else this.audio.resume();
    } else if (cmd === "menu") {
      this.unbind();
      this.run.dispose();
      this.run = new Run("coast", true, this.run.course);
      this.bind();
      this.paused = false;
      this.menu = true;
      this.restore();
      this.audio.suspend();
    } else if (cmd === "quality") {
      this.quality = this.quality === "Low" ? "High" : "Low";
      this.resize();
    } else if (cmd === "units") this.mph = !this.mph;
    else if (cmd === "mute") this.audio.toggleMute();
    else if (cmd === "reset") {
      // Keep each NPC's original bind pose and all released parts. Rebinding
      // an already folded mesh here would apply its deformation twice.
      this.skins[0].dispose();
      this.fx.dispose();
      this.run.reset();
      this.skins[0] = new Skin(this.run.player, this.scene);
      this.fx = new VehicleEffects(this.run.player.materials!.glowTexture, this.run.course);
      this.scene.add(this.fx.root);
      this.restore();
      this.paused = false;
      this.audio.resume();
    } else if (cmd === "tc") a.tc = !a.tc;
    else if (cmd === "abs") a.abs = !a.abs;
    else if (cmd === "manual") a.manual = !a.manual;
    else if (this.paused) return;
    else if (cmd === "slow") this.run.slow = !this.run.slow;
    else if (cmd === "camera") {
      this.cam = a.car.driven ? (this.cam + 1) % 4 : this.cam === 3 ? 0 : 3;
      this.snap = true;
      if (this.cam !== 3) this.diagram = false;
    } else if (cmd === "inspect") {
      this.diagram = !this.diagram;
      this.cam = 3;
      this.snap = true;
    } else if (cmd === "door") {
      if (!this.run.interact()) {
        this.notice = a.car.driven ? "Stop to exit" : "Move closer to enter";
        this.noteTime = this.clock + 2;
      } else {
        this.audio.door(!a.car.driven);
        this.cam = 0;
        this.snap = true;
        this.diagram = false;
        this.run.input.releaseAll();
      }
    } else if (cmd === "up" || cmd === "down") {
      a.manual = true;
      a.gear = clamp(a.gear + (cmd === "up" ? 1 : -1), 1, 6);
    }
    this.refresh();
  }
  private resize = () => {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    this.snap = true;
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
    const low = this.quality === "Low";
    this.renderer.shadowMap.enabled = !low;
    this.renderer.setPixelRatio(
      low ? Math.min(1, 800 / w, 650 / h) : Math.min(devicePixelRatio, 1.45),
    );
    this.renderer.setSize(w, h, false);
  };
  private view(dt: number) {
    const a = this.run.player,
      r = a.p.render,
      cam = this.camera,
      eye = this.eye,
      target = this.focus,
      dir = this.direction;
    let fov = 55;
    if (this.menu) {
      const narrow = cam.aspect < 0.85;
      eye.set(-7.2, 1.76, -5.95);
      target.set(narrow ? -2.07 : 0.14, narrow ? -0.4 : 1.23, narrow ? 0 : -1.53);
      fov = narrow ? 76 : Math.max(46, 68 / cam.aspect);
    } else if (!a.car.driven && this.cam !== 3) {
      const yaw = this.run.footHeading;
      target.copy(this.run.walker.renderPosition);
      target.y += 1.1;
      eye.copy(target);
      eye.x -= Math.sin(yaw) * 4.5;
      eye.z -= Math.cos(yaw) * 4.5;
      eye.y += 1.85;
    } else if (this.cam === 1 || this.cam === 2) {
      const inside = this.cam === 2;
      a.car.bodyToWorld(inside ? -0.42 : 0, inside ? 1.64 : 1.52, inside ? -0.11 : 1, eye);
      a.car.bodyToWorld(inside ? -0.42 : 0, inside ? -0.32 : 0, 16, target);
      fov = inside ? 78 : 64;
    } else {
      const orbit = this.cam === 3;
      this.heading = this.snap ? r.yaw : dampAngle(this.heading, r.yaw, 6.4, dt);
      const yaw = orbit ? r.yaw + this.orbit : this.heading;
      const pitch = orbit ? this.lift : 0.28;
      const length =
        (orbit ? this.distance : 8.6 + Math.min(a.p.speed * 0.044, 2.2)) *
        (cam.aspect < 0.8 ? 1.32 : 1);
      target.set(r.x, r.y + (orbit ? 1 : 1.45), r.z);
      dir.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      const clear = this.run.course.world.raycast(
        target.x,
        target.y,
        target.z,
        dir.x,
        dir.y,
        dir.z,
        length,
        0.24,
        CollisionMask.Camera,
        a.car,
      );
      eye.copy(target).addScaledVector(dir, Math.max(0.42, clear - 0.12));
      eye.y = Math.max(this.run.course.heightAt(eye.x, eye.z) + 0.36, eye.y);
      if (!orbit) {
        target.x += Math.sin(yaw) * 4;
        target.z += Math.cos(yaw) * 4;
        target.y += 0.55;
        fov = 58 + a.p.speed * 0.14;
      }
    }
    this.snap = false;
    const near = this.cam === 2 ? 0.055 : 0.25;
    if (cam.fov !== fov || near !== cam.near) {
      cam.near = near;
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.position.copy(eye);
    cam.lookAt(target);
    if (this.menu) this.nextHUD = 0;
  }
  private sound() {
    const a = this.run.player,
      u = a.car.controls;
    this.audio.update({
      engineOn: a.car.driven && !a.disabled,
      rpm: (a.rpm / 6800) * this.run.scale,
      throttle: u.throttle,
      slip: a.p.slip * this.run.scale,
      speed: a.p.speed * this.run.scale,
      surface: a.p.rearSurface,
    });
    if (this.clock >= this.soundTime) {
      this.audio.mechanical(a.scraping, a.temp > 103, a.fire > 0 && a.fuel > 0);
      this.soundTime = this.clock + 0.115;
    }
    const ctx = this.audio.context;
    if (ctx && this.audio.sfxBus) {
      if (!this.induction) {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(this.audio.sfxBus);
        this.inductionGain = g;
        this.induction = ctx.createOscillator();
        this.induction.connect(g);
        this.induction.start();
      }
      this.induction.frequency.setTargetAtTime(
        (285 + a.rpm * 0.13) * this.run.scale,
        ctx.currentTime,
        0.18,
      );
      this.inductionGain!.gain.setTargetAtTime(
        a.disabled ? 0 : u.throttle * 0.012,
        ctx.currentTime,
        0.09,
      );
    }
    if (this.run.mode === "pursuit" && ctx && this.audio.sfxBus) {
      if (!this.siren) {
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(this.audio.sfxBus);
        this.sirenGain = gain;
        this.siren = ctx.createOscillator();
        this.siren.connect(gain);
        this.siren.start();
      }
      let distance = 90;
      for (const c of this.run.cars)
        if (c.patrol && !c.disabled)
          distance = Math.min(distance, Math.hypot(c.p.x - a.p.x, c.p.z - a.p.z));
      this.sirenGain!.gain.setTargetAtTime(0.037 * (1 - distance / 90), ctx.currentTime, 0.1);
      this.siren.frequency.setTargetAtTime(
        (740 + 240 * Math.sin(this.clock * 5)) * this.run.scale,
        ctx.currentTime,
        0.065,
      );
    }
  }
  private draw = (now: number) => {
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.frame = requestAnimationFrame(this.draw);
    if (this.paused) return;
    if (this.menu && !this.snap) return;
    const run = this.run,
      a = run.player;
    const measure = this.canvas.hasAttribute("data-measure");
    const start = performance.now();
    const alpha = this.menu ? 1 : run.advance(dt);
    const physicsEnd = performance.now();
    const cost = physicsEnd - start;
    this.clock += this.menu ? dt : run.elapsed;
    if (this.notice && this.clock > this.noteTime) this.notice = "";
    let count = 0;
    for (let i = 0; i < run.cars.length; i++) {
      const c = run.cars[i];
      c.car.frame.visible =
        Math.hypot(c.p.x - a.p.x, c.p.z - a.p.z) < (this.quality === "Low" ? 120 : 245);
      c.car.frameUpdate(run.elapsed, alpha);
      this.skins[i].update(c === a && this.diagram, this.clock);
      for (const spot of c.slicks) {
        this.mat.position.set(spot.x, spot.y, spot.z);
        this.mat.scale.set(0.38, 0.68, 1);
        this.mat.updateMatrix();
        this.stains.setMatrixAt(count++, this.mat.matrix);
        if (spot.burning && spot.age < 3 && run.elapsed > 0)
          this.fx.flames.emit(
            spot.x,
            spot.y + 0.1,
            spot.z,
            0,
            0.68,
            0,
            0.46,
            0.35,
            0.74,
            1,
            0.32,
            0.02,
          );
      }
      if (c.scraping && run.elapsed > 0)
        this.fx.sparks.emit(
          c.p.x,
          c.p.y + 0.24,
          c.p.z,
          -c.p.vx * 0.2,
          1.8,
          -c.p.vz * 0.2,
          0.5,
          c.p.y,
        );
    }
    this.stains.count = count;
    // Zero instances cannot display stale matrices. Do not upload an empty
    // stain pool on every normal driving frame.
    if (count > 0) this.stains.instanceMatrix.needsUpdate = true;
    this.fx.update(
      run.elapsed,
      run.cars.map((c) => c.car),
      a.p,
    );
    this.avatar.visible = !a.car.driven;
    if (this.avatar.visible) {
      const w = run.walker;
      w.interpolate(alpha);
      this.avatar.root.position.copy(w.renderPosition);
      this.avatar.root.rotation.y = w.renderYaw;
      this.avatar.applyPose(
        this.animator.update(run.elapsed, {
          speed: w.speed,
          grounded: w.grounded,
          airTime: w.airTime,
          verticalVelocity: w.velocity.y,
          turnRate: w.turnRate,
          seatWeight: 0,
          steer: 0,
          style: "technician",
        }),
      );
    }
    const presentationEnd = measure ? performance.now() : 0;
    this.view(dt);
    this.world.update(run.broken, this.eye, this.clock);
    if (!this.menu) this.sound();
    const worldEnd = measure ? performance.now() : 0;
    this.renderer.render(this.scene, this.camera);
    const renderEnd = measure ? performance.now() : 0;
    if (now > this.nextHUD) {
      this.refresh();
      this.nextHUD = now + (this.menu ? 180 : 80);
    }
    if (measure) {
      const hudEnd = performance.now();
      this.canvas.dispatchEvent(
        new CustomEvent("coast-frame", {
          detail: {
            now,
            cost,
            presentationMs: presentationEnd - physicsEnd,
            viewSceneryAudioMs: worldEnd - presentationEnd,
            // CPU submission/backpressure, NOT a GPU timer.
            renderSubmitMs: renderEnd - worldEnd,
            hudRequestMs: hudEnd - renderEnd,
            frameCpuMs: hudEnd - start,
            steps: Math.round(run.elapsed * 120),
            calls: this.renderer.info.render.calls,
            triangles: this.renderer.info.render.triangles,
            geometries: this.renderer.info.memory.geometries,
            textures: this.renderer.info.memory.textures,
          },
        }),
      );
    }
  };
  dispose() {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.listeners.abort();
    this.unbind();
    this.run.dispose();
    this.audio.dispose();
    this.world.dispose();
    this.stains.geometry.dispose();
    this.stains.material.dispose();
    this.stains.dispose();
    this.avatar.dispose();
    this.renderer.dispose();
  }
}
