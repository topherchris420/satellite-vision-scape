import type { PerspectiveCamera } from "three";
import type { Vec } from "../model";
import type { Settings } from "../settings";
import { Acoustics, Motion, Ray, type Send } from "./acoustics";
import type { SoundScene, Chassis } from "./screens";
import { CAPACITY, measuredNode, PATHS, STRIDE } from "./hrtf";
import { earProfile } from "./profile";

/** One physical source. Oscillators at the same contact may share its inlet.
 * Nothing at a different position enters this signal before the ears. */
export class Voice {
  readonly input: GainNode;
  readonly motion = new Motion();
  readonly direct = new Ray();
  readonly road = new Ray();
  readonly structure = new Ray();
  readonly edge = new Ray();
  readonly interior = new Ray();
  readonly returns = [
    { ray: this.road, index: 1, voice: this },
    { ray: this.structure, index: 2, voice: this },
    { ray: this.edge, index: 3, voice: this },
    { ray: this.interior, index: 4, voice: this },
  ];
  jumps = 0;
  readonly nodes: AudioScheduledSourceNode[] = [];
  native?: ReturnType<typeof nativePath>;
  // A loop name is always paired with the same factory.
  update?: (params: never) => void;
  seen = true;
  expires = Infinity;
  stops = Infinity;
  retired = false;

  constructor(
    readonly ctx: BaseAudioContext,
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
    this.stops = now + 0.06;
    this.expires = this.stops + this.tail();
    this.retired = true;
  }
  tail() {
    return Math.max(
      this.direct.delay,
      this.road.gain ? this.road.delay : 0,
      this.structure.gain ? this.structure.delay : 0,
      this.edge.gain ? this.edge.delay : 0,
      this.interior.gain ? this.interior.delay : 0,
    );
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

/** Some browsers send a mono copy to both ears while loading the first
 * HRTF table. Probe that table off the output graph. Until the channels
 * differ, keep each source in directional stereo. Nothing connects these
 * analysers to the game mix or to the device. */
function warmHrtf(ctx: BaseAudioContext) {
  const tone = ctx.createOscillator();
  tone.frequency.value = 4000;
  const probe = ctx.createPanner();
  probe.panningModel = "HRTF";
  probe.setPosition(1, 0, 0);
  const split = ctx.createChannelSplitter(2);
  tone.connect(probe).connect(split);
  const ears = [ctx.createAnalyser(), ctx.createAnalyser()];
  const samples = ears.map((meter, i) => {
    meter.fftSize = 256;
    split.connect(meter, i);
    return new Float32Array(meter.fftSize);
  });
  const end = ctx.currentTime + 3;
  tone.start();
  tone.stop(end);
  return {
    ready() {
      // A browser may restrict analyser readback. Never gate the user's
      // choice on a successful read from the probe.
      if (ctx.currentTime >= end) return true;
      ears[0].getFloatTimeDomainData(samples[0]);
      ears[1].getFloatTimeDomainData(samples[1]);
      // Compare power. Two reads can straddle a render quantum.
      let left = 0,
        right = 0;
      for (let i = 0; i < samples[0].length; i++) {
        left += samples[0][i] ** 2;
        right += samples[1][i] ** 2;
      }
      return right > 0.1 && right > left * 1.1;
    },
    dispose() {
      tone.stop();
      tone.disconnect();
      probe.disconnect();
      split.disconnect();
    },
  };
}

/** Native HRTF while the measured bank loads, or on platforms without SIMD
 * and AudioWorklet. The listener stays at (0,0,0) facing -Z. All azimuth,
 * elevation and distance updates use exactly the same head-relative rays. */
function nativePath(ctx: BaseAudioContext, bus: AudioNode, headphones: boolean) {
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
      follow(level.gain, ray.monoGain);
      follow(air.frequency, Math.min(ctx.sampleRate * 0.48, ray.monoCutoff));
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
  private readonly params = new Float32Array(CAPACITY * PATHS * STRIDE);
  private readonly returns: Voice["returns"] = [];
  private readonly field = new Acoustics();
  private readonly native: GainNode;
  private readonly measured: GainNode;
  private worklet: AudioWorkletNode | null = null;
  private profile = earProfile();
  private mode: Mode = "measured";
  private head = 1;
  private serial = 0;
  private dt = 0;
  private next = 0;
  private active = false;
  private discard = Infinity;
  private requested = false;
  private routed = false;
  private warm?: ReturnType<typeof warmHrtf>;
  private nativeReady = false;
  private disposed = false;
  private readonly abort = new AbortController();

  constructor(
    readonly ctx: BaseAudioContext,
    bus: AudioNode,
  ) {
    this.native = ctx.createGain();
    this.native.connect(bus);
    this.measured = ctx.createGain();
    this.measured.gain.value = 0;
    this.measured.connect(bus);
  }

  private release(node: AudioWorkletNode) {
    node.onprocessorerror = null;
    if (node === this.worklet) {
      for (const v of this.slots) if (v && this.routed) v.input.disconnect(node);
      this.worklet = null;
      this.routed = false;
      this.route();
    }
    node.disconnect();
    node.port.postMessage(null);
    node.port.close();
  }

  prepare() {
    if (this.disposed || this.mode !== "measured") return;
    // A paused race can resume with different ears. Keep the source graph
    // and clock, routing through the browser while the new filters load.
    const profile = earProfile();
    if (profile !== this.profile) {
      this.profile = profile;
      this.requested = false;
      if (this.worklet) this.release(this.worklet);
    }
    if (this.requested) return;
    this.requested = true;
    // Startup is never gated on an asset download or permission for worklets.
    return measuredNode(this.ctx, this.abort.signal, profile?.data)
      .then((node) => {
        if (!node) return;
        if (this.disposed || this.worklet || this.profile !== profile) return this.release(node);
        this.worklet = node;
        node.onprocessorerror = () => {
          if (!this.disposed) this.release(node);
        };
        node.connect(this.measured);
        if (this.mode === "measured") this.route();
      })
      .catch(() => {
        /* HRTF on browsers without WASM SIMD, unavailable assets or blocked worklets. */
      });
  }

  get renderer() {
    if (this.active) return this.profile ? "Personal HRTF" : "KEMAR";
    return this.mode === "speakers" || this.warm ? "Stereo" : "Browser HRTF";
  }
  get count() {
    return this.slots.reduce((n, v) => n + Number(!!v), 0);
  }

  configure(mode: Mode, head: number) {
    this.head = head;
    if (mode === this.mode) return;
    this.mode = mode;
    void this.prepare();
    this.route();
  }
  private connect(v: Voice) {
    if (this.routed) v.input.connect(this.worklet!, 0, v.slot);
    if (!this.active) {
      const headphones = this.mode !== "speakers";
      if (headphones && !this.nativeReady && !("startRendering" in this.ctx))
        this.warm ??= warmHrtf(this.ctx);
      if (v.native) v.native.setHeadphones(headphones && !this.warm);
      else {
        v.native = nativePath(this.ctx, this.native, headphones && !this.warm);
        v.input.connect(v.native.input);
      }
      if (v.direct.delay > 0) v.native.place(v.direct, this.field.cut + v.jumps);
    }
  }
  private route() {
    const t = this.ctx.currentTime;
    this.active = !!this.worklet && this.mode === "measured";
    if (this.active || this.mode === "speakers") {
      this.warm?.dispose();
      this.warm = undefined;
    }
    if (this.active) this.routed = true;
    this.discard = t + 0.18;
    this.next = 0;
    for (const v of this.slots) if (v) this.connect(v);
    // Send a pose immediately. On a slow frame the graphics loop may not
    // have produced another pose by the time the crossfade completes.
    if (this.active) this.place();
    // A new graph has no tails to preserve. Use the selected ears right
    // from sample zero, especially in an offline render of a short impact.
    this.measured.gain.cancelScheduledValues(t);
    this.native.gain.cancelScheduledValues(t);
    if (!this.count) {
      this.measured.gain.setValueAtTime(+this.active, t);
      this.native.gain.setValueAtTime(+!this.active, t);
      return;
    }
    // Let both delay lines fill before fading between them.
    this.measured.gain.setTargetAtTime(+this.active, t + 0.04, glide);
    this.native.gain.setTargetAtTime(+!this.active, t + 0.04, glide);
  }

  begin(state: SoundScene, camera: Camera, dt: number, view: string, scale = 1, chassis?: Chassis) {
    void this.prepare();
    this.dt = dt;
    this.field.begin(state, camera, dt, view, this.head, scale, chassis, this.profile?.ear);
    for (const v of this.slots) {
      if (!v) continue;
      if (v.expires <= this.ctx.currentTime) this.free(v);
      else {
        if (v.retired) v.motion.coast(dt);
        v.seen = false;
      }
    }
  }

  private free(v: Voice) {
    this.slots[v.slot] = undefined;
    v.dispose();
  }

  private acquire(send: Send, transient = false) {
    // Leave a handful of inlets for an instantaneous collision, even
    // when every patrol, the helicopter and a convoy pass together.
    if (!transient && this.live.size >= CAPACITY - 12) return null;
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
    if (v.motion.move(p, this.dt, false, send.axis)) v.jumps++;
    const update = v.update as (values: T) => void;
    update(params);
  }

  /** A stationary emission with a world-space tail. Curved-road drive-bys and
   * spinning cameras continue to change the arrival direction after onset. */
  once(p: Vec, send: Send, seconds: number, play: (v: Voice) => void) {
    const v = this.acquire(send, true);
    if (!v) return;
    v.motion.move(p, 0, true);
    v.stops = this.ctx.currentTime + seconds;
    v.expires =
      v.stops +
      Math.min(0.6, 0.08 + this.field.listener.position.distanceTo(v.motion.position) / 300);
    play(v);
  }

  end() {
    for (const [key, v] of this.live) {
      if (!v.seen) {
        v.motion.coast(this.dt);
        v.fade();
        this.live.delete(key);
      }
    }
    this.place();
  }

  private place() {
    const now = this.ctx.currentTime;
    if (now < this.next) return;
    if (this.warm?.ready()) {
      this.nativeReady = true;
      this.warm.dispose();
      this.warm = undefined;
      for (const v of this.slots) v?.native?.setHeadphones(true);
    }
    if (!this.active && this.routed && now > this.discard) {
      this.routed = false;
      this.params.fill(0);
      this.worklet!.port.postMessage(this.params);
      for (const v of this.slots) if (v) v.input.disconnect(this.worklet!);
    }
    this.next = now + 1 / 120;
    this.params.fill(0);
    this.returns.length = 0;
    const rate = this.ctx.sampleRate;
    // Time-domain convolution costs roughly four times as much at 96 kHz.
    // Always localise every direct arrival. Cull the quietest echoes first.
    let budget = rate > 64000 ? 48 : 72;
    for (const v of this.slots) {
      if (!v) continue;
      const { direct, road, structure, motion, send } = v;
      this.field.paths(
        motion,
        send,
        direct,
        road,
        structure,
        this.routed ? v.edge : undefined,
        this.routed ? v.interior : undefined,
      );
      if (v.stops !== Infinity) v.expires = Math.max(v.expires, v.stops + 0.008 + v.tail());
      const cut = this.field.cut + v.jumps;
      if (v.native) {
        if (this.active && now > this.discard) {
          v.input.disconnect(v.native.input);
          v.native.dispose();
          v.native = undefined;
        } else v.native.place(direct, cut);
      }
      if (this.routed) {
        const at = v.slot * PATHS * STRIDE;
        direct.write(this.params, at, v.serial, cut, rate, this.head, this.profile);
        budget--;
        for (const echo of v.returns) {
          if (echo.ray.gain > 0.002) this.returns.push(echo);
        }
      }
    }
    if (this.returns.length > budget) this.returns.sort((a, b) => b.ray.gain - a.ray.gain);
    for (let i = 0; i < Math.min(budget, this.returns.length); i++) {
      const { ray, index, voice } = this.returns[i];
      const at = (voice.slot * PATHS + index) * STRIDE;
      ray.write(
        this.params,
        at,
        voice.serial,
        this.field.cut + voice.jumps,
        rate,
        this.head,
        this.profile,
      );
    }
    // Copy the compact control packet. No source audio crosses the main thread.
    if (this.routed) this.worklet!.port.postMessage(this.params);
  }

  reset() {
    this.next = 0;
    for (const v of this.slots) if (v) this.free(v);
    this.live.clear();
    this.returns.length = 0;
    this.params.fill(0);
    this.worklet?.port.postMessage(this.params);
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
    this.warm?.dispose();
    this.warm = undefined;
    this.reset();
    this.worklet?.port.postMessage(null);
    this.worklet?.disconnect();
    this.worklet?.port.close();
    this.native.disconnect();
    this.measured.disconnect();
  }
}
