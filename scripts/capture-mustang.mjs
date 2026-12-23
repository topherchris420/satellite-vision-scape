// Close-ups of the parked white-topped Mustang (SN-1) in the game, for comparing how the car
// is drawn before and after a change. Development tooling only.
//
//   node scripts/capture-mustang.mjs [--url http://127.0.0.1:5173/] [--out dir]
//        [--quality ultra|high|medium|low] [--w 1280] [--h 720] [--only name,name]
//
// Needs a running `vite dev` (the capture handles are dev-only) and Playwright's
// Chromium; CHROME_PATH points it at another Chromium build if needed.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
const BASE_URL = args.url ?? "http://127.0.0.1:5173/";
const OUT = args.out ?? "shots/mustang";
const W = +(args.w ?? 1280);
const H = +(args.h ?? 720);
const QUALITY = args.quality ?? "ultra";
const ONLY = args.only ? new Set(args.only.split(",")) : null;
mkdirSync(OUT, { recursive: true });

// Camera [offset from the car, target offset, fov], in the car's own frame:
// +Z forward, +X the car's left, +Y up.
const SHOTS = [
  {
    name: "mustang-front-three-quarter-day",
    time: "day",
    cam: [[3.6, 1.35, 4.6], [0, 0.62, 0.3], 40],
  },
  { name: "mustang-side-day", time: "day", cam: [[-5.6, 1.05, 0.2], [0, 0.62, 0], 38] },
  {
    name: "mustang-rear-three-quarter-day",
    time: "day",
    cam: [[-3.4, 1.6, -4.8], [0, 0.6, -0.4], 40],
  },
  { name: "mustang-wheel-day", time: "day", cam: [[1.95, 0.55, 2.55], [0.8, 0.36, 1.3], 30] },
  {
    name: "mustang-front-three-quarter-dusk",
    time: "dusk",
    cam: [[3.6, 1.35, 4.6], [0, 0.62, 0.3], 40],
  },
];

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
  ],
});
const errors = [];
const target = new URL(BASE_URL);
target.searchParams.set("capture", "1");

const frames = (page, n) =>
  page.evaluate(
    (n) =>
      new Promise((r) => {
        let i = 0;
        const f = () => (++i >= n ? r() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );

for (const shot of SHOTS) {
  if (ONLY && !ONLY.has(shot.name)) continue;
  const t0 = Date.now();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  await page.goto(target.href, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => window.__pineGapCapture && window.__pineGapGame, null, {
    timeout: 180000,
  });
  await page.evaluate((q) => {
    window.__pineGapCapture.setQuality(q);
    window.__pineGapCapture.setClean(true);
  }, QUALITY);
  await page.waitForTimeout(4000);
  for (let i = 0; i < 90; i++) {
    const png = await page.screenshot({ timeout: 300000 });
    if (png.length > 30000) break;
    await page.waitForTimeout(2000);
  }
  await page.evaluate((t) => window.__pineGapCapture.setTime(t), shot.time);
  await page.evaluate(() => window.__pineGapCapture.setMode("fly"));
  await page.waitForFunction(() => window.__pineGapCamera, null, { timeout: 180000 });
  await frames(page, 2);
  // The model is a file: wait until it hangs on the car.
  await page.evaluate(() =>
    Promise.all(window.__pineGapGame.vehicles.vehicles.map((v) => v.visual?.ready)),
  );
  const cam = await page.evaluate((c) => {
    const g = window.__pineGapGame;
    const car = g.vehicles.vehicles.find((v) => v.variant?.callsign === "SN-1");
    const f = car.frame;
    const yaw = f.rotation.y;
    const s = Math.sin(yaw);
    const k = Math.cos(yaw);
    // Body frame (+X left, +Z forward) rotated by yaw into the world.
    const w = ([x, y, z]) => [
      f.position.x + x * k + z * s,
      f.position.y + y,
      f.position.z - x * s + z * k,
    ];
    return [w(c[0]), w(c[1]), c[2]];
  }, shot.cam);
  await page.evaluate((c) => window.__pineGapCamera.set(c[0], c[1], c[2]), cam);
  // Let the light probes, reflections and temporal passes settle.
  await page.waitForTimeout(8000);
  await frames(page, 8);
  await page.screenshot({ path: join(OUT, `${shot.name}.png`), timeout: 300000 });
  await page.close();
  console.log(`${shot.name}.png  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
if (errors.length) console.log("Page errors:\n" + [...new Set(errors)].slice(0, 15).join("\n"));
await browser.close();
