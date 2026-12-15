// Play against a running production preview. All interaction goes through the UI.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const origin = process.env.BASE_URL ?? "http://localhost:3000";
const dest = process.env.SHOTS ?? ".verify-shots/proving";
await mkdir(dest, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--enable-unsafe-swiftshader"],
});
const touch = process.argv.includes("--touch");
const record = process.argv.includes("--record");
const page = await browser.newPage({
  viewport: touch ? { width: 390, height: 844 } : { width: 960, height: 540 },
  hasTouch: touch,
  isMobile: touch,
});
page.setDefaultTimeout(90000);
const errors = [];
page.on("pageerror", (e) => {
  console.error(e);
  errors.push(e.message);
});
page.on("console", (m) => {
  if (m.type() === "error") console.error(m.text().slice(0, 400));
});
const button = (name) => page.getByRole("button", { name });
const click = async (name) => {
  if (touch) await button(name).first().tap();
  else await button(name).first().click();
};
const shot = async (name) => {
  await page.screenshot({ path: dest + "/" + name + ".jpg", quality: 94 });
  console.log(name);
};
const press = (key) => page.keyboard.press(key);
const sample = (n) =>
  page.evaluate(
    (count) =>
      new Promise((resolve) => {
        const canvas = document.querySelector(".pg canvas");
        const frames = [];
        const take = ({ detail }) => {
          frames.push(detail);
          if (frames.length === count) {
            canvas.removeEventListener("coast-frame", take);
            resolve(frames);
          }
        };
        canvas.addEventListener("coast-frame", take);
      }),
    n,
  );
const open = async () => {
  await page.goto(origin + "/?chapter=san-fierro");
  const link = page.getByRole("link", { name: /Proving Ground/ });
  if (touch) await link.tap();
  else await link.click();
  await page.locator(".pg-list").waitFor();
  await page.evaluate(() => {
    const canvas = document.querySelector(".pg canvas");
    canvas.dataset.measure = "true";
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      constructor(...args) {
        super(...args);
        window.testAudio = this;
      }
    };
  });
};
const menu = async () => {
  await press("Escape");
  await click("Change activity");
  await page.locator(".pg-menu").waitFor();
};
const stats = async (frames, scenario) => {
  const pct = (v, q) => v.slice().sort((a, b) => a - b)[Math.ceil(q * v.length) - 1];
  const timings = frames.slice(1).map((f, i) => f.now - frames[i].now);
  const device = await page.evaluate(() => {
    const c = document.querySelector(".pg canvas"),
      gl = c.getContext("webgl2");
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      buffer: [c.width, c.height],
    };
  });
  const meta = {
    scenario,
    version: browser.version(),
    viewport: page.viewportSize(),
    ...device,
    fps: (1000 * timings.length) / (frames.at(-1).now - frames[0].now),
    p50: pct(timings, 0.5),
    p95: pct(timings, 0.95),
    p99: pct(timings, 0.99),
    physics50: pct(
      frames.map((f) => f.cost),
      0.5,
    ),
    physics95: pct(
      frames.map((f) => f.cost),
      0.95,
    ),
  };
  console.log(meta);
  await writeFile(dest + "/" + scenario + ".json", JSON.stringify({ meta, frames }, null, 2));
};
try {
  await open();
  await shot(touch ? "touch-menu" : "dispatch");
  if (touch) {
    await click(/Free Roam/);
    await sample(3);
    const bounds = await button("Accelerate").boundingBox();
    const session = await page.context().newCDPSession(page);
    const touchPoints = [{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }];
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
    await sample(16);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await shot("touch-drive");
    assert.ok(parseInt(await page.locator(".pg-dials button").first().innerText()) > 0);
    await click(/Camera/);
    await page.getByText("Hood", { exact: true }).waitFor();
    await click(/Reset/);
    await sample(3);
    assert.equal(parseInt(await page.locator(".pg-dials button").first().innerText()), 0);
    await click(/Pause and controls/);
    await click("Resume");
  } else if (record) {
    await click(/Crash tests/);
    await click(/Crash Wall/);
    await sample(4);
    await page.evaluate(() => {
      const c = document.querySelector(".pg canvas");
      window.film = [];
      let ticks = 0;
      c.addEventListener("coast-frame", ({ detail }) => {
        ticks += detail.steps;
        if (ticks >= 12 && window.film.length < 115) {
          ticks -= 12;
          window.film.push(c.toDataURL("image/jpeg", 0.93).split(",")[1]);
        }
      });
    });
    await page.keyboard.down("w");
    await page.locator(".pg-warning").filter({ hasText: /Fire/ }).waitFor();
    await page.keyboard.up("w");
    await shot("fire");
    await press("i");
    await page.locator(".pg-inspect").waitFor();
    await shot("structure");
    await page.waitForFunction(() => window.film.length >= 105);
    const images = await page.evaluate(() => window.film);
    for (const [i, data] of images.entries())
      await writeFile(
        dest + "/frame" + String(i).padStart(3, "0") + ".jpg",
        Buffer.from(data, "base64"),
      );
    console.log(images.length, "frames");
    await press("r");
    await sample(4);
    await shot("recovered");
    assert.equal(await page.locator(".pg-warning").count(), 0);
    assert.equal(await page.locator(".pg-inspect").count(), 0);
  } else {
    await click(/Free Roam/);
    await sample(5);
    assert.equal(await page.evaluate(() => window.testAudio?.state), "running");
    await press("e");
    await page.getByText(/Parked/).waitFor();
    await press("f");
    await page.locator(".pg-warning").waitFor({ state: "hidden" });
    for (const view of ["Hood", "Cockpit", "Inspect"]) {
      await press("c");
      await page.locator(".pg-messages").filter({ hasText: view }).waitFor();
      await shot(view);
    }
    await press("c");
    await press("b");
    await page.getByText(/Bullet time/).waitFor();
    await press("b");
    await press("PageUp");
    await page.getByText("MAN", { exact: true }).waitFor();
    await press("r");
    await sample(4);
    await shot("coast");
    await page.keyboard.down("w");
    const frames = await sample(60);
    await page.keyboard.up("w");
    await stats(frames, "free-roam");
    await press("Escape");
    await page.locator(".pg-pause").waitFor();
    console.log(
      "paused",
      await page.evaluate(() => window.testAudio.state),
      await page.locator(".pg-options").innerText(),
    );
    await click("Resume");
    const resets = [];
    for (let i = 0; i < 4; i++) {
      await press("r");
      resets.push((await sample(4)).at(-1));
    }
    console.log(
      "resets",
      resets.map((f) => [f.geometries, f.textures]),
    );
    assert.ok(resets.at(-1).geometries <= resets[0].geometries + 1);
    await menu();
    await click(/Police Chase/);
    await page.keyboard.down("w");
    await sample(46);
    await shot("pursuit");
    await sample(40);
    await page.keyboard.up("w");
    console.log("pursuit", await page.locator(".pg-objective").innerText());
    await menu();
    await click(/Traffic Highway/);
    await sample(8);
    await page.keyboard.down("w");
    const traffic = await sample(60);
    await page.keyboard.up("w");
    await stats(traffic, "traffic");
    await menu();
    await click(/Crash tests/);
    await click(/Breakaway Lane/);
    await page.keyboard.down("w");
    await sample(49);
    await page.keyboard.up("w");
    await shot("breakaway");
  }
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await browser.close();
}
