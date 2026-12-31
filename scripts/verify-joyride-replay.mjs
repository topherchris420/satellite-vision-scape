// Play the daily run, send a challenge and take it up in a second browser.
// Run against the preview server. Set SOFTWARE=1 for headless Linux.
// A second argument runs one part: challenge, daily, thumb, practice or inspection.
//
// The challenge and daily run use recorded steering on a simulated standard controller.
import { strict as assert } from "node:assert";
import { joyrideBrowser } from "./joyride-browser.mjs";

const origin = process.argv[2] ?? "http://127.0.0.1:3000";
const shots = process.env.SHOTS;
const browser = await joyrideBrowser(process.env.SOFTWARE === "1", false);
const quick = { autoGas: true, sound: false, music: false, webgpu: false, graphics: "light" };
const settings = { ...quick, resolution: 0.5, cuts: false, motion: "reduced", rumble: false };
const STORE = "pine-gap.joyride.";

async function open(path, { saved = {}, context = {}, date } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...context });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(process.env.SOFTWARE === "1" ? 480_000 : 170_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (date)
    // Change the calendar day independently of the animation clock.
    await page.addInitScript((first) => {
      const Real = Date;
      const now = () => Real.parse(sessionStorage.getItem("today") ?? first);
      globalThis.Date = class extends Real {
        constructor(...parts) {
          super(...(parts.length ? parts : [now()]));
        }
        static now = now;
      };
    }, date);
  await page.addInitScript(
    ([store, items]) => {
      for (const [key, value] of Object.entries(items))
        if (localStorage.getItem(store + key) === null)
          localStorage.setItem(store + key, JSON.stringify(value));
    },
    [STORE, { "settings.v1": settings, ...saved }],
  );
  await page.goto(new URL(path, origin).href);
  return {
    page,
    kept: (key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), STORE + key),
    async shot(name) {
      if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
    },
    async close() {
      assert.deepEqual(errors, []);
      await ctx.close();
    },
  };
}
const results = (page) => page.locator(".joy-next").waitFor();
const words = async (page, part) =>
  (await page.locator(part).innerText()).replace(/\s+/g, " ").toLowerCase();

// Steer every quarter second and hold nitro. Each turn is left, right or straight.
// These are ordinary inputs, recorded from the scripted driver in joyride-helpers.
// The game still advances at 120 Hz. A fixed presentation cadence keeps the same
// inputs on the same steps on a GPU and on a slow software renderer.
const challengeLine =
  "LRR.R.R.RR.LLLRRRRRRLLLL.R.L..RLLR..LLRRRRRLLLL....LLL.R.LRR.R.RRRR......LLLLLLL..LLRRR..R.LLRR.L.R";
const dailyLine =
  "LRR..R.LLRRRRLLLLLLL.RLL..L.LLRLLLLLLRLRLLRRL.....R..RR...R.LRRL.LLLLLLLLLRRRLRLLLR.R..R.RRRLLRR.LRL.....RR";

async function steer(page, line) {
  await page.evaluate((turns) => {
    const animate = window.requestAnimationFrame.bind(window);
    const pad = {
      connected: true,
      mapping: "standard",
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 5, value: Number(i === 5) })),
    };
    let drawing = false;
    let clock = 0;
    let last = -1;
    let i = -1; // The opening frame has zero elapsed time.
    window.requestAnimationFrame = (draw) =>
      animate((time) => {
        if (time !== last) {
          clock += 250;
          last = time;
        }
        drawing = true;
        try {
          draw(clock);
        } finally {
          drawing = false;
        }
      });
    navigator.getGamepads = () => {
      // Ignore menu polls between frames. Rumble is disabled for the recorded runs.
      if (drawing) pad.axes[0] = "L.R".indexOf(turns[i++] ?? ".") - 1;
      return [pad];
    };
  }, line);
}

async function challenge() {
  const build = { engine: 3, nitro: 3, armour: 3, ram: 3, gearing: -2, balance: 0, shot: 0 };
  const sender = await open("/joyride", {
    saved: {
      "settings.v1": { ...settings, event: "rush" },
      "garage.v1": { cash: 0, build, look: { plate: "GT 65" }, owned: [] },
    },
  });
  await steer(sender.page, challengeLine);
  await sender.page.getByRole("button", { name: "Start Dome Rush" }).click();
  await results(sender.page);
  const [time] = /\d+\.\d\d/.exec(await words(sender.page, ".joy-summary > div"));
  assert.ok(Number(time) === 24.59, "the scripted drive took " + time);
  await sender.shot("sent");
  await sender.page.getByRole("button", { name: "Challenge a friend" }).click();
  await sender.page.getByRole("button", { name: "Link copied" }).waitFor();
  const link = await sender.page.evaluate(() => navigator.clipboard.readText());
  assert.ok(link.startsWith(origin + "/joyride#race="), link.slice(0, 60));
  assert.ok(link.length < 2000, "the link is " + link.length + " letters");
  assert.equal((await sender.kept("contracts.v1")).runs, 1);
  await sender.close();

  // The friend has a stock car and no history. They race the sender's upgrades.
  const path = link.slice(origin.length);
  const friend = await open(path);
  const start = friend.page.getByRole("button", { name: "Race GT 65" });
  await start.waitFor();
  assert.match(await words(friend.page, ".joy-target"), /tuned · rain · air one/);
  assert.ok((await words(friend.page, ".joy-target")).includes(`gt 65 ${time} s`));
  assert.equal(await friend.page.locator(".joy-events").count(), 0);
  await friend.shot("challenge");
  await steer(friend.page, challengeLine);
  await start.click();
  await results(friend.page);
  const target = await words(friend.page, ".joy-target");
  assert.ok(target.includes(`you ${time} s`) && target.includes("gap 0.00 s"), target);
  assert.match(await words(friend.page, ".joy-next"), /no pay, no record/);
  await friend.shot("challenge-result");
  // Nothing of theirs changed: not the records, the garage, the contracts or the settings.
  const keys = await friend.page.evaluate(() => Object.keys(localStorage));
  assert.deepEqual(keys, [STORE + "settings.v1"]);
  assert.equal((await friend.kept("settings.v1")).event, undefined);
  await friend.close();
  console.log("challenge: a", link.length, "letter link, raced to a gap of 0.00 s");

  const cut = await open(path.slice(0, 400));
  await cut.page.getByRole("status").filter({ hasText: "damaged or out of date" }).waitFor();
  await cut.page.getByRole("button", { name: "Start takedown" }).waitFor();
  await cut.shot("damaged");
  await cut.close();
  console.log("challenge: a cut link opens the usual menu and says why");
}

async function daily() {
  const day = await open("/joyride", { date: "2029-04-14T22:00:00Z" });
  const { page } = day;
  // The event labels are server-rendered before the saved selection is restored.
  await page.locator(".joy-events:enabled").waitFor();
  await page.getByText("Daily", { exact: true }).click();
  assert.match(await words(page, ".joy-terms"), /14 april · arcade · stock/);
  const start = page.getByRole("button", { name: "Start daily run" });
  await start.waitFor();
  await steer(page, dailyLine);
  await start.click();
  // It ends the next day, and still counts for the day it started.
  await page.evaluate(() => sessionStorage.setItem("today", "2029-04-15T00:01:00Z"));
  await results(page);
  assert.match(await words(page, ".joy-summary >> nth=0"), /26\.66 s.*first escape here/);
  const { day: date, time, ghost } = await day.kept("daily.v1");
  assert.equal(date, "2029-04-14");
  assert.ok(Math.abs(time - 26.658333) < 0.01 && ghost.data.length > 1200);
  assert.ok((await day.kept("garage.v1")).cash > 0);
  const boards = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => /record/.test(k)),
  );
  assert.deepEqual(boards, []);
  await day.shot("daily-result");
  await page.reload();
  await page.locator(".joy-events:enabled").waitFor();
  await page.getByText("Daily", { exact: true }).click();
  assert.match(await words(page, ".joy-terms"), /15 april/);
  assert.equal(await page.getByText("Best today").count(), 0);
  await day.close();
  console.log("daily:", time.toFixed(2), "s, kept for the day it started, gone the next");
}

async function thumb() {
  const phone = await open("/joyride", {
    saved: { "settings.v1": { ...settings, event: "takedown" }, "contracts.v1": { runs: 1 } },
    context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  });
  const { page } = phone;
  await page.getByRole("button", { name: "Start takedown" }).click();
  const pad = page.locator(".joy-steer");
  const box = await pad.boundingBox();
  const drift = await page.getByRole("button", { name: "Drift" }).boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const at = (share, id = 1) => ({
    x: box.x + (box.width / 2) * (1 + share),
    y: box.y + box.height / 2,
    id,
  });
  const turn = async () => Number(await pad.getAttribute("aria-valuenow"));
  // A browser hands over touches once a frame, so wait for the pad to have seen them.
  const turned = (least, most = least) =>
    page.waitForFunction(
      ([a, b]) => {
        const now = Number(document.querySelector(".joy-steer").getAttribute("aria-valuenow"));
        return now >= a && now <= b;
      },
      [least, most],
      { timeout: 20_000 },
    );
  await touch("touchStart", at(0));
  assert.equal(await turn(), 0);
  await touch("touchMove", at(0.4));
  await turned(15, 45);
  const gentle = await turn();
  // Full lock, and it holds past the edge of the pad.
  await touch("touchMove", at(1.6));
  await turned(100);
  // A second finger on the pad leaves the wheel with the first.
  await touch("touchStart", at(1.6), at(-0.9, 2));
  await page.waitForTimeout(300);
  assert.equal(await turn(), 100);
  await touch("touchCancel");
  await turned(0);
  await phone.shot("thumb");
  // Restart on the straight. The touch sequence above can leave a slow
  // software renderer grinding the barrier, too slow for a drift.
  await page.keyboard.press("KeyR");
  await page.waitForFunction(() => Number.parseInt(document.querySelector("output").value) < 65);
  // The car answers: a held slide with the handbrake on is a drift.
  const points = () =>
    page.evaluate(() =>
      Number(/(\d+) drift points/.exec(document.querySelector("output").value)[1]),
    );
  await page.waitForFunction(() => Number.parseInt(document.querySelector("output").value) > 90);
  const before = await points();
  const brake = { x: drift.x + drift.width / 2, y: drift.y + drift.height / 2, id: 2 };
  await touch("touchStart", at(-0.95), brake);
  await page.waitForFunction(
    (n) => Number(/(\d+) drift points/.exec(document.querySelector("output").value)[1]) > n,
    before,
  );
  // Pause with the thumb still down. The wheel is straight when the race goes on.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Resume" }).click();
  assert.equal(await turn(), 0);
  await touch("touchEnd");
  await page.keyboard.press("Escape");
  await phone.shot("phone-pause");
  await page.getByRole("button", { name: "Options" }).click();
  await page
    .locator('label:has(input[name="joy-touchSteer"][value="buttons"]), label:has-text("Buttons")')
    .first()
    .click();
  await page.getByRole("button", { name: "Options" }).click();
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Steer left" }).waitFor();
  assert.equal(await pad.count(), 0);
  await phone.close();
  console.log("thumb: gentle", gentle + "%, full 100%, straight after a cancel and a pause");
}

async function practice() {
  const driver = await open("/joyride");
  const { page } = driver;
  const begin = page.locator(".joy-practice");
  const memory = () => page.evaluate(() => JSON.stringify(localStorage));
  await begin.waitFor();
  const before = await memory();
  await begin.click();
  const cue = (phase, text) =>
    page.locator(`.joy-coach[data-phase="${phase}"]`).filter({ hasText: text });
  for (const key of ["Q", "E"]) {
    await cue("now", "Tap " + key).waitFor();
    await page.keyboard.press("Key" + key);
    await cue("passed", "Counter landed").waitFor();
  }
  await cue("drive", "Space").waitFor();
  await page.keyboard.down("Space");
  await page.keyboard.down("ArrowRight");
  await cue("passed", "6 m drift").waitFor();
  await page.keyboard.up("ArrowRight");
  await page.keyboard.up("Space");
  await cue("drive", "Shift").waitFor();
  await page.keyboard.down("Shift");
  await page.getByText(/Practice complete. You landed both counters/).waitFor();
  await page.keyboard.up("Shift");
  await driver.shot("practice-complete");
  assert.equal(await memory(), before);
  await begin.click();
  await cue("now", "Tap Q").waitFor();
  await page.getByRole("button", { name: "Exit practice" }).click();
  await begin.waitFor();
  assert.equal(await memory(), before);
  await driver.close();
  console.log("practice: both counters, drift, nitro and exit all left storage untouched");
}

async function inspection() {
  const home = { ...quick, event: "duel", dry: true };
  const phone = await open("/joyride?inspect=rush", {
    context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    saved: { "settings.v1": home },
  });
  const { page } = phone;
  const button = (name) => page.getByRole("button", { name, exact: true });
  const report = page.getByRole("table", { name: "Wheel damage" });
  await report.waitFor();
  await button("Play replay").waitFor();
  assert.match(await words(page, ".joy-frame"), /mustang.*14 broken links/);
  const first = await report.innerText();
  assert.equal(first.match(/Detached/g)?.length, 2);
  const slider = page.getByRole("slider", { name: "Replay position" });
  const time = Number(await slider.inputValue());
  const unchanged = () => page.evaluate(() => JSON.stringify(localStorage));
  const before = await unchanged();
  for (const [width, height] of [
    [390, 844],
    [740, 360],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(
      ({ width, height }) => {
        const surface = document.querySelector(".joy-surface");
        return Math.abs(surface.width / surface.height - width / height) < 0.01;
      },
      { width, height },
    );
    assert.equal(Number(await slider.inputValue()), time);
    await phone.shot("film-" + width);
  }
  await button("Frame X-ray").tap();
  await report.waitFor({ state: "hidden" });
  await button("Frame X-ray").tap();
  assert.equal(await report.innerText(), first);
  await button("Exit replay").tap();
  await button("Race the film").waitFor();
  assert.equal(await unchanged(), before);
  assert.deepEqual(await phone.kept("settings.v1"), home);
  assert.equal(await phone.kept("contracts.v1"), null);
  assert.equal(await phone.kept("garage.v1"), null);
  await phone.close();
  console.log("film inspection: 14 broken links, two lost wheels, no payouts or settings changes");
}

try {
  const parts = { challenge, daily, thumb, practice, inspection };
  const only = process.argv[3];
  // Each drive needs the active page for input, visibility and the clipboard.
  if (only) assert.ok(Object.hasOwn(parts, only), "unknown verification: " + only);
  for (const [name, run] of Object.entries(parts)) if (!only || name === only) await run();
} finally {
  await browser.close();
}
