// Exercise the real route at its existing adaptive settings, with no synthetic state.
// Start Pine Gap with "bun run preview", then run "node scripts/perf-joyride.mjs".
// Use a headed window by default to exercise the laptop's normal graphics driver.
import { chromium } from "playwright";
import { strict as assert } from "node:assert";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const software = process.env.SOFTWARE === "1";
// In headless Linux the default compositor can stall when it presents
// SwiftShader's first frame. Use the offscreen Vulkan path for this test.
const softwareArgs =
  process.platform === "linux"
    ? [
        "--use-angle=vulkan",
        "--enable-features=Vulkan",
        "--disable-vulkan-surface",
        "--use-vulkan=swiftshader",
        "--ignore-gpu-blocklist",
        "--enable-unsafe-swiftshader",
      ]
    : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  headless: software,
  args: software ? softwareArgs : [],
});
const deadline = setTimeout(() => {
  console.error("Joyride did not complete its four views in three minutes.");
  void browser.close();
}, 180000);
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.goto(new URL("/joyride", base).href);
  const start = page.getByRole("button", { name: /Start (takedown|pursuit)/i });
  await start.waitFor({ timeout: 120000 });
  const renderer = await page
    .locator("canvas")
    .first()
    .evaluate((canvas) => {
      const gl = canvas.getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "undisclosed";
    });
  const version = browser.version();
  console.log(
    JSON.stringify({
      version,
      renderer,
      scenario: "scripted Joyride opening",
      viewport: "1280x720",
    }),
  );
  await page.keyboard.press("f");
  await start.click();
  for (const view of ["Chase", "Hood", "Cockpit", "Wide"]) {
    if (view !== "Chase") {
      await page.keyboard.press("r");
      await page.keyboard.press("c");
    }
    await page.keyboard.down("w");
    await page.waitForFunction((v) => document.querySelector("output")?.value.endsWith(v), view, {
      timeout: 30000,
    });
    await page.waitForTimeout(5000);
    assert.equal(await page.evaluate(() => document.hidden), false, "Keep this window visible");
    await page.keyboard.up("w");
    await page.keyboard.press("Escape");
    const report = await page.locator(".joy-fps").innerText({ timeout: 20000 });
    assert.match(report, /FPS average/);
    console.log(JSON.stringify({ view, report }));
  }
  assert.deepEqual(errors, []);
} finally {
  clearTimeout(deadline);
  await browser.close();
}
