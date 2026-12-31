// Run against the preview server with node scripts/verify-joyride-films.mjs http://localhost:3000
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const origin = new URL(process.argv[2]).origin;
const { frames } = JSON.parse(
  await readFile(new URL("../src/game/joyride/domeRush.json", import.meta.url), "utf8"),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ["--disable-webgl"],
});
try {
  for (const [width, height] of [[1366, 768], [390, 844], [740, 360]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 900 });
    // A seek can finish requesting the tail of the previous file during navigation.
    const requested = new Set();
    const played = new Set();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      if (req.resourceType() === "media" || new URL(req.url()).pathname.endsWith(".mp4")) {
        requested.add(req.url());
        if (!played.has(req.url())) errors.push("A film downloaded before play: " + req.url());
      }
    });
    const films = [["cinematic", 24], ["rush", Math.round(frames / 30)], ["gameplay", 40], ["full", 57]];
    await page.goto(origin + "/joyride?watch=cinematic");
    for (const [watch, seconds] of films) {
      if (watch !== "cinematic") {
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
      assert.equal(await page.locator('a[href="/joyride?challenge=rush"]').count(), watch === "rush" ? 1 : 0);
      assert.equal(await page.locator('a[href="/joyride?inspect=rush"]').count(), watch === "rush" ? 1 : 0);
      assert.deepEqual(requested, played);
      const source = await player.evaluate((v) => v.src);
      assert(!played.has(source), "Each film has its own MP4");
      // Keyboard events, unlike clicks, can reach the server-rendered
      // poster before React has attached the play handler.
      const button = page.locator(".jr-picture button:enabled");
      await button.waitFor();
      const highlights = page.locator(".jr-highlights button");
      assert.equal(await highlights.count(), watch === "rush" ? 3 : 0);
      played.add(source);
      if (watch === "rush" && width === 390) {
        // The first tap must work before the browser has downloaded metadata.
        await highlights.nth(1).tap();
        await page.waitForFunction(() => {
          const v = document.querySelector("video");
          return !v.paused && !v.seeking && v.currentTime >= 6 && v.currentTime < 7;
        });
      } else if (width < 900) await button.tap();
      else await button.press("Enter");
      await page.waitForFunction(() => document.querySelector("video").currentTime > 0.1);
      const duration = await player.evaluate((v) => v.duration);
      assert.equal(Math.round(duration), seconds);
      if (watch === "rush")
        assert.equal(Math.round(duration * 30), frames, "Dome Rush must match its 30 fps ghost capture");
      assert.equal(await player.evaluate((v) => v.muted), false);
      assert.deepEqual(
        await player.evaluate((v) => [v.videoWidth, v.videoHeight]),
        watch === "cinematic" ? [1920, 1080] : [1280, 720],
      );
      assert.deepEqual(requested, played);
      if (watch === "rush") {
        for (const [i, at] of [[2, 13], [0, 3], [1, 6]]) {
          await player.evaluate((v) => v.pause());
          if (width < 900) await highlights.nth(i).tap();
          else await highlights.nth(i).press("Enter");
          await page.waitForFunction((t) => {
            const v = document.querySelector("video");
            return !v.paused && !v.seeking && v.currentTime >= t && v.currentTime < t + 1;
          }, at);
        }
      }
      // Pausing first means a server that ignores Range can't pass simply by
      // letting a short film play all the way to the final two seconds.
      await player.evaluate((v) => { v.pause(); v.currentTime = v.duration - 2; });
      await page.waitForFunction(() => {
        const video = document.querySelector("video");
        return !video.seeking && Math.abs(video.currentTime - (video.duration - 2)) < 0.1;
      }, undefined, { timeout: 8000 });
      console.log(width, watch, "passed");
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
