import { GameAudio, gameOutput, noiseBuffer } from "../audio/GameAudio";
import type { Object3D, PerspectiveCamera } from "three";
import type { JoyrideState } from "./model";
import type { Settings } from "./settings";
import { Uproar, type Emitters } from "./uproar";
import { Soundstage } from "./sound/mixer";
import { MIX_OPTIONS } from "./sound/hrtf";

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
  private mix?: Uproar;
  private settings?: Settings;
  private music = true;
  private running = false;
  private previous = -1;
  private talkingUntil = 0;
  private nextLock = 0;
  private chirps = 0;
  private wins = 0;

  constructor(private readonly emitters: Emitters) {}

  configure(settings: Settings) {
    this.settings = settings;
    this.mix?.stage.configure(settings.audioMode, settings.headSize);
  }

  report() {
    const stage = this.mix?.stage;
    if (!stage) return "Sound unavailable";
    return (
      stage.renderer + " · " + stage.count + " sources · " + stage.ctx.sampleRate / 1000 + " kHz"
    );
  }

  /** Only called by the start, retry and resume gestures. */
  resume(): void {
    if (this.requests.signal.aborted) return;
    this.running = true;
    if (!this.audio.ready) {
      try {
        this.audio.unlock(MIX_OPTIONS);
      } catch {
        // A browser can refuse to open an audio device. Play on silently.
        this.dispose();
        return;
      }
      const ctx = this.audio.context;
      if (!ctx) return;
      this.audio.musicBus!.gain.value = this.music ? 0.78 : 0;
      this.mix = new Uproar(
        new Soundstage(ctx, this.audio.sfxBus!),
        this.audio.noiseBuffer!,
        this.emitters,
      );
      if (this.settings) this.configure(this.settings);
      for (const clip of ["dispatch", "motor", "rally", "boost", "jump"] as const)
        void this.load(ctx, clip);
    }
    void this.mix?.stage.prepare();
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

  private replayMix(ctx: BaseAudioContext, bus: GainNode, noise: AudioBuffer) {
    const stage = new Soundstage(ctx, bus);
    const settings = this.settings!;
    stage.configure(settings.audioMode, settings.headSize);
    const ready = stage.prepare();
    const mix = new Uproar(stage, noise, this.emitters);
    bus.gain.value = 0.8;
    return {
      ready,
      frame: (
        state: JoyrideState,
        lapse: number,
        dt: number,
        camera: PerspectiveCamera,
        body: Object3D,
        view: string,
        seek: boolean,
      ) => {
        if (seek) mix.seek(state);
        mix.update(state, lapse, dt, camera, body, view, this.buffers);
      },
      dispose: () => stage.dispose(),
    };
  }

  /** Render the same point sources against a film clock. No microphone,
   * system audio, radio or shared output from the running game. */
  filmMix(ctx: OfflineAudioContext) {
    const { master } = gameOutput(ctx);
    const bus = ctx.createGain();
    bus.connect(master);
    return this.replayMix(ctx, bus, noiseBuffer(ctx));
  }

  /** A separate, effects-only mix keeps the paused run's voices, reverb
   * tails, dispatch and music sample positions exactly where they were. */
  replay() {
    if (!this.settings?.sound) return;
    const audio = new GameAudio();
    try {
      audio.unlock(MIX_OPTIONS);
      const ctx = audio.context;
      if (!ctx) return;
      const mix = this.replayMix(ctx, audio.sfxBus!, audio.noiseBuffer!);
      void ctx.resume().catch(() => {});
      return {
        frame: mix.frame,
        play(on: boolean) {
          void (on ? ctx.resume() : ctx.suspend()).catch(() => {});
        },
        dispose() {
          mix.dispose();
          audio.dispose();
        },
      };
    } catch {
      audio.dispose();
    }
  }

  setSound(enabled: boolean): void {
    if (enabled === this.audio.isMuted) this.audio.toggleMute();
  }

  setMusic(enabled: boolean): void {
    this.music = enabled;
    const ctx = this.audio.context;
    if (ctx) this.audio.musicBus!.gain.setTargetAtTime(enabled ? 0.78 : 0, ctx.currentTime, 0.03);
  }

  private play(clip: "rally" | "dispatch" | "jump", bus: GainNode, offset = 0): void {
    const buffer = this.buffers[clip];
    if (!buffer || this.sources[clip]) return;
    const source = this.audio.context!.createBufferSource();
    this.sources[clip] = source;
    source.buffer = buffer;
    if (clip === "rally") {
      source.loop = true;
      source.loopStart = LOOP_START;
      source.loopEnd = LOOP_START + LOOP_LENGTH;
    } else {
      this.talkingUntil = bus.context.currentTime + buffer.duration;
      this.audio.radioCall(1);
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
    this.talkingUntil = 0;
    this.previous = -1;
    this.chirps = this.nextLock = this.wins = 0;
    this.mix?.reset();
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

  /** Head-locked interface cues stay intelligible while a camera swings.
   * Physical sounds, including traffic, sirens and debris, belong to Uproar. */
  private signals(state: JoyrideState) {
    this.warning(state);
    const { heli, missiles, elapsed, takedown: game } = state;
    const chasing = missiles.some((m) => !m.committed);
    if (heli && heli.tell > 0 && (heli.rounds > 0 || chasing) && elapsed >= this.nextLock) {
      const held = heli.tell >= 1;
      this.note(held ? 1568 : 1175, held ? 0.05 : 0.04, held ? 0.05 : 0.06);
      this.nextLock = elapsed + (held ? 0.075 : 0.34 - 0.22 * heli.tell);
    }
    if (game && game.log.length > this.wins) {
      this.wins = game.log.length;
      const link = game.log.at(-1)!;
      const root = 55 * 2 ** (Math.min(link.chain - 1, 7) / 12);
      this.note(root, 0.29, 0.41, "triangle");
      this.note(root * 4, 0.043, 0.26, "sawtooth");
    }
  }

  update(
    state: JoyrideState,
    lapse: number,
    dt: number,
    camera: PerspectiveCamera,
    body: Object3D,
    view: string,
  ) {
    const ctx = this.audio.context;
    if (!this.running || !ctx || !this.mix) return;
    const { elapsed } = state;
    const pace = dt > 0 ? lapse / dt : 1;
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

    this.sources.rally?.playbackRate.setTargetAtTime(0.6 + 0.4 * pace, now, 0.07);
    this.signals(state);
    this.mix.update(state, lapse, dt, camera, body, view, this.buffers);
    this.previous = elapsed;
  }

  dispose(): void {
    this.running = false;
    this.requests.abort();
    this.reset();
    this.buffers = {};
    this.mix?.stage.dispose();
    this.mix = undefined;
    this.audio.dispose();
  }
}
