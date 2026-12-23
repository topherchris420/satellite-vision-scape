// After a Node build (NITRO_PRESET=node-server bun run build):
// CITY_BROWSER=/path/to/chrome node scripts/check-viewer-shortcuts.mjs
// Serve the built root route in-process. No public site, account or agent required.
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import app from "../.output/server/_ssr/ssr.mjs";

const origin = "http://127.0.0.1:4183";
const assets = fileURLToPath(new URL("../.output/public/", import.meta.url));
const browser = await chromium.launch({
  executablePath: process.env.CITY_BROWSER || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 680 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.context().route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.startsWith("/api/")) return route.abort();
    if (url.pathname === "/") {
      const response = await app.fetch(new Request(url, { headers: { accept: "text/html" } }));
      return route.fulfill({
        status: response.status,
        contentType: "text/html",
        body: await response.text(),
      });
    }
    const path = resolve(assets, "." + url.pathname);
    if (!path.startsWith(resolve(assets) + sep)) return route.abort();
    return route.fulfill({ path });
  });

  const press = (key) => page.keyboard.press(key);
  const mode = page.getByRole("group", { name: "Camera mode" });
  const expectMode = (name) =>
    mode.getByRole("button", { name, pressed: true }).waitFor({ state: "visible" });
  const race = page.getByRole("button", { name: /^Race Jev$/i });
  const more = page.locator("summary").filter({ hasText: "More ways to play" });
  const challenge = page.getByRole("combobox", { name: /Challenge/i });
  const seed = page.getByRole("textbox", { name: "Scenario seed" });
  const debug = page.getByText("TERRAIN GROUNDING DEBUG", { exact: true });
  const index = page.getByRole("region", { name: "Asset index" });
  const help = page.getByRole("heading", { name: /Keyboard controls/i });

  assert.equal((await page.goto(origin + "/", { waitUntil: "domcontentloaded" })).status(), 200);
  await race.waitFor({ timeout: 240_000 });
  console.log("Loaded Pine Gap", browser.version());
  await more.focus();
  await press("Enter");
  await press("Tab");
  assert.ok(await challenge.evaluate((el) => el === document.activeElement));
  await press("Tab");
  assert.ok(await seed.evaluate((el) => el === document.activeElement));
  await press("Control+a");
  // Real key presses, not fill(): Digit2 used to switch to Explore and discard the form.
  await page.keyboard.type("81234");
  assert.ok(await seed.isVisible(), "Typing digits dismissed the Free Roam menu");
  assert.equal(await seed.inputValue(), "81234");
  await press("Backspace");
  assert.equal(await seed.inputValue(), "8123");
  await expectMode(/^Play/i);
  await press("Shift+Tab");
  await press("g");
  assert.equal(await challenge.inputValue(), "getaway", "Select type-ahead should still work");
  assert.equal(await debug.count(), 0);

  console.log("PASS seed input and native challenge type-ahead");

  // This menu has no textarea or rich text editor. Mount native targets on the
  // same page, so their keyboard events still bubble to the real viewer listener.
  await page.evaluate(() => {
    const notes = document.createElement("textarea");
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    notes.id = "notes-probe";
    editor.id = "editor-probe";
    document.body.append(notes, editor);
  });
  for (const id of ["notes-probe", "editor-probe"]) {
    const field = page.locator("#" + id);
    await field.focus();
    await page.keyboard.type("hi234g");
    assert.equal(await field.evaluate((el) => el.value ?? el.textContent), "hi234g");
    await expectMode(/^Play/i);
    for (const overlay of [debug, index, help]) assert.equal(await overlay.count(), 0);
    await field.evaluate((el) => el.remove());
  }
  assert.equal(await seed.inputValue(), "8123");

  console.log("PASS textarea and contenteditable");

  // Leaving an editor must restore the viewer shortcuts without a reload.
  await more.focus();
  for (const [key, overlay] of [
    ["h", help],
    ["i", index],
    ["g", debug],
  ]) {
    await press(key);
    await overlay.waitFor();
    await press("Escape");
    await overlay.waitFor({ state: "hidden" });
  }
  for (const [key, name] of [
    ["2", /^Explore/i],
    ["3", /^Tour/i],
    ["4", /^Plan/i],
    ["1", /^Play/i],
  ]) {
    await press(key);
    await expectMode(name);
  }
  await race.waitFor();
  // The enabled Play button must still start a human session from the menu.
  await more.focus();
  await press("Enter");
  await seed.focus();
  await press("Control+a");
  await page.keyboard.type("2341");
  assert.equal(await seed.inputValue(), "2341");
  await press("Tab"); // Random seed
  await press("Tab"); // Play
  const play = page
    .locator("details")
    .filter({ has: seed })
    .getByRole("button", { name: /^Play$/i });
  assert.ok(await play.evaluate((el) => document.activeElement === el));
  await press("Enter");
  await page.getByRole("button", { name: "You", pressed: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS", browser.version(), "Free Roam editing and viewer shortcuts");
} finally {
  await browser.close();
}
