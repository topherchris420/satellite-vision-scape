/// <reference types="@webgpu/types" />
import { snapshot } from "./readback";

/** Several Linux drivers will accept draws and report a valid device
 * yet present a fully transparent canvas. Check one known colour once,
 * before the output canvas is tied to a particular context type. */
function canPresent(config: GPUCanvasConfiguration) {
  const canvas = document.createElement("canvas");
  const check = document.createElement("canvas");
  canvas.width = canvas.height = check.width = check.height = 2;
  const gpu = canvas.getContext("webgpu");
  const ctx = check.getContext("2d", { willReadFrequently: true });
  if (!gpu || !ctx) return false;
  try {
    gpu.configure(config);
    const cmd = config.device.createCommandEncoder();
    const pass = cmd.beginRenderPass({
      colorAttachments: [
        {
          view: gpu.getCurrentTexture().createView(),
          loadOp: "clear",
          storeOp: "store",
          clearValue: [0.25, 0.5, 0.75, 1],
        },
      ],
    });
    pass.end();
    config.device.queue.submit([cmd.finish()]);
    ctx.drawImage(canvas, 0, 0);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return a > 250 && r > 20 && g > r && b > g;
  } catch {
    return false;
  } finally {
    gpu.unconfigure();
  }
}

/** Native presentation costs no readback per frame. On a failed probe
 * keep the exact WebGPU render pass and use one asynchronous transfer
 * to a visible 2D canvas. A slow device can skip intermediate transfers
 * but must always show the last frame after a pause or a replay seek. */
export function createDisplay(
  device: GPUDevice,
  format: GPUTextureFormat,
  canvas: HTMLCanvasElement,
  fail: (reason: unknown) => void,
) {
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC;
  const config: GPUCanvasConfiguration = { device, format, alphaMode: "opaque", usage };
  const context = canPresent(config) ? canvas.getContext("webgpu") : null;
  if (context) {
    context.configure(config);
    return {
      texture: () => context.getCurrentTexture(),
      present() {
        canvas.hidden = false;
      },
      dispose: () => context.unconfigure(),
    };
  }
  const mirror = canvas.getContext("2d", { alpha: false });
  if (!mirror) throw new Error("No WebGPU presentation surface");
  let target: GPUTexture | undefined, previous: ImageData | undefined;
  let pending: Promise<void> | undefined,
    dirty = false,
    disposed = false;
  function texture() {
    const { width, height } = canvas;
    if (target?.width !== width || target.height !== height) {
      target?.destroy();
      target = device.createTexture({
        label: "Joyride display",
        size: [width, height],
        format,
        usage,
      });
    }
    return target;
  }
  async function flush() {
    do {
      dirty = false;
      const src = texture();
      const next = await snapshot(device, src, previous);
      if (disposed) return;
      previous = next;
      if (target === src) {
        mirror!.putImageData(next, 0, 0);
        canvas.hidden = false;
      }
    } while (dirty);
  }
  return {
    texture,
    present() {
      dirty = true;
      pending ??= flush()
        .catch((reason) => {
          if (!disposed) fail(reason);
        })
        .finally(() => {
          pending = undefined;
        });
      return pending;
    },
    dispose() {
      disposed = true;
      target?.destroy();
      previous = target = undefined;
    },
  };
}
