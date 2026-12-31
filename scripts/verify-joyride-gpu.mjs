// Verify a real mixed WebGL/WebGPU frame. Run against Vite on localhost.
// SOFTWARE=1 uses Playwright's bundled Linux Chromium and SwiftShader.
import { strict as assert } from "node:assert";
import { chromium } from "playwright";
import { PerspectiveCamera } from "three";

const origin = process.argv[2] ?? "http://localhost:5173";
const software = process.env.SOFTWARE === "1";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  headless: software,
  args: software
    ? [
        "--use-angle=swiftshader",
        "--enable-features=Vulkan",
        "--use-vulkan=swiftshader",
        "--disable-vulkan-surface",
        "--enable-unsafe-swiftshader",
        "--enable-unsafe-webgpu",
      ]
    : [],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" || m.text().includes("Joyride")) errors.push(m.text());
  });
  await page.goto(new URL("/assets/joyride/CREDITS.md", origin).href);
  const camera = new PerspectiveCamera(55, 640 / 360, 0.08, 1450);
  camera.position.set(0, 1.1, 6);
  camera.updateMatrixWorld();
  const result = await page.evaluate(
    async (camera) => {
      const [{ compositor }, { newRun }, { path }] = await Promise.all([
        import("/src/game/joyride/gpu/compositor.ts"),
        import("/src/game/joyride/simulation.ts"),
        import("/src/game/joyride/course.ts"),
      ]);
      camera.position = path(-6, 0, 1.1);
      const body = { position: path(0), quaternion: { x: 0, y: 0, z: 0, w: 1 } };
      const canvas = () => document.createElement("canvas");
      const source = canvas(),
        output = canvas(),
        check = canvas();
      source.width = check.width = 640;
      source.height = check.height = 360;
      const gl = source.getContext("webgl2", { alpha: true, premultipliedAlpha: false });
      const g = check.getContext("2d", { willReadFrequently: true });
      const r = newRun();
      let device;
      const original = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) {
        device = await original.apply(this, args);
        return device;
      };
      const c = compositor(source, output, false);
      for (let i = 0; i < 200 && !c.enabled; i++)
        await new Promise((resolve) => setTimeout(resolve, 50));
      if (!c.enabled) throw Error("WebGPU unavailable or pipeline failed");
      async function draw() {
        gl.enable(gl.SCISSOR_TEST);
        // Same colour throughout. A plane one metre away covers the left
        // half while the right has depth at infinity.
        for (let i = 0; i < 2; i++) {
          gl.scissor(i * 320, 0, 320, 360);
          gl.clearColor(0.075, 0.12, 0.18, i ? 1 : 0.25 + 0.75 / 7);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        const presented = c.draw(camera, r, body, { flashing: false, reducedMotion: false });
        const capture = c.pixels();
        if (presented) await presented;
        g.drawImage(output, 0, 0);
        const shown = g.getImageData(0, 0, 640, 360).data;
        const read = await capture;
        if (!read || read.width !== source.width || read.height !== source.height)
          throw Error("Incorrect GPU capture size");
        // Check the actual visible canvas too, including both sides of the depth split.
        for (const x of [0, source.width - 1]) {
          const k = x * 4;
          for (let j = k; j < k + 4; j++)
            if (Math.abs(shown[j] - read.data[j]) > 2)
              throw Error("Display differs from captured texture");
        }
        return shown;
      }
      const before = await draw();
      r.blasts.push({ x: 0, y: 0.8, s: 0, t: 0 });
      r.elapsed = 0.13;
      const after = await draw();
      const counts = [0, 0];
      for (let i = 0; i < before.length; i += 4) {
        const diff =
          Math.abs(after[i] - before[i]) +
          Math.abs(after[i + 1] - before[i + 1]) +
          Math.abs(after[i + 2] - before[i + 2]);
        if (diff > 18) counts[(i / 4) % 640 >= 320 ? 1 : 0]++;
      }
      const emitted = c.emitted;
      r.elapsed = 0;
      r.blasts.length = 0;
      const restarted = (await draw()).every((v, i) => Math.abs(v - before[i]) < 2);
      source.width = 500;
      await draw();
      const resized = output.width === 500;
      device.destroy();
      await device.lost;
      await new Promise((resolve) => setTimeout(resolve, 25));
      const survived = output.hidden && !c.enabled && !gl.isContextLost();
      c.dispose();
      return {
        emitted,
        counts,
        left: [...before.slice(0, 4)],
        right: [...before.slice(1600, 1604)],
        restarted,
        resized,
        survived,
      };
    },
    Object.fromEntries(
      ["projectionMatrix", "projectionMatrixInverse", "matrixWorldInverse", "matrixWorld"].map(
        (k) => [k, { elements: camera[k].elements }],
      ),
    ),
  );
  console.log(result);
  assert.deepEqual(errors, []);
  assert.equal(result.emitted, 680);
  assert(result.counts[0] < 10 && result.counts[1] > 200);
  for (const side of [result.left, result.right])
    assert(side.every((v, i) => Math.abs(v - [19, 31, 46, 255][i]) <= 2));
  assert(result.restarted && result.resized && result.survived);
} finally {
  await browser.close();
}
