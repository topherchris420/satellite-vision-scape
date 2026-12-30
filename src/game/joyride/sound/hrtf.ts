import type { Vec } from "../model";
import { airFilters } from "./air";

/** MIT KEMAR normal pinna. Rows run from -40° to zenith, in 10° steps. */
const ROWS = [56, 60, 72, 72, 72, 72, 72, 60, 56, 45, 36, 24, 12, 1];
const START = ROWS.map((_, i) => ROWS.slice(0, i).reduce((a, b) => a + b, 0));
export const DIRECTIONS = 710;
// One extra runtime response closes the unmeasured cap below -40°.
export const FILTER_COUNT = DIRECTIONS + 1;
const BOTTOM_RADIUS = Math.cos((40 * Math.PI) / 180);
const RATE = 48000;
/** Run the live mix at the stored filter rate. The browser does one stereo
 * conversion at the output on devices with a different hardware clock. */
export const MIX_OPTIONS = { busesOnly: true, sampleRate: RATE } as const;
const TAPS = 128;
export const BANK_BYTES = 4 + DIRECTIONS * (2 * TAPS + 1) * 2;
export const CAPACITY = 64;
/** Direct, road, structure, diffracted and cabin paths share one emission history. */
export const PATHS = 5;
/** 8 propagation values, 8 centre weights, 3 ear controls, 1 air index and
 * two independent sets of 8 filter indices/weights for close sources. */
export const STRIDE = 36;

/** Relative to the ears, +X is right, +Y up and -Z ahead. SOFA angles increase to the left. */
export function weights(to: Float32Array, offset: number, local: Vec) {
  const angle = Math.atan2(-local.x, -local.z) / (Math.PI * 2);
  const azimuth = angle - Math.floor(angle);
  const horizontal = Math.hypot(local.x, local.z);
  const pitch = Math.atan2(local.y, horizontal) * (18 / Math.PI);
  if (pitch < -4) {
    // Near the nadir, opposite azimuths are nearly the same direction.
    // Fade the directional component with horizontal distance on the unit
    // sphere. Keep the measured row exact where the two regions meet.
    const spread = Math.min(1, horizontal / (BOTTOM_RADIUS * Math.hypot(horizontal, local.y)));
    const u = azimuth * ROWS[0],
      index = Math.floor(u),
      fraction = u - index;
    to[offset] = index % ROWS[0];
    to[offset + 1] = (index + 1) % ROWS[0];
    to[offset + 2] = to[offset + 3] = DIRECTIONS;
    to[offset + 4] = spread * (1 - fraction);
    to[offset + 5] = spread * fraction;
    to[offset + 6] = 1 - spread;
    to[offset + 7] = 0;
    return;
  }
  const row = Math.max(0, Math.min(13, pitch + 4));
  const lower = Math.min(12, Math.floor(row)),
    f = row - lower;
  for (let i = 0; i < 2; i++) {
    const n = ROWS[lower + i];
    const at = azimuth * n;
    const a = Math.floor(at),
      mix = at - a;
    const first = START[lower + i],
      k = offset + 2 * i;
    to[k] = first + (a % n);
    to[k + 1] = first + ((a + 1) % n);
    const weight = i === 0 ? 1 - f : f;
    to[k + 4] = (1 - mix) * weight;
    to[k + 5] = mix * weight;
  }
}

/** Resample once at load, never inside the audio thread. Each tap is an
 * impulse area, so its amplitude also scales inversely with the sample rate. */
function phases(rate: number, length: number) {
  const ratio = rate / RATE,
    cutoff = Math.min(1, ratio);
  return Array.from({ length }, (_, i) => {
    const at = i / ratio;
    const row: [number, number][] = [];
    for (let j = Math.max(0, Math.floor(at) - 11); j < Math.min(TAPS, Math.floor(at) + 13); j++) {
      const d = Math.PI * (at - j);
      const window = 0.5 + 0.5 * Math.cos(d / 12);
      const tap = Math.abs(d) < 1e-8 ? cutoff : Math.sin(d * cutoff) / d;
      row.push([j, (tap * window) / ratio]);
    }
    return row;
  });
}

/** Packed Q9 interaural sample offset, then two Q13 minimum-phase responses. */
export function decodeFilters(data: ArrayBuffer, rate: number) {
  if (
    rate < 32000 ||
    rate > 96000 ||
    data.byteLength !== BANK_BYTES ||
    new DataView(data).getUint32(0) !== 0x4a485231
  )
    throw new Error("Unsupported Joyride HRIR bank");
  const source = new Int16Array(data, 4);
  const taps = 4 * Math.ceil((TAPS * rate) / RATE / 4);
  const filters = new Float32Array(FILTER_COUNT * (2 * taps + 1));
  const kernel = rate === RATE ? null : phases(rate, taps);
  for (let i = 0; i < DIRECTIONS; i++) {
    let from = i * (2 * TAPS + 1);
    let dest = i * (2 * taps + 1);
    filters[dest++] = ((source[from++] / 512) * rate) / RATE;
    for (let e = 0; e < 2; e++) {
      for (let k = 0; k < taps; k++) {
        let h = 0;
        if (kernel) {
          const row = kernel[k];
          for (let j = 0; j < row.length; j++) h += source[from + row[j][0]] * row[j][1];
        } else h = source[from + k];
        filters[dest++] = h / 8192;
      }
      from += TAPS;
    }
  }
  // Estimate a direction-independent response below the listener, once
  // per load. The filters already have their time offsets removed. Average
  // each ear's lowest ring and match its mean power. Limit compensation
  // on unusual personal measurements. The pole itself has zero ITD.
  const stride = 2 * taps + 1;
  for (let ear = 0; ear < 2; ear++) {
    const first = 1 + ear * taps,
      pole = DIRECTIONS * stride + first;
    let power = 0,
      meanPower = 0;
    for (let k = 0; k < taps; k++) {
      let sum = 0;
      for (let i = 0; i < ROWS[0]; i++) {
        const h = filters[i * stride + first + k];
        power += h * h;
        sum += h;
      }
      const mean = sum / ROWS[0];
      filters[pole + k] = mean;
      meanPower += mean * mean;
    }
    const gain = Math.min(1.6, Math.sqrt(power / (ROWS[0] * Math.max(meanPower, 1e-12))));
    for (let k = 0; k < taps; k++) filters[pole + k] *= gain;
  }
  return { filters, taps, air: airFilters(rate, taps / 4) };
}

const assets = "/assets/joyride/";
export async function measuredNode(
  ctx: BaseAudioContext,
  signal: AbortSignal,
  personal?: ArrayBuffer,
) {
  if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") return null;
  async function load(file: string) {
    const res = await fetch(assets + file, { signal });
    if (!res.ok) throw new Error("Could not load Joyride audio");
    return res.arrayBuffer();
  }
  const [module, bank] = await Promise.all([
    load("binaural.wasm?paths=" + PATHS + "&filters=" + FILTER_COUNT + "&air=1").then((data) =>
      WebAssembly.compile(data),
    ),
    (personal ? Promise.resolve(personal) : load("kemar.bin")).then((data) =>
      decodeFilters(data, ctx.sampleRate),
    ),
    ctx.audioWorklet.addModule(assets + "binaural-worklet.js?filters=" + FILTER_COUNT + "&air=1"),
  ]);
  if (signal.aborted || ctx.state === "closed") return null;
  return new AudioWorkletNode(ctx, "joyride-ears", {
    numberOfInputs: CAPACITY,
    numberOfOutputs: 1,
    channelCount: 1,
    channelCountMode: "explicit",
    outputChannelCount: [2],
    processorOptions: { module, ...bank, voices: CAPACITY, fields: STRIDE * PATHS },
  });
}
