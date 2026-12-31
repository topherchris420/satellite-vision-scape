import { chromium, firefox, webkit } from "playwright";

export const ENGINES = { chromium, firefox, webkit };

/**
 * `engine` is one of Playwright's three. `CHROMIUM`, `FIREFOX` or `WEBKIT` can
 * name another build to run. Only Chromium has a software renderer of its own;
 * the other two draw with whatever OpenGL the machine has, so a Linux runner
 * without a graphics card needs Mesa, and Firefox a display such as Xvfb.
 */
export function joyrideBrowser(software, gpu, engine = "chromium") {
  if (!Object.hasOwn(ENGINES, engine)) throw new Error("unknown engine: " + engine);
  const executablePath = process.env[engine.toUpperCase()] || undefined;
  if (engine === "firefox")
    return firefox.launch({
      executablePath,
      headless: software && process.platform !== "linux",
      // Firefox refuses WebGL on a software driver unless it is told to go ahead.
      firefoxUserPrefs: software ? { "webgl.force-enabled": true } : {},
    });
  if (engine === "webkit") return webkit.launch({ executablePath, headless: software });
  // In headless Linux the default compositor can stall when it presents
  // SwiftShader's first frame. Use the offscreen Vulkan path for this test.
  const softwareArgs =
    process.platform === "linux"
      ? [
          ...(process.env.ANGLE === "gl-egl"
            ? [
                "--use-angle=gl-egl",
                "--use-gl=angle",
                "--disable-accelerated-2d-canvas",
                "--disable-gpu-rasterization",
                "--disable-gpu-driver-bug-workarounds",
              ]
            : ["--use-angle=vulkan"]),
          "--enable-features=Vulkan",
          "--disable-vulkan-surface",
          "--use-vulkan=swiftshader",
          "--ignore-gpu-blocklist",
          "--enable-unsafe-swiftshader",
        ]
      : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  return chromium.launch({
    executablePath,
    headless: software,
    args: software ? [...softwareArgs, ...(gpu ? ["--enable-unsafe-webgpu"] : [])] : [],
  });
}
