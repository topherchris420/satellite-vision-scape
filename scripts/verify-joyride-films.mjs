// Run against the preview server with node scripts/verify-joyride-films.mjs http://localhost:3000
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = new URL(process.argv[2]).origin;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ["--disable-webgl"],
});
try {
  for (const [width, height] of [[1366, 768], [390, 844], [740, 360]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 900 });
    const requests = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      if (req.resourceType() === "media") requests.push(req.url());
    });
    const films = [["cinematic", 24], ["rush", 28], ["gameplay", 40], ["full", 57]];
    await page.goto(origin + "/joyride?watch=cinematic");
    for (const [watch, seconds] of films) {
      if (watch !== "cinematic") {
        requests.length = 0;
        await page.locator(`nav a[href="/joyride?watch=${watch}"]`).click();
        await page.waitForURL(origin + "/joyride?watch=" + watch);
      }
      const player = page.locator("video");
      await page.locator("nav a[aria-current=page]").waitFor();
      assert.equal(await page.locator("nav a[aria-current=page]").getAttribute("href"), "/joyride?watch=" + watch);
      const label = "0:" + seconds;
      assert.equal(await page.locator("nav a[aria-current=page] small").textContent(), "Selected · " + label);
      assert.equal(await player.count(), 1);
      assert.equal(await page.locator("canvas").count(), 0);
      assert.equal(await player.evaluate((v) => v.controls && v.playsInline && v.paused && !v.autoplay), true);
      assert.equal(await page.locator(".jr-films").evaluate((el) => el.scrollWidth <= el.clientWidth), true);
      assert.equal(await page.locator(".jr-caption a").getAttribute("href"), await player.getAttribute("src"));
      assert.equal(await page.locator('a[href="/joyride"]').count(), 1);
      assert.equal(requests.length, 0, "A film downloaded before play");
      // Keyboard events, unlike clicks, can reach the server-rendered
      // poster before React has attached the play handler.
      const button = page.locator(".jr-picture button:enabled");
      if (width < 900) await button.tap();
      else await button.press("Enter");
      await page.waitForFunction(() => document.querySelector("video").currentTime > 0.1);
      assert.equal(await player.evaluate((v) => Math.round(v.duration)), seconds);
      assert.equal(await player.evaluate((v) => v.muted), false);
      assert.deepEqual(
        await player.evaluate((v) => [v.videoWidth, v.videoHeight]),
        watch === "cinematic" ? [1920, 1080] : [1280, 720],
      );
      assert.equal(new Set(requests).size, 1);
      await player.evaluate((v) => { v.currentTime = v.duration - 2; });
      await page.waitForFunction(() => {
        const video = document.querySelector("video");
        return !video.seeking && video.currentTime >= video.duration - 2;
      });
      await player.evaluate((v) => v.pause());
      console.log(width, watch, "passed");
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
