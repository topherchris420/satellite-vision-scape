// Renders the Mustang studio (/mustang) in headless Chromium and prints how long the
// path tracer took. With no GPU in the machine, Chromium's WebGPU runs on SwiftShader,
// a software Vulkan, so the times say how the code behaves, not how fast a real GPU is.
//
//   node scripts/capture-mustang-studio.mjs [--url http://127.0.0.1:5173/mustang]
//        [--out dir] [--w 960] [--h 540] [--spp 64] [--only noon,studio] [--paint oxford]
//
// CHROME_PATH points it at a Chromium build other than Playwright's.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
const URL_BASE = args.url ?? "http://127.0.0.1:5173/mustang";
const OUT = args.out ?? "shots/mustang-studio";
const W = +(args.w ?? 960);
const H = +(args.h ?? 540);
const SPP = +(args.spp ?? 64);
const SHOTS = [
  { name: "studio-noon", light: "noon", paint: args.paint ?? "oxford" },
  { name: "studio-golden-hour", light: "golden", paint: args.paint ?? "oxford" },
  { name: "studio-dusk-lamps", light: "dusk", paint: args.paint ?? "oxford" },
  { name: "studio-softboxes-black", light: "studio", paint: "black" },
  {
    name: "studio-softboxes-red-metallic",
    light: "studio",
    paint: "red",
    camera: { yaw: 1.9, pitch: 0.12, distance: 5.6 },
  },
];
const ONLY = args.only ? new Set(args.only.split(",")) : null;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: [
    "--no-sandbox",
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan,WebGPU",
    "--use-vulkan=swiftshader",
    "--use-webgpu-adapter=swiftshader",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ],
});
const results = [];
const errors = [];
for (const shot of SHOTS) {
  if (ONLY && !ONLY.has(shot.light) && !ONLY.has(shot.name)) continue;
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  const url = new URL(URL_BASE);
  url.searchParams.set("light", shot.light);
  url.searchParams.set("paint", shot.paint);
  url.searchParams.set("spp", String(SPP));
  url.searchParams.set("hdr", "0");
  url.searchParams.set("ui", "0");
  // Many samples a frame: the filter and tone map then run once for every batch, not every sample.
  url.searchParams.set("batch", String(Math.min(16, SPP)));
  const t0 = Date.now();
  await page.goto(url.href, { waitUntil: "load", timeout: 300000 });
  await page.waitForFunction(() => window.__mustangStudio, null, { timeout: 300000 });
  const engine = await page.evaluate(() => window.__mustangStudio.engine);
  if (shot.camera) {
    await page.evaluate((c) => window.__mustangStudio.setCamera(c), shot.camera);
  }
  if (engine === "photon") {
    await page.waitForFunction(() => window.__mustangStudio.converged(), null, {
      timeout: 3_600_000,
      polling: 1000,
    });
  } else {
    await page.waitForTimeout(15000);
  }
  // Let the GPU finish (the sample count is the CPU's) and the last frame reach the screen.
  await page.evaluate(() => window.__mustangStudio.idle?.());
  await page.waitForTimeout(1500);
  const stats = await page.evaluate(() => window.__mustangStudio.stats());
  const file = join(OUT, `${shot.name}.png`);
  await page.screenshot({ path: file, timeout: 300000 });
  const seconds = (Date.now() - t0) / 1000;
  results.push({ shot: shot.name, engine, seconds, ...stats });
  console.log(
    `${shot.name}: ${engine}, ${stats?.samples ?? 0} samples at ${stats?.width}x${stats?.height}, ` +
      `${stats?.sampleMs?.toFixed(1) ?? "?"} ms GPU a sample, ${stats?.postMs?.toFixed(1) ?? "?"} ms filter and tone map, ` +
      `${seconds.toFixed(0)} s in all (${stats?.adapter ?? "no adapter"})`,
  );
  await page.close();
}
writeFileSync(join(OUT, "timings.json"), JSON.stringify(results, null, 2));
if (errors.length) console.log("Page errors:\n" + [...new Set(errors)].slice(0, 15).join("\n"));
await browser.close();
