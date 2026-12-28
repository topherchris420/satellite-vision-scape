import { GameAudio } from "../audio/GameAudio";
import { drivetrain } from "./drivetrain";
import type { Impact, JoyrideState } from "./model";
import { strikeClock } from "./presentation";

type Clip = "dispatch" | "jump" | "motor" | "boost" | "rally";

// The film's 160 BPM instrumental has a one-off intro. The MP3 includes
// matching audio either side of this 14-bar loop, clear of codec padding.
const LOOP_START = 1.3;
const LOOP_LENGTH = 21;
const MATERIAL = {
  wall: "concrete",
  cruiser: "steel",
  blockade: "steel",
  container: "steel",
  barricade: "wood",
} as const;

/** One graph for the whole session. The chase only feeds this mix, never the reverse. */
export class JoyrideAudio {
  private readonly audio = new GameAudio();
  private readonly requests = new AbortController();
  private buffers: Partial<Record<Clip, AudioBuffer>> = {};
  private sources: Partial<Record<Clip, AudioBufferSourceNode>> = {};
  private siren?: { tone: OscillatorNode; sweep: OscillatorNode; level: GainNode };
  private motorGain?: GainNode;
  private music = true;
  private running = false;
  private previous = -1;
  private talkingUntil = 0;
  private nextBoost = 0;
  private readonly gears = drivetrain();
  private readonly strike = strikeClock();
  private heard = 0;
  private lastStrike = -1;
  private nextScrape = 0;
  private chirps = 0;

  /** Only called by the start, retry and resume gestures. */
  resume(): void {
    if (this.requests.signal.aborted) return;
    this.running = true;
    if (!this.audio.ready) {
      try {
        this.audio.unlock();
      } catch {
        // A browser can refuse to open an audio device. Play on silently.
        this.dispose();
        return;
      }
      const ctx = this.audio.context;
      if (!ctx) return;
      this.audio.musicBus!.gain.value = this.music ? 0.78 : 0;
      const tone = ctx.createOscillator();
      const sweep = ctx.createOscillator();
      const depth = ctx.createGain();
      const level = ctx.createGain();
      level.gain.value = 0;
      depth.gain.value = 295;
      sweep.connect(depth).connect(tone.frequency);
      tone.connect(level).connect(this.audio.sfxBus!);
      sweep.start();
      tone.start();
      this.siren = { tone, sweep, level };
      this.motorGain = ctx.createGain();
      this.motorGain.gain.value = 0;
      this.motorGain.connect(this.audio.sfxBus!);
      for (const clip of ["dispatch", "motor", "rally", "boost", "jump"] as const)
        void this.load(ctx, clip);
    }
    void this.audio.context?.resume().catch(() => {});
  }

  private async load(ctx: AudioContext, clip: Clip): Promise<void> {
    const { signal } = this.requests;
    try {
      const file = await fetch(`/assets/joyride/${clip}.mp3`, { signal });
      if (!file.ok) return;
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
      if (!signal.aborted) this.buffers[clip] = buffer;
    } catch {
      // Offline, unsupported format, or unmounted. The procedural mix still works.
    }
  }

  /** A controller cannot always start sound on its own. Any key or tap finishes the job. */
  wake(): void {
    const ctx = this.audio.context;
    if (this.running && ctx?.state === "suspended") void ctx.resume().catch(() => {});
  }

  pause(): void {
    this.running = false;
    void this.audio.context?.suspend().catch(() => {});
  }

  setSound(enabled: boolean): void {
    if (enabled === this.audio.isMuted) this.audio.toggleMute();
  }

  setMusic(enabled: boolean): void {
    this.music = enabled;
    const ctx = this.audio.context;
    if (ctx) this.audio.musicBus!.gain.setTargetAtTime(enabled ? 0.78 : 0, ctx.currentTime, 0.03);
  }

  private play(clip: Clip, bus: GainNode, offset = 0): void {
    const buffer = this.buffers[clip];
    if (!buffer || this.sources[clip]) return;
    const source = this.audio.context!.createBufferSource();
    this.sources[clip] = source;
    source.buffer = buffer;
    if (clip === "rally" || clip === "motor") {
      source.loop = true;
      source.loopStart = clip === "rally" ? LOOP_START : 0.25;
      source.loopEnd = clip === "rally" ? LOOP_START + LOOP_LENGTH : 0.85;
    } else if (clip !== "boost") {
      this.talkingUntil = bus.context.currentTime + buffer.duration;
      this.audio.radioCall(1);
    } else {
      source.onended = () => {
        if (this.sources.boost === source) delete this.sources.boost;
      };
    }
    source.connect(bus);
    source.start(0, offset);
  }

  private reset(): void {
    for (const source of Object.values(this.sources)) {
      source.stop();
      source.disconnect();
    }
    this.sources = {};
    this.talkingUntil = this.nextBoost = 0;
    this.previous = -1;
    this.heard = this.nextScrape = this.chirps = 0;
    this.lastStrike = -1;
    this.gears.reset();
  }

  /** One short note. The patrol's warnings are pitched so each move sounds different. */
  private note(frequency: number, peak: number, length: number, type: OscillatorType = "square") {
    const ctx = this.audio.context!;
    const now = ctx.currentTime;
    const tone = ctx.createOscillator();
    const level = ctx.createGain();
    tone.type = type;
    tone.frequency.value = frequency;
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(peak, now + 0.008);
    level.gain.setTargetAtTime(0, now + length * 0.6, length * 0.16);
    tone.connect(level).connect(this.audio.sfxBus!);
    tone.onended = () => level.disconnect();
    tone.start(now);
    tone.stop(now + length * 1.6);
  }

  /** Two bursts and a whoop as a cruiser signals, faster as it runs out of patience. */
  private warning(state: JoyrideState): void {
    const tell = state.police[state.playUnit]?.tell ?? 0;
    if (state.play === "none" || tell <= 0) {
      this.chirps = 0;
      return;
    }
    if (tell * 4 < this.chirps || this.chirps > 3) return;
    this.chirps++;
    const base = { ram: 880, box: 587, cut: 1175 }[state.play];
    this.note(base * (this.chirps > 3 ? 1.5 : 1), 0.055 + 0.02 * this.chirps, 0.09);
  }

  /** Thunder follows the flash: a crack, then two seconds of rolling low end. */
  private thunder(): void {
    const ctx = this.audio.context!;
    const now = ctx.currentTime + 0.32;
    const source = ctx.createBufferSource();
    source.buffer = this.audio.noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1500, now);
    filter.frequency.exponentialRampToValueAtTime(85, now + 1.4);
    const level = ctx.createGain();
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(0.5, now + 0.03);
    level.gain.linearRampToValueAtTime(0.17, now + 0.32);
    level.gain.linearRampToValueAtTime(0.3, now + 0.7);
    level.gain.exponentialRampToValueAtTime(0.001, now + 2.6);
    source.connect(filter).connect(level).connect(this.audio.sfxBus!);
    source.onended = () => level.disconnect();
    source.start(now);
    source.stop(now + 2.7);
  }

  private contact({ kind, force }: Impact): void {
    if (kind === "landing" || kind === "rough-road") {
      this.audio.land("asphalt", 2 + 5 * force);
      this.audio.impact(2 + 9 * force);
    } else this.audio.vehicleStrike(5 + 24 * force, MATERIAL[kind]);
  }

  update(state: JoyrideState, dt = 1 / 60): void {
    const ctx = this.audio.context;
    if (!this.running || !ctx || !this.siren || !this.motorGain) return;
    const { elapsed, car, braking, boosting, drifting, stars } = state;
    if (elapsed < this.previous) this.reset();
    const now = ctx.currentTime;
    const music = this.audio.musicBus!;
    const sfx = this.audio.sfxBus!;
    if (elapsed < 1.3) this.play("dispatch", this.audio.scoreBus!);
    if (state.jumps === 1 && state.lastClear >= 0 && elapsed - state.lastClear < 0.7)
      this.play("jump", this.audio.scoreBus!);
    const speech = now < this.talkingUntil;
    music.gain.setTargetAtTime(this.music ? (speech ? 0.28 : 0.78) : 0, now, 0.05);
    sfx.gain.setTargetAtTime(speech ? 0.36 : 0.8, now, 0.045);
    this.play(
      "rally",
      music,
      elapsed < LOOP_START ? elapsed : LOOP_START + ((elapsed - LOOP_START) % LOOP_LENGTH),
    );

    // Layer a pitch-stabilised loop of the film's V8 over GameAudio's idle,
    // wind and tyre scrub. The gearbox gives each shift its own cut and drop.
    const speed = Math.abs(car.speed);
    const airborne = state.airtime > 0;
    // Acceleration is the honest reading of the pedal: it lifts as the driver lifts.
    const pull = braking ? 0 : Math.max(0, Math.min(1, (state.acceleration + 9) / 14));
    const pedal = boosting ? 1 : airborne ? 0.4 : 0.72 * pull;
    const sliding = drifting ? 1 : 0;
    const engine = this.gears.update(dt, speed, pedal, airborne, sliding);
    const { rpm, load: throttle } = engine;
    if (engine.shifted > 0) this.note(68, 0.1, 0.07, "triangle");
    const wet = 1 - 0.45 * state.water;
    const scrub = Math.max(
      drifting ? 6 : 0,
      braking ? Math.min(5, speed / 5) * (0.5 + 0.5 * Math.max(state.lock, 0.4)) : 0,
      state.lock * 6.5,
      state.shaken > 0 ? 4 : 0,
    );
    this.audio.update({
      engineOn: true,
      speed,
      rpm,
      throttle,
      slip: airborne ? 0 : Math.max(scrub * wet, state.water * 5.5),
      // Loose surfaces and standing water share the low, broad hiss.
      surface: state.water > 0.2 || state.yard === "in" ? "gravel" : "asphalt",
    });
    this.play("motor", this.motorGain, 0.25);
    this.sources.motor?.playbackRate.setTargetAtTime(0.44 + rpm * 1.1, now, 0.055);
    this.motorGain.gain.setTargetAtTime(0.04 + throttle * 0.47, now, 0.08);
    if (
      boosting &&
      elapsed - state.lastBoost < 0.3 &&
      elapsed >= this.nextBoost &&
      this.buffers.boost
    ) {
      this.play("boost", sfx);
      this.nextBoost = elapsed + 1.6;
    }
    for (; this.heard < state.impacts.length; this.heard++) this.contact(state.impacts[this.heard]);
    if (elapsed >= this.nextScrape && (state.scraping || state.damage > 0.55)) {
      this.audio.mechanical(state.scraping, state.damage > 0.55, false);
      this.nextScrape = elapsed + (state.scraping ? 0.13 : 0.34);
    }
    this.warning(state);
    const { index } = this.strike(state);
    if (index > this.lastStrike) this.thunder();
    this.lastStrike = index;

    let distance = Infinity;
    let closing = 0;
    for (const cop of state.police) {
      if (!cop.active) continue;
      const gap = Math.hypot(cop.s - car.s, cop.x - car.x);
      if (gap < distance) {
        distance = gap;
        closing = (cop.speed - car.speed) * Math.sign(car.s - cop.s);
      }
    }
    const { tone, sweep, level } = this.siren;
    const proximity = 1 / (1 + (distance / 30) ** 2);
    tone.frequency.setTargetAtTime(940 + closing * 2.5, now, 0.12);
    sweep.frequency.setTargetAtTime(0.34 + stars * 0.18, now, 0.2);
    level.gain.setTargetAtTime(0.012 * stars * proximity, now, 0.08);
    this.previous = elapsed;
  }

  dispose(): void {
    this.running = false;
    this.requests.abort();
    this.reset();
    this.buffers = {};
    this.siren?.tone.stop();
    this.siren?.sweep.stop();
    this.siren = this.motorGain = undefined;
    this.audio.dispose();
  }
}
