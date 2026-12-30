import { describe, expect, test } from "bun:test";
import { Quaternion, Vector3 } from "three";
import { path } from "../src/game/joyride/course";
import { STOCK } from "../src/game/joyride/garage";
import { newRun } from "../src/game/joyride/simulation";
import { launch } from "../src/game/joyride/wreck";
import { sphereImage } from "../src/game/joyride/sound/reflections";
import { Screens } from "../src/game/joyride/sound/screens";
import { bankWave } from "../src/game/joyride/sound/voices";
import { airIndex, airCutoff } from "../src/game/joyride/sound/air";
import {
  CAPACITY,
  decodeFilters,
  DIRECTIONS,
  FILTER_COUNT,
  PATHS,
  STRIDE,
  weights,
} from "../src/game/joyride/sound/hrtf";
import {
  Acoustics,
  flight,
  Motion,
  Ray,
  slope,
  SOUND_SPEED,
} from "../src/game/joyride/sound/acoustics";

const read = (name: string) =>
  Bun.file(new URL("../public/assets/joyride/" + name, import.meta.url)).arrayBuffer();
const packed = await read("kemar.bin");
const module = await WebAssembly.compile(await read("binaural.wasm"));

function kernel(rate = 48000) {
  const { filters, taps, air } = decodeFilters(packed, rate);
  const k = new WebAssembly.Instance(module).exports as {
    memory: WebAssembly.Memory;
    init(taps: number, rate: number): void;
    inputs(): number;
    outputs(): number;
    controls(): number;
    fields(): number;
    directions(): number;
    voices(): number;
    filters(): number;
    atmosphere(): number;
    airSize(): number;
    mix(n: number, dirty: number): void;
  };
  k.init(taps, rate);
  expect(k.fields()).toBe(PATHS * STRIDE);
  expect(k.voices()).toBe(CAPACITY);
  expect(k.directions()).toBe(FILTER_COUNT);
  const floats = (ptr: number, n: number) => new Float32Array(k.memory.buffer, ptr, n);
  floats(k.filters(), filters.length).set(filters);
  expect(k.airSize()).toBe(air.length);
  floats(k.atmosphere(), air.length).set(air);
  const input = floats(k.inputs(), CAPACITY * 128),
    controls = floats(k.controls(), CAPACITY * PATHS * STRIDE);
  const left = floats(k.outputs(), 128),
    right = floats(k.outputs() + 512, 128);
  return { input, controls, left, right, mix: k.mix };
}

const power = (a: Float32Array) => a.reduce((s, v) => s + v * v, 0);
const peak = (a: Float32Array) => a.indexOf(Math.max(...a));
function set(a: Float32Array, x: number, offset = 0, delay = 50, id = 1) {
  a.set([id, delay, 0, 0, 1, 1, 1, 0], offset);
  weights(a, offset + 8, { x, y: 0, z: x ? 0 : -1 });
}

describe("direct headphone rendering", () => {
  for (const rate of [32000, 44100, 48000, 96000])
    test("air absorption survives the ear convolution at " + rate + " Hz", () => {
      const { input, controls, left, right, mix } = kernel(rate);
      const bands = [500, 1000, 2000, 4000, 8000, 12000];
      // Compute the spectrum of the actual worklet impulse, relative to
      // the same measurement at zero travel distance. Independent targets
      // in dB for 100 metres at 20°C and 96 kPa, from ISO 9613-1.
      let serial = 0;
      function spectrum(metres: number, dry: boolean) {
        set(controls, 0, 0, 32, ++serial);
        controls[19] = airIndex(metres, dry);
        input[0] = 1;
        const wave: number[] = [];
        for (let i = 0; i < 3; i++) {
          mix(128, i === 0 ? 1 : 0);
          expect(power(left)).toBeCloseTo(power(right), 5);
          wave.push(...left);
          input[0] = 0;
        }
        return bands.map((f) => {
          let re = 0,
            im = 0;
          for (let i = 0; i < wave.length; i++) {
            const phase = (i * 2 * Math.PI * f) / rate;
            re += wave[i] * Math.cos(phase);
            im += wave[i] * Math.sin(phase);
          }
          return 20 * Math.log10(Math.hypot(re, im));
        });
      }
      const reference = spectrum(0, false);
      for (const [dry, losses] of [
        [true, [0.25, 0.54, 1.67, 5.86, 19.19, 33.98]],
        [false, [0.27, 0.52, 0.9, 2.08, 6.64, 14.06]],
      ] as const)
        for (const metres of [19.6, 67.2, 100]) {
          const out = spectrum(metres, dry);
          losses.forEach((db, j) => {
            const observed = reference[j] - out[j];
            expect(Math.abs(observed - (db * metres) / 100)).toBeLessThan(0.12);
          });
        }
    });

  test("the native fallback follows the weather and the reflected distance", () => {
    const room = new Acoustics(),
      source = new Motion(),
      direct = new Ray(),
      road = new Ray();
    const camera = { position: new Vector3(0, 4, 0), quaternion: new Quaternion() };
    source.move(new Vector3(0, 4, -100), 0);
    for (const dry of [true, false]) {
      const run = newRun("arcade", false, STOCK, dry);
      room.begin(run, camera, 0, "Chase");
      room.paths(source, { level: 1, radius: 45, bounce: true }, direct, road, new Ray());
      expect(direct.air).toBeCloseTo(airIndex(100, dry), 6);
      expect(road.air).toBeGreaterThan(direct.air);
      expect(airCutoff(road.air)).toBeLessThan(airCutoff(direct.air));
      expect(airCutoff(direct.air)).toBeCloseTo(dry ? 2778 : 5067, 0);
      expect(direct.monoCutoff).toBe(airCutoff(direct.air));
    }
  });

  test("all high-rate inputs finish a spectral update, and a cut replaces them together", () => {
    const live = kernel(96000),
      reference = kernel(96000);
    // Exercise all four schedule positions, including the last inlet.
    for (let slot = 60; slot < 64; slot++) {
      const at = slot * STRIDE * PATHS;
      for (const k of [live, reference]) {
        set(k.controls, 0, at, 32, slot + 1);
        for (let i = 0; i < 128; i++)
          k.input[128 * slot + i] = 0.1 * Math.sin((i * 2 * Math.PI) / (slot - 47));
      }
      reference.controls[at + 19] = airIndex(100, true);
    }
    function advance(blocks: number) {
      for (let b = 0; b < blocks; b++) {
        live.mix(128, b === 0 ? 1 : 0);
        reference.mix(128, b === 0 ? 1 : 0);
      }
      return power(live.left.map((sample, i) => sample - reference.left[i]));
    }
    expect(advance(8)).toBeGreaterThan(0.5);
    live.controls.set(reference.controls);
    expect(advance(5)).toBeLessThan(1e-10);

    // A camera cut can expose the first wave from any of the four.
    for (let slot = 60; slot < 64; slot++) reference.controls[slot * STRIDE * PATHS + 19] = 0;
    expect(advance(5)).toBeGreaterThan(0.5);
    for (let slot = 60; slot < 64; slot++) {
      const at = slot * STRIDE * PATHS;
      live.controls[at + 7]++;
      live.controls[at + 19] = 0;
    }
    advance(1);
    expect(advance(1)).toBeLessThan(1e-10);
  });

  test("a close pinna sees a different angle, with continuous timing at the measurement radius", () => {
    const { input, controls, left, right, mix } = kernel();
    const source = new Ray();
    source.gain = 1;
    source.distance = 0.25;
    source.cutoff = 19500;
    source.delay = 50 / 48000;
    source.local.set(0, 0, -1);
    source.write(controls, 0, 1, 0, 48000, 1);
    // Directly ahead, the ears receive mirror-image directions, with no timing offset.
    expect(controls[17]).toBe(1);
    expect(controls[18]).toBeCloseTo(0, 7);
    expect(controls.slice(20, 28)).not.toEqual(controls.slice(28, 36));
    input[0] = 1;
    mix(128, 1);
    expect(peak(left)).toBe(peak(right));
    expect(power(left)).toBeCloseTo(power(right), 4);
    const near = left.slice();
    source.distance = 1.4;
    source.write(controls, 0, 2, 0, 48000, 1);
    expect(controls[17]).toBe(0);
    mix(128, 1);
    expect(near).not.toEqual(left);
    const far = left.slice();
    source.distance = 1.4 - 1e-7;
    source.write(controls, 0, 3, 0, 48000, 1);
    mix(128, 1);
    expect(power(left.map((sample, i) => sample - far[i]))).toBeLessThan(1e-9);
    // Off-axis the finite wavefront reduces the absolute delay difference.
    source.distance = 0.25;
    source.local.set(0.6, 0, -0.8);
    source.write(controls, 0, 4, 0, 48000, 1);
    expect(controls[18]).toBeGreaterThan(0);
    expect(controls[5]).toBeGreaterThan(controls[4]);
    const correction = controls[18];
    source.local.x *= -1;
    source.write(controls, 0, 5, 0, 48000, 1);
    expect(controls[18]).toBeCloseTo(-correction, 6);
    expect(controls[5]).toBeLessThan(controls[4]);
  });

  test("the grid wraps to the front, covers the pole and never indexes outside the bank", () => {
    const a = new Float32Array(8);
    for (let i = -180; i <= 180; i += 3) {
      const angle = (i * Math.PI) / 180;
      for (let j = -90; j <= 90; j += 5) {
        const el = (j * Math.PI) / 180;
        weights(a, 0, {
          x: Math.sin(angle) * Math.cos(el),
          y: Math.sin(el),
          z: -Math.cos(angle) * Math.cos(el),
        });
        expect(
          a.subarray(0, 4).every((n) => n >= 0 && n < FILTER_COUNT && Number.isInteger(n)),
        ).toBe(true);
        expect(a.subarray(4).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 5);
        expect(Math.min(...a)).toBeGreaterThanOrEqual(0);
        if (j === 90) expect(a[2]).toBe(709);
      }
    }
    weights(a, 0, { x: 0, y: 0, z: -1 });
    expect(a[0]).toBe(260);
    expect(a[4]).toBe(1);
    weights(a, 0, { x: 0.00000001, y: 0, z: -1 });
    expect(a[1]).toBe(260);
    expect(a[5]).toBeCloseTo(1);
    expect(() => decodeFilters(new ArrayBuffer(123), 48000)).toThrow();
    expect(() => decodeFilters(packed, 192000)).toThrow();
  });

  test("a source crossing immediately under the listener stays centred", () => {
    const { filters, taps } = decodeFilters(packed, 48000);
    const stride = 2 * taps + 1;
    const resolve = (elevation: number, azimuth: number) => {
      const pitch = (elevation * Math.PI) / 180,
        yaw = (azimuth * Math.PI) / 180;
      const p = new Float32Array(8);
      weights(p, 0, {
        x: Math.cos(pitch) * Math.sin(yaw),
        y: Math.sin(pitch),
        z: -Math.cos(pitch) * Math.cos(yaw),
      });
      const taps = new Float32Array(stride);
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < stride; i++) taps[i] += filters[p[j] * stride + i] * p[j + 4];
      return taps;
    };
    // All 56 measured directions at the lower boundary are preserved.
    for (let i = 0; i < 56; i++) {
      const measurement = filters.subarray(stride * i, stride * (i + 1));
      const row = resolve(-40, (-360 * i) / 56);
      expect(power(row.map((v, j) => v - measurement[j]))).toBeLessThan(1e-11);
      const adjacent = resolve(-40.0001, (-360 * i) / 56);
      expect(Math.abs(row[0] - adjacent[0])).toBeLessThan(0.0001);
    }
    expect(filters.length).toBe((DIRECTIONS + 1) * stride);
    const below = resolve(-90, 0);
    expect(Math.abs(below[0])).toBeLessThan(1e-6);
    expect(power(below.subarray(1, taps + 1))).toBeGreaterThan(0.1);
    expect(power(below.subarray(1, taps + 1))).toBeCloseTo(power(below.subarray(taps + 1)), 5);
    for (let i = -180; i < 180; i += 4) {
      const a = resolve(-89.999, i),
        b = resolve(-89.999, i + 180);
      expect(Math.abs(a[0] - b[0])).toBeLessThan(0.002);
      expect(power(a.slice(1).map((v, j) => v - b[j + 1]))).toBeLessThan(1e-7);
      let last = 0;
      for (let pitch = -90; pitch <= -40; pitch++) {
        const delay = Math.abs(resolve(pitch, i)[0]);
        expect(delay).toBeGreaterThanOrEqual(last - 1e-5);
        last = delay;
      }
    }
  });

  for (const rate of [32000, 44100, 48000, 96000])
    test("subsample delays and ear levels at " + rate + " Hz", () => {
      const { input, controls, left, right, mix } = kernel(rate);
      set(controls, -1);
      input[0] = 1;
      mix(128, 1);
      const difference = ((peak(right) - peak(left)) * 48000) / rate;
      expect(Math.abs(difference - 34)).toBeLessThan(3);
      expect(power(left)).toBeGreaterThan(power(right) * 8);
      expect(power(right)).toBeGreaterThan(0.01);
      const before = left.slice();
      set(controls, 1, 0, 50, 2);
      mix(128, 1);
      expect(right).toEqual(before);
    });

  test("Doppler changes pitch without stretching the measured ear separation", () => {
    for (const radial of [-0.25, 0, 0.25]) {
      const { input, controls, left, right, mix } = kernel();
      set(controls, -1, 0, 64);
      controls[2] = radial;
      input[0] = 1;
      mix(128, 1);
      expect(Math.abs(peak(right) - peak(left) - 34)).toBeLessThan(3);
      expect(Math.abs(peak(left) - (64 / (1 - radial) - 17))).toBeLessThan(7);
    }
  });

  test("a reflection has a distinct direction and travel time, and an evicted slot has no tail", () => {
    const { input, controls, left, right, mix } = kernel();
    set(controls, -1);
    set(controls, 1, STRIDE, 434);
    input[0] = 1;
    mix(128, 1);
    const first = left.slice();
    input.fill(0);
    for (let i = 0; i < 3; i++) mix(128, 0);
    expect(right).toEqual(first);
    set(controls, -1, 0, 562, 2);
    controls[STRIDE] = 0;
    mix(128, 1);
    expect(power(left) + power(right)).toBe(0);
  });

  test("simultaneous independent slots add after filtering, including across ring wrap", () => {
    const { input, controls, left, right, mix } = kernel();
    for (let i = 0; i < 511; i++) mix(128, 0);
    set(controls, -1, 0, 182);
    set(controls, 1, (CAPACITY - 1) * STRIDE * PATHS, 182, CAPACITY);
    input[0] = input[(CAPACITY - 1) * 128] = 1;
    mix(128, 1);
    input.fill(0);
    mix(128, 0);
    expect(power(left)).toBeGreaterThan(1);
    expect(left).toEqual(right);
  });

  test("a full set of direct emitters sums after filtering at 96 kHz", () => {
    const { input, controls, left, right, mix } = kernel(96000);
    set(controls, 0, 0, 68);
    input[0] = 1;
    mix(128, 1);
    const expected = left.slice();
    expect(power(expected)).toBeGreaterThan(0.1);
    for (let i = 0; i < CAPACITY; i++) {
      set(controls, 0, i * PATHS * STRIDE, 68, 2 + i);
      input[i * 128] = 1 / CAPACITY;
    }
    mix(128, 1);
    expect(left).toEqual(right);
    expect(power(left.map((v, i) => v - expected[i]))).toBeLessThan(1e-10);
  });

  test("all five paths have separate filters and staggered onsets in the last inlet", () => {
    const { input, controls, left, right, mix } = kernel();
    const last = (CAPACITY - 1) * STRIDE * PATHS;
    set(controls, -1, last, 50, CAPACITY);
    set(controls, 1, last + STRIDE, 434, CAPACITY);
    set(controls, 0, last + 2 * STRIDE, 818, CAPACITY);
    set(controls, -1, last + 3 * STRIDE, 1202, CAPACITY);
    set(controls, 1, last + 4 * STRIDE, 1586, CAPACITY);
    input[(CAPACITY - 1) * 128] = 1;
    mix(128, 1);
    const first = left.slice();
    input.fill(0);
    for (let i = 0; i < 3; i++) mix(128, 0);
    expect(right).toEqual(first);
    for (let i = 0; i < 3; i++) mix(128, 0);
    expect(power(left)).toBeGreaterThan(0.1);
    expect(left).toEqual(right);
    for (let i = 0; i < 3; i++) mix(128, 0);
    expect(left).toEqual(first);
    for (let i = 0; i < 3; i++) mix(128, 0);
    expect(right).toEqual(first);
  });

  test("a culled reflection fades down for one quantum and leaves no unfiltered tail", () => {
    const { input, controls, left, mix } = kernel();
    input.fill(1, 0, 128);
    set(controls, 0);
    controls[4] = controls[5] = 0;
    set(controls, 0, STRIDE, 50);
    for (let i = 0; i < 4; i++) mix(128, i === 0 ? 1 : 0);
    const before = left[127];
    controls[STRIDE] = 0;
    mix(128, 1);
    expect(before).toBeGreaterThan(0.7);
    expect(left[0]).toBeCloseTo(before * (127 / 128), 5);
    expect(left[63]).toBeCloseTo(before * 0.5, 5);
    expect(left[127]).toBe(0);
    mix(128, 0);
    expect(power(left)).toBe(0);
  });

  test("moving delay alone produces the expected Doppler pitch, with no runaway extrapolation", () => {
    const { input, controls, left, mix } = kernel();
    const pitch = 1000;
    set(controls, 0, 0, 450);
    controls[2] = -0.1;
    const samples: number[] = [];
    for (let j = 0; j < 50; j++) {
      for (let i = 0; i < 128; i++)
        input[i] = Math.sin((2 * Math.PI * pitch * (128 * j + i)) / 48000);
      mix(128, Number(j === 0));
      samples.push(...left);
    }
    const frequency = (start: number, end: number) => {
      const zeros: number[] = [];
      for (let i = start; i < end; i++) if (samples[i - 1] < 0 && samples[i] >= 0) zeros.push(i);
      return (48000 * (zeros.length - 1)) / (zeros.at(-1)! - zeros[0]);
    };
    expect(Math.abs(frequency(650, 2350) - 1100)).toBeLessThan(2);
    expect(Math.abs(frequency(2900, 6300) - 1000)).toBeLessThan(1);
  });

  test("a long propagation delay cannot round away the motion of one ear", () => {
    const { input, controls, left, right, mix } = kernel();
    const other = PATHS * STRIDE;
    // The signals are opposites. Their delays differ by an integer number
    // of periods, so they should null at both ears throughout a turn.
    set(controls, 0, 0, 128, 1);
    set(controls, 0, other, 28000, 2);
    for (let i = 0; i < 128; i++) {
      input[i] = Math.sin((2 * Math.PI * (i % 32)) / 32);
      input[i + 128] = -input[i];
    }
    let audible = 0,
      error = 0;
    for (let block = 0; block < 890; block++) {
      const update = block % 8 === 0;
      if (update) {
        const angle = 1.47 * Math.sin(block * 0.009);
        const point = { x: Math.sin(angle), y: 0, z: -Math.cos(angle) };
        weights(controls, 8, point);
        weights(controls, other + 8, point);
      }
      mix(128, Number(update));
      if (block < 195) audible += power(left) + power(right);
      if (block > 225) error += power(left) + power(right);
    }
    expect(audible).toBeGreaterThan(500);
    expect(error).toBeLessThan(1e-7);
  });

  test("the pitch of a sweeping source follows the turn between display frames", () => {
    // A complex sinusoid exposes instantaneous frequency independently
    // of attenuation. Same constant radius and angular speed in both runs.
    const render = (block: number, fps: number) => {
      const cosine = kernel(),
        sine = kernel();
      const real = new Float32Array(48000),
        imaginary = new Float32Array(48000);
      let next = 0;
      for (let at = 0; at < real.length; at += block) {
        const update = at >= next;
        if (update) {
          const angle = Math.PI * 1.56 * (at / 48000 - 0.5);
          for (const { controls } of [cosine, sine]) {
            set(controls, 0, 0, 384);
            weights(controls, 8, { x: Math.sin(angle), y: 0, z: -Math.cos(angle) });
          }
          next += 48000 / fps;
        }
        for (let j = 0; j < block; j++) {
          const phase = (2 * Math.PI * (at + j)) / 40;
          cosine.input[j] = Math.cos(phase);
          sine.input[j] = Math.sin(phase);
        }
        cosine.mix(block, Number(update));
        sine.mix(block, Number(update));
        real.set(cosine.left.subarray(0, block), at);
        imaginary.set(sine.left.subarray(0, block), at);
      }
      return real.map((x, i) => {
        if (!i) return 0;
        const y = imaginary[i],
          a = real[i - 1],
          b = imaginary[i - 1];
        return (Math.atan2(y * a - x * b, x * a + y * b) * 48000) / (2 * Math.PI);
      });
    };
    const reference = render(16, 3000);
    for (const fps of [30, 60]) {
      const actual = render(128, fps);
      let error = 0;
      for (let i = 12000; i < 36000; i++) error += (actual[i] - reference[i]) ** 2;
      expect(Math.sqrt(error / 24000)).toBeLessThan(2);
    }
  });

  test("front/back and overhead pinna cues survive interpolation, even at equal distances", () => {
    const { input, controls, left, mix } = kernel();
    input[0] = 1;
    const view = (y: number, z: number, id: number) => {
      set(controls, 0, 0, 12, id);
      weights(controls, 8, { x: 0, y, z });
      mix(128, 1);
      return left.slice();
    };
    const front = view(0, -1, 1),
      back = view(0, 1, 2),
      above = view(1, 0, 3);
    expect(power(front.map((v, i) => v - back[i]))).toBeGreaterThan(0.1);
    expect(power(front.map((v, i) => v - above[i]))).toBeGreaterThan(0.1);
  });
});

describe("the scene at the two ears", () => {
  test("either leg of a return can be blocked without shading the direct path and vice versa", () => {
    const state = newRun("arcade", false, STOCK);
    for (const u of state.police) u.active = false;
    const { body } = launch(state, "sedan", state.car, {
      along: 0,
      across: 0,
      up: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
    });
    body.turn.identity();
    const room = new Acoustics();
    const camera = { position: new Vector3(-24, 2.4, 0), quaternion: new Quaternion() };
    const source = new Motion(),
      direct = new Ray(),
      road = new Ray();
    source.move(new Vector3(24, 2.4, 0), 0);
    const hear = (x: number, y: number, z = 0, speed = 0) => {
      body.p.set(x, y, z);
      body.v.set(0, 0, speed);
      room.begin(state, camera, 1 / 60, "Chase");
      room.paths(source, { level: 1, radius: 50, bounce: true }, direct, road, new Ray());
    };
    for (const x of [-12, 12]) {
      hear(x, 1.2);
      expect(direct.cutoff).toBeGreaterThan(10000);
      expect(road.cutoff).toBe(1150);
      hear(x, 2.4);
      expect(direct.cutoff).toBe(1150);
      expect(road.cutoff).toBeGreaterThan(5000);
    }
    // The source-side crossing precedes the bounce by 35 ms and precedes
    // arrival at the listener by 105 ms. Using only the first interval misses it.
    hear(12, 1.2, 6.33, 60);
    expect(road.cutoff).toBe(1150);
    hear(12, 1.2, 6.33, 0);
    expect(road.cutoff).toBeGreaterThan(5000);
    // A car grazing only the reflected wave swaps ears as the camera turns.
    for (const sign of [1, -1]) {
      camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), (sign * Math.PI) / 2);
      hear(-12, 1.2, body.half.z);
      expect(direct.shadedEar).toBe(0);
      expect(road.shadedEar).toBe(-sign);
    }
  });

  test("a patrol crossing the sound path occludes at wave passage, respecting slow motion", () => {
    const r = newRun();
    const room = new Acoustics();
    const eye = { position: new Vector3(-24, 1, 0), quaternion: new Quaternion() };
    const source = new Motion();
    source.move(new Vector3(24, 1, 0), 0, true);
    const ray = new Ray();
    for (const p of r.police) p.active = false;
    const car = r.police[0];
    Object.assign(car, { x: 0, speed: 60, active: true });
    function listen(s: number, pace = 1) {
      car.s = s;
      room.begin(r, eye, 1 / 60, "Chase", 1, pace);
      room.paths(source, { level: 1, radius: 48 }, ray, new Ray(), new Ray());
      return ray.cutoff;
    }
    // The car has moved 4.2 m since the wave crossed the lane.
    expect(listen(4.2)).toBe(1150);
    expect(listen(4.2, 0.25)).toBeGreaterThan(10000);
    expect(listen(0)).toBeGreaterThan(10000);
    expect(listen(0, 0.25)).toBe(1150);
  });

  test("a tumbling shell rotates during propagation, and its own origin stays audible", () => {
    const r = newRun("arcade", false, STOCK);
    for (const u of r.police) u.active = false;
    const { body } = launch(r, "sedan", r.car, {
      along: 0,
      across: 0,
      up: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
    });
    body.turn.identity();
    body.p.set(0, 1, 0);
    body.spin.set(Math.PI * 4, 0, 0);
    const screens = new Screens();
    const ear = new Vector3(-SOUND_SPEED / 8, 2.45, 0);
    const sound = new Vector3(-ear.x, ear.y, 0);
    screens.begin(r, ear, 1);
    expect(screens.shade(ear, sound, 0)).toBe(0);
    expect(screens.shade(ear, sound, 0.25)).toBe(1);
    expect(screens.shade(ear, body.p, 0.125)).toBe(0);
  });

  test("partial shadows interpolate each ear without a click as a door edge passes", () => {
    const screens = new Screens();
    const r = newRun();
    for (const car of r.police) car.active = false;
    Object.assign(r.police[0], { active: true, x: 0, s: 0, speed: 0 });
    const ear = new Vector3(0, 1, 6);
    const source = new Vector3(0, 1, -6);
    screens.begin(r, ear, 1);
    const edge = (x: number) => {
      ear.x = source.x = x;
      return screens.shade(ear, source, 12 / SOUND_SPEED);
    };
    expect(edge(0.95)).toBe(1);
    expect(edge(0.975)).toBeCloseTo(0.5, 5);
    expect(edge(1)).toBe(0);
    const d = new Ray();
    d.gain = 1;
    d.cutoff = 15300;
    d.distance = 5;
    d.local.set(0, 0, -1);
    d.screen(0.5, 0.2);
    const data = new Float32Array(STRIDE);
    d.write(data, 0, 1, 0, 48000, 1);
    expect(data[4]).toBeCloseTo(0.71, 5);
    expect(data[5]).toBeCloseTo(0.884, 5);
    expect(data[3]).toBeGreaterThan(data[16]);
    expect(d.monoGain).toBeCloseTo((data[4] + data[5]) / 2, 5);
  });
  test("independent cross-plane banks combine to four evenly spaced firings per revolution", () => {
    const a = bankWave(-1),
      b = bankWave(1);
    expect(Math.hypot(a.real[3], a.imag[3])).toBeGreaterThan(2);
    for (let k = 1; k < a.real.length; k++) {
      const full = Math.hypot(a.real[k] + b.real[k], a.imag[k] + b.imag[k]);
      // Two turns per cycle. The two sides reinforce the 8th harmonic
      // and its multiples, and cancel the intervening half orders.
      if (k % 8 === 0) expect(full).toBeGreaterThan(0.35);
      else expect(full).toBeLessThan(1e-5);
    }
  });

  test("the outlet shades the high end behind it, and the road mirrors its angle", () => {
    const room = new Acoustics(),
      source = new Motion(),
      d = new Ray(),
      road = new Ray();
    const send = { level: 1, radius: 10, axis: new Vector3(0, 1, 0), bounce: true };
    source.move(new Vector3(0, 1, 0), 0, true);
    room.begin(
      newRun(),
      { position: new Vector3(0, 3, 0), quaternion: new Quaternion() },
      0,
      "Chase",
    );
    room.paths(source, send, d, road, new Ray());
    const direct = d.gain,
      echo = road.gain;
    expect(d.cutoff).toBeGreaterThan(15000);
    expect(road.cutoff).toBeLessThan(1700);
    send.axis.negate();
    room.paths(source, send, d, road, new Ray());
    expect(d.gain).toBeLessThan(direct);
    expect(d.gain).toBeGreaterThan(direct * 0.6);
    expect(road.gain).toBeGreaterThan(echo);
    expect(d.cutoff).toBeLessThan(1700);
    expect(road.cutoff).toBeGreaterThan(5000);
  });

  test("a grazing wreck filters just the obscured ear, which swaps as the head turns", () => {
    const state = newRun("arcade", false, STOCK);
    const { body } = launch(state, "sedan", state.car, {
      along: 0,
      across: 0,
      up: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
    });
    body.p.set(0, 1, 0);
    body.turn.identity();
    const scene = new Acoustics(),
      source = new Motion(),
      d = new Ray();
    const camera = { position: new Vector3(0.91, 1, 4), quaternion: new Quaternion() };
    const { input, controls, left, right, mix } = kernel();
    input[0] = 1;
    function hear(id: number) {
      scene.begin(state, camera, 1 / 60, "Chase");
      source.move(new Vector3(0.91, 1, -4), 0, true);
      scene.paths(source, { level: 1, radius: 10 }, d, new Ray(), new Ray());
      d.delay = 50 / 48000;
      d.write(controls, 0, id, 0, 48000, 1);
      mix(128, 1);
    }
    hear(1);
    expect(d.shadedEar).toBe(-1);
    expect(controls[3]).toBeGreaterThan(controls[16]);
    expect(power(right)).toBeGreaterThan(8 * power(left));
    camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    hear(2);
    expect(d.shadedEar).toBe(1);
    expect(controls[16]).toBeGreaterThan(controls[3]);
    expect(power(left)).toBeGreaterThan(8 * power(right));
    camera.position.y = 4;
    hear(3);
    expect(d.shadedEar).toBe(0);
    expect(controls[3]).toBe(controls[16]);
  });

  test("radome specular rays obey equal angles, reciprocity, curvature loss and shadow", () => {
    const eye = new Vector3(10.45, 0.1, 0);
    const src = new Vector3(21, 12, 34);
    const centre = new Vector3(),
      point = new Vector3(),
      normal = new Vector3();
    const gain = sphereImage(eye, src, centre, 10, point, normal);
    const a = point.clone().sub(eye).normalize().reflect(normal);
    const b = src.clone().sub(point).normalize();
    expect(a.distanceTo(b)).toBeLessThan(0.001);
    expect(point.length()).toBeCloseTo(10, 7);
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThan(1);
    const first = point.clone();
    expect(sphereImage(src, eye, centre, 10, point, normal)).toBeCloseTo(gain, 4);
    expect(first.distanceTo(point)).toBeLessThan(0.001);
    expect(sphereImage(eye, new Vector3(-60, 0, 1), centre, 10, point, normal)).toBe(0);
    expect(sphereImage(eye, new Vector3(2, 0, 0), centre, 10, point, normal)).toBe(0);
    expect(
      sphereImage(new Vector3(20, 0, 0), new Vector3(20, 0, 0), centre, 10, point, normal),
    ).toBeCloseTo(0.5);
  });

  test("a tumbling wreck acts as an oriented screen, never muffling its own emission", () => {
    const state = newRun("arcade", false, STOCK);
    const { body } = launch(state, "sedan", state.car, {
      along: 0,
      across: 0,
      up: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
    });
    body.p.set(0, 1, 0);
    const room = new Acoustics(),
      source = new Motion(),
      d = new Ray();
    const camera = { position: new Vector3(-5, 2.5, 0), quaternion: new Quaternion() };
    function listen(p: Vector3) {
      room.begin(state, camera, 0.016, "Chase");
      source.move(p, 0, true);
      room.paths(source, { level: 1, radius: 10 }, d, new Ray(), new Ray());
      return d.cutoff;
    }
    const other = new Vector3(5, 2.5, 0);
    expect(listen(other)).toBeGreaterThan(10000);
    body.turn.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    expect(listen(other)).toBe(1150);
    expect(listen(body.p)).toBeGreaterThan(10000);
  });
  test("retarded position and slope include both velocities, without a derivative across a cut", () => {
    const distance = new Vector3(34.3, 0, 0),
      car = new Vector3(-46, 0, 0);
    expect(flight(distance, car)).toBeCloseTo(34.3 / (SOUND_SPEED - 46), 8);
    expect(slope(distance.normalize(), car, car)).toBeCloseTo(0);
    expect(slope(distance, car, new Vector3(24, 0, 0))).toBeCloseTo(-70 / 297);
    const motion = new Motion();
    motion.move(car, 0);
    motion.move(new Vector3(-45, 0, 0), 0.02);
    expect(motion.velocity.x).toBeGreaterThan(25);
    expect(motion.move(distance, 0.02)).toBe(true);
    expect(motion.velocity.length()).toBe(0);
  });

  test("turning the camera reverses left and right, the road and a gate return from opposite elevations", () => {
    const r = newRun();
    const camera = { position: path(0, 0, 2), quaternion: new Quaternion() };
    const room = new Acoustics(),
      source = new Motion(),
      direct = new Ray(),
      road = new Ray(),
      image = new Ray();
    const send = { level: 1, radius: 10, bounce: true };
    function hear(s: number, view: string) {
      r.car.s = s;
      path(s, 0, 2, camera.position);
      source.move(path(s, -5, 1), 0, true);
      room.begin(r, camera, 0.016, view);
      room.paths(source, send, direct, road, image);
    }
    hear(0, "Chase");
    expect(direct.local.x).toBeLessThan(0);
    expect(road.gain).toBeGreaterThan(0);
    expect(road.delay).toBeGreaterThan(direct.delay);
    expect(road.local.y).toBeLessThan(0);
    expect(image.gain).toBe(0);
    const before = room.cut;
    camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    hear(0, "Rear");
    expect(room.cut).toBeGreaterThan(before);
    expect(direct.local.x).toBeGreaterThan(0);
    hear(640, "Chase");
    expect(image.local.y).toBeGreaterThan(0);
    expect(image.surface).toBe(1);
    expect(road.gain).toBeGreaterThan(0);
    expect(road.local.y).toBeLessThan(0);
    expect(image.delay).toBeGreaterThan(road.delay);
  });

  test("yard containers filter sound through the box and leave a clear path over it", () => {
    const r = newRun();
    r.car.s = 1450;
    const room = new Acoustics(),
      source = new Motion(),
      d = new Ray(),
      i = new Ray();
    const listen = (height: number) => {
      room.begin(r, { position: path(1450, 6, height), quaternion: new Quaternion() }, 0, "Chase");
      source.move(path(1450, 15, height), 0, true);
      room.paths(source, { level: 1, radius: 10 }, d, i, new Ray());
    };
    listen(1);
    expect(d.cutoff).toBe(1150);
    const blocked = d.gain;
    listen(4);
    expect(d.cutoff).toBeGreaterThan(10000);
    expect(d.gain).toBeGreaterThan(2 * blocked);
  });
});
