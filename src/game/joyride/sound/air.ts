/** Atmospheric absorption in nepers per metre, following ISO 9613-1.
 * Both presets use the same 20°C air as the 343 m/s propagation model.
 * Pressure and humidity are illustrative conditions, not site observations. */
function absorption(humidity: number) {
  const temperature = 293.15;
  const pressure = 96 / 101.325;
  const water = (humidity * 10 ** (-6.8346 * (273.16 / temperature) ** 1.261 + 4.6151)) / pressure;
  const oxygen = pressure * (24 + (40400 * water * (0.02 + water)) / (0.391 + water));
  const nitrogen = pressure * (9 + 280 * water);
  const a = 0.01275 * Math.exp(-2239.1 / temperature) * oxygen;
  const b = 0.1068 * Math.exp(-3352 / temperature) * nitrogen;
  return (hz: number) => {
    const square = hz * hz;
    return (
      square * (1.84e-11 / pressure + a / (oxygen ** 2 + square) + b / (nitrogen ** 2 + square))
    );
  };
}

const climates = [absorption(85), absorption(25)];
const step = 4;
const rows = 53; // 0–208 m covers the 600 ms propagation window.

/** Fractional row. The last two rows never straddle a change in weather. */
export function airIndex(metres: number, dry: boolean) {
  return (dry ? rows : 0) + Math.min(rows - 1, Math.max(0, metres / step));
}

// The fallback has one biquad. Match the half-power frequency of each path.
const corners = climates.flatMap((loss) =>
  Array.from({ length: rows }, (_, i) => {
    let lo = 0,
      hi = 20500;
    for (let k = 0; k < 16; k++) {
      const hz = (lo + hi) / 2;
      if (loss(hz) * i * step < Math.LN2 / 2) lo = hz;
      else hi = hz;
    }
    return hi;
  }),
);

export function airCutoff(row: number) {
  const i = Math.floor(row);
  return corners[i] + (row - i) * ((corners[i + 1] ?? corners[i]) - corners[i]);
}

/** Minimum-phase responses on the output sample grid. Distance multiplies
 * log magnitude, so each humidity only needs one real cepstrum. The
 * recurrence converts that cepstrum to a causal impulse without adding
 * linear-phase latency to the arrival time. Run once when loading ears. */
export function airFilters(rate: number, length: number) {
  const out = new Float32Array(climates.length * rows * length);
  const bins = 256;
  const fade = Math.floor(length / 5);
  const h = new Float64Array(length);
  for (const [weather, loss] of climates.entries()) {
    const c = new Float64Array(length);
    for (let i = 0; i <= bins; i++) {
      const magnitude = -loss((rate * i) / (2 * bins));
      const gain = (magnitude * (i === 0 || i === bins ? 0.5 : 1)) / bins;
      c[0] += gain;
      for (let j = 1; j < length; j++) c[j] += 2 * gain * Math.cos((Math.PI * i * j) / bins);
    }
    for (let row = 0; row < rows; row++) {
      const metres = row * step;
      const at = (weather * rows + row) * length;
      h[0] = Math.exp(c[0] * metres);
      for (let k = 1; k < length; k++) {
        let sum = 0;
        for (let j = 1; j <= k; j++) sum += j * c[j] * h[k - j];
        h[k] = (sum * metres) / k;
      }
      out.set(h, at);
      for (let k = 1; k <= fade; k++)
        out[at + length - k] *= Math.sin((Math.PI * k) / (2 * (fade + 1))) ** 2;
    }
  }
  return out;
}
