import type { Wheel } from "./structure";

const quiet = { rate: 0, phase: 0, amplitude: 0 };

/** One revolution of this specific rim, with zero where the most bent
 * sector of the tyre meets the road. Shared by the pad and the tyre's
 * mono emitter. A stopped, unsupported or detached wheel stays silent. */
export function wheelBeat(w: Wheel) {
  if (w.detached || w.normalLoad <= 0 || !w.work || Math.abs(w.omega) < 0.1) return quiet;
  let max = 0,
    sector = 0;
  for (let k = 0; k < w.radial.length; k++) {
    const bend = w.radial[k] + Math.abs(w.lateral[k]) * 0.45;
    if (bend > max) {
      max = bend;
      sector = k;
    }
  }
  const rate = Math.abs(w.omega) / (2 * Math.PI);
  const phase = Math.sign(w.omega) * (w.angle / (2 * Math.PI) + sector / w.radial.length - 0.5);
  const amplitude =
    Math.min(1, rate / 3) *
    Math.min(1, w.normalLoad / 4050) *
    Math.min(0.34, max * 6 + 0.13 * (1 - w.pressure));
  return { rate, phase, amplitude };
}

/** Integrate through the gap between updates so a low frame rate can't
 * skip a whole contact patch or resonate against a particular speed. */
export function rimPulse(w: Wheel, dt: number) {
  const { phase, amplitude, rate } = wheelBeat(w);
  const delta = phase - Math.floor(phase);
  const span = dt * rate;
  return delta <= span + 0.06 || delta > 0.94 ? amplitude : 0;
}
