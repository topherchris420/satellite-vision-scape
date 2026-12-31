/// <reference types="@webgpu/types" />
import { snapshot } from "./readback";
import { createDisplay } from "./display";
import { Matrix4, Vector3, type PerspectiveCamera, type Object3D } from "three";
import type { JoyrideState } from "../model";
import type { Exposure } from "../scene";
import { conditions } from "../presentation";
import { STILL } from "../speed";
import { COMMANDS, Emissions, RECORD } from "./emissions";
import common from "./frame.wgsl?raw";
import physics from "./fragments.wgsl?raw";
import display from "./display.wgsl?raw";

const label = "Joyride";
const buffer = (device: GPUDevice, name: string, size: number, usage: GPUBufferUsageFlags) =>
  device.createBuffer({ label: name, size, usage });

async function pipelines(device: GPUDevice, format: GPUTextureFormat) {
  const compute = device.createShaderModule({
    label: "Fragment physics",
    code: common + "\n" + physics,
  });
  const draw = device.createShaderModule({ label: "Composite", code: common + "\n" + display });
  const group = (stage: GPUShaderStageFlags, entries: GPUBindGroupLayoutEntry[]) => {
    const layout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: stage, buffer: { type: "uniform" } }, ...entries],
    });
    return { layout, pipeline: device.createPipelineLayout({ bindGroupLayouts: [layout] }) };
  };
  const C = GPUShaderStage.COMPUTE,
    V = GPUShaderStage.VERTEX,
    F = GPUShaderStage.FRAGMENT;
  const simulation = group(C, [
    { binding: 1, visibility: C, buffer: { type: "read-only-storage" } },
    ...[2, 3, 4].map((binding) => ({
      binding,
      visibility: C,
      buffer: { type: "storage" as const },
    })),
  ]);
  const graphics = group(V | F, [
    { binding: 1, visibility: F, texture: {} },
    { binding: 2, visibility: F, sampler: {} },
    ...[3, 4].map((binding) => ({
      binding,
      visibility: V,
      buffer: { type: "read-only-storage" as const },
    })),
  ]);
  const kernel = (entryPoint: string) =>
    device.createComputePipelineAsync({
      label: entryPoint,
      layout: simulation.pipeline,
      compute: { module: compute, entryPoint },
    });
  const render = (vertex: string, fragment: string, blend?: GPUBlendState) =>
    device.createRenderPipelineAsync({
      label: fragment,
      layout: graphics.pipeline,
      vertex: { module: draw, entryPoint: vertex },
      fragment: { module: draw, entryPoint: fragment, targets: [{ format, blend }] },
      primitive: { topology: "triangle-list" },
    });
  const [eject, advance, resolve, shard] = await Promise.all([
    kernel("eject"),
    kernel("advance"),
    render("fullscreen", "resolve"),
    render("shard", "debris", {
      color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
      alpha: { srcFactor: "zero", dstFactor: "one" },
    }),
  ]);
  return { simulation, graphics, eject, advance, resolve, shard };
}

function photoFile(image: ImageData) {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No photo canvas");
  ctx.putImageData(image, 0, 0);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((file) => (file ? resolve(file) : reject(new Error("No frame"))), "image/png"),
  );
}

async function prepare(
  device: GPUDevice,
  source: HTMLCanvasElement,
  output: HTMLCanvasElement,
  lite: boolean,
  fail: (error: unknown) => void,
) {
  const format = navigator.gpu.getPreferredCanvasFormat();
  const pipe = await pipelines(device, format);
  const pool = lite ? 4096 : 16384;
  const stream = new Emissions(pool);
  const storage = GPUBufferUsage.STORAGE,
    write = GPUBufferUsage.COPY_DST;
  const uniforms = new Float32Array(64);
  const args = new Uint32Array([12, 0, 0, 0]);
  const frame = buffer(
    device,
    "Camera, weather and lights",
    uniforms.byteLength,
    GPUBufferUsage.UNIFORM | write,
  );
  const bursts = buffer(device, "Contact events", RECORD * COMMANDS * 4, storage | write);
  const particles = buffer(device, "Ballistic fragments", pool * 48, storage | write);
  const visible = buffer(device, "Visible indices", pool * 4, storage);
  const indirect = buffer(device, "Draw count", 16, storage | write | GPUBufferUsage.INDIRECT);
  const compute = device.createBindGroup({
    layout: pipe.simulation.layout,
    entries: [frame, bursts, particles, visible, indirect].map((buffer, binding) => ({
      binding,
      resource: { buffer },
    })),
  });
  const bilinear = device.createSampler({ minFilter: "linear", magFilter: "linear" });
  let image: GPUTexture | undefined, picture: GPUBindGroup;
  function resize() {
    const width = source.width,
      height = source.height;
    if (image?.width === width && image?.height === height) return image;
    image?.destroy();
    image = device.createTexture({
      label: "WebGL colour and depth",
      size: [width, height],
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    picture = device.createBindGroup({
      layout: pipe.graphics.layout,
      entries: [
        { binding: 0, resource: { buffer: frame } },
        { binding: 1, resource: image.createView() },
        { binding: 2, resource: bilinear },
        { binding: 3, resource: { buffer: particles } },
        { binding: 4, resource: { buffer: visible } },
      ],
    });
    return image;
  }

  const screen = createDisplay(device, format, output, fail);
  const clip = new Matrix4(),
    inverse = new Matrix4();
  const previous = new Vector3(),
    velocity = new Vector3();
  let last = -1,
    count = 0;
  return {
    pixels(previous?: ImageData) {
      return snapshot(device, screen.texture(), previous);
    },
    get count() {
      return count;
    },
    reset() {
      last = -1;
      count = 0;
      stream.reset();
    },
    dispose() {
      screen.dispose();
      image?.destroy();
      device.destroy();
    },
    draw(
      camera: PerspectiveCamera,
      r: JoyrideState,
      body: Object3D,
      options: Exposure,
      film = false,
    ) {
      const texture = resize();
      const { width, height } = texture;
      // Keep the user's adaptive pixel budget. Only upscale on the full path,
      // where the extra taps recover subpixel rail and windscreen edges.
      const factor =
        lite || film
          ? 1
          : Math.max(
              1,
              Math.min(
                1.32,
                (source.clientWidth * devicePixelRatio) / width,
                Math.sqrt(2250000 / (width * height)),
              ),
            );
      const w = Math.round(width * factor),
        h = Math.round(height * factor);
      if (output.width !== w) output.width = w;
      if (output.height !== h) output.height = h;
      const calm = options.reducedMotion;
      const expired = last >= 0 && last >= stream.until;
      const reset = stream.collect(r, body, lite, calm, options.flashing);
      const dt = reset ? 0 : Math.max(0, Math.min(0.25, r.elapsed - last));
      last = r.elapsed;
      const wet = conditions(options.hour ?? last, r.car.s, r.takedown?.dry).rain;
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).toArray(uniforms);
      inverse
        .copy(camera.matrixWorld)
        .setPosition(0, 0, 0)
        .multiply(camera.projectionMatrixInverse)
        .toArray(uniforms, 16);
      camera.position.toArray(uniforms, 32);
      uniforms[35] = dt;
      uniforms.set([width, height, w, h], 36);
      uniforms.set(
        [
          wet,
          calm ? 0 : 0.014 * (0.6 + 0.8 * (options.streak ?? STILL).shutter),
          0.32 + (factor - 1) * 0.56,
          stream.lights.some((v, i) => i % 4 === 3 && v !== 0) ? 1 : 0,
        ],
        40,
      );
      velocity.subVectors(camera.position, previous);
      if (dt < 0.001 || velocity.length() > dt * 115 + 0.75) velocity.set(0, 0, 0);
      else velocity.divideScalar(dt).clampLength(0, 105);
      previous.copy(camera.position);
      velocity.toArray(uniforms, 44);
      uniforms[47] = last;
      uniforms.set(stream.lights, 48);

      const q = device.queue;
      // This copy must be issued synchronously after Three's final draw, before
      // the browser recycles its non-preserved WebGL drawing buffer.
      q.copyExternalImageToTexture({ source }, { texture, premultipliedAlpha: false }, [
        width,
        height,
      ]);
      q.writeBuffer(frame, 0, uniforms);
      const cmd = device.createCommandEncoder({ label });
      if (reset || (expired && stream.count)) cmd.clearBuffer(particles);
      if (stream.count) q.writeBuffer(bursts, 0, stream.commands, 0, stream.count * RECORD);
      const live = last < stream.until;
      if (live) {
        args[0] = wet >= 0.28 ? 12 : 6;
        q.writeBuffer(indirect, 0, args);
        const sim = cmd.beginComputePass({ label: "Eject, integrate and cull" });
        sim.setBindGroup(0, compute);
        if (stream.count) {
          sim.setPipeline(pipe.eject);
          sim.dispatchWorkgroups(stream.count);
        }
        sim.setPipeline(pipe.advance);
        sim.dispatchWorkgroups(pool / 64);
        sim.end();
      }
      const render = cmd.beginRenderPass({
        label: "Resolve, light and composite",
        colorAttachments: [
          {
            view: screen.texture().createView(),
            loadOp: "clear",
            clearValue: [0, 0, 0, 1],
            storeOp: "store",
          },
        ],
      });
      render.setBindGroup(0, picture);
      render.setPipeline(pipe.resolve);
      render.draw(3);
      if (live) {
        render.setPipeline(pipe.shard);
        render.drawIndirect(indirect, 0);
      }
      render.end();
      q.submit([cmd.finish()]);
      count += stream.emitted;
      if (!film) return screen.present();
    },
  };
}

/** WebGL stays intact underneath. A lost device, a blocked adapter or unsupported
 * cross-API copies must never interrupt input, records or the simulation. */
export function compositor(source: HTMLCanvasElement, output: HTMLCanvasElement, lite: boolean) {
  let layer: Awaited<ReturnType<typeof prepare>> | null = null;
  let dead = false;
  function shutdown() {
    if (dead) return;
    dead = true;
    output.hidden = true;
    layer?.dispose();
    layer = null;
  }
  async function start() {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (dead || !adapter) return;
    const device = await adapter.requestDevice({ label });
    if (dead) {
      device.destroy();
      return;
    }
    device.addEventListener("uncapturederror", (e) => {
      if (!dead) console.warn("Joyride WebGPU", e.error.message);
      shutdown();
    });
    void device.lost.then(() => {
      if (!dead) shutdown();
    });
    try {
      const ready = await prepare(device, source, output, lite, fallback);
      if (dead) ready.dispose();
      else layer = ready;
    } catch (e) {
      device.destroy();
      throw e;
    }
  }
  function fallback(e: unknown) {
    if (!dead) console.warn("Joyride using WebGL 2", e);
    shutdown();
  }
  void start().catch(fallback);
  return {
    pixels(previous?: ImageData) {
      return layer?.pixels(previous);
    },
    photo() {
      return layer?.pixels().then(photoFile);
    },
    get enabled() {
      return !!layer;
    },
    get emitted() {
      return layer?.count ?? 0;
    },
    draw(...args: Parameters<NonNullable<typeof layer>["draw"]>) {
      try {
        return layer?.draw(...args);
      } catch (e) {
        console.warn("Joyride using WebGL 2", e);
        shutdown();
      }
    },
    reset() {
      layer?.reset();
    },
    dispose: shutdown,
  };
}
