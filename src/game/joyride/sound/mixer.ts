import type { PerspectiveCamera } from "three";
import type { JoyrideState, Vec } from "../model";
import type { Settings } from "../settings";
import { Acoustics, Motion, Ray, type Send } from "./acoustics";
import { CAPACITY, measuredNode, STRIDE } from "./hrtf";

/** One physical source. Oscillators at the same contact may share its inlet.
 * Nothing at a different position enters this signal before the ears. */
export class Voice {
  readonly input: GainNode;
  readonly motion = new Motion();
  readonly direct = new Ray();
  readonly image = new Ray();
  readonly nodes: AudioScheduledSourceNode[] = [];
  native?: ReturnType<typeof nativePath>;
  // A loop name is always paired with the same factory.
  update?: (params: never) => void;
  seen = true;
  expires = Infinity;
  retired = false;

  constructor(
    readonly ctx: AudioContext,
    readonly slot: number,
    readonly serial: number,
    readonly send: Send,
  ) {
    this.input = ctx.createGain();
    this.input.channelCount = 1;
    this.input.channelCountMode = "explicit";
  }
  keep<T extends AudioScheduledSourceNode>(source: T): T {
    this.nodes.push(source);
    return source;
  }
  fade() {
    if (this.retired) return;
    const now = this.ctx.currentTime;
    this.input.gain.setTargetAtTime(0, now, 0.012);
    this.expires = now + 0.06 + this.direct.delay;
    this.retired = true;
  }
  dispose() {
    for (const node of this.nodes) {
      node.stop();
      node.disconnect();
    }
    this.nodes.length = 0;
    this.input.disconnect();
    this.native?.dispose();
  }
}

/** Native HRTF while the measured bank loads, or on platforms without SIMD
 * and AudioWorklet. The listener stays at (0,0,0) facing -Z. All azimuth,
 * elevation and distance updates use exactly the same head-relative rays. */
function nativePath(ctx: AudioContext, bus: AudioNode, headphones: boolean) {
  const delay = ctx.createDelay(0.65);
  const air = ctx.createBiquadFilter();
  air.type = "lowpass";
  air.Q.value = -3;
  const level = ctx.createGain();
  level.gain.value = 0;
  const panner = ctx.createPanner();
  panner.panningModel = headphones ? "HRTF" : "equalpower";
  panner.rolloffFactor = 0;
  delay.connect(air).connect(panner).connect(level).connect(bus);
  let last = -1;
  return {
    input: delay,
    setHeadphones(on: boolean) {
      panner.panningModel = on ? "HRTF" : "equalpower";
    },
    place(ray: Ray, cut: number) {
      const t = ctx.currentTime;
      const follow = (param: AudioParam, v: number, lag = 0.012) => {
        if (last !== cut) {
          param.cancelScheduledValues(t);
          param.setValueAtTime(v, t);
        } else param.setTargetAtTime(v, t, lag);
      };
      follow(delay.delayTime, ray.delay, 0.036);
      follow(level.gain, ray.gain);
      follow(air.frequency, Math.min(ctx.sampleRate * 0.48, ray.cutoff));
      const { x, y, z } = ray.local;
      if (panner.positionX) {
        follow(panner.positionX, x);
        follow(panner.positionY, y);
        follow(panner.positionZ, z);
      } else panner.setPosition(x, y, z);
      last = cut;
    },
    dispose() {
      delay.disconnect();
      air.disconnect();
      panner.disconnect();
      level.disconnect();
    },
  };
}

type Mode = Settings["audioMode"];
type Factory<T> = (voice: Voice) => (parameters: T) => void;
type Camera = Pick<PerspectiveCamera, "position" | "quaternion">;
const glide = 0.014;

export class Soundstage {
  private readonly slots: (Voice | undefined)[] = Array(CAPACITY);
  private readonly live = new Map<string, Voice>();
  private readonly params = new Float32Array(CAPACITY * 2 * STRIDE);
  private readonly field = new Acoustics();
  private readonly native: GainNode;
  private readonly measured: GainNode;
  private worklet: AudioWorkletNode | null = null;
  private mode: Mode = "measured";
  private head = 1;
  private serial = 0;
  private dt = 0;
  private next = 0;
  private active = false;
  private discard = Infinity;
  private requested = false;
  private routed = false;
  private disposed = false;
  private readonly abort = new AbortController();

  constructor(
    readonly ctx: AudioContext,
    bus: AudioNode,
  ) {
    this.native = ctx.createGain();
    this.native.connect(bus);
    this.measured = ctx.createGain();
    this.measured.gain.value = 0;
    this.measured.connect(bus);
  }

  private prepare() {
    if (this.requested || this.disposed || this.mode !== "measured") return;
    this.requested = true;
    // Startup is never gated on an asset download or permission for worklets.
    void measuredNode(this.ctx, this.abort.signal)
      .then((node) => {
        if (!node) return;
        if (this.disposed) {
          node.port.postMessage(null);
          node.disconnect();
          return;
        }
        this.worklet = node;
        node.onprocessorerror = () => {
          if (this.disposed) return;
          for (const v of this.slots) if (v && this.routed) v.input.disconnect(node);
          node.disconnect();
          node.port.close();
          this.worklet = null;
          this.routed = false;
          this.route();
        };
        node.connect(this.measured);
        if (this.mode === "measured") this.route();
      })
      .catch(() => {
        /* HRTF on browsers without WASM SIMD, unavailable assets or blocked worklets. */
      });
  }

  get renderer() {
    return this.active ? "KEMAR" : this.mode === "speakers" ? "Stereo" : "Browser HRTF";
  }
  get count() {
    return this.slots.reduce((n, v) => n + Number(!!v), 0);
  }

  configure(mode: Mode, head: number) {
    this.head = head;
    if (mode === this.mode) return;
    this.mode = mode;
    this.prepare();
    this.route();
  }
  private connect(v: Voice) {
    if (this.routed) v.input.connect(this.worklet!, 0, v.slot);
    if (!this.active) {
      if (v.native) v.native.setHeadphones(this.mode !== "speakers");
      else {
        v.native = nativePath(this.ctx, this.native, this.mode !== "speakers");
        v.input.connect(v.native.input);
      }
      if (v.direct.delay > 0) v.native.place(v.direct, this.field.cut);
    }
  }
  private route() {
    const t = this.ctx.currentTime;
    this.active = !!this.worklet && this.mode === "measured";
    if (this.active) this.routed = true;
    this.discard = t + 0.18;
    this.next = 0;
    for (const v of this.slots) if (v) this.connect(v);
    // Send a pose immediately. On a slow frame the graphics loop may not
    // have produced another pose by the time the crossfade completes.
    if (this.active) this.place();
    // Let both delay lines fill before fading between them.
    this.measured.gain.cancelScheduledValues(t);
    this.native.gain.cancelScheduledValues(t);
    this.measured.gain.setTargetAtTime(+this.active, t + 0.04, glide);
    this.native.gain.setTargetAtTime(+!this.active, t + 0.04, glide);
  }

  begin(state: JoyrideState, camera: Camera, dt: number, view: string) {
    this.prepare();
    this.dt = dt;
    this.field.begin(state, camera, dt, view);
    for (const v of this.slots) {
      if (!v) continue;
      if (v.expires <= this.ctx.currentTime) this.free(v);
      else v.seen = false;
    }
  }

  private free(v: Voice) {
    this.slots[v.slot] = undefined;
    v.dispose();
  }

  private acquire(send: Send, transient = false) {
    // Leave a handful of inlets for an instantaneous collision, even
    // when every patrol, the helicopter and a convoy pass together.
    if (!transient && this.live.size >= CAPACITY - 5) return null;
    let slot = this.slots.findIndex((v) => !v);
    // Prefer an already fading source. In a pile-up the closest sustained
    // voices keep their positions. Never steal a running engine for a shard.
    if (slot < 0) {
      let quiet = Infinity;
      for (const v of this.slots) {
        if (!v || v.expires === Infinity) continue;
        const value = (v.retired ? 0 : 1) * v.direct.gain * (v.expires - this.ctx.currentTime);
        if (value < quiet) {
          slot = v.slot;
          quiet = value;
        }
      }
      if (slot < 0) return null;
      this.free(this.slots[slot]!);
    }
    const v = new Voice(this.ctx, slot, ++this.serial, send);
    this.slots[slot] = v;
    this.next = 0;
    this.connect(v);
    return v;
  }

  loop<T>(name: string, p: Vec, send: Send, make: Factory<T>, params: T) {
    let v = this.live.get(name);
    if (!v) {
      const next = this.acquire(send);
      if (!next) return;
      v = next;
      v.update = make(v);
      this.live.set(name, v);
    }
    v.seen = true;
    v.motion.move(p, this.dt);
    const update = v.update as (values: T) => void;
    update(params);
  }

  /** A stationary emission with a world-space tail. Curved-road drive-bys and
   * spinning cameras continue to change the arrival direction after onset. */
  once(p: Vec, send: Send, seconds: number, play: (v: Voice) => void) {
    const v = this.acquire(send, true);
    if (!v) return;
    v.motion.move(p, 0, true);
    v.expires =
      this.ctx.currentTime +
      seconds +
      Math.min(0.6, 0.08 + this.field.listener.position.distanceTo(v.motion.position) / 300);
    play(v);
  }

  end() {
    for (const [key, v] of this.live) {
      if (!v.seen) {
        v.fade();
        this.live.delete(key);
      }
    }
    this.place();
  }

  private place() {
    const now = this.ctx.currentTime;
    if (now < this.next) return;
    if (!this.active && this.routed && now > this.discard) {
      this.routed = false;
      this.params.fill(0);
      this.worklet!.port.postMessage(this.params);
      for (const v of this.slots) if (v) v.input.disconnect(this.worklet!);
    }
    this.next = now + 1 / 120;
    this.params.fill(0);
    for (const v of this.slots) {
      if (!v) continue;
      const { direct, image, motion, send } = v;
      this.field.paths(motion, send, direct, image);
      if (v.native) {
        if (this.active && now > this.discard) {
          v.input.disconnect(v.native.input);
          v.native.dispose();
          v.native = undefined;
        } else v.native.place(direct, this.field.cut);
      }
      if (this.routed) {
        const at = v.slot * 2 * STRIDE;
        direct.write(this.params, at, v.serial, this.field.cut, this.ctx.sampleRate, this.head);
        if (image.gain > 0.001)
          image.write(
            this.params,
            at + STRIDE,
            v.serial,
            this.field.cut,
            this.ctx.sampleRate,
            this.head,
          );
      }
    }
    // Copy the compact control packet. No source audio crosses the main thread.
    if (this.routed) this.worklet!.port.postMessage(this.params);
  }

  reset() {
    this.next = 0;
    for (const v of this.slots) if (v) this.free(v);
    this.live.clear();
    this.params.fill(0);
    this.worklet?.port.postMessage(this.params);
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
    this.reset();
    this.worklet?.port.postMessage(null);
    this.worklet?.disconnect();
    this.worklet?.port.close();
    this.native.disconnect();
    this.measured.disconnect();
  }
}
