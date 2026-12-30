import { mulberry32 } from "@/lib/freeroam/rng";

export const rate = 24000;

/** Shot noise from many small impacts on one surface. A tensioned fabric
 * gives a short low thud. Glass adds a brighter attack and ringing modes.
 * The material parameters are estimates, independent of the race RNG. */
export function rainPattern(cloth: boolean, dense: boolean, seed: number) {
  const random = mulberry32(seed);
  const taps = Array.from({ length: 8 }, () => {
    const frequency = (cloth ? 340 : 2140) * (0.82 + random() * 0.42);
    const decay = (cloth ? 0.0025 : 0.0016) * (0.7 + 0.6 * random());
    const tap = new Float32Array(Math.ceil(6 * decay * rate));
    let pressure = 0,
      previous = 0;
    for (let i = 0; i < tap.length; i++) {
      const t = i / rate,
        phase = 2 * Math.PI * frequency * t;
      const energy = Math.exp(-t / decay);
      const impact = 2 * random() - 1;
      pressure += (impact - pressure) * (cloth ? 0.13 : 0.78);
      const edge = cloth ? pressure : pressure - previous;
      previous = pressure;
      tap[i] = energy * (Math.sin(phase) + 0.33 * Math.sin(phase * 2.41) + 1.7 * energy * edge);
    }
    // Remove the DC component without a step at the end of a tap.
    const mean = tap.reduce((a, x) => a + x, 0) / tap.length;
    for (let i = 0; i < tap.length; i++)
      tap[i] -= mean * (1 - Math.cos((2 * Math.PI * i) / tap.length));
    return tap;
  });
  const data = new Float32Array(Math.floor(rate * (3.4 + 1.9 * random())));
  const intensity = (dense ? 240 : 33) * (cloth ? 1.52 : 1);
  // Estimate RMS from the tap energy and the second moment of drop size.
  // No full-buffer analysis or gain pass on the first frame of a run.
  const energy =
    taps.reduce((sum, tap) => sum + tap.reduce((s, t) => s + t * t, 0), 0) / taps.length;
  const size2 = 0.17 ** 2 + (2 * 0.17 * 0.83) / 4 + 0.83 ** 2 / 7;
  const trim = (dense ? 0.062 : 0.021) / Math.sqrt((energy * size2 * intensity) / rate);
  for (let i = 0; i < data.length; ) {
    const tap = taps[Math.floor(random() * taps.length)];
    const size = trim * (random() ** 3 * 0.83 + 0.17) * (random() < 0.5 ? -1 : 1);
    for (let j = 0, at = i; j < tap.length; j++) {
      data[at++] += size * tap[j];
      if (at === data.length) at = 0;
    }
    i += 1 + Math.floor((-Math.log(1 - random()) * rate) / intensity);
  }
  return data;
}

export function pattern(index: number) {
  const cloth = index % 3 === 2;
  const dense = index >= 3;
  return rainPattern(cloth, dense, (dense ? 9457 : 8135) + (index % 3));
}
