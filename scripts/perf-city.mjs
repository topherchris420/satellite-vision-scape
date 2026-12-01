#!/usr/bin/env node
// San Fierro in the browser: how long frames take, how much of that is the main thread, and how
// much is drawn, on the quiet street and the live one, at a desktop and a phone viewport.
//
// It prints the WebGL renderer the browser really used and whether that is software rendering.
// Under software rendering (SwiftShader, llvmpipe) the CPU rasterises every pixel, so frame
// intervals measure this machine's CPU, not any GPU. Main-thread time, draw calls and triangles
// are about the game itself and carry over to other machines far better.
//
// Usage: start a server (`bun run dev --host 127.0.0.1`, or `bun run preview`), then
//   node scripts/perf-city.mjs [baseUrl]
// CITY_GPU=software (the default) forces SwiftShader. CITY_GPU=hardware asks Chromium for the
// machine's GPU; run it on a desktop with a GPU, with CITY_HEADED=1 if headless Chromium falls
// back to software. The renderer line says which one it got either way.
// CITY_BROWSER selects a Chrome binary, SAMPLE_SECONDS the length of each sample (default 12),
// CITY_STREETS (quiet,live) and CITY_VIEWPORTS (desktop,phone) narrow the runs, and
// CITY_PERF_OUT writes the results as JSON.
import { writeFile } from "node:fs/promises";
import { chromium, devices } from "playwright";

const BASE = process.argv.find((a) => a.startsWith("http")) || "http://127.0.0.1:5173";
const SAMPLE = Number(process.env.SAMPLE_SECONDS ?? 12) * 1000;
const GPU = process.env.CITY_GPU ?? "software";
const STREETS = (process.env.CITY_STREETS ?? "quiet,live").split(",");
const VIEWPORTS = (process.env.CITY_VIEWPORTS ?? "desktop,phone").split(",");

const args =
  GPU === "hardware"
    ? ["--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--use-angle=default"]
    : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const browser = await chromium.launch({
  executablePath: process.env.CITY_BROWSER || undefined,
  headless: process.env.CITY_HEADED !== "1",
  args: [...args, "--autoplay-policy=no-user-gesture-required"],
});

/** In the page: count draw calls and triangles, and time the work done inside each frame. */
function instrument() {
  const perf = { calls: 0, triangles: 0, frames: [], work: [], callsPerFrame: [], trianglesPerFrame: [], longTasks: 0 };
  window.__cityPerf = perf;
  const TRIANGLES = 4,
    STRIP = 5,
    FAN = 6;
  const tris = (mode, count, instances = 1) =>
    (mode === TRIANGLES ? count / 3 : mode === STRIP || mode === FAN ? Math.max(0, count - 2) : 0) * instances;
  for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    const wrap = (name, count) => {
      const original = proto[name];
      if (!original) return;
      proto[name] = function (...a) {
        perf.calls++;
        perf.triangles += count(a);
        return original.apply(this, a);
      };
    };
    wrap("drawArrays", (a) => tris(a[0], a[2]));
    wrap("drawElements", (a) => tris(a[0], a[1]));
    wrap("drawRangeElements", (a) => tris(a[0], a[3]));
    wrap("drawArraysInstanced", (a) => tris(a[0], a[2], a[3]));
    wrap("drawElementsInstanced", (a) => tris(a[0], a[1], a[4]));
  }
  // Time spent in this frame's animation callbacks: the game's simulation, the scene update and
  // issuing WebGL commands. It runs on the main thread, whatever does the rasterising.
  const raf = window.requestAnimationFrame.bind(window);
  let frameWork = 0;
  window.requestAnimationFrame = (cb) =>
    raf((t) => {
      const t0 = performance.now();
      try {
        cb(t);
      } finally {
        frameWork += performance.now() - t0;
      }
    });
  const tick = (t) => {
    perf.frames.push(t);
    perf.work.push(frameWork);
    perf.callsPerFrame.push(perf.calls);
    perf.trianglesPerFrame.push(perf.triangles);
    frameWork = perf.calls = perf.triangles = 0;
    raf(tick);
  };
  raf(tick);
  try {
    new PerformanceObserver((list) => (perf.longTasks += list.getEntries().length)).observe({ type: "longtask" });
  } catch {
    // Long tasks are not reported in every browser.
  }
}

async function sample(page) {
  await page.evaluate(() => {
    const p = window.__cityPerf;
    for (const k of ["frames", "work", "callsPerFrame", "trianglesPerFrame"]) p[k].length = 0;
    p.longTasks = 0;
  });
  await page.waitForTimeout(SAMPLE);
  return page.evaluate(() => {
    const p = window.__cityPerf;
    const q = (values, f) => {
      const v = [...values].sort((a, b) => a - b);
      return v.length ? v[Math.min(v.length - 1, Math.floor(f * v.length))] : NaN;
    };
    const gaps = p.frames.slice(1).map((t, i) => t - p.frames[i]);
    const seconds = (p.frames.at(-1) - p.frames[0]) / 1000;
    return {
      fps: (p.frames.length - 1) / seconds,
      frameMs: { median: q(gaps, 0.5), p95: q(gaps, 0.95), max: Math.max(...gaps) },
      mainThreadMs: { median: q(p.work.slice(1), 0.5), p95: q(p.work.slice(1), 0.95) },
      drawCalls: q(p.callsPerFrame.slice(1).filter((c) => c > 0), 0.5),
      triangles: q(p.trianglesPerFrame.slice(1).filter((c) => c > 0), 0.5),
      longTasks: p.longTasks,
      heapMb: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
    };
  });
}

const VIEW = {
  desktop: { viewport: { width: 1536, height: 791 }, deviceScaleFactor: 1 },
  phone: { ...devices["iPhone 13"] },
};
// Which renderer this browser gives WebGL, before loading the game.
const probe = await browser.newPage();
const offered = await probe.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return null;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
});
await probe.close();
if (!offered) {
  console.log(
    `No WebGL 2 with CITY_GPU=${GPU}: this browser was offered no GPU. ` +
      (GPU === "hardware" ? "Run on a machine with a GPU, or use CITY_GPU=software." : ""),
  );
  await browser.close();
  process.exit(2);
}
const results = [];
let renderer = offered;
for (const street of STREETS)
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ ...VIEW[viewport], serviceWorkers: "block" });
    await context.addInitScript(instrument);
    await context.route("**/api/agent/**", (route) => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    const url = new URL("/?chapter=san-fierro&mission=bakery" + (street === "quiet" ? "&streets=quiet" : ""), BASE);
    const t0 = Date.now();
    await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.locator('.city-overlay[data-figure="ready"]').waitFor({ state: "attached", timeout: 240000 });
    const ready = (Date.now() - t0) / 1000;
    renderer = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
    });
    await page.waitForTimeout(4000);
    const idle = await sample(page);
    // Walk up Harbor Avenue: more of the street, and its traffic, comes into view.
    await page.locator("canvas").click({ position: { x: 20, y: 20 } }).catch(() => {});
    await page.keyboard.down("KeyW");
    const walking = await sample(page);
    await page.keyboard.up("KeyW");
    for (const [scene, r] of [
      ["standing at the lab", idle],
      ["walking up the avenue", walking],
    ])
      results.push({ street, viewport, scene, readySeconds: ready, ...r, errors: errors.length });
    await context.close();
  }
await browser.close();

const software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
console.log(`Renderer: ${renderer}`);
console.log(
  software
    ? "This is SOFTWARE rendering: the CPU draws every pixel. Frame intervals and fps below measure this machine's CPU, not a GPU. Main-thread time, draw calls and triangles carry over."
    : "Hardware rendering: frame intervals reflect this GPU.",
);
const f = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "–");
console.log(
  "\n| Street | Viewport | Scene | Ready (s) | fps | Frame median / p95 (ms) | Main thread median / p95 (ms) | Draw calls | Triangles | Long tasks |",
);
console.log("| --- | --- | --- | --: | --: | --: | --: | --: | --: | --: |");
for (const r of results)
  console.log(
    `| ${r.street} | ${r.viewport} | ${r.scene} | ${f(r.readySeconds, 0)} | ${f(r.fps)} | ${f(r.frameMs.median, 0)} / ${f(r.frameMs.p95, 0)} | ${f(r.mainThreadMs.median)} / ${f(r.mainThreadMs.p95)} | ${r.drawCalls} | ${f(r.triangles / 1000, 0)}k | ${r.longTasks} |`,
  );
if (results.some((r) => r.errors)) console.log("\nPage errors were reported during the runs.");
if (process.env.CITY_PERF_OUT)
  await writeFile(process.env.CITY_PERF_OUT, JSON.stringify({ renderer, software, gpu: GPU, results }, null, 2));
