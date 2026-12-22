/// <reference types="@webgpu/types" />
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";

/**
 * Highlights brighter than white, on displays that have them.
 *
 * WebGL can only hand the page eight bits a channel that stop at white. The grade
 * therefore writes the picture it always has into RGB and, into alpha, one over how
 * many times brighter than that the light really was. A floating-point WebGPU canvas
 * laid exactly over the WebGL one divides it back out in the same frame, and the
 * display shows sun, lamps and chrome with the headroom it has. Everything below
 * white is the same picture. Without such a display, or if anything about it fails,
 * the overlay is absent and nothing else changes.
 *
 * `?hdr=0` keeps it off; `?hdr=1` asks for it whatever the display says. On a machine
 * whose driver cannot run the two kinds of canvas together, both go down at once; that
 * is remembered, and the next visit stays in standard range.
 */
const FAULT = "pine-gap-hdr-fault";

function remembered(): boolean {
  try {
    return window.localStorage.getItem(FAULT) !== null;
  } catch {
    return false;
  }
}

function remember(): void {
  try {
    window.localStorage.setItem(FAULT, "1");
  } catch {
    // Private browsing: it will simply be tried again.
  }
}

/** Most a highlight may exceed white, in multiples: two stops, what a good laptop panel gives. */
const PEAK = 4;

/** Shared with the grade's shader; 1 is standard range. */
export const hdrPeak = { value: 1 };

const SHADER = /* wgsl */ `
@group(0) @binding(0) var frame: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let s = textureLoad(frame, vec2u(at.xy), 0);
  let light = select(pow((s.rgb + 0.055) / 1.055, vec3f(2.4)), s.rgb / 12.92, s.rgb <= vec3f(0.04045));
  let bright = light / max(s.a, ${(0.98 / PEAK).toFixed(4)});
  // The canvas wants the sRGB curve, carried on past one.
  let code = select(1.055 * pow(bright, vec3f(1.0 / 2.4)) - 0.055, bright * 12.92, bright <= vec3f(0.0031308));
  return vec4f(code, 1.0);
}`;

class Presenter {
  private texture: GPUTexture | null = null;
  private binding: GPUBindGroup | null = null;

  private constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly device: GPUDevice,
    private readonly context: GPUCanvasContext,
    private readonly pipeline: GPURenderPipeline,
  ) {}

  static async create(): Promise<Presenter | null> {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    const device = await adapter?.requestDevice();
    if (!device) return null;
    const module = device.createShaderModule({ code: SHADER });
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module },
      fragment: { module, targets: [{ format: "rgba16float" }] },
    });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgpu");
    if (!context) {
      device.destroy();
      return null;
    }
    context.configure({
      device,
      format: "rgba16float",
      colorSpace: "srgb",
      toneMapping: { mode: "extended" },
      alphaMode: "opaque",
    });
    // A browser that does not know the extended mode would only clip what we send it.
    const mode = context.getConfiguration?.()?.toneMapping?.mode;
    if (mode !== undefined && mode !== "extended") {
      device.destroy();
      return null;
    }
    return new Presenter(canvas, device, context, pipeline);
  }

  get lost(): Promise<unknown> {
    return this.device.lost;
  }

  /** Must run in the task that drew `source`, while its buffer still holds the frame. */
  present(source: HTMLCanvasElement): void {
    const { device, canvas } = this;
    const { width, height } = source;
    if (width === 0 || height === 0) return;
    if (!this.texture || canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      this.texture?.destroy();
      this.texture = device.createTexture({
        size: [width, height],
        format: "rgba8unorm",
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.binding = device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: this.texture.createView() }],
      });
    }
    // "Premultiplied" on both sides, so the four numbers arrive as they were written.
    device.queue.copyExternalImageToTexture(
      { source },
      { texture: this.texture, premultipliedAlpha: true },
      [width, height],
    );
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: this.context.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store" },
      ],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.binding);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    this.canvas.remove();
    this.texture?.destroy();
    this.device.destroy();
  }
}

/** Mount after the effect composer, whose output it takes over. */
export function HdrOutput() {
  const gl = useThree((s) => s.gl);
  const presenter = useRef<Presenter | null>(null);
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("hdr");
    if (asked === "0" || !("gpu" in navigator) || (asked !== "1" && remembered())) return;
    const display = window.matchMedia("(dynamic-range: high)");
    let wanted = false;
    let turn = 0;
    const stop = () => {
      hdrPeak.value = 1;
      presenter.current?.dispose();
      presenter.current = null;
    };
    const settle = async () => {
      const want = asked === "1" || display.matches;
      if (want === wanted) return;
      wanted = want;
      const mine = ++turn;
      if (!want) return stop();
      const made = await Presenter.create().catch(() => null);
      if (!made) return;
      if (mine !== turn) return made.dispose();
      presenter.current = made;
      void made.lost.then(() => {
        if (presenter.current === made) stop();
      });
      const { canvas } = made;
      canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
      canvas.setAttribute("aria-hidden", "true");
      canvas.dataset.output = "hdr";
      // From the next frame the grade writes gains and this canvas reads them.
      hdrPeak.value = PEAK;
    };
    const fault = () => {
      if (!presenter.current) return;
      remember();
      stop();
    };
    gl.domElement.addEventListener("webglcontextlost", fault);
    void settle();
    display.addEventListener("change", settle);
    return () => {
      turn++;
      display.removeEventListener("change", settle);
      gl.domElement.removeEventListener("webglcontextlost", fault);
      stop();
    };
  }, [gl]);
  // After the composer, which renders at priority 1.
  useFrame(() => {
    const p = presenter.current;
    if (!p) return;
    try {
      p.present(gl.domElement);
      if (!p.canvas.isConnected) gl.domElement.after(p.canvas);
    } catch {
      hdrPeak.value = 1;
      p.dispose();
      presenter.current = null;
    }
  }, 2);
  return null;
}
