// Run against a local Vite dev server, e.g. node scripts/verify-joyride-audio.mjs http://localhost:5173
// This uses the actual AudioWorklet, including browser downmixing and channel routing.
import { strict as assert } from "node:assert";
import { chromium } from "playwright";

const origin = process.argv[2] ?? "http://localhost:5173";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(new URL("/assets/joyride/CREDITS.md", origin).href);
  const results = await page.evaluate(async () => {
    const { measuredNode, weights, CAPACITY, STRIDE, PATHS } =
      await import("/src/game/joyride/sound/hrtf.ts");
    const { airIndex } = await import("/src/game/joyride/sound/air.ts");
    const results = [];
    for (const rate of [44100, 48000, 96000]) {
      const ctx = new OfflineAudioContext(2, 10240, rate);
      const node = await measuredNode(ctx, new AbortController().signal);
      if (!node) throw Error("AudioWorklet unavailable. Use localhost or HTTPS.");
      const packet = new Float32Array(CAPACITY * PATHS * STRIDE);
      // Left and right, then directly below with zero, dry and humid
      // air loss. Keep delay and gain fixed to isolate each filter.
      for (const side of [0, 1, 2, 3, 4]) {
        const input = ctx.createBuffer(1, ctx.length, rate);
        input.getChannelData(0)[side * 2048] = 1;
        const feed = ctx.createBufferSource();
        feed.buffer = input;
        const slot = [0, CAPACITY - 1, 1, 2, 3][side];
        feed.connect(node, 0, slot);
        feed.start();
        const at = slot * PATHS * STRIDE;
        packet.set([slot + 1, 96, 0, 0, 1, 1, 1, 0], at);
        weights(packet, at + 8, { x: [-1, 1][side] ?? 0, y: side >= 2 ? -1 : 0, z: 0 });
        if (side > 2) packet[at + 19] = airIndex(100, side === 3);
      }
      node.connect(ctx.destination);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Processor timeout")), 4000);
        node.port.onmessage = () => {
          clearTimeout(timer);
          resolve();
        };
        node.onprocessorerror = () => reject(Error("Processor construction failed"));
        node.port.postMessage(packet);
      });
      const out = await ctx.startRendering();
      const ears = [0, 1].map((ear) => {
        const samples = out.getChannelData(ear);
        return [0, 1, 2, 3, 4].map((i) => {
          const a = samples.subarray(i * 2048, (i + 1) * 2048);
          let re = 0,
            im = 0;
          for (let j = 0; j < a.length; j++) {
            const phase = (j * 2 * Math.PI * 8000) / rate;
            re += a[j] * Math.cos(phase);
            im += a[j] * Math.sin(phase);
          }
          return {
            peak: a.indexOf(Math.max(...a)),
            energy: a.reduce((s, v) => s + v * v, 0),
            high: 20 * Math.log10(Math.hypot(re, im)),
          };
        });
      });
      results.push({ rate, ears });
    }
    return results;
  });
  for (const {
    rate,
    ears: [l, r],
  } of results) {
    assert(l[0].energy > 10 * r[0].energy && r[1].energy > 10 * l[1].energy);
    assert(Math.abs(((r[0].peak - l[0].peak) * 48000) / rate - 34) < 2);
    assert.deepEqual(l[0], r[1]);
    assert.deepEqual(l[1], r[0]);
    assert(l[2].energy > 0.1);
    assert.deepEqual(l.slice(2), r.slice(2));
    const dry = l[2].high - l[3].high;
    const humid = l[2].high - l[4].high;
    assert(Math.abs(dry - 19.19) < 0.12 && Math.abs(humid - 6.64) < 0.12);
    console.log(rate + " Hz, 100 m air loss at 8 kHz", { dry, humid });
    console.log(
      rate +
        " Hz. Near peak at " +
        l[0].peak +
        " samples, far peak at " +
        r[0].peak +
        ". The source below is centred.",
    );
  }
  const shower = await page.evaluate(async () => {
    const { prepareRain, rainOnCar } = await import("/src/game/joyride/sound/rain.ts");
    const { Soundstage } = await import("/src/game/joyride/sound/mixer.ts");
    const { newRun } = await import("/src/game/joyride/simulation.ts");
    const { cockpitEye } = await import("/src/game/joyride/mounted.ts");
    const { path } = await import("/src/game/joyride/course.ts");
    const ctx = new OfflineAudioContext(2, 48000, 48000);
    const stage = new Soundstage(ctx, ctx.destination);
    try {
      prepareRain();
      const render = rainOnCar();
      const r = newRun();
      r.car.speed = 42;
      const car = { position: path(0), quaternion: { x: 0, y: 1, z: 0, w: 0 } };
      const camera = {
        position: cockpitEye.clone().applyQuaternion(car.quaternion),
        quaternion: { x: 0, y: 0, z: 0, w: 1 },
      };
      await stage.prepare();
      stage.begin(r, camera, 1 / 60, "Cockpit", 1, car);
      // A worker prepares these samples. No waveform generation on the
      // first game frame in a browser that supports background workers.
      ctx.createBuffer = () => {
        throw Error("Rain worker failed");
      };
      render(stage, r, car, 0, 1);
      if (stage.count) throw Error("Rain on a dry course");
      for (let i = 0; i < 400 && !stage.count; i++) {
        render(stage, r, car, 0.84, 1);
        if (!stage.count) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      stage.end();
      const signal = await ctx.startRendering();
      const l = signal.getChannelData(0),
        rch = signal.getChannelData(1);
      let a = 0,
        b = 0,
        product = 0;
      for (let i = 0; i < l.length; i++) {
        a += l[i] * l[i];
        b += rch[i] * rch[i];
        product += l[i] * rch[i];
      }
      return {
        sources: stage.count,
        renderer: stage.renderer,
        energy: [a, b],
        correlation: product / Math.sqrt(a * b),
      };
    } finally {
      stage.dispose();
    }
  });
  assert.equal(shower.renderer, "KEMAR");
  assert.equal(shower.sources, 3);
  assert(shower.energy.every((n) => n > 0.01));
  assert(Math.abs(shower.correlation) < 0.9);
  console.log("Three independent wet cockpit sources, silent when dry.");
  const probe = async () =>
    page.evaluate(async () => {
      const { Soundstage } = await import("/src/game/joyride/sound/mixer.ts");
      // Use the module the mixer actually imported. After a Vite update
      // its URL can have a timestamp, and a second URL has its own state.
      const profile = "/src/game/joyride/sound/profile.ts";
      const url = performance
        .getEntriesByType("resource")
        .find((e) => new URL(e.name).pathname === profile);
      const { PROFILE_BYTES, readEarProfile, selectEarProfile } = await import(
        url?.name ?? profile
      );
      const { newRun } = await import("/src/game/joyride/simulation.ts");
      const { path } = await import("/src/game/joyride/course.ts");
      const ctx = new AudioContext();
      await ctx.resume();
      const bus = ctx.createGain(),
        mute = ctx.createGain();
      mute.gain.value = 0;
      const splitter = ctx.createChannelSplitter(2);
      bus.connect(splitter);
      const meters = [0, 1].map((i) => {
        const meter = ctx.createAnalyser();
        splitter.connect(meter, i);
        meter.connect(mute);
        return meter;
      });
      mute.connect(ctx.destination);
      const stage = new Soundstage(ctx, bus);
      const r = newRun();
      const origin = path(0, 0, 1);
      const camera = { position: origin, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
      const make = (v) => {
        const tone = v.keep(ctx.createOscillator());
        tone.frequency.value = 4000;
        tone.connect(v.input);
        tone.start();
        return () => {};
      };
      const readMeters = () =>
        meters.map((m) => {
          const a = new Float32Array(m.fftSize);
          m.getFloatTimeDomainData(a);
          return a.reduce((s, v) => s + v * v, 0);
        });
      async function sample(mode, flip = false) {
        stage.configure(mode, 1);
        camera.quaternion = flip ? { x: 0, y: 1, z: 0, w: 0 } : { x: 0, y: 0, z: 0, w: 1 };
        let stable = 0;
        for (let i = 0; i < 160; i++) {
          stage.begin(r, camera, 0.02, flip ? "Rear" : "Chase");
          stage.loop("driver", path(0, -3, 1), { level: 0.2, radius: 10 }, make, null);
          stage.end();
          await new Promise((resolve) => setTimeout(resolve, 25));
          // The browser loads HRTF data asynchronously. Check the output
          // *during* that cold start as well as once the table is ready.
          if (mode === "native" && i >= 8) {
            const [left, right] = readMeters();
            if (right < 0.01 || right < left * 2)
              throw Error("Lost direction loading HRTF: " + JSON.stringify({ i, left, right }));
          }
          if (stage.renderer !== "Stereo" || mode === "speakers") stable++;
          else stable = 0;
          if (stable >= 16) break;
        }
        return { renderer: stage.renderer, powers: readMeters() };
      }
      const report = [];
      try {
        await stage.prepare();
        for (const [mode, flip] of [
          ["measured", false],
          ["measured", true],
          ["speakers", false],
          ["native", true],
          ["measured", false],
        ])
          report.push(await sample(mode, flip));
        // A synthetic right-heavy profile is deliberately unmistakable with
        // the test oscillator on the left. No personal measurements required.
        const data = new ArrayBuffer(PROFILE_BYTES);
        const meta = new DataView(data);
        meta.setUint32(0, 0x4a485232);
        meta.setFloat32(4, 1.4, true);
        meta.setFloat32(8, 0.086, true);
        const coefficients = new Int16Array(data, 12);
        for (let k = 0; k < coefficients.length; k += 257) {
          coefficients[k + 1] = 1800;
          coefficients[k + 129] = 7000;
        }
        selectEarProfile(readEarProfile(data));
        await stage.prepare();
        report.push(await sample("measured"));
        selectEarProfile();
        await stage.prepare();
        report.push(await sample("measured"));
        stage.reset();
        if (stage.count) throw Error("Leaked source");
      } finally {
        selectEarProfile();
        stage.dispose();
        await ctx.close();
      }
      return report;
    });
  for (const allow of [true, false]) {
    if (!allow) await page.route("**/kemar.bin", (r) => r.abort());
    const report = await probe();
    const measured = allow ? "KEMAR" : "Browser HRTF";
    assert.deepEqual(
      report.map((row) => row.renderer),
      [measured, measured, "Stereo", "Browser HRTF", measured, "Personal HRTF", measured],
    );
    for (const [i, { powers }] of report.entries()) {
      const near = i % 2;
      assert(powers[near] > 0.01 && powers[near] > powers[1 - near] * 2, JSON.stringify(report));
    }
    console.log("Live positions, reversal and profile changes passed with " + measured + ".");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
