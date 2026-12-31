import { Vector3, type Matrix4 } from "three";
import { bladeRate, MAIN_ROTOR, TAIL_ROTOR } from "../rotors";
import type { Soundstage, Voice } from "./mixer";

/** All layers here terminate at one mono inlet. Gains ramp on the audio
 * clock. The stage owns node lifetime and adds travel time and both ears. */
type Units = { hz: number; gain: number; cutoff: number; pace: number };
type Motor = Units & { clip?: AudioBuffer; at?: number };
type Rolling = Units & { slip: number; thump?: number; rate?: number; phase?: number };
type Sweep = Units & { rate: number };
type Horn = { big: boolean; honk: boolean };
const follow = (p: AudioParam, v: number, t: number, lag = 0.036) => p.setTargetAtTime(v, t, lag);

function level(v: Voice, initial = 0) {
  const g = v.ctx.createGain();
  g.gain.value = initial;
  g.connect(v.input);
  return g;
}

function oscillator(v: Voice, type: OscillatorType, hz: number, dest: AudioNode, start = 0) {
  const o = v.keep(v.ctx.createOscillator());
  o.type = type;
  o.frequency.value = hz;
  o.connect(dest);
  o.start(start);
  return o;
}

function filter(v: Voice, type: BiquadFilterType, frequency: number, q: number, dest: AudioNode) {
  const f = v.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  f.connect(dest);
  return f;
}

function noise(v: Voice, buffer: AudioBuffer, dest: AudioNode, seed = 0) {
  const source = v.keep(v.ctx.createBufferSource());
  source.buffer = buffer;
  source.loop = true;
  source.connect(dest);
  // Different start positions avoid correlated tyre and rain noise.
  source.start(0, ((v.serial * 0.618034 + seed) % 1) * buffer.duration);
  return source;
}

/** Sliding rubber on wet glass. The lip flexes over at each reversal,
 * briefly exciting a lower resonance in the arm. Both sounds radiate
 * from this same moving patch, with a different noise seed per blade. */
export function rubberOnGlass(buffer: AudioBuffer) {
  return (v: Voice) => {
    const slide = level(v),
      flex = level(v);
    const band = filter(v, "bandpass", 800, 0.86, slide);
    const source = noise(v, buffer, band);
    source.connect(filter(v, "bandpass", 162, 1.7, flex));
    let returning: boolean | undefined;
    return ({ phase, rain, pace }: { phase: number; rain: number; pace: number }) => {
      const now = v.ctx.currentTime;
      const speed = Math.abs(Math.sin(2 * Math.PI * phase));
      follow(source.playbackRate, pace, now);
      follow(band.frequency, (430 + 810 * speed) * pace, now, 0.02);
      follow(slide.gain, (0.064 - 0.019 * rain) * speed, now, 0.019);
      if (returning !== undefined && returning !== phase >= 0.5) {
        const gain = flex.gain;
        gain.cancelScheduledValues(now);
        gain.setTargetAtTime(phase < 0.5 ? 0.147 : 0.105, now, 0.003);
        gain.setTargetAtTime(0, now + 0.012, 0.019);
      }
      returning = phase >= 0.5;
    };
  };
}

/** Pressure pulses of a cross-plane V8 over two crank revolutions. The
 * gaps in one pipe are 180°, 270°, 180°, 90°. The opposite bank fires in
 * the gaps. Heard together they reinforce the fourth engine order. */
export function bankWave(side: -1 | 1) {
  const real = new Float32Array(49),
    imag = new Float32Array(49);
  const fires = side < 0 ? [0, 2, 5, 7] : [1, 3, 4, 6];
  for (let k = 1; k < real.length; k++) {
    const envelope = (1 + 0.56 * Math.exp(-0.5 * ((k - 8) / 2) ** 2)) / (1 + (k / 12) ** 2);
    for (const n of fires) {
      const a = (Math.PI * k * n) / 4;
      real[k] += envelope * Math.cos(a);
      imag[k] += envelope * Math.sin(a);
    }
  }
  return { real, imag };
}

const banks = [bankWave(-1), bankWave(1)];
const induction = new Float32Array([
  0, 0.08, 0.28, 0.11, 0.52, 0.32, 0.39, 0.14, 0.7, 0.26, 0.13, 0.14, 0.37, 0.11, 0.12, 0.17, 0.22,
]);
/** The two pipes start on the same audio-clock sample and follow the same
 * crank speed. Propagation to the listener happens later, independently. */
export const powertrain = (bank: -1 | 0 | 1, clock?: () => number) => (v: Voice) => {
  const volume = level(v);
  const f = filter(v, "lowpass", 650, 0.6, volume);
  const start = clock?.() ?? v.ctx.currentTime;
  const crank = oscillator(v, "sine", bank ? 19 : 38, f, start);
  const wave = bank
    ? banks[bank > 0 ? 1 : 0]
    : { real: new Float32Array(induction.length), imag: induction };
  crank.setPeriodicWave(v.ctx.createPeriodicWave(wave.real, wave.imag));
  let sample: AudioBufferSourceNode | undefined;
  const recorded = level(v);
  return ({ hz, gain, cutoff, pace, clip, at }: Motor) => {
    const now = at ?? v.ctx.currentTime;
    follow(crank.frequency, hz * pace * (bank ? 0.5 : 1), now);
    follow(volume.gain, gain, now);
    follow(f.frequency, cutoff, now);
    if (clip && !sample) {
      sample = v.keep(v.ctx.createBufferSource());
      sample.buffer = clip;
      sample.loop = true;
      sample.loopStart = 0.25;
      sample.loopEnd = 0.85;
      sample.connect(recorded);
      sample.start(now, 0.25);
    }
    if (sample) {
      follow(sample.playbackRate, (0.32 + hz * 0.0114) * pace, now);
      follow(recorded.gain, gain * 1.32, now);
    }
  };
};

/** Combustion, the boost valve and its continuing jet all leave the same
 * opening. Their common input uses one direct path and one pair of echoes. */
export const tailpipe = (side: -1 | 1, buffer: AudioBuffer, clock: () => number) => (v: Voice) => {
  const engine = powertrain(side, clock)(v);
  const volume = level(v),
    valve = level(v);
  const hiss = noise(v, buffer, filter(v, "bandpass", 1850, 0.64, volume));
  let shot: AudioBufferSourceNode | undefined;
  let opened = false;
  return (p: Motor & { boosting: boolean; boost?: AudioBuffer; share: number }) => {
    engine(p);
    const t = p.at ?? v.ctx.currentTime;
    follow(volume.gain, p.boosting ? 0.26 * p.share : 0, t, 0.022);
    follow(valve.gain, p.boosting ? 0.72 * p.share : 0, t, 0.015);
    follow(hiss.playbackRate, p.pace, t);
    if (!p.boosting) opened = false;
    if (p.boosting && p.boost && !opened) {
      opened = true;
      if (shot) shot.stop(t);
      const source = v.keep(v.ctx.createBufferSource());
      source.buffer = p.boost;
      source.connect(valve);
      source.onended = () => {
        source.disconnect();
        const i = v.nodes.indexOf(source);
        if (i >= 0) v.nodes.splice(i, 1);
        if (shot === source) shot = undefined;
      };
      source.start(t);
      shot = source;
    }
    if (shot) follow(shot.playbackRate, p.pace, t);
  };
};

export function gearMesh(v: Voice) {
  const volume = level(v);
  const band = filter(v, "lowpass", 1400, 0.7, volume);
  const primary = oscillator(v, "sine", 550, band);
  const harmonic = oscillator(v, "triangle", 1100, band);
  return ({ hz, gain, cutoff, pace }: Units) => {
    const now = v.ctx.currentTime;
    follow(primary.frequency, hz * pace, now, 0.018);
    follow(harmonic.frequency, 2 * hz * pace, now, 0.018);
    follow(band.frequency, cutoff, now);
    follow(volume.gain, gain, now, 0.014);
  };
}

export const tyre = (buffer: AudioBuffer) => (v: Voice) => {
  const tread = level(v),
    squeal = level(v);
  const band = filter(v, "bandpass", 830, 1.08, tread);
  const road = noise(v, buffer, band);
  const tone = oscillator(v, "triangle", 900, squeal);
  // Rubber slips irregularly, modulating the otherwise steady resonance.
  const jitter = v.ctx.createGain();
  jitter.gain.value = 275;
  jitter.connect(tone.frequency);
  noise(v, buffer, filter(v, "lowpass", 165, 0, jitter), 0.33);
  // A rim with runout strikes the road once per revolution, even if
  // several revolutions pass between pictures. A short band-limited
  // impulse train excites the wheel well through this tyre's own inlet.
  let impact: OscillatorNode | undefined;
  let knock: GainNode | undefined;
  let origin = 0,
    measured = 0,
    frequency = 0;
  return ({ hz, gain, cutoff, pace, slip, rate = 0, thump = 0, phase = 0 }: Rolling) => {
    const t = v.ctx.currentTime;
    if (!impact && thump > 0.001 && rate > 0.4) {
      knock = level(v);
      const modes = filter(v, "bandpass", 96, 1.18, knock);
      const real = new Float32Array(33),
        imag = new Float32Array(33);
      for (let k = 1; k < real.length; k++) {
        const phi = phase * 2 * Math.PI * k;
        const rolloff = Math.exp(-0.076 * k);
        real[k] = Math.cos(phi) * rolloff;
        imag[k] = -Math.sin(phi) * rolloff;
      }
      impact = v.keep(v.ctx.createOscillator());
      impact.setPeriodicWave(v.ctx.createPeriodicWave(real, imag));
      origin = phase;
      measured = t;
      frequency = rate;
      impact.frequency.value = rate;
      impact.connect(modes);
      impact.start(t);
    }
    if (impact && knock) {
      // Lock the audio oscillator to the material angle. Changes in
      // tyre speed and replay time scale must not gradually move the
      // bump to the opposite side of the wheel. Slew over a few blocks.
      origin += (t - measured) * frequency;
      measured = t;
      const error = phase - origin - Math.round(phase - origin);
      frequency = rate + Math.max(-0.28 * rate, Math.min(0.28 * rate, error * 12));
      impact.frequency.setValueAtTime(frequency, t);
      follow(knock.gain, thump, t, 0.009);
    }
    follow(band.frequency, cutoff, t);
    follow(road.playbackRate, pace, t);
    follow(tread.gain, gain, t);
    follow(tone.frequency, hz * pace, t);
    follow(squeal.gain, slip, t);
  };
};

export const wind = (buffer: AudioBuffer) => (v: Voice) => {
  const volume = level(v);
  const f = filter(v, "bandpass", 650, 0.52, volume);
  const src = noise(v, buffer, f);
  return ({ gain, cutoff, pace }: Pick<Units, "gain" | "cutoff" | "pace">) => {
    const t = v.ctx.currentTime;
    follow(f.frequency, cutoff, t);
    follow(volume.gain, gain, t);
    follow(src.playbackRate, pace, t);
  };
};

/** The rival's straight six fires three times per crank revolution. Each
 * tailpipe hears the common collector, with uncorrelated gas turbulence.
 * The turbo lives on the intake, further forward on the car. */
export const straightSix =
  (buffer: AudioBuffer, clock: () => number, front: boolean) => (v: Voice) => {
    const volume = level(v),
      air = level(v);
    const intake = filter(v, "lowpass", 900, 1.2, volume);
    const start = clock();
    const firing = oscillator(v, "triangle", 110, intake, start);
    const harmonics = new Float32Array(
      front
        ? [0, 0.55, 0.15, 0.4, 0.55, 0.27, 0.43, 0.16]
        : [0, 1, 0.48, 0.2, 0.51, 0.13, 0.27, 0.34, 0.2, 0.08, 0.15],
    );
    firing.setPeriodicWave(v.ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics));
    const spool = front ? oscillator(v, "sine", 940, air, start) : null;
    const turbulence = noise(v, buffer, filter(v, "bandpass", front ? 2800 : 1250, 0.85, air));
    return ({ hz, gain, pace, cutoff, rate }: Sweep) => {
      const t = v.ctx.currentTime;
      follow(firing.frequency, hz * 3 * pace, t);
      follow(intake.frequency, cutoff, t);
      follow(volume.gain, gain, t);
      if (spool) follow(spool.frequency, (745 + hz * 12 + rate * 480) * pace, t, 0.13);
      follow(turbulence.playbackRate, pace, t);
      follow(air.gain, gain * (front ? 0.12 : 0.31) * (1 + rate * 1.3), t);
    };
  };

/** Each cruiser carries a different sweep. Its lunge increases the yelp rate. */
export const siren = (i: number) => (v: Voice) => {
  const volume = level(v);
  const voice = oscillator(v, "sine", 880, volume);
  voice.setPeriodicWave(
    v.ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.27, 0.12, 0.04, 0.08])),
  );
  const depth = v.ctx.createGain();
  depth.gain.value = 240;
  depth.connect(voice.frequency);
  const sweep = oscillator(v, i % 2 ? "triangle" : "sine", 0.58, depth);
  return ({ hz, gain, rate, pace, cutoff }: Sweep) => {
    const now = v.ctx.currentTime;
    follow(voice.frequency, hz * pace, now);
    follow(depth.gain, cutoff * pace, now);
    follow(sweep.frequency, rate * pace, now, 0.12);
    follow(volume.gain, gain, now);
  };
};

export const passing = (buffer: AudioBuffer) => (v: Voice) => {
  const motor = level(v),
    tyre = level(v);
  const lp = filter(v, "lowpass", 420, 2, motor);
  const engine = oscillator(v, "sawtooth", 86, lp);
  const rumble = oscillator(v, "triangle", 43, lp);
  const rush = noise(v, buffer, filter(v, "bandpass", 1300, 0.64, tyre));
  return ({ hz, gain, cutoff, pace }: Units) => {
    const t = v.ctx.currentTime;
    follow(lp.frequency, cutoff, t);
    follow(engine.frequency, hz * pace, t);
    follow(rumble.frequency, hz * 0.506 * pace, t);
    follow(rush.playbackRate, pace, t);
    follow(motor.gain, gain, t);
    follow(tyre.gain, gain * 1.5, t);
  };
};

export function horn(v: Voice) {
  const volume = level(v);
  const a = oscillator(v, "sawtooth", 392, volume),
    b = oscillator(v, "triangle", 494, volume);
  return ({ big, honk }: Horn) => {
    const t = v.ctx.currentTime;
    follow(a.frequency, big ? 196 : 392, t);
    follow(b.frequency, big ? 233 : 494, t);
    follow(volume.gain, honk ? 0.118 : 0, t, honk ? 0.012 : 0.055);
  };
}

/** Blade-passage impulses amplitude-modulate turbulent air. A broadband
 * component preserves the pinna cues that localise an overhead source. */
const blades = (buffer: AudioBuffer, tail: boolean) => (v: Voice) => {
  const hz = bladeRate(tail ? TAIL_ROTOR : MAIN_ROTOR);
  const volume = level(v);
  const chop = v.ctx.createGain();
  chop.gain.value = 0.56;
  chop.connect(volume);
  const body = filter(v, "lowpass", tail ? 1250 : 380, 2.6, chop);
  const air = noise(v, buffer, body);
  const band = filter(v, "bandpass", tail ? 4700 : 2900, 0.82, chop);
  const wash = v.ctx.createGain();
  wash.gain.value = tail ? 0.78 : 0.29;
  wash.connect(band);
  air.connect(wash);
  const slap = v.ctx.createGain();
  slap.gain.value = 0.9;
  slap.connect(chop.gain);
  const rotor = oscillator(v, "sine", hz, slap);
  // Short pressure peak with a longer recovery between blades.
  const pulse = new Float32Array([0, 1, 0.84, 0.67, 0.49, 0.27, 0.13, 0.052]);
  rotor.setPeriodicWave(v.ctx.createPeriodicWave(pulse, new Float32Array(pulse.length)));
  const rumble = oscillator(v, "triangle", hz * (tail ? 2 : 3), body);
  const turbine = level(v);
  const whine = oscillator(v, "sine", tail ? 1920 : 872, turbine);
  return ({ gain, cutoff, pace }: Omit<Units, "hz">) => {
    const t = v.ctx.currentTime;
    follow(rotor.frequency, hz * pace, t);
    follow(air.playbackRate, pace, t);
    follow(body.frequency, cutoff, t);
    follow(rumble.frequency, hz * (tail ? 2 : 3) * pace, t);
    follow(whine.frequency, (tail ? 1920 : 872) * pace, t);
    follow(turbine.gain, gain * (tail ? 0.084 : 0.04), t);
    follow(volume.gain, gain, t);
  };
};

const mainSend = { radius: 35, level: 1, bounce: true };
const tailSend = { radius: 22, level: 1, bounce: true };
export function aircraftSound(buffer: AudioBuffer) {
  const main = blades(buffer, false),
    tail = blades(buffer, true);
  const hub = new Vector3();
  return (stage: Soundstage, world: Matrix4, speed: number, pace: number, gain: number) => {
    hub.set(...MAIN_ROTOR.hub).applyMatrix4(world);
    stage.loop("rotor", hub, mainSend, main, { gain, cutoff: 320 + 2 * speed, pace });
    hub.set(...TAIL_ROTOR.hub).applyMatrix4(world);
    stage.loop("tail", hub, tailSend, tail, { gain: gain * 0.45, cutoff: 960 + 6 * speed, pace });
  };
}

/** A missile in flight. */
export const jet = (buffer: AudioBuffer) => (v: Voice) => {
  const volume = level(v);
  const hiss = noise(v, buffer, filter(v, "bandpass", 1850, 0.64, volume));
  return ({ pace, gain }: { pace: number; gain: number }) => {
    follow(volume.gain, gain, v.ctx.currentTime);
    follow(hiss.playbackRate, pace, v.ctx.currentTime);
  };
};

/** A short piece of vibrating metal, or a lower body resonance. */
export function ping(v: Voice, from: number, to: number, peak: number, length: number, delay = 0) {
  const t = v.ctx.currentTime + delay,
    volume = level(v);
  const wave = v.keep(v.ctx.createOscillator());
  wave.frequency.setValueAtTime(from, t);
  wave.frequency.exponentialRampToValueAtTime(to, t + length * 0.74);
  volume.gain.setValueAtTime(0, t);
  volume.gain.linearRampToValueAtTime(peak, t + 0.004);
  volume.gain.exponentialRampToValueAtTime(0.00001, t + length);
  wave.connect(volume);
  wave.start(t);
  wave.stop(t + length + 0.02);
}

export function burst(
  v: Voice,
  buffer: AudioBuffer,
  from: number,
  to: number,
  peak: number,
  attack: number,
  length: number,
  delay = 0,
  type: BiquadFilterType = "lowpass",
) {
  const t = v.ctx.currentTime + delay,
    volume = level(v);
  const f = filter(v, type, from, 0.77, volume);
  const src = v.keep(v.ctx.createBufferSource());
  src.buffer = buffer;
  src.loop = true;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + length);
  volume.gain.setValueAtTime(0, t);
  volume.gain.linearRampToValueAtTime(peak, t + attack);
  volume.gain.exponentialRampToValueAtTime(0.00001, t + length);
  src.connect(f);
  src.start(t, ((v.serial * 0.727 + from / 4740) % 1) * buffer.duration);
  src.stop(t + length + 0.01);
}

export function crush(
  v: Voice,
  buffer: AudioBuffer,
  force: number,
  material: "wood" | "steel" | "road",
  pace: number,
) {
  const speed = 0.7 + 0.3 * pace;
  ping(v, (material === "road" ? 77 : 145) * speed, 37, 0.31 + 0.27 * force, 0.24 + 0.22 * force);
  burst(v, buffer, material === "road" ? 740 : 2400, 95, 0.28 + 0.58 * force, 0.003, 0.56 / speed);
  if (material === "road") return;
  const timbre = (material === "steel" ? 1 : 0.47) * speed;
  for (const [i, hz] of [243, 572, 1163, 2034].entries()) {
    const f = hz * timbre * (1 + 0.02 * Math.sin(v.serial * 13 + i));
    ping(v, f, f * (0.65 + 0.08 * i), 0.095 / (i + 1), 0.31 + 0.04 * i, i * 0.012);
  }
  // A second fold, glass breaking, and the last small fragments hitting the road.
  burst(v, buffer, 1660 * timbre, 420, 0.44 * force, 0.009, 0.42, 0.063, "bandpass");
  if (force > 0.36 && material === "steel") {
    burst(v, buffer, 7900, 3500, 0.15, 0.006, 0.34, 0.018, "bandpass");
    for (let k = 0; k < 4; k++)
      ping(v, 2580 + 328 * k, 2400 + 300 * k, 0.024, 0.21, 0.14 + k * k * 0.021);
  }
}

export function blast(v: Voice, buffer: AudioBuffer) {
  burst(v, buffer, 6100, 55, 0.93, 0.005, 1.72);
  burst(v, buffer, 870, 3750, 0.19, 0.29, 1.47, 0.16, "bandpass");
  ping(v, 132, 26, 0.69, 0.93);
}
