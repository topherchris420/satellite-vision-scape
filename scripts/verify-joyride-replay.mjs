// Play the daily run, send a challenge and take it up in a second browser.
// Run against the preview server. Set SOFTWARE=1 for headless Linux.
// A second argument runs one part: challenge, daily, thumb, practice, touch or inspection.
//
//   ENGINE=firefox node scripts/verify-joyride-replay.mjs http://127.0.0.1:3000
//   ENGINE=webkit FRIEND=chromium node scripts/verify-joyride-replay.mjs ... challenge
//
// ENGINE is chromium, firefox or webkit. FRIEND is the engine that opens the link.
// The phone here is a small window with touch switched on. That checks the game's
// handling of touch in each engine. It measures nothing about a real phone's screen,
// speed, clipboard or share sheet.
//
// The challenge and daily run use recorded steering on a simulated standard controller.
import { strict as assert } from "node:assert";
import { joyrideBrowser } from "./joyride-browser.mjs";
import { fingers } from "./joyride-fingers.mjs";

const origin = process.argv[2] ?? "http://127.0.0.1:3000";
const shots = process.env.SHOTS;
const software = process.env.SOFTWARE === "1";
const engine = process.env.ENGINE ?? "chromium";
const other = process.env.FRIEND ?? engine;
const browser = await joyrideBrowser(software, false, engine);
/** The friend's browser. Only a challenge needs it. */
let guest = null;
const quick = { autoGas: true, sound: false, music: false, webgpu: false, graphics: "light" };
const settings = { ...quick, resolution: 0.5, cuts: false, motion: "reduced", rumble: false };
const STORE = "pine-gap.joyride.";
// Firefox has no phone mode in Playwright: it gets the size and the touch, not the viewport tag.
const phoneSized = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  ...(engine !== "firefox" && { isMobile: true }),
};

async function open(path, { saved = {}, context = {}, date, on = browser } = {}) {
  const ctx = await on.newContext({ viewport: { width: 1280, height: 720 }, ...context });
  // Chrome lets a click write to the clipboard. Playwright's headless shell of it does not,
  // until it is told to. The other engines have no such permission to give.
  if (ctx.browser().browserType().name() === "chromium")
    await ctx.grantPermissions(["clipboard-write"]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(software ? 480_000 : 170_000);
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
      // Firefox also runs this in the blank page a tab starts with, which has no origin or storage.
      if (origin === "null") return;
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
    // Engines list the keys in their own order.
    memory: () => page.evaluate(() => Object.entries({ ...localStorage }).sort()),
    async shot(name) {
      if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
    },
    async close() {
      assert.deepEqual(errors, []);
      await ctx.close();
    },
  };
}
const name = (part) => `${engine} ${part}:`;
const results = (page) => page.locator(".joy-next").waitFor();
const words = async (page, part) =>
  (await page.locator(part).innerText()).replace(/\s+/g, " ").toLowerCase();

/** What the clipboard holds, pasted with the keyboard. Only Chromium lets a script read it unasked. */
async function pasted(page) {
  await page.evaluate(() => {
    const box = document.createElement("textarea");
    box.id = "pasted";
    document.body.append(box);
    box.focus();
  });
  await page.keyboard.press("ControlOrMeta+KeyV");
  const box = page.locator("#pasted");
  await page.waitForFunction(() => document.querySelector("#pasted").value);
  const text = await box.inputValue();
  await box.evaluate((node) => node.remove());
  return text;
}

/** Someone who has played before, to see that a run which should not count changes nothing. */
const veteran = {
  "garage.v1": {
    cash: 1234,
    build: { engine: 1, nitro: 0, armour: 0, ram: 0, gearing: 0, balance: 0, shot: 0 },
    look: { plate: "OLD 1" },
    owned: [],
  },
  "contracts.v1": { runs: 7 },
  "record.v2.rush.tuned.arcade.air": { score: 5, time: 99, medals: [] },
  "record.v2.dry.rush.arcade.air": { score: 5, time: 99, medals: [] },
};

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
  const link = await share(sender.page);
  assert.ok(link.startsWith(origin + "/joyride#race="), link.slice(0, 60));
  assert.ok(link.length < 2000, "the link is " + link.length + " letters");
  assert.equal((await sender.kept("contracts.v1")).runs, 1);
  await sender.close();
  console.log(name("challenge"), "copied, copied by hand, and handed to a stand-in share sheet");

  // The friend has a car and a history of their own. They race the sender's upgrades.
  const path = link.slice(origin.length);
  guest = other === engine ? browser : await joyrideBrowser(software, false, other);
  const friend = await open(path.slice(0, 400), { saved: veteran, on: guest });
  await friend.page.getByRole("status").filter({ hasText: "damaged or out of date" }).waitFor();
  await friend.page.getByRole("button", { name: "Start takedown" }).waitFor();
  await friend.shot("damaged");
  console.log(name("challenge"), "a cut link opens the usual menu and says why");
  // The whole link, pasted over the cut one: only the part after the # changes.
  await friend.page.evaluate((whole) => location.assign(whole), path);
  const start = friend.page.getByRole("button", { name: "Race GT 65" });
  await start.waitFor();
  assert.equal(await friend.page.getByText("damaged or out of date").count(), 0);
  assert.match(await words(friend.page, ".joy-target"), /tuned · rain · air one/);
  assert.ok((await words(friend.page, ".joy-target")).includes(`gt 65 ${time} s`));
  assert.equal(await friend.page.locator(".joy-events, .joy-practice").count(), 0);
  await friend.shot("challenge");
  const before = await friend.memory();
  await steer(friend.page, challengeLine);
  await start.click();
  await results(friend.page);
  const target = await words(friend.page, ".joy-target");
  assert.ok(target.includes(`you ${time} s`) && target.includes("gap 0.00 s"), target);
  assert.match(await words(friend.page, ".joy-next"), /no pay, no record/);
  await friend.shot("challenge-result");
  // Nothing of theirs changed: not the records, the garage, the contracts or the settings.
  assert.deepEqual(await friend.memory(), before);
  await friend.close();
  console.log(
    name("challenge"),
    "a",
    link.length,
    "letter link, raced to a gap of 0.00 s in",
    other,
  );
}

/** Every way the link can leave the results screen. */
async function share(page) {
  const button = (label) => page.getByRole("button", { name: label });
  await button("Challenge a friend").click();
  await button("Link copied").waitFor();
  const link = await pasted(page);

  // Refused, as in some embeds, or missing, as over plain HTTP on a home network.
  await page.evaluate(() => {
    const refuse = () => Promise.reject(new DOMException("No", "NotAllowedError"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: refuse },
    });
  });
  await button("Link copied").click();
  const field = page.getByRole("textbox", { name: "Challenge link" });
  await field.waitFor();
  assert.equal(await field.inputValue(), link);
  const picked = () =>
    field.evaluate((node) => node.value.slice(node.selectionStart, node.selectionEnd));
  assert.equal(await picked(), link, "the link is not selected, ready to copy");
  await page.keyboard.press("ControlOrMeta+KeyC");
  assert.equal(await pasted(page), link);

  // No engine opens a share sheet under test. Stand in for it: taken, closed, then broken.
  await page.evaluate(() => {
    window.sheet = [];
    const answers = [null, "AbortError", "DataError"];
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        const failure = answers[window.sheet.push(data) - 1];
        if (failure) throw new DOMException("", failure);
      },
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => void (window.copied = text) },
    });
  });
  await button("Touch off").click();
  for (const [count, copied] of [
    [1, null],
    [2, null],
    [3, link],
  ]) {
    await button("Challenge a friend").click();
    await page.waitForFunction(
      ([n, text]) => window.sheet.length === n && (window.copied ?? null) === text,
      [count, copied],
    );
  }
  assert.equal(await page.evaluate(() => window.sheet[0].url), link);
  return link;
}

async function daily() {
  const day = await open("/joyride", { date: "2029-04-14T22:00:00Z", saved: veteran });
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
  // It pays, and leaves the upgrades and the records of the other events alone.
  const { cash, build } = await day.kept("garage.v1");
  assert.ok(cash > veteran["garage.v1"].cash);
  assert.deepEqual(build, veteran["garage.v1"].build);
  assert.equal((await day.kept("contracts.v1")).runs, 8);
  const boards = (saved) =>
    Object.entries(saved)
      .filter(([key]) => /record|ghost/.test(key))
      .sort();
  assert.deepEqual(
    boards(Object.fromEntries(await day.memory())),
    boards(veteran).map(([key, value]) => [STORE + key, JSON.stringify(value)]),
  );
  await day.shot("daily-result");
  await page.reload();
  await page.locator(".joy-events:enabled").waitFor();
  await page.getByText("Daily", { exact: true }).click();
  assert.match(await words(page, ".joy-terms"), /15 april/);
  assert.equal(await page.getByText("Best today").count(), 0);
  await day.close();
  console.log(name("daily"), time.toFixed(2), "s, kept for the day it started, gone the next");
}

/** A phone with touch on. Where the engine does not report a coarse pointer, press the switch. */
async function touchOn(page, say = true) {
  await page.locator(".joy-events:enabled").waitFor();
  const off = page.getByRole("button", { name: "Touch off" });
  if (await off.count()) {
    if (say) console.log(name("phone"), "reports no coarse pointer, so the menu switched touch on");
    await off.click();
  }
}

async function thumb() {
  // A mouse is one pointer, but a real one in every engine: the browser captures it itself.
  await drag();
  // Chromium runs both kinds, which shows that the stand-in behaves like the real pipeline.
  for (const how of engine === "chromium" ? ["browser", "events"] : ["events"]) await slide(how);
}

async function drag() {
  const desk = await open("/joyride");
  const { page } = desk;
  await touchOn(page, false);
  await page.getByRole("button", { name: "Start takedown" }).click();
  const pad = page.locator(".joy-steer");
  const { x, y, width, height } = await pad.boundingBox();
  // Off the pad, but on the page: a driver may refuse to point outside it.
  const to = (share) => page.mouse.move(Math.max(1, x + (width / 2) * (1 + share)), y + height / 2);
  const reads = (value) => page.locator(`.joy-steer[aria-valuenow="${value}"]`).waitFor();
  await to(0);
  await page.mouse.down();
  await to(1.6);
  await reads(100);
  await to(-1.6);
  await reads(-100);
  await page.mouse.up();
  await reads(0);
  await desk.close();
  console.log(name("thumb"), "a captured mouse drag holds full lock past both edges");
}

async function slide(how) {
  const phone = await open("/joyride", {
    saved: { "settings.v1": { ...settings, event: "takedown" }, "contracts.v1": { runs: 1 } },
    context: phoneSized,
  });
  const { page } = phone;
  await touchOn(page);
  await page.getByRole("button", { name: "Start takedown" }).click();
  const pad = page.locator(".joy-steer");
  const box = await pad.boundingBox();
  const drift = await page.getByRole("button", { name: "Drift" }).boundingBox();
  const touch = await fingers(page, how);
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
  console.log(
    name("thumb"),
    `gentle ${gentle}%, full 100%, straight after a cancel and a pause (${how})`,
  );
}

/**
 * Keeps every cue the lesson shows, and waits for a drill to be passed. That cue is up for
 * under a second and the next drill then holds until the driver acts, so a script that only
 * looked at the screen could miss it and wait for ever.
 */
async function follow(page) {
  await page.evaluate(() => {
    window.cues = [];
    const look = () => {
      const coach = document.querySelector(".joy-coach");
      if (!coach) return;
      const [title, hint] = ["b", "span"].map((part) => coach.querySelector(part).textContent);
      const now = `${/\d/.exec(title)[0]} ${coach.dataset.phase}: ${hint}`;
      if (now !== window.cues.at(-1)) window.cues.push(now);
    };
    const all = { subtree: true, childList: true, attributes: true, characterData: true };
    new MutationObserver(look).observe(document.body, all);
  });
  return async (number, words) => {
    const wanted = `${number} passed: ${words}`;
    try {
      await page.waitForFunction(
        (start) => window.cues.some((cue) => cue.startsWith(start)),
        wanted,
        { timeout: 120_000 },
      );
    } catch (cause) {
      const cues = await page.evaluate(() => window.cues.join("\n  "));
      throw new Error(`no "${wanted}". The lesson showed:\n  ${cues}`, { cause });
    }
  };
}

async function practice() {
  const driver = await open("/joyride", { saved: veteran });
  const { page } = driver;
  const begin = page.locator(".joy-practice");
  await begin.waitFor();
  const before = await driver.memory();
  const passed = await follow(page);
  await begin.click();
  const cue = (phase, text) =>
    page.locator(`.joy-coach[data-phase="${phase}"]`).filter({ hasText: text });
  for (const [i, key] of ["Q", "E"].entries()) {
    await cue("now", "Tap " + key).waitFor();
    await page.keyboard.press("Key" + key);
    await passed(i + 1, "Counter landed");
  }
  await cue("drive", "Space").waitFor();
  await page.keyboard.down("Space");
  await page.keyboard.down("ArrowRight");
  await passed(3, "6 m drift");
  await page.keyboard.up("ArrowRight");
  await page.keyboard.up("Space");
  await cue("drive", "Shift").waitFor();
  await page.keyboard.down("Shift");
  await page.getByText(/Practice complete. You landed both counters/).waitFor();
  await page.keyboard.up("Shift");
  await driver.shot("practice-complete");
  assert.deepEqual(await driver.memory(), before);
  await begin.click();
  await cue("now", "Tap Q").waitFor();
  await page.getByRole("button", { name: "Exit practice" }).click();
  await begin.waitFor();
  assert.deepEqual(await driver.memory(), before);
  await driver.close();
  console.log(name("practice"), "both counters, drift, nitro and exit all left storage untouched");
}

/** The same lesson with fingers. The taps are the browser's own in every engine. */
async function touch() {
  const phone = await open("/joyride", { saved: veteran, context: phoneSized });
  const { page } = phone;
  await touchOn(page);
  const before = await phone.memory();
  const button = (label) => page.getByRole("button", { name: label, exact: true });
  const cue = (phase, text) =>
    page.locator(`.joy-coach[data-phase="${phase}"]`).filter({ hasText: text });
  const passed = await follow(page);
  await page.locator(".joy-practice:enabled").tap();
  for (const [i, side] of ["left", "right"].entries()) {
    await cue("now", "Tap Ram " + side).waitFor();
    await button("Ram " + side).tap();
    await passed(i + 1, "Counter landed");
  }
  const hand = await fingers(page, engine === "chromium" ? "browser" : "events");
  const on = async (locator, share, id) => {
    const { x, y, width, height } = await locator.boundingBox();
    return { x: x + (width / 2) * (1 + share), y: y + height / 2, id };
  };
  await cue("drive", "Hold Drift").waitFor();
  await hand("touchStart", await on(button("Drift"), 0, 1));
  await hand(
    "touchStart",
    await on(button("Drift"), 0, 1),
    await on(page.locator(".joy-steer"), 0.95, 2),
  );
  await passed(3, "6 m drift");
  await hand("touchEnd");
  await cue("drive", "Hold Nitro").waitFor();
  await hand("touchStart", await on(button("Nitro"), 0, 1));
  await page.getByText(/Practice complete. You landed both counters/).waitFor();
  // The menu is now under the thumb. Lifting it must not press what it finds there.
  // Only Chromium's own touches can show this, because a stand-in never turns into a click.
  // The check on `spared` below covers the cause in every engine.
  await page.evaluate(() => {
    window.presses = 0;
    addEventListener("click", () => window.presses++, true);
  });
  await hand("touchEnd");
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.presses), 0, "a held thumb pressed the menu");
  await phone.shot("touch-practice");
  // Leaving a race half way banks nothing either.
  await button("Start takedown").tap();
  // A held control must not count as a tap. A button that is tapped still has to.
  const spared = (locator) =>
    locator.evaluate((node) =>
      node.dispatchEvent(new Event("touchstart", { bubbles: true, cancelable: true })),
    );
  for (const held of ["Ram left", "Drift", "Nitro", "Hold for rear view"])
    assert.equal(await spared(button(held)), false, held + " can still become a tap");
  assert.equal(await spared(page.locator(".joy-steer")), false, "the pad can still become a tap");
  for (const tapped of ["Pause", "Change camera"])
    assert.equal(await spared(button(tapped)), true, tapped + " can no longer be tapped");
  await button("Pause").tap();
  await button("Exit to events").tap();
  await page.locator(".joy-practice").waitFor();
  assert.deepEqual(await phone.memory(), before);
  await phone.close();
  console.log(name("touch"), "practice by touch, and a race left early, left storage untouched");
}

async function inspection() {
  const home = { ...quick, event: "duel", dry: true };
  const phone = await open("/joyride?inspect=rush", {
    context: phoneSized,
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
  const before = await phone.memory();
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
  assert.deepEqual(await phone.memory(), before);
  assert.deepEqual(await phone.kept("settings.v1"), home);
  assert.equal(await phone.kept("contracts.v1"), null);
  assert.equal(await phone.kept("garage.v1"), null);
  await phone.close();
  console.log(
    name("inspection"),
    "14 broken links, two lost wheels, no payouts or settings changes",
  );
}

try {
  const parts = { challenge, daily, thumb, practice, touch, inspection };
  const only = process.argv[3];
  // Each drive needs the active page for input, visibility and the clipboard.
  if (only) assert.ok(Object.hasOwn(parts, only), "unknown verification: " + only);
  for (const [name, run] of Object.entries(parts)) if (!only || name === only) await run();
} finally {
  await browser.close();
  if (guest && guest !== browser) await guest.close();
}
