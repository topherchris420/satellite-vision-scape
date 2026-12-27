import { GameAudio } from "../audio/GameAudio";
import type { JoyrideState } from "./model";

type Clip = "dispatch" | "jump" | "motor" | "boost" | "rally";

// The film's 160 BPM instrumental has a one-off intro. The MP3 includes
// matching audio either side of this 14-bar loop, clear of codec padding.
const LOOP_START = 1.3;
const LOOP_LENGTH = 21;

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
  }

  update(state: JoyrideState): void {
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
    // wind and tyre scrub. Drop the revs on each virtual upshift.
    const speed = Math.abs(car.speed);
    const rpm = speed < 15 ? speed / 16 : 0.5 + ((speed - 15) % 12) / 24;
    const throttle = braking || state.airtime > 0 ? 0 : boosting ? 1 : Math.min(0.72, speed / 12);
    this.audio.update({
      engineOn: true,
      speed,
      rpm,
      throttle,
      slip: state.airtime > 0 ? 0 : drifting ? 6 : braking ? Math.min(5, speed / 5) : 0,
      surface: "asphalt",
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
    if (state.lastImpact > this.previous)
      this.audio.vehicleStrike(Math.max(7, speed * 0.46), "steel");
    if (state.lastLanding > this.previous) {
      this.audio.land("asphalt", 6);
      this.audio.impact(8);
    }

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
