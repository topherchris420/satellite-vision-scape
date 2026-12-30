// Render the actual Options drive-by at audio-clock times via a local Vite dev server.
// An optional second argument writes a 48 kHz, 16-bit headphone WAV.
import { strict as assert } from "node:assert";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.argv[2] ?? "http://localhost:5173";
const file = process.argv[3];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(new URL("/assets/joyride/CREDITS.md", origin).href);
  const result = await page.evaluate(async (save) => {
    const { driveBy, CHECK_SECONDS } = await import("/src/game/joyride/sound/check.ts");
    const { Soundstage } = await import("/src/game/joyride/sound/mixer.ts");
    const { noiseBuffer, gameOutput } = await import("/src/game/audio/GameAudio.ts");
    const rate = 48000,
      frames = CHECK_SECONDS * rate;
    const ctx = new OfflineAudioContext(2, frames, rate);
    const stage = new Soundstage(ctx, gameOutput(ctx).master);
    try {
      await stage.prepare();
      const step = driveBy(stage, noiseBuffer(ctx));
      step(0);
      const stride = 128 * 6;
      let pause = ctx.suspend(stride / rate);
      const done = ctx.startRendering();
      for (let i = stride; i < frames; i += stride) {
        await pause;
        step(ctx.currentTime);
        if (i + stride < frames) pause = ctx.suspend((i + stride) / rate);
        await ctx.resume();
      }
      const out = await done;
      const l = out.getChannelData(0),
        r = out.getChannelData(1);
      const level = (from, to) => {
        let a = 0,
          b = 0;
        for (let i = from * rate; i < to * rate; i++) {
          a += l[i] * l[i];
          b += r[i] * r[i];
        }
        return 10 * Math.log10(a / b);
      };
      let peak = 0,
        sum = 0;
      const samples = new Int16Array(frames * 2);
      for (let i = 0; i < frames; i++) {
        peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
        sum += l[i] * l[i] + r[i] * r[i];
        samples[i * 2] = Math.round(l[i] * 32767);
        samples[i * 2 + 1] = Math.round(r[i] * 32767);
      }
      const data = new Uint8Array(samples.buffer);
      const bytes = [];
      if (save)
        for (let i = 0; i < data.length; i += 24576)
          bytes.push(btoa(String.fromCharCode(...data.subarray(i, i + 24576))));
      return {
        renderer: stage.renderer,
        rate,
        frames,
        engine: level(1.88, 2.12),
        siren: level(4.75, 5.05),
        overhead: level(8, 8.2),
        crash: level(9.875, 10.125),
        peak,
        rms: Math.sqrt(sum / (2 * frames)),
        body: bytes.join(""),
      };
    } finally {
      stage.dispose();
    }
  }, Boolean(file));
  const { body, ...report } = result;
  console.log(report);
  assert.deepEqual(errors, []);
  assert.equal(result.renderer, "KEMAR");
  assert(result.engine > 0.7 && result.siren < -1);
  assert(Math.abs(result.overhead) < 0.8 && result.crash < -0.25);
  assert(result.rms > 0.02 && result.peak < 1);
  if (file) {
    const audio = Buffer.from(body, "base64");
    assert.equal(audio.byteLength, 4 * result.frames);
    const h = Buffer.alloc(44);
    h.write("RIFF");
    h.writeUInt32LE(audio.length + 36, 4);
    h.write("WAVEfmt ", 8);
    h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20);
    h.writeUInt16LE(2, 22);
    h.writeUInt32LE(result.rate, 24);
    h.writeUInt32LE(4 * result.rate, 28);
    h.writeUInt16LE(4, 32);
    h.writeUInt16LE(16, 34);
    h.write("data", 36);
    h.writeUInt32LE(audio.length, 40);
    await writeFile(file, Buffer.concat([h, audio]));
  }
} finally {
  await browser.close();
}
