// Exercise the live game and decode its saved replay in Chromium.
// Run against the preview server. Set SOFTWARE=1 for headless Linux.
import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { joyrideBrowser } from "./joyride-browser.mjs";

const origin = process.argv[2] ?? "http://127.0.0.1:3000";
const software = process.env.SOFTWARE === "1";
const webgpu = process.env.WEBGPU === "1";
const browser = await joyrideBrowser(software, webgpu);
try {
  const page = await browser.newPage({ viewport: { width: 741, height: 415 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(software ? 240000 : 90000);
  await page.addInitScript((webgpu) => {
    const settings = { event: "rush", dry: true, sound: true, music: false, webgpu };
    localStorage.setItem("pine-gap.joyride.settings.v1", JSON.stringify(settings));
  }, webgpu);
  await page.goto(new URL("/joyride", origin).href);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const start = button("Start Dome Rush");
  await start.waitFor();
  await page.keyboard.press("f");
  await start.click();
  await page.keyboard.down("w");
  await page.waitForFunction(() => document.querySelector("output")?.value.includes("km/h"));
  await page.keyboard.press("q");
  await page.waitForFunction(() =>
    /[1-9]\d* (?:crash|takedown)/i.test(document.querySelector("output")?.value),
  );
  await page.keyboard.up("w");
  await page.keyboard.press("Escape");
  const report = await page.locator(".joy-fps").innerText();
  assert.match(report, /KEMAR/);
  if (webgpu) assert.match(report, /WebGPU \+ WebGL 2/);
  const state = () =>
    page.evaluate(() =>
      JSON.stringify([document.querySelector("output").value, Object.entries(localStorage)]),
    );
  const before = await state();
  console.log(report);
  await button("Crash replay").click();
  const slider = page.getByRole("slider", { name: "Replay position" });
  await slider.waitFor();
  await page.keyboard.press("ArrowRight");
  await button("Play replay").waitFor();
  await page.keyboard.press("c");
  await button("Camera Follow").waitFor();
  if (!(await button("Playback speed 1 times").count()))
    await button("Playback speed 0.5 times").click();
  await page.keyboard.press("c");
  await button("Camera High angle").waitFor();
  await page.keyboard.press("c");
  await button("Camera Wheel height").waitFor();
  const xray = button("Frame X-ray");
  await page.keyboard.press("x");
  assert.equal(await xray.getAttribute("aria-pressed"), "true");
  // Scrub past contact, including a clip that was paused on its first hit.
  await slider.press("End");
  await page.getByRole("table", { name: "Wheel damage" }).waitFor();
  const photo = page.waitForEvent("download");
  await button("Save photo").click();
  const still = await photo;
  assert.ok((await readFile(await still.path())).length > 10000, "empty replay still");
  const time = await slider.inputValue();
  const duration = Number(await slider.getAttribute("max"));
  const save = button("Save clip");
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1280, 720],
    [741, 415],
  ]) {
    await page.setViewportSize({ width, height });
    const fits = await page.locator(".joy-replay").evaluate((el) =>
      Array.from(el.querySelectorAll("button, input")).every((control) => {
        const r = control.getBoundingClientRect();
        return (
          r.x >= 0 && r.y >= 0 && r.width > 0 && r.right <= innerWidth && r.bottom <= innerHeight
        );
      }),
    );
    assert(fits, "Replay controls should fit " + width + " × " + height);
  }
  await save.click();
  await button("Cancel").waitFor();
  await page.keyboard.press("Escape");
  await save.waitFor();
  assert.equal(await slider.inputValue(), time);
  const download = page.waitForEvent("download", { timeout: software ? 600000 : 120000 });
  await save.click();
  const clip = await Promise.race([
    download,
    page
      .locator(".joy-replay [role=alert]")
      .innerText({ timeout: software ? 600000 : 120000 })
      .then((message) => {
        throw new Error(message);
      }),
  ]);
  assert.match(clip.suggestedFilename(), /Wheel-height-1x\.webm$/);
  await save.waitFor();
  assert.equal(await slider.inputValue(), time);
  const bytes = await readFile(await clip.path());
  const decoded = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "video/webm" }));
    const video = document.createElement("video");
    const loaded = new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = reject;
    });
    video.src = url;
    await loaded;
    const canvas = document.createElement("canvas");
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    const pixels = () => {
      pen.drawImage(video, 0, 0, 32, 18);
      return pen.getImageData(0, 0, 32, 18).data;
    };
    const first = pixels();
    const seek = new Promise((resolve, reject) => {
      video.onseeked = resolve;
      video.onerror = reject;
    });
    video.currentTime = video.duration * 0.8;
    await seek;
    const last = pixels();
    URL.revokeObjectURL(url);
    const ctx = new OfflineAudioContext(2, 48000, 48000);
    const audio = await ctx.decodeAudioData(bytes.buffer);
    const left = audio.getChannelData(0);
    const right = audio.getChannelData(1);
    return {
      w: video.videoWidth,
      h: video.videoHeight,
      picture: video.duration,
      sound: audio.duration,
      movement: first.some((v, i) => Math.abs(v - last[i]) > 32),
      stereo: left.some((v, i) => Math.abs(v - right[i]) > 0.01),
    };
  }, bytes.toString("base64"));
  const seconds = (1 + Math.ceil(30 * duration - 1e-8)) / 30;
  assert.deepEqual([decoded.w, decoded.h], [742, 416]);
  assert(decoded.movement && decoded.stereo);
  assert(Math.abs(decoded.picture - seconds) < 0.04);
  assert(Math.abs(decoded.sound - seconds) < 0.04);
  await button("Exit replay").click();
  await button("Resume").waitFor();
  assert.equal(await state(), before);
  assert.deepEqual(errors, []);
  console.log(clip.suggestedFilename(), decoded, "unchanged race and records");
} finally {
  await browser.close();
}
