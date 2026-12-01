// Drive a running local build with keyboard or real Chromium touch events.
// CITY_URL names the running server. CITY_BROWSER can select installed Chrome.
// CITY_INPUT=desktop or touch runs one profile. CITY_OUT enables screenshots.
// CITY_ROUNDS_ONLY=1 runs the desktop live round from a seeded, already-filed
// Daily Bread checkpoint. It does not verify Daily Bread itself.
// CITY_STREETS=quiet, live or quiet,live (the default) picks the street:
//   quiet  `?streets=quiet`, the original empty avenue. This driver reads only the HUD and holds a
//          lane; it does not steer. Desktop and touch.
//   live   traffic, crowd and police. The live run plays through traffic with the driver in
//          scripts/city-autopilot.mjs, the one the headless tests use. A player sees traffic
//          through the windscreen, and the radar does not show it, so the driver's eyes are a
//          read-only view of the cars and people near Christopher through the development
//          session handle: it needs the development server (`bun run dev`). It acts only with
//          the keyboard. Desktop only.
import assert from "node:assert/strict";
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import {
  DAILY_BREAD,
  NO_KEYS,
  createDriver,
  driveLeg,
  readStreet as viewStreet,
  tailCap,
  walkTo,
} from "./city-autopilot.mjs";

const base = process.env.CITY_URL ?? "http://127.0.0.1:5173";
const output = process.env.CITY_OUT;
const video = output && process.env.CITY_VIDEO === "1";
const browser = await chromium.launch({
  executablePath: process.env.CITY_BROWSER || undefined,
  args: ["--enable-unsafe-swiftshader"],
});
if (output) await mkdir(output, { recursive: true });
const roundsOnly = process.env.CITY_ROUNDS_ONLY === "1";
const profiles = roundsOnly
  ? ["desktop"]
  : process.env.CITY_INPUT
    ? [process.env.CITY_INPUT]
    : ["desktop", "touch"];
const streets = roundsOnly ? ["live"] : (process.env.CITY_STREETS ?? "quiet,live").split(",");
assert(
  streets.every((s) => ["quiet", "live"].includes(s)),
  "CITY_STREETS is quiet, live or both",
);

async function play(profile) {
  assert(["desktop", "touch"].includes(profile));
  const touch = profile === "touch";
  const options = touch
    ? { ...devices["iPhone 13"], deviceScaleFactor: 1 }
    : { viewport: { width: 960, height: 640 } };
  const context = await browser.newContext({
    ...options,
    serviceWorkers: "block",
    ...(video ? { recordVideo: { dir: output } } : {}),
  });
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  // The game must remain playable with the optional decision service unavailable.
  await context.route("**/api/agent/**", (route) => route.abort());
  const cdp = touch ? await context.newCDPSession(page) : null;
  const hud = page.locator(".city-overlay");
  const button = (name) => page.getByRole("button", { name, exact: false });
  const phase = () => hud.getAttribute("data-phase");
  const waitPhase = (p, timeout = 30000) =>
    page.locator('.city-overlay[data-phase="' + p + '"]').waitFor({ timeout });
  const shot = async (name) => {
    if (output)
      await page.screenshot({
        path: join(output, profile + "-" + name + ".jpg"),
        type: "jpeg",
        quality: 85,
        animations: "disabled",
      });
  };
  const act = async (name) => {
    await button(name).waitFor();
    if (touch) await button(name).tap();
    else await button(name).click();
  };
  const use = async (name) => {
    await button(name).waitFor({ timeout: 30000 });
    if (touch) await button(name).tap();
    else await page.keyboard.press("e");
  };
  let held = null;
  const key = { forward: "w", back: "s", left: "a", right: "d", brake: "Space" };
  async function hold(dir) {
    if (held === dir) return;
    if (held) {
      if (touch) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      else await page.keyboard.up(key[held]);
    }
    held = dir;
    if (!dir) return;
    if (touch) {
      const b = await page.locator(".pad-" + dir).boundingBox();
      assert(b, "touch control " + dir + " available");
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 }],
      });
    } else await page.keyboard.down(key[dir]);
  }
  // Start a fresh keyboard-only document from the checkpoint this run actually earned.
  async function checkKeyboardAudio(checkpoint) {
    const resumed = await browser.newContext({
      ...options,
      storageState: await context.storageState(),
      serviceWorkers: "block",
    });
    try {
      const restored = await resumed.newPage();
      const sound = await resumed.newCDPSession(restored);
      let running = false;
      const listen = ({ context }) => {
        if (context.contextType === "realtime" && context.contextState === "running")
          running = true;
      };
      sound.on("WebAudio.contextCreated", listen);
      sound.on("WebAudio.contextChanged", listen);
      await sound.send("WebAudio.enable");
      await restored.goto(page.url());
      await restored
        .locator('.city-overlay[data-phase="' + checkpoint + '"][data-figure="ready"]')
        .waitFor({ timeout: 90000 });
      await restored.bringToFront();
      const resume = restored.getByRole("button", { name: "Continue mission", exact: true });
      if (await resume.isVisible()) await resume.click();
      await restored.locator(".city-objective").waitFor();
      assert.equal(running, false, "fresh document awaits a gameplay gesture");
      await restored.keyboard.press("w");
      for (let i = 0; i < 150 && !running; i++) await restored.waitForTimeout(100);
      assert(running, "a keyboard gesture starts game audio after loading " + checkpoint);
    } finally {
      await resumed.close();
    }
    await page.bringToFront();
    if (await button("Continue mission").isVisible()) await act("Continue mission");
  }
  async function walkToWagon() {
    if (!(await button("Enter vehicle").isVisible())) {
      await hold("forward");
      await button("Enter vehicle").waitFor({ timeout: 30000 });
      await hold(null);
    }
    await use("Enter vehicle");
  }
  const readStreet = () =>
    page.evaluate(() => {
      const svg = document.querySelector(".city-map");
      if (!svg) return null;
      const coord = (name, attr) =>
        Number(svg.querySelector('[aria-label="' + name + '"]').getAttribute(attr));
      return {
        z: coord("Christopher", "data-world-z"),
        vanZ: -coord("Delivery van", "y") - 3.5,
        speed: Number(document.querySelector(".city-speed b")?.textContent ?? 0) / 3.6,
        objective: document.querySelector(".city-objective p")?.textContent ?? "",
      };
    });
  // Game seconds from the HUD's district clock (three seconds to the district minute). A deadline
  // in game time holds however slowly the browser renders: under software WebGL the game can run
  // at a third of real time.
  const districtSeconds = async () => {
    const [h, m] = ((await page.locator('time[aria-label="District time"]').textContent()) ?? "0:0")
      .split(":")
      .map(Number);
    return (h * 60 + m) * 3;
  };
  // The driver reads the same visible radar and dashboard as a player.
  async function drive(returning = false) {
    const deadline = (await districtSeconds()) + 240;
    let photographed = false;
    while ((await districtSeconds()) < deadline) {
      if (!returning && (await phase()) !== "tail") break;
      const street = await readStreet();
      assert(street, "street HUD available during travel");
      const parked = street.objective.startsWith("Park within");
      const target = returning ? 1 : parked ? 217 : street.vanZ - 30;
      const error = (target - street.z) * (returning ? -1 : 1);
      const desired = Math.max(0, Math.min(returning ? 8 : 10, error * 0.55));
      // At the spot, hold the handbrake: coasting leaves the wagon creeping at walking pace, and a
      // reading only counts while it is stopped.
      const settled =
        (parked || returning) && Math.abs(target - street.z) < 1.5 && street.speed < 1.2;
      await hold(
        settled || street.speed > desired + 0.6
          ? "brake"
          : street.speed < desired - 0.16
            ? returning
              ? "back"
              : "forward"
            : null,
      );
      if (!photographed && !returning && street.z > 45) {
        await shot("driving");
        photographed = true;
      }
      if (returning && Math.abs(street.z - target) < 2 && street.speed < 0.65) break;
      await page.waitForTimeout(95);
    }
    await hold(null);
    assert((await districtSeconds()) < deadline, "completed driving leg within 240 s of game time");
  }
  try {
    // The quiet street: this driver reads the radar and holds a lane, it does not dodge traffic.
    await page.goto(new URL("/?chapter=san-fierro&mission=bakery&streets=quiet", base).href, {
      waitUntil: "domcontentloaded",
      timeout: 120000,
    });
    console.log(profile, "opened chapter");
    await page
      .locator('.city-overlay[data-figure="ready"]')
      .waitFor({ state: "attached", timeout: 180000 });
    console.log(profile, "Christopher loaded");
    await page.getByRole("img", { name: "Wanted level 0 of 6" }).waitFor();
    await page.getByLabel("Field funds: $350").waitFor();
    await act("Unarmed");
    await button("Field sidearm").waitFor();
    assert.equal(await page.getByLabel("Ammunition").textContent(), "48–12");
    if (touch) await act("Fire sidearm");
    else await page.keyboard.press("z");
    await page.getByRole("img", { name: "Wanted level 1 of 6" }).waitFor();
    await page.getByText("48–11", { exact: true }).waitFor();
    await shot("equipment");
    await act("Field sidearm");
    await button("Unarmed").waitFor();
    await use("Speak to Ines");
    await waitPhase("briefing");
    await shot("briefing");
    await act("Take the assignment");
    await act("Pause mission");
    await act("Mute audio");
    await act("Continue mission");
    await waitPhase("board");
    if (!touch) await checkKeyboardAudio("board");
    await shot("on-foot");
    const radar = await page.locator(".city-map").boundingBox();
    const status = await page.locator(".city-instruments").boundingBox();
    const help = await page.locator(".city-objective").boundingBox();
    assert(
      radar &&
        status &&
        help &&
        radar.x < status.x &&
        radar.y > status.y &&
        help.x + help.width < status.x,
      "corner HUD fits",
    );
    if (touch) {
      const pad = await page.locator(".city-pad").boundingBox();
      assert(pad && radar.y + radar.height <= pad.y, "radar clears touch controls");
    }
    await walkToWagon();
    await waitPhase("tail");
    console.log(profile, "in wagon");
    if (!touch) {
      await waitPhase("failed", 180000);
      await shot("retry");
      await act("Retry from departure");
      await waitPhase("board");
      await walkToWagon();
      await waitPhase("tail");
      console.log(profile, "departure retry");
    }
    await drive();
    await waitPhase("interview");
    console.log(profile, "parked at shelter");
    await use("Exit vehicle");
    await use("Speak to the driver");
    await waitPhase("receipt");
    await shot("receipt");
    await act("Collect signed receipt");
    await waitPhase("return");
    if (!touch) await checkKeyboardAudio("return");
    await use("Enter vehicle");
    await page.locator('.city-overlay[data-locomotion="DRIVING"]').waitFor();
    await drive(true);
    await use("Exit vehicle");
    await use("File findings");
    await waitPhase("report");
    await act("reject");
    await page.getByRole("heading", { name: "The delivery reached Harbor Table." }).waitFor();
    await page.reload();
    await waitPhase("report");
    await page.getByRole("heading", { name: "The delivery reached Harbor Table." }).waitFor();
    await act("accept");
    await waitPhase("filed");
    await page.reload();
    await waitPhase("filed");
    await page.getByLabel("Field funds: $400").waitFor();
    await page.getByText("20 / 20 evidence points").waitFor();
    await shot("filed");
    const saves = () =>
      page.evaluate(() => ({
        city: localStorage.getItem("99sure.city.bakery.v1"),
        legacy: localStorage.getItem("99sure.browser.campaign.v1"),
        afterHours: localStorage.getItem("pine-gap.after-hours"),
        field: localStorage.getItem("99sure.hidden.v1"),
      }));
    const before = await saves();
    if (output && process.env.CITY_BREAD_STATE === "1")
      await context.storageState({ path: join(output, profile + "-bread-state.json") });
    assert.equal(before.field, null);
    const link = page.getByRole("button", { name: "Continue to Pine Gap briefing" });
    if (touch) await link.tap();
    else await link.click();
    const relay = page.getByRole("region", { name: "Pine Gap briefing", exact: true });
    await relay.waitFor({ timeout: 180000 });
    for (const [claim, verdict] of [
      ["The van is carrying dangerous cargo.", "Rejected"],
      ["The delivery reached Harbor Table.", "Accepted"],
    ])
      await relay
        .locator("dl > div")
        .filter({ hasText: claim })
        .getByText(verdict, { exact: true })
        .waitFor();
    assert.deepEqual(await saves(), before, "opening the relay is read-only");
    await relay.getByText("Fiction", { exact: true }).waitFor();
    await shot("pine-gap-briefing");
    await act("Go and look");
    await page
      .getByRole("heading", { name: "99.9% SURE", exact: true })
      .waitFor({ timeout: 90000 });
    await page.getByRole("region", { name: "Case objectives" }).waitFor({ timeout: 90000 });
    await page.getByText(/We have your Daily Bread findings/).waitFor({ timeout: 90000 });
    const after = await saves();
    const field = JSON.parse(after.field);
    assert.equal(field.found, true);
    assert.equal(field.stage, "investigating");
    assert.equal(field.attempts, 0);
    assert.deepEqual(field.collected, []);
    assert.deepEqual(field.expeditions, []);
    assert.deepEqual({ ...after, field: null }, before);
    await shot("pine-gap-field");

    // Give the real saved case a prior observation and filing history, then resume via the landing.
    const existingCase = { ...field, collected: ["witness"], weighed: ["witness"], attempts: 2 };
    await page.evaluate(
      (value) => localStorage.setItem("99sure.hidden.v1", JSON.stringify(value)),
      existingCase,
    );
    const beforeResume = await saves();
    await page.goto(new URL("/", base).href, { waitUntil: "domcontentloaded" });
    const reopen = page.getByRole("link", { name: "Open Daily Bread field briefing" });
    if (touch) await reopen.tap({ timeout: 120000 });
    else await reopen.click({ timeout: 120000 });
    await relay.waitFor({ timeout: 120000 });
    assert.deepEqual(
      await saves(),
      beforeResume,
      "reopening the relay leaves the existing save intact",
    );
    await act("Go and look");
    await page.getByRole("region", { name: "Case objectives" }).waitFor({ timeout: 90000 });
    await page.getByText(/The board kept everything you brought in/).waitFor({ timeout: 90000 });
    const afterResume = await saves();
    assert.deepEqual(JSON.parse(afterResume.field), existingCase);
    assert.deepEqual({ ...afterResume, field: beforeResume.field }, beforeResume);
    assert.deepEqual(errors, []);
    console.log(
      profile,
      "passed: 20/20 filed, both verdicts carried into Pine Gap, no field evidence or completions awarded, existing case resumed",
    );
  } catch (e) {
    await shot("failure");
    console.error(
      profile,
      await phase().catch(() => null),
      await readStreet().catch(() => null),
      errors,
      await page
        .locator("body")
        .innerText()
        .catch(() => ""),
    );
    throw e;
  } finally {
    await context.close();
    if (video && page.video())
      await rename(await page.video().path(), join(output, profile + "-run.webm"));
  }
}
// --- The live street ---------------------------------------------------------------------------

/** Frame intervals and the WebGL renderer, recorded in the page for the run's summary. */
function recordFrames() {
  const frames = [];
  window.__playtestFrames = frames;
  const tick = (t) => {
    frames.push(t);
    if (frames.length > 20000) frames.splice(0, 10000);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function playLive(profile) {
  assert.equal(profile, "desktop", "the live street is played at the keyboard");
  const context = await browser.newContext({
    viewport: { width: 960, height: 640 },
    serviceWorkers: "block",
    ...(video ? { recordVideo: { dir: output } } : {}),
  });
  await context.addInitScript(recordFrames);
  if (roundsOnly) {
    const { BAKERY_KEY } = await import("../src/game/campaign/bakery.ts");
    await context.addInitScript((key) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            checkpoint: "filed",
            cargo: "reject",
            delivery: "accept",
          }),
        );
      }
    }, BAKERY_KEY);
  }
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await context.route("**/api/agent/**", (route) => route.abort());
  const button = (name) => page.getByRole("button", { name, exact: false });
  const waitPhase = (p, timeout = 60000) =>
    page.locator('.city-overlay[data-phase="' + p + '"]').waitFor({ timeout });
  const funds = (n) => page.getByLabel("Field funds: $" + n).waitFor({ timeout: 30000 });
  const shot = async (name) => {
    if (output)
      await page.screenshot({
        path: join(output, "live-" + name + ".jpg"),
        type: "jpeg",
        quality: 85,
        animations: "disabled",
        timeout: 8000,
      });
  };
  const act = async (name) => {
    await button(name).waitFor({ timeout: 30000 });
    await button(name).click();
  };
  const use = async (name) => {
    await button(name).waitFor({ timeout: 30000 });
    await page.keyboard.press("e");
  };
  const key = { forward: "w", back: "s", left: "a", right: "d", handbrake: "Space" };
  const held = new Set();
  // The playthrough's hands and eyes: real key presses, and a read-only view of the street.
  let previousClock = null;
  let lastAdvance = 0;
  const io = {
    async view() {
      const state = await page.evaluate(`(${viewStreet})(window.__citySession)`);
      const now = Date.now();
      if (state.t !== previousClock) {
        previousClock = state.t;
        lastAdvance = now;
      } else {
        assert(
          now - lastAdvance < 12000,
          `San Fierro clock stalled for 12 s (phase: ${state.phase}, player: ${state.player.x.toFixed(1)},${state.player.z.toFixed(1)}, prompt: ${state.prompt ?? "none"})`,
        );
      }
      return state;
    },
    async hold(keys) {
      for (const [k, code] of Object.entries(key)) {
        if (keys[k] && !held.has(code)) {
          await page.keyboard.down(code);
          held.add(code);
        } else if (!keys[k] && held.has(code)) {
          await page.keyboard.up(code);
          held.delete(code);
        }
      }
    },
    // A paint tick normally advances the simulation. Bound the wait if Chromium stops rendering.
    async step() {
      await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const frame = requestAnimationFrame(() => {
              clearTimeout(watchdog);
              resolve();
            });
            const watchdog = setTimeout(() => {
              cancelAnimationFrame(frame);
              reject(new Error("No browser animation frame for 12 seconds"));
            }, 12000);
          }),
      );
    },
  };
  /** Wait until `done(view)`, for at most `seconds` of game time. */
  const until = async (done, seconds, what) => {
    let view = await io.view();
    const start = view.t;
    while (!done(view)) {
      assert(view.t - start < seconds, what + " within " + seconds + " s of game time");
      await io.step();
      view = await io.view();
    }
    return view;
  };
  /** Collisions between Christopher's car and another vehicle, heard from the game's own events. */
  const listen = () =>
    page.evaluate(() => {
      const s = window.__citySession;
      window.__playtestKnocks = [];
      s.game.events.on("impact", (e) => {
        const mine = s.game.interaction.driven?.id;
        if (!mine || e.other !== "vehicle" || e.speed < 1) return;
        if (e.vehicleId !== mine && e.otherVehicleId !== mine) return;
        window.__playtestKnocks.push({
          car: mine,
          other: e.vehicleId === mine ? e.otherVehicleId : e.vehicleId,
          speed: Math.round(e.speed * 10) / 10,
        });
      });
    });
  const knocks = [];
  const collectKnocks = async () =>
    knocks.push(...(await page.evaluate(() => window.__playtestKnocks?.splice(0) ?? [])));
  const open = async (path) => {
    if (path)
      await page.goto(new URL(path, base).href, { waitUntil: "domcontentloaded", timeout: 120000 });
    else await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
    await page
      .locator('.city-overlay[data-figure="ready"]')
      .waitFor({ state: "attached", timeout: 180000 });
    const live = await page.evaluate(() => !!window.__citySession?.life?.ambient);
    assert(live, "the live street needs the development server, with traffic (no ?streets=quiet)");
    if (await button("Continue mission").isVisible()) await act("Continue mission");
    await listen();
  };
  const driver = createDriver();
  const legs = [];
  /** Drive a leg and note how long it took in game time and on the wall clock. */
  const leg = async (name, path, opts, who = driver) => {
    const t0 = (await io.view()).t,
      w0 = Date.now();
    await driveLeg(io, who, path, opts);
    await io.hold(NO_KEYS);
    await collectKnocks();
    legs.push({ name, game: (await io.view()).t - t0, wall: (Date.now() - w0) / 1000 });
    console.log(profile, "live", name, "done");
  };
  try {
    await open("/?chapter=san-fierro&mission=bakery");
    console.log(profile, "live: opened the street");
    let storyKnocks = [];
    if (roundsOnly) {
      await waitPhase("filed");
      console.log(profile, "live: starting from a filed Daily Bread fixture");
    } else {
      await page.getByRole("img", { name: "Wanted level 0 of 6" }).waitFor();
      await funds(350);

      // A shot on Harbor Avenue: someone phones it in and the police come.
      await act("Unarmed");
      await button("Field sidearm").waitFor();
      assert.equal(await page.getByLabel("Ammunition").textContent(), "48–12");
      await page.keyboard.press("z");
      await page
        .getByRole("img", { name: /^Wanted level [1-6] of 6$/ })
        .waitFor({ timeout: 30000 });
      await act("Field sidearm");
      await button("Unarmed").waitFor();
      const response = await until(
        (v) => v.stars === 0 && !v.down,
        150,
        "a police response resolved",
      );
      const arrested = response.player.z > 60;
      if (arrested) {
        // Released at Pier 9 Precinct: fined $100, the sidearm's ammunition kept as evidence.
        await page.getByRole("img", { name: "Wanted level 0 of 6" }).waitFor();
        await funds(250);
        assert.equal(response.ammo, 0, "the sidearm comes back from the precinct empty");
        await shot("released");
        for (const p of DAILY_BREAD.precinctToLab) await walkTo(io, p, { arrive: 1 });
      } else await funds(350);
      console.log(
        profile,
        "live: police response",
        arrested ? "ended in an arrest and release" : "lost",
      );
      const cash = arrested ? 250 : 350;

      await use("Speak to Ines");
      await waitPhase("briefing");
      await act("Take the assignment");
      await waitPhase("board");
      await walkTo(io, DAILY_BREAD.wagonDoor, { until: (v) => v.promptTarget === "RAIN-2" });
      await page.keyboard.press("e");
      await waitPhase("tail");
      await leg("tail", DAILY_BREAD.tail, {
        cap: tailCap,
        until: (v) => v.phase !== "tail",
        seconds: 150,
      });
      await waitPhase("interview");
      await shot("shelter");
      await page.keyboard.press("e");
      await page.locator('.city-overlay[data-locomotion="ON_FOOT"]').waitFor({ timeout: 60000 });
      await use("Speak to the driver");
      await waitPhase("receipt");
      await act("Collect signed receipt");
      await waitPhase("return");

      // The return checkpoint and the wallet survive a reload.
      await open();
      await waitPhase("return");
      await funds(cash);
      await walkTo(io, { x: -10.2, z: 212 }, { until: (v) => v.promptTarget === "RAIN-2" });
      await page.keyboard.press("e");
      await page.locator('.city-overlay[data-locomotion="DRIVING"]').waitFor({ timeout: 60000 });
      await leg("return", DAILY_BREAD.back, { seconds: 150 });
      await shot("back-at-lab");
      await page.keyboard.press("e");
      await use("File findings");
      await waitPhase("report");
      await act("reject");
      await act("accept");
      await waitPhase("filed");
      await funds(cash + 250);
      await open();
      await waitPhase("filed");
      await funds(cash + 250);
      console.log(profile, "live: Daily Bread filed through traffic; fee paid once and kept");

      // Morning Rounds: timed orders in Dawn Bread's second van, through the traffic.
      storyKnocks = knocks.splice(0);
      assert.deepEqual(
        storyKnocks.filter((k) => k.speed >= 2),
        [],
        "no collision with another car at 2 m/s or more during Daily Bread",
      );
    }
    await act("Keep exploring San Fierro");
    await waitPhase("free");
    console.log(profile, "live: walking to Dawn Bread’s second van");
    previousClock = null;
    const walletBeforeRound = (await io.view()).cash;
    for (const p of DAILY_BREAD.labToRoundsVan.slice(0, -1)) await walkTo(io, p, { arrive: 1 });
    await walkTo(io, DAILY_BREAD.labToRoundsVan.at(-1), {
      until: (v) => v.promptTarget === "DAWN-2",
    });
    await page.keyboard.press("e");
    await page.locator('.city-overlay[data-locomotion="DRIVING"]').waitFor({ timeout: 60000 });
    // Out of the kerbside space and into the northbound lane first: the round's clock starts at R.
    await leg("pull out of the bakery kerb", DAILY_BREAD.roundsPullOut, {
      seconds: 90,
      pullOut: true,
    });
    await page.keyboard.press("r");
    await page.getByLabel("Morning Rounds").waitFor({ timeout: 30000 });
    const courier = createDriver({ cruise: 13, grip: 4 });
    let delivered = 0;
    for (let order = 0; order < 3; order++) {
      const v = await io.view();
      if (!v.rounds || v.rounds.level !== 1) break;
      const from = { x: v.car.x, z: v.car.z, yaw: v.car.yaw };
      // Planned in the page from the city's own street grid, by the same planner the tests use.
      const path = await page.evaluate(
        async ({ from, to }) => {
          const [a, s] = await Promise.all([
            import("/scripts/city-autopilot.mjs"),
            import("/src/game/city/streets.ts"),
          ]);
          return a.streetLane(s.STREET_GRAPH, s.clearLine, from, to);
        },
        { from, to: v.rounds.drop },
      );
      const done = v.rounds.done;
      await leg(
        "order " + (order + 1) + " to " + v.rounds.drop.name,
        path,
        { until: (w) => !w.rounds || w.rounds.done !== done || w.rounds.level !== 1, seconds: 90 },
        courier,
      );
      const after = await io.view();
      if (after.rounds && (after.rounds.done > done || after.rounds.level > 1)) delivered++;
      else break;
    }
    const level = (await io.view()).rounds?.level ?? 0;
    assert.equal(delivered, 3, "all three level-one orders must be delivered");
    assert.equal(level, 2, "Morning Rounds must advance to level two");
    await shot("rounds");
    const takings = (await io.view()).cash;
    assert(takings > walletBeforeRound, "the orders paid");
    if ((await io.view()).rounds) await page.keyboard.press("r");
    await page
      .locator(".city-objective")
      .getByText(/best round/)
      .waitFor({ timeout: 30000 });
    await open();
    await waitPhase("filed");
    await act("Keep exploring San Fierro");
    await waitPhase("free");
    await funds(takings);
    await page.getByText(/best round 1\/5/).waitFor({ timeout: 30000 });
    console.log(
      profile,
      "live: Morning Rounds:",
      delivered,
      "of 3 orders delivered, level 1 complete",
      "; takings kept",
      knocks.length ? "; knocks: " + JSON.stringify(knocks) : "",
    );

    assert.deepEqual(errors, []);
    const summary = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      const f = window.__playtestFrames ?? [];
      const gaps = f
        .slice(1)
        .map((t, i) => t - f[i])
        .sort((a, b) => a - b);
      const at = (p) => gaps[Math.min(gaps.length - 1, Math.floor(p * gaps.length))] ?? NaN;
      return {
        renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown",
        medianFrameMs: Math.round(at(0.5)),
        p95FrameMs: Math.round(at(0.95)),
      };
    });
    const software = /swiftshader|llvmpipe|software|basic render/i.test(summary.renderer);
    console.log(profile, "live: legs (game s / wall s):");
    for (const l of legs)
      console.log(
        "  " +
          l.name.padEnd(36) +
          l.game.toFixed(1).padStart(6) +
          " /" +
          l.wall.toFixed(0).padStart(5),
      );
    console.log(
      profile,
      "live: renderer",
      summary.renderer,
      software ? "(software rendering: frame times are not a GPU measurement)" : "(hardware)",
      "· frame median",
      summary.medianFrameMs,
      "ms, p95",
      summary.p95FrameMs,
      "ms · story knocks under 2 m/s:",
      storyKnocks.length,
    );
    console.log(
      profile,
      roundsOnly
        ? "live passed: Morning Rounds level 1 complete, takings and best round kept after reload"
        : "live passed: case filed and Morning Rounds level 1 complete through traffic, takings kept after reload",
    );
  } catch (e) {
    console.error(profile, "live playtest failed:", e, errors, knocks);
    await shot("failure").catch(() => {});
    throw e;
  } finally {
    await context.close();
    if (video && page.video())
      await rename(await page.video().path(), join(output, "live-run.webm"));
  }
}

try {
  for (const s of streets)
    for (const profile of profiles) {
      if (s === "quiet") await play(profile);
      else if (profile === "desktop") await playLive(profile);
      else console.log(profile, "live: skipped (the live street is played at the keyboard)");
    }
} finally {
  await browser.close();
}
