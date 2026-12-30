import { chromium } from "playwright";

export function joyrideBrowser(software, gpu) {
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
    executablePath: process.env.CHROMIUM || undefined,
    headless: software,
    args: software ? [...softwareArgs, ...(gpu ? ["--enable-unsafe-webgpu"] : [])] : [],
  });
}
